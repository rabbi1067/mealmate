// MealMate frontend configuration.
//
// The backend API base is REQUIRED. Set it to your Render backend URL
// (origin only, no /api suffix), for example:
//
//   window.MEALMATE_API_BASE = 'https://mealmate-api.onrender.com';
//
// Then redeploy this frontend on Vercel. Login, data and every mutation go
// through the backend API (Render + Supabase PostgreSQL); the app contains
// no demo data and has no offline/local mode. While this value is empty the
// app shows only a setup screen asking for the backend URL. An empty
// database shows zeros and empty states, and an unreachable API shows an
// error state with a Retry button.
window.MEALMATE_API_BASE = 'https://mealmate-lftz.onrender.com';
