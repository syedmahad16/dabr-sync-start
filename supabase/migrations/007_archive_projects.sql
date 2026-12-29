-- DABR Onboarding — Migration 007: archive projects instead of deleting them
-- Run once in the Supabase SQL editor, after 006, and BEFORE the app version
-- that archives goes live. Safe to run more than once.
-- Adds two empty columns. Deletes nothing and changes no existing project.
--
-- Why: "Delete" permanently removed a project with every answer, check and
-- history entry. Archiving hides it and keeps everything, so it can be restored.
-- (The existing status column can't be used: the app recalculates it.)

alter table public.projects add column if not exists archived_at timestamptz;
alter table public.projects add column if not exists archived_by text;
