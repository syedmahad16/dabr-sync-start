-- DABR Onboarding — Migration 005: AI text assistant module, A2P step rename
-- Run once in the Supabase SQL editor, after 004. Safe to run more than once.
-- Adds things only: nothing is deleted, and no answers or projects change
-- except the A2P step's title (wording only).
--
-- Why: an "AI text assistant" (a chatbot that replies to texts / web chat /
-- DMs, GHL Conversation AI) was being set up as Voice AI, so clients were asked
-- about phone lines and call transfers they never bought.

-- 1. Allow the new module on projects.
alter table public.project_modules
  drop constraint if exists project_modules_module_key_check;
alter table public.project_modules
  add constraint project_modules_module_key_check
  check (module_key in ('core', 'a2p', 'voice_ai', 'ai_chat', 'booking', 'website', 'domain', 'ghl_buildout'));

-- 2. Its checklist steps.
insert into public.requirement_templates
  (template_key, module, title, type, owner, condition, checks, gate, blocks, due_days, status)
values
  ('chat.channels', 'ai_chat', 'Where the AI text assistant should reply', 'info', 'client', 'module=ai_chat', '{}', 'kickoff', 'chat', 3, 'new'),
  ('chat.knowledge_base', 'ai_chat', 'What the AI text assistant should know (services, prices, offers, FAQs)', 'info', 'client', 'module=ai_chat', '{}', 'kickoff', 'chat', 5, 'new'),
  ('chat.hours_and_handoff', 'ai_chat', 'Opening hours, and when the AI hands a conversation to your team', 'info', 'client', 'module=ai_chat', '{}', 'kickoff', 'chat', 3, 'new'),
  ('chat.reply_approval', 'ai_chat', 'Approve the AI text assistant''s replies', 'approval', 'client', 'module=ai_chat', '{}', 'testing', 'chat', 5, 'new'),
  ('chat.test_conversations', 'ai_chat', 'Test conversations passed (SMS, web chat, DMs as sold)', 'verification', 'Mahad', 'module=ai_chat', '{}', 'testing', 'chat', 0, 'new')
on conflict (template_key) do nothing;

-- 3. The client now gives business details only (DABR writes the messaging
--    part), so the A2P step gets a matching title.
update public.requirement_templates
   set title = 'Business details for text-message (A2P) registration'
 where template_key = 'a2p.registration_data';
