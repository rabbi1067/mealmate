package com.mealmate.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mealmate.domain.*;
import com.mealmate.security.AuthPrincipal;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.*;

/** Entity -> JSON map shapes returned by the API (documented in README-backend.md). */
public final class Views {
    private Views() {}
    public static final ZoneId DHAKA = ZoneId.of("Asia/Dhaka");
    private static final ObjectMapper JSON = new ObjectMapper();

    public static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) m.put(String.valueOf(kv[i]), kv[i + 1]);
        return m;
    }

    public static String currentMonth() { return currentMonth(Clock.system(DHAKA)); }
    public static String currentMonth(Clock clock) { return YearMonth.now(clock).toString(); }

    public static YearMonth parseMonth(String month) {
        if (month == null || !month.matches("\\d{4}-\\d{2}"))
            throw new IllegalArgumentException("month must be YYYY-MM");
        YearMonth ym = YearMonth.parse(month);
        if (ym.getYear() < 2000 || ym.getYear() > 2100) throw new IllegalArgumentException("month out of range");
        return ym;
    }
    public static void checkDay(String month, int day) {
        if (day < 1 || day > parseMonth(month).lengthOfMonth())
            throw new IllegalArgumentException("day out of range for month");
    }
    public static double round2(double v) { return Math.round(v * 100.0) / 100.0; }

    /**
     * User shape without the photo blob: only {@code hasPhoto} + {@code photoVersion}
     * travel in bulk/identity payloads so every bootstrap/login/list response stays
     * small. The data URL itself is fetched lazily from GET /api/users/{id}/photo.
     */
    public static Map<String, Object> user(AppUser u) {
        return user(u.id, u.name, u.email, u.phone, u.address, u.role, u.status,
                Boolean.TRUE.equals(u.mealSheetEnabled),
                u.photoData != null && !u.photoData.isBlank(), u.createdAt, u.updatedAt);
    }
    public static Map<String, Object> user(UserSummary u) {
        return user(u.id, u.name, u.email, u.phone, u.address, u.role, u.status,
                Boolean.TRUE.equals(u.mealSheetEnabled), Boolean.TRUE.equals(u.hasPhoto),
                u.createdAt, u.updatedAt);
    }
    public static Map<String, Object> user(LoginAccount u) {
        return user(u.id, u.name, u.email, u.phone, u.address, u.role, u.status,
                Boolean.TRUE.equals(u.mealSheetEnabled), Boolean.TRUE.equals(u.hasPhoto),
                u.createdAt, u.updatedAt);
    }
    private static Map<String, Object> user(Long id, String name, String email, String phone, String address,
                                            String role, String status, boolean mealSheetEnabled, boolean hasPhoto,
                                            java.time.Instant createdAt, java.time.Instant updatedAt) {
        return map("id", id, "name", name, "email", email, "phone", phone, "address", address,
                "role", role, "status", status, "mealSheetEnabled", mealSheetEnabled,
                "hasPhoto", hasPhoto,
                "photoVersion", updatedAt == null ? 0L : updatedAt.toEpochMilli(),
                "createdAt", createdAt);
    }
    public static Map<String, Object> meal(MealEntry e) {
        return map("id", e.id, "userId", e.userId, "month", e.month, "day", e.day, "value", e.value);
    }
    public static Map<String, Object> bazar(BazarEntry e) {
        return map("id", e.id, "userId", e.userId, "month", e.month, "day", e.day, "amount", e.amount, "note", e.note);
    }
    public static Map<String, Object> boro(BoroBazar e) {
        return map("id", e.id, "month", e.month, "day", e.day, "product", e.product,
                "quantity", e.quantity, "amount", e.amount, "note", e.note);
    }
    public static Map<String, Object> bazarDate(BazarDate e) {
        return map("id", e.id, "userId", e.userId, "month", e.month, "fromDay", e.fromDay, "toDay", e.toDay, "note", e.note, "inherited", e.inherited);
    }
    public static Map<String, Object> slip(Slip e, boolean includeImage) {
        Map<String, Object> m = map("id", e.id, "userId", e.userId, "month", e.month, "day", e.day,
                "title", e.title, "amount", e.amount, "note", e.note,
                "hasImage", e.imageData != null && !e.imageData.isBlank(),
                "createdAt", e.createdAt, "updatedAt", e.updatedAt);
        if (includeImage) m.put("imageData", e.imageData);
        return m;
    }
    public static Map<String, Object> payment(Payment e) {
        return map("id", e.id, "userId", e.userId, "month", e.month, "day", e.day, "amount", e.amount, "note", e.note);
    }
    public static Map<String, Object> roomBill(RoomBill e) {
        return map("id", e.id, "month", e.month, "type", e.type, "name", e.name, "amount", e.amount,
                "splitMode", e.splitMode, "participantIds", parseIds(e.participantIds),
                "customShares", parseShares(e.customShares), "autoSplit", Boolean.TRUE.equals(e.autoSplit),
                "note", e.note, "total", round2(roomBillTotal(e)));
    }
    public static Map<String, Object> wifi(WifiNetwork e) {
        return map("id", e.id, "ssid", e.ssid, "password", e.password, "security", e.security,
                "hidden", Boolean.TRUE.equals(e.hidden), "qrPayload", wifiQrPayload(e.ssid, e.password, e.security, Boolean.TRUE.equals(e.hidden)));
    }
    public static Map<String, Object> notification(Notification e) {
        // link is "page" or "page@YYYY-MM"; page/month let the UI navigate on tap.
        String page = e.link, month = null;
        if (e.link != null && e.link.contains("@")) {
            page = e.link.substring(0, e.link.indexOf('@'));
            month = e.link.substring(e.link.indexOf('@') + 1);
        }
        return map("id", e.id, "userId", e.userId, "type", e.type, "title", e.title, "body", e.body,
                "link", e.link, "page", page, "month", month,
                "read", e.readAt != null, "readAt", e.readAt, "createdAt", e.createdAt);
    }
    public static Map<String, Object> activity(ActivityLog e, AuthPrincipal viewer) {
        boolean seeIp = viewer != null && (viewer.isSuper() || Objects.equals(viewer.id(), e.actorId));
        return map("id", e.id, "actorId", e.actorId, "actorName", e.actorName, "actorRole", e.actorRole,
                "action", e.action, "module", e.module, "target", e.target,
                "before", e.beforeText, "after", e.afterText, "reason", e.reason, "month", e.month,
                "ip", seeIp ? e.ip : null, "device", e.device, "createdAt", e.createdAt);
    }

    /** WIFI QR payload with \ ; , : " escaped per the Wi-Fi QR standard (as in the UI). */
    public static String wifiQrPayload(String ssid, String password, String security, boolean hidden) {
        String sec = security == null ? "WPA" : security.trim();
        String type = sec.equalsIgnoreCase("nopass") || sec.equalsIgnoreCase("open") ? "nopass"
                : sec.toUpperCase().startsWith("WPA") ? "WPA"
                : sec.equalsIgnoreCase("WEP") ? "WEP" : sec.toUpperCase();
        StringBuilder sb = new StringBuilder("WIFI:T:").append(type)
                .append(";S:").append(escapeWifi(ssid)).append(";");
        if (!type.equals("nopass")) sb.append("P:").append(escapeWifi(password == null ? "" : password)).append(";");
        sb.append("H:").append(hidden ? "true" : "false").append(";;");
        return sb.toString();
    }
    static String escapeWifi(String s) {
        return s == null ? "" : s.replaceAll("([\\\\;,:\\\"])", "\\\\$1");
    }

    public static List<Long> parseIds(String csv) {
        if (csv == null || csv.isBlank()) return List.of();
        List<Long> out = new ArrayList<>();
        for (String p : csv.split(",")) { p = p.trim(); if (!p.isEmpty()) out.add(Long.valueOf(p)); }
        return out;
    }
    public static String joinIds(Collection<Long> ids) {
        if (ids == null) return "";
        return String.join(",", ids.stream().map(String::valueOf).toList());
    }
    public static Map<String, Double> parseShares(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try { return JSON.readValue(json, new TypeReference<>() {}); }
        catch (Exception e) { return Map.of(); }
    }
    public static String sharesJson(Map<String, Double> shares) {
        if (shares == null || shares.isEmpty()) return null;
        try { return JSON.writeValueAsString(shares); } catch (Exception e) { return null; }
    }
    public static double roomBillTotal(RoomBill b) {
        if ("custom".equals(b.splitMode)) return parseShares(b.customShares).values().stream().mapToDouble(Double::doubleValue).sum();
        return b.amount == null ? 0 : b.amount;
    }
    public static double roomShare(RoomBill b, Long userId, List<Long> participants) {
        if (!participants.contains(userId)) return 0;
        if ("custom".equals(b.splitMode)) return parseShares(b.customShares).getOrDefault(String.valueOf(userId), 0.0);
        return participants.isEmpty() ? 0 : (b.amount == null ? 0 : b.amount) / participants.size();
    }
    public static LocalDate todayDhaka() { return todayDhaka(Clock.system(DHAKA)); }
    public static LocalDate todayDhaka(Clock clock) { return LocalDate.now(clock); }
}
