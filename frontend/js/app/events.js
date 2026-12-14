// Global event delegation (data-a actions, forms, search, keys).
// Registered once from main.js.
import { apiLogout } from '../api/auth.js';
import { apiMutate, patchWifiCache, refreshBootstrap, suppressNotifications } from '../api/bootstrap.js';
import { apiMode } from '../api/client.js';
import { go } from './navigation.js';
import { aclear } from '../components/auth-feedback.js';
import { ic } from '../components/icons.js';
import { autoGrow, mailRecips, openMailer, sendMail } from '../components/mailer.js';
import { ask, mok } from '../components/modal.js';
import { avBig, openCpass, setPic } from '../components/profile.js';
import { cuTot, syncBill } from '../components/room-bill-field.js';
import { toast } from '../components/toast.js';
import { CUR, RET_MIN, TODAY, YEARS, shiftDate } from '../core/calendar.js';
import { fd, mlabelEn } from '../core/format.js';
import { meter } from '../core/password.js';
import { draw } from '../core/render.js';
import { dim, g, pad } from '../core/utils.js';
import { log, rl, visLog } from '../domain/activity.js';
import { locked } from '../domain/month-state.js';
import { notify } from '../domain/notifications.js';
import { rdesc, rname } from '../domain/room.js';
import { t } from '../i18n/i18n.js';
import { exportLog, logList } from '../pages/activity-log.js';
import { doLogin, doReg, openForgot } from '../pages/auth.js';
import { delBdate, openBdate, toggleBdMail } from '../pages/bazar-dates.js';
import { bazarBody, bzCardsHtml, bzPillsHtml, bzTitleHtml, curBzDay, openBig, openBz } from '../pages/bazar.js';
import { openBudget, openCfg } from '../pages/dashboard.js';
import { curMsDay, mealsList, openDay, openRange, refreshMeals, shiftMsDate, stepMeal } from '../pages/meal-sheet.js';
import { openPayEdit, openPays, payDel } from '../pages/payments.js';
import { openBill, openBills, openRoomPaid } from '../pages/room-bills.js';
import { dlRoom } from '../pages/room-statement.js';
import { dlStmt } from '../pages/settlement.js';
import { dlSlip, openSlip, setSlip } from '../pages/slips.js';
import { blockUser, delUser, openUser, toggleMealSheet, usersList } from '../pages/users.js';
import { copyText, dlQr, openWifi, secL, wfNotify } from '../pages/wifi.js';
import {
  BIG,
  BZ,
  LOG,
  NOTE,
  RM,
  S,
  SLIPS,
  WIFI,
  authState,
  cu,
  isAdm,
  setMonth,
  uf,  uname,
} from '../state/store.js';

export function registerEvents() {
  let _qT = 0;
  let _msDrag = null;
  const setMsDate = (ym, d) => {
    if (!YEARS.includes(+ym.slice(0, 4))) return;
    S.msd = d;
    S.msw = 0;
    if (ym === S.month) {
      const lv = g('lv');
      if (lv) lv.innerHTML = mealsList();
    } else {
      S.y = +ym.slice(0, 4);
      S.mo = +ym.slice(5, 7);
      S.pm[S.page] = setMonth(ym);
      go();
    }
  };
  const setBzDate = (ym, d, fromDrag = false) => {
    if (ym < RET_MIN || ym > CUR) return false;
    S.bzd = d;
    if (ym === S.month) {
      const dt = g('bz-dtitle'),
        st = document.querySelector('.bz-strip'),
        cards = g('bz-cards'),
        prevBtn = document.querySelector('[data-a="bzwk"][data-dir="-1"]'),
        nextBtn = document.querySelector('[data-a="bzwk"][data-dir="1"]');
      if (dt) dt.innerHTML = bzTitleHtml(ym, d);
      if (st && d !== 'all') st.innerHTML = bzPillsHtml(ym, d, d);
      if (cards && !fromDrag) cards.innerHTML = bzCardsHtml(ym, d, (S.q.bazar || '').toLowerCase());
      else if (cards && fromDrag) cards.innerHTML = bzCardsHtml(ym, d, (S.q.bazar || '').toLowerCase());
      if (prevBtn && d !== 'all') {
        const p = shiftDate(ym, d, -1);
        prevBtn.disabled = p.ym < RET_MIN || p.ym > CUR;
      }
      if (nextBtn && d !== 'all') {
        const n = shiftDate(ym, d, 1);
        nextBtn.disabled = n.ym < RET_MIN || n.ym > CUR;
      }
      return false;
    }
    S.y = +ym.slice(0, 4);
    S.mo = +ym.slice(5, 7);
    S.pm[S.page] = setMonth(ym);
    if (!fromDrag) {
      go();
      return false;
    }
    const dt = g('bz-dtitle'),
      st = document.querySelector('.bz-strip');
    if (dt) dt.innerHTML = bzTitleHtml(ym, d);
    if (st && d !== 'all') st.innerHTML = bzPillsHtml(ym, d, d);
    return true;
  };
  let _msSuppressClick = false;
  let _bzDrag = null;
  let _bzSuppressClick = false;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (
      (S.bell && !e.target.closest('.bellw')) ||
      (S.um && !e.target.closest('.acw')) ||
      (S.mm && !e.target.closest('.mm,.nv.more'))
    ) {
      S.bell = false;
      S.um = false;
      S.mm = false;
      /* Action clicks redraw themselves; only plain outside clicks draw
         here, so navigation never double-renders (title/logo overlap). */
      if (!b) draw();
    }
    if (!b || ['SELECT', 'OPTION', 'INPUT'].includes(b.tagName)) return;
    const a = b.dataset.a,
      u = +b.dataset.u,
      id = +b.dataset.id;
    if (a === 'mclose') {
      if (e.target === b && !(S.modal && S.modal._busy)) {
        S.modal = null;
        draw();
      }
      return;
    }
    if (a === 'lbx') {
      if (e.target === b) {
        S.lb = 0;
        draw();
      }
      return;
    }
    if (a === 'mlx') {
      if (e.target === b) {
        S.ml = null;
        draw();
      }
      return;
    }
    const del = (arr, label) => {
      const x = arr.find((z) => z.id === id);
      if (!x || x.del) return;
      const big = label === 'Boro Bazar',
        can = big ? isAdm() : isAdm() || x.u === S.user;
      if (!can) return toast(t('deny'));
      if (locked(S.month)) return toast(t('closedmsg'));
      ask(
        t('delete'),
        t('delconf'),
        () => {
          if (big ? !isAdm() : !isAdm() && x.u !== S.user) return toast(t('deny'));
          if (!rl()) return t('rl');
          x.del = true;
          apiMutate((big ? '/api/boro-bazar/' : '/api/bazar/') + id, { method: 'DELETE' });
          log(
            `${label} delete`,
            `${x.p || uname(x.u)} · ${fd(x.m, x.d)}`,
            null,
            `${x.p ? x.p + ' · ' : ''}${x.a}${x.note ? ' · ' + x.note : ''}`,
            'Deleted',
          );
          if (!x.p && x.u !== S.user)
            notify(
              x.u,
              'info',
              'nBaz',
              'nBazDM',
              { d: [x.m, x.d], a: x.a, w: cu().n },
              'bazar',
              x.m,
            );
          toast(t('saved'));
        },
        t('delete'),
        1,
      );
      S.modal.dm = 1;
      draw();
    };
    (
      ({
        theme: () => {
          S.theme = S.theme === 'dark' ? 'light' : 'dark';
          try {
            localStorage.setItem('mealmate-theme', S.theme);
          } catch (e) {}
          draw();
        },
        langt: () => {
          S.lang = S.lang === 'bn' ? 'en' : 'bn';
          try {
            localStorage.setItem('mealmate-lang', S.lang);
          } catch (e) {}
          draw();
        },
        sbtog: () => {
          S.sbMin = !S.sbMin;
          try {
            localStorage.setItem('mealmate-sb-min', S.sbMin ? '1' : '0');
          } catch (e) {}
          draw();
        },
        mode: () => {
          if (authState.busy) return;
          S.am = S.am === 'reg' ? 'login' : 'reg';
          S.note = '';
          draw();
        },
        login: doLogin,
        reg: doReg,
        nav: () => {
          S.page = b.dataset.p;
          setMonth((S.pm && S.pm[S.page]) || CUR);
          go();
        },
        apiretry: () => {
          S.apiErr = '';
          if (S.user) go();
          else {
            S.loading = true;
            draw();
            refreshBootstrap(S.month)
              .then(() => {
                S.loading = false;
                S.restoring = false;
                draw();
              })
              .catch((e) => {
                S.loading = false;
                if (e.status === 401 || e.status === 403) {
                  S.restoring = false;
                  S.user = 0;
                  S.apiErr = '';
                } else {
                  S.apiErr = e.message || 'Error';
                }
                draw();
              });
          }
        },
        prof: () => {
          S.um = false;
          openUser(S.user);
        },
        um: () => {
          S.um = !S.um;
          S.bell = false;
          draw();
        },
        cpass: () => {
          S.um = false;
          openCpass();
        },
        logcsv: exportLog,
        uf: () => {
          S.uf = b.dataset.v || 'all';
          S.up = 1;
          draw();
        },
        up: () => {
          S.up = Math.max(1, +b.dataset.p || 1);
          const o = g('lv');
          if (o) o.innerHTML = usersList();
        },
        lt: () => {
          S.lt = b.dataset.v || 'all';
          S.lgp = 1;
          draw();
        },
        lgp: () => {
          S.lgp = Math.max(1, +b.dataset.p || 1);
          const o = g('lv');
          if (o) o.innerHTML = logList();
        },
        cell: () => openDay(+b.dataset.d, u),
        msday: () => {
          if (_msSuppressClick) return;
          const ym = b.dataset.ym || S.month,
            d = Math.max(1, +b.dataset.d || 1);
          setMsDate(ym, d);
        },
        mswk: () => {
          const D = dim(S.month),
            curD = curMsDay(S.month, D),
            dir = +b.dataset.dir || 1,
            nxt = shiftMsDate(S.month, curD, dir);
          setMsDate(nxt.ym, nxt.day);
        },
        mstoday: () => {
          setMsDate(CUR, TODAY);
        },
        bzday: () => {
          if (_bzSuppressClick) return;
          const ym = b.dataset.ym || S.month,
            d = Math.max(1, +b.dataset.d || 1);
          setBzDate(ym, d);
        },
        bzwk: () => {
          const D = dim(S.month),
            curD = curBzDay(S.month, D),
            anchor = curD === 'all' ? (S.month === CUR ? TODAY : 1) : curD,
            dir = +b.dataset.dir || 1,
            nxt = shiftDate(S.month, anchor, dir);
          setBzDate(nxt.ym, nxt.day);
        },
        bztoday: () => {
          setBzDate(CUR, TODAY);
        },
        bzall: () => {
          S.bzd = S.bzd === 'all' ? (S.month === CUR ? TODAY : 1) : 'all';
          const lv = g('lv');
          if (lv) lv.innerHTML = bazarBody();
        },
        mstep: () => stepMeal(u, +b.dataset.dir),
        dayh: () => openDay(+b.dataset.d, 0),
        fill: () => openRange(u),
        paid: () => openPays(u),
        payedit: () => openPayEdit(id),
        paydel: () => payDel(id),
        fillm: () => openRange('all'),
        chip: () => {
          const q = (k) => document.querySelector(`.md input[data-k="${k}"]`),
            i = q(b.dataset.k);
          if (i) i.value = b.dataset.v;
          if (b.dataset.k2) {
            const k2 = q(b.dataset.k2);
            if (k2) k2.value = b.dataset.v2;
          }
        },
        rmanage: () => openBills(),
        badd: () => openBz(0, u),
        bdadd: () => openBdate(0),
        bdmail: () => toggleBdMail(),
        bdedit: () => openBdate(id),
        bddel: () => delBdate(id),
        bedit: () => openBz(id),
        bdel: () => del(BZ, 'Bazar'),
        gadd: () => openBig(),
        gedit: () => openBig(id),
        gdel: () => del(BIG, 'Boro Bazar'),
        uadd: () => openUser(0),
        mstog: () => toggleMealSheet(u),
        uedit: () => openUser(u),
        ublock: () => blockUser(u),
        udel: () => delUser(u),
        uappr: () => {
          const me = cu(),
            x = uf(u);
          if (!me || !x || (me.r !== 'super' && !(me.r === 'manager' && x.r === 'member')))
            return toast(t('perm'));
          x.s = 'active';
          apiMutate('/api/users/' + u + '/approve', { method: 'POST', body: {} });
          log('User approve', x.n, null, 'Status: pending', 'Status: active');
          notify(x.id, 'ok', 'nWel', 'nWelM', {}, 'dash');
          toast(t('saved'));
          draw();
        },
        btab: () => {
          S.btab = b.dataset.v;
          draw();
        },
        slipadd: () => openSlip(),
        sledit: () => openSlip(id),
        sldel: () => {
          const x = SLIPS.find((z) => z.id === id);
          if (!x) return;
          if (locked(S.month)) return toast(t('closedmsg'));
          if (!isAdm() && x.u !== S.user) return toast(t('deny'));
          ask(
            t('delete'),
            t('delconf'),
            () => {
              if (!isAdm() && x.u !== S.user) return toast(t('deny'));
              if (!rl()) return t('rl');
              x.del = true;
              apiMutate('/api/slips/' + id, { method: 'DELETE' });
              log(
                'Slip delete',
                `${x.title || 'Untitled'} · ${uname(x.u)}`,
                null,
                'Image attached',
                'Deleted',
              );
              toast(t('saved'));
            },
            t('delete'),
            1,
          );
          S.modal.dm = 1;
          draw();
        },
        lbo: () => {
          S.lb = id;
          draw();
        },
        lbx2: () => {
          S.lb = 0;
          draw();
        },
        lbd: () => dlSlip(id),
        pick2: () => g('sf').click(),
        wfadd: () => openWifi(),
        wfedit: () => openWifi(id),
        wfdel: () => {
          const x = WIFI.find((z) => z.id === id);
          if (!x || cu().r !== 'super') return;
          ask(
            t('delete'),
            t('wfdelc'),
            () => {
              if (!cu() || cu().r !== 'super') return toast(t('perm'));
              if (!rl()) return t('rl');
              WIFI.splice(WIFI.indexOf(x), 1);
              patchWifiCache();
              apiMutate('/api/wifi/' + id, { method: 'DELETE' });
              log(
                'WiFi delete',
                x.ssid,
                null,
                `Security: ${secL(x.sec)} · Password set`,
                'Deleted',
              );
              wfNotify();
              toast(t('saved'));
            },
            t('delete'),
            1,
          );
        },
        wfeye: () => {
          S.wsh[id] = !S.wsh[id];
          if (S.wsh[id])
            setTimeout(() => {
              if (S.wsh[id]) {
                S.wsh[id] = false;
                if (S.page === 'wifi' && !S.modal) draw();
              }
            }, 30000);
          draw();
        },
        wfcp: async () => {
          const w = WIFI.find((z) => z.id === id);
          if (!w) return;
          const ok = await copyText(b.dataset.k === 'pw' ? w.pw : w.ssid);
          toast(ok ? t('wfcopied') : t('wfnocopy'), ok ? 'ok' : 'info');
        },
        wfdl: () => dlQr(id),
        gomonth: () => {
          setMonth(b.dataset.k);
          go();
        },
        bell: () => {
          S.bell = !S.bell;
          S.um = false;
          draw();
        },
        nread: () => {
          NOTE.filter((n) => n.uid === S.user).forEach((n) => (n.read = true));
          apiMutate('/api/notifications/read-all', { method: 'POST', body: {} });
          draw();
        },
        nclear: () => {
          suppressNotifications(NOTE.filter((n) => n.uid === S.user).map((n) => n.id));
          for (let i = NOTE.length - 1; i >= 0; i--) if (NOTE[i].uid === S.user) NOTE.splice(i, 1);
          draw();
        },
        nopen: () => {
          const n = NOTE.find((z) => z.id === id);
          if (!n) return;
          n.read = true;
          S.bell = false;
          if (!n.pg || (n.pg === 'users' && cu().r === 'member')) {
            draw();
            return;
          }
          S.page = n.pg;
          if (
            n.pg === 'bazar' &&
            (['nBdRem', 'nBDate', 'nBDateD'].includes(n.tk) ||
              /bazar (date|duty)/i.test(n.tk + ' ' + (n.raw || '')))
          )
            S.btab = 'dates';
          if (n.mkey) setMonth(n.mkey);
          go();
        },
        out: () => {
          apiLogout();
          S.user = 0;
          S.um = false;
          S.modal = null;
          S.page = 'dash';
          draw();
        },
        fgt: openForgot,
        pick: () => g('pf').click(),
        prem: () => {
          S.modal.pic = '';
          g('ppv').innerHTML = avBig();
          if (g('premb')) g('premb').disabled = true;
        },
        eye: () => {
          const i = g(b.dataset.t);
          if (!i) return;
          const s = i.type === 'password';
          i.type = s ? 'text' : 'password';
          b.innerHTML = ic(s ? 'eyeoff' : 'eye');
          b.setAttribute('aria-label', s ? 'Hide password' : 'Show password');
        },
        eyem: () => {
          const i = document.querySelector(`.md [data-k="${b.dataset.k}"]`);
          if (!i) return;
          const s = i.type === 'password';
          i.type = s ? 'text' : 'password';
          b.innerHTML = ic(s ? 'eyeoff' : 'eye');
        },
        lrow: () => {
          const l = LOG.find((z) => z.id === id);
          if (!l || !visLog(l)) return;
          if (l.pg === 'users' && cu().r === 'member') return toast(t('perm'));
          S.page = l.pg || 'dash';
          if (l.mk) setMonth(l.mk);
          go();
        },
        pdf: () => dlStmt('pdf'),
        png: () => dlStmt('png'),
        sv: () => {
          S.sv = b.dataset.v;
          draw();
        },
        mailst: () => openMailer('stmt'),
        mailrm: () => openMailer('room'),
        more: () => {
          S.mm = !S.mm;
          S.um = false;
          S.bell = false;
          draw();
        },
        mlx2: () => {
          S.ml = null;
          draw();
        },
        mlall: () => {
          const R = mailRecips(S.ml.kind);
          S.ml.sel = S.ml.sel.length === R.length ? [] : R.map((r) => r.u.id);
          draw();
        },
        mlsend: () => sendMail(b),
        rtab: () => {
          S.rtab = b.dataset.v;
          draw();
        },
        rsv: () => {
          S.rsv = b.dataset.v;
          draw();
        },
        rbadd: () => openBill(0, b.dataset.k),
        rbedit: () => openBill(id),
        rbdel: () => {
          const x = RM.items.find((z) => z.id === id);
          if (!x || !isAdm()) return;
          ask(
            t('delete'),
            t('delconf'),
            () => {
              if (!isAdm()) return toast(t('deny'));
              if (!rl()) return t('rl');
              x.del = true;
              apiMutate('/api/room/bills/' + id, { method: 'DELETE' });
              log('Room bill delete', `${rname(x)} · ${mlabelEn(x.m)}`, null, rdesc(x), 'Deleted');
              toast(t('saved'));
            },
            t('delete'),
            1,
          );
        },
        rpaid: () => openRoomPaid(u),
        rpdf: () => dlRoom('pdf'),
        rpng: () => dlRoom('png'),
        rmall: () => {
          const bs = [...document.querySelectorAll('.md input[data-k^="p"]')];
          const on = bs.some((i) => !i.checked);
          bs.forEach((i) => (i.checked = on));
        },
        budset: openBudget,
        cdset: openCfg,
        qfapply: () => {
          const x = parseFloat(g('qfv').value);
          if (g('qfv').value === '' || isNaN(x) || x < 0 || x > 5 || (x * 4) % 1) {
            g('me').textContent = t('badmeal');
            toast(t('badmeal'), 'err');
            return;
          }
          g('me').textContent = '';
          document
            .querySelectorAll('.md input[data-k^="u"]:not([readonly])')
            .forEach((i) => (i.value = x));
        },
        cpall: () => {
          const v = document.querySelector(`.md [data-k="${b.dataset.k}"]`).value;
          document
            .querySelectorAll('.md [data-k^="u"]:not([readonly])')
            .forEach((i) => (i.value = v));
        },
        mok: () => {
          e.preventDefault();
          mok();
        },
        mx: () => {
          if (S.modal && S.modal._busy) return;
          S.modal = null;
          draw();
        },
        malt: () => S.modal.alt.fn(),
      })[a] || (() => 0)
    )();
  });
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!apiMode) return;
    if (S.modal) mok();
    else if (!S.user) (S.am === 'reg' ? doReg : doLogin)();
  });
  document.addEventListener('input', (e) => {
    if (e.target.dataset.ml) {
      S.ml[e.target.dataset.ml] = e.target.value;
      autoGrow();
      return;
    }
    if (/^c\d+$/.test(e.target.dataset.k || '')) {
      cuTot();
      return;
    }
    if (['ln', 'le', 'lph', 'lad', 'lp', 'lp2'].includes(e.target.id)) aclear();
    if (e.target.id === 'lp' && S.am === 'reg') {
      meter(e.target.value, 'mti', 'mtx');
      return;
    }
    if (e.target.dataset.k === 'np') {
      meter(e.target.value, 'mi2', 'mx2');
      return;
    }
    if (e.target.dataset.gate !== undefined) {
      g('mok').disabled = !['delete', 'ডিলিট'].includes(e.target.value.trim().toLowerCase());
      return;
    }
    if (e.target.dataset.a !== 'q') return;
    S.q[S.page] = e.target.value;
    if (S.page === 'users') S.up = 1;
    if (S.page === 'log') S.lgp = 1;
    clearTimeout(_qT);
    _qT = setTimeout(() => {
      const o = g('lv');
      if (!o) return;
      if (S.page === 'meals') refreshMeals();
      else o.innerHTML = { bazar: bazarBody, users: usersList, log: logList }[S.page]();
    }, 120);
  });
  document.addEventListener('change', (e) => {
    const a = e.target.dataset.a,
      v = e.target.value;
    if (['type', 'split'].includes(e.target.dataset.k) && S.modal && S.modal.after) {
      syncBill();
      return;
    }
    if (a === 'mlsel') {
      const id = +e.target.dataset.u,
        i = S.ml.sel.indexOf(id);
      if (i < 0) S.ml.sel.push(id);
      else S.ml.sel.splice(i, 1);
      draw();
      return;
    }
    if (a === 'rsvs') {
      S.rsv = v;
      draw();
      return;
    }
    if (e.target.id === 'pf') {
      setPic(e.target.files[0]);
      return;
    }
    if (e.target.id === 'sf') {
      setSlip(e.target.files[0]);
      return;
    }
    if (a === 'y' || a === 'mo') {
      S[a] = +v;
      S.pm[S.page] = setMonth(S.y + '-' + pad(S.mo));
      S.msd = 0;
      go();
    } else if (a === 'cm') {
      S.cm = v;
      draw();
    } else if (a === 'svs') {
      S.sv = v;
      draw();
    } else if (a === 'lu' || a === 'la' || a === 'lp') {
      S[a] = v;
      S.lgp = 1;
      if (S.page === 'log') g('lv').innerHTML = logList();
    } else if (a === 'ly' || a === 'lm') {
      S[a] = v;
      S.lgp = 1;
      if (S.page === 'log') draw();
    } else if (a === 'ups') {
      S.ups = +v || 10;
      S.up = 1;
      if (S.page === 'users') g('lv').innerHTML = usersList();
    } else if (a === 'lgps') {
      S.lgps = +v || 10;
      S.lgp = 1;
      if (S.page === 'log') g('lv').innerHTML = logList();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const bzStrip = e.target.closest('.bz-strip');
    if (bzStrip) {
      const D = dim(S.month),
        curD = curBzDay(S.month, D),
        anchor = curD === 'all' ? (S.month === CUR ? TODAY : 1) : curD;
      _bzDrag = {
        el: bzStrip,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        baseYm: S.month,
        baseDay: anchor,
        lastStep: 0,
        active: false,
        pendingGo: false,
      };
      return;
    }
    const strip = e.target.closest('.daystrip');
    if (!strip) return;
    _msDrag = {
      el: strip,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      active: false,
    };
  });
  document.addEventListener('pointermove', (e) => {
    if (_bzDrag && e.pointerId === _bzDrag.id) {
      const dx = e.clientX - _bzDrag.x,
        dy = e.clientY - _bzDrag.y;
      if (!_bzDrag.active) {
        if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy)) return;
        _bzDrag.active = true;
        _bzDrag.el.classList.add('dragging');
        try {
          _bzDrag.el.setPointerCapture(e.pointerId);
        } catch (_) {}
      }
      e.preventDefault();
      const stepW = Math.max(36, (_bzDrag.el.offsetWidth || 280) / 7),
        steps = Math.round(-dx / stepW),
        rem = Math.max(-stepW * 0.65, Math.min(stepW * 0.65, dx + steps * stepW));
      _bzDrag.el.style.transform = `translateX(${rem}px)`;
      if (steps !== _bzDrag.lastStep) {
        const nxt = shiftDate(_bzDrag.baseYm, _bzDrag.baseDay, steps);
        if (nxt.ym >= RET_MIN && nxt.ym <= CUR) {
          _bzDrag.lastStep = steps;
          if (setBzDate(nxt.ym, nxt.day, true)) _bzDrag.pendingGo = true;
        }
      }
      return;
    }
    if (!_msDrag || e.pointerId !== _msDrag.id) return;
    const dx = e.clientX - _msDrag.x;
    const dy = e.clientY - _msDrag.y;
    if (!_msDrag.active) {
      if (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy)) return;
      _msDrag.active = true;
      _msDrag.el.classList.add('dragging');
      try {
        _msDrag.el.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
    _msDrag.dx = Math.max(-160, Math.min(160, dx));
    _msDrag.el.style.transform = `translateX(${_msDrag.dx}px)`;
  });
  const endMsDrag = (e) => {
    if (!_msDrag || e.pointerId !== _msDrag.id) return;
    const d = _msDrag;
    _msDrag = null;
    if (!d.active) return;
    d.el.classList.remove('dragging');
    d.el.style.transform = '';
    _msSuppressClick = true;
    setTimeout(() => {
      _msSuppressClick = false;
    }, 60);
    if (Math.abs(d.dx) >= 20) {
      const D = dim(S.month),
        curD = curMsDay(S.month, D),
        pw = Math.max(32, (d.el.offsetWidth || 280) / 7),
        shift = Math.max(1, Math.min(7, Math.round(Math.abs(d.dx) / pw))),
        dir = d.dx < 0 ? 1 : -1,
        nxt = shiftMsDate(S.month, curD, dir * shift);
      setMsDate(nxt.ym, nxt.day);
    }
  };
  const endBzDrag = (e) => {
    if (!_bzDrag || e.pointerId !== _bzDrag.id) return;
    const d = _bzDrag;
    _bzDrag = null;
    if (!d.active) return;
    d.el.classList.remove('dragging');
    d.el.style.transform = '';
    _bzSuppressClick = true;
    setTimeout(() => {
      _bzSuppressClick = false;
    }, 60);
    if (d.pendingGo) go();
  };
  document.addEventListener('pointerup', endBzDrag);
  document.addEventListener('pointercancel', endBzDrag);
  document.addEventListener('pointerup', endMsDrag);
  document.addEventListener('pointercancel', endMsDrag);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.activeElement && document.activeElement.closest('.bz-strip')) {
      e.preventDefault();
      const D = dim(S.month),
        curD = curBzDay(S.month, D),
        anchor = curD === 'all' ? (S.month === CUR ? TODAY : 1) : curD,
        nxt = shiftDate(S.month, anchor, e.key === 'ArrowLeft' ? -1 : 1);
      setBzDate(nxt.ym, nxt.day);
      return;
    }
    if (e.key === 'Escape' && S.ml) {
      S.ml = null;
      draw();
    } else if (e.key === 'Escape' && S.lb) {
      S.lb = 0;
      draw();
    }
  });
}
