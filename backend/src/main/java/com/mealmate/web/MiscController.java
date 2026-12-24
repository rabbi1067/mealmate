package com.mealmate.web;

import com.mealmate.domain.*;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.*;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Health, notifications, activity logs, settings, bootstrap, settlement, dashboard. */
@RestController
@RequestMapping("/api")
@Transactional
public class MiscController extends Base {
    private final AuditService audit;
    private final SettingsService settings;
    private final CalcService calc;
    private final MealController meals;
    private final BazarDateService bazarDates;
    private final Map<String, Map<String, Object>> bootCache = new ConcurrentHashMap<>();
    private final String bootInstance = UUID.randomUUID().toString();
    private volatile long bootCacheVer = -1;

    public MiscController(Dao dao, AuditService audit, SettingsService settings, CalcService calc,
                          MealController meals, BazarDateService bazarDates) {
        super(dao); this.audit = audit; this.settings = settings; this.calc = calc;
        this.meals = meals; this.bazarDates = bazarDates;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Views.map("status", "UP", "service", "mealmate-backend", "time", Instant.now(clock),
                "month", Views.currentMonth(clock));
    }

    /** Lightweight UptimeRobot keep-alive endpoint (supports GET & HEAD, never cached). */
    @RequestMapping(path = "/ping", method = {RequestMethod.GET, RequestMethod.HEAD})
    public org.springframework.http.ResponseEntity<Map<String, Object>> ping() {
        // Touch the database with a tiny indexed lookup so the periodic keep-alive
        // also keeps a pooled Supabase connection warm; a brief DB hiccup must not
        // make the process-level keep-alive look down.
        try {
            dao.count("select count(s) from AppSetting s where s.key=?1", SettingsService.CLOSE_DAY);
        } catch (RuntimeException ignored) {
        }
        return org.springframework.http.ResponseEntity.ok()
                .header("Cache-Control", "no-store, no-cache, must-revalidate")
                .body(Views.map("ok", true, "status", "UP", "time", Instant.now(clock)));
    }

    // ---------- notifications (own only) ----------
    @GetMapping("/notifications")
    public Map<String, Object> notifications() {
        AuthPrincipal me = me();
        List<Notification> list = dao.queryLimit(Notification.class,
                "select e from Notification e where e.userId=?1 order by e.id desc", 100, me.id());
        long unread = dao.count(
                "select count(n) from Notification n where n.userId=?1 and n.readAt is null", me.id());
        return Views.map("notifications", list.stream().limit(100).map(Views::notification).toList(),
                "unread", unread);
    }

    @PostMapping("/notifications/read-all")
    public Map<String, Object> readAll() {
        AuthPrincipal me = me();
        int n = dao.update("update Notification e set e.readAt=?1 where e.userId=?2 and e.readAt is null",
                Instant.now(), me.id());
        return Views.map("ok", true, "updated", n);
    }

    @PostMapping("/notifications/{id}/read")
    public Map<String, Object> readOne(@PathVariable Long id) {
        AuthPrincipal me = me();
        Notification n = dao.find(Notification.class, id);
        if (n == null || !me.id().equals(n.userId)) throw ApiException.notFound("Notification");
        if (n.readAt == null) { n.readAt = Instant.now(); dao.save(n); }
        return Views.map("ok", true);
    }

    // ---------- activity logs (server-side visibility) ----------
    @GetMapping("/activity-logs")
    @Transactional(readOnly = true)
    public Map<String, Object> activityLogs(@RequestParam(required = false) String month,
                                            @RequestParam(required = false) String module,
                                            @RequestParam(required = false) Long actorId,
                                            @RequestParam(required = false) String q,
                                            @RequestParam(required = false) Integer limit) {
        AuthPrincipal me = me();
        int lim = limit == null ? 200 : Math.min(1000, Math.max(1, limit));
        List<Map<String, Object>> out = queryActivityLogs(me, month, module, actorId, q, lim);
        // count is of the VISIBLE, filtered list only — never leaks hidden entries
        return Views.map("activityLogs", out, "count", out.size());
    }

    /** Visibility + every filter run in SQL so hidden rows never reach memory
     *  and the LIMIT applies to the already-scoped result set. */
    private List<Map<String, Object>> queryActivityLogs(AuthPrincipal me, String month, String module,
                                                        Long actorId, String q, int lim) {
        StringBuilder jpql = new StringBuilder("select e from ActivityLog e where 1=1");
        List<Object> params = new ArrayList<>();
        int n = 1;
        Set<String> mods = AuditService.visibleModules(me);
        if (mods != null) {
            params.add(me.id());
            jpql.append(" and (e.actorId=?").append(n++).append(" or e.module in (");
            boolean first = true;
            for (String mod : new TreeSet<>(mods)) {
                if (!first) jpql.append(",");
                first = false;
                jpql.append("?").append(n++);
                params.add(mod);
            }
            jpql.append("))");
        }
        if (month != null && !month.isBlank()) {
            jpql.append(" and e.month=?").append(n++);
            params.add(month);
        }
        if (module != null && !module.isBlank()) {
            jpql.append(" and e.module=?").append(n++);
            params.add(module);
        }
        if (actorId != null) {
            jpql.append(" and e.actorId=?").append(n++);
            params.add(actorId);
        }
        if (q != null && !q.isBlank()) {
            String like = "%" + q.trim().toLowerCase() + "%";
            jpql.append(" and (lower(e.action) like ?").append(n++);
            params.add(like);
            jpql.append(" or lower(e.target) like ?").append(n++);
            params.add(like);
            jpql.append(" or lower(e.actorName) like ?").append(n++);
            params.add(like);
            jpql.append(")");
        }
        jpql.append(" order by e.id desc");
        return dao.queryLimit(ActivityLog.class, jpql.toString(), lim, params.toArray())
                .stream().map(e -> Views.activity(e, me)).toList();
    }

    // ---------- settings ----------
    @GetMapping("/settings")
    public Map<String, Object> getSettings() {
        me();
        return Views.map("settings", settings.view());
    }

    /** Bazar email reminders toggle: Super Admin only, default OFF. (Alias path kept for the UI contract.) */
    @PutMapping({"/settings/email-reminders", "/settings/bazar-email-reminders"})
    public Map<String, Object> emailReminders(@Valid @RequestBody Dtos.ToggleRequest r) {
        requireSuper();
        boolean before = settings.emailRemindersEnabled();
        settings.set(SettingsService.EMAIL_REMINDERS, String.valueOf(r.enabled()));
        audit.log("Email reminders toggle", "settings", "bazar_email_reminders",
                String.valueOf(before), String.valueOf(r.enabled()));
        return Views.map("settings", settings.view());
    }

    /** Budget + close-day: Super Admin only. */
    @PutMapping("/settings")
    public Map<String, Object> putSettings(@Valid @RequestBody Dtos.SettingsRequest r) {
        requireSuper();
        String before = "budget=" + settings.budget() + " closeDay=" + settings.closeDay();
        if (r.budget() != null) settings.set(SettingsService.BUDGET, String.valueOf(r.budget()));
        if (r.closeDay() != null) settings.set(SettingsService.CLOSE_DAY, String.valueOf(r.closeDay()));
        audit.log("Budget/close-day settings", "settings", "settings", before,
                "budget=" + settings.budget() + " closeDay=" + settings.closeDay());
        return Views.map("settings", settings.view());
    }

    // ---------- settlement / dashboard ----------
    @GetMapping("/settlement")
    public Map<String, Object> settlement(@RequestParam(required = false) String month) {
        me();
        return calc.settlement(monthOrCurrent(month));
    }

    @GetMapping("/dashboard")
    public Map<String, Object> dashboard(@RequestParam(required = false) String month) {
        me();
        return calc.dashboard(monthOrCurrent(month));
    }

    @GetMapping("/analytics")
    public Map<String, Object> analytics(@RequestParam(required = false) String month) {
        me();
        return calc.analytics(monthOrCurrent(month));
    }

    /**
     * Everything the frontend needs for one month in one call:
     * {month, monthState, currentUser, users, meals:{userId:[days]}, paid:{userId:total},
     *  payments, bazar, boroBazar, bazarDates, slips, wifi, room:{items,paid,rows,...},
     *  notifications, activityLogs, settings:{emailReminders,budget,closeDay}, settlement}
     */
    @GetMapping("/bootstrap")
    @Transactional(readOnly = true)
    public Map<String, Object> bootstrap(@RequestParam(required = false) String month,
                                         @RequestParam(required = false) String revision,
                                         @RequestParam(defaultValue = "false") boolean dashboardOnly) {
        AuthPrincipal actor = me();
        String m = monthOrCurrent(month);
        if (revision != null && revision.equals(bootstrapRevision(actor, m, dao.version(), dashboardOnly)))
            return Views.map("unchanged", true, "revision", revision);
        return bootstrapFor(actor, m, dashboardOnly);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> bootstrapFor(AuthPrincipal me, String month) {
        return bootstrapFor(me, month, false);
    }

    private Map<String, Object> bootstrapFor(AuthPrincipal me, String month, boolean dashboardOnly) {
        String m = monthOrCurrent(month);
        long ver = dao.version();
        if (bootCacheVer != ver) {
            bootCache.clear();
            bootCacheVer = ver;
        }
        String cacheKey = bootstrapRevision(me, m, ver, dashboardOnly);
        Map<String, Object> cached = bootCache.get(cacheKey);
        if (cached != null) return cached;
        // Metadata-only projection: never load photo_data/password_hash for the roster.
        List<UserSummary> allUsers = dao.query(UserSummary.class, UserSummary.SELECT + " order by u.id");
        UserSummary current = allUsers.stream().filter(u -> me.id().equals(u.id)).findFirst()
                .orElseGet(() -> {
                    UserSummary cu = dao.one(UserSummary.class, UserSummary.SELECT + " where u.id=?1", me.id());
                    if (cu == null || Boolean.TRUE.equals(cu.deleted)) throw ApiException.notFound("User");
                    return cu;
                });
        List<UserSummary> users = allUsers.stream()
                .filter(u -> !Boolean.TRUE.equals(u.deleted))
                .filter(u -> me.isAdmin() || "active".equals(u.status)).toList();
        List<MealEntry> mealEntries = dao.query(MealEntry.class,
                "select e from MealEntry e where e.month=?1 order by e.day, e.userId", m);
        List<Payment> payments = dao.query(Payment.class,
                "select e from Payment e where e.month=?1 order by e.id", m);
        List<BazarEntry> bazarEntries = dao.query(BazarEntry.class,
                "select e from BazarEntry e where e.month=?1 order by e.day, e.id", m);
        List<BoroBazar> boroEntries = dao.query(BoroBazar.class,
                "select e from BoroBazar e where e.month=?1 order by e.day, e.id", m);
        Map<String, Object> paid = new java.util.LinkedHashMap<>();
        payments.forEach(p -> paid.merge(String.valueOf(p.userId), p.amount, (a, b) -> (Double) a + (Double) b));
        List<Notification> notifs = dao.queryLimit(Notification.class,
                "select e from Notification e where e.userId=?1 order by e.id desc", 100, me.id());
        // One settings read feeds both the settings view and the month-lock rule.
        Map<String, Object> settingsView = settings.view();
        Object cd = settingsView.get("closeDay");
        String monthState = settings.monthState(m, cd instanceof Number n ? n.intValue() : 1);
        Map<String, Object> out = Views.map(
                "month", m, "revision", cacheKey, "dashboardOnly", dashboardOnly,
                "monthState", monthState, "currentUser", Views.user(current),
                "users", users.stream().map(Views::user).toList(),
                "meals", meals.matrix(m, mealEntries), "paid", paid,
                "payments", payments.stream().map(Views::payment).toList(),
                "bazar", bazarEntries.stream().map(Views::bazar).toList(),
                "boroBazar", boroEntries.stream().map(Views::boro).toList(),
                "notifications", notifs.stream().map(Views::notification).toList(),
                "activityLogs", queryActivityLogs(me, null, null, null, null, dashboardOnly ? 5 : 200),
                "settings", settingsView,
                "settlement", calc.settlement(m, allUsers, mealEntries, bazarEntries, boroEntries, payments));
        if (!dashboardOnly) {
            out.put("slips", dao.query(Object[].class,
                        "select e.id, e.userId, e.month, e.day, e.title, e.amount, e.note, "
                                + "(case when e.imageData is not null and e.imageData <> '' then true else false end), "
                                + "e.createdAt, e.updatedAt "
                                + "from Slip e where e.month=?1 order by e.id desc", m).stream()
                .map(r -> Views.map("id", r[0], "userId", r[1], "month", r[2], "day", r[3],
                        "title", r[4], "amount", r[5], "note", r[6], "hasImage", Boolean.TRUE.equals(r[7]),
                        "createdAt", r[8], "updatedAt", r[9]))
                .toList());
            out.put("bazarDates", bazarDates.effective(m).stream().map(Views::bazarDate).toList());
            out.put("wifi", dao.all(WifiNetwork.class).stream().map(Views::wifi).toList());
            out.put("room", calc.room(m, allUsers));
        }
        if (bootCache.size() > 64) bootCache.clear();
        if (dao.version() == ver) bootCache.put(cacheKey, out);
        return out;
    }
    private String bootstrapRevision(AuthPrincipal actor, String month, long version, boolean dashboardOnly) {
        return bootInstance + ":" + actor.id() + ":" + actor.role() + ":" + month
                + ":" + version + (dashboardOnly ? ":dashboard" : "");
    }

}
