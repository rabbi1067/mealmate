package com.mealmate.service;

import com.mealmate.domain.AppSetting;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.web.ApiException;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Key/value settings + the month-lock rule from the UI (closeDay grace period). */
@Service
public class SettingsService {
    public static final String EMAIL_REMINDERS = "bazar_email_reminders";
    public static final String BUDGET = "budget";
    public static final String CLOSE_DAY = "close_day";

    private final Dao dao;
    private final Clock clock;
    public SettingsService(Dao dao, Clock clock) { this.dao = dao; this.clock = clock; }

    public String get(String key, String fallback) {
        AppSetting s = dao.one(AppSetting.class, "select s from AppSetting s where s.key=?1", key);
        return s == null || s.value == null ? fallback : s.value;
    }
    public void set(String key, String value) {
        AppSetting s = dao.one(AppSetting.class, "select s from AppSetting s where s.key=?1", key);
        if (s == null) { s = new AppSetting(); s.key = key; }
        s.value = value;
        dao.save(s);
    }
    public boolean emailRemindersEnabled() { return "true".equalsIgnoreCase(get(EMAIL_REMINDERS, "false")); }
    public double budget() { try { return Double.parseDouble(get(BUDGET, "0")); } catch (Exception e) { return 0; } }
    public int closeDay() {
        try { int d = Integer.parseInt(get(CLOSE_DAY, "1")); return Math.min(28, Math.max(1, d)); }
        catch (Exception e) { return 1; }
    }
    public Map<String, Object> view() {
        return view(dao.all(AppSetting.class));
    }

    /** Same view when the caller already loaded all settings rows (bootstrap parallel load). */
    public Map<String, Object> view(List<AppSetting> rows) {
        Map<String, String> vals = new HashMap<>();
        for (AppSetting s : rows) {
            if (s.key != null && s.value != null) vals.put(s.key, s.value);
        }
        boolean emailReminders = "true".equalsIgnoreCase(vals.getOrDefault(EMAIL_REMINDERS, "false"));
        double budget;
        try { budget = Double.parseDouble(vals.getOrDefault(BUDGET, "0")); }
        catch (Exception e) { budget = 0; }
        int closeDay;
        try { closeDay = Math.min(28, Math.max(1, Integer.parseInt(vals.getOrDefault(CLOSE_DAY, "1")))); }
        catch (Exception e) { closeDay = 1; }
        return Views.map("emailReminders", emailReminders,
                "bazarEmailReminders", emailReminders,
                "budget", budget, "closeDay", closeDay);
    }

    /**
     * Month lock (UI mState): current/future month open; previous month in grace until
     * closeDay; anything older closed. Closed month: members cannot edit at all,
     * super/manager may edit only with a reason (recorded in the activity log).
     */
    public String monthState(String month) {
        return monthState(month, closeDay());
    }
    /** Same rule when the caller already loaded {@link #view()} (avoids a second settings query). */
    public String monthState(String month, int closeDay) {
        YearMonth ym = Views.parseMonth(month);
        YearMonth cur = YearMonth.now(clock);
        if (!ym.isBefore(cur)) return "open";
        if (ym.equals(cur.minusMonths(1)) && LocalDate.now(clock).getDayOfMonth() < closeDay) return "grace";
        return "closed";
    }
    public void assertMonthWritable(String month, String reason) {
        if (Views.parseMonth(month).isAfter(YearMonth.now(clock)))
            throw ApiException.bad("Future months cannot be edited.");
        if (!"closed".equals(monthState(month))) return;
        AuthPrincipal p = AuthPrincipal.current();
        if (p == null || p.isMember())
            throw ApiException.forbidden("This month is closed and locked for members.");
        if (reason == null || reason.isBlank())
            throw ApiException.bad("A reason is required to edit a closed month.");
    }
}
