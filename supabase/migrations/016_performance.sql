-- DABR Onboarding — Migration 016: performance numbers from GoHighLevel
-- Run once in the Supabase SQL editor, after 015. Safe to run more than once.
-- Adds tables, one function and one column. Deletes nothing.
--
-- Clients see none of this until staff switch it on for them. Connection
-- tokens are not here: they are in Supabase Vault as "ghl_token:<connection>".

alter table public.clients add column if not exists performance_visible boolean not null default false;

-- One GoHighLevel sub-account. location_id empty: it covers the whole business.
create table if not exists public.metric_connections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  location_id uuid,
  ghl_location_id text not null check (ghl_location_id ~ '^[A-Za-z0-9]{8,64}$'),
  timezone text not null,
  active boolean not null default true,
  next_day date not null, -- the first day the next update reads
  next_sync_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (location_id, client_id) references public.locations (id, client_id)
);
create unique index if not exists metric_connections_account_idx on public.metric_connections (ghl_location_id) where active;
create index if not exists metric_connections_client_idx on public.metric_connections (client_id);

-- A row with 0 means "we looked, there were none". No row means "not known yet".
create table if not exists public.metric_days (
  connection_id uuid not null references public.metric_connections(id) on delete cascade,
  day date not null,
  metric text not null check (metric in ('calls', 'ai_bookings', 'forms', 'appointments')),
  value integer not null check (value >= 0),
  updated_at timestamptz not null default now(),
  primary key (connection_id, day, metric)
);

-- Our total next to the figure staff read in GoHighLevel.
create table if not exists public.metric_checks (
  id bigint generated always as identity primary key,
  connection_id uuid not null references public.metric_connections(id) on delete cascade,
  metric text not null check (metric in ('calls', 'ai_bookings', 'forms', 'appointments')),
  from_day date not null,
  to_day date not null check (to_day >= from_day),
  ours integer not null,
  theirs integer not null check (theirs >= 0),
  note text not null default '',
  actor_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists metric_checks_connection_idx on public.metric_checks (connection_id, id desc);

-- Replaces whole days, all or nothing, so reading a day twice never doubles it.
create or replace function public.metrics_replace(p_connection uuid, p_from date, p_to date, p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('metrics:' || p_connection::text, 0));
  delete from public.metric_days where connection_id = p_connection and day between p_from and p_to;
  insert into public.metric_days (connection_id, day, metric, value)
  select p_connection, (r->>'day')::date, r->>'metric', (r->>'value')::integer from jsonb_array_elements(p_rows) r;
end $$;

do $$
declare t text;
begin
  foreach t in array array['metric_connections', 'metric_days', 'metric_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    execute format('drop policy if exists "staff_select" on public.%I', t);
    execute format('create policy "staff_select" on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
end $$;
grant insert, update on public.metric_connections to service_role;
grant insert on public.metric_checks to service_role;
revoke all on function public.metrics_replace(uuid, date, date, jsonb) from public, anon, authenticated;
grant execute on function public.metrics_replace(uuid, date, date, jsonb) to service_role;
