package com.mealmate;

import com.mealmate.service.AuditService;
import com.mealmate.service.MailService;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.Properties;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Account-approval confirmation email: sent from the MAIL_USERNAME mailbox
 * (display name "MealMate", no separate from-address), async so approval
 * never blocks/fails on mail, outcome written to the Activity Log.
 */
class ApprovalEmailTest extends TestSupport {

    @MockitoBean MailService mail;

    @Test
    void approvingPendingUserTriggersApprovalEmail() throws Exception {
        String email = "approve-" + UUID.randomUUID().toString().substring(0, 8) + "@test.local";
        String body = mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Approve Check\",\"email\":\"" + email
                                + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = json.readTree(body).get("user").get("id").asLong();

        mvc.perform(post("/api/users/" + id + "/approve")
                        .header("Authorization", bearer(token(ADMIN))))
                .andExpect(status().isOk());

        // Async + after-commit: wait briefly for the trigger.
        verify(mail, timeout(5000)).sendAccountApprovedAsync(
                eq("Approve Check"), eq(email), anyString(), anyLong(), anyString(), eq("super"));
        assertEquals("active", fixtureJdbc.queryForObject(
                "select status from app_users where id=?", String.class, id));
    }

    @Test
    void approvalMailHeadersAndMultipart() throws Exception {
        JavaMailSender sender = mock(JavaMailSender.class);
        when(sender.createMimeMessage())
                .thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        MailService svc = service(sender, mock(AuditService.class));

        assertTrue(svc.sendAccountApproved("Member One", "member1@test.local",
                "https://mealmate.vercel.app"));

        ArgumentCaptor<MimeMessage> cap = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(cap.capture());
        MimeMessage msg = cap.getValue();
        InternetAddress from = (InternetAddress) msg.getFrom()[0];
        assertEquals("mealmate@test.local", from.getAddress()); // MAIL_USERNAME mailbox
        assertEquals("MealMate", from.getPersonal());
        assertEquals("mealmate@test.local",
                ((InternetAddress) msg.getReplyTo()[0]).getAddress());
        assertEquals("Your MealMate account is approved", msg.getSubject());
        msg.saveChanges();
        assertTrue(msg.getContentType().contains("multipart"), msg.getContentType());
    }

    @Test
    void mailFailureNeverBreaksApprovalAndIsAudited() {
        JavaMailSender sender = mock(JavaMailSender.class);
        when(sender.createMimeMessage())
                .thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        doThrow(new MailSendException("smtp down")).when(sender).send(any(MimeMessage.class));
        AuditService audit = mock(AuditService.class);
        MailService svc = service(sender, audit);

        assertFalse(svc.sendAccountApproved("Member One", "member1@test.local", ""));
        // Async path swallows the failure and audits it instead of throwing.
        assertDoesNotThrow(() -> svc.sendAccountApprovedAsync(
                "Member One", "member1@test.local", "", 1L, "Admin One", "super"));
        verify(audit).logAsActor(eq(1L), eq("Admin One"), eq("super"),
                eq("Approval email"), eq("user"), eq("Member One"),
                eq("Status: pending"), eq("Approval email failed"));
    }

    @Test
    void unconfiguredMailSkipsGracefullyAndAudits() {
        AuditService audit = mock(AuditService.class);
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> none = mock(ObjectProvider.class);
        when(none.getIfAvailable()).thenReturn(null);
        MailService svc = new MailService(none, audit, "", "", "");

        assertDoesNotThrow(() -> svc.sendAccountApprovedAsync(
                "Member One", "member1@test.local", "", 1L, "Admin One", "super"));
        verify(audit).logAsActor(anyLong(), anyString(), anyString(), eq("Approval email"),
                eq("user"), eq("Member One"), eq("Status: pending"),
                eq("Skipped (mail not configured)"));
    }

    private MailService service(JavaMailSender sender, AuditService audit) {
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        when(provider.getObject()).thenReturn(sender);
        return new MailService(provider, audit, "smtp.gmail.com", "mealmate@test.local", "");
    }
}
