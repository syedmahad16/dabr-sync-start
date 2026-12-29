-- DABR Onboarding — Migration 012: services, locations, voice and languages
-- Run once in the Supabase SQL editor, after 011. Safe to run more than once.
-- Adds steps and one table. Existing projects and their answers don't change.
--
-- New projects ask for services, locations and hours once, in two shared steps.
-- The four older steps that each asked again are retired: projects that already
-- have them keep them, new projects get the shorter ones instead.

create table if not exists public.ai_options (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('voice', 'language')),
  name text not null check (btrim(name) <> ''),
  detail text not null default '',
  sample_url text check (sample_url is null or sample_url ~* '^https://'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, name)
);
alter table public.ai_options enable row level security;
revoke all on public.ai_options from anon, authenticated, service_role;
grant select on public.ai_options to authenticated;
grant select, insert, update on public.ai_options to service_role;
drop policy if exists "staff_select" on public.ai_options;
create policy "staff_select" on public.ai_options for select to authenticated using ((select public.is_staff()));

insert into public.ai_options (kind, name) values ('language', 'English'), ('language', 'Spanish')
on conflict (kind, name) do nothing;

insert into public.requirement_templates
  (template_key, module, title, type, owner, condition, checks, gate, blocks, due_days, status)
values
  ('biz.services', 'core', 'Your services', 'info', 'client', 'module in voice_ai|ai_chat', '{}', 'access_compliance', 'ai', 3, 'new'),
  ('biz.locations', 'core', 'Your locations and opening hours', 'info', 'client', 'module in voice_ai|ai_chat', '{}', 'access_compliance', 'ai', 3, 'new'),
  ('biz.languages', 'core', 'Languages your AI should speak', 'decision', 'client', 'module in voice_ai|ai_chat', '{}', 'kickoff', 'ai', 3, 'new'),
  ('voice.voice_choice', 'voice_ai', 'Choose your AI''s voice', 'decision', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 3, 'new'),
  ('voice.after_hours', 'voice_ai', 'What the AI does when you''re closed', 'decision', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 3, 'new'),
  ('voice.faqs', 'voice_ai', 'Questions callers ask, and what the AI must never say', 'info', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 5, 'new'),
  ('chat.handoff', 'ai_chat', 'When the AI hands a conversation to your team', 'info', 'client', 'module=ai_chat', '{}', 'kickoff', 'chat', 3, 'new'),
  ('chat.faqs', 'ai_chat', 'Questions customers text, and what the AI must never say', 'info', 'client', 'module=ai_chat', '{}', 'kickoff', 'chat', 5, 'new')
on conflict (template_key) do nothing;

update public.requirement_templates set status = 'retired'
 where template_key in ('voice.business_hours', 'voice.knowledge_base', 'chat.hours_and_handoff', 'chat.knowledge_base');
