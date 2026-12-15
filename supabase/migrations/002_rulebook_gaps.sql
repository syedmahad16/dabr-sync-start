-- DABR Onboarding — Migration 002: rulebook gaps found in the December 2026 test run
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Adds rows and changes one condition. Deletes nothing, and doesn't touch
-- existing projects' requirements.
--
-- 1. New requirement templates (the build couldn't start without these answers):
--    voice: business hours, knowledge base, transfer rules
--    GHL:   sub-account transfer from a previous agency, email sending domain,
--           pipelines, team users, forms
--    payments: connect the payment account, products/deposits/refunds
--    website:  pages to keep, redirects and tracking
insert into public.requirement_templates
  (template_key, module, title, type, owner, condition, checks, gate, blocks, due_days, status)
values
  ('voice.business_hours', 'voice_ai', 'Business hours and after-hours behaviour', 'info', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 3, 'new'),
  ('voice.knowledge_base', 'voice_ai', 'What the AI should know (services, prices, FAQs)', 'info', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 5, 'new'),
  ('voice.transfer_rules', 'voice_ai', 'When to transfer callers, and to whom', 'info', 'client', 'module=voice_ai', '{}', 'kickoff', 'voice', 3, 'new'),
  ('ghl.subaccount_transfer', 'ghl_buildout', 'Move the GHL sub-account from your previous agency', 'access', 'client', 'subaccount_transfer=yes', '{access_test_manual}', 'access_compliance', 'ghl', 7, 'new'),
  ('ghl.email_domain', 'ghl_buildout', 'Email sending domain and who manages its DNS', 'info', 'client', 'module=ghl_buildout', '{}', 'access_compliance', 'ghl', 3, 'new'),
  ('ghl.pipelines', 'ghl_buildout', 'Confirm your pipelines and stages', 'info', 'client', 'module=ghl_buildout', '{}', 'kickoff', 'ghl', 3, 'new'),
  ('ghl.team_users', 'ghl_buildout', 'Team members who need GHL logins', 'info', 'client', 'module=ghl_buildout', '{}', 'kickoff', 'ghl', 3, 'new'),
  ('ghl.forms', 'ghl_buildout', 'Forms: fields and where each one goes', 'info', 'client', 'module=ghl_buildout', '{}', 'kickoff', 'ghl', 3, 'new'),
  ('payments.connect', 'ghl_buildout', 'Connect your payment account to GHL', 'access', 'client', 'payments_provider exists', '{access_test_manual}', 'access_compliance', 'payments', 5, 'new'),
  ('payments.setup', 'ghl_buildout', 'Products, deposits and refund policy', 'info', 'client', 'payments_provider exists', '{}', 'kickoff', 'payments', 5, 'new'),
  ('web.pages_redirects', 'website', 'Pages to keep, redirects and tracking', 'info', 'client', 'module=website', '{}', 'kickoff', 'website', 4, 'new')
on conflict (template_key) do update set
  module = excluded.module,
  title = excluded.title,
  type = excluded.type,
  owner = excluded.owner,
  condition = excluded.condition,
  checks = excluded.checks,
  gate = excluded.gate,
  blocks = excluded.blocks,
  due_days = excluded.due_days;

-- 2. Don't ask for access to a GHL sub-account that DABR is creating itself.
--    Asked when the client already has one, or when nobody knows yet.
update public.requirement_templates
   set condition = 'existing_subaccount!=no'
 where template_key = 'ghl.subaccount_access';
