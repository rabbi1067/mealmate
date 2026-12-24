package com.mealmate.service;

import java.time.Instant;

/**
 * Lightweight metadata projection for {@code app_users}.
 *
 * <p>Hot paths (bootstrap, user lists, settlement/room calculations, JWT
 * re-validation) must never load the base64 {@code photo_data} blob or
 * {@code password_hash} column for every user. This constructor projection
 * selects only the fields those paths actually read; {@code hasPhoto} is
 * derived from the cheap {@code IS NOT NULL} check so the TOAST value itself
 * is never fetched.
 */
public class UserSummary {
    /** JPQL constructor-expression prefix shared by every metadata-only query. */
    public static final String SELECT = "select new com.mealmate.service.UserSummary("
            + "u.id, u.name, u.email, u.phone, u.address, u.role, u.status, u.mealSheetEnabled, u.deleted, "
            + "(case when u.photoData is not null then true else false end), u.createdAt, u.updatedAt) "
            + "from AppUser u";

    public final Long id;
    public final String name;
    public final String email;
    public final String phone;
    public final String address;
    public final String role;
    public final String status;
    public final Boolean mealSheetEnabled;
    public final Boolean deleted;
    public final Boolean hasPhoto;
    public final Instant createdAt;
    public final Instant updatedAt;

    public UserSummary(Long id, String name, String email, String phone, String address, String role,
                       String status, Boolean mealSheetEnabled, Boolean deleted, Boolean hasPhoto,
                       Instant createdAt, Instant updatedAt) {
        this.id = id;
        this.name = name;
        this.email = email;
        this.phone = phone;
        this.address = address;
        this.role = role;
        this.status = status;
        this.mealSheetEnabled = mealSheetEnabled;
        this.deleted = deleted;
        this.hasPhoto = hasPhoto;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }
}
