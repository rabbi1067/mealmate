package com.mealmate.service;

import com.mealmate.domain.AppUser;
import com.mealmate.domain.Notification;
import com.mealmate.repo.Dao;
import org.springframework.stereotype.Service;

import java.time.YearMonth;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;

/**
 * Bell notifications to admins. When any user changes Meal Sheet or Bazar
 * entries (or a new registration arrives), every active Super Admin and
 * Manager except the actor gets ONE notification row per action — an
 * apply-all / range fill is a single summarized notification, never one
 * per cell. Follows the existing notification model (type + title + body
 * + link, as ReminderService writes): {@code type} is the machine key the
 * frontend can localize (meal-update / bazar-update / registration), the
 * title carries the human summary (actor + what changed), and
 * {@code link} is "page@YYYY-MM" so the UI can navigate to the month.
 * Caller owns the transaction (controllers are @Transactional), so the
 * notification commits or rolls back together with the change itself.
 */
@Service
public class AdminNotificationService {
    private final Dao dao;

    public AdminNotificationService(Dao dao) { this.dao = dao; }

    /** Notify all active super/manager users except {@code actorId}. Returns rows created. */
    public int notifyAdmins(Long actorId, String type, String title, String body, String link) {
        List<AppUser> admins = dao.query(AppUser.class,
                "select u from AppUser u where u.status='active' and u.deleted=false"
                        + " and u.role in ('super','manager') order by u.id");
        int created = 0;
        for (AppUser admin : admins) {
            if (actorId != null && actorId.equals(admin.id)) continue; // never notify the actor
            Notification n = new Notification();
            n.userId = admin.id;
            n.type = type;
            n.title = truncate(title, 200);
            n.body = truncate(body, 1000);
            n.link = link;
            dao.save(n);
            created++;
        }
        return created;
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }

    /** "12 Dec 2026" for a month key + day. */
    public static String dateLabel(String month, int day) {
        YearMonth ym = YearMonth.parse(month);
        return day + " " + ym.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + ym.getYear();
    }

    /** "1–7 Dec 2026" (or a single date when from == to). */
    public static String rangeLabel(String month, int fromDay, int toDay) {
        if (fromDay == toDay) return dateLabel(month, fromDay);
        YearMonth ym = YearMonth.parse(month);
        return fromDay + "–" + toDay + " "
                + ym.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + ym.getYear();
    }
}
