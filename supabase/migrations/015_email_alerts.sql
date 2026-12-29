-- DABR Onboarding — Migration 015: email alerts, reminders and the scheduled job
-- Run once in the Supabase SQL editor, after 014. Safe to run more than once.
-- Adds tables, functions, triggers and one column. Deletes nothing.
--
-- Nothing is emailed after running this: alerts stay off until staff turn them
-- on at /email in the app.

-- Secrets ----------------------------------------------------------------------
-- Kept in Supabase Vault, which encrypts them. Only the app's server can use these.
create or replace function public.app_secret_set(p_name text, p_value text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name;
  if p_value is null then
    delete from vault.secrets where id = v_id;
  elsif v_id is null then
    perform vault.create_secret(p_value, p_name);
  else
    perform vault.update_secret(v_id, p_value);
  end if;
end $$;
create or replace function public.app_secret_get(p_name text)
returns text language plpgsql security definer stable set search_path = ''
as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = p_name;
  return v;
end $$;

-- Settings and outbox ------------------------------------------------------------
alter table public.clients add column if not exists reminders_paused boolean not null default false;

create table if not exists public.email_settings (
  id boolean primary key default true check (id),
  -- only_to: for testing. Everyone else's email is held back.
  mode text not null default 'off' check (mode in ('off', 'only_to', 'everyone')),
  only_to text[] not null default '{}',
  from_email text,
  reply_to text,
  app_url text check (app_url ~* '^https?://[^/]+$'),
  last_run_at timestamptz,
  last_reminders_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.email_settings (id) values (true) on conflict (id) do nothing;

-- Proves that a call to /api/jobs comes from this database.
create table if not exists public.job_key (
  id boolean primary key default true check (id),
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into public.job_key (id) values (true) on conflict (id) do nothing;

-- One email to one person. Several items close together share one.
create table if not exists public.emails (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,
  audience text not null check (audience in ('staff', 'client')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'held_back')),
  subject text,
  payload jsonb, -- exactly what was sent, so a retry is identical
  attempts integer not null default 0,
  first_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists emails_due_idx on public.emails (next_attempt_at) where status = 'pending';
create index if not exists emails_created_idx on public.emails (created_at desc);

create table if not exists public.email_items (
  id bigint generated always as identity primary key,
  to_email text not null,
  audience text not null check (audience in ('staff', 'client')),
  client_id uuid references public.clients(id) on delete cascade,
  kind text not null,
  path text not null check (path ~ '^/[^/]'),
  title text not null default '',
  detail text not null default '',
  -- The same event can never be queued twice for the same person.
  dedupe_key text not null unique,
  email_id uuid references public.emails(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists email_items_waiting_idx on public.email_items (to_email) where email_id is null;
create index if not exists email_items_email_idx on public.email_items (email_id);

create or replace function public.email_add(
  p_audience text, p_client uuid, p_kind text, p_path text, p_title text, p_source text
) returns void language plpgsql security definer set search_path = ''
as $$
begin
  if (select mode from public.email_settings) = 'off' then return; end if;
  insert into public.email_items (to_email, audience, client_id, kind, path, title, dedupe_key)
  select lower(u.email), p_audience, p_client, p_kind, p_path, coalesce(p_title, ''), p_kind || ':' || p_source || ':' || lower(u.email)
  from auth.users u
  where u.email is not null and case p_audience
    when 'staff' then exists (select 1 from public.staff s where s.user_id = u.id)
    else exists (select 1 from public.client_members m where m.user_id = u.id and m.client_id = p_client and m.status = 'active')
  end
  on conflict (dedupe_key) do nothing;
end $$;

-- What sends an email. A problem here must never undo the action itself.
create or replace function public.email_on_ticket_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare t public.tickets; v_src text := 'te' || new.id;
begin
  select * into t from public.tickets where id = new.ticket_id;
  if new.type = 'status' and new.to_value = 'submitted' then
    perform public.email_add('staff', t.client_id, 'ticket_new', '/tickets/' || t.id, t.title, v_src);
  elsif new.type = 'status' and new.to_value = 'in_progress' and not exists (
      select 1 from public.ticket_events e where e.ticket_id = t.id and e.id < new.id and e.type = 'status' and e.to_value = 'in_progress') then
    perform public.email_add('client', t.client_id, 'ticket_started', '/requests/' || t.id, t.title, v_src);
  elsif new.type = 'status' and new.to_value = 'waiting_on_client' then
    perform public.email_add('client', t.client_id, 'ticket_waiting', '/requests/' || t.id, t.title, v_src);
  elsif new.type = 'status' and new.to_value = 'done' then
    perform public.email_add('client', t.client_id, 'ticket_done', '/requests/' || t.id, t.title, v_src);
  elsif new.type = 'estimate' and t.status <> 'submitted' then
    perform public.email_add('client', t.client_id, 'ticket_estimate', '/requests/' || t.id, t.title, v_src);
  end if;
  return new;
exception when others then
  raise warning 'email not queued: %', sqlerrm;
  return new;
end $$;
drop trigger if exists email_on_ticket_event on public.ticket_events;
create trigger email_on_ticket_event after insert on public.ticket_events
  for each row execute function public.email_on_ticket_event();

create or replace function public.email_on_ticket_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = new.ticket_id;
  if new.from_staff then
    perform public.email_add('client', t.client_id, 'ticket_message', '/requests/' || t.id, t.title, 'tm' || new.id);
  else
    perform public.email_add('staff', t.client_id, 'ticket_reply', '/tickets/' || t.id, t.title, 'tm' || new.id);
  end if;
  return new;
exception when others then
  raise warning 'email not queued: %', sqlerrm;
  return new;
end $$;
drop trigger if exists email_on_ticket_message on public.ticket_messages;
create trigger email_on_ticket_message after insert on public.ticket_messages
  for each row execute function public.email_on_ticket_message();

create or replace function public.email_on_project_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_client uuid; v_title text; v_req text := new.payload->>'requirement_id'; v_src text := 'pe' || new.id;
begin
  if new.event_type not in ('requirement_stuck', 'requirement_submitted', 'requirement_reject', 'requirement_reply') then return new; end if;
  select p.client_id, r.title into v_client, v_title
    from public.projects p join public.requirements r on r.project_id = p.id
    where p.id = new.project_id and p.archived_at is null and r.id = v_req::uuid and r.owner = 'client';
  if not found then return new; end if;
  if new.event_type = 'requirement_stuck' then
    perform public.email_add('staff', v_client, 'step_stuck', '/tickets', v_title, v_src);
  elsif new.event_type = 'requirement_submitted' and new.payload->>'status' = 'submitted' then
    perform public.email_add('staff', v_client, 'step_review', '/projects/' || new.project_id, v_title, v_src);
  elsif new.event_type in ('requirement_reject', 'requirement_reply') then
    perform public.email_add('client', v_client, 'step_returned', '/portal/' || new.project_id || '?step=' || v_req, v_title, v_src);
  end if;
  return new;
exception when others then
  raise warning 'email not queued: %', sqlerrm;
  return new;
end $$;
drop trigger if exists email_on_project_event on public.events;
create trigger email_on_project_event after insert on public.events
  for each row execute function public.email_on_project_event();

-- Puts what is waiting into emails: once it has been quiet for p_quiet, or the
-- oldest item has waited p_longest.
create or replace function public.email_group(p_quiet interval default '3 minutes', p_longest interval default '10 minutes')
returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; v_id uuid; n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('email_group', 0));
  for r in select to_email, audience, max(id) as last_id from public.email_items where email_id is null
      group by to_email, audience
      having max(created_at) <= now() - p_quiet or min(created_at) <= now() - p_longest loop
    insert into public.emails (to_email, audience) values (r.to_email, r.audience) returning id into v_id;
    update public.email_items set email_id = v_id
      where email_id is null and to_email = r.to_email and audience = r.audience and id <= r.last_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Hands out emails to send. Each is held for a while, so two runs can't send
-- the same one, and comes back later if the run never reports a result.
create or replace function public.email_claim(p_limit integer default 20)
returns setof public.emails language plpgsql security definer set search_path = ''
as $$
declare s public.email_settings;
begin
  select * into s from public.email_settings;
  -- The email service forgets duplicates after 24 hours, so stop before that.
  update public.emails set status = 'failed', error = coalesce(error, 'Not sent in time')
    where status = 'pending' and coalesce(first_attempt_at, created_at) < now() - interval '23 hours';
  if s.mode = 'off' then return; end if;
  if s.mode = 'only_to' then
    update public.emails set status = 'held_back' where status = 'pending' and not to_email = any (s.only_to);
  end if;
  return query
    update public.emails e set attempts = attempts + 1, first_attempt_at = coalesce(first_attempt_at, now()),
      next_attempt_at = now() + least(interval '5 minutes' * power(2, attempts), interval '3 hours')
    where e.id in (select id from public.emails where status = 'pending' and next_attempt_at <= now()
      order by created_at limit p_limit for update skip locked)
    returning e.*;
end $$;

-- The schedule -------------------------------------------------------------------
-- Every 5 minutes the database asks the app to do its waiting work. It does
-- nothing until the portal's address is saved at /email.
create or replace function public.jobs_call()
returns void language plpgsql security definer set search_path = ''
as $$
declare v_url text;
begin
  select app_url into v_url from public.email_settings;
  if v_url is null then return; end if;
  perform net.http_post(
    url := v_url || '/api/jobs',
    body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || (select secret from public.job_key)),
    timeout_milliseconds := 60000);
end $$;

-- Access ---------------------------------------------------------------------------
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['email_settings', 'emails', 'email_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    execute format('drop policy if exists "staff_select" on public.%I', t);
    execute format('create policy "staff_select" on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
  -- Nobody but the server, staff included.
  alter table public.job_key enable row level security;
  revoke all on public.job_key from anon, authenticated, service_role;
  grant select on public.job_key to service_role;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'email\_%' or p.proname like 'app\_secret\_%' or p.proname = 'jobs_call') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f::text ~ '^(public\.)?(app_secret_get|app_secret_set|email_group|email_claim)\(' then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
grant update on public.email_settings, public.emails to service_role;
grant insert on public.email_items to service_role;

-- Supabase has both of these. A plain Postgres doesn't, and runs without a schedule.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
      and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('dabr-jobs', '*/5 * * * *', 'select public.jobs_call()');
  end if;
end $$;
