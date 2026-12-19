package com.mealmate.domain;

import jakarta.persistence.*;
import java.time.Instant;

@MappedSuperclass
public abstract class BaseEntity {
    /* One pooled sequence for every table: ids are assigned at persist time,
       so writes can be JDBC-batched instead of flushing each IDENTITY row. */
    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "mealmate_id_gen")
    @SequenceGenerator(name = "mealmate_id_gen", sequenceName = "mealmate_global_seq", allocationSize = 50)
    public Long id;

    @Column(name = "created_at", nullable = false, updatable = false)
    public Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    public Instant updatedAt;

    @PrePersist void onCreate() { Instant n = Instant.now(); if (createdAt == null) createdAt = n; updatedAt = n; }
    @PreUpdate void onUpdate() { updatedAt = Instant.now(); }
}
