package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="room_payments")
public class RoomPayment extends BaseEntity {
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="amount", nullable=false) public Double amount;
}
