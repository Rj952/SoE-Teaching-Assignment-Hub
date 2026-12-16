# Connecting a live Supabase database

The demo runs entirely in the browser. To use real data with database-enforced access rules:

1. **Create a Supabase project.** Use a dedicated project for this Hub. It holds staff leave and workload data, so don't share it with other apps.
2. **Run the migrations, in order**, in the SQL editor (or with `supabase db push`):
   - `supabase/migrations/20261216000001_schema.sql`
   - `supabase/migrations/20261216000002_rules_and_rls.sql`
3. **Load data.**
   - For a trial, run `supabase/seed.sql` (fictional data).
   - For real use, import the School's own faculty, programmes, courses, rooms, `app_users`, `user_roles` and `programme_coordinators`.
   - **First System Administrator.** People are added in the app by a System Administrator, so create the first one by hand in the SQL editor, using the real administrator's email:
     ```sql
     with u as (insert into public.app_users (email, full_name) values ('admin@your-school.example', 'Full Name') returning id)
     insert into public.user_roles (user_id, role) select id, 'system_admin' from u;
     ```
     After that, add everyone else from **People & Access**. Add a second System Administrator as a back-up.
4. **Auth settings.**
   - Turn on Email (magic link).
   - Add the site URL (for example `https://<user>.github.io/<repo>/`) to the redirect allow-list.
   - Turn off public sign-ups, or leave them on: a sign-in only gets access if the email already exists in `app_users`, because the `link_auth_user` trigger links them by email.
5. **Connect the web app.** Put the project URL and anon key in `js/config.js`. Row-level security makes the anon key safe to publish.
6. **Scheduled jobs (pg_cron):**
   - `select public.remind_stale_overrides();` daily: reminds the Director about requests pending more than 3 working days.
   - A weekly digest email for schedulers needs an Edge Function plus an email provider. It isn't built yet; the demo shows the digest on screen.
7. **Documents.** Leave and contract documents should go in a **private** Storage bucket, with policies that mirror `leave_private` and `contracts`. The demo stores file names only.

## Status

The live path has not been tested against a running Supabase database. The SQL was written alongside the demo, and the demo copies its rules (`js/policy.js`, `js/api-demo.js`), but it has not been executed. Run it on a test project first and check each role's access before you load real staff data.
