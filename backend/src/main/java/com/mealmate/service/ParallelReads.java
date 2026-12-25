package com.mealmate.service;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

/**
 * Runs independent read-only queries for one payload on separate pooled
 * connections. Supabase is a remote database, so sequential bootstrap queries
 * pay the full network round-trip each time; a small shared worker pool cuts
 * the wall time from "queries x RTT" to "waves x RTT".
 *
 * <p>Bounded deliberately: the pool is shared, so the whole application never
 * uses more than a few extra connections at once regardless of concurrent
 * requests. The default keeps {@code maxPool - 2} workers (capped at eight):
 * on the 10-connection Render plan eight reads run in one wave (13 bootstrap
 * collections finish in two waves instead of four) while two connections stay
 * free for request transactions, auth and the keep-alive probe. That prevents
 * pool starvation without paying extra cross-region round trips.
 */
@Component
public class ParallelReads {
    private final TransactionTemplate tx;
    private final ExecutorService workers;

    public ParallelReads(PlatformTransactionManager txManager, DataSource dataSource,
                         @Value("${mealmate.bootstrap.parallelism:0}") int configured) {
        int maxPool = dataSource instanceof HikariDataSource h ? h.getMaximumPoolSize() : 10;
        int count = configured > 0
                ? Math.min(configured, 8)
                : Math.max(1, Math.min(8, maxPool - 2));
        this.tx = new TransactionTemplate(txManager);
        this.tx.setReadOnly(true);
        AtomicInteger seq = new AtomicInteger();
        this.workers = Executors.newFixedThreadPool(count, task -> {
            Thread t = new Thread(task, "bootstrap-read-" + seq.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
    }

    /** Schedules a read in its own transaction; the caller joins the future. */
    public <T> CompletableFuture<T> submit(Supplier<T> read) {
        return CompletableFuture.supplyAsync(() -> tx.execute(status -> read.get()), workers);
    }

    /** Waits for a submitted read, unwrapping the original RuntimeException. */
    public static <T> T join(CompletableFuture<T> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtime) throw runtime;
            if (cause instanceof Error error) throw error;
            throw e;
        }
    }

    @PreDestroy
    void shutdown() {
        workers.shutdownNow();
    }
}
