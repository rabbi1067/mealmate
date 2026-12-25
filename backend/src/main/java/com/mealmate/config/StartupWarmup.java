package com.mealmate.config;

import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.security.JwtService;
import com.mealmate.service.LoginAccount;
import com.mealmate.service.LoginSessionWriter;
import com.mealmate.service.UserSummary;
import com.mealmate.web.MiscController;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Warms the sign-in path once after startup, in the background.
 *
 * <p>A Render free instance pays cold class loading / JIT / Hibernate query
 * compilation for every code path the first time it runs. Keep-alive probes
 * only hit {@code /api/ping}, so the first real sign-in after every deploy or
 * restart paid that cost on top of the user's request (observed: 11.6 s for
 * the credential lookup alone, then 0.24 s warm). Running the same queries,
 * token signing, BCrypt verification, rolled-back login session write and a
 * dashboard bootstrap during startup moves that one-off cost off the user's
 * critical path.
 *
 * <p>Best-effort: the session-write warmup executes inside a transaction that
 * is rolled back, so no rows are left behind, nothing is logged beyond coarse
 * durations, and any failure (e.g. database briefly unavailable) is ignored so
 * startup and sign-in are never blocked. Disabled in the test profile via
 * {@code mealmate.warmup.enabled=false}.
 */
@Component
@ConditionalOnProperty(name = "mealmate.warmup.enabled", havingValue = "true", matchIfMissing = true)
public class StartupWarmup {
    private static final Logger log = LoggerFactory.getLogger(StartupWarmup.class);
    /** BCrypt hash (cost 10) of a fixed throwaway phrase; only used to warm the verifier. */
    private static final String WARM_HASH =
            "$2a$10$IIB3LeNicz9LH4glO5VsJOz6YXScEKlOSzjUDoqntaoDGlIXlHgJi";
    private static final String WARM_PHRASE = "mealmate-warmup-not-a-password";

    /** Non-sensitive status exposed on /api/ping so deploys can be verified. */
    private static volatile String status = "disabled";
    private static volatile long totalMs = -1;

    private final Dao dao;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final LoginSessionWriter sessionWriter;
    private final MiscController misc;
    private final AtomicBoolean started = new AtomicBoolean();

    public StartupWarmup(Dao dao, PasswordEncoder encoder, JwtService jwt,
                         LoginSessionWriter sessionWriter, MiscController misc) {
        this.dao = dao;
        this.encoder = encoder;
        this.jwt = jwt;
        this.sessionWriter = sessionWriter;
        this.misc = misc;
    }

    public static String status() { return status; }
    public static long totalMs() { return totalMs; }

    @EventListener(ApplicationReadyEvent.class)
    public void schedule() {
        if (!started.compareAndSet(false, true)) return;
        status = "running";
        Thread t = new Thread(this::run, "startup-warmup");
        t.setDaemon(true);
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private void run() {
        long t0 = System.nanoTime();
        long lookupMs = 0, userMs = 0, jwtMs = 0, bcryptMs = 0, sessionMs = 0, bootMs = 0;
        try {
            // Same HQL as the credential lookup in AuthController.login.
            long s = System.nanoTime();
            try {
                dao.one(LoginAccount.class, LoginAccount.SELECT + " where lower(u.email)=?1",
                        "__mealmate_warmup__@invalid");
            } catch (RuntimeException e) {
                log.debug("Warmup credential lookup skipped: {}", e.getClass().getSimpleName());
            }
            lookupMs = ms(s);

            // Same HQL as JwtFilter.activeUser.
            s = System.nanoTime();
            try {
                dao.one(UserSummary.class, UserSummary.SELECT + " where u.id=?1", -1L);
            } catch (RuntimeException e) {
                log.debug("Warmup user lookup skipped: {}", e.getClass().getSimpleName());
            }
            userMs = ms(s);

            // Token creation loads the JCA signing classes on first use.
            s = System.nanoTime();
            try {
                jwt.newOpaqueToken();
                jwt.createAccessToken(new AuthPrincipal(-1L, "warmup@invalid", "member", "Warmup"));
            } catch (RuntimeException e) {
                log.debug("Warmup token creation skipped: {}", e.getClass().getSimpleName());
            }
            jwtMs = ms(s);

            // Warm BCrypt matches so the first real password check is not the JIT warm-up.
            s = System.nanoTime();
            try {
                encoder.matches(WARM_PHRASE, WARM_HASH);
                encoder.matches(WARM_PHRASE, WARM_HASH);
            } catch (RuntimeException e) {
                log.debug("Warmup password check skipped: {}", e.getClass().getSimpleName());
            }
            bcryptMs = ms(s);

            // Warm the single-statement login write inside a rolled-back transaction.
            s = System.nanoTime();
            try {
                sessionWriter.warm();
            } catch (RuntimeException e) {
                log.debug("Warmup session write skipped: {}", e.getClass().getSimpleName());
            }
            sessionMs = ms(s);

            // Warm the exact dashboard-only bootstrap path for one active account.
            s = System.nanoTime();
            try {
                List<UserSummary> users = dao.queryLimit(UserSummary.class,
                        UserSummary.SELECT + " where u.status='active' and (u.deleted is null or u.deleted=false) order by u.id",
                        1);
                if (!users.isEmpty()) {
                    UserSummary u = users.get(0);
                    misc.bootstrapFor(new AuthPrincipal(u.id, u.email, u.role, u.name), null, true);
                }
            } catch (RuntimeException e) {
                log.debug("Warmup bootstrap skipped: {}", e.getClass().getSimpleName());
            }
            bootMs = ms(s);

            totalMs = ms(t0);
            log.info("Startup warmup finished in {} ms (lookup={}ms, user={}ms, jwt={}ms, bcrypt={}ms, session={}ms, bootstrap={}ms)",
                    totalMs, lookupMs, userMs, jwtMs, bcryptMs, sessionMs, bootMs);
        } finally {
            status = "done";
        }
    }

    private static long ms(long fromNanos) {
        return Math.round((System.nanoTime() - fromNanos) / 1_000_000.0);
    }
}
