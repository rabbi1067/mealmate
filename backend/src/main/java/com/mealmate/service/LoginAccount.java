package com.mealmate.service;

import java.time.Instant;

/**
 * Metadata-only projection for credential checks and token issuance.
 *
 * <p>Login, refresh and logout only need identity, role/status and the password
 * hash. Loading the full {@code AppUser} entity would also pull the base64
 * {@code photo_data} TOAST column on every sign-in, adding bandwidth and heap
 * pressure on the free Render instance. {@code hasPhoto} is derived from the
 * cheap {@code IS NOT NULL} check instead, matching {@link UserSummary}.
 */
public class LoginAccount {
    /** JPQL constructor-expression prefix shared by the credential endpoints. */
    public static final String SELECT = "select new com.mealmate.service.LoginAccount("
            + "u.id, u.name, u.email, u.phone, u.address, u.role, u.status, u.passwordHash, "
            + "u.mealSheetEnabled, u.deleted, "
            + "(case when u.photoData is not null then true else false end), u.createdAt, u.updatedAt) "
            + "from AppUser u";

    public final Long id;
    public final String name;
    public final String email;
    public final String phone;
    public final String address;
    public final String role;
    public final String status;
    public final String passwordHash;
    public final Boolean mealSheetEnabled;
    public final Boolean deleted;
    public final Boolean hasPhoto;
    public final Instant createdAt;
    public final Instant updatedAt;

    public LoginAccount(Long id, String name, String email, String phone, String address, String role,
                        String status, String passwordHash, Boolean mealSheetEnabled, Boolean deleted,
                        Boolean hasPhoto, Instant createdAt, Instant updatedAt) {
        this.id = id;
        this.name = name;
        this.email = email;
        this.phone = phone;
        this.address = address;
        this.role = role;
        this.status = status;
        this.passwordHash = passwordHash;
        this.mealSheetEnabled = mealSheetEnabled;
        this.deleted = deleted;
        this.hasPhoto = hasPhoto;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }
}
