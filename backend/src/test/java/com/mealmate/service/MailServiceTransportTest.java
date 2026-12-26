package com.mealmate.service;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.Map;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/** Transport selection, Gmail app-password normalization and safe diagnostics. */
class MailServiceTransportTest {

    @SuppressWarnings("unchecked")
    private static ObjectProvider<JavaMailSender> provider(JavaMailSender sender) {
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        when(provider.getObject()).thenReturn(sender);
        return provider;
    }

    private static JavaMailSender smtpSender() {
        JavaMailSender sender = mock(JavaMailSender.class);
        when(sender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        return sender;
    }

    private static MailService service(ObjectProvider<JavaMailSender> provider, String host, String username,
                                       String password, HttpsMailTransport https) {
        return new MailService(provider, mock(AuditService.class), host, 587, username, password, "", https,
                (h, p) -> true);
    }

    @Test
    void gmailAppPasswordSpacesAreStrippedButOtherHostsAreUntouched() {
        assertEquals("abcdefghijklmnop", MailService.normalizePassword("smtp.gmail.com", " abcd efgh ijkl mnop "));
        assertEquals("abcdefghijklmnop", MailService.normalizePassword("SMTP.GOOGLEMAIL.COM", "abcd efgh ijkl mnop"));
        assertEquals("abcdefghijklmnop", MailService.normalizePassword("smtp.gmail.com", "abcd\u00A0efgh\u00A0ijkl\u00A0mnop"));
        assertEquals("abcdefghijklmnop", MailService.normalizePassword("smtp.gmail.com", "abcd\u202Fefgh ijkl mnop"));
        assertEquals("abcd efgh ijkl mnop extra", MailService.normalizePassword("smtp.gmail.com", " abcd efgh ijkl mnop extra "));
        assertEquals("abcd-efgh-ijkl-mnop", MailService.normalizePassword("smtp.gmail.com", "abcd-efgh-ijkl-mnop"));
        assertEquals("abcd efgh ijkl mnop",
                MailService.normalizePassword("smtp.example.com", " abcd efgh ijkl mnop "));
        assertNull(MailService.normalizePassword("smtp.gmail.com", null));
    }

    @Test
    void javaMailSenderBeanUsesTheNormalizedGmailPassword() {
        MailProperties properties = new MailProperties();
        properties.setHost("smtp.gmail.com");
        properties.setPort(587);
        properties.setUsername("owner@gmail.com");
        properties.setPassword("abcd efgh ijkl mnop");
        properties.getProperties().putAll(Map.of(
                "mail.smtp.starttls.enable", "true",
                "mail.smtp.starttls.required", "true"));

        JavaMailSenderImpl sender = (JavaMailSenderImpl) new MailConfig().javaMailSender(properties);
        assertEquals("smtp.gmail.com", sender.getHost());
        assertEquals(587, sender.getPort());
        assertEquals("owner@gmail.com", sender.getUsername());
        assertEquals("abcdefghijklmnop", sender.getPassword());
        assertEquals("true", sender.getJavaMailProperties().getProperty("mail.smtp.starttls.required"));
    }

    @Test
    void partialResendConfigurationFallsBackToSmtpInsteadOfDisablingMail() {
        JavaMailSender smtp = smtpSender();
        HttpsMailTransport keyOnly = new HttpsMailTransport(RestClient.builder(), "test-key", "");
        MailService svc = service(provider(smtp), "smtp.gmail.com", "owner@gmail.com", "pw", keyOnly);

        assertTrue(svc.configured());
        assertFalse(svc.httpsConfigured());
        assertTrue(svc.smtpConfigured());
        assertEquals("SMTP smtp.gmail.com:587", svc.transportName());
        assertTrue(svc.sendAccountApproved("Member", "member@test.local", ""));
        verify(smtp).send(any(MimeMessage.class));

        HttpsMailTransport fromOnly = new HttpsMailTransport(RestClient.builder(), "", "from@example.test");
        MailService fromSvc = service(provider(smtp), "smtp.gmail.com", "owner@gmail.com", "pw", fromOnly);
        assertTrue(fromSvc.configured());
        assertFalse(fromSvc.httpsConfigured());
    }

    @Test
    void completeResendConfigurationTakesPriorityOverSmtp() {
        var builder = RestClient.builder();
        var server = MockRestServiceServer.bindTo(builder).build();
        var https = new HttpsMailTransport(builder, "test-key", "billing@example.test");
        JavaMailSender smtp = smtpSender();
        MailService svc = service(provider(smtp), "smtp.gmail.com", "owner@gmail.com", "pw", https);
        server.expect(requestTo("https://api.resend.com/emails"))
                .andRespond(withSuccess("{\"id\":\"email-id\"}", APPLICATION_JSON));

        assertTrue(svc.configured());
        assertTrue(svc.httpsConfigured());
        assertEquals("Resend HTTPS", svc.transportName());
        assertTrue(svc.sendAccountApproved("Member", "member@test.local", ""));
        verify(smtp, never()).send(any(MimeMessage.class));
        server.verify();
    }

    @Test
    void noTransportConfiguredReportsNotConfigured() {
        HttpsMailTransport empty = new HttpsMailTransport(RestClient.builder(), "", "");
        MailService svc = service(provider(null), "smtp.gmail.com", "", "", empty);
        assertFalse(svc.configured());
        assertEquals("not configured", svc.transportName());
        assertFalse(svc.sendAccountApproved("Member", "member@test.local", ""));
        assertEquals("none", svc.diagnostics().get("transport"));
        assertEquals("not-configured", svc.diagnostics().get("issue"));
        assertFalse((Boolean) svc.diagnostics().get("ready"));
    }

    @Test
    void diagnosticsExposeTransportReadinessWithoutSecrets() {
        JavaMailSender smtp = smtpSender();
        HttpsMailTransport keyOnly = new HttpsMailTransport(RestClient.builder(), "test-key", "");
        MailService partial = service(provider(smtp), "smtp.gmail.com", "owner@gmail.com", "pw", keyOnly);
        assertEquals("smtp", partial.diagnostics().get("transport"));
        assertEquals("ok", partial.diagnostics().get("issue"));
        assertEquals(true, partial.diagnostics().get("resendKey"));
        assertEquals(false, partial.diagnostics().get("resendFrom"));
        assertEquals(true, partial.diagnostics().get("smtpUser"));
        assertEquals(true, partial.diagnostics().get("smtpPass"));

        HttpsMailTransport partialOnly = new HttpsMailTransport(RestClient.builder(), "test-key", "");
        MailService noSmtp = service(provider(null), "smtp.gmail.com", "", "", partialOnly);
        assertEquals("resend-partial", noSmtp.diagnostics().get("transport"));
        assertEquals("resend-partial", noSmtp.diagnostics().get("issue"));
        assertEquals(false, noSmtp.diagnostics().get("ready"));

        HttpsMailTransport full = new HttpsMailTransport(RestClient.builder(), "test-key", "billing@example.test");
        MailService resend = service(provider(smtp), "smtp.gmail.com", "owner@gmail.com", "pw", full);
        assertEquals("resend", resend.diagnostics().get("transport"));
        assertEquals("ok", resend.diagnostics().get("issue"));
        assertEquals(true, resend.diagnostics().get("ready"));
        assertFalse(resend.diagnostics().toString().contains("test-key"));
        assertFalse(resend.diagnostics().toString().contains("billing@example.test"));
        assertFalse(resend.diagnostics().toString().contains("owner@gmail.com"));
        assertFalse(resend.diagnostics().toString().contains("pw"));
    }

    @Test
    void blockedSmtpPreflightFailsFastWithAnActionableHintAndCachesTheProbe() {
        JavaMailSender smtp = smtpSender();
        AtomicInteger probes = new AtomicInteger();
        MailService svc = new MailService(provider(smtp), mock(AuditService.class),
                "smtp.gmail.com", 587, "owner@gmail.com", "pw", "", null,
                (host, port) -> {
                    assertEquals("smtp.gmail.com", host);
                    assertEquals(587, port);
                    probes.incrementAndGet();
                    return false;
                });

        String blocker = svc.deliveryBlocker();
        assertNotNull(blocker);
        assertTrue(blocker.contains("RESEND_API_KEY"), blocker);
        assertTrue(blocker.contains("MAIL_FROM"), blocker);
        assertNotNull(svc.deliveryBlocker());
        assertEquals(1, probes.get(), "a blocked probe result is cached briefly");
        assertFalse(svc.sendAccountApproved("Member", "member@test.local", ""));
        verify(smtp, never()).send(any(MimeMessage.class));
        assertEquals(1, probes.get(), "send reuses the cached preflight result");
    }

    @Test
    void deliveryPreflightAllowsReachableSmtpAndSkipsTheProbeForResendHttps() {
        JavaMailSender smtp = smtpSender();
        AtomicInteger smtpProbes = new AtomicInteger();
        MailService smtpSvc = new MailService(provider(smtp), mock(AuditService.class),
                "smtp.gmail.com", 587, "owner@gmail.com", "pw", "", null,
                (host, port) -> { smtpProbes.incrementAndGet(); return true; });
        assertNull(smtpSvc.deliveryBlocker());
        assertEquals(1, smtpProbes.get());

        AtomicInteger httpsProbes = new AtomicInteger();
        var https = new HttpsMailTransport(RestClient.builder(), "test-key", "billing@example.test");
        MailService resendSvc = new MailService(provider(smtp), mock(AuditService.class),
                "smtp.gmail.com", 587, "owner@gmail.com", "pw", "", https,
                (host, port) -> { httpsProbes.incrementAndGet(); return false; });
        assertNull(resendSvc.deliveryBlocker());
        assertEquals(0, httpsProbes.get(), "Resend goes over HTTPS and needs no SMTP probe");
    }

    @Test
    void failureDiagnosticKeepsRootCauseAndHidesAddressesAndSecrets() {
        String diagnostic = MailService.failureDiagnostic(new RuntimeException("outer",
                new IllegalStateException("535 auth failed for member@example.test password=supersecret\nmore")));
        assertTrue(diagnostic.startsWith("RuntimeException -> IllegalStateException"), diagnostic);
        assertTrue(diagnostic.contains("<email>"), diagnostic);
        assertTrue(diagnostic.contains("password=<redacted>"), diagnostic);
        assertFalse(diagnostic.contains("member@example.test"), diagnostic);
        assertFalse(diagnostic.contains("supersecret"), diagnostic);
        assertFalse(diagnostic.contains("\n"), diagnostic);
    }
}
