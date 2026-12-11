package com.mealmate.domain;
import jakarta.persistence.*;
import java.time.Instant;

@Entity @Table(name="refresh_tokens")
public class RefreshToken extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="token_hash", unique=true, nullable=false, length=100) public String tokenHash;
    @Column(name="expires_at", nullable=false) public Instant expiresAt;
    @Column(name="revoked", nullable=false) public Boolean revoked;
}
