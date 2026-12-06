-- 16 · Apoio: Acompanhamento público da O.S.
-- Idempotente. Adiciona public_token aleatório, RPC pública get_public_service_order e atualiza service_order_lifecycle.

alter table public.service_orders
  add column if not exists public_token text;

update public.service_orders
set public_token = replace(gen_random_uuid()::text, '-', '')
where public_token is null;

alter table public.service_orders
  alter column public_token set default replace(gen_random_uuid()::text, '-', '');

alter table public.service_orders
  alter column public_token set not null;

create unique index if not exists service_orders_public_token_key
  on public.service_orders (public_token);

-- RPC pública: retorna APENAS dados não sensíveis para acompanhamento por token aleatório.
-- Proibido expor: notas internas, valores em R$, IMEI, técnico, telefone, e-mail ou IDs internos.
create or replace function public.get_public_service_order(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'number', so.number,
    'customer_first_name', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), 'Cliente'),
    'equipment_name', so.equipment_name,
    'model_name', nullif(trim(coalesce(so.brand_name || ' ', '') || coalesce(so.model_name, '')), ''),
    'status_code', st.code,
    'status_name', st.name,
    'step', case st.code
      when 'ORCAMENTO_PENDENTE' then 'recebido'
      when 'EM_ORCAMENTO' then 'em_analise'
      when 'AGUARDANDO_APROVACAO' then 'aguardando_aprovacao'
      when 'AGUARDANDO_PECA' then 'aguardando_peca'
      when 'ORCAMENTO_APROVADO' then 'em_reparo'
      when 'SERVICO_INICIADO' then 'em_reparo'
      when 'REABERTO' then 'em_reparo'
      when 'GARANTIA' then 'em_reparo'
      when 'AGUARDANDO_RETIRADA' then 'pronto'
      when 'FATURADO' then 'entregue'
      when 'FECHADO' then 'entregue'
      when 'CANCELADO' then 'cancelado'
      when 'ESTORNADO' then 'cancelado'
      else 'outros'
    end,
    'estimated_delivery_at', so.estimated_delivery_at,
    'pickup_scheduled_at', so.pickup_scheduled_at,
    'unit_name', bu.name,
    'timeline', coalesce(tl.entries, '[]'::jsonb)
  )
  from public.service_orders so
  join public.business_units bu
    on bu.id = so.business_unit_id
   and bu.type = 'TECHNICAL_ASSISTANCE'
  join public.service_order_statuses st
    on st.id = so.status_id
  left join public.customers c
    on c.id = so.customer_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'status_name', hst.name,
        'status_code', hst.code,
        'changed_at', h.changed_at
      )
      order by h.changed_at asc
    ) as entries
    from public.service_order_status_history h
    join public.service_order_statuses hst
      on hst.id = h.to_status_id
    where h.service_order_id = so.id
  ) tl on true
  where nullif(trim(p_token), '') is not null
    and so.public_token = trim(p_token)
  limit 1;
$$;

revoke all on function public.get_public_service_order(text) from public;
grant execute on function public.get_public_service_order(text) to anon, authenticated;

-- Recria service_order_lifecycle mantendo pickup_scheduled_at e adicionando public_token no fim.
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
  so.pickup_scheduled_at,
  so.public_token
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
