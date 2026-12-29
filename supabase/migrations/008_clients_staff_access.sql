-- DABR Onboarding — Migration 008: who belongs to what
-- Run once in the Supabase SQL editor, after 007, and BEFORE the app version
-- with login goes live. Safe to run more than once.
-- Deletes no rows. Creates one client per existing project and links it.
--
-- Staff see everything. A client's member sees only their own client. The app
-- reads through its server; these rules also protect direct database access.
-- Add the first staff member by hand: see "First staff member" in README.md.

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo_url text,
  status text not null default 'active' check (status in ('active', 'paused', 'closed')),
  timezone text not null default 'America/New_York',
  created_at timestamptz not null default now()
);

create table if not exists public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.client_members (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  invited_email text not null check (invited_email = lower(invited_email)),
  status text not null default 'invited' check (status in ('invited', 'active', 'removed')),
  invite_token_hash text unique, -- only a hash: the link itself is never stored
  invite_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, invited_email)
);
create index if not exists client_members_user_idx on public.client_members (user_id);

alter table public.projects add column if not exists client_id uuid references public.clients(id);
create index if not exists projects_client_idx on public.projects (client_id);

-- One client for each project that doesn't have one yet.
do $$
declare p record; c uuid;
begin
  for p in select id, client_business_name, created_at from public.projects where client_id is null loop
    insert into public.clients (name, created_at) values (p.client_business_name, p.created_at) returning id into c;
    update public.projects set client_id = c where id = p.id;
  end loop;
end $$;

-- Row-level security ---------------------------------------------------------
create or replace function public.is_staff()
returns boolean language sql security definer stable set search_path = ''
as $$ select exists (select 1 from public.staff where user_id = auth.uid()) $$;

create or replace function public.is_client_member(p_client_id uuid)
returns boolean language sql security definer stable set search_path = ''
as $$
  select exists (
    select 1 from public.client_members
    where client_id = p_client_id and user_id = auth.uid() and status = 'active'
  )
$$;

alter table public.clients enable row level security;
alter table public.staff enable row level security;
alter table public.client_members enable row level security;
alter table public.fact_definitions enable row level security;
alter table public.requirement_templates enable row level security;
alter table public.checks enable row level security;
alter table public.ai_calls enable row level security;

-- The old rules relied on the unused parties table, showed clients internal
-- tasks and let them add answers without any checks.
drop policy if exists "projects_select" on public.projects;
drop policy if exists "parties_select" on public.parties;
drop policy if exists "modules_select" on public.project_modules;
drop policy if exists "facts_select" on public.facts;
drop policy if exists "requirements_select" on public.requirements;
drop policy if exists "evidence_select" on public.evidence;
drop policy if exists "evidence_insert" on public.evidence;
drop policy if exists "verifications_select" on public.verifications;
drop policy if exists "gates_select" on public.gates;
drop policy if exists "events_select" on public.events;

do $$
declare t text;
begin
  foreach t in array array['clients','staff','client_members','projects','parties','project_modules',
    'facts','requirements','evidence','verifications','gates','events','fact_definitions',
    'requirement_templates','checks','ai_calls'] loop
    execute format('drop policy if exists "staff_select" on public.%I', t);
    execute format('create policy "staff_select" on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
end $$;

drop policy if exists "member_select" on public.clients;
create policy "member_select" on public.clients for select to authenticated
  using (public.is_client_member(id));
drop policy if exists "member_select" on public.projects;
create policy "member_select" on public.projects for select to authenticated
  using (archived_at is null and public.is_client_member(client_id));

-- Nobody writes directly, staff included: every change goes through the server.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
revoke all on public.client_members from authenticated; -- holds invite hashes
grant select on all tables in schema public to authenticated;
revoke select on public.client_members from authenticated;

grant select, insert, update, delete on public.clients, public.client_members to service_role;
grant select on public.staff to service_role; -- the app can't create staff
revoke insert, update, delete, truncate on public.staff from service_role;
