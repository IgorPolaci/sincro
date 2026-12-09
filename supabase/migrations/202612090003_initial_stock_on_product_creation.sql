-- Support optional initial stock (with audited INITIAL inventory_movement) during
-- Store/Delivery product creation while preserving all unit isolation and validation rules.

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
  v_movement_id uuid;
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
  v_initial_stock numeric;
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

  if v_org is null or v_actor is null then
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

  if not public.has_permission('product.create', v_unit_id) then
    raise exception 'Acesso negado';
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
  v_initial_stock := coalesce(nullif(trim(p_input->>'initial_stock'), '')::numeric, 0);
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

  if v_has_storefront_config and not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado para publicar ou configurar a loja online';
  end if;

  if v_initial_stock < 0 or v_initial_stock > 999999999 then
    raise exception 'Estoque inicial inválido';
  end if;

  if v_initial_stock > 0 and not public.has_permission('inventory.entry', v_unit_id) then
    raise exception 'Acesso negado para registrar estoque inicial';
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
     and ep.removed_at is null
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
    organization_id, business_unit_id, sku, barcode, name, description, category_id,
    cost_price, sale_price, minimum_stock, unit, location, is_accessory, client_request_id, created_by, updated_by
  ) values (
    v_org, v_unit_id, v_product_sku, v_barcode, v_product_name, v_internal_description, v_category_id,
    v_cost_price, v_sale_price, v_minimum_stock, v_unit, v_location, v_is_accessory, v_request_id, v_actor, v_actor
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
             and ep.removed_at is null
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
    and ep.product_id = v_product_id
    and ep.removed_at is null;

  if v_listing_id is null then
    insert into public.ecommerce_products (
      organization_id, business_unit_id, product_id, category_id,
      display_name, slug, online_price, is_published, published_at
    ) values (
      v_org, v_unit_id, v_product_id, v_category_id,
      coalesce(v_display_name_input, v_product_name), v_product_slug, v_online_price,
      v_is_published, case when v_is_published then now() else null end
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

  if v_initial_stock > 0 then
    insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
    values (v_org, v_unit_id, v_product_id, v_initial_stock)
    on conflict (organization_id, business_unit_id, product_id) do update
      set quantity = public.inventory.quantity + excluded.quantity,
          updated_at = now();

    insert into public.inventory_movements (
      organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
      reference_type, reference_id, reason, created_by
    ) values (
      v_org, v_unit_id, v_product_id, 'INITIAL', v_initial_stock, 0, v_initial_stock,
      'PRODUCT', v_product_id, 'Estoque inicial no cadastro do produto', v_actor
    )
    returning id into v_movement_id;

    insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
    values (
      v_org,
      v_actor,
      'INVENTORY_INITIAL',
      'inventory_movements',
      v_movement_id,
      jsonb_build_object(
        'business_unit_id', v_unit_id,
        'product_id', v_product_id,
        'quantity', v_initial_stock,
        'type', 'INITIAL'
      )
    );
  else
    insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
    values (v_org, v_unit_id, v_product_id, 0)
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'product_id', v_product_id,
    'listing_id', v_listing_id,
    'idempotent', false
  );
end $$;

revoke all on function public.create_ecommerce_product(jsonb) from public;
grant execute on function public.create_ecommerce_product(jsonb) to authenticated;
