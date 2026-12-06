-- 09 · Relatório: Tempo em cada etapa (security invoker)
-- Idempotente. Retorna cada passagem de O.S. por status com duração em segundos.

create or replace function public.service_order_stage_durations(
  p_business_unit_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  service_order_id uuid,
  status_id uuid,
  status_code text,
  assigned_technician_id uuid,
  entered_at timestamptz,
  left_at timestamptz,
  seconds double precision
)
language sql
security invoker
set search_path = ''
as $$
  with ordered_transitions as (
    select
      h.service_order_id,
      h.to_status_id as status_id,
      st.code as status_code,
      so.assigned_technician_id,
      h.changed_at as entered_at,
      lead(h.changed_at) over (
        partition by h.service_order_id
        order by h.changed_at asc, h.id asc
      ) as left_at
    from public.service_order_status_history h
    join public.service_orders so
      on so.id = h.service_order_id
    join public.service_order_statuses st
      on st.id = h.to_status_id
    where so.business_unit_id = p_business_unit_id
  )
  select
    t.service_order_id,
    t.status_id,
    t.status_code,
    t.assigned_technician_id,
    t.entered_at,
    t.left_at,
    greatest(
      0::double precision,
      extract(epoch from (coalesce(t.left_at, now()) - t.entered_at))::double precision
    ) as seconds
  from ordered_transitions t
  where t.entered_at >= p_from
    and t.entered_at <= p_to
  order by t.entered_at asc;
$$;

revoke all on function public.service_order_stage_durations(uuid, timestamptz, timestamptz) from public;
grant execute on function public.service_order_stage_durations(uuid, timestamptz, timestamptz) to authenticated;
