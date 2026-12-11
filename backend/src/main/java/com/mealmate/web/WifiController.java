package com.mealmate.web;

import com.mealmate.domain.WifiNetwork;
import com.mealmate.repo.Dao;
import com.mealmate.service.AuditService;
import com.mealmate.service.Views;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** WiFi networks: read for all signed-in users, write Super Admin only. Includes qrPayload. */
@RestController
@RequestMapping("/api/wifi")
@Transactional
public class WifiController extends Base {
    private final AuditService audit;
    public WifiController(Dao dao, AuditService audit) { super(dao); this.audit = audit; }

    @GetMapping
    public Map<String, Object> list() {
        me();
        return Views.map("wifi", dao.all(WifiNetwork.class).stream().map(Views::wifi).toList());
    }

    @PostMapping
    public Map<String, Object> add(@Valid @RequestBody Dtos.WifiRequest r) {
        requireSuper();
        WifiNetwork e = new WifiNetwork();
        apply(e, r); dao.save(e);
        audit.log("WiFi add", "wifi", e.ssid, "—", e.security + " · hidden=" + e.hidden);
        return Views.map("entry", Views.wifi(e));
    }

    @PutMapping("/{id}")
    public Map<String, Object> edit(@PathVariable Long id, @Valid @RequestBody Dtos.WifiRequest r) {
        requireSuper();
        WifiNetwork e = find(id);
        String before = e.ssid + " · " + e.security;
        apply(e, r); dao.save(e);
        audit.log("WiFi edit", "wifi", e.ssid, before, e.ssid + " · " + e.security);
        return Views.map("entry", Views.wifi(e));
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable Long id) {
        requireSuper();
        WifiNetwork e = find(id);
        String before = e.ssid + " · " + e.security;
        dao.delete(e);
        audit.log("WiFi delete", "wifi", before, before, "Deleted");
        return Views.map("ok", true);
    }

    private WifiNetwork find(Long id) {
        WifiNetwork e = dao.find(WifiNetwork.class, id);
        if (e == null) throw ApiException.notFound("WiFi network");
        return e;
    }
    private void apply(WifiNetwork e, Dtos.WifiRequest r) {
        e.ssid = r.ssid().trim();
        e.security = r.security() == null ? "WPA" : r.security();
        e.password = "nopass".equals(e.security) ? "" : nz(r.password());
        if (!"nopass".equals(e.security) && e.password.isEmpty())
            throw ApiException.bad("WiFi password is required unless security is nopass.");
        e.hidden = Boolean.TRUE.equals(r.hidden());
    }
}
