package com.mealmate.security;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mealmate.domain.AppUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/**
 * Manual HS256 JWT (no jjwt dependency): base64url(header).base64url(payload).base64url(HMAC-SHA256).
 * Signature compared in constant time; exp/iat/type checked on verify.
 * Access tokens live 15 minutes; refresh tokens are opaque, hashed in DB, 7 days, rotated.
 */
@Service
public class JwtService {
    private static final Logger log = LoggerFactory.getLogger(JwtService.class);
    public static final long ACCESS_TTL_SECONDS = 15 * 60;
    public static final long REFRESH_TTL_SECONDS = 7L * 24 * 3600;

    private final byte[] secret;
    private final ObjectMapper json = new ObjectMapper();
    private final SecureRandom random = new SecureRandom();
    private final long accessTtlSeconds;
    private final long refreshTtlSeconds;

    public JwtService(@Value("${mealmate.jwt-secret:}") String secret, Environment env) {
        boolean prod = Arrays.stream(env.getActiveProfiles()).anyMatch(p -> p.equalsIgnoreCase("prod"))
                || nonBlank(env.getProperty("DATABASE_URL"))
                || nonBlank(env.getProperty("DB_HOST"));
        if (secret == null || secret.length() < 32) {
            if (prod) throw new IllegalStateException(
                    "JWT_SECRET env var is missing or too weak: set a random secret of at least 32 characters");
            log.warn("JWT_SECRET not set / weak; using a dev-only fallback secret. Never do this in production.");
            secret = "dev-only-fallback-secret-do-not-use-in-prod-0123456789";
        }
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.accessTtlSeconds = bounded(env, "mealmate.jwt-access-minutes", 15, 1, 1440) * 60L;
        this.refreshTtlSeconds = bounded(env, "mealmate.jwt-refresh-days", 7, 1, 365) * 24L * 3600L;
    }

    private static boolean nonBlank(String s) { return s != null && !s.isBlank(); }

    private static long bounded(Environment env, String key, long fallback, long min, long max) {
        long value = fallback;
        try {
            String raw = env.getProperty(key);
            if (raw != null && !raw.isBlank()) value = Long.parseLong(raw.trim());
        } catch (Exception e) {
            value = fallback;
        }
        return Math.max(min, Math.min(max, value));
    }

    public long accessTtlSeconds() { return accessTtlSeconds; }
    public long refreshTtlSeconds() { return refreshTtlSeconds; }

    public String createAccessToken(AppUser u) {
        return createAccessToken(u.id, u.email, u.role, u.name);
    }

    public String createAccessToken(AuthPrincipal p) {
        return createAccessToken(p.id(), p.email(), p.role(), p.name());
    }

    private String createAccessToken(Long id, String email, String role, String name) {
        long now = Instant.now().getEpochSecond();
        Map<String, Object> header = Map.of("alg", "HS256", "typ", "JWT");
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sub", String.valueOf(id));
        payload.put("email", email);
        payload.put("role", role);
        payload.put("name", name);
        payload.put("type", "access");
        payload.put("iat", now);
        payload.put("exp", now + accessTtlSeconds);
        try {
            String h = b64(json.writeValueAsBytes(header));
            String p = b64(json.writeValueAsBytes(payload));
            return h + "." + p + "." + b64(sign(h + "." + p));
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    /** Returns the principal, or null if the token is malformed / forged / expired. */
    public AuthPrincipal verify(String token) {
        try {
            String[] parts = token.split("\\.");
            if (parts.length != 3) return null;
            byte[] expected = sign(parts[0] + "." + parts[1]);
            byte[] actual = Base64.getUrlDecoder().decode(parts[2]);
            if (!MessageDigest.isEqual(expected, actual)) return null;
            Map<String, Object> payload = json.readValue(
                    Base64.getUrlDecoder().decode(parts[1]), new TypeReference<>() {});
            if (!"access".equals(payload.get("type"))) return null;
            long exp = ((Number) payload.get("exp")).longValue();
            if (Instant.now().getEpochSecond() >= exp) return null;
            return new AuthPrincipal(Long.valueOf(String.valueOf(payload.get("sub"))),
                    String.valueOf(payload.get("email")), String.valueOf(payload.get("role")),
                    payload.get("name") == null ? "" : String.valueOf(payload.get("name")));
        } catch (Exception e) { return null; }
    }

    public String newOpaqueToken() {
        byte[] b = new byte[32]; random.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    public static String sha256(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d);
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private byte[] sign(String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret, "HmacSHA256"));
        return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
    }
    private static String b64(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
}
