package com.mealmate.service;

import com.mealmate.repo.Dao;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Data retention: keep 2 calendar years (current year + previous year, from the
 * Asia/Dhaka server clock). On Jan 1 the year that falls out of the window is
 * purged automatically. Users, settings and WiFi are kept.
 */
@Service
public class RetentionService {
    private static final Logger log = LoggerFactory.getLogger(RetentionService.class);
    private final Dao dao;
    private final Clock clock;
    public RetentionService(Dao dao, Clock clock) { this.dao = dao; this.clock = clock; }

    @Scheduled(cron = "0 30 3 * * *", zone = "Asia/Dhaka")
    @Transactional
    public void scheduledPurge() {
        try { purge(clock); }
        catch (Exception e) { log.error("Retention purge failed", e); }
    }

    @Transactional
    public Map<String, Integer> purge(Clock clock) {
        return purgeForYear(LocalDate.now(clock).getYear(), Instant.now(clock));
    }

    /** Testable cutoff: deletes transactional rows with month/date before Jan 1 of (currentYear-1). */
    @Transactional
    public Map<String, Integer> purgeForYear(int currentYear) {
        return purgeForYear(currentYear, Instant.now(clock));
    }

    private Map<String, Integer> purgeForYear(int currentYear, Instant now) {
        String cutoffMonth = (currentYear - 1) + "-01";               // keep >= this month
        Instant cutoffInstant = LocalDate.of(currentYear - 1, 1, 1)
                .atStartOfDay(Views.DHAKA).toInstant();               // keep >= this instant
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("meals", dao.update("delete from MealEntry e where e.month < ?1", cutoffMonth));
        counts.put("bazar", dao.update("delete from BazarEntry e where e.month < ?1", cutoffMonth));
        counts.put("boroBazar", dao.update("delete from BoroBazar e where e.month < ?1", cutoffMonth));
        counts.put("bazarDates", dao.update("delete from BazarDate e where e.month < ?1", cutoffMonth));
        counts.put("slips", dao.update("delete from Slip e where e.month < ?1", cutoffMonth));
        counts.put("payments", dao.update("delete from Payment e where e.month < ?1", cutoffMonth));
        counts.put("roomBills", dao.update("delete from RoomBill e where e.month < ?1", cutoffMonth));
        counts.put("roomPayments", dao.update("delete from RoomPayment e where e.month < ?1", cutoffMonth));
        counts.put("notifications", dao.update("delete from Notification e where e.createdAt < ?1", cutoffInstant));
        counts.put("activityLogs", dao.update("delete from ActivityLog e where e.createdAt < ?1", cutoffInstant));
        counts.put("expiredRefreshTokens", dao.update(
                "delete from RefreshToken e where e.expiresAt < ?1 or e.revoked = true", now));
        counts.put("expiredPasswordResets", dao.update(
                "delete from PasswordReset e where e.expiresAt < ?1 or e.used = true", now));
        int total = counts.values().stream().mapToInt(Integer::intValue).sum();
        log.info("Retention purge for year {} (cutoff {}): deleted {} rows {}", currentYear, cutoffMonth, total, counts);
        return counts;
    }
}
