-- Migration: 202612010001_service_order_notes_rpc.sql
-- Description: Adiciona RPC segura e auditável para registrar anotações internas em Ordens de Serviço.

create or replace function public.add_service_order_note(
  p_service_order_id uuid,
  p_note text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  actor uuid;
  order_row public.service_orders;
  note_id uuid;
  clean_note text;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.update') then
    raise exception 'Acesso negado';
  end if;

  clean_note := nullif(trim(p_note), '');
  if clean_note is null or char_length(clean_note) < 2 or char_length(clean_note) > 2000 then
    raise exception 'Informe uma anotação interna válida';
  end if;

  select * into order_row
  from public.service_orders
  where id = p_service_order_id
    and organization_id = org;

  if not found or not public.business_unit_belongs_to_current_org(order_row.business_unit_id) then
    raise exception 'Ordem de serviço não encontrada';
  end if;

  insert into public.service_order_notes(
    organization_id,
    business_unit_id,
    service_order_id,
    note,
    internal,
    created_by
  )
  values(
    org,
    order_row.business_unit_id,
    order_row.id,
    clean_note,
    true,
    actor
  )
  returning id into note_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, new_data)
  values(
    org,
    actor,
    'SERVICE_ORDER_NOTE_ADD',
    'service_order_notes',
    note_id,
    jsonb_build_object(
      'service_order_id', order_row.id,
      'business_unit_id', order_row.business_unit_id,
      'internal', true
    )
  );

  return note_id;
end $$;

revoke all on function public.add_service_order_note(uuid, text) from public;
grant execute on function public.add_service_order_note(uuid, text) to authenticated;
