package com.mealmate.service;

import com.mealmate.domain.*;
import com.mealmate.repo.Dao;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * Settlement / dashboard maths, matching the UI:
 *   mealRate = (member bazar + boro bazar) / total meals
 *   due      = meal cost - member bazar spend - payments
 * Roster = mealSheetEnabled users OR users with data that month; pending excluded.
 */
@Service
public class CalcService {
    private final Dao dao;
    private final SettingsService settings;
    public CalcService(Dao dao, SettingsService settings) { this.dao = dao; this.settings = settings; }

    public List<UserSummary> roster(List<UserSummary> allUsers, List<MealEntry> meals, List<BazarEntry> bazar, List<Payment> payments) {
        Set<Long> hasData = new HashSet<>();
        meals.forEach(e -> hasData.add(e.userId));
        bazar.forEach(e -> hasData.add(e.userId));
        payments.forEach(e -> hasData.add(e.userId));
        List<UserSummary> out = new ArrayList<>();
        for (UserSummary u : allUsers) {
            if (Boolean.TRUE.equals(u.deleted) || "pending".equals(u.status)) continue;
            if (Boolean.TRUE.equals(u.mealSheetEnabled) || hasData.contains(u.id)) out.add(u);
        }
        return out;
    }

    /** Metadata-only user rows: the photo blob/password hash are never needed for maths. */
    private List<UserSummary> allUserMeta() {
        return dao.query(UserSummary.class, UserSummary.SELECT + " order by u.id");
    }

    public List<UserSummary> roster(String month, List<MealEntry> meals, List<BazarEntry> bazar, List<Payment> payments) {
        return roster(allUserMeta(), meals, bazar, payments);
    }

    public Map<String, Object> settlement(String month) {
        Views.parseMonth(month);
        List<MealEntry> meals = dao.query(MealEntry.class, "select e from MealEntry e where e.month=?1", month);
        List<BazarEntry> bazar = dao.query(BazarEntry.class, "select e from BazarEntry e where e.month=?1", month);
        List<BoroBazar> boro = dao.query(BoroBazar.class, "select e from BoroBazar e where e.month=?1", month);
        List<Payment> payments = dao.query(Payment.class, "select e from Payment e where e.month=?1", month);
        return settlement(month, allUserMeta(), meals, bazar, boro, payments);
    }

    public Map<String, Object> settlement(String month, List<UserSummary> allUsers, List<MealEntry> meals,
                                          List<BazarEntry> bazar, List<BoroBazar> boro, List<Payment> payments) {
        Views.parseMonth(month);
        List<UserSummary> roster = roster(allUsers, meals, bazar, payments);

        double totalMeals = meals.stream().mapToDouble(e -> e.value).sum();
        double memberBazar = bazar.stream().mapToDouble(e -> e.amount).sum();
        double boroTotal = boro.stream().mapToDouble(e -> e.amount).sum();
        double totalCost = memberBazar + boroTotal;
        double rate = totalMeals > 0 ? totalCost / totalMeals : 0;
        double totalPaid = payments.stream().mapToDouble(e -> e.amount).sum();

        Map<Long, Double> mealsByUser = new HashMap<>();
        for (MealEntry e : meals) mealsByUser.merge(e.userId, e.value, Double::sum);
        Map<Long, Double> bazarByUser = new HashMap<>();
        for (BazarEntry e : bazar) bazarByUser.merge(e.userId, e.amount, Double::sum);
        Map<Long, Double> paidByUser = new HashMap<>();
        for (Payment e : payments) paidByUser.merge(e.userId, e.amount, Double::sum);

        List<Map<String, Object>> rows = new ArrayList<>();
        double allocatedMeals = 0;
        long allocatedCents = 0;
        roster.sort(Comparator.comparing(u -> u.id));
        for (UserSummary u : roster) {
            double m = mealsByUser.getOrDefault(u.id, 0.0);
            double sp = bazarByUser.getOrDefault(u.id, 0.0);
            double paid = paidByUser.getOrDefault(u.id, 0.0);
            // Allocate cumulative shares to whole paisa so member costs reconcile.
            allocatedMeals += m;
            long targetCents = Math.round(allocatedMeals * rate * 100);
            double cost = (targetCents - allocatedCents) / 100.0;
            allocatedCents = targetCents;
            double balance = Views.round2(paid + sp - cost);
            rows.add(Views.map("userId", u.id, "name", u.name, "role", u.role,
                    "meals", Views.round2(m), "bazarSpent", Views.round2(sp), "paid", Views.round2(paid),
                    "mealCost", Views.round2(cost), "due", Views.round2(-balance),
                    "balanceIncludingBazar", balance));
        }
        return Views.map("month", month, "mealRate", Views.round2(rate),
                "totalMeals", Views.round2(totalMeals), "memberBazarTotal", Views.round2(memberBazar),
                "boroBazarTotal", Views.round2(boroTotal), "totalCost", Views.round2(totalCost),
                "totalPaid", Views.round2(totalPaid),
                "outstanding", Views.round2(rows.stream().mapToDouble(r -> Math.max(0, (Double) r.get("due"))).sum()),
                "rows", rows);
    }

    public Map<String, Object> room(String month) {
        return room(month, allUserMeta());
    }

    /** Same as {@link #room(String)} but reuses already-loaded users (bootstrap). */
    public Map<String, Object> room(String month, List<UserSummary> allUsers) {
        Views.parseMonth(month);
        List<RoomBill> bills = dao.query(RoomBill.class,
                "select e from RoomBill e where e.month=?1 order by e.id", month);
        List<RoomPayment> pays = dao.query(RoomPayment.class, "select e from RoomPayment e where e.month=?1", month);
        return room(month, allUsers, bills, pays);
    }

    /** Room maths over preloaded rows so bootstrap can fetch them in parallel. */
    public Map<String, Object> room(String month, List<UserSummary> allUsers,
                                    List<RoomBill> bills, List<RoomPayment> pays) {
        Views.parseMonth(month);
        List<UserSummary> active = allUsers.stream()
                .filter(u -> !Boolean.TRUE.equals(u.deleted) && "active".equals(u.status) && Boolean.TRUE.equals(u.mealSheetEnabled))
                .toList();

        Map<Long, List<Long>> participants = new LinkedHashMap<>();
        for (RoomBill b : bills) {
            List<Long> p = Boolean.TRUE.equals(b.autoSplit)
                    ? active.stream().map(u -> u.id).toList() : Views.parseIds(b.participantIds);
            participants.put(b.id, p);
        }

        // Every active meal-sheet user is in the room roster for every month,
        // even before joining a bill or making a room payment.
        List<Map<String, Object>> rows = new ArrayList<>();
        for (UserSummary u : active) {
            Map<String, Object> shares = new LinkedHashMap<>();
            double tot = 0;
            for (RoomBill b : bills) {
                double s = Views.roomShare(b, u.id, participants.get(b.id));
                shares.put(String.valueOf(b.id), Views.round2(s)); tot += s;
            }
            double paid = pays.stream().filter(p -> p.userId.equals(u.id)).mapToDouble(p -> p.amount).sum();
            rows.add(Views.map("userId", u.id, "name", u.name, "shares", shares,
                    "total", Views.round2(tot), "paid", Views.round2(paid), "due", Views.round2(tot - paid)));
        }
        double total = bills.stream().mapToDouble(Views::roomBillTotal).sum();
        double paid = pays.stream().mapToDouble(p -> p.amount).sum();
        Map<String, Object> paidMap = new LinkedHashMap<>();
        pays.forEach(p -> paidMap.put(String.valueOf(p.userId), p.amount));
        return Views.map("items", bills.stream().map(Views::roomBill).toList(), "paid", paidMap,
                "rows", rows, "total", Views.round2(total), "collected", Views.round2(paid),
                "outstanding", Views.round2(total - paid));
    }

    public Map<String, Object> dashboard(String month) {
        Map<String, Object> s = settlement(month);
        Map<String, Object> r = room(month);
        return Views.map("month", month, "mealRate", s.get("mealRate"), "totalMeals", s.get("totalMeals"),
                "totalCost", s.get("totalCost"), "memberBazarTotal", s.get("memberBazarTotal"),
                "boroBazarTotal", s.get("boroBazarTotal"), "totalPaid", s.get("totalPaid"),
                "outstanding", s.get("outstanding"), "rows", s.get("rows"),
                "rosterCount", ((List<?>) s.get("rows")).size(),
                "budget", Views.round2(settings.budget()),
                "roomTotal", r.get("total"), "roomCollected", r.get("collected"),
                "roomOutstanding", r.get("outstanding"));
    }

    /**
     * Analytics aggregates for one month, all computed server-side from the DB.
     * Empty month/DB returns zeros and empty rows (daily series is zero-filled),
     * never sample data. Shape documented in README-backend.md.
     */
    public Map<String, Object> analytics(String month) {
        Map<String, Object> s = settlement(month);
        Map<String, Object> r = room(month);
        int days = Views.parseMonth(month).lengthOfMonth();
        List<MealEntry> meals = dao.query(MealEntry.class, "select e from MealEntry e where e.month=?1", month);
        List<BazarEntry> bazar = dao.query(BazarEntry.class, "select e from BazarEntry e where e.month=?1", month);
        List<BoroBazar> boro = dao.query(BoroBazar.class, "select e from BoroBazar e where e.month=?1", month);
        List<Map<String, Object>> daily = new ArrayList<>();
        for (int d = 1; d <= days; d++) {
            final int day = d;
            daily.add(Views.map("day", day,
                    "meals", Views.round2(meals.stream().filter(e -> e.day == day).mapToDouble(e -> e.value).sum()),
                    "bazar", Views.round2(bazar.stream().filter(e -> e.day == day).mapToDouble(e -> e.amount).sum()),
                    "boroBazar", Views.round2(boro.stream().filter(e -> e.day == day).mapToDouble(e -> e.amount).sum())));
        }
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rows = (List<Map<String, Object>>) s.get("rows");
        int roster = rows.size();
        double totalMeals = (Double) s.get("totalMeals");
        double totalCost = (Double) s.get("totalCost");
        double budget = settings.budget();
        String prevMonth = Views.parseMonth(month).minusMonths(1).toString();
        Map<String, Object> prev = settlement(prevMonth);
        return Views.map("month", month,
                "mealRate", s.get("mealRate"), "totalMeals", s.get("totalMeals"),
                "totalCost", s.get("totalCost"), "memberBazarTotal", s.get("memberBazarTotal"),
                "boroBazarTotal", s.get("boroBazarTotal"), "totalPaid", s.get("totalPaid"),
                "outstanding", s.get("outstanding"),
                "rosterCount", roster,
                "avgMealsPerMember", Views.round2(roster == 0 ? 0 : totalMeals / roster),
                "avgCostPerMember", Views.round2(roster == 0 ? 0 : totalCost / roster),
                "budget", Views.round2(budget),
                "budgetUsedPercent", Views.round2(budget > 0 ? totalCost * 100.0 / budget : 0),
                "roomTotal", r.get("total"), "roomCollected", r.get("collected"),
                "roomOutstanding", r.get("outstanding"),
                "daily", daily, "rows", rows,
                "previousMonth", Views.map("month", prevMonth, "mealRate", prev.get("mealRate"),
                        "totalMeals", prev.get("totalMeals"), "totalCost", prev.get("totalCost"),
                        "totalPaid", prev.get("totalPaid")));
    }
}
