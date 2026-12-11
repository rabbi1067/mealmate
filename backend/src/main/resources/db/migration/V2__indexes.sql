-- MealMate V2: performance indexes for the hot query paths.
-- V1 already has single-column month_key / user_id indexes and unique
-- constraints on app_users(email), meal_entries(user_id, month_key, day_no),
-- room_payments(month_key, user_id), refresh_tokens(token_hash) and
-- notifications(dedupe_key); only the missing composites are added here.
-- PostgreSQL (Supabase) / H2 PostgreSQL-mode compatible.

-- Meal sheet + settlement read a whole month ordered by day/user.
CREATE INDEX idx_meal_entries_month_day_user ON meal_entries (month_key, day_no, user_id);

-- Bazar list reads a month ordered by day; per-member totals group by user.
CREATE INDEX idx_bazar_entries_month_day ON bazar_entries (month_key, day_no);
CREATE INDEX idx_bazar_entries_user_month ON bazar_entries (user_id, month_key);

CREATE INDEX idx_boro_bazar_month_day ON boro_bazar (month_key, day_no);
CREATE INDEX idx_bazar_dates_month_from ON bazar_dates (month_key, from_day);
CREATE INDEX idx_payments_month_user ON payments (month_key, user_id);
CREATE INDEX idx_slips_month_user ON slips (month_key, user_id);

-- Activity log: filtered by module/month, newest first; member view by actor.
CREATE INDEX idx_activity_logs_module_created ON activity_logs (module, created_at);
CREATE INDEX idx_activity_logs_actor_created ON activity_logs (actor_id, created_at);
CREATE INDEX idx_activity_logs_created ON activity_logs (created_at);

-- Bell: own notifications newest first + unread count.
CREATE INDEX idx_notifications_user_read_id ON notifications (user_id, read_at, id);

-- Admin fan-out + roster/approval lists filter by status/role (email is unique already).
CREATE INDEX idx_app_users_status_role ON app_users (status, role);

-- Password reset lookup: latest unused code per user.
CREATE INDEX idx_password_resets_user_used ON password_resets (user_id, used, id);
