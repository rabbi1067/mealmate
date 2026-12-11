package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="bazar_entries")
public class BazarEntry extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="day_no", nullable=false) public Integer day;
    @Column(name="amount", nullable=false) public Double amount;
    @Column(name="note", length=500) public String note;
}
