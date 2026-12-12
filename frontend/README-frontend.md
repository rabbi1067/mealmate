# MealMate — Frontend

Static single-page app, no build step and no dependencies to install.
`index.html` is a thin shell; styles live in `css/`, logic in ES modules
under `js/`, the API base in `config.js`, logos in `assets/`. Bilingual
EN/BN, PDF/PNG downloads, WiFi QR, Settlement/Room statements.

## Structure

```
frontend/
  index.html            shell: head, stylesheet links, #root, config + module entry
  config.js             window.MEALMATE_API_BASE (required, '' = setup screen)
  vercel.json           cache/security headers (see Deploy)
  assets/               logo set + favicon
  css/                  cascade layers, loaded in numeric order — do not reorder
    01-tokens.css  02-base.css  03-layout.css  04-components.css
    05-paper-auth.css  06-statement-notifications.css  07-pages.css
    08-wifi-room.css  09-users-overflow.css  10-theme.css  11-responsive.css
    12-polish.css (empty states + mobile header/layout)
  js/
    app/        main.js (bootstrap + renderer), router.js, events.js, navigation.js
    api/        client.js (fetch/JWT refresh), bootstrap.js (data mapping), auth.js
    state/      store.js — S, server collections, settings, id counters, selectors
    domain/     calc.js, room.js, activity.js, notifications.js, month-state.js,
                user-validation.js
    components/ layout.js (shell/header), modal.js, toast.js, bell.js, logo.js,
                icons.js, charts.js, mailer.js, export-doc.js, profile.js,
                footer.js, button.js, auth-feedback.js, room-bill-field.js
    pages/      auth, dashboard, analytics, meal-sheet, payments, bazar,
                bazar-dates, slips, settlement, room, room-statement,
                room-bills, wifi, users, activity-log
    i18n/       translations.js (EN/BN tables), months.js, i18n.js (t/bn)
    core/       calendar.js, format.js, utils.js, render.js, libs.js,
                downloads.js, password.js
```

Architecture notes:

- Explicit ES-module imports/exports throughout; no build step, so module
  files are served as-is. Keep new code in the matching layer (page logic in
  `js/pages/`, shared UI in `js/components/`, pure rules in `js/domain/`).
- `js/state/store.js` is the single shared state. Collections are mutated in
  place by `js/api/bootstrap.js` and never reassigned; id counters live in
  the exported `ids` object.
- Pages/components request a redraw via `draw()` from `js/core/render.js`;
  `js/app/main.js` registers the real renderer. This keeps the import graph
  acyclic (the shell receives the routed page HTML as an argument).
- CSS files are numbered cascade layers: later layers intentionally
  override earlier ones (responsive polish last). Add new rules to the
  matching layer, or append a new numbered layer — never reorder links.

## Run locally

ES modules require HTTP — opening `index.html` via `file://` will not work.
Serve this folder with any static server, e.g.:

```sh
cd mealmate/frontend
python3 -m http.server 8000
# open http://localhost:8000
```

(`npx serve .` works too.) With `MEALMATE_API_BASE` empty in `config.js`
you get the setup screen; set it to your backend (local
`http://localhost:8080` or the Render URL) for the real app.

## API base (required — no demo mode)

| `window.MEALMATE_API_BASE` in `config.js` | Result |
|---|---|
| `''` (unset) | **Setup screen** — clean message to configure the backend URL. No login form, no data. |
| `'https://mealmate-api.onrender.com'` | **Production** — backend JWT login/register/password, data from `GET /api/bootstrap?month=YYYY-MM`, every mutation via the API, then bootstrap is re-fetched so the UI shows server truth. |

**There is no demo mode and no demo data in this project** — no demo
accounts, seeded budget/room/WiFi values, quick sign-in or prefilled
passwords anywhere in the code. The frontend shows database data only
(Supabase PostgreSQL behind the Render backend; the frontend never talks
to Supabase directly and holds no Supabase keys). An empty/absent
collection in the bootstrap response means *empty*. Empty database → KPI
zeros + "No data" states on Dashboard, Analytics, Meal Sheet, Bazar,
Settlement, Room and WiFi. API failure → a clear error state with a
**Retry** button (never fake numbers).

Set the **origin only** (no trailing `/api`). Tokens: access token in memory +
`sessionStorage`, refresh token in `sessionStorage`, rotated via
`POST /api/auth/refresh`; a `401` triggers one refresh and one retry.
Server error messages are shown as toasts. Bootstrap responses are
cached in memory per month: page navigation never refetches (only an
uncached month change or a mutation does), the previous month is
prefetched after login, optional summary probes run in the background,
and requests time out after 25s with a retry-friendly message.

## Logo (user-supplied set, in `assets/`)

Brand: green `#2F4A33`, coral "Mate", tagline "ENGINEER BROTHERS".
**Light file = dark-green text, for light backgrounds; `-dark` file =
cream text, for dark backgrounds** (verified against the artwork).

| File | Used for |
|---|---|
| `assets/mealmate-logo.svg` / `assets/mealmate-logo-dark.svg` | Sidebar, email-composer preview, statement/room paper header (light only — paper is white, incl. PDF/PNG export) |
| `assets/mealmate-logo-stacked.svg` / `assets/mealmate-logo-stacked-dark.svg` | Login / register screen |
| `assets/mealmate-icon.svg` | Mobile header (≤900px, where the sidebar becomes the bottom bar) |
| `assets/favicon.svg` | Favicon (`<link rel="icon" type="image/svg+xml">`) |
| `assets/mealmate-logo.png` / `assets/mealmate-logo-dark.png` | PNG fallback favicon / general use (1600×493) |

Theme switching is pure CSS: both variants render and `.logo-light` /
`.logo-dark` show one — explicit `data-theme` (the app toggle) wins,
otherwise `prefers-color-scheme`, exactly like the theme variables.
Paths are relative (`assets/…`), so Vercel, a local static server and
Docker all work. If an asset is missing, an inline SVG icon fallback is
shown instead of a broken image.

To swap the logo: replace the files in `assets/` keeping the same names
(keep each variant's aspect ratio; CSS sizes by width, height auto) and
redeploy. Assets are cached immutably for 1 year (`vercel.json`), so after a
swap either rename the files or expect returning visitors to keep the
old logo until their cache expires.

## Calendar (automatic, 2-year window)

Current month/year come from the real date in **Asia/Dhaka** — nothing is
hardcoded. In January 2027 the app opens on Jan 2027 everywhere
(Dashboard, Meal Sheet, Bazar, Analytics, Settlement/statement, Room,
month selector; statement titles and PDF/PNG filenames follow the
selected month). The month selector offers only the **current + previous
calendar year** (2-year retention); future and pre-retention months are
disabled/clamped. The bazar-duty reminder uses real "tomorrow"
(cross-month safe) and is created by the backend cron.

## Deploy on Vercel

1. Import the repo in Vercel (or run `vercel` from this folder).
2. **Root Directory:** `mealmate/frontend` (this folder).
3. Framework preset: **Other**. No build command, no output directory change.
4. Before/after first deploy, edit `config.js` and set `MEALMATE_API_BASE`
   to the Render backend URL, then redeploy. `config.js` is served
   `no-cache` (see `vercel.json`), so the change takes effect immediately.
5. On the backend, allow CORS from the Vercel origin.

Cache headers (`vercel.json`): `index.html`/`config.js` are `no-cache`;
`css/` and `js/` are `max-age=0, must-revalidate` (no fingerprinting, so
deploys take effect immediately with cheap 304 revalidation); `assets/`
are immutable for 1 year.

## API contract used

Base `{API}/api`. Auth: `POST /auth/login`, `POST /auth/refresh`,
`POST /auth/register`, `POST /auth/password/forgot`,
`POST /auth/password/reset`, `POST /auth/password/change`.
Data: `GET /bootstrap?month=YYYY-MM` (users incl. `mealSheetEnabled`, meals,
paid, payments, bazar, boroBazar, bazarDates, slips, wifi, room,
notifications, activityLogs, settings) — backend shapes are mapped to the
UI's internal shapes in the API layer at the top of the main script.

Optional server summaries: if the bootstrap response carries `dashboard`,
`analytics` and/or `settlement` objects — or the backend exposes
`GET /api/dashboard|analytics|settlement?month=YYYY-MM` (probed once per
session, 404s ignored) — those values win over client-side math. Accepted
fields (all optional): `totalCost|cost`, `mealRate|rate`,
`totalMeals|meals`, `memberBazar|bazarTotal`, `boroBazar|boroBazarTotal`,
`totalPaid|paid`, and `rows|members|balances` of
`{userId|id, totalMeals|meals, spent|bazar, paid, mealCost|cost, due|balance}`.
Without them, calculations use API-fetched collections only.

Mutations: `PUT /meals/day`, `POST /meals/range`, `POST|PUT|DELETE /bazar`,
`/boro-bazar`, `/bazar-dates`, `/payments`, `/room/bills`,
`PUT /room/payments`, `POST|PUT|DELETE /wifi`, `POST|PUT|DELETE /users`,
`POST /users/{id}/approve|block|unblock`, `PUT /users/{id}/meal-sheet`,
`PUT /settings/email-reminders`, `PUT /settings` (budget/closeDay),
`POST|PUT|DELETE /slips`, `POST /notifications/read-all`.

## Meal sheet toggle

Users panel, per user: **Meal sheet / মিল শিট** ON/OFF switch beside
edit/block/delete, visible and controllable by Super Admin + Manager only
(Manager gets the Users panel for this; add/edit/block/delete/approve stay
Super Admin only). **Only ON users appear in the Meal Sheet roster and meal
calculations.** Default is **OFF for every new user, any role**
(registration, admin-created and the bootstrap Super Admin; a missing
`mealSheetEnabled` from the backend is treated as OFF). Toggling writes an
Activity Log entry (before → after) via
`PUT /api/users/{id}/meal-sheet {enabled}`.

## Activity log visibility

Meal/bazar entries show before → after (list and dashboard recent).
Super Admin sees everything. Manager sees operational modules + own actions,
never super-only settings. **Member sees meal + bazar entries and their own
sign-in/out only** — room, WiFi, users, settlement/payment and settings
entries are hidden from the list, search, filters, counts and dashboard
recent, even their own.

## Toasts

`toast(message, type)` with `success | error | warning | info`
(`ok | err | warn` aliases still work): clean surface, colored accent bar +
icon, close button, auto-dismiss (pauses on hover), stacking (max 4),
light/dark, mobile bottom safe-area.

## Known gaps

- Everything writes through the API, including the Settlement/Room
  statement email composer (`POST /api/statements/email`, Super
  Admin/Manager only) and slips
  (`POST/PUT/DELETE /api/slips`), budget and month close-day
  (`PUT /api/settings`), single-notification read, logout.

Bazar-duty bell/email reminders are the backend's job (daily cron,
Asia/Dhaka); there is no client-side reminder simulation.
