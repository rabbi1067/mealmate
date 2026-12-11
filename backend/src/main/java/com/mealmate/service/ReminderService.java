package com.mealmate.service;

import com.mealmate.domain.AppUser;
import com.mealmate.domain.BazarDate;
import com.mealmate.domain.Notification;
import com.mealmate.repo.Dao;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Bazar-duty reminder, daily (Asia/Dhaka): duties starting tomorrow get an in-app bell
 * notification always; email only when the Super Admin toggle is ON. Both deduped by a
 * unique key (bazar-reminder:{assignmentId}:{startDate}) so a duty is reminded once.
 */
@Service
public class ReminderService {
    private static final Logger log = LoggerFactory.getLogger(ReminderService.class);
    private final Dao dao;
    private final SettingsService settings;
    private final MailService mail;
    private final BazarDateService bazarDates;
    private final AuditService audit;
    private final Clock clock;

    public ReminderService(Dao dao, SettingsService settings, MailService mail,
                           BazarDateService bazarDates, AuditService audit, Clock clock) {
        this.dao = dao; this.settings = settings; this.mail = mail;
        this.bazarDates = bazarDates; this.audit = audit; this.clock = clock;
    }

    @Scheduled(cron = "0 0 9 * * *", zone = "Asia/Dhaka")
    @Transactional
    public void scheduled() {
        try { runForDate(LocalDate.now(clock)); }
        catch (Exception e) { log.error("Bazar reminder job failed", e); }
    }

    @Transactional
    public Map<String, Integer> runForDate(LocalDate today) {
        LocalDate tomorrow = today.plusDays(1);
        String month = YearMonth.from(tomorrow).toString();
        // Effective duties: inherited (carry-forward) ranges remind too.
        List<BazarDate> duties = bazarDates.effective(month).stream()
                .filter(d -> d.fromDay == tomorrow.getDayOfMonth()).toList();
        int notified = 0, emailed = 0;
        for (BazarDate d : duties) {
            AppUser u = dao.find(AppUser.class, d.userId);
            if (u == null || Boolean.TRUE.equals(u.deleted) || !"active".equals(u.status)) continue;
            String dedupe = "bazar-reminder:" + d.userId + ":" + tomorrow;
            Notification n = dao.one(Notification.class,
                    "select e from Notification e where e.dedupeKey=?1", dedupe);
            if (n == null) {
                n = new Notification();
                n.userId = u.id; n.type = "bazar-reminder";
                n.title = "Bazar duty starts tomorrow";
                n.body = "Your bazar duty (" + d.fromDay + "–" + d.toDay + " " + d.month + ") starts tomorrow, " + tomorrow + ".";
                n.link = "bazar"; n.dedupeKey = dedupe;
                dao.save(n); notified++;
            }
            if (settings.emailRemindersEnabled() && n.emailSentAt == null) {
                boolean sent = false;
                try {
                    sent = mail.sendBazarReminder(u, d, tomorrow.toString());
                    if (sent) { n.emailSentAt = Instant.now(clock); dao.save(n); emailed++; }
                } catch (Exception e) {
                    log.error("Bazar reminder email failed for user {}", u.id, e);
                }
                // Every mail lands in the Activity Log (system actor; admin-visible).
                audit.logAsActor(null, "MealMate", "system", "Bazar reminder email", "bazar",
                        u.name + " · " + month, "—",
                        sent ? "Reminder email sent" : "Reminder email failed");
            }
        }
        Map<String, Integer> out = new LinkedHashMap<>();
        out.put("duties", duties.size()); out.put("notified", notified); out.put("emailed", emailed);
        log.info("Bazar reminders for {}: {}", tomorrow, out);
        return out;
    }
}
