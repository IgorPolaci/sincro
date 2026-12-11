create or replace function public.register_online_order_print(
  p_order_id uuid, p_business_unit_id uuid, p_paper_width integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := public.current_organization_id();
  actor uuid := public.current_profile_id();
begin
  if org is null or actor is null or p_paper_width is null or p_paper_width not in (58, 80)
    or not coalesce(public.user_has_business_unit_access(p_business_unit_id), false)
    or not coalesce(public.has_permission('delivery.view', p_business_unit_id), false) then
    return false;
  end if;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  select org, actor, 'ONLINE_ORDER_PRINT_REQUESTED', 'online_orders', o.id,
    jsonb_build_object('business_unit_id', o.business_unit_id, 'paper_width_mm', p_paper_width)
  from public.online_orders o
  join public.business_units bu on bu.id = o.business_unit_id and bu.organization_id = o.organization_id
  where o.id = p_order_id
    and o.organization_id = org
    and o.business_unit_id = p_business_unit_id
    and bu.active
    and bu.type = 'STORE_DELIVERY';

  return found;
end;
$$;

revoke all on function public.register_online_order_print(uuid, uuid, integer) from public, anon;
grant execute on function public.register_online_order_print(uuid, uuid, integer) to authenticated;
