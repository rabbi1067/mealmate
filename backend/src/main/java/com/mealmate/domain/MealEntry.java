package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="meal_entries")
public class MealEntry extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="day_no", nullable=false) public Integer day;
    @Column(name="meal_value", nullable=false) public Double value;
}
