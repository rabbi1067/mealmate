package com.mealmate.domain;
import jakarta.persistence.*;
import java.time.Instant;

@Entity @Table(name="notifications")
public class Notification extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="type", nullable=false, length=40) public String type;
    @Column(name="title", nullable=false, length=200) public String title;
    @Column(name="body", length=1000) public String body;
    @Column(name="link", length=200) public String link;
    @Column(name="dedupe_key", unique=true, length=190) public String dedupeKey;
    @Column(name="read_at") public Instant readAt;
    @Column(name="email_sent_at") public Instant emailSentAt;
}
