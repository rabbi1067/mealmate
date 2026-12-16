package com.mealmate.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * In-memory fixed-window buckets per client IP: strict for login, looser for the API.
 * Client IP honours X-Forwarded-For (Render/Vercel sit behind a proxy).
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class RateLimitFilter extends OncePerRequestFilter {
    private record Bucket(long windowStart, AtomicInteger count) {}
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();
    private final int loginPerMinute;
    private final int apiPerMinute;

    public RateLimitFilter(@Value("${mealmate.rate-limit.login-per-minute:10}") int loginPerMinute,
                           @Value("${mealmate.rate-limit.api-per-minute:300}") int apiPerMinute) {
        this.loginPerMinute = loginPerMinute;
        this.apiPerMinute = apiPerMinute;
    }

    public static String clientIp(HttpServletRequest req) {
        for (String h : new String[]{"CF-Connecting-IP", "True-Client-IP", "X-Real-IP"}) {
            String v = req.getHeader(h);
            if (v != null && !v.isBlank() && !"unknown".equalsIgnoreCase(v.trim())) return v.trim();
        }
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) return xff.split(",")[0].trim();
        return req.getRemoteAddr();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String path = req.getRequestURI();
        boolean publicProbe = ("GET".equals(req.getMethod()) || "HEAD".equals(req.getMethod()))
                && (path.equals("/api/ping") || path.equals("/api/health"));
        if (path.startsWith("/api/") && !publicProbe) {
            // Strict per-IP bucket for credential endpoints (login, register, forgot, reset):
            // each path gets its own bucket at the login limit.
            boolean strict = "POST".equalsIgnoreCase(req.getMethod())
                    && (path.equals("/api/auth/login") || path.equals("/api/auth/register")
                        || path.equals("/api/auth/password/forgot")
                        || path.equals("/api/auth/password/reset"));
            int limit = strict ? loginPerMinute : apiPerMinute;
            String key = (strict ? "auth:" + path + ":" : "api:") + clientIp(req);
            long now = System.currentTimeMillis();
            long window = now / 60_000;
            Bucket b = buckets.compute(key, (k, old) ->
                    (old == null || old.windowStart() != window) ? new Bucket(window, new AtomicInteger(0)) : old);
            if (buckets.size() > 50_000) buckets.entrySet().removeIf(e -> e.getValue().windowStart() != window);
            if (b.count().incrementAndGet() > limit) {
                res.setStatus(429);
                res.setContentType("application/json");
                res.setHeader("Retry-After", Long.toString(60 - (now % 60_000) / 1000));
                res.getWriter().write("{\"error\":{\"code\":\"RATE_LIMITED\",\"message\":\"Too many requests, please wait a minute.\"}}");
                return;
            }
        }
        chain.doFilter(req, res);
    }
}
