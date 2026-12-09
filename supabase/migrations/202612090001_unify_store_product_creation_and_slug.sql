-- Unify Loja/Delivery product creation, normalize product slugs consistently,
-- enforce unit isolation on ecommerce provisioning trigger, and support
-- internal-only vs storefront-published creation with idempotency.

alter table public.products
  add column if not exists client_request_id uuid;

create unique index if not exists products_org_unit_client_request_uidx
  on public.products (organization_id, business_unit_id, client_request_id)
  where client_request_id is not null;

create or replace function public.normalize_product_slug(p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  v_text := lower(coalesce(p_value, ''));
  v_text := translate(
    v_text,
    'áàâãäåāăąéèêëēĕėęěíìîïĩīĭįıóòôõöøōŏőúùûüũūŭůűųçćĉċčñńņňýÿŷžźżšśŝşřŕŗťţțďđğĝġģĥħĵķĺļľŀł',
    'aaaaaaaaaeeeeeeeeeiiiiiiiiiooooooooouuuuuuuuuucccccnnnnyyyzzzssssrrrtttddgggghhjklllll'
  );
  v_text := replace(replace(replace(v_text, 'æ', 'ae'), 'œ', 'oe'), 'ß', 'ss');
  v_text := regexp_replace(v_text, '[^a-z0-9]+', '-', 'g');
  v_text := trim(both '-' from v_text);
  return v_text;
end $$;

revoke all on function public.normalize_product_slug(text) from public;
grant execute on function public.normalize_product_slug(text) to authenticated;

create or replace function public.provision_ecommerce_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit_type public.business_unit_type;
  v_slug_base text;
  v_slug text;
begin
  select bu.type
  into v_unit_type
  from public.business_units bu
  where bu.id = new.business_unit_id
    and bu.organization_id = new.organization_id
    and bu.active = true;

  if v_unit_type is distinct from 'STORE_DELIVERY' then
    return new;
  end if;

  v_slug_base := trim(both '-' from left(public.normalize_product_slug(new.name), 173));
  if length(v_slug_base) < 1 then
    v_slug_base := 'produto';
  end if;
  v_slug := v_slug_base || '-' || substr(replace(new.id::text, '-', ''), 1, 6);

  insert into public.ecommerce_products (
    organization_id,
    business_unit_id,
    product_id,
    category_id,
    display_name,
    slug,
    online_price,
    is_published,
    published_at
  ) values (
    new.organization_id,
    new.business_unit_id,
    new.id,
    new.category_id,
    new.name,
    v_slug,
    null,
    false,
    null
  )
  on conflict (organization_id, business_unit_id, product_id) do nothing;

  return new;
end $$;

create or replace function public.get_public_catalog(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  unit_id uuid;
  settings_row public.delivery_settings;
  result jsonb;
begin
  select o.id, bu.id
  into org, unit_id
  from public.organizations o
  join public.business_units bu
    on bu.organization_id = o.id
   and bu.type = 'STORE_DELIVERY'
   and bu.active
  where o.catalog_slug = lower(trim(p_slug))
    and o.active
  limit 1;

  if org is null then
    raise exception 'Loja não encontrada';
  end if;

  select *
  into settings_row
  from public.delivery_settings
  where organization_id = org
    and business_unit_id = unit_id;

  select jsonb_build_object(
    'store', jsonb_build_object(
      'name', settings_row.store_name,
      'slug', lower(trim(p_slug)),
      'description', settings_row.description,
      'is_open', settings_row.is_open,
      'minimum_order', settings_row.minimum_order,
      'delivery_enabled', settings_row.delivery_enabled,
      'pickup_enabled', settings_row.pickup_enabled,
      'local_enabled', settings_row.local_enabled,
      'whatsapp', settings_row.whatsapp,
      'opening_hours', settings_row.opening_hours,
      'accent_color', settings_row.accent_color,
      'logo_path', settings_row.logo_path,
      'banner_path', settings_row.banner_path
    ),
    'zones', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', z.id,
          'name', z.name,
          'neighborhood', z.neighborhood,
          'fee', z.fee,
          'minimum_order', z.minimum_order
        )
        order by z.name
      )
      from public.delivery_zones z
      where z.organization_id = org
        and z.business_unit_id = unit_id
        and z.active
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'description', c.description
        )
        order by c.name
      )
      from public.product_categories c
      where c.organization_id = org
        and c.active
        and c.deleted_at is null
        and exists (
          select 1
          from public.ecommerce_products ep
          where ep.category_id = c.id
            and ep.business_unit_id = unit_id
            and ep.is_published
        )
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'listing_id', ep.id,
          'name', ep.display_name,
          'slug', ep.slug,
          'description', coalesce(ep.short_description, ep.description, p.description),
          'category_id', ep.category_id,
          'price', case
            when ep.promotional_price is not null
             and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
             and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
            then ep.promotional_price
            else coalesce(ep.online_price, p.sale_price)
          end,
          'regular_price', coalesce(ep.online_price, p.sale_price),
          'promotional', (
            ep.promotional_price is not null
            and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
            and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
          ),
          'available', least(
            greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)),
            coalesce(ep.max_per_order, greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)))
          ),
          'featured', ep.is_featured,
          'delivery', ep.available_for_delivery,
          'pickup', ep.available_for_pickup,
          'images', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'path', img.storage_path,
                'alt', img.alt_text,
                'primary', img.is_primary
              )
              order by img.is_primary desc, img.position
            )
            from public.ecommerce_product_images img
            where img.ecommerce_product_id = ep.id
              and img.removed_at is null
          ), '[]'::jsonb),
          'option_groups', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', g.id,
                'name', g.name,
                'minimum', g.minimum_selections,
                'maximum', g.maximum_selections,
                'options', coalesce((
                  select jsonb_agg(
                    jsonb_build_object(
                      'id', op.id,
                      'name', op.name,
                      'price_delta', op.price_delta
                    )
                    order by op.position, op.name
                  )
                  from public.ecommerce_options op
                  where op.option_group_id = g.id
                    and op.active
                ), '[]'::jsonb)
              )
              order by g.position, g.name
            )
            from public.ecommerce_option_groups g
            where g.ecommerce_product_id = ep.id
              and g.active
          ), '[]'::jsonb)
        )
        order by ep.is_featured desc, ep.sort_order, ep.display_name
      )
      from public.ecommerce_products ep
      join public.products p
        on p.id = ep.product_id
       and p.business_unit_id = ep.business_unit_id
      left join public.inventory i
        on i.organization_id = org
       and i.business_unit_id = unit_id
       and i.product_id = p.id
      left join lateral (
        select sum(ir.quantity) reserved
        from public.inventory_reservations ir
        where ir.organization_id = org
          and ir.business_unit_id = unit_id
          and ir.product_id = p.id
          and ir.status = 'ACTIVE'
          and ir.expires_at > now()
      ) r on true
      where ep.organization_id = org
        and ep.business_unit_id = unit_id
        and ep.is_published
        and p.active
        and p.deleted_at is null
    ), '[]'::jsonb)
  ) into result;

  return result;
end $$;

revoke all on function public.get_public_catalog(text) from public;
grant execute on function public.get_public_catalog(text) to anon, authenticated;

create or replace function public.create_ecommerce_product(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_request_id uuid;
  v_product_id uuid;
  v_listing_id uuid;
  v_category_id uuid;
  v_product_name text;
  v_product_sku text;
  v_barcode text;
  v_location text;
  v_is_accessory boolean;
  v_internal_description text;
  v_cost_price numeric;
  v_sale_price numeric;
  v_minimum_stock numeric;
  v_unit text;
  v_display_name_input text;
  v_slug_input text;
  v_product_slug text;
  v_online_price numeric;
  v_promotional_price numeric;
  v_max_per_order numeric;
  v_short_description text;
  v_public_description text;
  v_seo_title text;
  v_seo_description text;
  v_is_featured boolean;
  v_is_published boolean;
  v_has_storefront_config boolean;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  v_unit_id := nullif(trim(p_input->>'business_unit_id'), '')::uuid;

  if v_org is null or v_actor is null or not public.has_permission('product.create') then
    raise exception 'Acesso negado';
  end if;

  if v_unit_id is null
     or not exists (
       select 1
       from public.business_units bu
       where bu.id = v_unit_id
         and bu.organization_id = v_org
         and bu.type = 'STORE_DELIVERY'
         and bu.active = true
     )
     or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  v_product_name := trim(coalesce(p_input->>'name', ''));
  v_product_sku := trim(coalesce(p_input->>'sku', ''));
  v_barcode := nullif(trim(p_input->>'barcode'), '');
  v_location := nullif(trim(p_input->>'location'), '');
  v_is_accessory := coalesce((p_input->>'is_accessory')::boolean, false);
  v_internal_description := nullif(trim(p_input->>'internal_description'), '');
  v_cost_price := coalesce(nullif(trim(p_input->>'cost_price'), '')::numeric, 0);
  v_sale_price := nullif(trim(p_input->>'sale_price'), '')::numeric;
  v_minimum_stock := coalesce(nullif(trim(p_input->>'minimum_stock'), '')::numeric, 0);
  v_unit := coalesce(nullif(trim(p_input->>'unit'), ''), 'UN');
  v_request_id := nullif(trim(p_input->>'client_request_id'), '')::uuid;

  v_display_name_input := nullif(trim(p_input->>'display_name'), '');
  v_slug_input := nullif(trim(p_input->>'slug'), '');
  v_category_id := nullif(trim(p_input->>'category_id'), '')::uuid;
  v_online_price := nullif(trim(p_input->>'online_price'), '')::numeric;
  v_promotional_price := nullif(trim(p_input->>'promotional_price'), '')::numeric;
  v_max_per_order := nullif(trim(p_input->>'max_per_order'), '')::numeric;
  v_short_description := nullif(trim(p_input->>'short_description'), '');
  v_public_description := nullif(trim(p_input->>'description'), '');
  v_seo_title := nullif(trim(p_input->>'seo_title'), '');
  v_seo_description := nullif(trim(p_input->>'seo_description'), '');
  v_is_featured := coalesce((p_input->>'is_featured')::boolean, false);
  v_is_published := coalesce((p_input->>'is_published')::boolean, false);

  v_has_storefront_config := (
    v_is_published
    or v_is_featured
    or v_display_name_input is not null
    or v_slug_input is not null
    or v_category_id is not null
    or v_online_price is not null
    or v_promotional_price is not null
    or v_max_per_order is not null
    or v_short_description is not null
    or v_public_description is not null
    or v_seo_title is not null
    or v_seo_description is not null
  );

  if v_has_storefront_config and not public.has_permission('delivery.manage') then
    raise exception 'Acesso negado para publicar ou configurar a loja online';
  end if;

  if v_request_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_org::text || ':' || v_unit_id::text || ':' || v_request_id::text));
    select p.id, ep.id
    into v_product_id, v_listing_id
    from public.products p
    left join public.ecommerce_products ep
      on ep.product_id = p.id
     and ep.organization_id = v_org
     and ep.business_unit_id = v_unit_id
    where p.organization_id = v_org
      and p.business_unit_id = v_unit_id
      and p.client_request_id = v_request_id
    limit 1;

    if v_product_id is not null then
      return jsonb_build_object(
        'product_id', v_product_id,
        'listing_id', v_listing_id,
        'idempotent', true
      );
    end if;
  end if;

  if length(v_product_name) < 3 or length(v_product_name) > 180
     or length(v_product_sku) < 1 or length(v_product_sku) > 60
     or (v_barcode is not null and length(v_barcode) > 80)
     or (v_location is not null and length(v_location) > 80)
     or length(v_unit) < 1 or length(v_unit) > 10
     or (v_internal_description is not null and length(v_internal_description) > 2000)
     or v_sale_price is null or v_sale_price < 0
     or v_cost_price < 0
     or v_minimum_stock < 0
     or (v_online_price is not null and v_online_price < 0)
     or (v_promotional_price is not null and v_promotional_price < 0)
     or (v_max_per_order is not null and v_max_per_order <= 0)
     or (v_short_description is not null and length(v_short_description) > 300)
     or (v_public_description is not null and length(v_public_description) > 5000)
     or (v_seo_title is not null and length(v_seo_title) > 70)
     or (v_seo_description is not null and length(v_seo_description) > 170) then
    raise exception 'Dados do produto inválidos';
  end if;

  if v_promotional_price is not null and v_promotional_price > coalesce(v_online_price, v_sale_price) then
    raise exception 'O preço promocional não pode superar o preço de venda online';
  end if;

  if v_is_published and (v_display_name_input is null or length(v_display_name_input) < 2 or length(v_display_name_input) > 180 or v_online_price is null) then
    raise exception 'Nome comercial e preço online são obrigatórios para publicar no site';
  end if;

  if v_display_name_input is not null and (length(v_display_name_input) < 2 or length(v_display_name_input) > 180) then
    raise exception 'Nome comercial inválido';
  end if;

  if v_category_id is not null and not exists (
    select 1
    from public.product_categories c
    where c.id = v_category_id
      and c.organization_id = v_org
      and c.active = true
      and c.deleted_at is null
  ) then
    raise exception 'Categoria inválida';
  end if;

  if v_slug_input is not null then
    v_product_slug := public.normalize_product_slug(v_slug_input);
    if length(v_product_slug) < 2 or length(v_product_slug) > 180 or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception 'Endereço (slug) inválido';
    end if;
  end if;

  insert into public.products (
    organization_id,
    business_unit_id,
    sku,
    barcode,
    name,
    description,
    category_id,
    cost_price,
    sale_price,
    minimum_stock,
    unit,
    location,
    is_accessory,
    client_request_id,
    created_by,
    updated_by
  ) values (
    v_org,
    v_unit_id,
    v_product_sku,
    v_barcode,
    v_product_name,
    v_internal_description,
    v_category_id,
    v_cost_price,
    v_sale_price,
    v_minimum_stock,
    v_unit,
    v_location,
    v_is_accessory,
    v_request_id,
    v_actor,
    v_actor
  )
  returning id into v_product_id;

  if v_slug_input is null then
    v_product_slug := trim(both '-' from left(public.normalize_product_slug(coalesce(v_display_name_input, v_product_name)), 180));
    if v_is_published then
      if length(v_product_slug) < 2 or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
        raise exception 'Endereço (slug) inválido';
      end if;
    else
      if length(v_product_slug) < 2
         or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
         or exists (
           select 1
           from public.ecommerce_products ep
           where ep.organization_id = v_org
             and ep.business_unit_id = v_unit_id
             and ep.slug = v_product_slug
             and ep.product_id <> v_product_id
         ) then
        v_product_slug := coalesce(nullif(trim(both '-' from left(v_product_slug, 173)), ''), 'produto')
          || '-' || substr(replace(v_product_id::text, '-', ''), 1, 6);
      end if;
    end if;
  end if;

  select ep.id
  into v_listing_id
  from public.ecommerce_products ep
  where ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.product_id = v_product_id;

  if v_listing_id is null then
    insert into public.ecommerce_products (
      organization_id,
      business_unit_id,
      product_id,
      category_id,
      display_name,
      slug,
      online_price,
      is_published,
      published_at
    ) values (
      v_org,
      v_unit_id,
      v_product_id,
      v_category_id,
      coalesce(v_display_name_input, v_product_name),
      v_product_slug,
      v_online_price,
      v_is_published,
      case when v_is_published then now() else null end
    )
    returning id into v_listing_id;
  end if;

  update public.ecommerce_products
  set category_id = v_category_id,
      display_name = coalesce(v_display_name_input, v_product_name),
      slug = v_product_slug,
      online_price = v_online_price,
      promotional_price = v_promotional_price,
      short_description = v_short_description,
      description = v_public_description,
      seo_title = v_seo_title,
      seo_description = v_seo_description,
      max_per_order = v_max_per_order,
      is_featured = v_is_featured,
      is_published = v_is_published,
      published_at = case when v_is_published then now() else null end
  where id = v_listing_id;

  insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
  values (v_org, v_unit_id, v_product_id, 0)
  on conflict do nothing;

  return jsonb_build_object(
    'product_id', v_product_id,
    'listing_id', v_listing_id,
    'idempotent', false
  );
end $$;

revoke all on function public.create_ecommerce_product(jsonb) from public;
grant execute on function public.create_ecommerce_product(jsonb) to authenticated;
