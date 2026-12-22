-- DABR Onboarding — Migration 004: let the server write the AI usage log
-- Run once in the Supabase SQL editor, after 003. Safe to run more than once.
-- Changes permissions on public.ai_calls only. Deletes nothing.
--
-- Why: the app's server got "permission denied for table ai_calls". This
-- Supabase project doesn't automatically grant new tables to the server role,
-- so the AI usage page couldn't save history.

grant select, insert on table public.ai_calls to service_role;
grant usage, select on sequence public.ai_calls_id_seq to service_role;
