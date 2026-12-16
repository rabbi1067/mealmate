package com.mealmate.web;

import com.mealmate.domain.*;
import com.mealmate.repo.Dao;
import com.mealmate.security.AuthPrincipal;
import com.mealmate.service.AdminNotificationService;
import com.mealmate.service.AuditService;
import com.mealmate.service.BazarDateService;
import com.mealmate.service.SettingsService;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Bazar (member: own entries only; super/manager: any), boro bazar (admin write),
 * bazar duty dates (admin write, member view-only, overlap in a month -> 409),
 * slips (member own, admin any; image data URL size-limited).
 */
@RestController
@RequestMapping("/api")
@Transactional
public class BazarController extends Base {
    private final AuditService audit;
    private final SettingsService settings;
    private final AdminNotificationService adminNotify;
    private final BazarDateService bazarDates;
    static final int MAX_SLIP_IMAGE_CHARS = 2_800_000; // ~2 MB binary as base64

    public BazarController(Dao dao, AuditService audit, SettingsService settings,
                           AdminNotificationService adminNotify, BazarDateService bazarDates) {
        super(dao); this.audit = audit; this.settings = settings;
        this.adminNotify = adminNotify; this.bazarDates = bazarDates;
    }

    /** One bell notification per bazar action to all admins except the actor. */
    private void notifyBazar(String verb, String detail, String month) {
        AuthPrincipal actor = me();
        String summary = actor.name() + " " + verb + " bazar: " + detail;
        adminNotify.notifyAdmins(actor.id(), "bazar-update", summary, summary + ".", "bazar@" + month);
    }

    @GetMapping("/bazar/{id}/reason")
    public Map<String, Object> bazarReason(@PathVariable Long id) {
        requireAdmin();
        findOr404(BazarEntry.class, id);
        return Views.map("reason", latestReason(id, "Bazar add", "Bazar edit"));
    }

    @GetMapping("/boro-bazar/{id}/reason")
    public Map<String, Object> boroReason(@PathVariable Long id) {
        requireAdmin();
        findOr404(BoroBazar.class, id);
        return Views.map("reason", latestReason(id, "Boro bazar add", "Boro bazar edit"));
    }

    private String latestReason(Long id, String add, String edit) {
        return dao.queryLimit(ActivityLog.class,
                "select a from ActivityLog a where a.module='bazar' and a.recordId=?1 "
                        + "and (a.action=?2 or a.action=?3) and a.reason is not null "
                        + "and trim(a.reason) <> '' order by a.id desc", 1, id, add, edit)
                .stream().findFirst().map(log -> log.reason).orElse("");
    }

    // ---------- member bazar ----------
    @GetMapping("/bazar")
    public Map<String, Object> bazar(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        return Views.map("month", m, "bazar", dao.query(BazarEntry.class,
                "select e from BazarEntry e where e.month=?1 order by e.day, e.id", m)
                .stream().map(Views::bazar).toList());
    }

    @PostMapping("/bazar")
    public Map<String, Object> addBazar(@Valid @RequestBody Dtos.BazarRequest r) {
        AuthPrincipal me = me();
        checkDay(r.month(), r.day());
        settings.assertMonthWritable(r.month(), r.reason());
        Long owner = me.isMember() ? me.id() : (r.userId() == null ? me.id() : r.userId());
        AppUser target = rosterUserOr400(owner);
        BazarEntry e = new BazarEntry();
        e.userId = owner; e.month = r.month(); e.day = r.day(); e.amount = r.amount(); e.note = nz(r.note());
        dao.save(e);
        audit.log("Bazar add", "bazar", target.name + " · " + r.month() + "-" + r.day(),
                "—", r.amount() + (e.note.isEmpty() ? "" : " · " + e.note), r.reason(), r.month(), e.id);
        notifyBazar("added", target.name + " · " + money(r.amount()) + " · "
                + AdminNotificationService.dateLabel(r.month(), r.day()), r.month());
        return Views.map("entry", Views.bazar(e));
    }

    @PutMapping("/bazar/{id}")
    public Map<String, Object> editBazar(@PathVariable Long id, @Valid @RequestBody Dtos.BazarRequest r) {
        BazarEntry e = ownOrAdmin(BazarEntry.class, id);
        checkDay(r.month(), r.day());
        settings.assertMonthWritable(e.month, r.reason());
        if (!e.month.equals(r.month())) settings.assertMonthWritable(r.month(), r.reason());
        String before = nameOf(e.userId) + " · " + e.amount + " · " + e.month + "-" + e.day + " · " + nz(e.note);
        if (me().isAdmin() && r.userId() != null) { rosterUserOr400(r.userId()); e.userId = r.userId(); }
        e.month = r.month(); e.day = r.day(); e.amount = r.amount(); e.note = nz(r.note());
        dao.save(e);
        audit.log("Bazar edit", "bazar", nameOf(e.userId) + " · " + e.month + "-" + e.day,
                before, nameOf(e.userId) + " · " + e.amount + " · " + e.month + "-" + e.day + " · " + e.note,
                r.reason(), e.month, e.id);
        notifyBazar("edited", nameOf(e.userId) + " · " + money(e.amount) + " · "
                + AdminNotificationService.dateLabel(e.month, e.day), e.month);
        return Views.map("entry", Views.bazar(e));
    }

    @DeleteMapping("/bazar/{id}")
    public Map<String, Object> deleteBazar(@PathVariable Long id,
                                           @RequestParam(required = false) String reason) {
        BazarEntry e = ownOrAdmin(BazarEntry.class, id);
        settings.assertMonthWritable(e.month, reason);
        String before = e.amount + " · " + e.month + "-" + e.day + " · " + nz(e.note);
        String target = nameOf(e.userId) + " · " + e.month + "-" + e.day;
        String month = e.month;
        dao.delete(e);
        audit.log("Bazar delete", "bazar", target, before, "Deleted", reason, month);
        notifyBazar("deleted", target, month);
        return Views.map("ok", true);
    }

    // ---------- boro bazar ----------
    @GetMapping("/boro-bazar")
    public Map<String, Object> boro(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        return Views.map("month", m, "boroBazar", dao.query(BoroBazar.class,
                "select e from BoroBazar e where e.month=?1 order by e.day, e.id", m)
                .stream().map(Views::boro).toList());
    }

    @PostMapping("/boro-bazar")
    public Map<String, Object> addBoro(@Valid @RequestBody Dtos.BoroBazarRequest r) {
        requireAdmin();
        checkDay(r.month(), r.day());
        settings.assertMonthWritable(r.month(), r.reason());
        BoroBazar e = new BoroBazar();
        apply(e, r); dao.save(e);
        audit.log("Boro bazar add", "bazar", e.product + " · " + e.month, "—",
                e.amount + " · qty " + e.quantity, r.reason(), e.month, e.id);
        notifyBazar("added boro", e.product + " · " + money(e.amount) + " · "
                + AdminNotificationService.dateLabel(e.month, e.day), e.month);
        return Views.map("entry", Views.boro(e));
    }

    @PutMapping("/boro-bazar/{id}")
    public Map<String, Object> editBoro(@PathVariable Long id, @Valid @RequestBody Dtos.BoroBazarRequest r) {
        requireAdmin();
        BoroBazar e = findOr404(BoroBazar.class, id);
        checkDay(r.month(), r.day());
        settings.assertMonthWritable(e.month, r.reason());
        if (!e.month.equals(r.month())) settings.assertMonthWritable(r.month(), r.reason());
        String before = describeBoro(e);
        apply(e, r); dao.save(e);
        audit.log("Boro bazar edit", "bazar", e.product + " · " + e.month, before,
                describeBoro(e), r.reason(), e.month, e.id);
        notifyBazar("edited boro", e.product + " · " + money(e.amount) + " · "
                + AdminNotificationService.dateLabel(e.month, e.day), e.month);
        return Views.map("entry", Views.boro(e));
    }

    @DeleteMapping("/boro-bazar/{id}")
    public Map<String, Object> deleteBoro(@PathVariable Long id,
                                          @RequestParam(required = false) String reason) {
        requireAdmin();
        BoroBazar e = findOr404(BoroBazar.class, id);
        settings.assertMonthWritable(e.month, reason);
        String before = describeBoro(e), month = e.month;
        dao.delete(e);
        audit.log("Boro bazar delete", "bazar", before + " · " + month, before, "Deleted", reason, month);
        notifyBazar("deleted boro", before, month);
        return Views.map("ok", true);
    }

    private static String money(Double amount) {
        double a = amount == null ? 0 : amount;
        return a == Math.rint(a) ? String.valueOf((long) a) : String.valueOf(a);
    }
    private String describeBoro(BoroBazar e) {
        return e.product + " · " + e.amount + " · qty " + e.quantity + " · " + e.month + "-" + e.day
                + (nz(e.note).isEmpty() ? "" : " · " + e.note);
    }
    private void apply(BoroBazar e, Dtos.BoroBazarRequest r) {
        e.month = r.month(); e.day = r.day(); e.product = r.product().trim();
        e.quantity = r.quantity() == null ? 0 : r.quantity(); e.amount = r.amount(); e.note = nz(r.note());
    }

    // ---------- bazar duty dates ----------
    @GetMapping("/bazar-dates")
    public Map<String, Object> bazarDates(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        // Carry-forward: unchanged duty ranges repeat automatically each month.
        return Views.map("month", m, "bazarDates", bazarDates.effective(m)
                .stream().map(Views::bazarDate).toList());
    }

    @PostMapping("/bazar-dates")
    public Map<String, Object> addBazarDate(@Valid @RequestBody Dtos.BazarDateRequest r) {
        requireAdmin();
        bazarDates.materialize(r.month()); // copy-on-write: keep inherited duties
        BazarDate e = new BazarDate();
        applyDate(e, r, null);
        dao.save(e);
        bazarDates.markExplicit(r.month());
        audit.log("Bazar date add", "bazar", nameOf(e.userId) + " · " + e.month, "—",
                e.fromDay + "–" + e.toDay, r.reason(), e.month);
        return Views.map("entry", Views.bazarDate(e));
    }

    @PutMapping("/bazar-dates/{id}")
    public Map<String, Object> editBazarDate(@PathVariable Long id, @Valid @RequestBody Dtos.BazarDateRequest r) {
        requireAdmin();
        BazarDate e = resolveDuty(id, r.month());
        String before = nameOf(e.userId) + " " + e.fromDay + "–" + e.toDay + " " + e.month;
        applyDate(e, r, e.id);
        dao.save(e);
        bazarDates.markExplicit(r.month());
        audit.log("Bazar date edit", "bazar", nameOf(e.userId) + " · " + e.month, before,
                nameOf(e.userId) + " " + e.fromDay + "–" + e.toDay + " " + e.month, r.reason(), e.month);
        return Views.map("entry", Views.bazarDate(e));
    }

    @DeleteMapping("/bazar-dates/{id}")
    public Map<String, Object> deleteBazarDate(@PathVariable Long id,
                                               @RequestParam(required = false) String month,
                                               @RequestParam(required = false) String reason) {
        requireAdmin();
        BazarDate e = resolveDuty(id, month);
        String before = nameOf(e.userId) + " " + e.fromDay + "–" + e.toDay + " " + e.month;
        dao.delete(e);
        // Explicit marker: deleting every duty must not resurrect inheritance.
        bazarDates.markExplicit(e.month);
        audit.log("Bazar date delete", "bazar", before, before, "Deleted", reason, e.month);
        return Views.map("ok", true);
    }

    /**
     * Resolve a duty for edit/delete. Inherited entries carry their source
     * month's id; editing one materializes the viewed month first
     * (copy-on-write) and edits the copy, leaving past months untouched.
     */
    private BazarDate resolveDuty(Long id, String month) {
        BazarDate e = findOr404(BazarDate.class, id);
        if (month == null || month.isBlank() || month.equals(e.month)) return e;
        List<BazarDate> eff = bazarDates.effective(month);
        int idx = -1;
        for (int i = 0; i < eff.size(); i++) if (id.equals(eff.get(i).id)) { idx = i; break; }
        if (idx < 0) throw ApiException.notFound("Bazar date");
        List<BazarDate> rows = bazarDates.materialize(month);
        if (idx >= rows.size()) throw ApiException.notFound("Bazar date");
        return rows.get(idx);
    }

    private void applyDate(BazarDate e, Dtos.BazarDateRequest r, Long excludeId) {
        checkDay(r.month(), r.fromDay()); checkDay(r.month(), r.toDay());
        if (r.fromDay() > r.toDay()) throw ApiException.bad("fromDay must be <= toDay.");
        rosterUserOr400(r.userId());
        List<BazarDate> same = dao.query(BazarDate.class,
                "select e from BazarDate e where e.month=?1", r.month());
        for (BazarDate o : same) {
            if (excludeId != null && excludeId.equals(o.id)) continue;
            if (r.fromDay() <= o.toDay && o.fromDay <= r.toDay())
                throw ApiException.conflict("Bazar duty overlaps " + nameOf(o.userId)
                        + " (" + o.fromDay + "–" + o.toDay + ") in " + r.month() + ".");
        }
        e.userId = r.userId(); e.month = r.month();
        e.fromDay = r.fromDay(); e.toDay = r.toDay(); e.note = nz(r.note());
    }

    // ---------- slips ----------
    @GetMapping("/slips")
    public Map<String, Object> slips(@RequestParam(required = false) String month,
                                     @RequestParam(required = false) Boolean includeImage) {
        String m = monthOrCurrent(month);
        boolean img = Boolean.TRUE.equals(includeImage);
        return Views.map("month", m, "slips", dao.query(Slip.class,
                "select e from Slip e where e.month=?1 order by e.id desc", m)
                .stream().map(e -> Views.slip(e, img)).toList());
    }

    /** Lazy image fetch for a slip card/lightbox; members only their own slips, admins any. */
    @GetMapping("/slips/{id}/image")
    @Transactional(readOnly = true)
    public Map<String, Object> slipImage(@PathVariable Long id) {
        Slip e = ownOrAdmin(Slip.class, id);
        if (e.imageData == null || e.imageData.isBlank()) throw ApiException.notFound("Slip image");
        return Views.map("id", e.id, "imageData", e.imageData);
    }

    @PostMapping("/slips")
    public Map<String, Object> addSlip(@Valid @RequestBody Dtos.SlipRequest r) {
        AuthPrincipal me = me();
        settings.assertMonthWritable(r.month(), r.reason());
        Long owner = me.isMember() ? me.id() : (r.userId() == null ? me.id() : r.userId());
        rosterUserOr400(owner);
        Slip e = new Slip(); e.userId = owner;
        applySlip(e, r); dao.save(e);
        audit.log("Slip add", "bazar", nameOf(owner) + " · " + e.month, "—",
                nz(e.title) + " · " + e.amount, r.reason(), e.month);
        return Views.map("entry", Views.slip(e, false));
    }

    @PutMapping("/slips/{id}")
    public Map<String, Object> editSlip(@PathVariable Long id, @Valid @RequestBody Dtos.SlipRequest r) {
        Slip e = ownOrAdmin(Slip.class, id);
        settings.assertMonthWritable(e.month, r.reason());
        settings.assertMonthWritable(r.month(), r.reason());
        String before = nz(e.title) + " · " + e.amount;
        applySlip(e, r); dao.save(e);
        audit.log("Slip edit", "bazar", nameOf(e.userId) + " · " + e.month, before,
                nz(e.title) + " · " + e.amount, r.reason(), e.month);
        return Views.map("entry", Views.slip(e, false));
    }

    @DeleteMapping("/slips/{id}")
    public Map<String, Object> deleteSlip(@PathVariable Long id,
                                          @RequestParam(required = false) String reason) {
        Slip e = ownOrAdmin(Slip.class, id);
        settings.assertMonthWritable(e.month, reason);
        String before = nz(e.title) + " · " + e.amount, month = e.month;
        dao.delete(e);
        audit.log("Slip delete", "bazar", nameOf(e.userId) + " · " + month, before, "Deleted", reason, month);
        return Views.map("ok", true);
    }

    private void applySlip(Slip e, Dtos.SlipRequest r) {
        if (r.day() != null) checkDay(r.month(), r.day());
        // imageData semantics: null/absent preserves the existing image (title-only
        // edits), an explicit empty string clears it, otherwise it must be a valid
        // raster data URL within the size cap.
        String img = r.imageData();
        if (img != null) {
            img = img.trim();
            if (img.isEmpty()) {
                e.imageData = null;
            } else {
                if (img.length() > MAX_SLIP_IMAGE_CHARS)
                    throw new ApiException(413, "PAYLOAD_TOO_LARGE", "Slip image is too large (max about 2 MB).");
                if (!IMAGE_DATA_URL.matcher(img).matches())
                    throw ApiException.bad("imageData must be a PNG, JPEG or WebP base64 data URL.");
                e.imageData = img;
            }
        }
        e.month = r.month(); e.day = r.day(); e.title = nz(r.title());
        e.amount = r.amount(); e.note = nz(r.note());
    }

    // ---------- helpers ----------
    private <T> T findOr404(Class<T> type, Long id) {
        T e = dao.find(type, id);
        if (e == null) throw ApiException.notFound(type.getSimpleName());
        return e;
    }
    /** Member may touch only own rows (userId field); super/manager any. */
    private <T> T ownOrAdmin(Class<T> type, Long id) {
        T e = findOr404(type, id);
        AuthPrincipal me = me();
        if (me.isMember()) {
            try {
                Long owner = (Long) type.getField("userId").get(e);
                if (!me.id().equals(owner)) throw ApiException.forbidden("You can only edit your own entries.");
            } catch (ReflectiveOperationException ex) { throw new IllegalStateException(ex); }
        }
        return e;
    }
    private String nameOf(Long userId) {
        AppUser u = dao.find(AppUser.class, userId);
        return u == null ? ("user " + userId) : u.name;
    }
}
