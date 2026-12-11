package com.mealmate;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthAndSecurityTest extends TestSupport {

    @Test
    void loginReturnsJwtAndUser() throws Exception {
        JsonNode r = loginJson("admin@test.local");
        assertEquals("Bearer", r.get("tokenType").asText());
        assertEquals(900, r.get("expiresIn").asInt());
        assertEquals("super", r.get("user").get("role").asText());
        assertEquals(3, r.get("accessToken").asText().split("\\.").length);
        assertFalse(r.get("refreshToken").asText().isBlank());
    }

    @Test
    void wrongPasswordAndPendingUserRejected() throws Exception {
        mvc.perform(post("/api/auth/login").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"admin@test.local\",\"password\":\"wrong123\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("INVALID_CREDENTIALS"));
        mvc.perform(post("/api/auth/login").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"pending@test.local\",\"password\":\"TestPass123\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("ACCOUNT_PENDING"));
    }

    @Test
    void refreshRotatesAndOldTokenCannotBeReused() throws Exception {
        String refresh = loginJson("member1@test.local").get("refreshToken").asText();
        String body = mvc.perform(post("/api/auth/refresh").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"" + refresh + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String newRefresh = json.readTree(body).get("refreshToken").asText();
        assertNotEquals(refresh, newRefresh);
        mvc.perform(post("/api/auth/refresh").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"" + refresh + "\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void validationErrorsAreCleanJson() throws Exception {
        mvc.perform(post("/api/auth/register").header("X-Forwarded-For", freshIp())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"X\",\"email\":\"not-an-email\",\"password\":\"short\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.fields.email").exists())
                .andExpect(jsonPath("$.error.fields.password").exists());
    }

    @Test
    void unauthenticatedIs401AndHealthIsPublic() throws Exception {
        mvc.perform(get("/api/users")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void loginRateLimitKicksIn() throws Exception {
        String ip = "203.0.113.77"; // dedicated IP, test limit is 5/min
        int last = 0;
        // Up to 15 attempts: slow BCrypt checks can cross a minute boundary
        // mid-loop, resetting the window; 429 must still appear.
        for (int i = 0; i < 15 && last != 429; i++) {
            last = mvc.perform(post("/api/auth/login").header("X-Forwarded-For", ip)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"admin@test.local\",\"password\":\"wrong123\"}"))
                    .andReturn().getResponse().getStatus();
        }
        assertEquals(429, last);
    }
}
