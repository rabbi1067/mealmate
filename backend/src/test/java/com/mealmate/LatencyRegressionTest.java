package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Latency regressions: the first signed-in paint must not ship profile photo
 * blobs with every bulk payload, and login can carry the current month's
 * bootstrap inline so the client avoids a second round-trip.
 */
class LatencyRegressionTest extends TestSupport {
    private static final String PIC = "data:image/png;base64,iVBORw0KGgo=";

    @Test
    void loginReturnsInlineBootstrapWithoutPhotoBlobs() throws Exception {
        String body = mvc.perform(post("/api/auth/login")
                        .param("bootstrap", "1").param("month", "2026-11")
                        .header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + MEMBER1 + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .header().string("Server-Timing", containsString("bootstrap;dur=")))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.user.pic").doesNotExist())
                .andExpect(jsonPath("$.user.hasPhoto").isBoolean())
                .andExpect(jsonPath("$.bootstrap.month").value("2026-11"))
                .andExpect(jsonPath("$.bootstrap.currentUser.id").isNumber())
                .andExpect(jsonPath("$.bootstrap.currentUser.pic").doesNotExist())
                .andExpect(jsonPath("$.bootstrap.users[0].pic").doesNotExist())
                .andExpect(jsonPath("$.bootstrap.users[0].hasPhoto").isBoolean())
                .andExpect(jsonPath("$.bootstrap.settings.closeDay").value(1))
                .andExpect(jsonPath("$.bootstrap.slips").isArray())
                .andExpect(jsonPath("$.bootstrap.room.rows").isArray())
                .andReturn().getResponse().getContentAsString();
        JsonNode bootstrap = json.readTree(body).get("bootstrap");
        for (JsonNode u : bootstrap.get("users")) {
            if (u.has("pic") || u.has("photoData"))
                throw new AssertionError("bulk user payload must not embed photo bytes: " + u);
            if (!u.has("photoVersion"))
                throw new AssertionError("bulk user payload must carry photoVersion: " + u);
        }
    }

    @Test
    void inlineLoginBootstrapStaysCachedForTheNextRequestAndTokenRefresh() throws Exception {
        String body = mvc.perform(post("/api/auth/login")
                        .param("bootstrap", "1").param("month", "2026-11")
                        .header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + MEMBER1 + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode login = json.readTree(body);
        String access = login.get("accessToken").asText();
        String refresh = login.get("refreshToken").asText();
        String revision = login.get("bootstrap").get("revision").asText();

        // The login transaction commits before the inline bootstrap is read, so
        // its cache entry is still current on the very next request (the old
        // per-statement/after-commit bumps invalidated it immediately).
        mvc.perform(get("/api/bootstrap").param("month", "2026-11").param("revision", revision)
                        .header("Authorization", bearer(access)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unchanged").value(true));

        // Rotating refresh tokens is bookkeeping: it must not clear dashboards.
        String refreshed = mvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"" + refresh + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String nextAccess = json.readTree(refreshed).get("accessToken").asText();
        mvc.perform(get("/api/bootstrap").param("month", "2026-11").param("revision", revision)
                        .header("Authorization", bearer(nextAccess)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unchanged").value(true));
    }

    @Test
    void profilePhotosAreLazyAndAccessControlled() throws Exception {
        String admin = token(ADMIN);
        String m1 = token(MEMBER1);
        String m2 = token(MEMBER2);
        long m1Id = userId(MEMBER1);
        long m3Id = userId(MEMBER3);
        try {
            // Uploading a photo returns metadata only and a fresh version.
            mvc.perform(put("/api/users/" + m1Id).header("Authorization", bearer(m1))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"pic\":\"" + PIC + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.user.hasPhoto").value(true))
                    .andExpect(jsonPath("$.user.pic").doesNotExist())
                    .andExpect(jsonPath("$.user.photoVersion").isNumber());

            // List and bootstrap carry only hasPhoto/photoVersion, never bytes.
            mvc.perform(get("/api/users").header("Authorization", bearer(admin)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.users[0].pic").doesNotExist())
                    .andExpect(jsonPath("$.users[0].hasPhoto").isBoolean());
            mvc.perform(get("/api/bootstrap?month=2026-11").header("Authorization", bearer(m2)))
                    .andExpect(status().isOk())
                    .andExpect(content().string(not(containsString(PIC))))
                    .andExpect(jsonPath("$.users[0].pic").doesNotExist());

            // Login uses a metadata-only projection: still reports hasPhoto,
            // never loads or returns the photo blob itself.
            mvc.perform(post("/api/auth/login")
                            .param("bootstrap", "1").param("month", "2026-11")
                            .header("X-Forwarded-For", freshIp())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"" + MEMBER1 + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.user.hasPhoto").value(true))
                    .andExpect(jsonPath("$.user.pic").doesNotExist())
                    .andExpect(jsonPath("$.bootstrap.currentUser.hasPhoto").value(true))
                    .andExpect(content().string(not(containsString(PIC))));

            // Any active signed-in user can lazily fetch an active user's photo.
            mvc.perform(get("/api/users/" + m1Id + "/photo").header("Authorization", bearer(m2)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(m1Id))
                    .andExpect(jsonPath("$.imageData").value(PIC));
            mvc.perform(get("/api/users/" + m1Id + "/photo").header("Authorization", bearer(m1)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.imageData").value(PIC));
            mvc.perform(get("/api/users/999999999/photo").header("Authorization", bearer(m2)))
                    .andExpect(status().isNotFound());

            // Blocked users' photos disappear for members but remain for admins.
            mvc.perform(put("/api/users/" + m3Id).header("Authorization", bearer(admin))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"pic\":\"" + PIC + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.user.hasPhoto").value(true));
            mvc.perform(post("/api/users/" + m3Id + "/block").header("Authorization", bearer(admin)))
                    .andExpect(status().isOk());
            try {
                mvc.perform(get("/api/users/" + m3Id + "/photo").header("Authorization", bearer(m2)))
                        .andExpect(status().isNotFound());
                mvc.perform(get("/api/users/" + m3Id + "/photo").header("Authorization", bearer(admin)))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.imageData").value(PIC));
            } finally {
                mvc.perform(post("/api/users/" + m3Id + "/unblock").header("Authorization", bearer(admin)))
                        .andExpect(status().isOk());
                mvc.perform(put("/api/users/" + m3Id).header("Authorization", bearer(admin))
                                .contentType(MediaType.APPLICATION_JSON).content("{\"pic\":\"\"}"))
                        .andExpect(status().isOk());
            }

            // Removing a photo clears hasPhoto and makes the lazy endpoint 404.
            mvc.perform(put("/api/users/" + m1Id).header("Authorization", bearer(m1))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"pic\":\"\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.user.hasPhoto").value(false));
            mvc.perform(get("/api/users/" + m1Id + "/photo").header("Authorization", bearer(m2)))
                    .andExpect(status().isNotFound());
        } finally {
            mvc.perform(put("/api/users/" + m1Id).header("Authorization", bearer(admin))
                    .contentType(MediaType.APPLICATION_JSON).content("{\"pic\":\"\"}"));
        }
    }

    @Test
    void loginWritesAuditAndRefreshTokenRowsAndBumpsRevision() throws Exception {
        Long memberId = fixtureJdbc.queryForObject(
                "select id from app_users where lower(email)=?", Long.class, MEMBER1);
        int auditBefore = fixtureJdbc.queryForObject(
                "select count(*) from activity_logs where actor_id=? and action='Login'", Integer.class, memberId);
        int tokensBefore = fixtureJdbc.queryForObject(
                "select count(*) from refresh_tokens where user_id=?", Integer.class, memberId);

        String firstName = mvc.perform(post("/api/auth/login")
                        .param("bootstrap", "1").param("month", "2026-11")
                        .header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + MEMBER1 + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String firstRevision = json.readTree(firstName).get("bootstrap").get("revision").asText();

        assertEquals(auditBefore + 1, fixtureJdbc.queryForObject(
                "select count(*) from activity_logs where actor_id=? and action='Login'", Integer.class, memberId));
        assertEquals(tokensBefore + 1, fixtureJdbc.queryForObject(
                "select count(*) from refresh_tokens where user_id=?", Integer.class, memberId));

        // The second login's audit row must be committed before the inline
        // bootstrap and the cache version bumped so caches never mix versions.
        String secondName = mvc.perform(post("/api/auth/login")
                        .param("bootstrap", "1").param("month", "2026-11")
                        .header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + MEMBER1 + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String secondRevision = json.readTree(secondName).get("bootstrap").get("revision").asText();
        assertNotEquals(firstRevision, secondRevision);
    }

    @Test
    void pingTouchesDatabaseAndStaysUp() throws Exception {
        mvc.perform(get("/api/ping"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ok").value(true))
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.dbOk").value(true))
                .andExpect(jsonPath("$.dbMs").isNumber())
                .andExpect(jsonPath("$.warmup").isString())
                .andExpect(jsonPath("$.warmupMs").isNumber())
                .andExpect(jsonPath("$.startedAt").isString())
                .andExpect(jsonPath("$.uptimeSec").isNumber())
                .andExpect(jsonPath("$.commit").isString())
                .andExpect(jsonPath("$.egressRegion").isString())
                .andExpect(jsonPath("$.mail.transport").isString())
                .andExpect(jsonPath("$.mail.issue").isString())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .header().string("Server-Timing", containsString("db;dur=")));
    }
}
