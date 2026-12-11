package com.mealmate.domain;
import jakarta.persistence.*;
import java.time.Instant;

@Entity @Table(name="password_resets")
public class PasswordReset extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="code_hash", nullable=false, length=100) public String codeHash;
    @Column(name="expires_at", nullable=false) public Instant expiresAt;
    @Column(name="used", nullable=false) public Boolean used;
}
