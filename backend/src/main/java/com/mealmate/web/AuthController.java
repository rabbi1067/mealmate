package com.mealmate.web;

import com.mealmate.domain.ActivityLog;
import com.mealmate.domain.AppUser;
import com.mealmate.domain.PasswordReset;
import com.mealmate.domain.RefreshToken;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.security.JwtService;
import com.mealmate.service.AdminNotificationService;
import com.mealmate.service.AuditService;
import com.mealmate.service.LoginAccount;
import com.mealmate.service.LoginSessionWriter;
import com.mealmate.service.MailService;
import com.mealmate.service.Views;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/auth")
@Transactional
public class AuthController extends Base {
    private static final Logger log = LoggerFactory.getLogger(AuthController.class);
    private final JwtService jwt;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final MailService mail;
    private final AdminNotificationService adminNotify;
    private final MiscController misc;
    private final LoginSessionWriter sessionWriter;
    private final TransactionTemplate txTemplate;
    private final SecureRandom random = new SecureRandom();
    /** Per-account failed reset-code attempts in a sliding 15-minute window. */
    private static final int MAX_RESET_ATTEMPTS = 10;
    private static final long RESET_ATTEMPT_WINDOW_MS = 15 * 60_000L;
    private final Map<String, Deque<Long>> resetAttempts = new ConcurrentHashMap<>();

    public AuthController(Dao dao, JwtService jwt, PasswordEncoder encoder, AuditService audit,
                          MailService mail, AdminNotificationService adminNotify, MiscController misc,
                          LoginSessionWriter sessionWriter, PlatformTransactionManager txManager) {
        super(dao); this.jwt = jwt; this.encoder = encoder; this.audit = audit;
        this.mail = mail; this.adminNotify = adminNotify; this.misc = misc;
        this.sessionWriter = sessionWriter;
        this.txTemplate = new TransactionTemplate(txManager);
    }

    private AppUser byEmail(String email) {
        return dao.one(AppUser.class, "select u from AppUser u where lower(u.email)=?1",
                email == null ? "" : email.trim().toLowerCase());
    }

    /** Credential lookup without loading the profile photo blob. */
    private LoginAccount loginAccountByEmail(String email) {
        return dao.one(LoginAccount.class, LoginAccount.SELECT + " where lower(u.email)=?1",
                email == null ? "" : email.trim().toLowerCase());
    }

    private record IssuedTokens(RefreshToken refreshEntity, Map<String, Object> response) {}

    private IssuedTokens createTokens(Long id, String email, String role, String name,
                                      Map<String, Object> userView) {
        String refresh = jwt.newOpaqueToken();
        RefreshToken rt = new RefreshToken();
        rt.userId = id; rt.tokenHash = JwtService.sha256(refresh);
        rt.expiresAt = Instant.now().plusSeconds(jwt.refreshTtlSeconds());
        rt.revoked = false;
        Map<String, Object> body = Views.map("accessToken",
                jwt.createAccessToken(new AuthPrincipal(id, email, role, name)), "refreshToken", refresh,
                "tokenType", "Bearer", "expiresIn", jwt.accessTtlSeconds(), "user", userView);
        return new IssuedTokens(rt, body);
    }

    private Map<String, Object> issueTokens(LoginAccount u) {
        return issueTokens(u.id, u.email, u.role, u.name, Views.user(u));
    }

    private Map<String, Object> issueTokens(AppUser u) {
        return issueTokens(u.id, u.email, u.role, u.name, Views.user(u));
    }

    private Map<String, Object> issueTokens(Long id, String email, String role, String name,
                                            Map<String, Object> userView) {
        IssuedTokens tokens = createTokens(id, email, role, name, userView);
        dao.saveInternal(tokens.refreshEntity()); // token bookkeeping is not part of any bootstrap snapshot
        return tokens.response();
    }

    /** Registration creates a PENDING member; a Super Admin must approve before sign-in. */
    @PostMapping("/register")
    public Map<String, Object> register(@Valid @RequestBody Dtos.RegisterRequest r) {
        if (byEmail(r.email()) != null) throw ApiException.conflict("This email is already registered.");
        AppUser u = new AppUser();
        u.name = r.name().trim(); u.email = r.email().trim().toLowerCase();
        u.phone = nz(r.phone()); u.address = nz(r.address());
        u.role = "member"; u.status = "pending";
        u.passwordHash = encoder.encode(r.password());
        u.mealSheetEnabled = false; u.deleted = false; // default OFF; super/manager toggles ON
        dao.save(u);
        audit.logAs(u, "Register", "security", u.email);
        adminNotify.notifyAdmins(u.id, "registration",
                "New registration waiting approval: " + u.name,
                u.name + " (" + u.email + ") registered and is waiting for approval.",
                "users");
        return Views.map("user", Views.user(u), "status", "pending",
                "message", "Registered. You can sign in after the Super Admin approves you.");
    }

    /**
     * The metadata-only account lookup is a single auto-commit SELECT (one
     * round-trip, no BEGIN/COMMIT), then BCrypt verification runs with no
     * transaction or connection held so a slow hash on the free CPU never pins
     * a Hikari connection. Audit + refresh token are then written together:
     * on PostgreSQL one atomic statement (one round-trip; JPA transaction
     * fallback elsewhere). The optional inline bootstrap runs without a caller
     * transaction so each collection is one auto-commit read on a worker
     * connection: it sees the committed login row, is cached under the
     * post-commit data version (so it is not immediately stale), and a
     * bootstrap hiccup can never fail an already-authenticated sign-in.
     */
    @PostMapping("/login")
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Map<String, Object> login(@Valid @RequestBody Dtos.LoginRequest r,
                                     @RequestParam(required = false) String bootstrap,
                                     @RequestParam(required = false) String month,
                                     @RequestParam(defaultValue = "false") boolean dashboardOnly,
                                     HttpServletResponse response) {
        long t0 = System.nanoTime();
        long lookupDone = 0, bcryptDone = 0, sessionDone = 0, bootstrapDone = 0;
        try {
            // No transaction for the lookup: one auto-commit SELECT is a single
            // network round-trip instead of BEGIN + SELECT + COMMIT.
            LoginAccount u = loginAccountByEmail(r.email());
            lookupDone = System.nanoTime();
            boolean valid = u != null && !Boolean.TRUE.equals(u.deleted)
                    && encoder.matches(r.password(), u.passwordHash);
            bcryptDone = System.nanoTime();
            if (!valid)
                throw new ApiException(401, "INVALID_CREDENTIALS", "Invalid email or password.");
            if ("pending".equals(u.status))
                throw new ApiException(403, "ACCOUNT_PENDING", "Your account is waiting for Super Admin approval.");
            if ("blocked".equals(u.status))
                throw new ApiException(403, "ACCOUNT_BLOCKED", "Your account is blocked. Contact the admin.");
            IssuedTokens tokens = createTokens(u.id, u.email, u.role, u.name, Views.user(u));
            ActivityLog auditRow = audit.buildLogAs(u, "Login", "security", u.email);
            if (sessionWriter.tryWrite(auditRow, tokens.refreshEntity())) {
                // Native write committed outside JPA; invalidate bootstrap caches once.
                dao.bumpVersion();
            } else {
                txTemplate.execute(status -> {
                    dao.save(auditRow);
                    dao.saveInternal(tokens.refreshEntity());
                    return null;
                });
            }
            sessionDone = System.nanoTime();
            bootstrapDone = sessionDone;
            Map<String, Object> out = new java.util.LinkedHashMap<>(tokens.response());
            if ("1".equals(bootstrap) || "true".equalsIgnoreCase(bootstrap)) {
                try {
                    out.put("bootstrap", misc.bootstrapFor(
                            new AuthPrincipal(u.id, u.email, u.role, u.name), month, dashboardOnly));
                } catch (RuntimeException e) {
                    // Tokens are already valid; the client falls back to GET /api/bootstrap.
                    log.warn("Inline login bootstrap failed; client will retry: {}", e.getClass().getSimpleName());
                }
                bootstrapDone = System.nanoTime();
            }
            return out;
        } finally {
            // Non-sensitive phase timings for production diagnosis (curl/DevTools).
            // A phase that threw contributes its elapsed time to the preceding step.
            long end = System.nanoTime();
            long bootstrapEnd = bootstrapDone > 0 ? bootstrapDone : end;
            long sessionEnd = sessionDone > 0 ? sessionDone : bootstrapEnd;
            long bcryptEnd = bcryptDone > 0 ? bcryptDone : sessionEnd;
            long lookupEnd = lookupDone > 0 ? lookupDone : bcryptEnd;
            response.setHeader("Server-Timing", String.join(", ",
                    timing("lookup", t0, lookupEnd),
                    timing("bcrypt", lookupEnd, bcryptEnd),
                    timing("session", bcryptEnd, sessionEnd),
                    timing("bootstrap", sessionEnd, bootstrapEnd),
                    timing("total", t0, end)));
        }
    }

    private static String timing(String name, long from, long to) {
        double ms = to > from ? Math.round((to - from) / 100_000.0) / 10.0 : 0.0;
        return name + ";dur=" + ms;
    }

    /** Refresh-token rotation: the presented token is revoked and a fresh pair issued. */
    @PostMapping("/refresh")
    public Map<String, Object> refresh(@Valid @RequestBody Dtos.RefreshRequest r) {
        RefreshToken rt = dao.one(RefreshToken.class,
                "select t from RefreshToken t where t.tokenHash=?1", JwtService.sha256(r.refreshToken()));
        if (rt == null || Boolean.TRUE.equals(rt.revoked) || rt.expiresAt.isBefore(Instant.now()))
            throw ApiException.unauthorized("Refresh token is invalid or expired. Sign in again.");
        LoginAccount u = dao.one(LoginAccount.class, LoginAccount.SELECT + " where u.id=?1", rt.userId);
        if (u == null || Boolean.TRUE.equals(u.deleted) || !"active".equals(u.status))
            throw ApiException.unauthorized("Account is not active.");
        if (dao.updateInternal("update RefreshToken t set t.revoked=true where t.id=?1 and t.revoked=false", rt.id) != 1)
            throw ApiException.unauthorized("Refresh token is invalid or expired. Sign in again.");
        return issueTokens(u);
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(@RequestBody(required = false) Dtos.LogoutRequest r) {
        if (r != null && r.refreshToken() != null && !r.refreshToken().isBlank()) {
            RefreshToken rt = dao.one(RefreshToken.class,
                    "select t from RefreshToken t where t.tokenHash=?1", JwtService.sha256(r.refreshToken()));
            if (rt != null) {
                dao.updateInternal("update RefreshToken t set t.revoked=true where t.id=?1 and t.revoked=false", rt.id);
                LoginAccount u = dao.one(LoginAccount.class, LoginAccount.SELECT + " where u.id=?1", rt.userId);
                if (u != null) audit.logAs(u, "Logout", "security", u.email);
            }
        }
        return Views.map("ok", true);
    }

    @PostMapping("/password/change")
    public Map<String, Object> changePassword(@Valid @RequestBody Dtos.ChangePasswordRequest r) {
        AppUser u = userOr404(me().id());
        if (!encoder.matches(r.currentPassword(), u.passwordHash))
            throw new ApiException(401, "INVALID_CREDENTIALS", "Current password is wrong.");
        u.passwordHash = encoder.encode(r.newPassword());
        dao.save(u);
        revokeAll(u.id);
        audit.log("Password change", "security", u.email, "—", "Password changed; sessions revoked");
        return Views.map("ok", true);
    }

    /**
     * Unknown email -> 404 EMAIL_NOT_FOUND (explicit product requirement: the
     * user wants "email not registered" shown). Known email -> 200 and a reset
     * code is emailed (active accounts only; pending/blocked get the same 200
     * with no code sent, so account status is not revealed here).
     * Code is hashed, 15-min expiry.
     */
    @PostMapping("/password/forgot")
    public Map<String, Object> forgot(@Valid @RequestBody Dtos.ForgotRequest r) {
        AppUser u = byEmail(r.email());
        if (u != null && !Boolean.TRUE.equals(u.deleted) && "active".equals(u.status)) {
            String code = String.format("%06d", random.nextInt(1_000_000));
            // Only the newest code may ever work: invalidate all older ones.
            dao.updateInternal("update PasswordReset p set p.used=true where p.userId=?1 and p.used=false", u.id);
            PasswordReset pr = new PasswordReset();
            pr.userId = u.id;
            pr.codeHash = JwtService.sha256(u.email + ":" + code);
            pr.expiresAt = Instant.now().plusSeconds(15 * 60);
            pr.used = false;
            dao.saveInternal(pr);
            final String mailName = u.name, mailEmail = u.email;
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCommit() {
                        mail.sendPasswordResetAsync(mailName, mailEmail, code);
                    }
                });
            } else {
                mail.sendPasswordResetAsync(mailName, mailEmail, code);
            }
            audit.logAs(u, "Password reset requested", "security", u.email);
        }
        return Views.map("ok", true, "code", "RESET_CODE_SENT",
                "message", "If the account is eligible, a reset code will be sent.");
    }

    @PostMapping("/password/reset")
    public Map<String, Object> reset(@Valid @RequestBody Dtos.ResetRequest r) {
        String attemptKey = r.email() == null ? "" : r.email().trim().toLowerCase();
        checkResetAttempts(attemptKey);
        AppUser u = byEmail(r.email());
        if (u == null) {
            recordResetFailure(attemptKey);
            throw ApiException.bad("Invalid or expired reset code.");
        }
        PasswordReset pr = dao.one(PasswordReset.class,
                "select p from PasswordReset p where p.userId=?1 and p.used=false order by p.id desc", u.id);
        if (pr == null || pr.expiresAt.isBefore(Instant.now())
                || !JwtService.sha256(u.email + ":" + r.code().trim()).equals(pr.codeHash)) {
            recordResetFailure(attemptKey);
            throw ApiException.bad("Invalid or expired reset code.");
        }
        if (dao.updateInternal("update PasswordReset p set p.used=true where p.id=?1 and p.used=false", pr.id) != 1) {
            recordResetFailure(attemptKey);
            throw ApiException.bad("Invalid or expired reset code.");
        }
        dao.updateInternal("update PasswordReset p set p.used=true where p.userId=?1 and p.used=false", u.id);
        u.passwordHash = encoder.encode(r.newPassword());
        dao.save(u);
        revokeAll(u.id);
        resetAttempts.remove(attemptKey);
        audit.logAs(u, "Password reset", "security", u.email);
        return Views.map("ok", true);
    }

    private void checkResetAttempts(String key) {
        Deque<Long> q = resetAttempts.get(key);
        if (q == null) return;
        long now = System.currentTimeMillis();
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > RESET_ATTEMPT_WINDOW_MS) q.pollFirst();
            if (q.size() >= MAX_RESET_ATTEMPTS)
                throw new ApiException(429, "RATE_LIMITED", "Too many incorrect reset attempts. Try again later.");
        }
    }

    private void recordResetFailure(String key) {
        long now = System.currentTimeMillis();
        if (resetAttempts.size() > 5000) resetAttempts.clear();
        Deque<Long> q = resetAttempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > RESET_ATTEMPT_WINDOW_MS) q.pollFirst();
            q.addLast(now);
        }
    }

    private void revokeAll(Long userId) {
        dao.updateInternal("update RefreshToken t set t.revoked=true where t.userId=?1", userId);
    }
}
