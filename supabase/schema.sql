-- DABR Onboarding Platform — Milestone 1 Schema & RLS
-- Run this in your Supabase SQL Editor

create extension if not exists "pgcrypto";

-- 1. Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client_business_name text not null,
  status text not null default 'onboarding' check (status in ('onboarding', 'building', 'testing', 'live', 'archived')),
  current_gate text not null default 'access_compliance' check (current_gate in ('access_compliance', 'kickoff', 'build', 'testing', 'go_live')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Parties (simplified: 1 client + 1 internal Mahad per project)
create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  email text not null,
  phone text,
  role text not null check (role in ('client', 'internal')),
  preferred_channel text not null default 'email' check (preferred_channel in ('email', 'sms', 'whatsapp')),
  created_at timestamptz not null default now()
);

-- 3. Project Modules
create table if not exists public.project_modules (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  module_key text not null check (module_key in ('core', 'a2p', 'voice_ai', 'booking', 'website', 'domain', 'ghl_buildout')),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (project_id, module_key)
);

-- 4. Fact Definitions (the 133-fact rulebook schema)
create table if not exists public.fact_definitions (
  fact_key text primary key,
  label text not null,
  type text not null,
  allowed_values text,
  module text not null,
  default_source text,
  notes text
);

-- 5. Facts (per-project extracted/confirmed facts)
create table if not exists public.facts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  fact_key text not null,
  value jsonb,
  source text not null default 'sow' check (source in ('sow', 'transcript', 'preexisting_qa', 'client', 'team', 'verification', 'inferred')),
  source_quote text,
  confidence text not null default 'medium' check (confidence in ('high', 'medium', 'low')),
  status text not null default 'proposed' check (status in ('proposed', 'confirmed', 'disputed')),
  version integer not null default 1,
  confirmed_by text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Requirement Templates (the 45 templates from Section 5.3)
create table if not exists public.requirement_templates (
  template_key text primary key,
  module text not null,
  title text not null,
  type text not null check (type in ('info', 'file', 'access', 'decision', 'verification', 'approval', 'external_wait')),
  owner text not null check (owner in ('client', 'Mahad')),
  condition text not null,
  checks text[] not null default '{}',
  gate text not null check (gate in ('access_compliance', 'kickoff', 'build', 'testing', 'go_live')),
  blocks text,
  due_days integer not null default 0,
  status text not null default 'active'
);

-- 7. Requirements (generated instances per project)
create table if not exists public.requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  template_key text references public.requirement_templates(template_key), -- null for custom questions
  module text not null,
  title text not null,
  description text,
  fields jsonb not null default '[]',
  source text not null default 'rulebook',
  type text not null,
  owner text not null check (owner in ('client', 'internal')),
  gate text not null,
  blocks text,
  status text not null default 'not_started' check (status in ('not_started', 'requested', 'submitted', 'verified', 'rejected', 'waived')),
  rejection_reason text,
  waiver_reason text,
  waived_by text,
  due_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, template_key)
);

-- 8. Evidence (files, links, text answers submitted for a requirement)
create table if not exists public.evidence (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('file', 'url', 'text', 'access_grant', 'approval')),
  payload jsonb not null default '{}',
  storage_path text,
  submitted_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

-- 9. Checks Catalog (13 checks from Section 5.4)
create table if not exists public.checks (
  check_key text primary key,
  label text not null,
  what_it_checks text not null,
  pass_criteria text,
  warn_criteria text,
  fail_criteria text,
  fail_message text not null,
  fixed_by text not null,
  module text not null,
  gate text not null,
  priority text not null default 'V1'
);

-- 10. Verifications (check results per requirement)
create table if not exists public.verifications (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  check_key text not null references public.checks(check_key),
  result text not null check (result in ('pass', 'warn', 'fail')),
  message text,
  details jsonb default '{}',
  verified_by text not null default 'automated',
  created_at timestamptz not null default now()
);

-- 11. Gates (per-project gate state)
create table if not exists public.gates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  gate_key text not null check (gate_key in ('access_compliance', 'kickoff', 'build', 'testing', 'go_live')),
  status text not null default 'locked' check (status in ('locked', 'open', 'passed')),
  opened_at timestamptz,
  passed_at timestamptz,
  unique (project_id, gate_key)
);

-- 12. Events (audit log + reminder tracking)
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  actor text not null,
  event_type text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.projects enable row level security;
alter table public.parties enable row level security;
alter table public.project_modules enable row level security;
alter table public.facts enable row level security;
alter table public.requirements enable row level security;
alter table public.evidence enable row level security;
alter table public.verifications enable row level security;
alter table public.gates enable row level security;
alter table public.events enable row level security;

-- Helper: is current user internal (Mahad) or a party on the project?
create or replace function public.is_internal_user()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.parties
    where user_id = auth.uid() and role = 'internal'
  );
$$;

create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
security definer
stable
as $$
  select public.is_internal_user() or exists (
    select 1 from public.parties
    where project_id = p_project_id and user_id = auth.uid()
  );
$$;

-- Policies: Internal sees all, Client sees own project only
create policy "projects_select" on public.projects for select using (public.is_project_member(id));
create policy "parties_select" on public.parties for select using (public.is_project_member(project_id));
create policy "modules_select" on public.project_modules for select using (public.is_project_member(project_id));
create policy "facts_select" on public.facts for select using (public.is_project_member(project_id));
create policy "requirements_select" on public.requirements for select using (public.is_project_member(project_id));
create policy "evidence_select" on public.evidence for select using (public.is_project_member(project_id));
create policy "evidence_insert" on public.evidence for insert with check (public.is_project_member(project_id));
create policy "verifications_select" on public.verifications for select using (public.is_project_member(project_id));
create policy "gates_select" on public.gates for select using (public.is_project_member(project_id));
create policy "events_select" on public.events for select using (public.is_project_member(project_id));
