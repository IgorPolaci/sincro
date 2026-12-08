-- Migration: 202612070021_os_itens_na_abertura_e_catalogo.sql
-- Description: Coluna position e constraints aditivas em service_catalog, RPCs de catálogo e RPC create_service_order_with_items.

-- 1. Evolução aditiva de service_catalog
alter table public.service_catalog
  add column if not exists position integer not null default 0;

create index if not exists service_catalog_org_active_idx
  on public.service_catalog(organization_id, active)
  where deleted_at is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.service_catalog'::regclass
      and conname = 'service_catalog_warranty_days_range_chk'
  ) then
    alter table public.service_catalog
      add constraint service_catalog_warranty_days_range_chk
      check (warranty_days between 0 and 3650) not valid;
    alter table public.service_catalog
      validate constraint service_catalog_warranty_days_range_chk;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.service_catalog'::regclass
      and conname = 'service_catalog_name_length_chk'
  ) then
    alter table public.service_catalog
      add constraint service_catalog_name_length_chk
      check (char_length(trim(name)) between 2 and 120) not valid;
    alter table public.service_catalog
      validate constraint service_catalog_name_length_chk;
  end if;
end $$;

-- 2. RPCs do catálogo de serviços
create or replace function public.upsert_service_catalog_item(
  p_id uuid default null,
  p_name text default null,
  p_description text default null,
  p_price numeric default 0,
  p_warranty_days integer default 90,
  p_estimated_minutes integer default null,
  p_active boolean default true,
  p_position integer default 0
) returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_name text;
  v_description text;
  v_price numeric(14,2);
  v_warranty integer;
  v_minutes integer;
  v_active boolean;
  v_position integer;
  v_old public.service_catalog;
  v_row public.service_catalog;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('service_catalog.manage') then
    raise exception 'Acesso negado';
  end if;

  v_name := trim(coalesce(p_name, ''));
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'O nome do serviço deve ter entre 2 e 120 caracteres';
  end if;

  v_description := nullif(trim(coalesce(p_description, '')), '');
  if v_description is not null and char_length(v_description) > 500 then
    raise exception 'A descrição deve ter no máximo 500 caracteres';
  end if;

  v_price := round(coalesce(p_price, -1), 2);
  if v_price < 0 or v_price > 10000000 then
    raise exception 'Preço do serviço inválido';
  end if;

  v_warranty := coalesce(p_warranty_days, 90);
  if v_warranty < 0 or v_warranty > 3650 then
    raise exception 'Garantia deve estar entre 0 e 3650 dias';
  end if;

  v_minutes := nullif(p_estimated_minutes, 0);
  if v_minutes is not null and (v_minutes < 1 or v_minutes > 1440) then
    raise exception 'Tempo estimado deve estar entre 1 e 1440 minutos';
  end if;

  v_active := coalesce(p_active, true);
  v_position := least(100000, greatest(0, coalesce(p_position, 0)));

  if p_id is null then
    insert into public.service_catalog (
      organization_id,
      name,
      description,
      price,
      warranty_days,
      estimated_minutes,
      active,
      position
    )
    values (
      org,
      v_name,
      v_description,
      v_price,
      v_warranty,
      v_minutes,
      v_active,
      v_position
    )
    returning * into v_row;

    insert into public.audit_logs (
      organization_id,
      user_id,
      action,
      entity,
      entity_id,
      new_data
    )
    values (
      org,
      actor,
      'SERVICE_CATALOG_CREATE',
      'service_catalog',
      v_row.id,
      to_jsonb(v_row)
    );
  else
    select * into v_old
    from public.service_catalog
    where id = p_id
      and organization_id = org
      and deleted_at is null
    for update;

    if not found then
      raise exception 'Serviço não encontrado';
    end if;

    update public.service_catalog
    set
      name = v_name,
      description = v_description,
      price = v_price,
      warranty_days = v_warranty,
      estimated_minutes = v_minutes,
      active = v_active,
      position = v_position,
      updated_at = now()
    where id = p_id
      and organization_id = org
    returning * into v_row;

    insert into public.audit_logs (
      organization_id,
      user_id,
      action,
      entity,
      entity_id,
      old_data,
      new_data
    )
    values (
      org,
      actor,
      'SERVICE_CATALOG_UPDATE',
      'service_catalog',
      v_row.id,
      to_jsonb(v_old),
      to_jsonb(v_row)
    );
  end if;

  return v_row;
exception
  when unique_violation then
    raise exception 'Já existe um serviço com este nome no catálogo.';
end $$;

revoke all on function public.upsert_service_catalog_item(uuid, text, text, numeric, integer, integer, boolean, integer) from public, anon;
grant execute on function public.upsert_service_catalog_item(uuid, text, text, numeric, integer, integer, boolean, integer) to authenticated;

create or replace function public.archive_service_catalog_item(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_old public.service_catalog;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('service_catalog.manage') then
    raise exception 'Acesso negado';
  end if;

  if p_id is null then
    raise exception 'Serviço não encontrado';
  end if;

  select * into v_old
  from public.service_catalog
  where id = p_id
    and organization_id = org
    and deleted_at is null
  for update;

  if not found then
    raise exception 'Serviço não encontrado';
  end if;

  update public.service_catalog
  set
    deleted_at = now(),
    active = false,
    updated_at = now()
  where id = p_id
    and organization_id = org;

  insert into public.audit_logs (
    organization_id,
    user_id,
    action,
    entity,
    entity_id,
    old_data,
    new_data
  )
  values (
    org,
    actor,
    'SERVICE_CATALOG_ARCHIVE',
    'service_catalog',
    p_id,
    to_jsonb(v_old),
    jsonb_build_object('deleted_at', now(), 'active', false)
  );
end $$;

revoke all on function public.archive_service_catalog_item(uuid) from public, anon;
grant execute on function public.archive_service_catalog_item(uuid) to authenticated;

-- 3. RPC transacional de abertura de O.S. com serviços e peças opcionais
create or replace function public.create_service_order_with_items(
  p_business_unit_id uuid,
  p_customer_id uuid,
  p_equipment_name text,
  p_reported_defect text,
  p_brand_name text default null,
  p_model_name text default null,
  p_serial_number text default null,
  p_imei text default null,
  p_color text default null,
  p_voltage text default null,
  p_invoice_number text default null,
  p_accessories text default null,
  p_visible_damage text default null,
  p_general_notes text default null,
  p_access_instructions text default null,
  p_assigned_technician_id uuid default null,
  p_estimated_delivery_at timestamptz default null,
  p_is_warranty boolean default false,
  p_warranty_reference_id uuid default null,
  p_services jsonb default '[]'::jsonb,
  p_parts jsonb default '[]'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_services jsonb := coalesce(p_services, '[]'::jsonb);
  v_parts jsonb := coalesce(p_parts, '[]'::jsonb);
  v_order_id uuid;
  v_item jsonb;
  v_service_id uuid;
  v_product_id uuid;
begin
  if jsonb_typeof(v_services) <> 'array' or jsonb_typeof(v_parts) <> 'array' then
    raise exception 'Lista de itens inválida';
  end if;

  if jsonb_array_length(v_services) > 30 then
    raise exception 'Máximo de 30 serviços na abertura da O.S.';
  end if;

  if jsonb_array_length(v_parts) > 30 then
    raise exception 'Máximo de 30 peças na abertura da O.S.';
  end if;

  v_order_id := public.create_service_order(
    p_business_unit_id,
    p_customer_id,
    p_equipment_name,
    p_reported_defect,
    p_brand_name,
    p_model_name,
    p_serial_number,
    p_imei,
    p_color,
    p_voltage,
    p_invoice_number,
    p_accessories,
    p_visible_damage,
    p_general_notes,
    p_access_instructions,
    p_assigned_technician_id,
    p_estimated_delivery_at,
    p_is_warranty,
    p_warranty_reference_id
  );

  for v_item in select * from jsonb_array_elements(v_services) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Dados do serviço inválidos';
    end if;

    v_service_id := nullif(trim(coalesce(v_item->>'serviceId', '')), '')::uuid;

    perform public.add_service_order_service(
      v_order_id,
      coalesce(v_item->>'description', ''),
      coalesce((v_item->>'quantity')::numeric, 0),
      coalesce((v_item->>'unitPrice')::numeric, -1),
      coalesce((v_item->>'discount')::numeric, 0),
      coalesce((v_item->>'warrantyDays')::integer, 90),
      v_service_id
    );
  end loop;

  for v_item in select * from jsonb_array_elements(v_parts) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Dados da peça inválidos';
    end if;

    v_product_id := nullif(trim(coalesce(v_item->>'productId', '')), '')::uuid;

    perform public.add_service_order_part(
      v_order_id,
      v_product_id,
      coalesce((v_item->>'quantity')::numeric, 0),
      case
        when v_item ? 'unitPrice' and nullif(trim(v_item->>'unitPrice'), '') is not null
          then (v_item->>'unitPrice')::numeric
        else null
      end,
      coalesce((v_item->>'discount')::numeric, 0)
    );
  end loop;

  return v_order_id;
end $$;

revoke all on function public.create_service_order_with_items(
  uuid, uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, timestamptz, boolean, uuid, jsonb, jsonb
) from public, anon;

grant execute on function public.create_service_order_with_items(
  uuid, uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, timestamptz, boolean, uuid, jsonb, jsonb
) to authenticated;
