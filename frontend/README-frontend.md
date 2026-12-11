# MealMate — Frontend

Static single-page app: `index.html` (UI + logic) + `config.js` (API base) +
`assets/` (logo set). No build step, no dependencies to install. Bilingual EN/BN,
PDF/PNG downloads, WiFi QR, Settlement/Room statements.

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
Server error messages are shown as toasts.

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
redeploy. Assets are cached 1 day (`vercel.json`), so a hard refresh may
be needed after a swap.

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

Local check: serve the folder with any static server, e.g.
`npx serve .` — set `MEALMATE_API_BASE` in `config.js` to your backend
(local `http://localhost:8080` or the Render URL); empty shows the setup screen.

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

- Statement/Room email composer: no backend send endpoint yet, so the UI
  says email sending is not available and suggests downloading the PDF to
  share manually. Nothing is faked or queued locally. (The bazar-reminder
  email toggle **is** wired; the backend cron sends that mail.)
- Everything else writes through the API: slips
  (`POST/PUT/DELETE /api/slips`), budget and month close-day
  (`PUT /api/settings`), single-notification read, logout.

Bazar-duty bell/email reminders are the backend's job (daily cron,
Asia/Dhaka); there is no client-side reminder simulation.
