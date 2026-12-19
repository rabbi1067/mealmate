package com.mealmate.repo;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.TypedQuery;
import org.springframework.orm.jpa.SharedEntityManagerCreator;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Small generic JPA helper; avoids a repository interface per entity. Callers own transactions. */
@Repository
public class Dao {
    private final EntityManager em; // private: @Repository proxy field access would read null
    private final AtomicLong version = new AtomicLong(1);

    // Constructor-injected shared EM: guaranteed non-null even if this bean is
    // created early (field @PersistenceContext injection can be skipped then).
    public Dao(EntityManagerFactory emf) {
        this.em = SharedEntityManagerCreator.createSharedEntityManager(emf);
    }

    public long version() { return version.get(); }

    private void invalidateOnCommit() {
        // Invalidate both for reads in this transaction and again after its writes become visible.
        version.incrementAndGet();
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.getSynchronizations().stream().noneMatch(BootstrapInvalidation.class::isInstance)) {
            TransactionSynchronizationManager.registerSynchronization(new BootstrapInvalidation());
        }
    }

    private class BootstrapInvalidation implements TransactionSynchronization {
        @Override
        public void afterCommit() { version.incrementAndGet(); }
    }

    public <T> T save(T entity) {
        invalidateOnCommit();
        Object id;
        try { id = entity.getClass().getField("id").get(entity); }
        catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
        if (id == null) { em.persist(entity); return entity; }
        return em.contains(entity) ? entity : em.merge(entity);
    }

    public <T> T find(Class<T> type, Long id) { return id == null ? null : em.find(type, id); }

    public <T> List<T> all(Class<T> type) {
        return em.createQuery("select e from " + type.getSimpleName() + " e order by e.id", type).getResultList();
    }

    /** JPQL with positional params ?1, ?2, ... */
    public <T> List<T> query(Class<T> type, String jpql, Object... params) {
        TypedQuery<T> q = em.createQuery(jpql, type);
        for (int i = 0; i < params.length; i++) q.setParameter(i + 1, params[i]);
        return q.getResultList();
    }

    /** Bounded JPQL query with SQL LIMIT via setMaxResults. */
    public <T> List<T> queryLimit(Class<T> type, String jpql, int maxResults, Object... params) {
        TypedQuery<T> q = em.createQuery(jpql, type);
        for (int i = 0; i < params.length; i++) q.setParameter(i + 1, params[i]);
        q.setMaxResults(maxResults);
        return q.getResultList();
    }

    public <T> T one(Class<T> type, String jpql, Object... params) {
        List<T> r = query(type, jpql, params);
        return r.isEmpty() ? null : r.get(0);
    }

    /** JPQL count query with positional params ?1, ?2, ... */
    public long count(String jpql, Object... params) {
        var q = em.createQuery(jpql, Long.class);
        for (int i = 0; i < params.length; i++) q.setParameter(i + 1, params[i]);
        return q.getSingleResult();
    }

    public int update(String jpql, Object... params) {
        invalidateOnCommit();
        var q = em.createQuery(jpql);
        for (int i = 0; i < params.length; i++) q.setParameter(i + 1, params[i]);
        return q.executeUpdate();
    }

    public void delete(Object entity) {
        invalidateOnCommit();
        em.remove(em.contains(entity) ? entity : em.merge(entity));
    }
    public void flush() { em.flush(); }
}
