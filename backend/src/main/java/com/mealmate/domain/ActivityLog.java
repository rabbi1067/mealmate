package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="activity_logs")
public class ActivityLog extends BaseEntity {
    @Column(name="actor_id") public Long actorId;
    @Column(name="actor_name", length=80) public String actorName;
    @Column(name="actor_role", length=20) public String actorRole;
    @Column(name="action", nullable=false, length=120) public String action;
    @Column(name="module", nullable=false, length=30) public String module;
    @Column(name="target", length=300) public String target;
    @Column(name="before_text", columnDefinition="TEXT") public String beforeText;
    @Column(name="after_text", columnDefinition="TEXT") public String afterText;
    @Column(name="record_id") public Long recordId;
    @Column(name="reason", length=500) public String reason;
    @Column(name="ip", length=64) public String ip;
    @Column(name="device", length=300) public String device;
    @Column(name="month_key", length=7) public String month;
}
