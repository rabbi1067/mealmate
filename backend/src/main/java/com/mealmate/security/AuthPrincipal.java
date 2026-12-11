package com.mealmate.security;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Authenticated caller, decoded from the JWT (id / email / role claims). */
public record AuthPrincipal(Long id, String email, String role, String name) {
    public boolean isSuper() { return "super".equals(role); }
    public boolean isManager() { return "manager".equals(role); }
    public boolean isAdmin() { return isSuper() || isManager(); } // super or manager, as in the UI
    public boolean isMember() { return "member".equals(role); }

    public static AuthPrincipal current() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a != null && a.getPrincipal() instanceof AuthPrincipal p) return p;
        return null;
    }
}
