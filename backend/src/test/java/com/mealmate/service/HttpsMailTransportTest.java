package com.mealmate.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class HttpsMailTransportTest {
    @Test
    void providerAcceptanceAndRejectionProduceDifferentOutcomes() {
        var builder = RestClient.builder();
        var server = MockRestServiceServer.bindTo(builder).build();
        var transport = new HttpsMailTransport(builder, "test-key", "billing@example.test");
        server.expect(requestTo("https://api.resend.com/emails"))
                .andExpect(header("Authorization", "Bearer test-key"))
                .andExpect(jsonPath("$.to[0]").value("member@example.test"))
                .andRespond(withSuccess("{\"id\":\"email-id\"}", APPLICATION_JSON));
        server.expect(requestTo("https://api.resend.com/emails"))
                .andRespond(withForbiddenRequest());
        server.expect(requestTo("https://api.resend.com/emails"))
                .andRespond(withException(new java.io.IOException("connect timed out")));

        assertEquals("none", transport.lastResult());
        assertTrue(transport.send("member@example.test", "Statement", "text", "<p>text</p>"));
        assertEquals("sent", transport.lastResult());
        assertFalse(transport.send("member@example.test", "Statement", "text", "<p>text</p>"));
        assertEquals("rejected-403", transport.lastResult());
        assertFalse(transport.send("member@example.test", "Statement", "text", "<p>text</p>"));
        assertEquals("network-error", transport.lastResult());
        server.verify();
    }

    @Test
    void partialCredentialsAreNotTreatedAsConfigured() {
        var transport = new HttpsMailTransport(RestClient.builder(), "test-key", "");
        assertTrue(transport.enabled());
        assertFalse(transport.configured());
    }
}
