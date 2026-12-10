-- Cross-host business-unit handoff.
-- The payload is encrypted by the application; this table stores no plaintext
-- Supabase session. A code hash is consumed atomically and expires quickly.

create table public.business_unit_handoffs (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  business_unit_id uuid not null references public.business_units(id) on delete cascade,
  destination text not null check (destination in ('ASSISTANCE', 'DELIVERY')),
  browser_binding text not null,
  encrypted_payload text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index business_unit_handoffs_expiry_idx
  on public.business_unit_handoffs (expires_at)
  where consumed_at is null;

alter table public.business_unit_handoffs enable row level security;

create or replace function public.issue_business_unit_handoff(
  p_code_hash text,
  p_business_unit_id uuid,
  p_destination text,
  p_browser_binding text,
  p_encrypted_payload text,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sessão inválida';
  end if;

  if p_destination not in ('ASSISTANCE', 'DELIVERY')
    or length(trim(coalesce(p_code_hash, ''))) < 40
    or length(trim(coalesce(p_browser_binding, ''))) < 40
    or length(trim(coalesce(p_encrypted_payload, ''))) < 40
    or p_expires_at <= now()
    or p_expires_at > now() + interval '5 minutes' then
    raise exception 'Handoff inválido';
  end if;

  select * into v_profile
  from public.profiles
  where auth_user_id = auth.uid()
    and active = true
    and deleted_at is null
  limit 1;

  if v_profile.id is null
    or not public.user_has_business_unit_access(p_business_unit_id)
    or not exists (
      select 1 from public.business_units bu
      where bu.id = p_business_unit_id
        and bu.organization_id = v_profile.organization_id
        and bu.active = true
        and ((p_destination = 'DELIVERY' and bu.type = 'STORE_DELIVERY')
          or (p_destination = 'ASSISTANCE' and bu.type = 'TECHNICAL_ASSISTANCE'))
    ) then
    raise exception 'Unidade operacional não autorizada';
  end if;

  insert into public.business_unit_handoffs (
    code_hash,
    auth_user_id,
    organization_id,
    business_unit_id,
    destination,
    browser_binding,
    encrypted_payload,
    expires_at
  ) values (
    lower(trim(p_code_hash)),
    auth.uid(),
    v_profile.organization_id,
    p_business_unit_id,
    p_destination,
    lower(trim(p_browser_binding)),
    p_encrypted_payload,
    p_expires_at
  );

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_profile.organization_id,
    v_profile.id,
    'BUSINESS_UNIT_HANDOFF_ISSUED',
    'business_units',
    p_business_unit_id,
    jsonb_build_object('destination', p_destination, 'expires_at', p_expires_at)
  );

  return true;
end;
$$;

create or replace function public.consume_business_unit_handoff(
  p_code_hash text,
  p_destination text,
  p_browser_binding text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload text;
begin
  if p_destination not in ('ASSISTANCE', 'DELIVERY') then
    return null;
  end if;

  update public.business_unit_handoffs
  set consumed_at = now()
  where code_hash = lower(trim(coalesce(p_code_hash, '')))
    and destination = p_destination
    and browser_binding = lower(trim(coalesce(p_browser_binding, '')))
    and consumed_at is null
    and expires_at > now()
  returning encrypted_payload into v_payload;

  return v_payload;
end;
$$;

revoke all on function public.issue_business_unit_handoff(text, uuid, text, text, text, timestamptz) from public;
revoke all on function public.consume_business_unit_handoff(text, text, text) from public;
grant execute on function public.issue_business_unit_handoff(text, uuid, text, text, text, timestamptz) to authenticated;
grant execute on function public.consume_business_unit_handoff(text, text, text) to anon, authenticated;
