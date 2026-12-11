package com.mealmate.service;

import com.mealmate.domain.AppUser;
import com.mealmate.repo.Dao;
import com.mealmate.web.Dtos;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.regex.Pattern;

/**
 * First-run bootstrap: when the database has NO users at all and
 * ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD are all set, create the initial
 * Super Admin (BCrypt password, mealSheetEnabled=false). Idempotent: if any
 * user already exists this never creates, overwrites or resets anything, so
 * the env vars may be left in place (removing ADMIN_PASSWORD after first
 * login is still recommended). This is the only first user: the shipped
 * project contains no sample accounts or data. The password is never logged.
 */
@Component
@Order(1)
public class BootstrapAdminService implements CommandLineRunner {
    private static final Logger log = LoggerFactory.getLogger(BootstrapAdminService.class);
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Pattern PASSWORD = Pattern.compile(Dtos.PASSWORD_PATTERN);

    private final Dao dao;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final String name;
    private final String email;
    private final String password;

    public BootstrapAdminService(Dao dao, PasswordEncoder encoder, AuditService audit,
                                 @Value("${mealmate.admin.name:}") String name,
                                 @Value("${mealmate.admin.email:}") String email,
                                 @Value("${mealmate.admin.password:}") String password) {
        this.dao = dao; this.encoder = encoder; this.audit = audit;
        this.name = name == null ? "" : name.trim();
        this.email = email == null ? "" : email.trim().toLowerCase();
        this.password = password == null ? "" : password;
    }

    @Override
    @Transactional
    public void run(String... args) {
        ensureBootstrapAdmin();
    }

    /** @return true only if this call created the initial Super Admin. */
    @Transactional
    public boolean ensureBootstrapAdmin() {
        if (name.isEmpty() && email.isEmpty() && password.isEmpty()) return false;
        String error = validationError(name, email, password);
        if (error != null) {
            // Never create a weak/misconfigured admin; app still starts so the
            // operator can fix the env vars and restart (no users exist yet).
            log.error("Bootstrap admin NOT created: {}. Fix ADMIN_NAME/ADMIN_EMAIL/ADMIN_PASSWORD and restart.", error);
            return false;
        }
        long existing = dao.count("select count(u) from AppUser u");
        if (existing > 0) return false; // idempotent: never overwrite existing users

        AppUser u = new AppUser();
        u.name = name; u.email = email; u.phone = ""; u.address = "";
        u.role = "super"; u.status = "active";
        u.passwordHash = encoder.encode(password);
        u.mealSheetEnabled = false; // default OFF for every new user, incl. bootstrap admin
        u.deleted = false;
        dao.save(u);
        audit.logAs(u, "Bootstrap admin created", "security", u.email);
        log.info("Bootstrap Super Admin created for {} (mealSheetEnabled=false). "
                + "You may now remove ADMIN_PASSWORD from the environment.", email);
        return true;
    }

    /** @return a human-readable problem, or null when the trio is usable. */
    public static String validationError(String name, String email, String password) {
        if (name == null || name.trim().length() < 2 || name.trim().length() > 40)
            return "ADMIN_NAME must be 2-40 characters";
        if (email == null || !EMAIL.matcher(email.trim()).matches())
            return "ADMIN_EMAIL must be a valid email address";
        if (password == null || !PASSWORD.matcher(password).matches())
            return "ADMIN_PASSWORD is too weak (" + Dtos.PASSWORD_MSG + ")";
        return null;
    }
}
