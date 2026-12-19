package com.mealmate;

import com.mealmate.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;

import java.sql.Timestamp;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Security audit checks: JWT secret fail-fast, BCrypt strength, security
 * headers, CORS lock, register/forgot rate limits, reset-code expiry +
 * single-use, refresh revocation on block, authorization spot matrix.
 */
class SecurityAuditTest extends TestSupport {
    private static final java.util.concurrent.atomic.AtomicLong RESET_IDS =
            new java.util.concurrent.atomic.AtomicLong(950_000_100L);

    @Test
    void jwtSecretFailFastInProd() {
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");
        assertThrows(IllegalStateException.class, () -> new JwtService("short", prod));
        assertThrows(IllegalStateException.class, () -> new JwtService("", prod));
        assertDoesNotThrow(() -> new JwtService("x".repeat(48), prod));
    }

    @Test
    void bcryptCostAtLeast10() {
        String hash = fixtureEncoder.encode("whatever123");
        assertTrue(hash.startsWith("$2"), hash);
        int cost = Integer.parseInt(hash.split("\\$")[2]);
        assertTrue(cost >= 10, "BCrypt cost " + cost);
    }

    @Test
    void securityHeadersPresent() throws Exception {
        mvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"))
                .andExpect(header().exists("Content-Security-Policy"));
    }

    @Test
    void corsLockedToFrontendOrigin() throws Exception {
        mvc.perform(options("/api/users")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
        var evil = mvc.perform(options("/api/users")
                        .header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "GET"))
                .andReturn();
        assertNull(evil.getResponse().getHeader("Access-Control-Allow-Origin"),
                "unlisted origin must not be reflected");
    }

    @Test
    void forgotAndRegisterRateLimited() throws Exception {
        // Test profile strict limit is 5/min per IP per path; dedicated IPs.
        int last = 0;
        for (int i = 0; i < 15 && last != 429; i++) {
            last = mvc.perform(post("/api/auth/password/forgot")
                            .header("X-Forwarded-For", "203.0.113.91")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"ghost@test.local\"}"))
                    .andReturn().getResponse().getStatus();
        }
        assertEquals(429, last, "forgot must rate-limit");
        last = 0;
        for (int i = 0; i < 15 && last != 429; i++) {
            last = mvc.perform(post("/api/auth/register")
                            .header("X-Forwarded-For", "203.0.113.92")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Rate Test\",\"email\":\"rate" + i + "-"
                                    + System.nanoTime() + "@test.local\",\"password\":\""
                                    + PASSWORD + "\"}"))
                    .andReturn().getResponse().getStatus();
        }
        assertEquals(429, last, "register must rate-limit");
    }

    @Test
    void resetCodeSingleUseAndExpiry() throws Exception {
        String email = "resetcheck@test.local";
        long id;
        if (fixtureJdbc.queryForObject("select count(*) from app_users where lower(email)=?",
                Integer.class, email) == 0) {
            String body = mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Reset Check\",\"email\":\"" + email
                                    + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            id = json.readTree(body).get("user").get("id").asLong();
            mvc.perform(post("/api/users/" + id + "/approve")
                            .header("Authorization", bearer(token(ADMIN))))
                    .andExpect(status().isOk());
        } else {
            id = fixtureJdbc.queryForObject(
                    "select id from app_users where lower(email)=?", Long.class, email);
            fixtureJdbc.update("update app_users set status='active', password_hash=? where id=?",
                    fixtureEncoder.encode(PASSWORD), id);
        }
        // Expired code is rejected.
        insertReset(id, email, "111111", Instant.now().minusSeconds(60));
        reset(email, "111111", "NewPass123", 400);
        // Valid code works once...
        insertReset(id, email, "222222", Instant.now().plusSeconds(600));
        reset(email, "999999", "NewPass123", 400);
        reset(email, "222222", "NewPass123", 200);
        // ...and cannot be reused.
        reset(email, "222222", "OtherPass123", 400);
        // Stored code is hashed, never plaintext.
        Integer plain = fixtureJdbc.queryForObject(
                "select count(*) from password_resets where code_hash in ('111111','222222')",
                Integer.class);
        assertEquals(0, plain);
        // Restore the fixture password for any later run.
        fixtureJdbc.update("update app_users set password_hash=? where id=?",
                fixtureEncoder.encode(PASSWORD), id);
    }

    private void insertReset(long userId, String email, String code, Instant expires) {
        fixtureJdbc.update("update password_resets set used=true where user_id=?", userId);
        fixtureJdbc.update("insert into password_resets (id, user_id, code_hash, expires_at, used,"
                        + " created_at, updated_at) values (?,?,?,?,?,current_timestamp,current_timestamp)",
                RESET_IDS.incrementAndGet(), userId, JwtService.sha256(email + ":" + code),
                Timestamp.from(expires), false);
    }

    private void reset(String email, String code, String newPassword, int status) throws Exception {
        mvc.perform(post("/api/auth/password/reset").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code
                                + "\",\"newPassword\":\"" + newPassword + "\"}"))
                .andExpect(status().is(status));
    }

    @Test
    void blockRevokesRefreshToken() throws Exception {
        String email = "blockcheck@test.local";
        long id;
        if (fixtureJdbc.queryForObject("select count(*) from app_users where lower(email)=?",
                Integer.class, email) == 0) {
            String body = mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Block Check\",\"email\":\"" + email
                                    + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            id = json.readTree(body).get("user").get("id").asLong();
        } else {
            id = fixtureJdbc.queryForObject(
                    "select id from app_users where lower(email)=?", Long.class, email);
        }
        String admin = token(ADMIN);
        mvc.perform(post("/api/users/" + id + "/approve").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        String refresh = loginJson(email).get("refreshToken").asText();
        mvc.perform(post("/api/users/" + id + "/block").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/refresh").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"" + refresh + "\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/users/" + id + "/unblock").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
    }

    @Test
    void authorizationSpotMatrix() throws Exception {
        String member = token(MEMBER1);
        String manager = token(MANAGER);
        long member2 = userId(MEMBER2);
        // Member cannot toggle meal sheet, write bazar dates, wifi, or room bills.
        mvc.perform(put("/api/users/" + member2 + "/meal-sheet")
                        .header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/bazar-dates").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + member2
                                + ",\"month\":\"2027-09\",\"fromDay\":1,\"toDay\":7}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/wifi").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"ssid\":\"Nope\",\"password\":\"Nope1234\",\"security\":\"WPA2\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/room/bills").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-09\",\"type\":\"rent\",\"amount\":1000,"
                                + "\"splitMode\":\"equal\",\"participantIds\":[" + member2 + "]}"))
                .andExpect(status().isForbidden());
        // Email-reminder toggle is Super Admin only (manager denied).
        mvc.perform(put("/api/settings/email-reminders").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());
        // Member cannot create users.
        mvc.perform(post("/api/users").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sneaky User\",\"email\":\"sneaky@test.local\","
                                + "\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isForbidden());
    }
}
