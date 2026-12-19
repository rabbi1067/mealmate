package com.mealmate;

import com.mealmate.domain.BazarDate;
import com.mealmate.repo.Dao;
import com.mealmate.service.MailService;
import com.mealmate.service.ReminderService;
import com.mealmate.service.RetentionService;
import com.mealmate.service.SettingsService;
import com.mealmate.service.Views;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Calendar-automatic behaviour simulated at the 2026 -> 2027 rollover with a
 * fixed Asia/Dhaka Clock, plus MealMate / ENGINEER BROTHERS email branding.
 */
class CalendarAndBrandingTest extends TestSupport {
    @Autowired Dao dao;
    @Autowired JdbcTemplate jdbc;
    @Autowired RetentionService retention;
    @Autowired ReminderService reminders;

    private static Clock fixed(String date) {
        ZoneId dhaka = ZoneId.of("Asia/Dhaka");
        return Clock.fixed(LocalDate.parse(date).atStartOfDay(dhaka).toInstant(), dhaka);
    }

    @Test
    void january2027RollsCurrentMonthAndMonthLock() throws Exception {
        Clock jan2027 = fixed("2027-01-15");
        assertEquals("2027-01", Views.currentMonth(jan2027));
        assertEquals(LocalDate.of(2027, 1, 15), Views.todayDhaka(jan2027));
        SettingsService settings = new SettingsService(dao, jan2027);
        assertEquals("open", settings.monthState("2027-01"));
        assertEquals("open", settings.monthState("2027-02"));
        assertEquals("closed", settings.monthState("2026-12")); // closeDay=1, grace over by Jan 15
        assertEquals("closed", settings.monthState("2026-11"));

        // default month (no ?month=) follows the server clock, never a hardcoded month
        String member = token("member1@test.local");
        String body = mvc.perform(get("/api/dashboard").header("Authorization", bearer(member)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(Views.currentMonth(), json.readTree(body).get("month").asText());
        mvc.perform(get("/api/analytics").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value(Views.currentMonth()));
        mvc.perform(get("/api/settlement").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value(Views.currentMonth()));
    }

    @Test
    void closedMonthCorrectionPersistsAndFutureWritesAreRejected() throws Exception {
        long user = userId(MEMBER1);
        String admin = bearer(token(ADMIN));
        String member = bearer(token(MEMBER1));
        var current = java.time.YearMonth.now(Views.DHAKA);
        String past = current.minusMonths(2).toString();
        String future = current.plusMonths(1).toString();
        String reason = "Correct historical meal count";
        String entry = ",\"day\":28,\"entries\":[{\"userId\":" + user + ",\"value\":3.25}]";
        String historical = "{\"month\":\"" + past + "\"" + entry;
        fixtureJdbc.update("delete from meal_entries where month_key=? and user_id=? and day_no=28", past, user);
        try {
            mvc.perform(put("/api/meals/day").header("Authorization", member)
                            .contentType(MediaType.APPLICATION_JSON).content(historical + "}"))
                    .andExpect(status().isForbidden());
            mvc.perform(put("/api/meals/day").header("Authorization", admin)
                            .contentType(MediaType.APPLICATION_JSON).content(historical + "}"))
                    .andExpect(status().isBadRequest());
            mvc.perform(put("/api/meals/day").header("Authorization", admin)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(historical + ",\"reason\":\"" + reason + "\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));
            assertEquals(3.25, fixtureJdbc.queryForObject(
                    "select meal_value from meal_entries where month_key=? and user_id=? and day_no=28",
                    Double.class, past, user));
            assertTrue(fixtureJdbc.queryForObject(
                    "select count(*) from activity_logs where reason=?", Integer.class, reason) > 0);
            // Existing audit events predate the stable record reference.
            fixtureJdbc.update("update activity_logs set record_id=null where reason=?", reason);
            mvc.perform(get("/api/meals/reasons").param("month", past).param("day", "28")
                            .header("Authorization", admin))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.reasons['" + user + "']").value(reason));
            mvc.perform(get("/api/meals/reasons").param("month", past).param("day", "28")
                            .header("Authorization", member))
                    .andExpect(status().isForbidden());
            String revision = "Recount meals using the paper register";
            mvc.perform(put("/api/meals/day").header("Authorization", admin)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(historical.replace("3.25", "4.0") + ",\"reason\":\"" + revision + "\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));
            mvc.perform(get("/api/meals/reasons").param("month", past).param("day", "28")
                            .header("Authorization", admin))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.reasons['" + user + "']").value(revision));
            assertEquals(1, fixtureJdbc.queryForObject(
                    "select count(*) from activity_logs where reason=?", Integer.class, reason));
            mvc.perform(put("/api/meals/day").header("Authorization", admin)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"month\":\"" + future + "\"" + entry + ",\"reason\":\"" + reason + "\"}"))
                    .andExpect(status().isBadRequest());
        } finally {
            fixtureJdbc.update("delete from meal_entries where month_key=? and user_id=? and day_no=28", past, user);
            fixtureJdbc.update("delete from activity_logs where reason in (?,?)", reason, "Recount meals using the paper register");
        }
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void savedBazarReasonBelongsToOneEntry() throws Exception {
        String admin = bearer(token(ADMIN));
        String month = java.time.YearMonth.now(Views.DHAKA).minusMonths(2).toString();
        String bazar = "{\"month\":\"" + month + "\",\"day\":26,\"amount\":321,\"reason\":\"Receipt correction\"}";
        var response = mvc.perform(post("/api/bazar").header("Authorization", admin)
                        .contentType(MediaType.APPLICATION_JSON).content(bazar))
                .andExpect(status().isOk()).andReturn().getResponse();
        long id = json.readTree(response.getContentAsString()).path("entry").path("id").asLong();
        mvc.perform(get("/api/bazar/" + id + "/reason").header("Authorization", bearer(token(MANAGER))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reason").value("Receipt correction"));
    }

    @Test
    void retentionAtJan2027Keeps2025And2026() throws Exception {
        long member1 = userId("member1@test.local");
        jdbc.update("insert into meal_entries (id, user_id, month_key, day_no, meal_value, created_at, updated_at)"
                + " values (950000001,?,?,?,?,current_timestamp,current_timestamp)", member1, "2025-12", 20, 2.0);
        jdbc.update("insert into meal_entries (id, user_id, month_key, day_no, meal_value, created_at, updated_at)"
                + " values (950000002,?,?,?,?,current_timestamp,current_timestamp)", member1, "2026-01", 20, 2.0);

        var counts = retention.purge(fixed("2027-01-01"));
        assertEquals(0, counts.get("meals"));
        assertTrue(jdbc.queryForObject(
                "select count(*) from meal_entries where month_key < '2026-01'", Integer.class) > 0);
        assertTrue(jdbc.queryForObject(
                "select count(*) from meal_entries where month_key = '2026-01'", Integer.class) > 0);
    }

    @Test
    void bazarReminderCrossesYearBoundary() throws Exception {
        String manager = token("manager@test.local");
        long member1 = userId("member1@test.local");
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member1 + ",\"month\":\"2027-01\",\"fromDay\":1,\"toDay\":7}"))
                .andExpect(status().isOk());
        // Dec 31 2026 -> duty starting Jan 1 2027 is "tomorrow"
        var out = reminders.runForDate(LocalDate.of(2026, 12, 31));
        assertTrue(out.get("duties") >= 1, out.toString());
        Integer n = jdbc.queryForObject(
                "select count(*) from notifications where user_id=? and dedupe_key like 'bazar-reminder:%:2027-01-01'",
                Integer.class, member1);
        assertTrue(n >= 1);
    }

    @Test
    void reminderEmailBrandingWithAndWithoutLogo() {
        BazarDate d = new BazarDate();
        d.month = "2027-01"; d.fromDay = 1; d.toDay = 7;

        assertEquals("MealMate | Bazar duty reminder — starts tomorrow, 2027-01-01",
                MailService.reminderSubject("2027-01-01"));

        String text = MailService.reminderText("Member One", d, "2027-01-01");
        assertTrue(text.contains("MealMate"), text);
        assertTrue(text.contains("ENGINEER BROTHERS"), text);
        assertTrue(text.contains("2027-01-01"), text);

        // no logo URL -> text branding, no broken image
        String html = MailService.reminderHtml("Member One", d, "2027-01-01", "");
        assertTrue(html.contains("#2F4A33"), html);
        assertTrue(html.contains(MailService.CORAL), html);
        assertTrue(html.contains("ENGINEER BROTHERS"), html);
        assertTrue(html.contains("MealMate"), html);
        assertFalse(html.contains("<img"), html);

        // hosted logo URL -> image included; relative path -> ignored
        String withLogo = MailService.reminderHtml("Member One", d, "2027-01-01",
                "https://example.com/mealmate-logo.png");
        assertTrue(withLogo.contains("<img src=\"https://example.com/mealmate-logo.png\""), withLogo);
        assertFalse(MailService.reminderHtml("Member One", d, "2027-01-01", "/logo.png").contains("<img"));
    }
}
