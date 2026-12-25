package com.mealmate.config;

import com.zaxxer.hikari.HikariDataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.jdbc.DataSourceBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

import javax.sql.DataSource;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * PostgreSQL (Supabase) datasource.
 *
 * <p>Two ways to configure, in priority order:
 * <ol>
 *   <li>{@code DATABASE_URL} — the Supabase connection string, e.g.
 *       {@code postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres}
 *       (transaction pooler) or the direct
 *       {@code postgresql://postgres:[password]@db.[ref].supabase.co:5432/postgres}.</li>
 *   <li>{@code DB_HOST/DB_PORT/DB_NAME/DB_USERNAME/DB_PASSWORD} via
 *       {@code spring.datasource.*} in application.yml.</li>
 * </ol>
 *
 * <p>Supabase pooler notes: the transaction pooler (port 6543, PgBouncer) does
 * not support server-side prepared statements, so {@code prepareThreshold=0}
 * is always set. SSL is required for any non-local host
 * ({@code sslmode=require}); local Docker PostgreSQL gets
 * {@code sslmode=disable}. Credentials are never logged.
 */
@Configuration
public class DataSourceConfig {

    private static final Logger log = LoggerFactory.getLogger(DataSourceConfig.class);
    private static final Set<String> LOCAL_HOSTS =
            Set.of("localhost", "127.0.0.1", "::1", "postgres", "host.docker.internal");

    /** Parsed DATABASE_URL: JDBC URL (no credentials inside) + credentials. */
    public record ParsedDatabaseUrl(String jdbcUrl, String username, String password, String host, int port) {}

    /**
     * HikariCP validates a pooled connection with a network round-trip
     * (`Connection.isValid`) whenever it has been idle longer than its
     * 500 ms default bypass window. Against a remote Supabase pooler that adds
     * a full RTT to almost every login step (lookup, token write, each
     * bootstrap wave), even though our own pool already keeps connections
     * alive every 30 s and recycles them every 15 min. Widen the bypass window
     * to 60 s: idle connections are still health-checked in the background by
     * Hikari's 30 s keep-alive (dead sockets are evicted and replaced before a
     * user borrows them), while a login that arrives after a quiet minute no
     * longer pays a validation round-trip before its first query.
     */
    private static void widenAliveBypassWindow(Environment env) {
        String key = "com.zaxxer.hikari.aliveBypassWindowMs";
        if (System.getProperty(key) != null) return; // explicit override wins
        long ms = 60_000L;
        String configured = env.getProperty("DB_ALIVE_BYPASS_MS");
        if (configured != null && !configured.isBlank()) {
            try {
                long parsed = Long.parseLong(configured.trim());
                if (parsed >= 0) ms = parsed;
            } catch (NumberFormatException ignored) {
            }
        }
        System.setProperty(key, Long.toString(ms));
    }

    @Bean
    public DataSource dataSource(Environment env,
                                 @Value("${spring.datasource.url}") String url,
                                 @Value("${spring.datasource.username:}") String username,
                                 @Value("${spring.datasource.password:}") String password,
                                 @Value("${spring.datasource.hikari.maximum-pool-size:5}") int poolSize,
                                 @Value("${spring.datasource.hikari.minimum-idle:8}") int minIdle) {
        widenAliveBypassWindow(env);
        String databaseUrl = env.getProperty("DATABASE_URL");
        boolean localProfile = Arrays.stream(env.getActiveProfiles())
                .anyMatch(p -> p.equals("dev") || p.equals("test"));
        HikariDataSource ds;
        if (databaseUrl != null && !databaseUrl.isBlank()) {
            ParsedDatabaseUrl parsed = parseDatabaseUrl(databaseUrl);
            log.info("Database: PostgreSQL host={} port={} (via DATABASE_URL{})",
                    parsed.host(), parsed.port(),
                    parsed.port() == 6543 ? ", Supabase transaction pooler" : "");
            ds = DataSourceBuilder.create().type(HikariDataSource.class)
                    .url(parsed.jdbcUrl())
                    .username(parsed.username() != null ? parsed.username() : username)
                    .password(parsed.password() != null ? parsed.password() : password)
                    .build();
        } else {
            String dbHost = env.getProperty("DB_HOST");
            if (!localProfile && (dbHost == null || dbHost.isBlank())) {
                throw new IllegalStateException(
                        "Database is not configured: set DATABASE_URL to your Supabase connection string "
                                + "(Supabase Dashboard > Project Settings > Database > Connection string), "
                                + "or set DB_HOST/DB_PORT/DB_NAME/DB_USERNAME/DB_PASSWORD. "
                                + "Refusing to start against a default/local database in production.");
            }
            ds = DataSourceBuilder.create().type(HikariDataSource.class)
                    .url(url).username(username).password(password).build();
        }
        // Small pool: Supabase free tier + Render free tier. PgBouncer does the
        // real pooling server-side; a big client pool only wastes connections.
        int maxPool = Math.max(1, poolSize);
        ds.setMaximumPoolSize(maxPool);
        // Keep the bootstrap worker pool's connections warm. Opening a new TLS
        // connection to a cross-region Supabase pooler costs hundreds of ms, so
        // shrinking to 2 idle connections after every quiet period made the next
        // login pay connection setup on top of its queries. Eight warm
        // connections match ParallelReads' default worker count; the remaining
        // pool headroom is opened on demand for bursts.
        ds.setMinimumIdle(Math.min(maxPool, Math.max(1, minIdle)));
        ds.setConnectionTimeout(20_000);
        ds.setValidationTimeout(5_000);
        ds.setIdleTimeout(300_000);
        ds.setKeepaliveTime(30_000);   // survive pooler/NAT idle drops
        ds.setMaxLifetime(900_000);    // recycle before pooler-side limits bite
        ds.setPoolName("mealmate-pool");
        return ds;
    }

    /**
     * Convert a Supabase/PostgreSQL {@code DATABASE_URL} to a JDBC URL.
     * Accepts {@code postgres://}, {@code postgresql://} and ready-made
     * {@code jdbc:postgresql://} URLs. Percent-encoded credentials are decoded
     * (a literal {@code +} in a password stays a plus, per URI rules).
     */
    public static ParsedDatabaseUrl parseDatabaseUrl(String databaseUrl) {
        String raw = databaseUrl.trim();
        if (raw.startsWith("jdbc:postgresql://")) {
            String rest = raw.substring("jdbc:postgresql://".length());
            String hostPort = rest.split("[/?]", 2)[0];
            String host = hostPort.contains(":") ? hostPort.substring(0, hostPort.lastIndexOf(':')) : hostPort;
            int port = hostPort.contains(":")
                    ? Integer.parseInt(hostPort.substring(hostPort.lastIndexOf(':') + 1)) : 5432;
            return new ParsedDatabaseUrl(withPgParams(raw, host), null, null, host, port);
        }
        URI uri;
        try {
            uri = URI.create(raw);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException(
                    "DATABASE_URL is not a valid URL. Expected the Supabase connection string, e.g. "
                            + "postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres", e);
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        if (!scheme.equals("postgres") && !scheme.equals("postgresql")) {
            throw new IllegalStateException(
                    "DATABASE_URL scheme must be postgresql:// (Supabase connection string), got: " + scheme);
        }
        if (uri.getHost() == null) {
            throw new IllegalStateException(
                    "DATABASE_URL has no host. Copy the full connection string from "
                            + "Supabase Dashboard > Project Settings > Database > Connection string.");
        }
        String user = null, pass = null;
        String userInfo = uri.getRawUserInfo();
        if (userInfo != null && !userInfo.isBlank()) {
            int colon = userInfo.indexOf(':');
            if (colon >= 0) {
                user = percentDecode(userInfo.substring(0, colon));
                pass = percentDecode(userInfo.substring(colon + 1));
            } else {
                user = percentDecode(userInfo);
            }
        }
        int port = uri.getPort() > 0 ? uri.getPort() : 5432;
        String path = (uri.getPath() == null || uri.getPath().isBlank() || uri.getPath().equals("/"))
                ? "/postgres" : uri.getPath();
        String jdbc = "jdbc:postgresql://" + uri.getHost() + ":" + port + path
                + (uri.getRawQuery() != null && !uri.getRawQuery().isBlank() ? "?" + uri.getRawQuery() : "");
        return new ParsedDatabaseUrl(withPgParams(jdbc, uri.getHost()), user, pass, uri.getHost(), port);
    }

    /** Add sslmode / prepareThreshold / timeouts unless already present. */
    private static String withPgParams(String jdbcUrl, String host) {
        Map<String, String> params = new LinkedHashMap<>();
        String base = jdbcUrl;
        int q = jdbcUrl.indexOf('?');
        if (q >= 0) {
            base = jdbcUrl.substring(0, q);
            for (String pair : jdbcUrl.substring(q + 1).split("&")) {
                if (pair.isBlank()) continue;
                int eq = pair.indexOf('=');
                if (eq > 0) params.put(pair.substring(0, eq), pair.substring(eq + 1));
                else params.put(pair, "");
            }
        }
        params.putIfAbsent("sslmode", LOCAL_HOSTS.contains(host.toLowerCase()) ? "disable" : "require");
        // Required for the Supabase transaction pooler (PgBouncer, port 6543):
        // no server-side prepared statements. Harmless on direct connections.
        params.putIfAbsent("prepareThreshold", "0");
        params.putIfAbsent("connectTimeout", "10");
        // Bound a stalled remote query/socket so one dead Supabase connection
        // cannot pin a Hikari connection and Tomcat thread indefinitely.
        params.putIfAbsent("socketTimeout", "20");
        params.putIfAbsent("tcpKeepAlive", "true");
        params.putIfAbsent("ApplicationName", "MealMate");
        StringBuilder sb = new StringBuilder(base).append('?');
        params.forEach((k, v) -> sb.append(k).append('=').append(v).append('&'));
        sb.setLength(sb.length() - 1);
        return sb.toString();
    }

    /** Percent-decode per RFC 3986 (unlike URLDecoder, '+' is a literal plus). */
    private static String percentDecode(String s) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '%' && i + 2 < s.length()) {
                int hi = Character.digit(s.charAt(i + 1), 16);
                int lo = Character.digit(s.charAt(i + 2), 16);
                if (hi >= 0 && lo >= 0) {
                    out.write((hi << 4) + lo);
                    i += 2;
                    continue;
                }
            }
            byte[] b = String.valueOf(c).getBytes(StandardCharsets.UTF_8);
            out.write(b, 0, b.length);
        }
        return out.toString(StandardCharsets.UTF_8);
    }
}
