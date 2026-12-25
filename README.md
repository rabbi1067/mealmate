# MealMate

A mess-management web app for shared houses: daily meals, bazar (grocery) duty and
expenses, monthly settlement, room bills, WiFi info, notifications and a full
audit log — bilingual (English / বাংলা).

**Stack:** static frontend on **Vercel** · **Spring Boot 3.5 / Java 21** backend
(Docker) on **Render** · **Supabase** (PostgreSQL) · JWT auth · SMTP email
via app password.

---

## Architecture

```
┌────────────────────────┐        HTTPS / JSON (JWT Bearer)
│  Browser               │ ───────────────────────────────────┐
│                        │                                    │
│  MealMate frontend     │                                    ▼
│  index.html + config.js│                       ┌────────────────────────┐
│  (static, Vercel CDN)  │                       │  Spring Boot backend   │
└────────────────────────┘                       │  (Docker, Render)      │
        ▲                                        │                        │
        │ window.MEALMATE_API_BASE               │  • REST API /api/**    │
        │ (set in frontend/config.js)            │  • JWT + BCrypt        │
                                                 │  • Rate limiting       │
                                                 │  • Reminder + retention│
                                                 │    scheduled jobs      │
                                                 └───────────┬────────────┘
                                                             │ JDBC (TLS)
                                                             ▼
                                                 ┌────────────────────────┐
                                                 │  Supabase PostgreSQL   │
                                                 │  (transaction pooler,  │
                                                 │   port 6543, TLS)      │
                                                 └────────────────────────┘

Optional: backend ──SMTP (app password)──► Gmail / custom domain mail
          (bazar-reminder email, Super-Admin toggle, default OFF)
```

The frontend is a single static page; it talks to the backend purely over the
REST API. The API base URL is the only deployment-specific frontend setting
(`window.MEALMATE_API_BASE` in `frontend/config.js`) and it is **required**:
without it the app shows a setup screen. There is **no demo mode and no demo
data anywhere in this project** — no demo accounts, budget, room rates or WiFi
passwords in the code. Every screen shows database data only; an empty
database shows zeros/empty states. The frontend never talks to Supabase
directly and never sees Supabase keys — only the backend connects to the
database.

## Repository layout

```
mealmate/
├── frontend/            # Static site → Vercel (root directory = frontend/)
│   ├── index.html       #   The whole UI (bilingual EN/BN)
│   └── config.js        #   window.MEALMATE_API_BASE — set per environment
├── backend/             # Spring Boot 3.5, Java 21 → Render (Docker)
│   ├── pom.xml
│   └── src/main/java/…  #   API, security, jobs (reminder, retention)
├── Dockerfile           # ROOT Dockerfile Render builds (backend/ sources)
├── settings.xml         # Maven Central mirror (no secrets; anti-429 on Render)
├── docker-compose.yml   # Local stack: PostgreSQL + backend + frontend (nginx)
├── render.yaml          # Render Blueprint for the backend service
├── .env.example         # Every environment variable, with placeholders
└── README.md            # This file
```

## Features

- **Roles** — Super Admin, Manager, Member, with role-based permissions throughout.
- **Meals** — daily meal sheet (breakfast/lunch/dinner), add/edit for any member
  with apply-all; every change is audit-logged with before/after values.
- **Meal-sheet toggle** — per-user “Add to meal sheet” ON/OFF (Super Admin/Manager);
  **default OFF for every new user** (any role); only ON users appear in the
  Meal Sheet and meal calculations.
- **Bazar** — grocery expenses per member, plus **Bazar Date** duty ranges
  (e.g. one member 1–7, changed to 10–20); only Super Admin/Manager can add/edit/delete
  duty ranges, Members are view-only; all changes are logged.
- **Bazar reminder** — automatic in-app bell notification **1 day before** a
  member's bazar duty starts. Optional email reminder behind a Super-Admin-only
  ON/OFF toggle, **default OFF** (see [Email](#email--keeping-it-out-of-spam)).
- **Settlement** — monthly meal rate, per-member cost, payments and balances.
- **Room bills & WiFi** — shared room expenses; WiFi credentials with QR code
  for scan-to-join.
- **Activity Log** — every meal/bazar add/edit/delete by any role, with
  before/after. Visibility is scoped: Members see meal + bazar logs and their
  own actions only; sensitive entries (e.g. Super Admin room/settlement edits)
  are hidden from Members.
- **Auth** — JWT access + refresh tokens, BCrypt password hashing, login rate
  limiting, fast login.
- **Data retention** — the database retains financial history and its audit trail.
- **Bilingual UI** — English and বাংলা.

---

## Run locally

**Prerequisite:** Docker (with Compose).

```bash
cp .env.example .env        # optional — sensible local defaults exist
docker compose up --build
```

| Service  | URL                            |
|----------|--------------------------------|
| Frontend | http://localhost:5173          |
| Backend  | http://localhost:8080          |
| Health   | http://localhost:8080/actuator/health |
| Postgres | localhost:5432 (db `postgres`) |

> **Frontend API base:** for local use, `frontend/config.js` must contain
> `window.MEALMATE_API_BASE = "http://localhost:8080";`
> The browser calls the backend directly, so use `localhost`, not the Docker
> service name. Remember to change it back to the Render URL before deploying
> the frontend (or keep the production value committed and edit only locally).

**First login** — the database starts empty. Set `ADMIN_NAME`, `ADMIN_EMAIL`
and `ADMIN_PASSWORD` in `.env` before the first `docker compose up`; the
backend creates that one Super Admin (meal sheet OFF) and nothing else.
Then log in, create the other users from the Users panel, and remove
`ADMIN_PASSWORD` from `.env`.

Stop with `docker compose down` (add `-v` to also wipe the Postgres volume).

---

## Deploy

Order matters: database → backend → frontend → wire CORS/API base → redeploy.

### 1. Supabase database (PostgreSQL)

1. Create a free project at [supabase.com](https://supabase.com) (pick a region
   close to your users / Render Singapore, e.g. Southeast Asia). Save the
   **database password** you set — you need it below.
2. In the Supabase Dashboard go to **Project Settings → Database →
   Connection string** and choose **Transaction pooler** (port **6543**). It
   looks like:

   ```
   postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-[region].pooler.supabase.com:6543/postgres
   ```

   Replace `[YOUR-PASSWORD]` with your database password (URL-encode special
   characters, e.g. `@` → `%40`). This whole string becomes `DATABASE_URL`
   on Render. The backend adds `sslmode=require` and `prepareThreshold=0`
   automatically (the pooler is PgBouncer in transaction mode, which does
   not support server-side prepared statements).
3. Alternatives, if you prefer discrete fields: pooler =
   `DB_HOST=aws-0-[region].pooler.supabase.com`, `DB_PORT=6543`,
   `DB_NAME=postgres`, `DB_USERNAME=postgres.[ref]`; direct =
   `DB_HOST=db.[ref].supabase.co`, `DB_PORT=5432`, `DB_USERNAME=postgres`.
   The **session pooler** (same pooler host, port 5432) also works and is
   the fallback if Flyway migrations ever misbehave through the transaction
   pooler. Flyway creates the schema automatically on first backend start —
   no SQL to run by hand.
4. **Free-tier pausing:** Supabase free projects pause after about a week of
   inactivity. If the app suddenly cannot connect, open the Supabase
   Dashboard and click **Restore / Unpause** on the project; data is kept.
5. **Security:** do **not** put Supabase `anon`/`service_role` keys in the
   frontend or anywhere in this repo — they are not needed. The backend
   connects as the `postgres` role over TLS and enforces all auth/roles in
   the API, so Row Level Security policies are not required for this app.

### 2. Backend on Render

**Option A — Blueprint (recommended):** Render Dashboard → **New → Blueprint** →
connect this repository. Render reads [`render.yaml`](render.yaml), builds the root
`Dockerfile`, and prompts for each secret (`sync: false` values).

**Option B — manual:** New → **Web Service** → connect repo → Runtime: **Docker**,
Dockerfile path `./Dockerfile`, Docker context `.` (project root), plan **Free**,
region **Singapore**, health check path `/actuator/health`, then add the env vars
from the table below.

Either way:

> **⚠️ Secrets never go to GitHub.** Every API key, password and token is set
> ONLY in the Render Dashboard (Environment tab) or via the blueprint prompts
> (`sync: false` in `render.yaml`). The committed `application.yml` contains
> only `${ENV}` placeholders, `.env` and local Spring overrides
> (`application-local.yml`, `application-secret*.yml`, `application-prod.yml`)
> are git-ignored, and the Docker image contains no credentials. If a secret
> is ever pushed by mistake, treat it as compromised and **rotate it
> immediately** (new DB password / JWT secret / app password) — deleting the
> commit is not enough.

- Set every required env var (see table). `JWT_SECRET` must be a real generated
  secret; `DATABASE_URL` = the Supabase pooler connection string from step 1;
  set `ADMIN_NAME/ADMIN_EMAIL/ADMIN_PASSWORD` for the first-run Super Admin.
- `FRONTEND_ORIGIN` can be a placeholder for now — you'll set the real Vercel
  domain in step 4.
- Deploy and wait for the health check to pass, then verify:
  `https://<your-service>.onrender.com/actuator/health` → `{"status":"UP"}`.

### 3. Frontend on Vercel

1. Vercel Dashboard → **Add New → Project** → import this repository.
2. Set **Root Directory** to `frontend/`. Framework preset: **Other** (static —
   no build command, no output directory override).
3. Before (or right after) the first deploy, edit `frontend/config.js`:

   ```js
   window.MEALMATE_API_BASE = "https://<your-service>.onrender.com";
   ```

   Commit and push; Vercel redeploys automatically.
4. Note your production domain, e.g. `https://mealmate.vercel.app`.

### 4. Wire them together

1. On Render, set `FRONTEND_ORIGIN` to the exact Vercel origin
   (`https://mealmate.vercel.app` — scheme + host, **no trailing slash**, no path).
   Saving env vars triggers a backend redeploy.
2. Confirm `frontend/config.js` points at the Render URL and redeploy Vercel
   if you changed it.
3. Open the Vercel URL, register/login, and check the browser console is free
   of CORS errors.

> Using a custom domain later? Update `FRONTEND_ORIGIN` to the new origin and
> redeploy the backend. Only one origin is allowed — that's intentional.

---

## Environment variables

All variables are documented with placeholders in [`.env.example`](.env.example).
Secrets live **only** in env vars (Render dashboard / local `.env`) — never in git.

| Variable | Required | Default / example | Notes |
|---|---|---|---|
| `PORT` | Render sets it | `8080` | Backend listen port. Render injects it; don't hardcode in prod. |
| `DATABASE_URL` | ✅ (or DB_*) | `postgresql://postgres.[ref]:…@aws-0-[region].pooler.supabase.com:6543/postgres` | Supabase connection string (transaction pooler). Takes precedence over `DB_*`. |
| `DB_HOST` | alt. | `aws-0-[region].pooler.supabase.com` | Pooler host, or `db.[ref].supabase.co` for direct. |
| `DB_PORT` | alt. | `6543` | 6543 = transaction pooler, 5432 = direct/session pooler. |
| `DB_NAME` | alt. | `postgres` | Supabase database name. |
| `DB_USERNAME` | alt. | `postgres.[ref]` | Pooler user includes the project ref; direct user is `postgres`. |
| `DB_PASSWORD` | alt. | — | Supabase database password. Secret. |
| `DB_SSLMODE` | | `require` | TLS to the database. `disable` only for local Docker Postgres. |
| `JWT_SECRET` | ✅ | — | Signing secret. Generate: `openssl rand -base64 48`. Backend **fails fast** if missing/too short. |
| `JWT_ACCESS_MINUTES` | | `30` | Access-token lifetime. |
| `JWT_REFRESH_DAYS` | | `14` | Refresh-token lifetime. |
| `FRONTEND_ORIGIN` | ✅ | `https://mealmate.vercel.app` | Exact CORS origin, no trailing slash. Local: `http://localhost:5173`. |
| `ADMIN_NAME` | first run | — | Initial Super Admin name (bootstrap, only if DB has no users). |
| `ADMIN_EMAIL` | first run | — | Initial Super Admin email. |
| `ADMIN_PASSWORD` | first run | — | Initial Super Admin password (8+ chars, letter+number). Secret; remove after first login. |
| `MAIL_LOGO_URL` | | — | Hosted logo URL for reminder emails (optional; text branding otherwise). |
| `MAIL_HOST` | | `smtp.gmail.com` | SMTP host (optional email reminder). |
| `MAIL_PORT` | | `587` | SMTP port (STARTTLS). Port `465` needs `MAIL_SSL_ENABLE=true`, `MAIL_STARTTLS_ENABLE=false`. |
| `MAIL_USERNAME` | | — | SMTP username / sending address. Empty disables email. |
| `MAIL_PASSWORD` | | — | Gmail **app password** (see below). Secret. Spaces pasted inside a Gmail app password are stripped automatically. |
| `RESEND_API_KEY` + `MAIL_FROM` | | — | **Preferred on Render.** HTTPS email through Resend; used when **both** are set. `MAIL_FROM` must be a sender verified in Resend (e.g. `MealMate <statements@yourdomain>`). Partial values fall back to SMTP. |
| `TZ` | | `Asia/Dhaka` | Timezone for dates, reminders, retention job. |

### Gmail app password (for `MAIL_PASSWORD`)

1. Enable **2-Step Verification** on the Google account.
2. Google Account → **Security → App passwords** → create one for "MealMate".
3. Use the generated 16-character password as `MAIL_PASSWORD` and the Gmail
   address as `MAIL_USERNAME`. That one mailbox sends everything (shown to
   recipients as **MealMate**) — there is no separate from-address to set.
   Never use the account's real password. Spaces copied with the app password
   are stripped automatically; hosting providers that block outbound SMTP
   (ports 25/465/587) require the HTTPS transport below instead.
4. **If SMTP is blocked by the host (e.g. Render):** create a
   [Resend](https://resend.com) API key, verify a sending domain/address, and
   set **both** `RESEND_API_KEY` and `MAIL_FROM`. The app then sends over
   HTTPS (`https://api.resend.com/emails`), which is not affected by SMTP
   port blocks. The startup log prints the active transport
   (`Email transport: Resend HTTPS` or `Email transport: SMTP host:port`) and
   failures log a sanitized root cause without addresses or secrets.
   Statement email checks SMTP reachability first: when outbound SMTP is
   blocked, the send button shows an immediate 503 error telling the admin to
   set `RESEND_API_KEY` + `MAIL_FROM`, instead of accepting the request and
   failing later in the Activity Log.

## Email — keeping it out of spam

When an admin approves a pending account, the user automatically gets a
confirmation email ("Your MealMate account is approved") with a sign-in link.
It is sent in the background — if mail is not configured or sending fails,
the approval still succeeds and the outcome is written to the Activity Log.

Settlement and Room statements can be emailed to selected members from the
statement page (Super Admin and Manager). Summaries are computed from the
database; every mail sent (approval, statement, room, reminder) is recorded
in the Activity Log with sender, recipient and outcome.

Bazar duty dates **carry forward automatically**: if nobody changes them,
the same ranges repeat next month and next year (December 1–7 becomes
January 1–7), clamped to shorter months. Editing a month makes that month
explicit (past months unchanged); deleting all duties in a month keeps it
empty. Reminders work off the effective (inherited) duties.

The bazar-reminder email is **optional and OFF by default** (Super Admin toggle
in Settings); the in-app bell notification always works without email.

- **Gmail + app password** is fine for a small mess: mail is sent through
  Google's authenticated servers, so SPF/DKIM pass for `gmail.com`. Limits:
  ~500 recipients/day, the From address must be the Gmail address, and you
  can't set your own domain's reputation.
- **Custom domain (recommended if email becomes important):** send from your
  own domain via a proper provider (or Google Workspace) and publish DNS
  records so receivers can authenticate you:
  - **SPF** — TXT record listing the servers allowed to send for your domain.
  - **DKIM** — cryptographic signature; publish the provider's public key in DNS
    and enable signing.
  - **DMARC** — TXT policy at `_dmarc.yourdomain` (start with `p=none` to
    monitor, then tighten to `quarantine`/`reject`).
- The app already sends with From name **MealMate**, Reply-To set to the same
  mailbox, and a plain-text + HTML version of every mail. Authenticated
  Gmail SMTP normally lands in the inbox, but no sender can guarantee it —
  if mail ever lands in spam, mark it "Not spam" once and consider the
  custom-domain route above.

## Data retention policy

The database retains financial records and their audit trail for historical
corrections. The scheduled job removes notifications older than January 1 of
the previous year and expired authentication records.

## Security notes

- **Secrets only in env vars** — `JWT_SECRET`, `DB_PASSWORD`, `MAIL_PASSWORD`
  are set on Render / in a local `.env` (git-ignored). Nothing secret is committed.
- **JWT** — short-lived access tokens (`JWT_ACCESS_MINUTES`) + rotating refresh
  tokens (`JWT_REFRESH_DAYS`); refresh tokens are revoked on logout/password
  change. Rotating `JWT_SECRET` invalidates all existing tokens (everyone logs
  in again) — that's the emergency lever if a secret ever leaks.
- **Passwords** — hashed with **BCrypt**; never stored or logged in plain text.
- **Rate limiting** — login and sensitive endpoints are rate-limited to blunt
  brute-force attempts; validation is enforced on all inputs server-side.
- **CORS** — locked to the single `FRONTEND_ORIGIN`; no wildcard origins.
- **Authorization** — role checks (Super Admin / Manager / Member) are enforced
  on the backend for every endpoint, including Activity Log visibility scoping;
  the frontend hiding a button is never the only protection.
- **Transport** — HTTPS everywhere (Vercel + Render), TLS to Supabase
  (`sslmode=require`).
- **No demo data** — this project ships zero demo accounts/data; the only
  first user is the `ADMIN_*` bootstrap Super Admin. Supabase
  `anon`/`service_role` keys are never used or exposed.

## API overview

Base URL = `window.MEALMATE_API_BASE`. All endpoints except auth/health require
`Authorization: Bearer <access-token>`. JSON in/out.

| Area | Base path | Purpose |
|---|---|---|
| Auth | `/api/auth` | Register, login, refresh, logout, change password |
| Users | `/api/users` | User list/admin, roles, meal-sheet ON/OFF toggle |
| Meals | `/api/meals` | Daily meal sheet, add/edit/delete, apply-all |
| Bazar | `/api/bazar` | Bazar expenses CRUD |
| Bazar dates | `/api/bazar-dates` | Bazar duty date ranges (admin write, member read) |
| Payments | `/api/payments` | Member payments toward settlement |
| Room | `/api/room` | Room bills / shared expenses |
| WiFi | `/api/wifi` | WiFi credentials + QR payload |
| Notifications | `/api/notifications` | In-app bell notifications (incl. bazar reminder) |
| Activity logs | `/api/activity-logs` | Audit log with before/after, role-scoped visibility |
| Settings | `/api/settings` | App settings (e.g. email-reminder toggle, Super Admin) |
| Bootstrap | `/api/bootstrap` | Initial app state for the frontend in one call |
| Health | `/actuator/health` | Render health check (no auth) |

## Troubleshooting

**CORS errors in the browser console**
`FRONTEND_ORIGIN` on Render must exactly match the site origin —
`https://mealmate.vercel.app`, no trailing slash, no path, correct scheme.
Preview deployments have different origins and will be blocked by design;
test against the production domain (or temporarily point `FRONTEND_ORIGIN`
at the preview origin). Redeploy/restart the backend after changing it.

**Database connection fails / SSL errors**
If Render logs show Flyway failing with PostgreSQL SQLSTATE `08006` and
`Remote host terminated the handshake`, Spring Boot cannot start and the
public ping can return `502` or time out. Flyway retries the connection twice.
For a persistent failure, check that the Supabase project is running and
that any database network restrictions allow the Render service's outbound IPs.
In the same project's **Connect → Session pooler**, copy the URI (port **5432**),
fill in the URL-encoded database password, and save it as Render's `DATABASE_URL`.
Keep `DB_SSLMODE=require`. After redeploying, verify `/actuator/health` and
`/api/ping` return HTTP 200 before testing login.

**Backend is slow on first request (Render free tier cold start)**
Free Render services spin down after ~15 minutes without traffic; the first
request then waits for the container + JVM to wake (often 30–60 s). A long
login right after idle is this cold start, not a bug in the login code; even
warm logins take a few seconds on the free CPU because BCrypt hashing and
cross-region Supabase round-trips are the floor, so the client waits up to
75 s and retries one transient gateway error instead of aborting a login in
flight. No code change removes the cold start on the free plan; upgrading the
Render plan removes spin-down, and placing Render and Supabase in the same
region removes the cross-region round-trip cost. Mitigation (best-effort, no
guarantee): point a free external cron/uptime pinger (e.g. cron-job.org,
UptimeRobot) at
`GET https://<your-backend>.onrender.com/api/health` every ~10 minutes — that
endpoint is deliberately cheap (no database query) and keeps the instance
awake. Note the free plan's monthly instance hours: keeping one service awake
24/7 can exhaust them before month-end, after which it sleeps until the next
month. Supabase free projects also pause after about a week with no database
activity (Dashboard → Restore); regular app use or the health ping alone does
not touch the database, so log in / open the app occasionally, or accept the
one-click restore.

**Backend exits immediately at startup**
Almost always `JWT_SECRET` missing/too short (fail-fast by design) or a bad DB
config. Check Render → service → **Logs**. Generate a secret with
`openssl rand -base64 48` and set it in the environment; verify `DB_*` values.

**Login works locally but not in production (or vice versa)**
`frontend/config.js` points at the wrong API base (empty = setup screen), or
the production DB has no users yet — set `ADMIN_NAME/ADMIN_EMAIL/ADMIN_PASSWORD`
on Render for the first-run Super Admin, redeploy, log in, then remove
`ADMIN_PASSWORD`.

**Reminder email not arriving**
Check the Super-Admin email toggle is ON, `MAIL_USERNAME`/`MAIL_PASSWORD`
(app password, not account password) are set, and look in spam. See
[Email — keeping it out of spam](#email--keeping-it-out-of-spam).

---

*MealMate — meals, bazar and settlement for shared houses, without the spreadsheet.*


## Production data rule (no demo data)

The frontend requires `window.MEALMATE_API_BASE` (the Render backend URL) and
shows **database data only** — dashboard, analytics, settlement, room, meal
sheet and bazar all come from the backend API (Supabase PostgreSQL behind
it), with calculations done server-side. An empty database shows
zeros/empty states; an unconfigured API base shows a setup screen; an API
failure shows an error with Retry. There is no demo mode, no demo accounts
and no seeded data anywhere in the shipped code.

## Calendar

Month/year follow the real calendar automatically (Asia/Dhaka) on frontend
and backend — no hardcoded month. In January 2027 the app shows Jan 2027
everywhere; month options cover the supported calendar from 2000 through the current month.

## Logo

Brand assets live in `frontend/assets/` (horizontal light/dark, stacked
light/dark, icon, favicon, PNG) — green `#2F4A33`, coral, tagline
"ENGINEER BROTHERS". Sidebar/login switch light/dark variants with the theme;
favicon uses `assets/favicon.svg`. To swap: replace the files in
`frontend/assets/` keeping the same names and redeploy.
