-- DABR Onboarding — Migration 011: save a client's answers as they type
-- Run once in the Supabase SQL editor, after 010. Safe to run more than once.
-- Adds one table. Changes nothing that exists.
--
-- A draft belongs to one person and one step. It is not a submission: it isn't
-- shown to staff, no checks run on it, and it goes away once they submit.

create table if not exists public.requirement_drafts (
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  fields jsonb not null default '{}',
  value text not null default '',
  stuck boolean not null default false,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (requirement_id, user_id)
);
create index if not exists requirement_drafts_project_idx on public.requirement_drafts (project_id);

-- No rule lets anyone read this directly, staff included. Only the app's server can.
alter table public.requirement_drafts enable row level security;
revoke all on public.requirement_drafts from anon, authenticated, service_role;
grant select, insert, update, delete on public.requirement_drafts to service_role;
