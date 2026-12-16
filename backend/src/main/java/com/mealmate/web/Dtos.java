package com.mealmate.web;

import jakarta.validation.constraints.*;

import java.util.List;
import java.util.Map;

/** Request DTOs (Bean Validation). Password rule matches the UI: 8+ chars, a letter and a number. */
public final class Dtos {
    private Dtos() {}
    public static final String PASSWORD_PATTERN = "^(?=.*[A-Za-z])(?=.*\\d).{8,72}$";
    public static final String PASSWORD_MSG = "Password needs 8+ characters with a letter and a number.";
    public static final String MONTH_PATTERN = "^\\d{4}-\\d{2}$";

    public record RegisterRequest(
            @NotBlank @Size(min = 2, max = 40) String name,
            @NotBlank @Email @Size(max = 190) String email,
            @NotBlank @Pattern(regexp = PASSWORD_PATTERN, message = PASSWORD_MSG) String password,
            @Size(max = 30) String phone,
            @Size(max = 200) String address) {}

    public record LoginRequest(@NotBlank @Email String email, @NotBlank String password) {}
    public record RefreshRequest(@NotBlank String refreshToken) {}
    public record LogoutRequest(String refreshToken) {}
    public record ChangePasswordRequest(@NotBlank String currentPassword,
            @NotBlank @Pattern(regexp = PASSWORD_PATTERN, message = PASSWORD_MSG) String newPassword) {}
    public record ForgotRequest(@NotBlank @Email String email) {}
    public record ResetRequest(@NotBlank @Email String email, @NotBlank String code,
            @NotBlank @Pattern(regexp = PASSWORD_PATTERN, message = PASSWORD_MSG) String newPassword) {}

    public record CreateUserRequest(
            @NotBlank @Size(min = 2, max = 40) String name,
            @NotBlank @Email @Size(max = 190) String email,
            @Pattern(regexp = PASSWORD_PATTERN, message = PASSWORD_MSG) String password,
            @Size(max = 30) String phone, @Size(max = 200) String address,
            @Pattern(regexp = "super|manager|member") String role,
            @Pattern(regexp = "active|pending|blocked") String status,
            Boolean mealSheetEnabled) {}

    public record UpdateUserRequest(
            @Size(min = 2, max = 40) String name,
            @Email @Size(max = 190) String email,
            @Size(max = 30) String phone, @Size(max = 200) String address,
            @Pattern(regexp = "super|manager|member") String role,
            @Pattern(regexp = "active|pending|blocked") String status,
            Boolean mealSheetEnabled,
            @Size(max = 350000) String pic,
            @Size(max = 500) String reason) {}

    public record MealSheetRequest(@NotNull Boolean enabled) {}
    public record ToggleRequest(@NotNull Boolean enabled) {}
    public record SettingsRequest(@DecimalMin("0") Double budget, @Min(1) @Max(28) Integer closeDay) {}

    public record MealEntryInput(@NotNull Long userId,
            @NotNull @DecimalMin("0") @DecimalMax("5") Double value) {}
    public record MealDayRequest(
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotNull @Min(1) @Max(31) Integer day,
            @NotEmpty @Size(max = 100) List<MealEntryInput> entries, @Size(max = 500) String reason) {}
    public record MealRangeRequest(
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotNull @Min(1) @Max(31) Integer fromDay,
            @NotNull @Min(1) @Max(31) Integer toDay,
            @NotNull @DecimalMin("0") @DecimalMax("5") Double value,
            @Size(max = 100) List<Long> userIds, Boolean all, @Size(max = 500) String reason) {}

    public record BazarRequest(Long userId,
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotNull @Min(1) @Max(31) Integer day,
            @NotNull @DecimalMin(value = "0", inclusive = false) Double amount,
            @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record BoroBazarRequest(
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotNull @Min(1) @Max(31) Integer day,
            @NotBlank @Size(max = 120) String product,
            @DecimalMin("0") Double quantity,
            @NotNull @DecimalMin(value = "0", inclusive = false) Double amount,
            @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record BazarDateRequest(@NotNull Long userId,
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotNull @Min(1) @Max(31) Integer fromDay,
            @NotNull @Min(1) @Max(31) Integer toDay,
            @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record SlipRequest(Long userId,
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @Min(1) @Max(31) Integer day,
            @Size(max = 160) String title,
            @DecimalMin("0") Double amount,
            String imageData, @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record PaymentRequest(@NotNull Long userId,
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @Min(1) @Max(31) Integer day,
            @NotNull @DecimalMin("0") Double amount,
            @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record RoomBillRequest(
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotBlank @Pattern(regexp = "rent|elec|net|other") String type,
            @Size(max = 120) String name,
            @NotNull @DecimalMin("0") Double amount,
            @Pattern(regexp = "equal|custom") String splitMode,
            @Size(max = 100) List<Long> participantIds,
            @Size(max = 100) Map<String, Double> customShares,
            Boolean autoSplit, @Size(max = 500) String note, @Size(max = 500) String reason) {}

    public record RoomPaymentEntry(@NotNull Long userId, @NotNull @DecimalMin("0") Double amount) {}
    public record RoomPaymentsRequest(
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            Long userId, @DecimalMin("0") Double amount,
            @Size(max = 100) List<RoomPaymentEntry> entries, @Size(max = 500) String reason) {}

    public record StatementEmailRequest(
            @NotBlank @Pattern(regexp = "settlement|room|mars") String kind,
            @NotBlank @Pattern(regexp = MONTH_PATTERN) String month,
            @NotEmpty @Size(max = 100) List<@NotNull Long> userIds,
            @Size(max = 160) String subject,
            @Size(max = 4000) String body) {}

    public record WifiRequest(@NotBlank @Size(max = 64) String ssid,
            @Size(max = 128) String password,
            @Pattern(regexp = "WPA|WPA2|WPA3|WEP|nopass") String security,
            Boolean hidden) {}
}
