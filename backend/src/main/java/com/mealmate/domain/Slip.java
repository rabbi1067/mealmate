package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="slips")
public class Slip extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="day_no") public Integer day;
    @Column(name="title", length=160) public String title;
    @Column(name="amount") public Double amount;
    @Column(name="image_data", columnDefinition="TEXT") public String imageData;
    @Column(name="note", length=500) public String note;
}
