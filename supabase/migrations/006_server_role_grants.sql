-- DABR Onboarding — Migration 006: let the server use the app's tables
-- Run once in the Supabase SQL editor, after 005. Safe to run more than once.
-- Changes permissions for service_role only. Deletes nothing, changes no rows,
-- and gives browsers (anon / authenticated) no new access.
--
-- Why: schema.sql never granted these. Supabase projects that don't grant new
-- tables to the server role automatically answer "permission denied for table
-- projects" on a fresh setup (migration 004 fixed the same thing for ai_calls).

grant usage on schema public to service_role;

grant select, insert, update, delete on table
  public.projects,
  public.parties,
  public.project_modules,
  public.fact_definitions,
  public.facts,
  public.requirement_templates,
  public.requirements,
  public.evidence,
  public.checks,
  public.verifications,
  public.gates,
  public.events
to service_role;
