# MealMate Backend

Spring Boot 3.5 · Java 21 · Maven · Supabase PostgreSQL (Flyway) · Spring Security + JWT (manual HS256) · BCrypt.
Frontend is a separate folder (Vercel); this service deploys on Render via the Dockerfile.

## Run

```bash
# Local, no PostgreSQL needed (H2 PostgreSQL-mode, empty DB, no demo data). First run: set ADMIN_* so a
# Super Admin is bootstrapped, then sign in with ADMIN_EMAIL/ADMIN_PASSWORD:
ADMIN_NAME=Admin ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='AdminPass123' \
  mvn spring-boot:run -Dspring-boot.run.profiles=dev

# Tests (H2 PostgreSQL-mode; test-only fixtures + empty-DB bootstrap contexts):
mvn test

# Production (Supabase PostgreSQL): set env from .env.example (DATABASE_URL =
# Supabase transaction-pooler connection string), then
SPRING_PROFILES_ACTIVE=prod java -jar target/mealmate-backend-1.0.0.jar
# or: docker build -t mealmate-backend . && docker run --env-file .env -p 8080:8080 mealmate-backend
```

No Maven wrapper is bundled — a local Maven 3.9+ is required; the Docker build uses the
`maven:3.9-eclipse-temurin-21` image, so Render needs no local Maven.

## Environment

| Var | Purpose |
|---|---|
| `PORT` | HTTP port (Render sets it) |
| `DATABASE_URL` | Supabase connection string `postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres` (transaction pooler) or direct `db.[ref].supabase.co:5432`. Backend adds `sslmode=require` + `prepareThreshold=0` (PgBouncer-safe). Takes precedence over `DB_HOST/DB_PORT/DB_NAME/DB_USERNAME/DB_PASSWORD` (+`DB_SSLMODE`). **Required in prod** (one of the two) — app refuses to start unconfigured |
| `JWT_SECRET` | **Required in prod**, random 32+ chars; app refuses to start if weak/missing |
| `FRONTEND_ORIGIN` | CORS allow-list, comma-separated (your Vercel URL) |
| `MAIL_HOST/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD` | SMTP (Gmail app password). Sender is always `MAIL_USERNAME`, shown as "MealMate" — no separate from-address. Used for password reset, account-approval confirmation, and optional bazar reminders |
| `MAIL_LOGO_URL` | Optional hosted logo image URL for branded email (MealMate / ENGINEER BROTHERS, green `#2F4A33` + coral). Empty/invalid = text branding, no broken image |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First-run bootstrap: if the DB has **no users** and all three are set, creates the initial Super Admin (BCrypt, `mealSheetEnabled=false`). Password needs 8+ chars with a letter and a number; a weak/invalid trio is logged and skipped (app still starts). Idempotent — once any user exists these never create/overwrite/reset anyone. Remove `ADMIN_PASSWORD` after first login |

Profiles: `prod` = Supabase PostgreSQL + Flyway migrations (Hibernate DDL off).
`dev`/test = H2 (PostgreSQL mode), Flyway off, schema from JPA (`create-drop`).
There is no demo seed and no demo data in this project at all; tests create
their own generic fixtures in test code only. An empty DB returns
zeros/empty lists; the only first user is the `ADMIN_*` bootstrap admin.
Supabase notes: transaction pooler = port 6543 (user `postgres.[ref]`);
session pooler = same host port 5432 (fallback if Flyway ever needs it);
free projects pause after ~a week idle — unpause in the Supabase Dashboard.
No Supabase anon/service_role keys are used; the backend connects as
`postgres` over TLS and enforces auth in the API (RLS not required).

## API (base `/api`, JSON, `Authorization: Bearer <accessToken>`)

Errors are always `{ "error": { "code": "...", "message": "...", "fields": {...} } }`.
Rate limits per IP: login/register/forgot/reset 10/min each, API 300/min (429 + `Retry-After`).

- **Auth** `POST /auth/register` (pending) · `/auth/login` → `{accessToken,refreshToken,tokenType,expiresIn,user}`
  (access 15 min, refresh 7 days, hashed in DB, rotated on `/auth/refresh`, revoked on `/auth/logout`)
  · `/auth/password/change` · `/auth/password/forgot` · `/auth/password/reset` (6-digit code, hashed, 15 min)
  Auth error codes: login wrong email/password → `401 INVALID_CREDENTIALS` (credentials checked
  first), pending → `403 ACCOUNT_PENDING`, blocked → `403 ACCOUNT_BLOCKED`; forgot with an
  unregistered email → `404 EMAIL_NOT_FOUND`, registered → `200 {code:"RESET_CODE_SENT"}`;
  register → `200 {status:"pending", user, message}`.
- **Users** `GET /users` · `POST /users` (super; `password` required — no default password) · `PUT /users/{id}` · `DELETE /users/{id}` (super, soft)
  · `POST /users/{id}/approve|block|unblock` (super) · `PUT /users/{id}/meal-sheet {enabled}` (super+manager)
- **Meals** `GET /meals?month=YYYY-MM` · `PUT /meals/day {month,day,entries:[{userId,value}],reason?}`
  · `POST /meals/range {month,fromDay,toDay,value,userIds[]|all:true,reason?}` — members may edit
  everyone's meals incl. apply-all; values 0–5 step 0.25; closed month = admin/manager + reason.
  **Meal-sheet gate:** any add/edit/delete for a `mealSheetEnabled=false` user is rejected with
  `403 {error:{code:"MEAL_SHEET_DISABLED"}}` and the whole request writes nothing (toggle them ON
  first). `all:true` targets only meal-sheet-ON users, so OFF users never block apply-all.
- **Bazar** `GET/POST /bazar`, `PUT/DELETE /bazar/{id}` (member own only) ·
  `/boro-bazar` CRUD (admin write) · `/bazar-dates` CRUD (admin write, member view, overlap → 409) ·
  `/slips` CRUD (image data URL optional, ~2 MB max)
- **Money** `/payments` CRUD (admin write) · `GET /room?month=` · `/room/bills` CRUD (admin write) ·
  `PUT /room/payments {month,entries:[{userId,amount}]}` (admin write)
- **WiFi** `GET /wifi` (includes `qrPayload`, `WIFI:T:WPA;S:…;P:…;H:false;;` with `\ ; , : "` escaped) ·
  `POST/PUT/DELETE /wifi` (super write)
- **Notifications** `GET /notifications` (own) · `POST /notifications/read-all` · `POST /notifications/{id}/read`
  (`{id,type,title,body,link,page,month,read,createdAt}`; `link` is `page@YYYY-MM`).
  Bell fan-out: any meal-sheet or bazar (incl. boro) add/edit/delete and every new registration
  create ONE notification per action for all active Super Admins + Managers except the actor
  (apply-all/range = one summarized row, e.g. "X updated meals (5 members, 12 Dec 2026)";
  types `meal-update` / `bazar-update` / `registration`), plus the bazar-duty reminder.
- **Activity** `GET /activity-logs?month=&module=&actorId=&q=&limit=` → `{activityLogs:[…], count}`
  (`count` = size of the visible filtered list). Every meal/bazar add/edit/delete by any role —
  and every other mutation — is audited (actor, action, module, target, before→after, reason, IP,
  device). Visibility (list, search, filters and count alike): super = all; manager = meal, bazar,
  payment, room, settlement, wifi, user + own (never others' settings/security); member = meal,
  bazar + own only (never others' room/wifi/user/payment/settlement/settings/security).
  IP/device: super or own only.
- **Settings** `GET /settings` · `PUT /settings/email-reminders {enabled}` (super, default OFF;
  alias `/settings/bazar-email-reminders`) · `PUT /settings {budget,closeDay}` (super)
- **Aggregates** (all computed server-side from the DB; empty DB/month → zeros + empty `rows`)
  `GET /bootstrap?month=` (everything the frontend needs for a month, incl. `settlement`) ·
  `GET /settlement?month=` → `{month, mealRate, totalMeals, memberBazarTotal, boroBazarTotal,
  totalCost, totalPaid, outstanding, rows:[{userId,name,role,meals,bazarSpent,paid,mealCost,due,
  balanceIncludingBazar}]}` ·
  `GET /dashboard?month=` → settlement totals + `{rosterCount, budget, roomTotal, roomCollected,
  roomOutstanding, rows}` ·
  `GET /analytics?month=` → `{month, mealRate, totalMeals, totalCost, memberBazarTotal,
  boroBazarTotal, totalPaid, outstanding, rosterCount, avgMealsPerMember, avgCostPerMember,
  budget, budgetUsedPercent, roomTotal, roomCollected, roomOutstanding,
  daily:[{day,meals,bazar,boroBazar}], rows:[…as settlement…],
  previousMonth:{month,mealRate,totalMeals,totalCost,totalPaid}}` ·
  `GET /health` (public) · `/actuator/health`

Meal rate = (member bazar + boro bazar) / total meals. Member balance = member bazar spend + deposits − meal cost. A positive balance is refundable. The API reports due as the opposite of this balance.
Roster/calc = `mealSheetEnabled` users, plus OFF users who already have data that month
(so historical months stay correct after someone is toggled OFF); pending excluded.
**New users default `mealSheetEnabled=false` for every role** — self-registration,
admin-created (unless the super explicitly passes `mealSheetEnabled:true`), and the
bootstrap admin. Super/manager toggle
via `PUT /users/{id}/meal-sheet {enabled}`.

## Calendar (automatic)

All "now" logic uses one injectable `Clock` bean set to Asia/Dhaka
(`config/ClockConfig`): current month, month-lock/grace, bazar reminders,
retention cutoff, and dashboard/analytics/settlement/bootstrap defaults when
`?month=` is omitted. Nothing hardcodes a month or year — on Jan 1 the new
year applies everywhere. Tests simulate rollover with a fixed Clock (Jan 2027).

## Jobs (Asia/Dhaka)

- **09:00 bazar reminder** — duties starting tomorrow: in-app notification always (deduped by
  unique key), email only if the super-admin toggle is ON (also deduped). Mail failures are logged.
- **03:30 retention** — removes old notifications and expired authentication records. Financial history and audit logs are retained.


### Statement email on Render Free

Set `RESEND_API_KEY` to a sending key and `MAIL_FROM` to a sender on a domain
verified in Resend (for example, `MealMate <statements@your-domain.example>`).
Set both secrets in the Render service. HTTPS is selected when either value is
present, and both are required to send. SMTP remains available when both are
empty and the host permits it. The statement action queues each selected member
separately. The requester's bell reports provider acceptance or failure.
