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
        if (p != null) { e.actorId = p.id(); e.actorName = p.name(); e.actorRole = p.role(); }
        e.action = action; e.module = module; e.target = target;
        e.beforeText = before == null ? "—" : before;
        e.afterText = after == null ? "—" : after;
        e.reason = reason;
        e.month = (month == null || month.isBlank()) ? Views.currentMonth(clock) : month;
        HttpServletRequest req = currentRequest();
        if (req != null) {
            e.ip = RateLimitFilter.clientIp(req);
            String ua = req.getHeader("User-Agent");
            e.device = ua == null ? null : (ua.length() > 300 ? ua.substring(0, 300) : ua);
        }
        dao.save(e);
    }

    /** For auth events where the principal is the user being authenticated. */
    public void logAs(AppUser u, String action, String module, String target) {
        ActivityLog e = new ActivityLog();
        e.actorId = u.id; e.actorName = u.name; e.actorRole = u.role;
        e.action = action; e.module = module; e.target = target;
        e.beforeText = "—"; e.afterText = "—";
        e.month = Views.currentMonth(clock);
        HttpServletRequest req = currentRequest();
        if (req != null) {
            e.ip = RateLimitFilter.clientIp(req);
            String ua = req.getHeader("User-Agent");
            e.device = ua == null ? null : (ua.length() > 300 ? ua.substring(0, 300) : ua);
        }
        dao.save(e);
    }

    /** For async work (e.g. approval email) where no request/principal exists. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logAsActor(Long actorId, String actorName, String actorRole,
                           String action, String module, String target, String before, String after) {
        ActivityLog e = new ActivityLog();
        e.actorId = actorId; e.actorName = actorName; e.actorRole = actorRole;
        e.action = action; e.module = module; e.target = target;
        e.beforeText = before == null ? "—" : before;
        e.afterText = after == null ? "—" : after;
        e.month = Views.currentMonth(clock);
        dao.save(e);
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
