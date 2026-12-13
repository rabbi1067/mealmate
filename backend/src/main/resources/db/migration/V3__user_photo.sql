-- MealMate V3: persist user profile photos (base64 JPEG data URL).
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS photo_data TEXT;
