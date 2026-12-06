-- 15 · Apoio: Agenda de retirada
-- Idempotente. Adiciona pickup_scheduled_at, RPC schedule_service_order_pickup e atualiza service_order_lifecycle.

alter table public.service_orders
  add column if not exists pickup_scheduled_at timestamptz;

create index if not exists service_orders_unit_pickup_idx
  on public.service_orders (business_unit_id, pickup_scheduled_at)
  where pickup_scheduled_at is not null;

create or replace function public.schedule_service_order_pickup(
  p_service_order_id uuid,
  p_pickup_at timestamptz default null,
  p_note text default null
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
  note_text text;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.update') then
    raise exception 'Acesso negado';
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

  update public.service_orders
  set pickup_scheduled_at = p_pickup_at,
      updated_by = actor,
      updated_at = now()
  where id = order_row.id;

  if p_pickup_at is null then
    note_text := 'Agendamento de retirada removido';
  else
    note_text := 'Retirada agendada para ' ||
      to_char(p_pickup_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
  end if;

  if nullif(trim(p_note), '') is not null then
    note_text := note_text || ' — ' || trim(p_note);
  end if;

  insert into public.service_order_notes (
    organization_id,
    business_unit_id,
    service_order_id,
    note,
    internal,
    created_by
  ) values (
    org,
    order_row.business_unit_id,
    order_row.id,
    note_text,
    true,
    actor
  );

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
    'SERVICE_ORDER_PICKUP_SCHEDULE',
    'service_orders',
    order_row.id,
    jsonb_build_object('pickup_scheduled_at', order_row.pickup_scheduled_at),
    jsonb_build_object('pickup_scheduled_at', p_pickup_at, 'note', nullif(trim(p_note), ''))
  );
end;
$$;

revoke all on function public.schedule_service_order_pickup(uuid, timestamptz, text) from public;
grant execute on function public.schedule_service_order_pickup(uuid, timestamptz, text) to authenticated;

-- Recria service_order_lifecycle adicionando pickup_scheduled_at ao final das colunas.
create or replace view public.service_order_lifecycle
with (security_invoker = true) as
select
  so.id,
  so.organization_id,
  so.business_unit_id,
  so.number,
  so.customer_id,
  so.assigned_technician_id,
  so.equipment_name,
  so.brand_name,
  so.model_name,
  so.reported_defect,
  so.is_warranty,
  so.warranty_reference_id,
  so.total,
  so.advance_amount,
  so.estimated_delivery_at,
  so.created_at,
  so.cancellation_reason,
  so.status_id,
  st.code as status_code,
  st.name as status_name,
  st.color as status_color,
  st.is_final,
  coalesce(hist.status_entered_at, so.created_at) as status_entered_at,
  hist.approval_requested_at,
  appr.approved_at,
  hist.ready_at,
  hist.delivered_at,
  so.cancelled_at,
  so.pickup_scheduled_at
from public.service_orders so
join public.service_order_statuses st
  on st.id = so.status_id
left join lateral (
  select
    max(h.changed_at) filter (where h.to_status_id = so.status_id) as status_entered_at,
    max(h.changed_at) filter (where hst.code = 'AGUARDANDO_APROVACAO') as approval_requested_at,
    min(h.changed_at) filter (where hst.code = 'AGUARDANDO_RETIRADA') as ready_at,
    min(h.changed_at) filter (where hst.code in ('FATURADO', 'FECHADO')) as delivered_at
  from public.service_order_status_history h
  join public.service_order_statuses hst
    on hst.id = h.to_status_id
  where h.service_order_id = so.id
) hist on true
left join lateral (
  select
    min(h2.changed_at) as approved_at
  from public.service_order_status_history h2
  join public.service_order_statuses hst2
    on hst2.id = h2.to_status_id
  where h2.service_order_id = so.id
    and hist.approval_requested_at is not null
    and hst2.code in ('ORCAMENTO_APROVADO', 'SERVICO_INICIADO')
    and h2.changed_at >= hist.approval_requested_at
) appr on true;

revoke all on public.service_order_lifecycle from public;
grant select on public.service_order_lifecycle to authenticated;
