-- DABR Onboarding — Migration 010: start an onboarding from a tier
-- Run once in the Supabase SQL editor, after 009. Safe to run more than once.
-- Adds one table and two empty columns. Changes nothing that exists.
--
-- A project keeps its own copy of the tier it started from (tier_snapshot), so
-- editing a tier later never changes existing projects.

create table if not exists public.tiers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  summary text not null default '',
  modules text[] not null default '{}',
  switches jsonb not null default '{}' check (jsonb_typeof(switches) = 'object'),
  deliverables text[] not null default '{}',
  not_included text[] not null default '{}',
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.projects add column if not exists tier_id uuid references public.tiers(id);
alter table public.projects add column if not exists tier_snapshot jsonb;

alter table public.tiers enable row level security;
revoke all on public.tiers from anon, authenticated, service_role;
grant select on public.tiers to authenticated;
grant select, insert, update on public.tiers to service_role;
drop policy if exists "staff_select" on public.tiers;
create policy "staff_select" on public.tiers for select to authenticated using ((select public.is_staff()));

-- Two drafts to start from. They are switched off, so nobody can use them until
-- staff have checked what each one includes.
insert into public.tiers (name, summary, modules, switches, deliverables, active)
values
  ('AI receptionist', 'Draft: check what is included before switching on.', '{voice_ai}', '{}',
   '{"AI receptionist that answers your calls"}', false),
  ('AI receptionist plus marketing', 'Draft: check what is included before switching on.', '{voice_ai,ghl_buildout}', '{}',
   '{"AI receptionist that answers your calls","Marketing setup"}', false)
on conflict (name) do nothing;
