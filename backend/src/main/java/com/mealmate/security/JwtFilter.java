package com.mealmate.security;

import com.mealmate.repo.Dao;
import com.mealmate.service.UserSummary;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Verifies the HS256 bearer token, then re-checks the live user row so a
 * blocked/deleted account loses access immediately and role/email/name
 * changes take effect without waiting for the access token to expire.
 * The live row is cached only for the current {@link Dao#version()}, which is
 * bumped after every committing write transaction, so this stays exact while
 * avoiding a user SELECT on every API request.
 */
@Component
public class JwtFilter extends OncePerRequestFilter {
    private final JwtService jwt;
    private final Dao dao;
    private final Map<Long, AuthPrincipal> activeCache = new ConcurrentHashMap<>();
    private volatile long cacheVersion = Long.MIN_VALUE;

    public JwtFilter(JwtService jwt, Dao dao) { this.jwt = jwt; this.dao = dao; }

    private AuthPrincipal activeUser(Long id) {
        long ver = dao.version();
        if (ver != cacheVersion) {
            activeCache.clear();
            cacheVersion = ver;
        }
        AuthPrincipal hit = activeCache.get(id);
        if (hit != null) return hit;
        UserSummary u = dao.one(UserSummary.class, UserSummary.SELECT + " where u.id=?1", id);
        if (u == null || Boolean.TRUE.equals(u.deleted) || !"active".equals(u.status)) return null;
        AuthPrincipal fresh = new AuthPrincipal(u.id, u.email, u.role, u.name);
        activeCache.put(id, fresh);
        return fresh;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String h = req.getHeader("Authorization");
        if (h != null && h.startsWith("Bearer ")) {
            AuthPrincipal p = jwt.verify(h.substring(7).trim());
            if (p != null) {
                AuthPrincipal fresh = activeUser(p.id());
                if (fresh != null) {
                    var auth = new UsernamePasswordAuthenticationToken(fresh, null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + fresh.role().toUpperCase())));
                    SecurityContextHolder.getContext().setAuthentication(auth);
                }
            }
        }
        chain.doFilter(req, res);
    }
}
