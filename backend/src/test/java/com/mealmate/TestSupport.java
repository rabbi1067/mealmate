package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * Shared test context. Production code ships with zero sample data, so the
 * generic fixture roster below (password TestPass123, test code only) is
 * created here, idempotently, before each test:
 *   Admin One    admin@test.local   super   active,  meal sheet ON
 *   Manager One  manager@test.local manager active,  meal sheet ON
 *   Member One   member1@test.local member  active,  meal sheet ON
 *   Member Two   member2@test.local member  active,  meal sheet ON
 *   Member Three member3@test.local member  active,  meal sheet ON
 *   Pending One  pending@test.local member  pending, meal sheet OFF
 * Plus a little explicit fixture history: meals/bazar/payments in 2026-11
 * (settlement maths), 2025-06 rows (retention purge), one WiFi network and
 * default settings. Check-then-insert / upsert throughout, so re-running
 * against the shared in-memory H2 never duplicates users and restores the
 * roster state (role/status/meal-sheet) that a previous test may have
 * toggled. EmptyDbBootstrapTest and CalendarRolloverContextTest do NOT
 * extend this class and use their own databases, so they still prove the
 * truly-empty first run.
 * Each login uses a fresh X-Forwarded-For so the strict login rate limit
 * (5/min in test profile) doesn't leak between tests.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
abstract class TestSupport {
    static final String ADMIN = "admin@test.local";
    static final String MANAGER = "manager@test.local";
    static final String MEMBER1 = "member1@test.local";
    static final String MEMBER2 = "member2@test.local";
    static final String MEMBER3 = "member3@test.local";
    static final String PENDING = "pending@test.local";
    static final String PASSWORD = "TestPass123";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate fixtureJdbc;
    @Autowired PasswordEncoder fixtureEncoder;
    final ObjectMapper json = new ObjectMapper();
    private static final AtomicInteger IP = new AtomicInteger(1);
    /* Explicit ids for JDBC fixtures (ids are now sequence-assigned, with no
       column default); kept far above Hibernate's test allocations. */
    private static final AtomicLong RAW_IDS = new AtomicLong(900_000_000L);
    private static long rawId() { return RAW_IDS.incrementAndGet(); }

    static String freshIp() { return "10.0." + (IP.incrementAndGet() / 250) + "." + (IP.get() % 250 + 1); }

    @BeforeEach
    void ensureFixtures() {
        long admin = ensureUser("Admin One", ADMIN, "super", "active", true);
        long manager = ensureUser("Manager One", MANAGER, "manager", "active", true);
        long member1 = ensureUser("Member One", MEMBER1, "member", "active", true);
        long member2 = ensureUser("Member Two", MEMBER2, "member", "active", true);
        long member3 = ensureUser("Member Three", MEMBER3, "member", "active", true);
        ensureUser("Pending One", PENDING, "member", "pending", false);
        long[] roster = {admin, manager, member1, member2, member3};

        // 2026-11 history: 5 roster x 10 days x 2.0 meals, bazar 1500 -> rate 15
        for (long uid : roster)
            for (int day = 1; day <= 10; day++) ensureMeal(uid, "2026-11", day, 2.0);
        ensureBazar(member1, "2026-11", 1, 1000, "fixture bazar");
        ensureBazar(manager, "2026-11", 2, 500, "fixture bazar");
        for (long uid : roster) ensurePayment(uid, "2026-11", 1, 2000);

        // Two-years-ago rows so the retention purge has something to delete,
        // plus a kept-year marker (2026-01).
        for (int day = 1; day <= 5; day++) {
            ensureMeal(member1, "2025-06", day, 2.0);
            ensureMeal(member2, "2025-06", day, 2.0);
        }
        ensureBazar(member1, "2025-06", 3, 850, "fixture old bazar");
        ensurePayment(member1, "2025-06", 1, 2000);
        ensureMeal(member1, "2026-01", 1, 2.0);

        // One WiFi network (retention must keep it).
        if (count("select count(*) from wifi_networks where ssid=?", "TestNet") == 0)
            fixtureJdbc.update("insert into wifi_networks (id, ssid, password, security, hidden,"
                            + " created_at, updated_at) values (?,?,?,?,?,current_timestamp,current_timestamp)",
                    rawId(), "TestNet", "TestWifi123!", "WPA", false);

        ensureSetting("budget", "12000");
        ensureSetting("close_day", "1");
        ensureSetting("bazar_email_reminders", "false");
    }

    private int count(String sql, Object... args) {
        Integer n = fixtureJdbc.queryForObject(sql, Integer.class, args);
        return n == null ? 0 : n;
    }

    private long ensureUser(String name, String email, String role, String status, boolean mealSheet) {
        if (count("select count(*) from app_users where lower(email)=?", email) == 0) {
            fixtureJdbc.update("insert into app_users (id, name, email, phone, address, role, status,"
                            + " password_hash, meal_sheet_enabled, deleted, created_at, updated_at)"
                            + " values (?,?,?,?,?,?,?,?,?,?,current_timestamp,current_timestamp)",
                    rawId(), name, email, "", "", role, status, fixtureEncoder.encode(PASSWORD),
                    mealSheet, false);
        } else {
            // Restore roster invariants a previous test may have toggled.
            fixtureJdbc.update("update app_users set name=?, role=?, status=?,"
                            + " meal_sheet_enabled=?, deleted=? where lower(email)=?",
                    name, role, status, mealSheet, false, email);
        }
        return fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, email);
    }

    private void ensureMeal(long userId, String month, int day, double value) {
        if (count("select count(*) from meal_entries where user_id=? and month_key=? and day_no=?",
                userId, month, day) == 0)
            fixtureJdbc.update("insert into meal_entries (id, user_id, month_key, day_no, meal_value,"
                            + " created_at, updated_at) values (?,?,?,?,?,current_timestamp,current_timestamp)",
                    rawId(), userId, month, day, value);
    }

    private void ensureBazar(long userId, String month, int day, double amount, String note) {
        if (count("select count(*) from bazar_entries where user_id=? and month_key=? and day_no=?",
                userId, month, day) == 0)
            fixtureJdbc.update("insert into bazar_entries (id, user_id, month_key, day_no, amount, note,"
                            + " created_at, updated_at) values (?,?,?,?,?,?,current_timestamp,current_timestamp)",
                    rawId(), userId, month, day, amount, note);
    }

    private void ensurePayment(long userId, String month, int day, double amount) {
        if (count("select count(*) from payments where user_id=? and month_key=? and day_no=?",
                userId, month, day) == 0)
            fixtureJdbc.update("insert into payments (id, user_id, month_key, day_no, amount, note,"
                            + " created_at, updated_at) values (?,?,?,?,?,?,current_timestamp,current_timestamp)",
                    rawId(), userId, month, day, amount, "");
    }

    private void ensureSetting(String key, String value) {
        if (count("select count(*) from app_settings where setting_key=?", key) == 0)
            fixtureJdbc.update("insert into app_settings (id, setting_key, setting_value,"
                            + " created_at, updated_at) values (?,?,?,current_timestamp,current_timestamp)",
                    rawId(), key, value);
        else
            fixtureJdbc.update("update app_settings set setting_value=? where setting_key=?",
                    value, key);
    }

    JsonNode loginJson(String email) throws Exception {
        MvcResult r = mvc.perform(post("/api/auth/login")
                        .header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andReturn();
        if (r.getResponse().getStatus() != 200)
            throw new AssertionError("login failed for " + email + ": " + r.getResponse().getContentAsString());
        return json.readTree(r.getResponse().getContentAsString());
    }
    String token(String email) throws Exception { return loginJson(email).get("accessToken").asText(); }
    long userId(String email) throws Exception { return loginJson(email).get("user").get("id").asLong(); }
    static String bearer(String token) { return "Bearer " + token; }
}
