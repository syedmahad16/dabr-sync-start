-- DABR Onboarding — Migration 014: requests and tickets
-- Run once in the Supabase SQL editor, after 013. Safe to run more than once.
-- Adds tables, functions and one column (clients.active_slots). Deletes nothing.
--
-- Status, queue order and estimate can only change through the functions below.
-- They take turns per client, so two people acting at once can't start one job
-- too many, and every change leaves an entry in ticket_events.
-- Which moves are allowed is decided in src/lib/tickets.ts.

alter table public.clients add column if not exists active_slots integer not null default 2
  check (active_slots between 1 and 20);

-- One row: how DABR counts working time.
create table if not exists public.work_settings (
  id boolean primary key default true check (id),
  timezone text not null default 'America/New_York',
  day_start text not null default '09:00' check (day_start ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  day_end text not null default '17:00' check (day_end ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  holidays text[] not null default '{12-25,01-01}', -- MM-DD every year, or YYYY-MM-DD once
  updated_at timestamptz not null default now(),
  check (day_start < day_end)
);
insert into public.work_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  number integer not null,
  title text not null check (btrim(title) <> ''),
  details text not null default '',
  links text[] not null default '{}',
  wanted_by date,
  kind text not null check (kind in ('request', 'detail_change')),
  -- detail_change only: [{"kind","id","subject","before","after"}]
  changes jsonb not null default '[]' check (jsonb_typeof(changes) = 'array'),
  size text not null default 'standard' check (size in ('quick', 'standard', 'large')),
  status text not null default 'submitted'
    check (status in ('submitted', 'queued', 'in_progress', 'waiting_on_client', 'done', 'cancelled')),
  queue_position integer not null,
  started boolean not null default false, -- work has begun at least once
  estimate_days integer not null default 2 check (estimate_days between 1 and 60),
  during_onboarding boolean not null default false,
  created_by uuid,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  first_response_at timestamptz,
  last_client_message_at timestamptz,
  last_staff_message_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (client_id, number)
);
create index if not exists tickets_client_status_idx on public.tickets (client_id, status, queue_position);
create index if not exists tickets_status_idx on public.tickets (status);

-- What the client and DABR write to each other.
create table if not exists public.ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  from_staff boolean not null,
  author_id uuid,
  author_name text not null,
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now()
);
create index if not exists ticket_messages_ticket_idx on public.ticket_messages (ticket_id, id);

-- Internal notes have their own table, so nothing that reads messages for a
-- client can ever pick one up by mistake.
create table if not exists public.ticket_notes (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  author_id uuid,
  author_name text not null,
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now()
);
create index if not exists ticket_notes_ticket_idx on public.ticket_notes (ticket_id, id);

create table if not exists public.ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  type text not null check (type in ('status', 'order', 'estimate', 'size', 'reverted')),
  from_value text,
  to_value text,
  actor_id uuid,
  actor_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists ticket_events_ticket_idx on public.ticket_events (ticket_id, id);

-- Undoing a detail change needs its history entries.
create index if not exists record_versions_ticket_idx on public.record_versions (ticket_id) where ticket_id is not null;

-- Building blocks (not callable by the app) -------------------------------------
create or replace function public.ticket_lock(p_ticket uuid)
returns public.tickets language plpgsql security definer set search_path = ''
as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket;
  if not found then raise exception 'This request was not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tickets:' || t.client_id::text, 0));
  select * into t from public.tickets where id = p_ticket; -- as it is once it's our turn
  return t;
end $$;

create or replace function public.ticket_put(p_ticket uuid, p_to text, p_actor_id uuid, p_actor_name text)
returns void language plpgsql security definer set search_path = ''
as $$
declare t public.tickets; v_pos integer;
begin
  select * into t from public.tickets where id = p_ticket;
  if t.status = p_to then return; end if;
  v_pos := t.queue_position;
  if p_to = 'queued' and t.status = 'in_progress' then
    select coalesce(max(queue_position), 0) + 1 into v_pos from public.tickets where client_id = t.client_id;
  elsif p_to = 'queued' and t.status in ('waiting_on_client', 'done') then
    -- Work we already began goes to the front.
    select coalesce(min(queue_position), 0) - 1 into v_pos from public.tickets where client_id = t.client_id;
  end if;
  update public.tickets set status = p_to, queue_position = v_pos,
    started = started or p_to = 'in_progress',
    closed_at = case when p_to in ('done', 'cancelled') then now() end,
    updated_at = now()
   where id = p_ticket;
  insert into public.ticket_events (ticket_id, type, from_value, to_value, actor_id, actor_name)
  values (p_ticket, 'status', t.status, p_to, p_actor_id, p_actor_name);
end $$;

-- Starts what may start. Quick jobs never wait and never use a slot.
create or replace function public.tickets_fill(p_client uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_slots integer; v_next uuid;
begin
  select active_slots into v_slots from public.clients where id = p_client;
  for v_next in select id from public.tickets where client_id = p_client and status = 'queued' and size = 'quick' loop
    perform public.ticket_put(v_next, 'in_progress', null, 'Queue');
  end loop;
  while (select count(*) from public.tickets where client_id = p_client and status = 'in_progress' and size <> 'quick') < v_slots loop
    select id into v_next from public.tickets where client_id = p_client and status = 'queued'
      order by queue_position limit 1;
    exit when not found;
    perform public.ticket_put(v_next, 'in_progress', null, 'Queue');
  end loop;
end $$;

-- What the app calls -------------------------------------------------------------
create or replace function public.ticket_create(
  p_client uuid, p_kind text, p_title text, p_details text, p_links text[], p_wanted_by date,
  p_changes jsonb, p_during_onboarding boolean, p_actor_id uuid, p_actor_name text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare t public.tickets;
begin
  perform pg_advisory_xact_lock(hashtextextended('tickets:' || p_client::text, 0));
  if exists (
    select 1 from public.tickets o, jsonb_array_elements(o.changes) a, jsonb_array_elements(p_changes) b
    where o.client_id = p_client and o.status not in ('done', 'cancelled')
      and a->>'kind' = b->>'kind' and a->>'id' = b->>'id'
  ) then
    return jsonb_build_object('status', 'already_requested');
  end if;
  insert into public.tickets (client_id, number, kind, title, details, links, wanted_by, changes,
    during_onboarding, created_by, created_by_name, queue_position)
  select p_client, coalesce(max(number), 0) + 1, p_kind, p_title, p_details, p_links, p_wanted_by, p_changes,
    p_during_onboarding, p_actor_id, p_actor_name, coalesce(max(queue_position), 0) + 1
  from public.tickets where client_id = p_client
  returning * into t;
  insert into public.ticket_events (ticket_id, type, to_value, actor_id, actor_name)
  values (t.id, 'status', 'submitted', p_actor_id, p_actor_name);
  return jsonb_build_object('status', 'saved', 'id', t.id, 'number', t.number);
end $$;

-- p_from: the status the person was looking at. If it moved on, nothing happens.
create or replace function public.ticket_move(
  p_ticket uuid, p_from text, p_to text, p_staff boolean, p_actor_id uuid, p_actor_name text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare t public.tickets := public.ticket_lock(p_ticket);
begin
  if t.status <> p_from then return jsonb_build_object('status', 'changed'); end if;
  if t.kind = 'detail_change' and p_to = 'done' then
    raise exception 'A detail change is finished with ticket_finish_change';
  end if;
  perform public.ticket_put(p_ticket, p_to, p_actor_id, p_actor_name);
  if p_staff then
    update public.tickets set first_response_at = coalesce(first_response_at, now()) where id = p_ticket;
  end if;
  perform public.tickets_fill(t.client_id);
  return jsonb_build_object('status', 'saved');
end $$;

create or replace function public.ticket_plan(
  p_ticket uuid, p_size text, p_estimate_days integer, p_actor_id uuid, p_actor_name text
) returns void language plpgsql security definer set search_path = ''
as $$
declare t public.tickets := public.ticket_lock(p_ticket);
begin
  update public.tickets set size = p_size, estimate_days = p_estimate_days, updated_at = now() where id = p_ticket;
  if t.size <> p_size then
    insert into public.ticket_events (ticket_id, type, from_value, to_value, actor_id, actor_name)
    values (p_ticket, 'size', t.size, p_size, p_actor_id, p_actor_name);
  end if;
  if t.estimate_days <> p_estimate_days then
    insert into public.ticket_events (ticket_id, type, from_value, to_value, actor_id, actor_name)
    values (p_ticket, 'estimate', t.estimate_days::text, p_estimate_days::text, p_actor_id, p_actor_name);
  end if;
  perform public.tickets_fill(t.client_id);
end $$;

-- A client's reply to something we were waiting for sends it back to work.
create or replace function public.ticket_reply(
  p_ticket uuid, p_body text, p_staff boolean, p_actor_id uuid, p_actor_name text
) returns void language plpgsql security definer set search_path = ''
as $$
declare t public.tickets := public.ticket_lock(p_ticket);
begin
  insert into public.ticket_messages (ticket_id, from_staff, author_id, author_name, body)
  values (p_ticket, p_staff, p_actor_id, p_actor_name, p_body);
  if p_staff then
    update public.tickets set last_staff_message_at = now(), first_response_at = coalesce(first_response_at, now()),
      updated_at = now() where id = p_ticket;
    return;
  end if;
  update public.tickets set last_client_message_at = now(), updated_at = now() where id = p_ticket;
  if t.status = 'waiting_on_client' then
    perform public.ticket_put(p_ticket, 'queued', p_actor_id, p_actor_name);
    perform public.tickets_fill(t.client_id);
  end if;
end $$;

-- p_order: every request that hasn't started, in the new order. They swap the
-- places they already hold, so nothing else moves and no clock changes.
create or replace function public.tickets_reorder(p_client uuid, p_order uuid[], p_actor_id uuid, p_actor_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now uuid[]; v_places integer[]; i integer; v_old integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('tickets:' || p_client::text, 0));
  select array_agg(id order by queue_position), array_agg(queue_position order by queue_position)
    into v_now, v_places
    from public.tickets where client_id = p_client and status in ('submitted', 'queued') and not started;
  if v_now is null or cardinality(p_order) <> cardinality(v_now) or not (p_order @> v_now and v_now @> p_order) then
    return jsonb_build_object('status', 'changed');
  end if;
  for i in 1 .. cardinality(p_order) loop
    v_old := array_position(v_now, p_order[i]);
    continue when v_old = i;
    update public.tickets set queue_position = v_places[i], updated_at = now() where id = p_order[i];
    insert into public.ticket_events (ticket_id, type, from_value, to_value, actor_id, actor_name)
    values (p_order[i], 'order', v_old::text, i::text, p_actor_id, p_actor_name);
  end loop;
  return jsonb_build_object('status', 'saved');
end $$;

create or replace function public.client_set_slots(p_client uuid, p_slots integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('tickets:' || p_client::text, 0));
  update public.clients set active_slots = p_slots where id = p_client;
  perform public.tickets_fill(p_client);
end $$;

-- Makes every change in the ticket live and closes it, or does neither. If a
-- live value moved since the client asked, reports it unless p_force is true.
create or replace function public.ticket_finish_change(
  p_ticket uuid, p_from text, p_actor_id uuid, p_actor_name text, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare t public.tickets := public.ticket_lock(p_ticket); c jsonb; v_now jsonb; v_conflicts jsonb := '[]';
begin
  if t.kind <> 'detail_change' then raise exception 'This is not a detail change'; end if;
  if t.status <> p_from then return jsonb_build_object('status', 'changed'); end if;
  for c in select value from jsonb_array_elements(t.changes) order by value->>'id' loop
    perform pg_advisory_xact_lock(hashtextextended((c->>'kind') || ':' || (c->>'id'), 0));
    v_now := coalesce(public.record_state(t.client_id, c->>'kind', (c->>'id')::uuid), 'null');
    if v_now <> c->'before' and v_now <> c->'after' then
      v_conflicts := v_conflicts || jsonb_build_object('kind', c->'kind', 'id', c->'id', 'current', v_now);
    end if;
  end loop;
  if v_conflicts <> '[]' and not p_force then
    return jsonb_build_object('status', 'conflict', 'conflicts', v_conflicts);
  end if;
  -- New locations and services first: the rest may point at them.
  for c in select value from jsonb_array_elements(t.changes)
    order by array_position(array['location', 'service', 'hours', 'location_services', 'settings'], value->>'kind') loop
    perform public.apply_change(t.client_id, c->>'kind', (c->>'id')::uuid, c->'after', p_actor_id, p_actor_name, t.id);
  end loop;
  perform public.ticket_put(p_ticket, 'done', p_actor_id, p_actor_name);
  update public.tickets set first_response_at = coalesce(first_response_at, now()) where id = p_ticket;
  perform public.tickets_fill(t.client_id);
  return jsonb_build_object('status', 'saved');
end $$;

-- Puts back every value this ticket changed, or none of them.
create or replace function public.ticket_revert_change(
  p_ticket uuid, p_actor_id uuid, p_actor_name text, p_force boolean default false
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare t public.tickets := public.ticket_lock(p_ticket); v public.record_versions; v_now jsonb; v_conflicts jsonb := '[]'; v_any boolean := false;
begin
  for v in select * from public.record_versions r where r.ticket_id = p_ticket and r.reverts is null
      and not exists (select 1 from public.record_versions u where u.reverts = r.id) order by r.entity_id loop
    v_any := true;
    perform pg_advisory_xact_lock(hashtextextended(v.entity || ':' || v.entity_id::text, 0));
    v_now := public.record_state(v.client_id, v.entity, v.entity_id);
    if v_now is distinct from v.after then
      v_conflicts := v_conflicts || jsonb_build_object('kind', v.entity, 'id', v.entity_id, 'current', v_now);
    end if;
  end loop;
  if not v_any then return jsonb_build_object('status', 'unchanged'); end if;
  if v_conflicts <> '[]' and not p_force then
    return jsonb_build_object('status', 'conflict', 'conflicts', v_conflicts);
  end if;
  for v in select * from public.record_versions r where r.ticket_id = p_ticket and r.reverts is null
      and not exists (select 1 from public.record_versions u where u.reverts = r.id) order by r.id desc loop
    perform public.revert_change(v.id, p_actor_id, p_actor_name, true, p_ticket);
  end loop;
  insert into public.ticket_events (ticket_id, type, actor_id, actor_name) values (p_ticket, 'reverted', p_actor_id, p_actor_name);
  return jsonb_build_object('status', 'saved');
end $$;

-- Access ----------------------------------------------------------------------
-- Clients get no direct access to any of these: size, clocks and notes are
-- DABR's. The app's server sends them only what they may see.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['work_settings', 'tickets', 'ticket_messages', 'ticket_notes', 'ticket_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    execute format('drop policy if exists "staff_select" on public.%I', t);
    execute format('create policy "staff_select" on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'ticket\_%' or p.proname like 'tickets\_%' or p.proname = 'client_set_slots') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f::text !~ '^(public\.)?(ticket_lock|ticket_put|tickets_fill)\(' then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
grant insert on public.ticket_notes to service_role;
grant update on public.work_settings to service_role;
