-- DABR Onboarding — Migration 009: one home for a client's business details
-- Run once in the Supabase SQL editor, after 008. Safe to run more than once.
-- Adds new tables and functions. Changes and deletes nothing that exists.
--
-- The live value and its history can't get out of step: the app has no direct
-- write access to these tables. Every change goes through apply_change() or
-- revert_change(), which save both together or neither.

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  address text,
  phone text,
  timezone text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, client_id)
);
create index if not exists locations_client_idx on public.locations (client_id);

-- weekly:   {"mon":[{"open":"09:00","close":"17:00"}], ..., "sun":[]}   [] = closed
-- closures: [{"date":"2026-12-25","note":"Christmas"}]
-- No row at all means we don't know the hours yet.
create table if not exists public.location_hours (
  location_id uuid primary key,
  client_id uuid not null,
  weekly jsonb not null check (jsonb_typeof(weekly) = 'object'),
  closures jsonb not null default '[]' check (jsonb_typeof(closures) = 'array'),
  updated_at timestamptz not null default now(),
  foreign key (location_id, client_id) references public.locations (id, client_id) on delete cascade
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  description text,
  price_note text,
  anything_else text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, client_id)
);
create index if not exists services_client_idx on public.services (client_id);

-- A row means "this location offers this service". Both must be the same client's.
create table if not exists public.location_services (
  location_id uuid not null,
  service_id uuid not null,
  client_id uuid not null,
  primary key (location_id, service_id),
  foreign key (location_id, client_id) references public.locations (id, client_id) on delete cascade,
  foreign key (service_id, client_id) references public.services (id, client_id) on delete cascade
);

create table if not exists public.client_settings (
  client_id uuid primary key references public.clients(id) on delete cascade,
  voice text,
  languages text[] not null default '{}',
  logo_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.record_versions (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  entity text not null check (entity in ('location', 'hours', 'service', 'location_services', 'settings')),
  entity_id uuid not null,
  before jsonb, -- null: it didn't exist
  after jsonb,
  actor_id uuid,
  actor_name text not null,
  ticket_id uuid,
  reverts bigint references public.record_versions(id),
  created_at timestamptz not null default now()
);
create index if not exists record_versions_client_idx on public.record_versions (client_id, id desc);
create index if not exists record_versions_entity_idx on public.record_versions (entity, entity_id, id desc);

-- The live value of one thing, as JSON. Null when it doesn't exist.
create or replace function public.record_state(p_client uuid, p_entity text, p_id uuid)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare v jsonb;
begin
  if p_entity = 'location' then
    select jsonb_build_object('name', name, 'address', address, 'phone', phone, 'timezone', timezone, 'active', active)
      into v from public.locations where id = p_id and client_id = p_client;
  elsif p_entity = 'hours' then
    select jsonb_build_object('weekly', weekly, 'closures', closures)
      into v from public.location_hours where location_id = p_id and client_id = p_client;
  elsif p_entity = 'service' then
    select jsonb_build_object('name', name, 'description', description, 'price_note', price_note, 'anything_else', anything_else, 'active', active)
      into v from public.services where id = p_id and client_id = p_client;
  elsif p_entity = 'location_services' then
    select coalesce(jsonb_agg(service_id order by service_id), '[]'::jsonb)
      into v from public.location_services where location_id = p_id and client_id = p_client;
  elsif p_entity = 'settings' then
    select jsonb_build_object('voice', voice, 'languages', to_jsonb(languages), 'logo_url', logo_url)
      into v from public.client_settings where client_id = p_client;
  else
    raise exception 'Unknown kind of detail: %', p_entity;
  end if;
  return v;
end $$;

-- Saves a new value and its history entry together. p_after null undoes a
-- creation: locations and services are switched off, never deleted.
-- p_check: only save if the live value still equals p_expected.
create or replace function public.apply_change(
  p_client uuid, p_entity text, p_id uuid, p_after jsonb,
  p_actor_id uuid, p_actor_name text,
  p_ticket uuid default null, p_reverts bigint default null,
  p_check boolean default false, p_expected jsonb default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_before jsonb; v_after jsonb; v_id bigint;
begin
  -- Two people changing the same thing take turns.
  perform pg_advisory_xact_lock(hashtextextended(p_entity || ':' || p_id::text, 0));
  v_before := public.record_state(p_client, p_entity, p_id);
  if p_check and v_before is distinct from p_expected then
    return jsonb_build_object('status', 'conflict', 'current', v_before);
  end if;
  v_after := p_after;

  if p_entity = 'location' then
    if v_after is null then v_after := v_before || '{"active": false}'; end if;
    insert into public.locations (id, client_id, name, address, phone, timezone, active)
    values (p_id, p_client, v_after->>'name', v_after->>'address', v_after->>'phone', v_after->>'timezone', (v_after->>'active')::boolean)
    on conflict (id) do update set name = excluded.name, address = excluded.address, phone = excluded.phone,
      timezone = excluded.timezone, active = excluded.active, updated_at = now()
      where public.locations.client_id = p_client;
  elsif p_entity = 'service' then
    if v_after is null then v_after := v_before || '{"active": false}'; end if;
    insert into public.services (id, client_id, name, description, price_note, anything_else, active)
    values (p_id, p_client, v_after->>'name', v_after->>'description', v_after->>'price_note', v_after->>'anything_else', (v_after->>'active')::boolean)
    on conflict (id) do update set name = excluded.name, description = excluded.description, price_note = excluded.price_note,
      anything_else = excluded.anything_else, active = excluded.active, updated_at = now()
      where public.services.client_id = p_client;
  elsif p_entity = 'hours' then
    if v_after is null then
      delete from public.location_hours where location_id = p_id and client_id = p_client;
    else
      insert into public.location_hours (location_id, client_id, weekly, closures)
      values (p_id, p_client, v_after->'weekly', v_after->'closures')
      on conflict (location_id) do update set weekly = excluded.weekly, closures = excluded.closures, updated_at = now()
        where public.location_hours.client_id = p_client;
    end if;
  elsif p_entity = 'location_services' then
    v_after := coalesce(v_after, '[]'::jsonb);
    delete from public.location_services where location_id = p_id and client_id = p_client;
    insert into public.location_services (location_id, service_id, client_id)
      select distinct p_id, s::uuid, p_client from jsonb_array_elements_text(v_after) s;
  elsif p_entity = 'settings' then
    if p_id <> p_client then raise exception 'Settings belong to the client itself'; end if;
    if v_after is null then
      delete from public.client_settings where client_id = p_client;
    else
      insert into public.client_settings (client_id, voice, languages, logo_url)
      values (p_client, v_after->>'voice',
        coalesce((select array_agg(l) from jsonb_array_elements_text(v_after->'languages') l), '{}'), v_after->>'logo_url')
      on conflict (client_id) do update set voice = excluded.voice, languages = excluded.languages,
        logo_url = excluded.logo_url, updated_at = now();
    end if;
  end if;

  -- Record what is really stored, and refuse if it belongs to someone else.
  v_after := public.record_state(p_client, p_entity, p_id);
  if v_after is null and p_after is not null then
    raise exception 'This detail belongs to another client';
  end if;
  if v_after is not distinct from v_before then
    return jsonb_build_object('status', 'unchanged');
  end if;
  insert into public.record_versions (client_id, entity, entity_id, before, after, actor_id, actor_name, ticket_id, reverts)
  values (p_client, p_entity, p_id, v_before, v_after, p_actor_id, p_actor_name, p_ticket, p_reverts)
  returning id into v_id;
  return jsonb_build_object('status', 'saved', 'version', v_id);
end $$;

-- Puts back the value from before one change, as a new history entry. If the
-- value changed again since, nothing is saved unless p_force is true.
create or replace function public.revert_change(
  p_version bigint, p_actor_id uuid, p_actor_name text, p_force boolean default false, p_ticket uuid default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v public.record_versions; v_now jsonb;
begin
  select * into v from public.record_versions where id = p_version;
  if not found then raise exception 'That change was not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v.entity || ':' || v.entity_id::text, 0));
  v_now := public.record_state(v.client_id, v.entity, v.entity_id);
  if v_now is distinct from v.after and not p_force then
    return jsonb_build_object('status', 'conflict', 'current', v_now, 'restores', v.before);
  end if;
  return public.apply_change(v.client_id, v.entity, v.entity_id, v.before, p_actor_id, p_actor_name, p_ticket, v.id);
end $$;

-- Access ----------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['locations','location_hours','services','location_services','client_settings','record_versions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    execute format('drop policy if exists "staff_select" on public.%I', t);
    execute format('create policy "staff_select" on public.%I for select to authenticated using ((select public.is_staff()))', t);
    execute format('drop policy if exists "member_select" on public.%I', t);
    -- History shows staff names and reasons, so it stays with staff.
    if t <> 'record_versions' then
      execute format('create policy "member_select" on public.%I for select to authenticated using (public.is_client_member(client_id))', t);
    end if;
  end loop;
end $$;

revoke all on function public.record_state(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.apply_change(uuid, text, uuid, jsonb, uuid, text, uuid, bigint, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.revert_change(bigint, uuid, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.apply_change(uuid, text, uuid, jsonb, uuid, text, uuid, bigint, boolean, jsonb) to service_role;
grant execute on function public.revert_change(bigint, uuid, text, boolean, uuid) to service_role;
