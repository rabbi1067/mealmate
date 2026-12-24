package com.mealmate.web;

import com.mealmate.domain.AppUser;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.AuditService;
import com.mealmate.service.MailService;
import com.mealmate.service.UserSummary;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
@Transactional
public class UserController extends Base {
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final MailService mail;
    private final String frontendOrigin;

    public UserController(Dao dao, PasswordEncoder encoder, AuditService audit, MailService mail,
                          @Value("${mealmate.frontend-origin:}") String frontendOrigin) {
        super(dao); this.encoder = encoder; this.audit = audit; this.mail = mail;
        this.frontendOrigin = frontendOrigin == null ? "" : frontendOrigin.trim();
    }

    @GetMapping
    public Map<String, Object> list() {
        AuthPrincipal me = me();
        // Metadata-only projection: the user list never needs photo blobs or password hashes.
        List<Map<String, Object>> users = dao.query(UserSummary.class, UserSummary.SELECT + " order by u.id").stream()
                .filter(u -> !Boolean.TRUE.equals(u.deleted))
                .filter(u -> me.isAdmin() || "active".equals(u.status))
                .map(Views::user).toList();
        return Views.map("users", users);
    }

    /**
     * Lazy profile photo fetch. Bulk payloads carry only {@code hasPhoto} +
     * {@code photoVersion}; the data URL itself is loaded on demand here.
     * Members only see active users (mirrors the roster visibility rule).
     */
    @GetMapping("/{id}/photo")
    @Transactional(readOnly = true)
    public Map<String, Object> photo(@PathVariable Long id) {
        AuthPrincipal me = me();
        List<Object[]> rows = dao.query(Object[].class,
                "select u.photoData, u.status, u.deleted from AppUser u where u.id=?1", id);
        Object[] r = rows.isEmpty() ? null : rows.get(0);
        if (r == null || Boolean.TRUE.equals(r[2])) throw ApiException.notFound("User");
        if (me.isMember() && !"active".equals(r[1])) throw ApiException.notFound("User");
        String data = r[0] instanceof String s ? s : null;
        if (data == null || data.isBlank()) throw ApiException.notFound("Profile photo");
        return Views.map("id", id, "imageData", data);
    }

    /** Super only. mealSheetEnabled defaults OFF for every role unless explicitly given;
     *  normally toggled later via PUT /users/{id}/meal-sheet. */
    @PostMapping
    public Map<String, Object> create(@Valid @RequestBody Dtos.CreateUserRequest r) {
        requireSuper();
        String email = r.email().trim().toLowerCase();
        if (dao.one(AppUser.class, "select u from AppUser u where lower(u.email)=?1", email) != null)
            throw ApiException.conflict("This email is already registered.");
        AppUser u = new AppUser();
        u.name = r.name().trim(); u.email = email;
        u.phone = nz(r.phone()); u.address = nz(r.address());
        u.role = r.role() == null ? "member" : r.role();
        u.status = r.status() == null ? "active" : r.status();
        if (r.password() == null || r.password().isBlank())
            throw ApiException.bad("A password is required when creating a user (no default password).");
        u.passwordHash = encoder.encode(r.password());
        u.mealSheetEnabled = r.mealSheetEnabled() != null ? r.mealSheetEnabled() : false;
        u.deleted = false;
        dao.save(u);
        audit.log("User add", "user", u.name, "—",
                u.email + " · " + u.role + " · mealSheet=" + u.mealSheetEnabled);
        return Views.map("user", Views.user(u));
    }

    /**
     * Self: name/phone/address only. Manager: same fields for non-super users.
     * Super: everything (email/role/status included, but not own role/status).
     */
    @PutMapping("/{id}")
    public Map<String, Object> update(@PathVariable Long id, @Valid @RequestBody Dtos.UpdateUserRequest r) {
        AuthPrincipal me = me();
        AppUser u = userOr404(id);
        boolean self = me.id().equals(id);
        if (!self && !me.isAdmin()) throw ApiException.forbidden("You can only edit your own profile.");
        if (!self && me.isManager() && !"member".equals(u.role))
            throw ApiException.forbidden("Managers can only edit members.");
        String before = describe(u);
        String oldStatus = u.status, oldRole = u.role, oldEmail = u.email;
        if (r.name() != null) u.name = r.name().trim();
        if (r.phone() != null) u.phone = r.phone().trim();
        if (r.address() != null) u.address = r.address().trim();
        if (r.pic() != null) {
            String p = r.pic().trim();
            if (p.isEmpty()) u.photoData = null;
            else if (p.length() <= 350000 && IMAGE_DATA_URL.matcher(p).matches()) u.photoData = p;
            else throw ApiException.bad("Invalid profile photo format.");
        }
        if (me.isSuper()) {
            if (r.email() != null && !r.email().trim().equalsIgnoreCase(u.email)) {
                String email = r.email().trim().toLowerCase();
                AppUser other = dao.one(AppUser.class, "select x from AppUser x where lower(x.email)=?1", email);
                if (other != null && !other.id.equals(u.id)) throw ApiException.conflict("This email is already registered.");
                u.email = email;
            }
            if (!self && r.role() != null) u.role = r.role();
            if (!self && r.status() != null) u.status = r.status();
            if (r.mealSheetEnabled() != null) u.mealSheetEnabled = r.mealSheetEnabled();
        }
        dao.save(u);
        // Flush now so @PreUpdate fills updatedAt before Views.user derives photoVersion.
        dao.flush();
        // Blocking / demoting / re-emailing must kill existing sessions at once:
        // refresh tokens are revoked here and JwtFilter re-validates every access
        // token against the live user row (status/role/email) on each request.
        if (!oldStatus.equals(u.status) || !oldRole.equals(u.role) || !oldEmail.equals(u.email))
            dao.update("update RefreshToken t set t.revoked=true where t.userId=?1", u.id);
        audit.log(self ? "Profile edit" : "User edit", "user", u.name, before, describe(u), r.reason(), null);
        return Views.map("user", Views.user(u));
    }

    /** Soft delete: Super Admin (anyone) or Manager (members only). */
    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable Long id,
                                      @RequestParam(required = false) String reason) {
        requireAdmin();
        AuthPrincipal me = me();
        if (me.id().equals(id)) throw ApiException.bad("You cannot delete your own account.");
        AppUser u = userOr404(id);
        if (me.isManager() && !"member".equals(u.role))
            throw ApiException.forbidden("Managers can only delete members.");
        String cur = Views.currentMonth(clock);
        long data = count("MealEntry", id, cur) + count("BazarEntry", id, cur) + count("Payment", id, cur)
                + count("Slip", id, cur) + count("RoomPayment", id, cur);
        if (data > 0) throw ApiException.conflict(
                "Cannot delete: this user has data in the running month. Block the account instead.");
        String before = describe(u);
        u.deleted = true; u.status = "blocked";
        dao.save(u);
        dao.update("update RefreshToken t set t.revoked=true where t.userId=?1", id);
        audit.log("User delete", "user", u.name, before, "Deleted (soft)", reason, null);
        return Views.map("ok", true);
    }

    private long count(String entity, Long userId, String month) {
        return dao.count("select count(e) from " + entity + " e where e.userId=?1 and e.month=?2", userId, month);
    }

    @PostMapping("/{id}/approve")
    public Map<String, Object> approve(@PathVariable Long id) { return setStatus(id, "active", "User approve"); }

    @PostMapping("/{id}/block")
    public Map<String, Object> block(@PathVariable Long id) { return setStatus(id, "blocked", "User block"); }

    @PostMapping("/{id}/unblock")
    public Map<String, Object> unblock(@PathVariable Long id) { return setStatus(id, "active", "User unblock"); }

    private Map<String, Object> setStatus(Long id, String status, String action) {
        requireAdmin();
        AuthPrincipal me = me();
        if (me.id().equals(id)) throw ApiException.bad("You cannot do this to your own account.");
        AppUser u = userOr404(id);
        if (me.isManager() && !"member".equals(u.role))
            throw ApiException.forbidden("Managers can only manage members.");
        boolean wasPending = "pending".equals(u.status);
        String before = "Status: " + u.status;
        u.status = status;
        dao.save(u);
        dao.flush();
        if ("blocked".equals(status))
            dao.update("update RefreshToken t set t.revoked=true where t.userId=?1", id);
        audit.log(action, "user", u.name, before, "Status: " + status);
        // Approval confirmation email (async, after commit; mail failure never
        // blocks or rolls back the approval). Only pending -> active, not unblock.
        if (wasPending && "active".equals(status) && "User approve".equals(action)) {
            AuthPrincipal actor = me();
            String name = u.name, email = u.email, signInUrl = signInUrl();
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() {
                    mail.sendAccountApprovedAsync(name, email, signInUrl,
                            actor.id(), actor.name(), actor.role());
                }
            });
        }
        return Views.map("user", Views.user(u));
    }

    /** "Add to meal sheet" toggle — Super + Manager only; controls Meal Sheet roster. */
    @PutMapping("/{id}/meal-sheet")
    public Map<String, Object> mealSheet(@PathVariable Long id, @Valid @RequestBody Dtos.MealSheetRequest r) {
        requireAdmin();
        AppUser u = userOr404(id);
        if (me().isManager() && !"member".equals(u.role))
            throw ApiException.forbidden("Managers can only manage members.");
        boolean before = Boolean.TRUE.equals(u.mealSheetEnabled);
        u.mealSheetEnabled = r.enabled();
        dao.save(u);
        dao.flush();
        audit.log("Meal sheet toggle", "user", u.name,
                "mealSheetEnabled: " + before, "mealSheetEnabled: " + r.enabled());
        return Views.map("user", Views.user(u));
    }

    private String describe(AppUser u) {
        return u.name + " · " + u.email + " · " + u.role + " · " + u.status + " · mealSheet=" + u.mealSheetEnabled;
    }

    /** First configured frontend origin (CORS list may hold several), for the sign-in link. */
    private String signInUrl() {
        if (frontendOrigin.isBlank()) return "";
        String first = frontendOrigin.split(",")[0].trim();
        return first.startsWith("http://") || first.startsWith("https://") ? first : "";
    }
}
