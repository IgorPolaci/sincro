-- 19 · Edição dos dados da O.S. (equipamento, defeito, técnico, prazo, garantia)
-- Idempotente. Permite atualizar dados operacionais da entrada sem alterar o cliente.

create or replace function public.update_service_order_details(
  p_service_order_id uuid,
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
  p_assigned_technician_id uuid default null,
  p_estimated_delivery_at timestamptz default null,
  p_is_warranty boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  order_row public.service_orders;
  v_equipment_name text := trim(coalesce(p_equipment_name, ''));
  v_reported_defect text := trim(coalesce(p_reported_defect, ''));
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.update') then
    raise exception 'Acesso negado';
  end if;

  if length(v_equipment_name) < 2 then
    raise exception 'Informe o equipamento';
  end if;

  if length(v_reported_defect) < 5 then
    raise exception 'Descreva o defeito relatado';
  end if;

  select * into order_row
  from public.service_orders
  where id = p_service_order_id
    and organization_id = org
  for update;

  if not found then
    raise exception 'Ordem de serviço não encontrada';
  end if;

  if not exists (
    select 1
    from public.business_units bu
    where bu.id = order_row.business_unit_id
      and bu.organization_id = org
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active
  ) then
    raise exception 'Unidade de assistência técnica inválida';
  end if;

  if p_assigned_technician_id is not null and not exists (
    select 1
    from public.profiles p
    where p.id = p_assigned_technician_id
      and p.organization_id = org
      and p.active
  ) then
    raise exception 'Técnico inválido';
  end if;

  update public.service_orders
  set
    equipment_name = v_equipment_name,
    brand_name = nullif(trim(p_brand_name), ''),
    model_name = nullif(trim(p_model_name), ''),
    serial_number = nullif(trim(p_serial_number), ''),
    imei = nullif(trim(p_imei), ''),
    color = nullif(trim(p_color), ''),
    voltage = nullif(trim(p_voltage), ''),
    invoice_number = nullif(trim(p_invoice_number), ''),
    accessories = nullif(trim(p_accessories), ''),
    reported_defect = v_reported_defect,
    visible_damage = nullif(trim(p_visible_damage), ''),
    general_notes = nullif(trim(p_general_notes), ''),
    assigned_technician_id = p_assigned_technician_id,
    estimated_delivery_at = p_estimated_delivery_at,
    is_warranty = coalesce(p_is_warranty, false),
    updated_by = actor,
    updated_at = now()
  where id = order_row.id;

  insert into public.audit_logs (
    organization_id,
    user_id,
    action,
    entity,
    entity_id,
    old_data,
    new_data
  ) values (
    org,
    actor,
    'SERVICE_ORDER_DETAILS_UPDATE',
    'service_orders',
    order_row.id,
    jsonb_build_object(
      'equipment_name', order_row.equipment_name,
      'brand_name', order_row.brand_name,
      'model_name', order_row.model_name,
      'serial_number', order_row.serial_number,
      'imei', order_row.imei,
      'color', order_row.color,
      'voltage', order_row.voltage,
      'invoice_number', order_row.invoice_number,
      'accessories', order_row.accessories,
      'reported_defect', order_row.reported_defect,
      'visible_damage', order_row.visible_damage,
      'general_notes', order_row.general_notes,
      'assigned_technician_id', order_row.assigned_technician_id,
      'estimated_delivery_at', order_row.estimated_delivery_at,
      'is_warranty', order_row.is_warranty
    ),
    jsonb_build_object(
      'equipment_name', v_equipment_name,
      'brand_name', nullif(trim(p_brand_name), ''),
      'model_name', nullif(trim(p_model_name), ''),
      'serial_number', nullif(trim(p_serial_number), ''),
      'imei', nullif(trim(p_imei), ''),
      'color', nullif(trim(p_color), ''),
      'voltage', nullif(trim(p_voltage), ''),
      'invoice_number', nullif(trim(p_invoice_number), ''),
      'accessories', nullif(trim(p_accessories), ''),
      'reported_defect', v_reported_defect,
      'visible_damage', nullif(trim(p_visible_damage), ''),
      'general_notes', nullif(trim(p_general_notes), ''),
      'assigned_technician_id', p_assigned_technician_id,
      'estimated_delivery_at', p_estimated_delivery_at,
      'is_warranty', coalesce(p_is_warranty, false)
    )
  );
end;
$$;

revoke all on function public.update_service_order_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, uuid, timestamptz, boolean
) from public;

grant execute on function public.update_service_order_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, uuid, timestamptz, boolean
) to authenticated;
