-- Login/refresh credential lookups filter by lower(email). The unique
-- constraint on email cannot serve that expression, so on a populated roster
-- every sign-in scanned app_users before verifying the password hash.
-- Non-unique so it can never fail on legacy rows that differ only by case.
CREATE INDEX IF NOT EXISTS idx_app_users_email_lower ON app_users (lower(email));
