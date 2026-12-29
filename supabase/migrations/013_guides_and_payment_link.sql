-- DABR Onboarding — Migration 013: access guides by provider, and a payment link
-- Run once in the Supabase SQL editor, after 012. Safe to run more than once.
-- Adds one table and one empty column. Changes nothing that exists.

-- Where this client pays. The portal only links to it; card details never go through the app.
alter table public.clients add column if not exists payment_url text
  check (payment_url is null or payment_url ~* '^https://');

create table if not exists public.access_guides (
  id uuid primary key default gen_random_uuid(),
  step text not null,              -- the onboarding step it helps with, e.g. domain.access
  provider text not null check (btrim(provider) <> ''),
  link text check (link is null or link ~* '^https://'),
  instructions text[] not null default '{}',
  source_url text check (source_url is null or source_url ~* '^https://'),
  checked_on date,                 -- when someone last compared it with the provider's help page
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (step, provider)
);
alter table public.access_guides enable row level security;
revoke all on public.access_guides from anon, authenticated, service_role;
grant select on public.access_guides to authenticated;
grant select, insert, update on public.access_guides to service_role;
drop policy if exists "staff_select" on public.access_guides;
create policy "staff_select" on public.access_guides for select to authenticated using ((select public.is_staff()));

insert into public.access_guides (step, provider, link, instructions, source_url, checked_on)
values
  ('domain.access', 'GoDaddy', 'https://account.godaddy.com/access',
   array['Open the page with the button above and sign in if asked.',
         'Find "People who can access my account" and choose Invite to Access.',
         'For the name, enter DABR. For the email, use {invite}.',
         'Choose the access level that includes your domains, then choose Invite.',
         'Come back and press the button below. GoDaddy invites run out after 2 to 3 days, so please tell us the same day.'],
   'https://www.godaddy.com/help/invite-a-delegate-to-access-my-godaddy-account-12376', '2026-12-29'),
  ('domain.access', 'Microsoft 365', 'https://admin.cloud.microsoft',
   array['Please don''t create a login for us or send us a password.',
         'In the notes below, tell us who looks after Microsoft 365 for you.',
         'Press the button below. We''ll send that person the exact records to add, or an access request to approve.'],
   'https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/about-admin-roles', '2026-12-29')
on conflict (step, provider) do nothing;
