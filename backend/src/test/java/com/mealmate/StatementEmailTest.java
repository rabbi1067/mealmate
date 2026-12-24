package com.mealmate;

import com.mealmate.service.MailService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Statement / room email endpoint: admin-only, summaries computed server-side
 * from the database, async send via the shared MailService.
 */
class StatementEmailTest extends TestSupport {

    @MockitoBean MailService mail;

    private String body(String kind, long userId) {
        return "{\"kind\":\"" + kind + "\",\"month\":\"2026-11\",\"userIds\":[" + userId + "]}";
    }

    @Test
    void memberCannotSendStatementEmail() throws Exception {
        long member2 = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER2);
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(MEMBER1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("settlement", member2)))
                .andExpect(status().isForbidden());
        verify(mail, never()).sendStatementAsync(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any());
    }

    @Test
    void adminQueuesSettlementEmailWithServerSummary() throws Exception {
        when(mail.configured()).thenReturn(true);
        long member1 = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER1);
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(ADMIN)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("settlement", member1)))
                .andExpect(status().isAccepted());

        ArgumentCaptor<String> subject = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
        verify(mail, timeout(5000)).sendStatementAsync(eq("Member One"), eq(MEMBER1),
                subject.capture(), contains("November 2026"), text.capture(), anyString(),
                eq("settlement"), eq("2026-11"), anyLong(), anyString(), eq("super"));
        assertEquals("Meal statement for November 2026", subject.getValue());
        assertTrue(text.getValue().contains("Hello Member One"), text.getValue());
        assertTrue(text.getValue().contains("Meals:"), text.getValue());
        assertTrue(text.getValue().contains("Meal rate:"), text.getValue());
    }

    @Test
    void managerCanAlsoSendStatementEmail() throws Exception {
        when(mail.configured()).thenReturn(true);
        long member1 = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER1);
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(MANAGER)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("settlement", member1)))
                .andExpect(status().isAccepted());
        verify(mail, timeout(5000)).sendStatementAsync(eq("Member One"), eq(MEMBER1),
                anyString(), contains("November 2026"), anyString(), anyString(),
                eq("settlement"), eq("2026-11"), anyLong(), anyString(), eq("manager"));
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void marsEmailCombinesDatabaseRoomAndMealRecords() throws Exception {
        when(mail.configured()).thenReturn(true);
        long member = userId(MEMBER1);
        fixtureJdbc.update("""
                insert into room_bills (id, created_at, updated_at, month_key, bill_type, name,
                  amount, split_mode, participant_ids, auto_split)
                values (950000020, current_timestamp, current_timestamp, '2026-11', 'rent', 'Mars rent',
                  2500, 'equal', ?, false)
                """, String.valueOf(member));
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(MEMBER1)))
                        .contentType(MediaType.APPLICATION_JSON).content(body("mars", member)))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(ADMIN)))
                        .contentType(MediaType.APPLICATION_JSON).content(body("mars", member)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.queued").value(1));
        verify(mail).sendStatementAsync(eq("Member One"), eq(MEMBER1), anyString(),
                contains("Mars Statement"), argThat(text -> text.contains("Room rent: 2500.00")
                        && text.contains("Meal cost: 300.00") && text.contains("Less total bazar: -1000.00")
                        && !text.contains("Room payments:")
                        && text.contains("Amount to receive: 200.00")),
                anyString(), eq("mars"), eq("2026-11"), anyLong(), anyString(), eq("super"));
    }

    @Test
    void unreachableSmtpTransportFailsFastInsteadOfPretendingToQueue() throws Exception {
        when(mail.configured()).thenReturn(true);
        when(mail.deliveryBlocker()).thenReturn(
                "Outbound SMTP smtp.gmail.com:587 is unreachable from this server. "
                        + "Set RESEND_API_KEY and MAIL_FROM to send email over HTTPS.");
        long member1 = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER1);
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(ADMIN)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("room", member1)))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("MAIL_TRANSPORT_UNREACHABLE"));
        verify(mail, never()).sendStatementAsync(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any());
    }

    @Test
    void unconfiguredMailReturns503NotFakeSuccess() throws Exception {
        when(mail.configured()).thenReturn(false);
        long member1 = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER1);
        mvc.perform(post("/api/statements/email")
                        .header("Authorization", bearer(token(ADMIN)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("room", member1)))
                .andExpect(status().isServiceUnavailable());
    }
}
