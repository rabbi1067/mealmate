package com.mealmate.web;

import com.mealmate.domain.ActivityLog;
import com.mealmate.domain.AppUser;
import com.mealmate.domain.MealEntry;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.AdminNotificationService;
import com.mealmate.service.AuditService;
import com.mealmate.service.SettingsService;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * Meals. Any active user (member included) may add/edit meals for ALL members,
 * including apply-all — but every change is audit-logged with before/after.
 * Values 0–5 in 0.25 steps. Closed months: admin/manager only, with a reason.
 * Meal-sheet gate: a user with mealSheetEnabled=false cannot receive ANY meal
 * change (add/edit/delete, day/range/explicit list) — 403 MEAL_SHEET_DISABLED,
 * whole request rejected, nothing written. Super/manager must toggle them ON
 * first (PUT /users/{id}/meal-sheet). Apply-all (all=true) targets only
 * mealSheetEnabled users, so OFF users never block or receive apply-all.
 */
@RestController
@RequestMapping("/api/meals")
@Transactional
public class MealController extends Base {
    private final AuditService audit;
    private final SettingsService settings;
    private final AdminNotificationService adminNotify;

    public MealController(Dao dao, AuditService audit, SettingsService settings,
                          AdminNotificationService adminNotify) {
        super(dao); this.audit = audit; this.settings = settings; this.adminNotify = adminNotify;
    }

    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        List<MealEntry> entries = dao.query(MealEntry.class,
                "select e from MealEntry e where e.month=?1 order by e.day, e.userId", m);
        return Views.map("month", m, "state", settings.monthState(m),
                "entries", entries.stream().map(Views::meal).toList(),
                "meals", matrix(m, entries));
    }

    /** Latest recorded reason per persisted entry on the selected day. */
    @GetMapping("/reasons")
    public Map<String, Object> reasons(@RequestParam String month, @RequestParam int day) {
        requireAdmin();
        checkDay(month, day);
        List<MealEntry> entries = dao.query(MealEntry.class,
                "select e from MealEntry e where e.month=?1 and e.day=?2", month, day);
        String date = month + "-" + String.format(Locale.ROOT, "%02d", day);
        List<ActivityLog> logs = dao.query(ActivityLog.class,
                "select a from ActivityLog a where a.module='meal' and a.month=?1 "
                        + "and a.reason is not null order by a.id desc", month);
        Map<Long, String> reasons = new LinkedHashMap<>();
        Map<Long, String> targets = new HashMap<>();
        Map<String, Integer> nameCounts = new HashMap<>();
        for (AppUser user : dao.all(AppUser.class)) {
            targets.put(user.id, user.name + " · " + date);
            nameCounts.merge(user.name + " · " + date, 1, Integer::sum);
        }
        for (MealEntry entry : entries) {
            String target = targets.get(entry.userId);
            for (ActivityLog log : logs) {
                boolean matches = Objects.equals(entry.id, log.recordId)
                        || (log.recordId == null && Objects.equals(target, log.target)
                            && nameCounts.getOrDefault(target, 0) == 1);
                if (matches && !log.reason.isBlank()) {
                    reasons.put(entry.userId, log.reason);
                    break;
                }
            }
        }
        return Views.map("reasons", reasons);
    }

    /** {userId: [day1..dayN]} matrix, as the frontend meal sheet uses. */
    public Map<String, Object> matrix(String month, List<MealEntry> entries) {
        int days = Views.parseMonth(month).lengthOfMonth();
        Map<String, Object> out = new LinkedHashMap<>();
        for (MealEntry e : entries) {
            @SuppressWarnings("unchecked")
            List<Double> row = (List<Double>) out.computeIfAbsent(String.valueOf(e.userId),
                    k -> new ArrayList<>(Collections.nCopies(days, 0.0)));
            if (e.day >= 1 && e.day <= days) row.set(e.day - 1, e.value);
        }
        return out;
    }

    @PutMapping("/day")
    public Map<String, Object> putDay(@Valid @RequestBody Dtos.MealDayRequest r) {
        AuthPrincipal actor = me();
        checkDay(r.month(), r.day());
        settings.assertMonthWritable(r.month(), r.reason());
        // Pre-validate every target so an OFF user rejects the whole request
        // before anything is written (no partial day update).
        Map<Long, AppUser> loaded = usersByIds(
                r.entries().stream().map(Dtos.MealEntryInput::userId).toList());
        Map<Long, AppUser> targets = new LinkedHashMap<>();
        for (Dtos.MealEntryInput in : r.entries()) {
            checkValue(in.value());
            targets.computeIfAbsent(in.userId(), id -> mealSheetTarget(loaded.get(id)));
        }
        var existing = existingMeals(r.month(), r.day(), r.day(), targets.keySet());
        int changed = 0;
        Set<Long> changedUsers = new LinkedHashSet<>();
        for (Dtos.MealEntryInput in : r.entries())
            if (setMeal(existing, r.month(), r.day(), targets.get(in.userId()), in.value(), r.reason())) {
                changed++; changedUsers.add(in.userId());
            }
        if (changed > 0) notifyMealChange(actor, r.month(),
                AdminNotificationService.dateLabel(r.month(), r.day()), changedUsers.size(), changed);
        return Views.map("ok", true, "changed", changed);
    }

    /** Apply a value across a day range for the given users, or everyone on the roster (all=true). */
    @PostMapping("/range")
    public Map<String, Object> range(@Valid @RequestBody Dtos.MealRangeRequest r) {
        AuthPrincipal actor = me();
        checkValue(r.value());
        if (r.fromDay() > r.toDay()) throw ApiException.bad("fromDay must be <= toDay.");
        checkDay(r.month(), r.fromDay()); checkDay(r.month(), r.toDay());
        settings.assertMonthWritable(r.month(), r.reason());
        List<AppUser> targets;
        if (Boolean.TRUE.equals(r.all())) {
            // Apply-all = meal-sheet roster only (ON, active, not deleted).
            // OFF users with historical data stay visible in calc, but are
            // never written by apply-all.
            targets = dao.all(AppUser.class).stream()
                    .filter(u -> !Boolean.TRUE.equals(u.deleted) && "active".equals(u.status)
                            && Boolean.TRUE.equals(u.mealSheetEnabled))
                    .toList();
        } else {
            if (r.userIds() == null || r.userIds().isEmpty())
                throw ApiException.bad("Provide userIds or all=true.");
            Map<Long, AppUser> loaded = usersByIds(r.userIds());
            targets = r.userIds().stream().map(id -> mealSheetTarget(loaded.get(id))).toList();
        }
        var existing = existingMeals(r.month(), r.fromDay(), r.toDay(), targets.stream().map(u -> u.id).distinct().toList());
        int changed = 0;
        Set<Long> changedUsers = new LinkedHashSet<>();
        for (AppUser target : targets)
            for (int d = r.fromDay(); d <= r.toDay(); d++)
                if (setMeal(existing, r.month(), d, target, r.value(), r.reason())) {
                    changed++; changedUsers.add(target.id);
                }
        // One summarized bell notification for the whole apply-all/range fill.
        if (changed > 0) notifyMealChange(actor, r.month(),
                AdminNotificationService.rangeLabel(r.month(), r.fromDay(), r.toDay()),
                changedUsers.size(), changed);
        return Views.map("ok", true, "changed", changed, "users", targets.size());
    }

    /** One bell notification per meal action to all admins except the actor. */
    private void notifyMealChange(AuthPrincipal actor, String month, String when, int members, int cells) {
        String summary = actor.name() + " updated meals (" + members
                + (members == 1 ? " member, " : " members, ") + when + ")";
        adminNotify.notifyAdmins(actor.id(), "meal-update", summary,
                summary + ". " + cells + (cells == 1 ? " entry" : " entries") + " changed.",
                "meals@" + month);
    }

    private void checkValue(double v) {
        if (v < 0 || v > 5 || Math.abs(v * 4 - Math.round(v * 4)) > 1e-9)
            throw ApiException.bad("Meal value must be 0–5 in 0.25 steps.");
    }

    private Map<Long, AppUser> usersByIds(Collection<Long> ids) {
        Map<Long, AppUser> byId = new HashMap<>();
        if (ids == null || ids.isEmpty()) return byId;
        List<Long> distinct = ids.stream().filter(Objects::nonNull).distinct().toList();
        if (distinct.isEmpty()) return byId;
        dao.query(AppUser.class, "select u from AppUser u where u.id in ?1", distinct)
                .forEach(u -> byId.put(u.id, u));
        return byId;
    }

    /** Same rules as Base#rosterUserOr400 + the meal-sheet ON gate, from a preloaded row. */
    private AppUser mealSheetTarget(AppUser u) {
        if (u == null || Boolean.TRUE.equals(u.deleted)) throw ApiException.notFound("User");
        if ("pending".equals(u.status))
            throw ApiException.bad("Pending users cannot be added to the meal sheet.");
        if ("blocked".equals(u.status))
            throw ApiException.bad("Blocked users cannot be added to the meal sheet.");
        if (!"active".equals(u.status))
            throw ApiException.bad(u.name + " is not an active user and cannot receive meals.");
        if (!Boolean.TRUE.equals(u.mealSheetEnabled))
            throw new ApiException(403, "MEAL_SHEET_DISABLED",
                    u.name + " is not on the meal sheet (mealSheetEnabled=false). "
                            + "A Super Admin or Manager must enable 'Add to meal sheet' for them first.");
        return u;
    }

    private record MealCell(Long userId, int day) {}

    private Map<MealCell, MealEntry> existingMeals(String month, int fromDay, int toDay, Collection<Long> userIds) {
        Map<MealCell, MealEntry> existing = new HashMap<>();
        if (userIds.isEmpty()) return existing;
        dao.query(MealEntry.class, "select e from MealEntry e where e.month=?1 and e.day between ?2 and ?3 "
                        + "and e.userId in ?4", month, fromDay, toDay, userIds)
                .forEach(entry -> existing.put(new MealCell(entry.userId, entry.day), entry));
        return existing;
    }

    private boolean setMeal(Map<MealCell, MealEntry> existing, String month, int day, AppUser target,
                            double value, String reason) {
        MealCell cell = new MealCell(target.id, day);
        MealEntry e = existing.get(cell);
        double before = e == null ? 0 : e.value;
        if (Math.abs(before - value) < 1e-9) return false;
        if (e == null) {
            e = new MealEntry(); e.month = month; e.day = day; e.userId = target.id;
            existing.put(cell, e);
        }
        e.value = value;
        dao.save(e);
        audit.log(value == 0 ? "Meal delete" : (before == 0 ? "Meal add" : "Meal edit"), "meal",
                target.name + " · " + month + "-" + String.format("%02d", day),
                String.valueOf(before), String.valueOf(value), reason, month, e.id);
        return true;
    }
}
