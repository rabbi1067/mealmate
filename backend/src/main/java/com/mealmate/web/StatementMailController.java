package com.mealmate.web;

import com.mealmate.domain.AppUser;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.AuditService;
import com.mealmate.service.CalcService;
import com.mealmate.service.MailService;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Month;
import java.time.format.TextStyle;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Settlement / room statement email. Super Admin + Manager only (enforced
 * server-side; members cannot mail statements to anyone). Summaries are
 * computed from the database here — the client only picks recipients and
 * may edit the subject/body template ({name} {month} {summary} tokens).
 * Sending is async; each outcome lands in the Activity Log.
 */
@RestController
@RequestMapping("/api/statements")
@Transactional
public class StatementMailController extends Base {
    private final CalcService calc;
    private final MailService mail;
    private final AuditService audit;
    private final String frontendOrigin;
    /** Per-actor send cap: 10 requests/minute (each may fan out to recipients). */
    private final Map<Long, Deque<Long>> sends = new ConcurrentHashMap<>();

    public StatementMailController(Dao dao, CalcService calc, MailService mail, AuditService audit,
                                   @Value("${mealmate.frontend-origin:}") String frontendOrigin) {
        super(dao); this.calc = calc; this.mail = mail; this.audit = audit;
        this.frontendOrigin = frontendOrigin == null ? "" : frontendOrigin.trim();
    }

    @PostMapping("/email")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> email(@Valid @RequestBody Dtos.StatementEmailRequest r) {
        requireAdmin();
        AuthPrincipal actor = me();
        rateLimit(actor.id());
        if (!mail.configured())
            throw new ApiException(503, "MAIL_NOT_CONFIGURED",
                    "Email is not configured on the server yet.");
        String month = monthOrCurrent(r.month());
        boolean room = "room".equals(r.kind());
        String monthLabel = monthLabel(month);
        String signInUrl = signInUrl();

        Map<Long, String> summaries = room ? roomSummaries(month) : settlementSummaries(month);
        String subjectTpl = blank(r.subject())
                ? (room ? "Room bills for {month}" : "Meal statement for {month}") : r.subject().strip();
        String bodyTpl = blank(r.body())
                ? "Hello {name},\n\nHere is your " + (room ? "room bills" : "meal")
                        + " statement for {month}:\n{summary}"
                : r.body().strip();
        String heading = (room ? "Room bills statement" : "Meal statement") + " · " + monthLabel;

        int queued = 0;
        List<String> names = new ArrayList<>();
        for (Long userId : new LinkedHashSet<>(r.userIds())) {
            String summary = summaries.get(userId);
            if (summary == null) continue; // not on this month's statement
            AppUser u = userOr404(userId);
            if (u.email == null || u.email.isBlank() || "pending".equals(u.status)) continue;
            String subject = fill(subjectTpl, u.name, monthLabel, summary);
            String body = fill(bodyTpl, u.name, monthLabel, summary);
            mail.sendStatementAsync(u.name, u.email, subject, heading, body, signInUrl,
                    room ? "room" : "settlement", month, actor.id(), actor.name(), actor.role());
            names.add(u.name);
            queued++;
        }
        if (queued == 0)
            throw ApiException.bad("No selected member has a statement for this month.");
        audit.log("Statement email queued", room ? "room" : "settlement",
                String.join(", ", names) + " · " + month, "—", queued + " email(s) queued");
        return Views.map("queued", queued, "month", month, "kind", r.kind());
    }

    private Map<Long, String> settlementSummaries(String month) {
        Map<String, Object> s = calc.settlement(month);
        Map<Long, String> out = new LinkedHashMap<>();
        for (Map<String, Object> row : rows(s)) {
            double due = num(row.get("due"));
            out.put(((Number) row.get("userId")).longValue(), String.join("\n",
                    "Meals: " + trim(num(row.get("meals"))),
                    "Meal rate: " + money(num(s.get("mealRate"))),
                    "Meal cost: " + money(num(row.get("mealCost"))),
                    "Bazar spent: " + money(num(row.get("bazarSpent"))),
                    "Paid: " + money(num(row.get("paid"))),
                    balanceLine(due)));
        }
        return out;
    }

    private Map<Long, String> roomSummaries(String month) {
        Map<String, Object> r = calc.room(month);
        Map<Long, Map<String, Object>> items = new HashMap<>();
        for (Map<String, Object> item : rows(r, "items"))
            items.put(((Number) item.get("id")).longValue(), item);
        Map<Long, String> out = new LinkedHashMap<>();
        for (Map<String, Object> row : rows(r)) {
            List<String> lines = new ArrayList<>();
            if (row.get("shares") instanceof Map<?, ?> shares)
                shares.forEach((billId, share) -> {
                    double v = num(share);
                    if (v <= 0) return;
                    Map<String, Object> item = items.get(Long.parseLong(String.valueOf(billId)));
                    String label = item == null ? "Bill"
                            : String.valueOf(item.getOrDefault("name", item.getOrDefault("type", "Bill")));
                    lines.add(label + ": " + money(v));
                });
            lines.add("Total: " + money(num(row.get("total"))));
            lines.add("Paid: " + money(num(row.get("paid"))));
            lines.add(balanceLine(num(row.get("due"))));
            out.put(((Number) row.get("userId")).longValue(), String.join("\n", lines));
        }
        return out;
    }

    private void rateLimit(Long actorId) {
        long now = System.currentTimeMillis();
        Deque<Long> q = sends.computeIfAbsent(actorId, k -> new ArrayDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > 60_000) q.pollFirst();
            if (q.size() >= 10)
                throw new ApiException(429, "RATE_LIMITED", "Too many emails. Wait a minute.");
            q.addLast(now);
        }
    }

    private String signInUrl() {
        if (!frontendOrigin.isBlank()) {
            String fallback = "";
            for (String raw : frontendOrigin.split(",")) {
                String u = raw.trim();
                if (u.startsWith("https://")) return u;
                if (fallback.isEmpty() && u.startsWith("http://")) fallback = u;
            }
            if (!fallback.isEmpty()) return fallback;
        }
        return MailService.WEBSITE_URL;
    }

    private static String fill(String tpl, String name, String month, String summary) {
        return tpl.replace("{name}", name).replace("{month}", month).replace("{summary}", summary);
    }
    private static String monthLabel(String month) {
        int m = Integer.parseInt(month.substring(5, 7));
        return Month.of(m).getDisplayName(TextStyle.FULL, Locale.ENGLISH) + " " + month.substring(0, 4);
    }
    private static String balanceLine(double due) {
        if (due > 0.005) return "You owe: " + money(due);
        if (due < -0.005) return "You get back: " + money(-due);
        return "Settled";
    }
    private static String money(double v) { return String.format(Locale.ENGLISH, "%.2f", v); }
    private static String trim(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v)
                : String.format(Locale.ENGLISH, "%.2f", v);
    }
    private static double num(Object o) { return o instanceof Number n ? n.doubleValue() : 0; }
    private static boolean blank(String s) { return s == null || s.isBlank(); }
    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(Map<String, Object> m) { return rows(m, "rows"); }
    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v instanceof List<?> list ? (List<Map<String, Object>>) list : List.of();
    }
}
