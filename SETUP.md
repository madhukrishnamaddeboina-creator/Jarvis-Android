# Server setup (Supabase)

Needed once for the fixes to take effect on your Supabase project.

1. SQL Editor: run `supabase/migrations/003_run_lock_fix.sql`.
2. Deploy the functions:
   `supabase functions deploy run-daily-marketing --no-verify-jwt`
   (and `generate-asset --no-verify-jwt` if you use it).
3. Authentication > URL Configuration > Redirect URLs: add `marketinghub://reset`.

Setting up from scratch: run `000_init.sql`, `001_harden.sql`, `002_content_model.sql`, then `003_run_lock_fix.sql`.
Before running them, replace `YOUR_OWNER_EMAIL` with your admin email.
