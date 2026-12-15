package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Auth machine codes (INVALID_CREDENTIALS / ACCOUNT_PENDING / ACCOUNT_BLOCKED /
 * generic reset responses) and bell notifications to admins on meal/bazar changes and
 * new registrations. Shared test DB, so notification assertions use deltas.
 * Writes use 2027-09 so the month lock never interferes.
 */
class AuthCodesAndAdminNotificationsTest extends TestSupport {
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    java.time.Clock calendarClock;

    private void openFixtureMonth(String month) {
        var date = java.time.YearMonth.parse(month).atDay(15);
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant())
                .when(calendarClock).instant();
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant().toEpochMilli())
                .when(calendarClock).millis();
    }


    private long notifCount(String email, String type) {
        Long n = fixtureJdbc.queryForObject(
                "select count(*) from notifications n join app_users u on u.id=n.user_id"
                        + " where lower(u.email)=? and n.type=?", Long.class, email, type);
        return n == null ? 0 : n;
    }

    private void loginExpect(String email, String password, int status, String code) throws Exception {
        mvc.perform(post("/api/auth/login").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().is(status))
                .andExpect(jsonPath("$.error.code").value(code));
    }

    @org.springframework.beans.factory.annotation.Autowired
    com.mealmate.service.AuditService audit;

    @Test
    void bootstrapRevisionAndDeliveryNoticeAreScopedToTheSignedInUser() throws Exception {
        openFixtureMonth("2027-09");
        String admin = bearer(token(ADMIN));
        String member = bearer(token(MEMBER1));
        var first = mvc.perform(get("/api/bootstrap").header("Authorization", admin))
                .andExpect(status().isOk()).andReturn().getResponse();
        String revision = json.readTree(first.getContentAsString()).get("revision").asText();
        mvc.perform(get("/api/bootstrap").param("revision", revision).header("Authorization", admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.unchanged").value(true));
        mvc.perform(get("/api/bootstrap").param("revision", revision).header("Authorization", member))
                .andExpect(status().isOk()).andExpect(jsonPath("$.unchanged").doesNotExist());

        long actorId = userId(ADMIN);
        audit.statementMailOutcome(actorId, "Admin One", "super", "settlement", "Member One", "2027-09", false);
        try {
            var latest = mvc.perform(get("/api/bootstrap").param("revision", revision).header("Authorization", admin))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.unchanged").doesNotExist())
                    .andExpect(jsonPath("$.notifications[0].title").value("statementMailFailed"))
                    .andReturn().getResponse();
            long id = json.readTree(latest.getContentAsString()).at("/notifications/0/id").asLong();
            mvc.perform(post("/api/notifications/" + id + "/read").header("Authorization", member))
                    .andExpect(status().isNotFound());
            mvc.perform(post("/api/notifications/" + id + "/read").header("Authorization", admin))
                    .andExpect(status().isOk());
            assertEquals(1, fixtureJdbc.queryForObject(
                    "select count(*) from notifications where id=? and read_at is not null", Integer.class, id));
        } finally {
            fixtureJdbc.update("delete from notifications where user_id=? and title='statementMailFailed'", actorId);
        }
    }

    @Test
    void pendingAndBlockedLoginCodesCredentialsCheckedFirst() throws Exception {
        // Register -> pending; response indicates pending.
        String email = "codecheck@test.local";
        if (fixtureJdbc.queryForObject("select count(*) from app_users where lower(email)=?",
                Integer.class, email) == 0) {
            mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Code Check\",\"email\":\"" + email
                                    + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("pending"))
                    .andExpect(jsonPath("$.user.status").value("pending"));
        }
        loginExpect(email, PASSWORD, 403, "ACCOUNT_PENDING");
        // Wrong password must not reveal the pending status.
        loginExpect(email, "wrong123", 401, "INVALID_CREDENTIALS");
        loginExpect("nobody-here@test.local", PASSWORD, 401, "INVALID_CREDENTIALS");

        // Block the account (super), then correct password -> ACCOUNT_BLOCKED.
        long id = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, email);
        String admin = token(ADMIN);
        mvc.perform(post("/api/users/" + id + "/block").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        loginExpect(email, PASSWORD, 403, "ACCOUNT_BLOCKED");
        loginExpect(email, "wrong123", 401, "INVALID_CREDENTIALS");
        // Restore pending so a re-run of this class sees the same state.
        fixtureJdbc.update("update app_users set status='pending' where id=?", id);
    }

    @Test
    void forgotReturnsSameResponseForKnownAndUnknownEmails() throws Exception {
        mvc.perform(post("/api/auth/password/forgot").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"not-registered@test.local\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("RESET_CODE_SENT"));
        mvc.perform(post("/api/auth/password/forgot").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + MEMBER1 + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("RESET_CODE_SENT"));
    }

    @Test
    void memberMealUpdateNotifiesAdminsOnce() throws Exception {
        openFixtureMonth("2027-09");
        long member1 = userId(MEMBER1), member2 = userId(MEMBER2);
        long adminBefore = notifCount(ADMIN, "meal-update");
        long managerBefore = notifCount(MANAGER, "meal-update");
        String member = token(MEMBER1);
        mvc.perform(put("/api/meals/day").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"day\":12,\"entries\":["
                                + "{\"userId\":" + member1 + ",\"value\":2},"
                                + "{\"userId\":" + member2 + ",\"value\":2.5}]}"))
                .andExpect(status().isOk());
        assertEquals(adminBefore + 1, notifCount(ADMIN, "meal-update"));
        assertEquals(managerBefore + 1, notifCount(MANAGER, "meal-update"));
        String title = fixtureJdbc.queryForObject(
                "select n.title from notifications n join app_users u on u.id=n.user_id"
                        + " where lower(u.email)=? and n.type='meal-update' order by n.id desc limit 1",
                String.class, ADMIN);
        assertTrue(title.contains("Member One") && title.contains("12 Sep 2027"), title);
    }

    @Test
    void applyAllIsOneNotificationAndActorExcluded() throws Exception {
        openFixtureMonth("2027-09");
        long adminBefore = notifCount(ADMIN, "meal-update");
        long managerBefore = notifCount(MANAGER, "meal-update");
        String admin = token(ADMIN);
        mvc.perform(post("/api/meals/range").header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"fromDay\":20,\"toDay\":21,"
                                + "\"value\":3,\"all\":true}"))
                .andExpect(status().isOk());
        // Whole apply-all = exactly one notification, and not to the actor.
        assertEquals(managerBefore + 1, notifCount(MANAGER, "meal-update"));
        assertEquals(adminBefore, notifCount(ADMIN, "meal-update"));
    }

    @Test
    void bazarAddNotifiesAdminsActorExcluded() throws Exception {
        openFixtureMonth("2027-09");
        long adminBefore = notifCount(ADMIN, "bazar-update");
        long managerBefore = notifCount(MANAGER, "bazar-update");
        String member = token(MEMBER2);
        mvc.perform(post("/api/bazar").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"day\":12,\"amount\":750,\"note\":\"rice\"}"))
                .andExpect(status().isOk());
        assertEquals(adminBefore + 1, notifCount(ADMIN, "bazar-update"));
        assertEquals(managerBefore + 1, notifCount(MANAGER, "bazar-update"));

        // Admin acts: manager is notified, the admin actor is not.
        String admin = token(ADMIN);
        mvc.perform(post("/api/bazar").header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"day\":13,\"amount\":300,\"note\":\"oil\"}"))
                .andExpect(status().isOk());
        assertEquals(adminBefore + 1, notifCount(ADMIN, "bazar-update"));
        assertEquals(managerBefore + 2, notifCount(MANAGER, "bazar-update"));
    }

    @Test
    void registrationNotifiesAdmins() throws Exception {
        long adminBefore = notifCount(ADMIN, "registration");
        long managerBefore = notifCount(MANAGER, "registration");
        String email = "newjoiner-" + System.nanoTime() + "@test.local";
        mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"New Joiner\",\"email\":\"" + email
                                + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        assertEquals(adminBefore + 1, notifCount(ADMIN, "registration"));
        assertEquals(managerBefore + 1, notifCount(MANAGER, "registration"));
        String title = fixtureJdbc.queryForObject(
                "select n.title from notifications n join app_users u on u.id=n.user_id"
                        + " where lower(u.email)=? and n.type='registration' order by n.id desc limit 1",
                String.class, ADMIN);
        assertTrue(title.contains("New Joiner"), title);
    }
}
