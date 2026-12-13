package com.mealmate.domain;
import jakarta.persistence.*;

@Entity @Table(name="app_users")
public class AppUser extends BaseEntity {
    @Column(name="name", nullable=false, length=80) public String name;
    @Column(name="email", unique=true, nullable=false, length=190) public String email;
    @Column(name="phone", length=30) public String phone;
    @Column(name="address", length=200) public String address;
    @Column(name="role", nullable=false, length=20) public String role;
    @Column(name="status", nullable=false, length=20) public String status;
    @Column(name="password_hash", nullable=false, length=100) public String passwordHash;
    @Column(name="meal_sheet_enabled", nullable=false) public Boolean mealSheetEnabled = false; // default OFF for every new user
    @Column(name="deleted", nullable=false) public Boolean deleted = false;
    @Column(name="photo_data", columnDefinition="TEXT") public String photoData;
}
