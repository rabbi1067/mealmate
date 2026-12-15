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
 * Retain financial records and audit history for historical corrections.
 * Purge old notifications and expired authentication records using the Dhaka clock.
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

    /** Testable cutoff for notification cleanup. Financial history is retained. */
    @Transactional
    public Map<String, Integer> purgeForYear(int currentYear) {
        return purgeForYear(currentYear, Instant.now(clock));
    }

    private Map<String, Integer> purgeForYear(int currentYear, Instant now) {
        String cutoffMonth = (currentYear - 1) + "-01";               // keep >= this month
        Instant cutoffInstant = LocalDate.of(currentYear - 1, 1, 1)
                .atStartOfDay(Views.DHAKA).toInstant();               // keep >= this instant
        Map<String, Integer> counts = new LinkedHashMap<>();
        // Keep financial history and its audit trail available for past-year corrections.
        for (String key : new String[] {"meals", "bazar", "boroBazar", "bazarDates", "slips",
                "payments", "roomBills", "roomPayments", "activityLogs"}) {
            counts.put(key, 0);
        }
        counts.put("notifications", dao.update("delete from Notification e where e.createdAt < ?1", cutoffInstant));
        counts.put("expiredRefreshTokens", dao.update(
                "delete from RefreshToken e where e.expiresAt < ?1 or e.revoked = true", now));
        counts.put("expiredPasswordResets", dao.update(
                "delete from PasswordReset e where e.expiresAt < ?1 or e.used = true", now));
        int total = counts.values().stream().mapToInt(Integer::intValue).sum();
        log.info("Retention purge for year {} (cutoff {}): deleted {} rows {}", currentYear, cutoffMonth, total, counts);
        return counts;
    }
}
