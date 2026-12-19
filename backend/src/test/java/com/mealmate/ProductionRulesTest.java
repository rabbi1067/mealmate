package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.HashSet;
import java.util.Set;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Production rules on the test-fixture roster: meal-sheet default OFF for every role,
 * meal-entry rejection for OFF users, server-side settlement/dashboard/analytics
 * maths, meal/bazar before→after audit, and the activity-log visibility matrix.
 * Each test uses its own users/month so order does not matter.
 */
class ProductionRulesTest extends TestSupport {
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    java.time.Clock calendarClock;

    private void openFixtureMonth(String month) {
        var date = java.time.YearMonth.parse(month).atDay(15);
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant())
                .when(calendarClock).instant();
    }

    @Autowired JdbcTemplate jdbc;

    @Test
    void bazarAndRoomWritesAreCommittedBeforeSuccess() throws Exception {
        openFixtureMonth("2027-10");
        String auth = bearer(token(ADMIN));
        long member = userId(MEMBER1);
        assertAmountLifecycle(auth, "/api/bazar", "bazar_entries",
                "{\"month\":\"2027-10\",\"userId\":" + member + ",\"day\":1,\"amount\":%d}");
        assertAmountLifecycle(auth, "/api/boro-bazar", "boro_bazar",
                "{\"month\":\"2027-10\",\"product\":\"Rice\",\"day\":1,\"amount\":%d}");
        assertAmountLifecycle(auth, "/api/room/bills", "room_bills",
                "{\"month\":\"2027-10\",\"type\":\"rent\",\"participantIds\":[" + member + "],\"amount\":%d}");
    }

    private void assertAmountLifecycle(String auth, String path, String table, String payload) throws Exception {
        String added = mvc.perform(post(path).header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(payload.formatted(120)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = json.readTree(added).path("entry").path("id").asLong();
        String amountQuery = "select amount from " + table + " where id=?";
        assertEquals(120.0, jdbc.queryForObject(amountQuery, Double.class, id));

        mvc.perform(put(path + "/" + id).header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(payload.formatted(150)))
                .andExpect(status().isOk());
        assertEquals(150.0, jdbc.queryForObject(amountQuery, Double.class, id));

        mvc.perform(delete(path + "/" + id).header("Authorization", auth))
                .andExpect(status().isOk());
        assertTrue(jdbc.queryForList(amountQuery, Double.class, id).isEmpty());
    }

    @Test
    void repeatedMealCellWithinOneRequestUsesTheLatestValue() throws Exception {
        openFixtureMonth("2027-10");
        long member = userId(MEMBER1);
        String auth = bearer(token(ADMIN));
        mvc.perform(put("/api/meals/day").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-10\",\"day\":2,\"entries\":[{\"userId\":" + member
                                + ",\"value\":1},{\"userId\":" + member + ",\"value\":1.25}]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(2));
        String valueQuery = "select meal_value from meal_entries where month_key='2027-10' and day_no=2 and user_id=?";
        assertEquals(1.25, jdbc.queryForObject(valueQuery, Double.class, member));

        mvc.perform(put("/api/meals/day").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-10\",\"day\":2,\"entries\":[{\"userId\":" + member + ",\"value\":0}]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));
        assertEquals(0.0, jdbc.queryForObject(valueQuery, Double.class, member));
    }

    private JsonNode createUser(String sup, String name, String email, String role) throws Exception {
        String body = mvc.perform(post("/api/users").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"email\":\"" + email
                                + "\",\"password\":\"Member123\",\"role\":\"" + role + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body).get("user");
    }

    private void mealDay(String token, String month, int day, long userId, double value, int expect) throws Exception {
        var req = mvc.perform(put("/api/meals/day").header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"month\":\"" + month + "\",\"day\":" + day
                        + ",\"entries\":[{\"userId\":" + userId + ",\"value\":" + value + "}]}"));
        if (expect == 200) req.andExpect(status().isOk());
        else req.andExpect(status().is(expect))
                .andExpect(jsonPath("$.error.code").value("MEAL_SHEET_DISABLED"));
    }

    @Test
    void mealSheetDefaultsOffForAllRolesAndOffUsersCannotReceiveMeals() throws Exception {
        openFixtureMonth("2027-06");
        String sup = token("admin@test.local");
        String manager = token("manager@test.local");
        for (String role : new String[]{"member", "manager", "super"}) {
            JsonNode u = createUser(sup, "Default Off " + role, "off-" + role + "@test.local", role);
            assertFalse(u.get("mealSheetEnabled").asBoolean(), role + " must default OFF");
        }
        // self-registration also defaults OFF
        String reg = mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Reg Off\",\"email\":\"reg-off@test.local\",\"password\":\"Member123\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertFalse(json.readTree(reg).get("user").get("mealSheetEnabled").asBoolean());

        long member = createUser(sup, "Gate Member", "gate-member@test.local", "member").get("id").asLong();
        // day entry, explicit range: rejected 403, nothing written
        mealDay(sup, "2027-06", 1, member, 2.0, 403);
        mvc.perform(post("/api/meals/range").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-06\",\"fromDay\":2,\"toDay\":3,\"value\":2.0,\"userIds\":[" + member + "]}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("MEAL_SHEET_DISABLED"));
        // apply-all succeeds for the ON roster and simply skips the OFF user
        mvc.perform(post("/api/meals/range").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-06\",\"fromDay\":5,\"toDay\":5,\"value\":1.0,\"all\":true}"))
                .andExpect(status().isOk());
        String meals = mvc.perform(get("/api/meals?month=2027-06").header("Authorization", bearer(sup)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode e : json.readTree(meals).get("entries"))
            assertNotEquals(member, e.get("userId").asLong(), "OFF user received a meal");

        // toggle ON (manager may) -> meals accepted; toggle OFF -> rejected again
        mvc.perform(put("/api/users/" + member + "/meal-sheet").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.mealSheetEnabled").value(true));
        mealDay(sup, "2027-06", 1, member, 2.0, 200);
        mvc.perform(put("/api/users/" + member + "/meal-sheet").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        mealDay(sup, "2027-06", 1, member, 0.0, 403); // even delete needs ON first
    }

    @Test
    void serverSideSettlementDashboardAnalyticsAfterMealAndBazar() throws Exception {
        openFixtureMonth("2027-07");
        String sup = token("admin@test.local");
        long member = createUser(sup, "Calc Member", "calc-member@test.local", "member").get("id").asLong();
        mvc.perform(put("/api/users/" + member + "/meal-sheet").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk());
        mealDay(sup, "2027-07", 1, member, 2.0, 200);
        mealDay(sup, "2027-07", 2, member, 2.0, 200);
        mvc.perform(post("/api/bazar").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member + ",\"month\":\"2027-07\",\"day\":1,\"amount\":400,\"note\":\"rice\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/boro-bazar").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-07\",\"day\":2,\"product\":\"Oil\",\"quantity\":1,\"amount\":200}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/payments").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member + ",\"month\":\"2027-07\",\"day\":1,\"amount\":500}"))
                .andExpect(status().isOk());

        // totalMeals=4, cost=400+200=600, rate=150, due=600-400-500=-300, balance=500+400-600=300
        String s = mvc.perform(get("/api/settlement?month=2027-07").header("Authorization", bearer(sup)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalMeals").value(4.0))
                .andExpect(jsonPath("$.memberBazarTotal").value(400.0))
                .andExpect(jsonPath("$.boroBazarTotal").value(200.0))
                .andExpect(jsonPath("$.totalCost").value(600.0))
                .andExpect(jsonPath("$.mealRate").value(150.0))
                .andExpect(jsonPath("$.totalPaid").value(500.0))
                .andReturn().getResponse().getContentAsString();
        JsonNode row = null;
        for (JsonNode r : json.readTree(s).get("rows")) if (r.get("userId").asLong() == member) row = r;
        assertNotNull(row);
        assertEquals(-300.0, row.get("due").asDouble());
        assertEquals(300.0, row.get("balanceIncludingBazar").asDouble());

        mvc.perform(get("/api/dashboard?month=2027-07").header("Authorization", bearer(sup)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(150.0))
                .andExpect(jsonPath("$.totalMeals").value(4.0))
                .andExpect(jsonPath("$.totalCost").value(600.0))
                .andExpect(jsonPath("$.rosterCount").value(greaterThan(0)));

        mvc.perform(get("/api/analytics?month=2027-07").header("Authorization", bearer(sup)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mealRate").value(150.0))
                .andExpect(jsonPath("$.totalCost").value(600.0))
                .andExpect(jsonPath("$.daily.length()").value(31))
                .andExpect(jsonPath("$.daily[0].meals").value(2.0))
                .andExpect(jsonPath("$.daily[0].bazar").value(400.0))
                .andExpect(jsonPath("$.daily[1].boroBazar").value(200.0))
                .andExpect(jsonPath("$.previousMonth.month").value("2027-06"))
                .andExpect(jsonPath("$.rows").isArray());
    }

    @Test
    void mealAndBazarAddEditDeleteAllAuditedWithBeforeAfter() throws Exception {
        openFixtureMonth("2027-08");
        String sup = token("admin@test.local");
        long member = createUser(sup, "Audit Trail User", "audit-user@test.local", "member").get("id").asLong();
        mvc.perform(put("/api/users/" + member + "/meal-sheet").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk());
        mealDay(sup, "2027-08", 3, member, 1.5, 200);   // add
        mealDay(sup, "2027-08", 3, member, 2.25, 200);  // edit
        mealDay(sup, "2027-08", 3, member, 0.0, 200);   // delete

        String added = mvc.perform(post("/api/bazar").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member + ",\"month\":\"2027-08\",\"day\":3,\"amount\":100,\"note\":\"egg\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long bazarId = json.readTree(added).get("entry").get("id").asLong();
        mvc.perform(put("/api/bazar/" + bazarId).header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member + ",\"month\":\"2027-08\",\"day\":4,\"amount\":150,\"note\":\"egg fish\"}"))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/bazar/" + bazarId).header("Authorization", bearer(sup)))
                .andExpect(status().isOk());

        Set<String> mealPairs = new HashSet<>(), bazarActions = new HashSet<>();
        String mealLogs = mvc.perform(get("/api/activity-logs?module=meal&q=Audit&limit=100")
                        .header("Authorization", bearer(sup)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode l : json.readTree(mealLogs).get("activityLogs"))
            mealPairs.add(l.get("action").asText() + "|" + l.get("before").asText() + "->" + l.get("after").asText());
        assertTrue(mealPairs.contains("Meal add|0.0->1.5"), mealPairs.toString());
        assertTrue(mealPairs.contains("Meal edit|1.5->2.25"), mealPairs.toString());
        assertTrue(mealPairs.contains("Meal delete|2.25->0.0"), mealPairs.toString());

        String bazarLogs = mvc.perform(get("/api/activity-logs?module=bazar&q=Audit&limit=100")
                        .header("Authorization", bearer(sup)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode l : json.readTree(bazarLogs).get("activityLogs")) {
            bazarActions.add(l.get("action").asText());
            if (l.get("action").asText().equals("Bazar edit")) {
                assertTrue(l.get("before").asText().contains("100"), l.toString());
                assertTrue(l.get("after").asText().contains("150"), l.toString());
            }
            if (l.get("action").asText().equals("Bazar delete"))
                assertTrue(l.get("before").asText().contains("150"), l.toString());
        }
        assertEquals(Set.of("Bazar add", "Bazar edit", "Bazar delete"), bazarActions);
    }

    @Test
    void activityLogVisibilityMatrix() throws Exception {
        openFixtureMonth("2027-09");
        String sup = token("admin@test.local");
        String manager = token("manager@test.local");
        String memberTok = token("member1@test.local");
        long adminId = userId("admin@test.local"), managerId = userId("manager@test.local"), member1 = userId("member1@test.local");

        // super performs one of each sensitive/operational action
        long target = createUser(sup, "Visibility Target", "visibility-target@test.local", "member").get("id").asLong();
        mvc.perform(put("/api/users/" + target).header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"phone\":\"01000000000\"}"))
                .andExpect(status().isOk());
        String wifi = mvc.perform(post("/api/wifi").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"ssid\":\"VisibilityNet-xyz\",\"password\":\"secret123\",\"security\":\"WPA\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long wifiId = json.readTree(wifi).get("entry").get("id").asLong();
        mvc.perform(post("/api/room/bills").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"type\":\"rent\",\"amount\":9000,\"splitMode\":\"equal\",\"participantIds\":[" + member1 + "]}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/payments").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2027-09\",\"day\":1,\"amount\":100}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/settings").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"budget\":13500,\"closeDay\":1}"))
                .andExpect(status().isOk());
        jdbc.update("insert into activity_logs (id, actor_id, actor_name, actor_role, action, module, target,"
                        + " before_text, after_text, month_key, ip, device, created_at, updated_at)"
                        + " values (950000011,?,?,?,?,?,?,?,?,?, ?,?, current_timestamp, current_timestamp)",
                adminId, "Admin One", "super", "Settlement edit", "settlement", "2027-09", "—", "x",
                "2027-09", "1.2.3.4", "test-device");

        Set<String> memberForbidden = Set.of("room", "wifi", "user", "payment", "settlement", "settings", "security");
        JsonNode memberLogs = logs(memberTok, "limit=1000");
        for (JsonNode l : memberLogs) {
            long actor = l.get("actorId").isNull() ? -1 : l.get("actorId").asLong();
            if (actor != member1)
                assertFalse(memberForbidden.contains(l.get("module").asText()),
                        "member saw forbidden log: " + l);
        }
        // filtered/search/count views leak nothing either
        assertEquals(0, logs(memberTok, "module=wifi&q=VisibilityNet-xyz").size());
        assertEquals(0, logs(memberTok, "q=VisibilityNet-xyz").size());
        assertEquals(0, logs(memberTok, "module=room").size() == 0 ? 0
                : countOthers(logs(memberTok, "module=room"), member1));

        // manager: operational incl. room/wifi/user/settlement/payment, never others' settings/security
        JsonNode managerLogs = logs(manager, "limit=1000");
        Set<String> managerModules = new HashSet<>();
        for (JsonNode l : managerLogs) {
            long actor = l.get("actorId").isNull() ? -1 : l.get("actorId").asLong();
            if (actor != managerId) {
                managerModules.add(l.get("module").asText());
                assertFalse(Set.of("settings", "security").contains(l.get("module").asText()),
                        "manager saw forbidden log: " + l);
            }
        }
        assertTrue(managerModules.containsAll(Set.of("room", "wifi", "user", "settlement", "payment")),
                managerModules.toString());

        // super sees everything
        assertTrue(logs(sup, "module=wifi&q=VisibilityNet-xyz").size() >= 1);
        assertTrue(logs(sup, "module=settings").size() >= 1);
        assertTrue(logs(sup, "module=security").size() >= 1);

        mvc.perform(delete("/api/wifi/" + wifiId).header("Authorization", bearer(sup)))
                .andExpect(status().isOk());
    }


    @Test
    void slipsCrudAndSettingsBodiesAccepted() throws Exception {
        openFixtureMonth("2027-11");
        String sup = token(ADMIN);
        String member = token(MEMBER1);
        long member1 = userId(MEMBER1);

        // POST /api/slips (member own slip, frontend body shape incl. image data URL)
        String added = mvc.perform(post("/api/slips").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2027-11\",\"day\":3,"
                                + "\"title\":\"Bazar slip\",\"amount\":450,\"note\":\"rice\","
                                + "\"imageData\":\"data:image/png;base64,iVBORw0KGgo=\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entry.amount").value(450.0))
                .andExpect(jsonPath("$.entry.title").value("Bazar slip"))
                .andExpect(jsonPath("$.entry.hasImage").value(true))
                .andReturn().getResponse().getContentAsString();
        long slipId = json.readTree(added).get("entry").get("id").asLong();

        // PUT /api/slips/{id}
        mvc.perform(put("/api/slips/" + slipId).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2027-11\",\"day\":4,"
                                + "\"title\":\"Bazar slip edited\",\"amount\":500,\"note\":\"rice oil\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entry.amount").value(500.0))
                .andExpect(jsonPath("$.entry.day").value(4));

        // DELETE /api/slips/{id}, then it is gone from the list
        mvc.perform(delete("/api/slips/" + slipId).header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ok").value(true));
        String list = mvc.perform(get("/api/slips?month=2027-11").header("Authorization", bearer(member)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode e : json.readTree(list).get("slips"))
            assertNotEquals(slipId, e.get("id").asLong(), "deleted slip still listed");

        // PUT /api/settings with {budget} only, {closeDay} only, then both (restore)
        mvc.perform(put("/api/settings").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"budget\":13500}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settings.budget").value(13500.0));
        mvc.perform(put("/api/settings").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"closeDay\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settings.closeDay").value(5))
                .andExpect(jsonPath("$.settings.budget").value(13500.0));
        mvc.perform(put("/api/settings").header("Authorization", bearer(sup))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"budget\":12000,\"closeDay\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settings.budget").value(12000.0))
                .andExpect(jsonPath("$.settings.closeDay").value(1));
    }

    private JsonNode logs(String token, String query) throws Exception {
        String body = mvc.perform(get("/api/activity-logs?" + query).header("Authorization", bearer(token)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode root = json.readTree(body);
        assertEquals(root.get("activityLogs").size(), root.get("count").asInt(),
                "count must match the visible list");
        return root.get("activityLogs");
    }

    private int countOthers(JsonNode logs, long self) {
        int n = 0;
        for (JsonNode l : logs) if (l.get("actorId").isNull() || l.get("actorId").asLong() != self) n++;
        return n;
    }
}
