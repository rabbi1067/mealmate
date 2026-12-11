package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="room_bills")
public class RoomBill extends BaseEntity {
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="bill_type", nullable=false, length=30) public String type;
    @Column(name="name", length=120) public String name;
    @Column(name="amount", nullable=false) public Double amount;
    @Column(name="split_mode", nullable=false, length=20) public String splitMode;
    @Column(name="participant_ids", length=1000) public String participantIds;
    @Column(name="custom_shares", columnDefinition="TEXT") public String customShares;
    @Column(name="auto_split", nullable=false) public Boolean autoSplit;
    @Column(name="note", length=500) public String note;
}
