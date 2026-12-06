-- 13 · Relatório: Lucro por O.S. (security invoker)
-- Idempotente. Retorna 1 linha por O.S. entregue (FATURADO/FECHADO) no período.

create or replace function public.service_order_profit(
  p_business_unit_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  service_order_id uuid,
  number text,
  customer_name text,
  equipment_name text,
  equipment_type_name text,
  assigned_technician_id uuid,
  technician_name text,
  delivered_at timestamptz,
  revenue numeric,
  parts_cost numeric,
  services_descriptions text[]
)
language sql
security invoker
set search_path = ''
as $$
  select
    l.id as service_order_id,
    l.number,
    coalesce(c.name, 'Cliente não identificado') as customer_name,
    l.equipment_name,
    coalesce(et.name, l.equipment_name) as equipment_type_name,
    l.assigned_technician_id,
    coalesce(p.name, 'Sem técnico') as technician_name,
    l.delivered_at,
    l.total as revenue,
    coalesce(parts.parts_cost, 0)::numeric as parts_cost,
    coalesce(svcs.descriptions, '{}'::text[]) as services_descriptions
  from public.service_order_lifecycle l
  join public.service_orders so
    on so.id = l.id
  left join public.customers c
    on c.id = l.customer_id
  left join public.equipment_types et
    on et.id = so.equipment_type_id
  left join public.profiles p
    on p.id = l.assigned_technician_id
  left join lateral (
    select
      coalesce(sum(sp.quantity * sp.cost_price_snapshot), 0) as parts_cost
    from public.service_order_parts sp
    where sp.service_order_id = l.id
      and sp.removed_at is null
  ) parts on true
  left join lateral (
    select
      array_agg(distinct trim(ss.description)) filter (where nullif(trim(ss.description), '') is not null) as descriptions
    from public.service_order_services ss
    where ss.service_order_id = l.id
      and ss.removed_at is null
  ) svcs on true
  where l.business_unit_id = p_business_unit_id
    and l.status_code in ('FATURADO', 'FECHADO')
    and l.delivered_at is not null
    and l.delivered_at >= p_from
    and l.delivered_at <= p_to
  order by l.delivered_at desc;
$$;

revoke all on function public.service_order_profit(uuid, timestamptz, timestamptz) from public;
grant execute on function public.service_order_profit(uuid, timestamptz, timestamptz) to authenticated;
