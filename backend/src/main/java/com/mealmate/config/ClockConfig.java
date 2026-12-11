package com.mealmate.config;

import com.mealmate.service.Views;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Clock;

/**
 * Single source of "now" for the whole backend: server date in Asia/Dhaka.
 * Current month, month-lock, bazar reminders, retention cutoff and
 * dashboard/analytics/settlement defaults all derive from this Clock, so
 * month/year roll over automatically (e.g. Jan 1 -> new year everywhere).
 * Tests override it with a fixed Clock to simulate rollover.
 */
@Configuration
public class ClockConfig {
    @Bean
    public Clock clock() {
        return Clock.system(Views.DHAKA);
    }
}
