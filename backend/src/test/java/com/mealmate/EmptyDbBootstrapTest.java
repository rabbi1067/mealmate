package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mealmate.service.BootstrapAdminService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Production first run: an empty DB + ADMIN_* env creates
 * exactly one Super Admin (meal sheet OFF), no sample data anywhere, and
 * dashboard/analytics/settlement return zeros until real data is added.
 */
@SpringBootTest(properties = {
        "mealmate.admin.name=Bootstrap Admin",
        "mealmate.admin.email=admin@example.com",
        "mealmate.admin.password=AdminPass123",
        "spring.datasource.url=jdbc:h2:mem:mealmate-empty;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EmptyDbBootstrapTest {
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    java.time.Clock calendarClock;

    private void openFixtureMonth(String month) {
        var date = java.time.YearMonth.parse(month).atDay(15);
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant())
                .when(calendarClock).instant();
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired BootstrapAdminService bootstrap;
    private final ObjectMapper json = new ObjectMapper();
    private static final AtomicInteger IP = new AtomicInteger(500);

    private JsonNode login(String email, String password) throws Exception {
        String ip = "10.9." + (IP.incrementAndGet() / 250) + "." + (IP.get() % 250 + 1);
        String body = mvc.perform(post("/api/auth/login").header("X-Forwarded-For", ip)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    @Test
    void bootstrapAdminValidationRejectsWeakPassword() {
        assertNotNull(BootstrapAdminService.validationError("Admin", "a@b.com", "short"));
        assertNotNull(BootstrapAdminService.validationError("Admin", "a@b.com", "onlyletters"));
        assertNotNull(BootstrapAdminService.validationError("Admin", "not-an-email", "AdminPass123"));
        assertNotNull(BootstrapAdminService.validationError("", "a@b.com", "AdminPass123"));
        assertNull(BootstrapAdminService.validationError("Admin", "a@b.com", "AdminPass123"));
    }

    @Test
    void emptyDbBootstrapZerosThenRealDataFlowsThrough() throws Exception {
        openFixtureMonth("2027-10");
        JsonNode admin = login("admin@example.com", "AdminPass123");
        String sup = admin.get("accessToken").asText();
        assertEquals("super", admin.get("user").get("role").asText());
        assertFalse(admin.get("user").get("mealSheetEnabled").asBoolean(), "bootstrap admin defaults OFF");

        // no sample users: exactly the bootstrap admin exists
        mvc.perform(get("/api/users").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.users.length()").value(1))
                .andExpect(jsonPath("$.users[0].email").value("admin@example.com"));

        // idempotent: re-running bootstrap creates/overwrites nothing
        assertFalse(bootstrap.ensureBootstrapAdmin());
        assertEquals(1, jdbc.queryForObject("select count(*) from app_users", Integer.class));

        // empty DB: zeros + empty rows, no errors, no sample values
        mvc.perform(get("/api/dashboard?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(0.0))
                .andExpect(jsonPath("$.totalMeals").value(0.0))
                .andExpect(jsonPath("$.totalCost").value(0.0))
                .andExpect(jsonPath("$.totalPaid").value(0.0))
                .andExpect(jsonPath("$.outstanding").value(0.0))
                .andExpect(jsonPath("$.budget").value(0.0))
                .andExpect(jsonPath("$.roomTotal").value(0.0))
                .andExpect(jsonPath("$.rosterCount").value(0))
                .andExpect(jsonPath("$.rows.length()").value(0));
        mvc.perform(get("/api/settlement?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(0.0))
                .andExpect(jsonPath("$.rows.length()").value(0));
        mvc.perform(get("/api/analytics?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalMeals").value(0.0))
                .andExpect(jsonPath("$.totalCost").value(0.0))
                .andExpect(jsonPath("$.rosterCount").value(0))
                .andExpect(jsonPath("$.budget").value(0.0))
                .andExpect(jsonPath("$.avgMealsPerMember").value(0.0))
                .andExpect(jsonPath("$.daily.length()").value(31))
                .andExpect(jsonPath("$.daily[0].meals").value(0.0))
                .andExpect(jsonPath("$.rows.length()").value(0));
        mvc.perform(get("/api/bootstrap?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bazar.length()").value(0))
                .andExpect(jsonPath("$.wifi.length()").value(0))
                .andExpect(jsonPath("$.settings.budget").value(0.0))
                .andExpect(jsonPath("$.settlement.totalCost").value(0.0));
        mvc.perform(get("/api/settings").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settings.budget").value(0.0));

        // create member (default OFF) -> meal rejected -> toggle ON -> meal + bazar
        String created = mvc.perform(post("/api/users").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"First Member\",\"email\":\"first@example.com\","
                                + "\"password\":\"Member123\",\"role\":\"member\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.mealSheetEnabled").value(false))
                .andReturn().getResponse().getContentAsString();
        long member = json.readTree(created).get("user").get("id").asLong();
        mvc.perform(put("/api/meals/day").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-10\",\"day\":1,\"entries\":[{\"userId\":" + member + ",\"value\":2.0}]}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("MEAL_SHEET_DISABLED"));
        mvc.perform(put("/api/users/" + member + "/meal-sheet").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/meals/day").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-10\",\"day\":1,\"entries\":[{\"userId\":" + member + ",\"value\":2.0}]}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/bazar").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member + ",\"month\":\"2027-10\",\"day\":1,\"amount\":300}"))
                .andExpect(status().isOk());

        // server-side calc now reflects real DB data: rate = 300/2 = 150
        mvc.perform(get("/api/settlement?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalMeals").value(2.0))
                .andExpect(jsonPath("$.totalCost").value(300.0))
                .andExpect(jsonPath("$.mealRate").value(150.0))
                .andExpect(jsonPath("$.rows[0].due").value(0.0));
        mvc.perform(get("/api/dashboard?month=2027-10").header("Authorization", "Bearer " + sup))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(150.0))
                .andExpect(jsonPath("$.rosterCount").value(1));

        // room edit by super must not appear in the member's activity log
        mvc.perform(post("/api/room/bills").header("Authorization", "Bearer " + sup)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-10\",\"type\":\"rent\",\"amount\":5000,"
                                + "\"splitMode\":\"equal\",\"participantIds\":[" + member + "]}"))
                .andExpect(status().isOk());
        String memberTok = login("first@example.com", "Member123").get("accessToken").asText();
        String logs = mvc.perform(get("/api/activity-logs?limit=500")
                        .header("Authorization", "Bearer " + memberTok))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode root = json.readTree(logs);
        assertEquals(root.get("activityLogs").size(), root.get("count").asInt());
        boolean sawMeal = false;
        for (JsonNode l : root.get("activityLogs")) {
            assertNotEquals("room", l.get("module").asText(), "member saw room log: " + l);
            assertNotEquals("user", l.get("module").asText(), "member saw user log: " + l);
            if (!l.get("actorId").isNull() && l.get("actorId").asLong() != member)
                assertNotEquals("security", l.get("module").asText(), "member saw others' security log: " + l);
            if (l.get("module").asText().equals("meal")) sawMeal = true;
        }
        assertTrue(sawMeal, "member should see meal logs");
        assertTrue(root.get("activityLogs").size() > 0);
    }
}
