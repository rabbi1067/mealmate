package com.mealmate;

import com.mealmate.service.RetentionService;
import com.mealmate.service.Views;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.*;

class RetentionAndWifiTest extends TestSupport {
    @Autowired RetentionService retention;
    @Autowired JdbcTemplate jdbc;

    @Test
    void wifiQrEscaping() {
        String payload = Views.wifiQrPayload("My;Net,5:\"G\\x", "p@;ss:word,\"\\", "WPA", false);
        assertEquals("WIFI:T:WPA;S:My\\;Net\\,5\\:\\\"G\\\\x;P:p@\\;ss\\:word\\,\\\"\\\\;H:false;;", payload);
        assertEquals("WIFI:T:nopass;S:OpenNet;H:true;;",
                Views.wifiQrPayload("OpenNet", "ignored", "nopass", true));
        assertTrue(Views.wifiQrPayload("Home", "TestWifi123!", "WPA2", false)
                .startsWith("WIFI:T:WPA;S:Home;P:TestWifi123!;"));
    }

    @Test
    void retention2027Keeps2025And2026() throws Exception {
        long member1 = userId("member1@test.local");
        // fixtures already have 2025-06 + 2026-11 data; add explicit markers
        jdbc.update("insert into meal_entries (id, user_id, month_key, day_no, meal_value, created_at, updated_at)"
                + " values (950000012,?,?,?,?,current_timestamp,current_timestamp)", member1, "2025-12", 15, 2.0);
        jdbc.update("insert into meal_entries (id, user_id, month_key, day_no, meal_value, created_at, updated_at)"
                + " values (950000013,?,?,?,?,current_timestamp,current_timestamp)", member1, "2026-01", 15, 2.0);

        var counts = retention.purgeForYear(2027);
        assertEquals(0, counts.get("meals"));

        Integer old = jdbc.queryForObject(
                "select count(*) from meal_entries where month_key < '2026-01'", Integer.class);
        Integer kept = jdbc.queryForObject(
                "select count(*) from meal_entries where month_key >= '2026-01'", Integer.class);
        assertTrue(old > 0, "2025 meals must be kept");
        assertTrue(kept > 0, "2026 meals must be kept");
        // users and wifi survive retention
        assertTrue(jdbc.queryForObject("select count(*) from app_users", Integer.class) >= 6);
        assertTrue(jdbc.queryForObject("select count(*) from wifi_networks", Integer.class) >= 1);
    }
}
