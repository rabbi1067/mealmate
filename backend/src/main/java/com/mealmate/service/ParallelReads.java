package com.mealmate.service;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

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
 * <p>Each read is deliberately NOT wrapped in a Spring/JPA transaction. The
 * shared EntityManager then executes one auto-commit statement per read, which
 * costs a single network round-trip. Wrapping each read in a transaction adds
 * BEGIN + COMMIT round-trips per query; with a remote pooler that triples the
 * cost of every collection (and dominated first-paint latency). Bootstrap is a
 * best-effort collection of independent reads - it does not need one database
 * snapshot across collections, and the server-side data version still keys the
 * response cache.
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
    private final ExecutorService workers;

    public ParallelReads(DataSource dataSource,
                         @Value("${mealmate.bootstrap.parallelism:0}") int configured) {
        int maxPool = dataSource instanceof HikariDataSource h ? h.getMaximumPoolSize() : 10;
        int count = configured > 0
                ? Math.min(configured, 8)
                : Math.max(1, Math.min(8, maxPool - 2));
        AtomicInteger seq = new AtomicInteger();
        this.workers = Executors.newFixedThreadPool(count, task -> {
            Thread t = new Thread(task, "bootstrap-read-" + seq.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
    }

    /**
     * Schedules a read on a worker thread. The read runs with no surrounding
     * transaction, so a single-statement JPA query executes in auto-commit
     * mode (one round-trip instead of BEGIN + SELECT + COMMIT).
     */
    public <T> CompletableFuture<T> submit(Supplier<T> read) {
        return CompletableFuture.supplyAsync(read, workers);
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
