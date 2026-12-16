package com.mealmate.web;

import com.mealmate.domain.AppUser;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.Views;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Clock;
import java.util.regex.Pattern;

/** Shared controller guards. */
abstract class Base {
    /** Inline raster image data URL allowed for slip images and profile photos. */
    protected static final Pattern IMAGE_DATA_URL =
            Pattern.compile("^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$");
    protected final Dao dao;
    @Autowired protected Clock clock; // Asia/Dhaka server clock (ClockConfig)
    protected Base(Dao dao) { this.dao = dao; }

    protected AuthPrincipal me() {
        AuthPrincipal p = AuthPrincipal.current();
        if (p == null) throw ApiException.unauthorized("Sign in required.");
        return p;
    }
    protected void requireSuper() { if (!me().isSuper()) throw ApiException.forbidden("Super Admin only."); }
    protected void requireAdmin() { if (!me().isAdmin()) throw ApiException.forbidden("Super Admin or Manager only."); }

    protected AppUser userOr404(Long id) {
        AppUser u = dao.find(AppUser.class, id);
        if (u == null || Boolean.TRUE.equals(u.deleted)) throw ApiException.notFound("User");
        return u;
    }
    protected AppUser rosterUserOr400(Long id) {
        AppUser u = userOr404(id);
        if ("pending".equals(u.status)) throw ApiException.bad("Pending users cannot be added to the meal sheet.");
        if ("blocked".equals(u.status)) throw ApiException.bad("Blocked users cannot be added to the meal sheet.");
        return u;
    }
    protected String monthOrCurrent(String month) {
        String m = (month == null || month.isBlank()) ? Views.currentMonth(clock) : month;
        try { Views.parseMonth(m); } catch (IllegalArgumentException e) { throw ApiException.bad(e.getMessage()); }
        return m;
    }
    protected void checkDay(String month, int day) {
        try { Views.checkDay(month, day); } catch (IllegalArgumentException e) { throw ApiException.bad(e.getMessage()); }
    }
    protected static String nz(String s) { return s == null ? "" : s.trim(); }
}
