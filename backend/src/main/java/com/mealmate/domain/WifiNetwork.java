package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="wifi_networks")
public class WifiNetwork extends BaseEntity {
    @Column(name="ssid", nullable=false, length=64) public String ssid;
    @Column(name="password", length=128) public String password;
    @Column(name="security", nullable=false, length=20) public String security;
    @Column(name="hidden", nullable=false) public Boolean hidden;
}
