import assert from 'node:assert/strict';
import test from 'node:test';
import { CUR } from '../js/core/calendar.js';
import { head, mcV, mobileNavV, shell, sidebarV } from '../js/components/layout.js';
import { CFG, S, U } from '../js/state/store.js';

function reset() {
  S.lang = 'en';
  S.theme = 'light';
  S.sbMin = false;
  S.mm = false;
  S.page = 'dash';
  S.month = CUR;
  S.y = +CUR.slice(0, 4);
  S.mo = +CUR.slice(5);
  S.user = 1;
  S.loading = false;
  S.um = false;
  S.bell = false;
  S.q = {};
  CFG.closeDay = 1;
  U.splice(
    0,
    U.length,
    { id: 1, n: 'Admin Member', r: 'super', s: 'active', ms: true, e: 'admin@example.test', hp: false, pv: 0 },
  );
}

test('shell is composed from the same region markup that renderApp patches', () => {
  reset();
  const pageHtml = '<section id="dash-page">dash</section>';
  assert.equal(shell(pageHtml), `<div class="app ">${sidebarV()}${mobileNavV()}<main>${head()}<div class="mc">${mcV(pageHtml)}</div></main></div>`);
  assert.match(sidebarV(), /class="nv  on" data-a="nav" data-p="dash"/);
  assert.equal(mobileNavV(), '');
  assert.match(mcV(pageHtml), /<section id="dash-page">dash<\/section>/);
});

test('sidebar active item and mobile sheet follow page state', () => {
  reset();
  S.page = 'room';
  const side = sidebarV();
  assert.match(side, /class="nv mx on" data-a="nav" data-p="room"/);
  const active = [...side.matchAll(/class="nv[^"]*\bon\b[^"]*" data-a="nav" data-p="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(active, ['room'], 'only the current page is highlighted');
  S.mm = true;
  const mm = mobileNavV();
  assert.match(mm, /^<div class="mm">/);
  assert.match(mm, /class="mmi on" data-a="nav" data-p="room"/);
  assert.match(mm, /data-p="users"/);
});

test('loading state replaces page content with the skeleton', () => {
  reset();
  S.loading = true;
  const html = mcV('<section id="page">content</section>');
  assert.doesNotMatch(html, /id="page"/);
  assert.match(html, /class="skel"/);
  assert.doesNotMatch(sidebarV(), /skel/);
});
