package com.mealmate.service;

import com.mealmate.domain.ActivityLog;
import com.mealmate.domain.AppUser;
import com.mealmate.domain.Notification;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.security.RateLimitFilter;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Clock;
import java.util.Objects;
import java.util.Set;

/**
 * Server-side audit for EVERY mutation: actor, action, module, target, before, after,
 * reason, IP, device. Visibility mirrors the UI policy:
 *  super   -> everything
 *  manager -> operational modules (meal, bazar, payment, room, settlement,
 *             wifi, user) + own actions; never others' settings/security entries
 *             (budget/close-day/email-toggle, logins, password events)
 *  member  -> meal + bazar (any actor) + own actions only;
 *             never others' room/settlement/payment/settings/security/email entries
 * IP/device are exposed only to super or the actor themselves (see Views.activity).
 */
@Service
public class AuditService {
    private final Dao dao;
    private final Clock clock;
    public AuditService(Dao dao, Clock clock) { this.dao = dao; this.clock = clock; }

    public void log(String action, String module, String target, String before, String after) {
        log(action, module, target, before, after, null, null);
    }
    public void log(String action, String module, String target, String before, String after,
                    String reason, String month) {
        log(action, module, target, before, after, reason, month, null);
    }

    public void log(String action, String module, String target, String before, String after,
                    String reason, String month, Long recordId) {
        AuthPrincipal p = AuthPrincipal.current();
        ActivityLog e = new ActivityLog();
        e.recordId = recordId;
        if (p != null) { e.actorId = p.id(); e.actorName = trunc(p.name(), 80); e.actorRole = trunc(p.role(), 20); }
        e.action = trunc(action, 120); e.module = trunc(module, 30); e.target = trunc(target, 300);
        e.beforeText = before == null ? "—" : before;
        e.afterText = after == null ? "—" : after;
        e.reason = trunc(reason, 500);
        e.month = (month == null || month.isBlank()) ? Views.currentMonth(clock) : month;
        HttpServletRequest req = currentRequest();
        if (req != null) {
            e.ip = trunc(RateLimitFilter.clientIp(req), 64);
            e.device = trunc(req.getHeader("User-Agent"), 300);
        }
        dao.save(e);
    }

    /** For auth events where the principal is the user being authenticated. */
    public void logAs(AppUser u, String action, String module, String target) {
        logAs(u.id, u.name, u.role, action, module, target);
    }

    /** Same as {@link #logAs(AppUser, String, String, String)} for a metadata-only projection. */
    public void logAs(LoginAccount u, String action, String module, String target) {
        logAs(u.id, u.name, u.role, action, module, target);
    }

    private void logAs(Long actorId, String actorName, String actorRole,
                       String action, String module, String target) {
        dao.save(buildLogAs(actorId, actorName, actorRole, action, module, target));
    }

    /**
     * Builds an auth audit row without persisting it, so the login path can
     * write audit + refresh token together in one database round-trip.
     */
    public ActivityLog buildLogAs(LoginAccount u, String action, String module, String target) {
        return buildLogAs(u.id, u.name, u.role, action, module, target);
    }

    private ActivityLog buildLogAs(Long actorId, String actorName, String actorRole,
                                   String action, String module, String target) {
        ActivityLog e = new ActivityLog();
        e.actorId = actorId; e.actorName = trunc(actorName, 80); e.actorRole = trunc(actorRole, 20);
        e.action = trunc(action, 120); e.module = trunc(module, 30); e.target = trunc(target, 300);
        e.beforeText = "-"; e.afterText = "-";
        e.month = Views.currentMonth(clock);
        HttpServletRequest req = currentRequest();
        if (req != null) {
            e.ip = trunc(RateLimitFilter.clientIp(req), 64);
            e.device = trunc(req.getHeader("User-Agent"), 300);
        }
        return e;
    }

    /** For async work (e.g. approval email) where no request/principal exists. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logAsActor(Long actorId, String actorName, String actorRole,
                           String action, String module, String target, String before, String after) {
        ActivityLog e = new ActivityLog();
        e.actorId = actorId; e.actorName = trunc(actorName, 80); e.actorRole = trunc(actorRole, 20);
        e.action = trunc(action, 120); e.module = trunc(module, 30); e.target = trunc(target, 300);
        e.beforeText = before == null ? "—" : before;
        e.afterText = after == null ? "—" : after;
        e.month = Views.currentMonth(clock);
        dao.save(e);
    }

    /** DB columns have fixed limits; never let a long joined name/browser string overflow a write. */
    static String trunc(String s, int max) {
        if (s == null || s.length() <= max) return s;
        return s.substring(0, max);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void statementMailOutcome(Long actorId, String actorName, String actorRole,
                                     String module, String recipientName, String month, boolean accepted) {
        String title = accepted ? "Statement email accepted by provider" : "Statement email failed";
        logAsActor(actorId, actorName, actorRole, "Statement email",
                "mars".equals(module) ? "room" : module, recipientName + " · " + month, "—", title);
        Notification notice = new Notification();
        notice.userId = actorId;
        notice.type = accepted ? "success" : "error";
        notice.title = accepted ? "statementMailAccepted" : "statementMailFailed";
        notice.body = recipientName + " · " + month;
        notice.link = "log@" + month;
        dao.save(notice);
    }

    private static final Set<String> MANAGER_MODULES = Set.of("meal", "bazar", "payment", "room", "settlement", "wifi", "user");
    private static final Set<String> MEMBER_MODULES = Set.of("meal", "bazar");

    /** Modules a viewer may see beyond their own actions (super sees everything). */
    public static Set<String> visibleModules(AuthPrincipal viewer) {
        if (viewer == null) return Set.of();
        if (viewer.isSuper()) return null;
        return viewer.isManager() ? MANAGER_MODULES : MEMBER_MODULES;
    }

    public static boolean visibleTo(ActivityLog e, AuthPrincipal viewer) {
        if (viewer == null) return false;
        if (viewer.isSuper()) return true;
        boolean own = Objects.equals(viewer.id(), e.actorId);
        if (own) return true;
        if (viewer.isManager()) return MANAGER_MODULES.contains(e.module);
        return MEMBER_MODULES.contains(e.module);
    }

    private HttpServletRequest currentRequest() {
        var attrs = RequestContextHolder.getRequestAttributes();
        return attrs instanceof ServletRequestAttributes s ? s.getRequest() : null;
    }
}
