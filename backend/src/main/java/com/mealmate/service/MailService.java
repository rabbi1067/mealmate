package com.mealmate.service;

import com.mealmate.domain.AppUser;
import com.mealmate.domain.BazarDate;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

/**
 * SMTP via MAIL_HOST/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD (app password) + MAIL_FROM.
 * For inbox (not spam) delivery the sending domain needs SPF + DKIM + DMARC — see README.
 * Failures are logged and reported as false; they never crash callers/schedulers.
 *
 * Branding: MealMate — "ENGINEER BROTHERS", deep green #2F4A33 with a coral
 * accent, in both the HTML mail and the plain-text fallback. The logo image
 * is included only when MAIL_LOGO_URL points at a hosted (http/https) logo;
 * otherwise clean text branding is used — never a broken attachment/image.
 */
@Service
public class MailService {
    private static final Logger log = LoggerFactory.getLogger(MailService.class);
    public static final String BRAND = "MealMate";
    public static final String TAGLINE = "ENGINEER BROTHERS";
    public static final String GREEN = "#2F4A33";
    public static final String CORAL = "#E8694D";

    private final ObjectProvider<JavaMailSender> sender;
    private final String host;
    private final String from;
    private final String logoUrl;

    public MailService(ObjectProvider<JavaMailSender> sender,
                       @Value("${spring.mail.host:}") String host,
                       @Value("${mealmate.mail-from:${spring.mail.username:}}") String from,
                       @Value("${mealmate.mail-logo-url:}") String logoUrl) {
        this.sender = sender; this.host = host; this.from = from;
        this.logoUrl = logoUrl == null ? "" : logoUrl.trim();
    }

    public boolean configured() { return host != null && !host.isBlank() && sender.getIfAvailable() != null; }

    public boolean sendBazarReminder(AppUser u, BazarDate d, String startDate) {
        return send(u.email, reminderSubject(startDate),
                reminderText(u.name, d, startDate), reminderHtml(u.name, d, startDate, logoUrl));
    }

    public boolean sendPasswordReset(AppUser u, String code) {
        String subject = BRAND + " | Password reset code";
        String text = headerText() + "Hello " + u.name + ",\n\nYour MealMate password reset code is: " + code
                + "\nIt expires in 15 minutes. If you did not request this, ignore this email.\n"
                + footerText();
        String html = wrapHtml(logoUrl, "Password reset",
                "<p style=\"margin:0 0 12px\">Hello <b>" + esc(u.name) + "</b>, your reset code is:</p>"
                + "<p style=\"font-size:28px;letter-spacing:4px;margin:0 0 12px;color:" + GREEN + "\"><b>"
                + esc(code) + "</b></p>"
                + "<p style=\"margin:0\">It expires in 15 minutes. If you did not request this, ignore this email.</p>");
        return send(u.email, subject, text, html);
    }

    // ---------- branded templates (static so tests can render without SMTP) ----------

    public static String reminderSubject(String startDate) {
        return BRAND + " | Bazar duty reminder — starts tomorrow, " + startDate;
    }

    public static String reminderText(String name, BazarDate d, String startDate) {
        return headerText()
                + "Hello " + name + ",\n\n"
                + "This is a friendly reminder from MealMate that your bazar duty starts tomorrow, "
                + startDate + " (days " + d.fromDay + "–" + d.toDay + " of " + d.month + ").\n\n"
                + "Please plan the shopping and keep the slips so the month's accounts stay accurate.\n"
                + footerText();
    }

    public static String reminderHtml(String name, BazarDate d, String startDate, String logoUrl) {
        return wrapHtml(logoUrl, "Bazar duty reminder",
                "<p style=\"margin:0 0 12px\">Hello <b>" + esc(name) + "</b>,</p>"
                + "<p style=\"margin:0 0 12px\">Your bazar duty starts <b>tomorrow, " + esc(startDate)
                + "</b> (days " + d.fromDay + "&ndash;" + d.toDay + " of " + esc(d.month) + ").</p>"
                + "<p style=\"margin:0\">Please plan the shopping and keep the slips so the month's "
                + "accounts stay accurate.</p>");
    }

    private static String headerText() {
        return BRAND + "\n" + TAGLINE + "\n----------------------------------------\n\n";
    }

    private static String footerText() {
        return "\nThank you,\n" + BRAND + "\n" + TAGLINE + "\n";
    }

    /** Green brand header + coral accent bar + body + tagline footer. Logo only if hosted URL. */
    static String wrapHtml(String logoUrl, String heading, String bodyHtml) {
        String logo = isHostedUrl(logoUrl)
                ? "<img src=\"" + esc(logoUrl.trim()) + "\" alt=\"" + BRAND
                        + "\" height=\"48\" style=\"display:block;margin:0 0 10px\"/>"
                : "";
        return "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#1c2b22;max-width:520px;"
                + "margin:0 auto;border:1px solid #e3e8e3;border-radius:10px;overflow:hidden\">"
                + "<div style=\"background:" + GREEN + ";color:#ffffff;padding:20px 24px\">"
                + logo
                + "<div style=\"font-size:24px;font-weight:bold;line-height:1.2\">" + BRAND + "</div>"
                + "<div style=\"font-size:11px;letter-spacing:3px;color:" + CORAL + ";margin-top:4px\">"
                + TAGLINE + "</div></div>"
                + "<div style=\"height:4px;background:" + CORAL + "\"></div>"
                + "<div style=\"padding:20px 24px\">"
                + "<h2 style=\"color:" + GREEN + ";margin:0 0 14px;font-size:18px\">" + esc(heading) + "</h2>"
                + bodyHtml
                + "<p style=\"margin:18px 0 0\">Thank you,<br/><b>" + BRAND + "</b></p></div>"
                + "<div style=\"padding:12px 24px;background:#f4f6f4;color:#5b6b5f;font-size:11px;"
                + "letter-spacing:2px;text-align:center\">" + BRAND + " &middot; " + TAGLINE + "</div>"
                + "</div>";
    }

    static boolean isHostedUrl(String url) {
        if (url == null) return false;
        String u = url.trim().toLowerCase();
        return u.startsWith("https://") || u.startsWith("http://");
    }

    private boolean send(String to, String subject, String text, String html) {
        if (!configured()) { log.info("Mail not configured; skipping email to {}", to); return false; }
        try {
            MimeMessage msg = sender.getObject().createMimeMessage();
            MimeMessageHelper h = new MimeMessageHelper(msg, true, "UTF-8");
            if (from != null && !from.isBlank()) h.setFrom(from, BRAND);
            h.setTo(to); h.setSubject(subject); h.setText(text, html); // text = plain fallback, html = branded
            sender.getObject().send(msg);
            return true;
        } catch (Exception e) {
            log.error("Failed to send email to {}: {}", to, e.getMessage());
            return false;
        }
    }
    private static String esc(String s) {
        return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;");
    }
}
