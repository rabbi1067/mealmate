package com.mealmate.service;

import com.mealmate.domain.AppSetting;
import com.mealmate.domain.BazarDate;
import com.mealmate.repo.Dao;
import org.springframework.stereotype.Service;

import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Bazar-duty carry-forward: duty ranges repeat automatically every month
 * until an admin changes them. December Shanto 1–7 means January Shanto 1–7
 * with no re-adding, across the year boundary too.
 *
 * How it works (no schema change):
 *  - A month with its own rows, or with the marker setting
 *    {@code bazar_dates_explicit:YYYY-MM}, is "explicit" and shows exactly
 *    its own rows (possibly none — an explicitly emptied month stays empty).
 *  - Any other month inherits the most recent earlier explicit month's
 *    ranges, clamped to its own last day (29–31 in February ends 28/29).
 *    If clamping would overlap two duties, the later duty starts the day
 *    after the earlier one ends, or is dropped if nothing remains —
 *    deterministic, never invalid, never overlapping.
 *  - Editing an inherited month materializes it first (copy-on-write):
 *    the effective ranges become real rows + the marker, so past months
 *    are untouched and later months inherit the new list.
 */
@Service
public class BazarDateService {
    static final String MARKER_PREFIX = "bazar_dates_explicit:";
    public static final int LOOKBACK_MONTHS = 24;

    private final Dao dao;
    public BazarDateService(Dao dao) { this.dao = dao; }

    /** Effective duties for a month: own rows, or inherited (transient, clamped). */
    public List<BazarDate> effective(String month) {
        List<BazarDate> own = rows(month);
        if (!own.isEmpty()) return own;

        List<BazarDate> range = sourceRange(month, false);
        return effective(month, range, dao.all(AppSetting.class));
    }

    /** All duty rows in the carry-forward lookback window for parallel bootstrap loading. */
    public List<BazarDate> lookbackRows(String month) {
        return sourceRange(month, true);
    }

    private List<BazarDate> sourceRange(String month, boolean includeMonth) {
        String earliest = YearMonth.parse(month).minusMonths(LOOKBACK_MONTHS).toString();
        return dao.query(BazarDate.class,
                "select e from BazarDate e where e.month >= ?1 and e.month " + (includeMonth ? "<= ?2" : "< ?2")
                        + " order by e.month, e.fromDay, e.id",
                earliest, month);
    }

    /**
     * Pure carry-forward resolution over already-loaded rows. {@code rangeRows}
     * may include the target month's own rows (bootstrap loads one range query);
     * {@code settingsRows} supplies the explicit-month markers.
     */
    public List<BazarDate> effective(String month, List<BazarDate> rangeRows, List<AppSetting> settingsRows) {
        List<BazarDate> own = new ArrayList<>();
        for (BazarDate e : rangeRows) if (month.equals(e.month)) own.add(e);
        if (!own.isEmpty()) return own;

        String earliest = YearMonth.parse(month).minusMonths(LOOKBACK_MONTHS).toString();
        String cutoff = earliest;
        for (AppSetting s : settingsRows == null ? Collections.<AppSetting>emptyList() : settingsRows) {
            if (s.key == null || !s.key.startsWith(MARKER_PREFIX)) continue;
            String markerMonth = s.key.substring(MARKER_PREFIX.length());
            if (markerMonth.compareTo(earliest) < 0 || markerMonth.compareTo(month) > 0) continue;
            if (markerMonth.compareTo(cutoff) > 0) cutoff = markerMonth;
        }
        // A marked month may have entries or may have been explicitly emptied.
        if (cutoff.equals(month)) return List.of();

        String sourceMonth = null;
        for (BazarDate e : rangeRows) {
            if (e.month == null || e.month.compareTo(cutoff) < 0 || e.month.compareTo(month) >= 0) continue;
            if (sourceMonth == null || e.month.compareTo(sourceMonth) > 0) sourceMonth = e.month;
        }
        if (sourceMonth == null) return List.of();
        final String src = sourceMonth;
        List<BazarDate> source = new ArrayList<>();
        for (BazarDate e : rangeRows) if (src.equals(e.month)) source.add(e);
        return clampCopy(source, month);
    }

    /**
     * Copy-on-write: make {@code month} explicit with its current effective
     * ranges as real rows. Returns the month's real rows afterwards.
     */
    public List<BazarDate> materialize(String month) {
        List<BazarDate> own = rows(month);
        if (!own.isEmpty() || isExplicit(month)) return own;
        List<BazarDate> out = new ArrayList<>();
        for (BazarDate e : effective(month)) {
            BazarDate copy = new BazarDate();
            copy.userId = e.userId; copy.month = month;
            copy.fromDay = e.fromDay; copy.toDay = e.toDay; copy.note = e.note;
            dao.save(copy);
            out.add(copy);
        }
        markExplicit(month);
        return out;
    }

    public void markExplicit(String month) {
        String key = MARKER_PREFIX + month;
        AppSetting s = dao.one(AppSetting.class, "select s from AppSetting s where s.key=?1", key);
        if (s == null) { s = new AppSetting(); s.key = key; }
        s.value = "1";
        dao.save(s);
    }

    public boolean isExplicit(String month) {
        return dao.one(AppSetting.class,
                "select s from AppSetting s where s.key=?1", MARKER_PREFIX + month) != null;
    }

    private List<BazarDate> rows(String month) {
        return dao.query(BazarDate.class,
                "select e from BazarDate e where e.month=?1 order by e.fromDay, e.id", month);
    }

    /** Clamp source ranges into the target month; resolve clamp-overlaps deterministically. */
    static List<BazarDate> clampCopy(List<BazarDate> src, String month) {
        int last = YearMonth.parse(month).lengthOfMonth();
        List<BazarDate> sorted = new ArrayList<>(src);
        sorted.sort(Comparator.comparingInt((BazarDate e) -> e.fromDay)
                .thenComparing(e -> e.id == null ? Long.MAX_VALUE : e.id));
        List<BazarDate> out = new ArrayList<>();
        int prevTo = 0;
        for (BazarDate e : sorted) {
            int from = Math.max(Math.min(e.fromDay, last), prevTo + 1);
            int to = Math.min(e.toDay, last);
            if (from > to) continue; // fully clamped/overlapped away
            BazarDate copy = new BazarDate();
            copy.id = e.id; // source id: edit/delete materializes then matches the copy
            copy.userId = e.userId; copy.month = month;
            copy.fromDay = from; copy.toDay = to; copy.note = e.note;
            copy.inherited = true;
            out.add(copy);
            prevTo = to;
        }
        return out;
    }
}
