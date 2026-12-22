import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apiMutate,
  applyBootstrap,
  clearApiData,
  clearBootstrapCache,
  hasBootstrap,
  refreshBootstrap,
} from '../js/api/bootstrap.js';
import { clearTokens, setTokens } from '../js/api/client.js';
import { BDATE, MEALS, PAID, RM, SLIPS, SRV, S, WIFI } from '../js/state/store.js';

const USER = {
  id: 1,
  name: 'Member One',
  email: 'member1@test.local',
  role: 'member',
  status: 'active',
  mealSheetEnabled: true,
};

function payload(extra = {}) {
  return {
    month: '2026-11',
    revision: 'rev-1',
    users: [USER],
    currentUser: USER,
    meals: { 1: [2, 0] },
    paid: { 1: 50 },
    payments: [],
    bazar: [],
    boroBazar: [],
    notifications: [],
    activityLogs: [],
    settings: { budget: 12000, closeDay: 1, emailReminders: false },
    settlement: { rows: [] },
    ...extra,
  };
}

const FULL = payload({
  bazarDates: [{ id: 9, userId: 1, fromDay: 1, toDay: 2, note: '' }],
  slips: [{ id: 7, userId: 1, day: 1, title: 'Bazar slip', amount: 10, note: '', hasImage: false }],
  wifi: [{ id: 5, ssid: 'HomeNet', security: 'WPA', password: 'secret' }],
  room: {
    items: [
      {
        id: 3,
        month: '2026-11',
        type: 'rent',
        name: '',
        amount: 100,
        splitMode: 'equal',
        participantIds: [1],
        autoSplit: false,
      },
    ],
    paid: { 1: 20 },
    rows: [{ userId: 1, total: 100, paid: 20, due: 80 }],
  },
});

const DASHBOARD = payload({
  revision: 'rev-2',
  dashboardOnly: true,
  meals: { 1: [3, 1] },
  paid: { 1: 80 },
});

test('dashboard-only bootstrap preserves room, slip, WiFi and bazar-date state', () => {
  S.page = 'dash';
  S.month = '2026-11';
  clearApiData();
  applyBootstrap(FULL);
  assert.equal(BDATE.length, 1);
  assert.equal(SLIPS.length, 1);
  assert.equal(WIFI.length, 1);
  assert.equal(RM.items.length, 1);
  assert.equal(RM.paid['2026-11']['1'], 20);
  assert.equal(SRV.room.rows.length, 1);

  applyBootstrap(DASHBOARD);
  assert.deepEqual(MEALS['2026-11']['1'], [3, 1]);
  assert.equal(PAID['2026-11']['1'], 80);
  // Omitted collections must survive the dashboard-only payload.
  assert.equal(BDATE.length, 1);
  assert.equal(SLIPS.length, 1);
  assert.equal(WIFI.length, 1);
  assert.equal(RM.items.length, 1);
  assert.equal(RM.paid['2026-11']['1'], 20);
  assert.equal(SRV.room.rows.length, 1);
  clearApiData();
});

test('dashboard-only cache is not reused on a data-heavy page', async () => {
  S.page = 'dash';
  S.month = '2026-11';
  clearApiData();
  clearBootstrapCache();
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return Response.json(String(url).includes('dashboardOnly=true') ? DASHBOARD : FULL);
  };
  try {
    await refreshBootstrap('2026-11', true, { dashboardOnly: true, fetchSummaries: false });
    assert.match(urls[0], /dashboardOnly=true/);
    assert.equal(hasBootstrap('2026-11'), true);

    S.page = 'room';
    // Cache-first navigation can paint the dashboard snapshot immediately...
    assert.equal(hasBootstrap('2026-11'), true);
    // ...while refreshBootstrap still fetches a full snapshot for data-heavy pages.
    await refreshBootstrap('2026-11', false, { fetchSummaries: false });
    assert.equal(urls.length, 2);
    assert.doesNotMatch(urls[1], /dashboardOnly/);
    // The full payload replaced the dashboard-only cache and restored room data.
    assert.equal(WIFI.length, 1);
    assert.equal(RM.items.length, 1);
    assert.equal(hasBootstrap('2026-11'), true);
  } finally {
    delete globalThis.fetch;
    clearApiData();
    clearBootstrapCache();
    S.page = 'dash';
    S.user = 0;
  }
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(cond, label = 'condition') {
  for (let i = 0; i < 400; i++) {
    if (cond()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

const resetBootstrapState = () => {
  clearApiData();
  clearBootstrapCache();
  delete globalThis.fetch;
  S.page = 'dash';
  S.month = '2026-11';
  S.user = 0;
  S.modal = null;
  S.apiErr = '';
};

test('an in-flight dashboard-only refresh never satisfies or overwrites a full page request', async () => {
  resetBootstrapState();
  const calls = [];
  let dash = null;
  let full = null;
  const stub = (url) => {
    const u = String(url);
    const d = deferred();
    calls.push({ url: u, ...d });
    if (u.includes('dashboardOnly=true')) dash = d;
    else full = d;
    return d.promise;
  };
  globalThis.fetch = stub;
  try {
    // Dashboard request starts while on the dashboard, then the user navigates
    // to a data-heavy page before it resolves.
    S.page = 'dash';
    const dashReq = refreshBootstrap('2026-11', true, { dashboardOnly: true, fetchSummaries: false });
    await waitFor(() => calls.length === 1, 'dashboard fetch');
    assert.match(calls[0].url, /dashboardOnly=true/);
    assert.equal(hasBootstrap('2026-11'), false);

    S.page = 'room';
    assert.equal(hasBootstrap('2026-11'), false);
    const fullReq = refreshBootstrap('2026-11', false, { fetchSummaries: false });
    await waitFor(() => calls.length === 2, 'full fetch');
    assert.doesNotMatch(calls[1].url, /dashboardOnly/);
    assert.notEqual(fullReq, dashReq);

    // Late dashboard-only response must be ignored (not cached or applied).
    dash.resolve(Response.json(DASHBOARD));
    await dashReq;
    assert.equal(hasBootstrap('2026-11'), false);
    assert.equal(MEALS['2026-11'], undefined);
    assert.equal(WIFI.length, 0);

    full.resolve(Response.json(FULL));
    await fullReq;
    assert.equal(hasBootstrap('2026-11'), true);
    assert.deepEqual(MEALS['2026-11']['1'], [2, 0]);
    assert.equal(WIFI.length, 1);
    assert.equal(RM.items.length, 1);

    // Reverse order: the full snapshot lands first (newer request). A late
    // dashboard-only response must not regress the cache even back on the dash.
    clearApiData();
    clearBootstrapCache();
    S.page = 'dash';
    const dash2 = refreshBootstrap('2026-11', true, { dashboardOnly: true, fetchSummaries: false });
    await waitFor(() => calls.length === 3, 'second dashboard fetch');
    S.page = 'room';
    const full2 = refreshBootstrap('2026-11', false, { fetchSummaries: false });
    await waitFor(() => calls.length === 4, 'second full fetch');
    full.resolve(Response.json({ ...FULL, revision: 'rev-9' }));
    await full2;
    assert.equal(hasBootstrap('2026-11'), true);
    assert.deepEqual(MEALS['2026-11']['1'], [2, 0]);

    S.page = 'dash';
    dash.resolve(Response.json({ ...DASHBOARD, revision: 'rev-10' }));
    await dash2;
    assert.equal(hasBootstrap('2026-11'), true);
    assert.deepEqual(MEALS['2026-11']['1'], [2, 0]);
    assert.equal(PAID['2026-11']['1'], 50);
    assert.equal(WIFI.length, 1);
  } finally {
    resetBootstrapState();
  }
});

test('mutation reconcile uses dashboard-only on the dashboard and respects the page mode', async () => {
  resetBootstrapState();
  S.user = 1;
  setTokens('access', 'refresh');
  const calls = [];
  let boot = [];
  globalThis.fetch = (url, opts) => {
    const u = String(url);
    calls.push({ url: u, method: opts?.method });
    if (u.startsWith('/api/meals')) return Promise.resolve(Response.json({ ok: true }));
    const d = deferred();
    boot.push({ url: u, ...d });
    return d.promise;
  };
  try {
    // 1) A mutation on the dashboard reconciles with a dashboard-only load.
    S.page = 'dash';
    await apiMutate('/api/meals', { method: 'PUT', body: { month: '2026-11' } });
    await waitFor(() => boot.length === 1, 'dashboard reconcile');
    assert.match(boot[0].url, /dashboardOnly=true/);
    boot[0].resolve(Response.json(DASHBOARD));
    await waitFor(() => MEALS['2026-11']?.['1']?.[0] === 3, 'dashboard payload applied');
    assert.deepEqual(MEALS['2026-11']['1'], [3, 1]);
    assert.equal(hasBootstrap('2026-11'), true);
    boot = [];

    // 2) Navigating away before the reconcile runs requests a full payload.
    const second = apiMutate('/api/meals', { method: 'PUT', body: { month: '2026-11' } });
    S.page = 'room';
    await second;
    await waitFor(() => boot.length === 1, 'full reconcile');
    assert.doesNotMatch(boot[0].url, /dashboardOnly/);
    boot[0].resolve(Response.json({ ...FULL, revision: 'rev-3' }));
    await waitFor(() => WIFI.length === 1, 'full payload applied');
    assert.equal(hasBootstrap('2026-11'), true);
    assert.deepEqual(MEALS['2026-11']['1'], [2, 0]);
    boot = [];

    // 3) Navigating away while the dashboard-only reconcile is in flight discards it.
    S.page = 'dash';
    await apiMutate('/api/meals', { method: 'PUT', body: { month: '2026-11' } });
    await waitFor(() => boot.length === 1, 'in-flight dashboard reconcile');
    assert.match(boot[0].url, /dashboardOnly=true/);
    S.page = 'room';
    boot[0].resolve(Response.json({ ...DASHBOARD, revision: 'rev-4', meals: { 1: [9, 9] }, paid: { 1: 999 } }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(MEALS['2026-11']['1'], [2, 0]);
    assert.equal(PAID['2026-11']['1'], 50);
    assert.equal(WIFI.length, 1);
    assert.equal(hasBootstrap('2026-11'), false);
  } finally {
    clearTokens();
    resetBootstrapState();
  }
});
