package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import com.mealmate.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;

import java.time.YearMonth;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Regression coverage for the hardening pass: live JWT re-validation,
 * lazy slip images + edit/clear semantics, payload caps, roster guards,
 * per-account reset attempt limiting and configurable JWT lifetimes.
 */
class HardeningRegressionTest extends TestSupport {
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    java.time.Clock calendarClock;

    private void openMonth(String month) {
        var date = YearMonth.parse(month).atDay(15);
        org.mockito.Mockito.doReturn(date.atStartOfDay(com.mealmate.service.Views.DHAKA).toInstant())
                .when(calendarClock).instant();
    }

    @Test
    void blockedTokensAreRejectedAndRoleChangesApplyImmediately() throws Exception {
        String admin = token(ADMIN);
        JsonNode m3 = loginJson(MEMBER3);
        String m3Token = m3.get("accessToken").asText();
        long m3Id = m3.get("user").get("id").asLong();
        mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(m3Token)))
                .andExpect(status().isOk());
        mvc.perform(post("/api/users/" + m3Id + "/block").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        try {
            mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(m3Token)))
                    .andExpect(status().isUnauthorized());
        } finally {
            mvc.perform(post("/api/users/" + m3Id + "/unblock").header("Authorization", bearer(admin)))
                    .andExpect(status().isOk());
        }
        // Unblocked: the still-unexpired access token works again.
        mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(m3Token)))
                .andExpect(status().isOk());

        JsonNode m2 = loginJson(MEMBER2);
        String oldMemberToken = m2.get("accessToken").asText();
        long m2Id = m2.get("user").get("id").asLong();
        mvc.perform(put("/api/users/" + m2Id).header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"manager\"}"))
                .andExpect(status().isOk());
        try {
            // Same token now carries fresh manager authority from the DB.
            mvc.perform(put("/api/users/" + m3Id + "/meal-sheet").header("Authorization", bearer(oldMemberToken))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                    .andExpect(status().isOk());
            mvc.perform(put("/api/users/" + m2Id).header("Authorization", bearer(admin))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"member\"}"))
                    .andExpect(status().isOk());
            // Demoted: no new token needed for the old token to lose admin access.
            mvc.perform(put("/api/users/" + m3Id + "/meal-sheet").header("Authorization", bearer(oldMemberToken))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                    .andExpect(status().isForbidden());
        } finally {
            mvc.perform(put("/api/users/" + m2Id).header("Authorization", bearer(admin))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"member\"}"))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void slipImageLazyEndpointAndEditSemantics() throws Exception {
        openMonth("2027-12");
        String member = token(MEMBER1);
        String member2 = token(MEMBER2);
        long m1 = userId(MEMBER1);
        String added = mvc.perform(post("/api/slips").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":" + m1 + ",\"month\":\"2027-12\",\"day\":3,"
                                + "\"title\":\"Receipt\",\"amount\":420,\"note\":\"groceries\","
                                + "\"imageData\":\"data:image/png;base64,iVBORw0KGgo=\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entry.hasImage").value(true))
                .andExpect(jsonPath("$.entry.createdAt").exists())
                .andExpect(jsonPath("$.entry.updatedAt").exists())
                .andReturn().getResponse().getContentAsString();
        long slipId = json.readTree(added).get("entry").get("id").asLong();

        // Bootstrap carries only hasImage; image bytes are fetched lazily.
        mvc.perform(get("/api/bootstrap?month=2027-12").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slips[0].id").value(slipId))
                .andExpect(jsonPath("$.slips[0].hasImage").value(true))
                .andExpect(jsonPath("$.slips[0].imageData").doesNotExist());
        mvc.perform(get("/api/slips/" + slipId + "/image").header("Authorization", bearer(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(slipId))
                .andExpect(jsonPath("$.imageData").value("data:image/png;base64,iVBORw0KGgo="));
        mvc.perform(get("/api/slips/" + slipId + "/image").header("Authorization", bearer(member2)))
                .andExpect(status().isForbidden());

        // Title-only edit preserves the stored image.
        mvc.perform(put("/api/slips/" + slipId).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":3,\"title\":\"Receipt renamed\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entry.hasImage").value(true));
        mvc.perform(get("/api/slips/" + slipId + "/image").header("Authorization", bearer(member)))
                .andExpect(status().isOk());

        // Non-raster MIME rejected; oversized payload returns 413; '' clears.
        mvc.perform(put("/api/slips/" + slipId).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":3,\"title\":\"Bad\","
                                + "\"imageData\":\"data:image/svg+xml;base64,PHN2Zz4=\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        String huge = "data:image/png;base64," + "A".repeat(2_800_001);
        mvc.perform(put("/api/slips/" + slipId).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":3,\"title\":\"Huge\",\"imageData\":\"" + huge + "\"}"))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.error.code").value("PAYLOAD_TOO_LARGE"));
        mvc.perform(put("/api/slips/" + slipId).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":3,\"title\":\"No image\",\"imageData\":\"\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entry.hasImage").value(false));
        mvc.perform(get("/api/slips/" + slipId + "/image").header("Authorization", bearer(member)))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/slips/" + slipId).header("Authorization", bearer(member)))
                .andExpect(status().isOk());
    }

    @Test
    void requestValidationCapsAndRosterGuards() throws Exception {
        openMonth("2027-12");
        String admin = token(ADMIN);
        String member = token(MEMBER1);
        String manager = token(MANAGER);
        long m1 = userId(MEMBER1);

        // reason cap
        mvc.perform(post("/api/bazar").header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":1,\"amount\":10,\"reason\":\""
                                + "r".repeat(501) + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.fields.reason").exists());

        // list cap
        StringBuilder entries = new StringBuilder();
        for (int i = 0; i < 101; i++) {
            if (i > 0) entries.append(',');
            entries.append("{\"userId\":").append(m1).append(",\"value\":2}");
        }
        mvc.perform(put("/api/meals/day").header("Authorization", bearer(admin))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"2027-12\",\"day\":1,\"entries\":[" + entries + "]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.fields.entries").exists());

        // profile photo must be a raster base64 data URL
        mvc.perform(put("/api/users/" + m1).header("Authorization", bearer(member))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pic\":\"data:image/svg+xml;base64,PHN2Zz4=\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // managers cannot manage peer managers/admins
        long managerId = userId(MANAGER);
        mvc.perform(put("/api/users/" + managerId + "/meal-sheet").header("Authorization", bearer(manager))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());

        // blocked users cannot be added to bazar/meal roster
        long m3 = userId(MEMBER3);
        mvc.perform(post("/api/users/" + m3 + "/block").header("Authorization", bearer(admin)))
                .andExpect(status().isOk());
        try {
            mvc.perform(post("/api/bazar").header("Authorization", bearer(admin))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"userId\":" + m3 + ",\"month\":\"2027-12\",\"day\":1,\"amount\":10}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        } finally {
            mvc.perform(post("/api/users/" + m3 + "/unblock").header("Authorization", bearer(admin)))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void resetAttemptsPerAccountAreLimited() throws Exception {
        String email = "nobody-" + System.nanoTime() + "@test.local";
        for (int i = 0; i < 10; i++) {
            mvc.perform(post("/api/auth/password/reset").header("X-Forwarded-For", freshIp())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"" + email
                                    + "\",\"code\":\"000000\",\"newPassword\":\"NewPass123\"}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(post("/api/auth/password/reset").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email
                                + "\",\"code\":\"000000\",\"newPassword\":\"NewPass123\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));
    }

    @Test
    void jwtTtlConfigAndDbEnvGuard() {
        MockEnvironment env = new MockEnvironment();
        env.setProperty("mealmate.jwt-access-minutes", "30");
        env.setProperty("mealmate.jwt-refresh-days", "14");
        JwtService jwt = new JwtService("x".repeat(48), env);
        assertEquals(1800, jwt.accessTtlSeconds());
        assertEquals(14L * 24 * 3600, jwt.refreshTtlSeconds());

        env.setProperty("mealmate.jwt-access-minutes", "99999");
        env.setProperty("mealmate.jwt-refresh-days", "abc");
        JwtService clamped = new JwtService("x".repeat(48), env);
        assertEquals(1440 * 60L, clamped.accessTtlSeconds());
        assertEquals(7L * 24 * 3600, clamped.refreshTtlSeconds());

        MockEnvironment dbHostOnly = new MockEnvironment();
        dbHostOnly.setProperty("DB_HOST", "db.example.internal");
        assertThrows(IllegalStateException.class, () -> new JwtService("short", dbHostOnly));
        MockEnvironment dbUrlOnly = new MockEnvironment();
        dbUrlOnly.setProperty("DATABASE_URL", "postgres://user:pass@host/db");
        assertThrows(IllegalStateException.class, () -> new JwtService("", dbUrlOnly));
    }
}
