-- DABR Onboarding — Migration 001
-- Run once in the Supabase SQL editor. Safe to run more than once.
--
-- 1. Lets requirements hold custom questions written on the admin page
--    (no rulebook template, own description + separate labelled fields).
alter table public.requirements alter column template_key drop not null;
alter table public.requirements add column if not exists description text;
alter table public.requirements add column if not exists fields jsonb not null default '[]';
alter table public.requirements add column if not exists source text not null default 'rulebook';

-- 2. Seed fix: verifying SMS consent on imported contacts depends on there
--    being an import, not on there being an integration.
update public.requirement_templates
   set condition = 'import_source exists'
 where template_key = 'ghl.import_consent';

-- 3. Speeds up the board and portal queries.
create index if not exists requirements_project_idx on public.requirements (project_id);
create index if not exists evidence_requirement_idx on public.evidence (requirement_id);
create index if not exists verifications_requirement_idx on public.verifications (requirement_id);
create index if not exists events_project_idx on public.events (project_id, created_at desc);
