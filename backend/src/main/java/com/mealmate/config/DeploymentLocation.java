package com.mealmate.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Best-effort, coarse placement of the running backend instance, exposed on
 * /api/ping so a region mismatch between the app host and the database can be
 * confirmed without dashboard or log access.
 *
 * <p>Render does not publish its region in an environment variable, so one
 * background lookup of the instance's own outbound IP geolocation (no user
 * data is sent) is made after startup, with Cloudflare's trace endpoint as a
 * fallback. Only a coarse region/country label is kept, for example
 * {@code "Oregon, US"}; it is never on the request path and any failure
 * leaves {@code "unknown"}.
 */
@Component
@ConditionalOnProperty(name = "mealmate.warmup.enabled", havingValue = "true", matchIfMissing = true)
public class DeploymentLocation {
    private static final Logger log = LoggerFactory.getLogger(DeploymentLocation.class);
    private static final Pattern REGION = Pattern.compile("\"region\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern COUNTRY = Pattern.compile("\"country\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern CF_LOC = Pattern.compile("(?m)^loc=([A-Z]{2})$");
    private static final Pattern CF_COLO = Pattern.compile("(?m)^colo=([A-Z0-9]+)$");

    private static volatile String egress = "pending";
    private final AtomicBoolean started = new AtomicBoolean();

    /** Coarse outbound-IP region label for this instance, or pending/unknown. */
    public static String egressRegion() { return egress; }

    @EventListener(ApplicationReadyEvent.class)
    public void schedule() {
        if (!started.compareAndSet(false, true)) return;
        Thread t = new Thread(this::probe, "deployment-location");
        t.setDaemon(true);
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private void probe() {
        // Wait for the startup warmup to finish so this best-effort probe does
        // not compete with it for the single CPU share Render's free plan gives
        // the container (and does not time out while classes are still loading).
        for (int i = 0; i < 45 && !"done".equals(StartupWarmup.status()); i++) {
            try { Thread.sleep(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
        String label = "unknown";
        String reason = "";
        try {
            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(8))
                    .followRedirects(HttpClient.Redirect.NORMAL)
                    .build();
            for (int attempt = 0; attempt < 2 && "unknown".equals(label); attempt++) {
                label = probeIpInfo(client);
                if ("unknown".equals(label)) label = probeCloudflare(client);
            }
        } catch (RuntimeException e) {
            reason = e.getClass().getSimpleName();
        }
        egress = label;
        if ("unknown".equals(label)) log.info("Instance egress region probe unavailable{}", reason.isEmpty() ? "" : " (" + reason + ")");
        else log.info("Instance egress region (best-effort): {}", label);
    }

    private static String probeIpInfo(HttpClient client) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create("https://ipinfo.io/json"))
                    .timeout(Duration.ofSeconds(12))
                    .header("Accept", "application/json")
                    .header("User-Agent", "mealmate-region-check")
                    .GET().build();
            HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) return "unknown";
            Matcher r = REGION.matcher(res.body());
            Matcher c = COUNTRY.matcher(res.body());
            if (!r.find()) return "unknown";
            String region = r.group(1).replaceAll("[^A-Za-z .'-]", "").trim();
            if (region.length() > 48) region = region.substring(0, 48);
            String country = c.find() ? c.group(1).replaceAll("[^A-Z]", "") : "";
            return country.isEmpty() ? region : region + ", " + country;
        } catch (Exception e) {
            return "unknown";
        }
    }

    private static String probeCloudflare(HttpClient client) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create("https://www.cloudflare.com/cdn-cgi/trace"))
                    .timeout(Duration.ofSeconds(12))
                    .header("User-Agent", "mealmate-region-check")
                    .GET().build();
            HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) return "unknown";
            Matcher loc = CF_LOC.matcher(res.body());
            if (!loc.find()) return "unknown";
            Matcher colo = CF_COLO.matcher(res.body());
            return colo.find() ? loc.group(1) + " (" + colo.group(1) + ")" : loc.group(1);
        } catch (Exception e) {
            return "unknown";
        }
    }
}
