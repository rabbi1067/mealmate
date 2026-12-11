package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="payments")
public class Payment extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="day_no") public Integer day;
    @Column(name="amount", nullable=false) public Double amount;
    @Column(name="note", length=500) public String note;
}
