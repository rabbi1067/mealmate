package com.mealmate.config;

import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.LoginAccount;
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
 * the credential lookup alone, then 0.24 s warm). Running the same read-only
 * queries, one BCrypt verification and one dashboard bootstrap during startup
 * moves that one-off cost off the user's critical path.
 *
 * <p>Read-only and best-effort: no rows are written, nothing is logged beyond
 * coarse durations, and any failure (e.g. database briefly unavailable) is
 * ignored so startup and sign-in are never blocked. Disabled in the test
 * profile via {@code mealmate.warmup.enabled=false}.
 */
@Component
@ConditionalOnProperty(name = "mealmate.warmup.enabled", havingValue = "true", matchIfMissing = true)
public class StartupWarmup {
    private static final Logger log = LoggerFactory.getLogger(StartupWarmup.class);
    /** BCrypt hash (cost 10) of a fixed throwaway phrase; only used to warm the verifier. */
    private static final String WARM_HASH =
            "$2a$10$IIB3LeNicz9LH4glO5VsJOz6YXScEKlOSzjUDoqntaoDGlIXlHgJi";
    private static final String WARM_PHRASE = "mealmate-warmup-not-a-password";

    private final Dao dao;
    private final PasswordEncoder encoder;
    private final MiscController misc;
    private final AtomicBoolean started = new AtomicBoolean();

    public StartupWarmup(Dao dao, PasswordEncoder encoder, MiscController misc) {
        this.dao = dao;
        this.encoder = encoder;
        this.misc = misc;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void schedule() {
        if (!started.compareAndSet(false, true)) return;
        Thread t = new Thread(this::run, "startup-warmup");
        t.setDaemon(true);
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private void run() {
        try {
            Thread.sleep(800);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return;
        }
        long t0 = System.nanoTime();
        long lookupMs = 0, userMs = 0, bcryptMs = 0, bootMs = 0;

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

        // Warm BCrypt matches so the first real password check is not the JIT warm-up.
        s = System.nanoTime();
        try {
            encoder.matches(WARM_PHRASE, WARM_HASH);
        } catch (RuntimeException e) {
            log.debug("Warmup password check skipped: {}", e.getClass().getSimpleName());
        }
        bcryptMs = ms(s);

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

        log.info("Startup warmup finished in {} ms (lookup={}ms, user={}ms, bcrypt={}ms, bootstrap={}ms)",
                ms(t0), lookupMs, userMs, bcryptMs, bootMs);
    }

    private static long ms(long fromNanos) {
        return Math.round((System.nanoTime() - fromNanos) / 1_000_000.0);
    }
}
