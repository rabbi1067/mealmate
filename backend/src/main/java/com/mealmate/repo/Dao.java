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

    /**
     * Advances the snapshot version for a write that already committed outside
     * this Dao's JPA bookkeeping (e.g. the single-statement login session write).
     * Normal writes go through {@link #save} and bump once after commit.
     */
    public void bumpVersion() { version.incrementAndGet(); }

    /**
     * Cached bootstrap/auth snapshots describe committed data. A write
     * transaction therefore advances the version once, after it commits; a
     * rolled-back transaction leaves every cache entry valid. The old
     * per-statement + afterCommit bumps both churned caches during a write and
     * invalidated the inline login bootstrap as soon as its own transaction
     * committed.
     */
    private void invalidateOnCommit() {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            version.incrementAndGet();
            return;
        }
        if (TransactionSynchronizationManager.getSynchronizations().stream()
                .noneMatch(BootstrapInvalidation.class::isInstance)) {
            TransactionSynchronizationManager.registerSynchronization(new BootstrapInvalidation());
        }
    }

    private class BootstrapInvalidation implements TransactionSynchronization {
        @Override
        public void afterCommit() { version.incrementAndGet(); }
    }

    public <T> T save(T entity) {
        invalidateOnCommit();
        return store(entity);
    }

    /**
     * Saves a bookkeeping row that never appears in a bootstrap payload
     * (refresh tokens, password-reset codes). Token rotation must not throw
     * away every cached dashboard snapshot.
     */
    public <T> T saveInternal(T entity) {
        return store(entity);
    }

    private <T> T store(T entity) {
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
        return executeUpdate(jpql, params);
    }

    /** Bookkeeping update counterpart of {@link #saveInternal(Object)}. */
    public int updateInternal(String jpql, Object... params) {
        return executeUpdate(jpql, params);
    }

    private int executeUpdate(String jpql, Object... params) {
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
