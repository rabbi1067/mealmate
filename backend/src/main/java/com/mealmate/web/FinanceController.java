package com.mealmate.web;

import com.mealmate.domain.Payment;
import com.mealmate.domain.RoomBill;
import com.mealmate.domain.RoomPayment;
import com.mealmate.repo.Dao;
import com.mealmate.service.AuditService;
import com.mealmate.service.CalcService;
import com.mealmate.service.SettingsService;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** Payments + room bills/payments. Writes: super/manager. Reads: any signed-in user. */
@RestController
@RequestMapping("/api")
@Transactional
public class FinanceController extends Base {
    private final AuditService audit;
    private final SettingsService settings;
    private final CalcService calc;

    public FinanceController(Dao dao, AuditService audit, SettingsService settings, CalcService calc) {
        super(dao); this.audit = audit; this.settings = settings; this.calc = calc;
    }

    @GetMapping("/payments")
    public Map<String, Object> payments(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        List<Payment> list = dao.query(Payment.class,
                "select e from Payment e where e.month=?1 order by e.id", m);
        Map<String, Object> paid = new java.util.LinkedHashMap<>();
        list.forEach(p -> paid.merge(String.valueOf(p.userId), p.amount, (a, b) -> (Double) a + (Double) b));
        return Views.map("month", m, "payments", list.stream().map(Views::payment).toList(), "paid", paid);
    }

    @PostMapping("/payments")
    public Map<String, Object> addPayment(@Valid @RequestBody Dtos.PaymentRequest r) {
        requireAdmin();
        if (r.day() != null) checkDay(r.month(), r.day());
        settings.assertMonthWritable(r.month(), r.reason());
        var target = rosterUserOr400(r.userId());
        Payment e = new Payment();
        e.userId = r.userId(); e.month = r.month(); e.day = r.day(); e.amount = r.amount(); e.note = nz(r.note());
        dao.save(e);
        audit.log("Payment add", "payment", target.name + " · " + e.month, "—",
                String.valueOf(e.amount), r.reason(), e.month);
        return Views.map("entry", Views.payment(e));
    }

    @PutMapping("/payments/{id}")
    public Map<String, Object> editPayment(@PathVariable Long id, @Valid @RequestBody Dtos.PaymentRequest r) {
        requireAdmin();
        Payment e = find(Payment.class, id);
        if (r.day() != null) checkDay(r.month(), r.day());
        settings.assertMonthWritable(e.month, r.reason());
        settings.assertMonthWritable(r.month(), r.reason());
        String before = e.amount + " · " + e.month;
        rosterUserOr400(r.userId());
        e.userId = r.userId(); e.month = r.month(); e.day = r.day(); e.amount = r.amount(); e.note = nz(r.note());
        dao.save(e);
        audit.log("Payment edit", "payment", nameOf(e.userId) + " · " + e.month, before,
                e.amount + " · " + e.month, r.reason(), e.month);
        return Views.map("entry", Views.payment(e));
    }

    @DeleteMapping("/payments/{id}")
    public Map<String, Object> deletePayment(@PathVariable Long id,
                                             @RequestParam(required = false) String reason) {
        requireAdmin();
        Payment e = find(Payment.class, id);
        settings.assertMonthWritable(e.month, reason);
        String before = String.valueOf(e.amount), month = e.month, target = nameOf(e.userId) + " · " + month;
        dao.delete(e);
        audit.log("Payment delete", "payment", target, before, "Deleted", reason, month);
        return Views.map("ok", true);
    }

    // ---------- room ----------
    @GetMapping("/room")
    public Map<String, Object> room(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        return Views.map("month", m, "room", calc.room(m));
    }

    @GetMapping("/room/bills")
    public Map<String, Object> roomBills(@RequestParam(required = false) String month) {
        String m = monthOrCurrent(month);
        return Views.map("month", m, "bills", dao.query(RoomBill.class,
                "select e from RoomBill e where e.month=?1 order by e.id", m)
                .stream().map(Views::roomBill).toList());
    }

    @PostMapping("/room/bills")
    public Map<String, Object> addRoomBill(@Valid @RequestBody Dtos.RoomBillRequest r) {
        requireAdmin();
        settings.assertMonthWritable(r.month(), r.reason());
        RoomBill e = new RoomBill();
        applyBill(e, r); dao.save(e);
        audit.log("Room bill add", "room", label(e) + " · " + e.month, "—",
                Views.roomBillTotal(e) + " · " + e.splitMode, r.reason(), e.month);
        return Views.map("entry", Views.roomBill(e));
    }

    @PutMapping("/room/bills/{id}")
    public Map<String, Object> editRoomBill(@PathVariable Long id, @Valid @RequestBody Dtos.RoomBillRequest r) {
        requireAdmin();
        RoomBill e = find(RoomBill.class, id);
        settings.assertMonthWritable(e.month, r.reason());
        if (!e.month.equals(r.month())) settings.assertMonthWritable(r.month(), r.reason());
        String before = label(e) + " · " + Views.roomBillTotal(e) + " · " + e.splitMode;
        applyBill(e, r); dao.save(e);
        audit.log("Room bill edit", "room", label(e) + " · " + e.month, before,
                label(e) + " · " + Views.roomBillTotal(e) + " · " + e.splitMode, r.reason(), e.month);
        return Views.map("entry", Views.roomBill(e));
    }

    @DeleteMapping("/room/bills/{id}")
    public Map<String, Object> deleteRoomBill(@PathVariable Long id,
                                              @RequestParam(required = false) String reason) {
        requireAdmin();
        RoomBill e = find(RoomBill.class, id);
        settings.assertMonthWritable(e.month, reason);
        String before = label(e) + " · " + Views.roomBillTotal(e), month = e.month;
        dao.delete(e);
        audit.log("Room bill delete", "room", before + " · " + month, before, "Deleted", reason, month);
        return Views.map("ok", true);
    }

    private void applyBill(RoomBill e, Dtos.RoomBillRequest r) {
        e.month = r.month(); e.type = r.type(); e.name = nz(r.name()); e.amount = r.amount();
        e.splitMode = r.splitMode() == null ? "equal" : r.splitMode();
        e.autoSplit = Boolean.TRUE.equals(r.autoSplit());
        if (r.participantIds() != null) r.participantIds().forEach(this::rosterUserOr400);
        e.participantIds = Views.joinIds(r.participantIds());
        e.customShares = Views.sharesJson(r.customShares());
        e.note = nz(r.note());
        if ("custom".equals(e.splitMode) && (r.customShares() == null || r.customShares().isEmpty()))
            throw ApiException.bad("customShares are required for a custom split.");
        if (!e.autoSplit && (r.participantIds() == null || r.participantIds().isEmpty())
                && !"custom".equals(e.splitMode))
            throw ApiException.bad("participantIds are required (or autoSplit=true).");
        if ("custom".equals(e.splitMode) && (r.participantIds() == null || r.participantIds().isEmpty()))
            e.participantIds = Views.joinIds(r.customShares().keySet().stream().map(Long::valueOf).toList());
    }

    /** Upsert room payments for a month: {month, entries:[{userId,amount}]} or {month,userId,amount}. */
    @PutMapping("/room/payments")
    public Map<String, Object> roomPayments(@Valid @RequestBody Dtos.RoomPaymentsRequest r) {
        requireAdmin();
        settings.assertMonthWritable(r.month(), r.reason());
        List<Dtos.RoomPaymentEntry> entries = r.entries();
        if (entries == null || entries.isEmpty()) {
            if (r.userId() == null || r.amount() == null)
                throw ApiException.bad("Provide entries[] or userId+amount.");
            entries = List.of(new Dtos.RoomPaymentEntry(r.userId(), r.amount()));
        }
        for (Dtos.RoomPaymentEntry in : entries) {
            rosterUserOr400(in.userId());
            RoomPayment e = dao.one(RoomPayment.class,
                    "select e from RoomPayment e where e.month=?1 and e.userId=?2", r.month(), in.userId());
            double before = e == null ? 0 : e.amount;
            if (Math.abs(before - in.amount()) < 1e-9) continue;
            if (e == null) { e = new RoomPayment(); e.month = r.month(); e.userId = in.userId(); }
            e.amount = in.amount();
            dao.save(e);
            audit.log("Room payment edit", "room", nameOf(in.userId()) + " · " + r.month(),
                    String.valueOf(before), String.valueOf(in.amount()), r.reason(), r.month());
        }
        return Views.map("month", r.month(), "room", calc.room(r.month()));
    }

    private <T> T find(Class<T> type, Long id) {
        T e = dao.find(type, id);
        if (e == null) throw ApiException.notFound(type.getSimpleName());
        return e;
    }
    private String label(RoomBill e) { return "other".equals(e.type) && e.name != null && !e.name.isBlank() ? e.name : e.type; }
    private String nameOf(Long userId) {
        var u = dao.find(com.mealmate.domain.AppUser.class, userId);
        return u == null ? "user " + userId : u.name;
    }
}
