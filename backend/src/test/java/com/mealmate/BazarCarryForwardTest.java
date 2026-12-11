package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import com.mealmate.service.ReminderService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bazar-duty carry-forward: unchanged ranges repeat automatically into the
 * next month/year (Dec 1–7 -> Jan 1–7), clamp in short months, copy-on-write
 * on edit, explicitly-emptied months stay empty, reminders use effective duties.
 */
class BazarCarryForwardTest extends TestSupport {

    @Autowired ReminderService reminders;

    private long uid(String email) {
        return fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, email);
    }

    private JsonNode duties(String token, String month) throws Exception {
        String body = mvc.perform(get("/api/bazar-dates?month=" + month)
                        .header("Authorization", bearer(token)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body).get("bazarDates");
    }

    private void addDuty(String token, long userId, String month, int from, int to) throws Exception {
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + userId + ",\"month\":\"" + month
                                + "\",\"fromDay\":" + from + ",\"toDay\":" + to + "}"))
                .andExpect(status().isOk());
    }

    @Test
    void decemberDutiesRepeatInJanuaryAndClampInFebruary() throws Exception {
        String admin = token(ADMIN);
        // Clean slate for the test window (explicit-empty markers included).
        fixtureJdbc.update("delete from bazar_dates where month_key between '2028-12' and '2029-03'");
        fixtureJdbc.update("delete from app_settings where setting_key like 'bazar_dates_explicit:2029-%'");
        addDuty(admin, uid(MEMBER1), "2028-12", 1, 7);
        addDuty(admin, uid(MEMBER2), "2028-12", 29, 31);

        JsonNode jan = duties(admin, "2029-01");
        assertEquals(2, jan.size(), jan.toString());
        assertEquals(1, jan.get(0).get("fromDay").asInt());
        assertEquals(7, jan.get(0).get("toDay").asInt());
        assertEquals("2029-01", jan.get(0).get("month").asText());
        assertTrue(jan.get(0).get("inherited").asBoolean());
        assertEquals(29, jan.get(1).get("fromDay").asInt());
        assertEquals(31, jan.get(1).get("toDay").asInt());

        // February 2029 has 28 days: 29–31 clamps to 28–28, never invalid.
        JsonNode feb = duties(admin, "2029-02");
        assertEquals(2, feb.size(), feb.toString());
        assertEquals(28, feb.get(1).get("fromDay").asInt());
        assertEquals(28, feb.get(1).get("toDay").asInt());

        // Reminder fires for the inherited Jan 1 duty (run on Dec 31).
        reminders.runForDate(LocalDate.of(2028, 12, 31));
        Integer notif = fixtureJdbc.queryForObject(
                "select count(*) from notifications where user_id=? and dedupe_key=?",
                Integer.class, uid(MEMBER1), "bazar-reminder:" + uid(MEMBER1) + ":2029-01-01");
        assertEquals(1, notif);
        // Dedupe: running again creates no second notification.
        reminders.runForDate(LocalDate.of(2028, 12, 31));
        assertEquals(1, fixtureJdbc.queryForObject(
                "select count(*) from notifications where user_id=? and dedupe_key=?",
                Integer.class, uid(MEMBER1), "bazar-reminder:" + uid(MEMBER1) + ":2029-01-01"));
    }

    @Test
    void editingInheritedMonthDoesNotChangePastAndDeleteAllStaysEmpty() throws Exception {
        String admin = token(ADMIN);
        fixtureJdbc.update("delete from bazar_dates where month_key between '2030-12' and '2031-03'");
        fixtureJdbc.update("delete from app_settings where setting_key like 'bazar_dates_explicit:2031-%'");
        addDuty(admin, uid(MEMBER1), "2030-12", 1, 7);
        long sourceId = duties(admin, "2030-12").get(0).get("id").asLong();

        // Edit the inherited January entry (source id + January month).
        mvc.perform(put("/api/bazar-dates/" + sourceId)
                        .header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + uid(MEMBER1)
                                + ",\"month\":\"2031-01\",\"fromDay\":2,\"toDay\":8}"))
                .andExpect(status().isOk());

        JsonNode dec = duties(admin, "2030-12");
        assertEquals(1, dec.get(0).get("fromDay").asInt(), "December must be untouched");
        assertEquals(7, dec.get(0).get("toDay").asInt());
        JsonNode jan = duties(admin, "2031-01");
        assertEquals(2, jan.get(0).get("fromDay").asInt());
        assertEquals(8, jan.get(0).get("toDay").asInt());
        assertFalse(jan.get(0).get("inherited").asBoolean());
        // February now inherits January's edited list.
        assertEquals(2, duties(admin, "2031-02").get(0).get("fromDay").asInt());

        // Delete every January duty: January stays empty, February too
        // (explicit empty month stops inheritance — no resurrection).
        long janId = jan.get(0).get("id").asLong();
        mvc.perform(delete("/api/bazar-dates/" + janId + "?month=2031-01")
                        .header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        assertEquals(0, duties(admin, "2031-01").size());
        assertEquals(0, duties(admin, "2031-02").size());
        assertEquals(1, duties(admin, "2030-12").size(), "December still intact");
    }

    @Test
    void overlapStillRejectedOnExplicitEdit() throws Exception {
        String admin = token(ADMIN);
        fixtureJdbc.update("delete from bazar_dates where month_key='2032-05'");
        fixtureJdbc.update("delete from app_settings where setting_key='bazar_dates_explicit:2032-05'");
        addDuty(admin, uid(MEMBER1), "2032-05", 1, 7);
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + uid(MEMBER2)
                                + ",\"month\":\"2032-05\",\"fromDay\":5,\"toDay\":10}"))
                .andExpect(status().isConflict());
    }
}
