package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="bazar_dates")
public class BazarDate extends BaseEntity {
    @Column(name="user_id", nullable=false) public Long userId;
    @Column(name="month_key", nullable=false, length=7) public String month;
    @Column(name="from_day", nullable=false) public Integer fromDay;
    @Column(name="to_day", nullable=false) public Integer toDay;
    @Column(name="note", length=500) public String note;
    /** True when this is a carry-forward copy from an earlier month (not stored). */
    @Transient public boolean inherited;
}
