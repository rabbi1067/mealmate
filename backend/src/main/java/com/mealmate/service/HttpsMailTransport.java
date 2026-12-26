package com.mealmate.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;

@Component
public class HttpsMailTransport {
    private final RestClient http;
    private final String apiKey;
    private final String from;
    private long nextRequest;
    private volatile String lastResult = "none";

    @org.springframework.beans.factory.annotation.Autowired
    public HttpsMailTransport(
            @Value("${mealmate.mail-api-key:}") String apiKey,
            @Value("${mealmate.mail-from:}") String from) {
        this(builder(), apiKey, from);
    }

    HttpsMailTransport(RestClient.Builder builder, String apiKey, String from) {
        this.http = builder.baseUrl("https://api.resend.com").build();
        this.apiKey = apiKey == null ? "" : apiKey.strip();
        this.from = from == null ? "" : from.strip();
    }

    private static RestClient.Builder builder() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(8));
        return RestClient.builder().requestFactory(factory);
    }

    boolean enabled() { return !apiKey.isEmpty() || !from.isEmpty(); }
    boolean configured() { return !apiKey.isEmpty() && !from.isEmpty(); }
    boolean apiKeyPresent() { return !apiKey.isEmpty(); }
    boolean fromPresent() { return !from.isEmpty(); }
    String lastResult() { return lastResult; }

    boolean send(String to, String subject, String text, String html) {
        throttle();
        try {
            var response = http.post().uri("/emails").contentType(MediaType.APPLICATION_JSON)
                    .headers(headers -> headers.setBearerAuth(apiKey))
                    .body(Map.of("from", from, "to", List.of(to), "subject", subject, "text", text, "html", html))
                    .retrieve().body(Accepted.class);
            boolean accepted = response != null && response.id() != null && !response.id().isBlank();
            lastResult = accepted ? "sent" : "empty-response";
            return accepted;
        } catch (RestClientResponseException error) {
            // Keep provider bodies, addresses and credentials out of application logs.
            int status = error.getStatusCode().value();
            lastResult = "rejected-" + status;
            org.slf4j.LoggerFactory.getLogger(HttpsMailTransport.class)
                    .warn("Email provider rejected request with HTTP {}", status);
            return false;
        } catch (RuntimeException error) {
            // Timeouts, DNS and TLS failures must surface as a failed send, not crash the caller.
            lastResult = "network-error";
            org.slf4j.LoggerFactory.getLogger(HttpsMailTransport.class)
                    .warn("Email provider request failed: {}", MailService.failureDiagnostic(error));
            return false;
        }
    }

    private synchronized void throttle() {
        long delay = nextRequest - System.nanoTime();
        if (delay > 0) {
            try {
                java.util.concurrent.TimeUnit.NANOSECONDS.sleep(delay);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Email request interrupted", error);
            }
        }
        // Pace individual deliveries so an all-members send does not burst the provider.
        nextRequest = System.nanoTime() + Duration.ofMillis(500).toNanos();
    }

    record Accepted(String id) {}
}
