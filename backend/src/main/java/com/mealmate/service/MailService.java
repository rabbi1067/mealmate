package com.mealmate.service;

import com.mealmate.domain.AppUser;
import com.mealmate.domain.BazarDate;
import jakarta.annotation.PostConstruct;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.util.Locale;

/**
 * SMTP via MAIL_HOST/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD (Gmail app password).
 * The sender is always MAIL_USERNAME, shown with display name "MealMate";
 * there is no separate from-address to configure. Authenticated Gmail SMTP
 * normally lands in the inbox; for a custom domain add SPF + DKIM + DMARC.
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
    public static final String WEBSITE_URL = "https://mealmate-engineer-brothers.vercel.app";
    public static final String WHATSAPP_URL = "https://chat.whatsapp.com/EJtVmIAAM6n82ddhA3C4XQ";
    public static final String ADDRESS = "Nikunja 2, Road No. 9, House No. 12, Dhaka";
    public static final String GREEN = "#2F4A33";
    public static final String CORAL = "#E8694D";

    private final ObjectProvider<JavaMailSender> sender;
    private final AuditService audit;
    private final String host;
    private final int port;
    private final String from; // always MAIL_USERNAME - the one mailbox that sends everything
    private final String password;
    private final String logoUrl;
    private final HttpsMailTransport https;
    private final PortProbe portProbe;
    private static final int DEFAULT_SMTP_PORT = 587;
    private static final int PROBE_TIMEOUT_MS = 1500;
    private static final long PROBE_TTL_MS = 60_000L;
    private volatile long probeCheckedAt;
    private volatile boolean probeReachable;
    private volatile String lastResult = "none";

    /** TCP reachability check for the SMTP endpoint; replaceable in tests. */
    @FunctionalInterface
    interface PortProbe { boolean reachable(String host, int port); }

    public MailService(ObjectProvider<JavaMailSender> sender, AuditService audit,
                       String host, String username, String logoUrl) {
        // Manual-wiring convenience (tests/custom wiring): never probe real sockets.
        this(sender, audit, host, 0, username, null, logoUrl, null, (h, p) -> true, false);
    }

    @Autowired
    public MailService(ObjectProvider<JavaMailSender> sender, AuditService audit,
                       @Value("${spring.mail.host:}") String host,
                       @Value("${spring.mail.port:587}") int port,
                       @Value("${spring.mail.username:}") String username,
                       @Value("${spring.mail.password:}") String password,
                       @Value("${mealmate.mail-logo-url:}") String logoUrl, HttpsMailTransport https) {
        this(sender, audit, host, port, username, password, logoUrl, https, true);
    }

    private MailService(ObjectProvider<JavaMailSender> sender, AuditService audit, String host, int port,
                        String username, String password, String logoUrl, HttpsMailTransport https,
                        boolean springWired) {
        this(sender, audit, host, port, username, password, logoUrl, https, null, springWired);
    }

    /** Test seam for the SMTP preflight without opening real sockets. */
    MailService(ObjectProvider<JavaMailSender> sender, AuditService audit, String host, int port,
                String username, String password, String logoUrl, HttpsMailTransport https,
                PortProbe portProbe) {
        this(sender, audit, host, port, username, password, logoUrl, https, portProbe, true);
    }

    private MailService(ObjectProvider<JavaMailSender> sender, AuditService audit, String host, int port,
                        String username, String password, String logoUrl, HttpsMailTransport https,
                        PortProbe portProbe, boolean springWired) {
        this.sender = sender; this.audit = audit;
        this.host = host == null ? "" : host.trim();
        this.port = port;
        this.from = username == null ? "" : username.trim();
        this.https = https;
        this.password = normalizePassword(this.host, password);
        this.logoUrl = logoUrl == null ? "" : logoUrl.trim();
        this.portProbe = portProbe == null ? MailService::tcpReachable : portProbe;
    }

    @PostConstruct
    void logTransportChoice() {
        if (https != null && https.enabled() && !https.configured())
            log.warn("Resend mail is partially configured (set both RESEND_API_KEY and MAIL_FROM); using SMTP instead");
        if (smtpConfigured() && !httpsConfigured() && onRender())
            log.warn("SMTP is the selected transport on Render; free services block outbound SMTP ports 25/465/587. "
                    + "Set RESEND_API_KEY and MAIL_FROM to use HTTPS email.");
        log.info("Email transport: {}", transportName());
    }

    /**
     * Fail-fast preflight for endpoints that queue email. Returns null when the
     * selected transport is ready to attempt delivery; otherwise an actionable
     * operator-facing reason. Resend uses HTTPS (not blocked by hosts), while
     * SMTP is TCP-probed briefly and the result is cached so a blocked port
     * produces an immediate 503 instead of a "queued" promise that fails ten
     * seconds later (Render free blocks outbound SMTP).
     */
    public String deliveryBlocker() {
        if (httpsConfigured()) return null;
        if (!smtpConfigured()) return "Email is not configured on the server yet.";
        if (smtpReachable()) return null;
        return "Outbound SMTP " + host + ":" + (port > 0 ? port : DEFAULT_SMTP_PORT)
                + " is unreachable from this server"
                + (onRender() ? " (SMTP ports are blocked on Render)" : "")
                + ". Set RESEND_API_KEY and MAIL_FROM to send email over HTTPS.";
    }

    synchronized boolean smtpReachable() {
        long now = System.currentTimeMillis();
        if (probeCheckedAt > 0 && now - probeCheckedAt < PROBE_TTL_MS) return probeReachable;
        boolean ok;
        try {
            ok = portProbe.reachable(host, port > 0 ? port : DEFAULT_SMTP_PORT);
        } catch (RuntimeException e) {
            ok = false;
        }
        probeReachable = ok;
        probeCheckedAt = now;
        return ok;
    }

    private static boolean tcpReachable(String host, int port) {
        try (java.net.Socket socket = new java.net.Socket()) {
            socket.connect(new java.net.InetSocketAddress(host, port), PROBE_TIMEOUT_MS);
            return true;
        } catch (java.io.IOException | RuntimeException e) {
            return false;
        }
    }

    private static boolean onRender() {
        String render = System.getenv("RENDER");
        if ("true".equalsIgnoreCase(render)) return true;
        String id = System.getenv("RENDER_SERVICE_ID");
        return id != null && !id.isBlank();
    }

    /** Resend is used only when both API key and from-address are present. */
    public boolean configured() {
        return httpsConfigured() || smtpConfigured();
    }

    boolean httpsConfigured() {
        return https != null && https.configured();
    }

    boolean smtpConfigured() {
        return !host.isBlank()
                && !from.isBlank()
                && (password == null || !password.isBlank())
                && sender.getIfAvailable() != null;
    }

    public String transportName() {
        if (httpsConfigured()) return "Resend HTTPS";
        if (smtpConfigured()) return port > 0 ? "SMTP " + host + ":" + port : "SMTP " + host;
        return "not configured";
    }

    /**
     * Non-secret, coarse mail configuration/health snapshot for /api/ping.
     * Reveals only which transport is selected, which required pieces are
     * present, a small issue code and the provider outcome category (never
     * hostnames, addresses, keys or message bodies). SMTP reachability keeps
     * its normal 60s probe cache, so ping stays cheap.
     */
    public java.util.Map<String, Object> diagnostics() {
        String transport;
        boolean ready;
        String issue;
        if (httpsConfigured()) {
            transport = "resend";
            ready = true;
            issue = "ok";
        } else if (smtpConfigured()) {
            transport = "smtp";
            boolean reachable = smtpReachable();
            ready = reachable;
            issue = reachable ? "ok" : onRender() ? "smtp-unreachable-on-render" : "smtp-unreachable";
        } else if (https != null && https.enabled()) {
            transport = "resend-partial";
            ready = false;
            issue = "resend-partial";
        } else {
            transport = "none";
            ready = false;
            issue = "not-configured";
        }
        String result = httpsConfigured() || (https != null && https.enabled())
                ? https.lastResult() : lastResult;
        return java.util.Map.of(
                "transport", transport,
                "ready", ready,
                "issue", issue,
                "resendKey", https != null && https.apiKeyPresent(),
                "resendFrom", https != null && https.fromPresent(),
                "smtpUser", !from.isBlank(),
                "smtpPass", password != null && !password.isBlank(),
                "lastResult", result == null ? "none" : result);
    }

    /**
     * Gmail app passwords are commonly pasted as four groups of four letters.
     * Gmail ignores those spaces; SMTP auth does not, so strip them for Gmail
     * hosts only (other providers may have meaningful spaces).
     */
    static String normalizePassword(String host, String password) {
        if (password == null) return null;
        String trimmed = password.trim();
        String h = host == null ? "" : host.toLowerCase(Locale.ROOT);
        if (h.contains("gmail") || h.contains("googlemail")) {
            // App passwords are 16 letters, shown as "abcd efgh ijkl mnop".
            // Also cope with Unicode spaces from a copy/paste.
            String compact = trimmed.replaceAll("[\\s\\p{Z}]+", "");
            if (compact.length() == 16 && compact.matches("[A-Za-z0-9]{16}")) return compact;
        }
        return trimmed;
    }

    /**
     * Safe failure text for logs: exception chain plus a sanitized root cause.
     * Never includes recipient addresses, credentials or provider secrets.
     */
    static String failureDiagnostic(Throwable error) {
        if (error == null) return "unknown";
        Throwable root = error;
        for (int depth = 0; depth < 4 && root.getCause() != null && root.getCause() != root; depth++)
            root = root.getCause();
        StringBuilder out = new StringBuilder(error.getClass().getSimpleName());
        if (root != error) out.append(" -> ").append(root.getClass().getSimpleName());
        String message = root.getMessage();
        if (message != null && !message.isBlank()) {
            String safe = message.replaceAll("[\\r\\n\\t]+", " ")
                    .replaceAll("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", "<email>")
                    .replaceAll("(?i)(password|passwd|secret|token|api[-_ ]?key)\\s*[=:]\\s*\\S+",
                            "$1=<redacted>")
                    .strip();
            if (safe.length() > 180) safe = safe.substring(0, 180) + "...";
            if (!safe.isEmpty()) out.append(": ").append(safe);
        }
        return out.toString();
    }

    public boolean sendBazarReminder(AppUser u, BazarDate d, String startDate) {
        return send(u.email, reminderSubject(startDate),
                reminderText(u.name, d, startDate), reminderHtml(u.name, d, startDate, logoUrl));
    }

    /** Confirmation mail when an admin approves a pending account. */
    public boolean sendAccountApproved(String name, String email, String signInUrl) {
        return send(email, approvedSubject(),
                approvedText(name, signInUrl), approvedHtml(name, signInUrl, logoUrl));
    }

    /**
     * Async approval mail: approval itself never blocks or fails on mail.
     * Outcome (sent / failed / skipped) is written to the Activity Log under
     * the approving admin, with no secrets or addresses beyond the target name.
     */
    @Async
    public void sendAccountApprovedAsync(String name, String email, String signInUrl,
                                         Long actorId, String actorName, String actorRole) {
        String outcome;
        if (!configured()) {
            log.info("Mail not configured; skipping approval email for {}", name);
            outcome = "Skipped (mail not configured)";
        } else {
            outcome = sendAccountApproved(name, email, signInUrl)
                    ? "Approval email sent" : "Approval email failed";
        }
        try {
            audit.logAsActor(actorId, actorName, actorRole,
                    "Approval email", "user", name, "Status: pending", outcome);
        } catch (Exception e) {
            log.error("Could not audit approval email outcome: {}", e.getMessage());
        }
    }

    /** Statement / room-bill email. Body is the admin's text with tokens already
     *  replaced server-side; summary + sign-in link are appended cleanly.
     *  No attachment is faked — the full statement lives in the app. */
    public boolean sendStatement(String name, String email, String subject, String heading,
                                 String body, String signInUrl) {
        return send(email, subject,
                statementText(body, signInUrl), statementHtml(heading, body, signInUrl, logoUrl));
    }

    /** Async statement mail; outcome audited under the sending admin. */
    @Async
    public void sendStatementAsync(String name, String email, String subject, String heading,
                                   String body, String signInUrl, String module, String month,
                                   Long actorId, String actorName, String actorRole) {
        boolean accepted = sendStatement(name, email, subject, heading, body, signInUrl);
        try {
            audit.statementMailOutcome(actorId, actorName, actorRole, module, name, month, accepted);
        } catch (Exception e) {
            log.error("Could not record statement email outcome: {}", e.getClass().getSimpleName());
        }
    }

    public boolean sendPasswordReset(AppUser u, String code) {
        return sendPasswordReset(u.name, u.email, code);
    }

    public boolean sendPasswordReset(String name, String email, String code) {
        String subject = BRAND + " | Password reset code";
        String text = headerText() + "Hello " + name + ",\n\nYour MealMate password reset code is: " + code
                + "\nIt expires in 15 minutes. If you did not request this, ignore this email.\n"
                + footerText();
        String html = wrapHtml(logoUrl, "Password reset",
                "<p style=\"margin:0 0 12px\">Hello <b>" + esc(name) + "</b>, your reset code is:</p>"
                + "<p style=\"font-size:28px;letter-spacing:4px;margin:0 0 12px;color:" + GREEN + "\"><b>"
                + esc(code) + "</b></p>"
                + "<p style=\"margin:0\">It expires in 15 minutes. If you did not request this, ignore this email.</p>");
        return send(email, subject, text, html);
    }

    /** Async reset mail: forgot-password never blocks on SMTP. */
    @Async
    public void sendPasswordResetAsync(String name, String email, String code) {
        try {
            boolean sent = sendPasswordReset(name, email, code);
            if (!sent) log.info("Password reset email skipped or failed");
        } catch (Exception e) {
            log.error("Password reset email failed: {}", failureDiagnostic(e));
        }
    }

    // ---------- branded templates (static so tests can render without SMTP) ----------

    public static String statementText(String body, String signInUrl) {
        String link = isHostedUrl(signInUrl)
                ? "\nView the full statement in MealMate: " + signInUrl.trim() + "\n" : "";
        return headerText() + (body == null ? "" : body.strip()) + "\n" + link + footerText();
    }

    public static String statementHtml(String heading, String body, String signInUrl, String logoUrl) {
        StringBuilder intro = new StringBuilder();
        StringBuilder rows = new StringBuilder();
        StringBuilder outro = new StringBuilder();
        boolean inTable = false;
        for (String rawLine : (body == null ? "" : body.strip()).split("\\n")) {
            String line = rawLine.strip();
            if (line.isEmpty()) continue;
            String clean = line.startsWith("•") ? line.substring(1).strip() : line;
            int colon = clean.indexOf(':');
            boolean isKv = colon > 0 && colon < 32 && !clean.startsWith("http") && !clean.toLowerCase().startsWith("here is")
                    && !clean.toLowerCase().startsWith("hello") && !clean.toLowerCase().startsWith("dear");
            boolean isBalance = clean.equalsIgnoreCase("Settled") || clean.startsWith("You owe")
                    || clean.startsWith("You get back") || clean.startsWith("হিসাব")
                    || clean.startsWith("আপনি দিবেন") || clean.startsWith("আপনি পাবেন");
            if (isKv || isBalance) {
                inTable = true;
                String k = isKv ? clean.substring(0, colon).strip() : "Status";
                String v = isKv ? clean.substring(colon + 1).strip() : clean;
                String valHtml = isBalance || k.equalsIgnoreCase("You owe") || k.equalsIgnoreCase("You get back")
                        ? "<span style=\"display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:"
                                + (clean.contains("owe") || clean.contains("দিবেন") ? "#fde8e4;color:#b42318" : "#e6f4ea;color:#1b5e20")
                                + "\">" + esc(isKv && !isBalance ? v : clean) + "</span>"
                        : "<b style=\"color:#1c2b22\">" + esc(v) + "</b>";
                rows.append("<tr><td style=\"padding:9px 14px;border-bottom:1px solid #eef1ee;color:#5b6b5f;font-size:13.5px\">")
                        .append(esc(k))
                        .append("</td><td style=\"padding:9px 14px;border-bottom:1px solid #eef1ee;text-align:right;font-size:13.5px\">")
                        .append(valHtml)
                        .append("</td></tr>");
            } else if (!inTable) {
                intro.append("<p style=\"margin:0 0 10px;line-height:1.55;color:#2c3b31;font-size:14px\">")
                        .append(esc(line)).append("</p>");
            } else {
                outro.append("<p style=\"margin:0 0 6px;line-height:1.5;color:#4a5a4f;font-size:13.5px\">")
                        .append(esc(line)).append("</p>");
            }
        }
        String tableHtml = rows.length() > 0
                ? "<table width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:14px 0;border:1px solid #e3e8e3;border-radius:10px;border-collapse:separate;overflow:hidden;background:#fafbfa\">"
                        + rows + "</table>"
                : "";
        String noteHtml = outro.length() > 0
                ? "<div style=\"margin:14px 0 0;padding:12px 14px;border-left:3px solid " + GREEN
                        + ";background:#f3f7f4;border-radius:0 8px 8px 0\">" + outro + "</div>"
                : "";
        String url = isHostedUrl(signInUrl) ? signInUrl.trim() : WEBSITE_URL;
        String cta = "<p style=\"margin:20px 0 4px;text-align:center\"><a href=\"" + esc(url)
                + "\" style=\"background:" + GREEN + ";color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;"
                + "padding:12px 26px;border-radius:8px;display:inline-block\">Open MealMate Dashboard &rarr;</a></p>";
        return wrapHtml(logoUrl, "Verified Monthly Statement", heading, intro.toString() + tableHtml + noteHtml + cta);
    }

    public static String approvedSubject() {
        return "Your MealMate account is approved";
    }

    public static String approvedText(String name, String signInUrl) {
        String link = isHostedUrl(signInUrl) ? "\nSign in: " + signInUrl.trim() + "\n" : "";
        return headerText()
                + "Hello " + name + ",\n\n"
                + "Your MealMate account has been approved. You can now sign in.\n"
                + link
                + footerText();
    }

    public static String approvedHtml(String name, String signInUrl, String logoUrl) {
        String link = isHostedUrl(signInUrl)
                ? "<p style=\"margin:16px 0 0\"><a href=\"" + esc(signInUrl.trim())
                        + "\" style=\"background:" + GREEN + ";color:#ffffff;text-decoration:none;"
                        + "padding:10px 22px;border-radius:8px;display:inline-block\">Sign in</a></p>"
                : "";
        return wrapHtml(logoUrl, "Account approved",
                "<p style=\"margin:0 0 12px\">Hello <b>" + esc(name) + "</b>,</p>"
                + "<p style=\"margin:0\">Your MealMate account has been approved. "
                + "You can now sign in.</p>" + link);
    }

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
        return "\nThank you,\n" + BRAND + " — " + TAGLINE + "\n"
                + "Website: " + WEBSITE_URL + "\n"
                + "WhatsApp Group: " + WHATSAPP_URL + "\n"
                + "Address: " + ADDRESS + "\n";
    }

    /** Modern card layout with status pill, clean body, CTA, WhatsApp + Website footer & address. */
    static String wrapHtml(String logoUrl, String heading, String bodyHtml) {
        return wrapHtml(logoUrl, BRAND + " · " + TAGLINE, heading, bodyHtml);
    }

    static String wrapHtml(String logoUrl, String badge, String heading, String bodyHtml) {
        String logo = isHostedUrl(logoUrl)
                ? "<img src=\"" + esc(logoUrl.trim()) + "\" alt=\"" + BRAND
                        + "\" height=\"36\" style=\"display:block;margin:0 0 12px\"/>"
                : "";
        return "<div style=\"background:#f5f7f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c2b22\">"
                + "<div style=\"max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e3e8e3;border-radius:14px;overflow:hidden;box-shadow:0 4px 18px rgba(0,0,0,0.04)\">"
                + "<div style=\"height:5px;background:linear-gradient(90deg," + GREEN + "," + CORAL + ")\"></div>"
                + "<div style=\"padding:24px 26px 20px\">"
                + logo
                + "<span style=\"display:inline-block;padding:4px 12px;border-radius:999px;background:#e6f4ea;color:" + GREEN
                + ";font-size:11.5px;font-weight:700;letter-spacing:0.3px;margin-bottom:12px\">" + esc(badge) + "</span>"
                + "<h2 style=\"color:#111c14;margin:0 0 14px;font-size:21px;line-height:1.3\">" + esc(heading) + "</h2>"
                + bodyHtml
                + "</div>"
                + "<div style=\"padding:18px 26px 20px;background:#fafbfa;border-top:1px solid #eef1ee;text-align:center\">"
                + "<div style=\"font-size:10.5px;font-weight:700;letter-spacing:1.4px;color:#6c7b70;margin-bottom:12px\">"
                + BRAND.toUpperCase() + " &middot; " + TAGLINE + " COMMUNITY</div>"
                + "<div style=\"margin-bottom:14px\">"
                + "<a href=\"" + WHATSAPP_URL + "\" style=\"display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-size:12.5px;font-weight:600;padding:8px 16px;border-radius:7px;margin:0 4px 6px\">Join WhatsApp Group</a>"
                + "<a href=\"" + WEBSITE_URL + "\" style=\"display:inline-block;background:#ffffff;color:" + GREEN + ";border:1px solid #cfd8d1;text-decoration:none;font-size:12.5px;font-weight:600;padding:8px 16px;border-radius:7px;margin:0 4px 6px\">Open Website</a>"
                + "</div>"
                + "<div style=\"font-size:11.5px;color:#5b6b5f;line-height:1.5\">"
                + "<b>" + BRAND + " &mdash; Engineer Brothers</b><br/>"
                + esc(ADDRESS) + "</div>"
                + "</div></div></div>";
    }

    static boolean isHostedUrl(String url) {
        if (url == null) return false;
        String u = url.trim().toLowerCase();
        return u.startsWith("https://") || u.startsWith("http://");
    }

    private boolean send(String to, String subject, String text, String html) {
        if (httpsConfigured()) return https.send(to, subject, text, html);
        if (!smtpConfigured()) {
            lastResult = "not-configured";
            log.info("Mail not configured; email skipped");
            return false;
        }
        if (!smtpReachable()) {
            // Blocked outbound SMTP (e.g. Render free): fail immediately with a
            // clear reason instead of tying up an async worker for the 10s timeout.
            lastResult = "smtp-unreachable";
            log.error("Email not sent; {}", deliveryBlocker());
            return false;
        }
        try {
            MimeMessage msg = sender.getObject().createMimeMessage();
            msg.setHeader("X-Entity-Ref-ID", java.util.UUID.randomUUID().toString());
            MimeMessageHelper h = new MimeMessageHelper(msg, true, "UTF-8");
            h.setValidateAddresses(true);
            // From = the MAIL_USERNAME mailbox, display name "MealMate"; Reply-To the same.
            h.setFrom(from, BRAND);
            h.setReplyTo(from);
            h.setTo(to); h.setSubject(subject); h.setText(text, html); // multipart: text + HTML alternative
            sender.getObject().send(msg);
            lastResult = "sent";
            return true;
        } catch (Exception e) {
            lastResult = "smtp-error";
            log.error("Email transport failed via SMTP {}: {}", host, failureDiagnostic(e));
            return false;
        }
    }
    private static String esc(String s) {
        return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;");
    }
}
