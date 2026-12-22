-- DABR Onboarding — Migration 003: AI usage log
-- Run once in the Supabase SQL editor. Safe to run more than once.
-- Adds one new table. Deletes nothing and changes no existing table.
--
-- One row per call to an AI provider (Groq or Gemini), including retries and
-- rate-limit errors. The "AI usage" page reads it to show calls, tokens and,
-- for Groq, the remaining daily requests the provider reported.
-- Without this table the app still works; usage is then only kept in memory
-- until the dev server restarts.

create table if not exists public.ai_calls (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  provider text not null,            -- 'groq' | 'gemini'
  model text not null,
  feature text,                      -- which part of the app made the call
  status integer not null,           -- HTTP status (0 = network error / timeout)
  ok boolean not null,
  tokens_in integer,
  tokens_out integer,
  -- Groq's rate-limit headers at the time of the call
  rl_limit_requests integer,         -- requests per day
  rl_remaining_requests integer,
  rl_reset_requests text,
  rl_limit_tokens integer,           -- tokens per minute
  rl_remaining_tokens integer,
  rl_reset_tokens text
);

create index if not exists ai_calls_created_at_idx on public.ai_calls (created_at desc);

-- Same as the other tables: only the server (service role) reads and writes it.
alter table public.ai_calls enable row level security;
