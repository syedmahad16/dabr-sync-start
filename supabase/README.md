# Database setup

How to set up an **empty** Supabase project for this app. Use the test project
first. Never run `schema.sql` on a database that is already set up: it stops with
an error at the first policy that already exists.

## New, empty database

Open the Supabase SQL editor and run these files one at a time, in this order.
Wait for each to succeed before running the next.

1. `schema.sql`
2. `migrations/001_custom_questions.sql`
3. `migrations/002_rulebook_gaps.sql`
4. `migrations/003_ai_usage.sql`
5. `migrations/004_ai_calls_grants.sql`
6. `migrations/005_ai_text_assistant.sql`
7. `migrations/006_server_role_grants.sql`
8. `migrations/007_archive_projects.sql`
9. `migrations/008_clients_staff_access.sql`
10. `migrations/009_business_details.sql`
11. `migrations/010_tiers.sql`
12. `migrations/011_drafts.sql`
13. `migrations/012_business_steps.sql`
14. `migrations/013_guides_and_payment_link.sql`
15. `migrations/014_tickets.sql`
16. `migrations/015_email_alerts.sql`
17. `migrations/016_performance.sql`
18. `seed.sql`

`schema.sql` alone is not enough. It is the original starting point and the
migrations bring it up to date (for example, 005 allows the `ai_chat` module).

### Check it worked

```sql
select
  (select count(*) from public.checks) as checks,                              -- 13
  (select count(*) from public.requirement_templates) as templates,            -- 72
  (select count(*) from public.requirement_templates
    where module = 'ai_chat') as chat_templates,                               -- 5
  has_table_privilege('service_role', 'public.projects', 'select') as server;  -- true
```

## Database that is already set up

Run only the migrations it hasn't had yet, in number order. Test database first,
live database only after the task's checks pass. Run a migration **before**
publishing the app version that needs it. Migrations 001 to 016 are safe
to run more than once.

`seed.sql` is also safe to run again and never creates duplicates, but it resets
every built-in check and step to the wording in the repo. Any wording edited
directly in the database is overwritten.

## Changing the built-in checks or steps

`seed.mjs` is the source and `seed.sql` is generated from it. After editing
`seed.mjs`, run this (it needs no keys):

```sh
node supabase/seed.mjs --sql > supabase/seed.sql
```

Existing databases also need the change as a new numbered migration.

`node supabase/seed.mjs` without `--sql` writes straight to the database named in
`.env` (`VITE_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`). Check which project
that is before running it.

## Pointing the app at a database

The server uses the first of each that is set:

- URL: `DABR_SUPABASE_URL`, then `SUPABASE_URL`, then `VITE_SUPABASE_URL`
- Key: `DABR_SUPABASE_SERVICE_ROLE_KEY`, then `SUPABASE_SERVICE_ROLE_KEY`
- Sign-in key (anon / publishable): `DABR_SUPABASE_ANON_KEY`, then `VITE_SUPABASE_ANON_KEY`

Optional: `APP_URL` (the app's public address) plus `RESEND_API_KEY` and `EMAIL_FROM`
turn on emailed invites and password resets. Without them staff copy the links.

In AI Studio use the `DABR_` names, because the platform fills in the plain
`SUPABASE_` names itself. Never put a service role key behind a `VITE_` name.

## First staff member

Staff can only be added here, by hand. Nothing in the app can do it.

1. In Supabase, open **Authentication > Users > Add user > Create new user**. Enter
   the email and a password, and tick **Auto Confirm User**.
2. In the SQL editor, run this with the same email:

```sql
insert into public.staff (user_id, name)
select id, 'Mahad' from auth.users where email = 'you@example.com';
```

It must say one row was inserted. To remove someone, delete their row from
`public.staff`; they lose access on their next click.

Also turn **off** "Allow new users to sign up" under **Authentication > Sign In /
Providers**: clients join by invite only.

### Email, reminders and performance numbers

Migration 015 starts a job (`dabr-jobs`) that calls the app every 5 minutes. It
does nothing until the portal's address is saved on the app's Email page. There
is nothing to set up by hand here. To stop it: `select cron.unschedule('dabr-jobs');`

The email key and the GoHighLevel tokens are in Supabase Vault. Staff enter them
in the app. A copy of this database copies the job too, so on a test copy leave
email at "Nobody" or "Only these addresses".
