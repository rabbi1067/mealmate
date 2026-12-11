package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="app_settings")
public class AppSetting extends BaseEntity {
    @Column(name="setting_key", unique=true, nullable=false, length=100) public String key;
    @Column(name="setting_value", length=500) public String value;
}
