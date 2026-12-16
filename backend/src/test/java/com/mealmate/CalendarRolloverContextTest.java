package com.mealmate;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Whole-app rollover: with the server Clock fixed at 2027-01-15 (Asia/Dhaka),
 * dashboard/analytics/settlement/bootstrap/health defaults all report
 * 2027-01 with zeroed empty-DB values — no hardcoded month anywhere.
 */
@SpringBootTest(properties = {
        "mealmate.admin.name=Rollover Admin",
        "mealmate.admin.email=rollover@example.com",
        "mealmate.admin.password=AdminPass123",
        "spring.datasource.url=jdbc:h2:mem:mealmate-rollover;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CalendarRolloverContextTest {

    @Test
    void publicMonitorCanUseGetAndHead() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/ping"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.ok").value(true));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head("/api/ping"))
                .andExpect(status().isOk());
    }

    @TestConfiguration
    static class FixedClock {
        @Bean
        @Primary
        Clock fixedClock() {
            ZoneId dhaka = ZoneId.of("Asia/Dhaka");
            return Clock.fixed(LocalDate.of(2027, 1, 15).atStartOfDay(dhaka).toInstant(), dhaka);
        }
    }

    @Autowired MockMvc mvc;
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void defaultsRollToJanuary2027() throws Exception {
        String body = mvc.perform(post("/api/auth/login").header("X-Forwarded-For", "10.8.0.1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"rollover@example.com\",\"password\":\"AdminPass123\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = "Bearer " + json.readTree(body).get("accessToken").asText();

        mvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"));
        mvc.perform(get("/api/dashboard").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"))
                .andExpect(jsonPath("$.totalMeals").value(0.0))
                .andExpect(jsonPath("$.rows.length()").value(0));
        mvc.perform(get("/api/analytics").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"))
                .andExpect(jsonPath("$.previousMonth.month").value("2026-12"))
                .andExpect(jsonPath("$.daily.length()").value(31));
        mvc.perform(get("/api/settlement").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"));
        mvc.perform(get("/api/bootstrap").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"))
                .andExpect(jsonPath("$.monthState").value("open"));
        mvc.perform(get("/api/meals").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2027-01"));
    }
}
