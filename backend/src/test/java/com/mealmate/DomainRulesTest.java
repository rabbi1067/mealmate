package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Role authorization, meal apply-all, overlap, activity-log visibility. Future month
 *  2027-03 is used for writes so the month lock never interferes. */
class DomainRulesTest extends TestSupport {
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    java.time.Clock calendarClock;

    private void openFixtureMonth(String month) {
        var date = java.time.YearMonth.parse(month).atDay(15);
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant())
                .when(calendarClock).instant();
    }

    @Autowired JdbcTemplate jdbc;

    @Test
    void memberCannotWriteBazarDatesButCanApplyMealsToAll() throws Exception {
        openFixtureMonth("2027-03");
        String member = token("member1@test.local");
        long member1 = userId("member1@test.local");
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2027-03\",\"fromDay\":1,\"toDay\":7}"))
                .andExpect(status().isForbidden());

        // member apply-all meals: allowed, and audited
        mvc.perform(post("/api/meals/range").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-03\",\"fromDay\":1,\"toDay\":2,\"value\":2.25,\"all\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.changed").value(greaterThan(0)));

        // invalid step rejected
        mvc.perform(put("/api/meals/day").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-03\",\"day\":3,\"entries\":[{\"userId\":" + member1 + ",\"value\":0.3}]}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void emailToggleSuperOnlyAndMealSheetToggleManagerOkMember403() throws Exception {
        String manager = token("manager@test.local");
        String member = token("member1@test.local");
        String sup = token("admin@test.local");
        long member1 = userId("member1@test.local");

        mvc.perform(put("/api/settings/email-reminders").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/settings/email-reminders").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settings.emailReminders").value(false));

        mvc.perform(put("/api/users/" + member1 + "/meal-sheet").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/users/" + member1 + "/meal-sheet").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.mealSheetEnabled").value(true));
    }

    @Test
    void bazarDateOverlapIs409() throws Exception {
        String manager = token("manager@test.local");
        long member1 = userId("member1@test.local");
        long member2 = userId("member2@test.local");
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2040-04\",\"fromDay\":1,\"toDay\":7}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member2 + ",\"month\":\"2040-04\",\"fromDay\":7,\"toDay\":14}"))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member2 + ",\"month\":\"2040-04\",\"fromDay\":8,\"toDay\":14}"))
                .andExpect(status().isOk());
    }

    @Test
    void memberCannotSeeRoomOrSettlementActivityButSeesMeal() throws Exception {
        openFixtureMonth("2027-03");
        String sup = token("admin@test.local");
        String member = token("member1@test.local");
        long member1 = userId("member1@test.local");
        long adminId = userId("admin@test.local");

        // super creates a room bill (module=room) and a settlement entry exists
        mvc.perform(post("/api/room/bills").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-03\",\"type\":\"rent\",\"amount\":9000,\"splitMode\":\"equal\",\"participantIds\":[" + member1 + "," + adminId + "]}"))
                .andExpect(status().isOk());
        jdbc.update("insert into activity_logs (id, actor_id, actor_name, actor_role, action, module, target,"
                        + " before_text, after_text, month_key, ip, device, created_at, updated_at)"
                        + " values (950000010,?,?,?,?,?,?,?,?,?, ?,?, current_timestamp, current_timestamp)",
                adminId, "Admin One", "super", "Settlement edit", "settlement", "2027-03", "—", "x",
                "2027-03", "1.2.3.4", "test-device");

        String memberLogs = mvc.perform(get("/api/activity-logs?limit=500")
                        .header("Authorization", bearer(member)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var logs = json.readTree(memberLogs).get("activityLogs");
        for (var l : logs) {
            String module = l.get("module").asText();
            long actor = l.get("actorId").isNull() ? -1 : l.get("actorId").asLong();
            if (actor != member1 && (module.equals("room") || module.equals("settlement")
                    || module.equals("payment") || module.equals("settings") || module.equals("security")))
                throw new AssertionError("member saw forbidden log: " + l);
            // IP/device of others must be hidden
            if (actor != member1 && !l.get("ip").isNull())
                throw new AssertionError("member saw someone else's IP: " + l);
        }
        // super sees the settlement entry
        mvc.perform(get("/api/activity-logs?module=settlement").header("Authorization", bearer(sup)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activityLogs[0].action").value("Settlement edit"));
        // member querying room module gets nothing of others'
        String roomLogs = mvc.perform(get("/api/activity-logs?module=room")
                        .header("Authorization", bearer(member)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (var l : json.readTree(roomLogs).get("activityLogs"))
            org.junit.jupiter.api.Assertions.assertEquals(member1, l.get("actorId").asLong());
    }

    @Test
    void bootstrapAndSettlementShape() throws Exception {
        String member = token("member1@test.local");
        mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2026-11"))
                .andExpect(jsonPath("$.currentUser.email").value("member1@test.local"))
                .andExpect(jsonPath("$.users").isArray())
                .andExpect(jsonPath("$.meals").isMap())
                .andExpect(jsonPath("$.room.items").isArray())
                .andExpect(jsonPath("$.settings.emailReminders").exists())
                .andExpect(jsonPath("$.settings.budget").exists())
                .andExpect(jsonPath("$.settings.closeDay").exists());
        mvc.perform(get("/api/settlement?month=2026-11").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(greaterThan(0.0)))
                .andExpect(jsonPath("$.rows").isArray());
    }

    @Test
    void dashboardOnlyBootstrapOmitsHeavyCollectionsButKeepsTheDashboardData() throws Exception {
        String member = token(MEMBER1);
        mvc.perform(get("/api/bootstrap?month=2026-11&dashboardOnly=true")
                        .header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.dashboardOnly").value(true))
                .andExpect(jsonPath("$.settlement.rows").isArray())
                .andExpect(jsonPath("$.meals").isMap())
                .andExpect(jsonPath("$.room").doesNotExist())
                .andExpect(jsonPath("$.slips").doesNotExist())
                .andExpect(jsonPath("$.wifi").doesNotExist())
                .andExpect(jsonPath("$.bazarDates").doesNotExist());

        mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.room.rows").isArray())
                .andExpect(jsonPath("$.slips").isArray())
                .andExpect(jsonPath("$.wifi").isArray())
                .andExpect(jsonPath("$.bazarDates").isArray());
    }

    @Test
    void roomRosterIncludesEveryActiveMealSheetMemberWithoutBills() throws Exception {
        openFixtureMonth("2041-07");
        String sup = token(ADMIN);
        String manager = token(MANAGER);
        long member1 = userId(MEMBER1);
        long member2 = userId(MEMBER2);
        long member3 = userId(MEMBER3);

        // Only member1 participates in the bill; member3 has no bill or payment.
        mvc.perform(post("/api/room/bills").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2041-07\",\"type\":\"rent\",\"amount\":500,"
                                + "\"splitMode\":\"equal\",\"participantIds\":[" + member1 + "]}"))
                .andExpect(status().isOk());

        String body = mvc.perform(get("/api/room?month=2041-07")
                        .header("Authorization", bearer(sup)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode rows = json.readTree(body).get("room").get("rows");
        JsonNode member3Row = null;
        long pendingId = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, PENDING);
        for (JsonNode row : rows) {
            if (row.get("userId").asLong() == member3) member3Row = row;
            assertNotEquals(pendingId, row.get("userId").asLong(), "pending user leaked into room roster");
        }
        assertNotNull(member3Row, "meal-sheet member without bills must be listed: " + rows);
        assertEquals(0.0, member3Row.get("total").asDouble(), 0.001);
        assertEquals(0.0, member3Row.get("paid").asDouble(), 0.001);
        assertEquals(0.0, member3Row.get("due").asDouble(), 0.001);

        // Turning the meal sheet OFF removes a member with no other room data.
        mvc.perform(put("/api/users/" + member2 + "/meal-sheet").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        String after = mvc.perform(get("/api/room?month=2041-07")
                        .header("Authorization", bearer(sup)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode row : json.readTree(after).get("room").get("rows"))
            assertNotEquals(member2, row.get("userId").asLong(),
                    "meal-sheet-disabled user must not be in the room roster");
    }
}
