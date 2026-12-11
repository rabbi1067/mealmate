package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="boro_bazar")
public class BoroBazar extends BaseEntity {
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="day_no", nullable=false) public Integer day;
    @Column(name="product", nullable=false, length=120) public String product;
    @Column(name="quantity") public Double quantity;
    @Column(name="amount", nullable=false) public Double amount;
    @Column(name="note", length=500) public String note;
}
