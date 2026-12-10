-- =============================================================================
-- Migration: 202612100001_public_domain_store_binding.sql
-- Propósito:
--   1. Verificar no servidor o vínculo entre catalog_slug, organização e unidade
--      STORE_DELIVERY configurados para o domínio público da vitrine.
--   2. Expor store_slug em get_public_order para isolar /pedido/[code] por domínio
--      sem expor UUIDs internos no payload público.
-- =============================================================================

create or replace function public.verify_public_store_binding(
  p_slug text,
  p_organization_id uuid default null,
  p_business_unit_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organizations o
    join public.business_units bu
      on bu.organization_id = o.id
     and bu.type = 'STORE_DELIVERY'
     and bu.active = true
    where o.active = true
      and o.catalog_slug = lower(trim(coalesce(p_slug, '')))
      and (p_organization_id is null or o.id = p_organization_id)
      and (p_business_unit_id is null or bu.id = p_business_unit_id)
  )
$$;

revoke all on function public.verify_public_store_binding(text, uuid, uuid) from public;
grant execute on function public.verify_public_store_binding(text, uuid, uuid) to anon, authenticated;

create or replace function public.get_public_order(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number,
    'code', o.public_code,
    'store_slug', org.catalog_slug,
    'customer_name', o.customer_name,
    'status', o.status,
    'fulfillment', o.fulfillment,
    'payment_method', o.payment_method,
    'subtotal', o.subtotal,
    'discount', o.discount,
    'delivery_fee', o.delivery_fee,
    'total', o.total,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'product_name', oi.product_name,
          'sku', oi.sku,
          'variation_attribute', oi.variation_attribute,
          'variation_value', oi.variation_value,
          'quantity', oi.quantity,
          'unit_price', oi.unit_price,
          'total', oi.total,
          'options', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'group_name', opt.group_name,
                'option_name', opt.option_name,
                'price_delta', opt.price_delta
              )
              order by opt.group_name, opt.option_name
            )
            from public.online_order_item_options opt
            where opt.online_order_item_id = oi.id
          ), '[]'::jsonb)
        )
        order by oi.id
      )
      from public.online_order_items oi
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.online_orders o
  join public.organizations org
    on org.id = o.organization_id
  where o.public_code = upper(trim(p_code))
  limit 1
$$;

revoke all on function public.get_public_order(text) from public;
grant execute on function public.get_public_order(text) to anon, authenticated;
