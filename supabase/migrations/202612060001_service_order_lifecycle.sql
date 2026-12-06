-- 01 · Fundação: índices de histórico e view service_order_lifecycle
-- Idempotente, com security_invoker = true para respeitar RLS do usuário.

create index if not exists service_order_status_history_to_status_changed_idx
  on public.service_order_status_history (to_status_id, changed_at);

create index if not exists service_order_status_history_order_to_status_idx
  on public.service_order_status_history (service_order_id, to_status_id);

-- Semântica dos timestamps derivados do histórico (1 linha por O.S.):
-- - status_entered_at: ÚLTIMO registro (max(changed_at)) cujo to_status_id é o status atual (fallback created_at).
-- - approval_requested_at: ÚLTIMO registro (max(changed_at)) com destino AGUARDANDO_APROVACAO (reorçamentos usam o pedido mais recente).
-- - approved_at: PRIMEIRO registro (min(changed_at)) com destino ORCAMENTO_APROVADO ou SERVICO_INICIADO após o último pedido de aprovação (changed_at >= approval_requested_at).
-- - ready_at: PRIMEIRO registro (min(changed_at)) com destino AGUARDANDO_RETIRADA.
-- - delivered_at: PRIMEIRO registro (min(changed_at)) com destino FATURADO ou FECHADO.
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
  so.cancelled_at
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

comment on view public.service_order_lifecycle is
  'Ciclo de vida consolidado da O.S. (1 linha por O.S.): status_entered_at (último no status atual), approval_requested_at (último pedido), approved_at (primeiro aceite após último pedido), ready_at (primeiro pronto para retirada), delivered_at (primeiro faturado/fechado).';

revoke all on public.service_order_lifecycle from public;
grant select on public.service_order_lifecycle to authenticated;
