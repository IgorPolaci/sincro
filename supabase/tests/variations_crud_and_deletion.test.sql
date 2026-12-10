begin;
select plan(12);

select has_table('public', 'ecommerce_product_variations', 'tabela ecommerce_product_variations existe');
select has_table('public', 'product_deletion_requests', 'tabela product_deletion_requests existe');
select has_column('public', 'products', 'is_variation_parent', 'products.is_variation_parent existe');
select has_column('public', 'products', 'parent_product_id', 'products.parent_product_id existe');
select has_column('public', 'ecommerce_products', 'has_variations', 'ecommerce_products.has_variations existe');
select has_column('public', 'online_order_items', 'variation_id', 'online_order_items.variation_id existe');

select has_function('public', 'update_store_product', array['jsonb'], 'update_store_product(jsonb) existe');
select has_function('public', 'convert_product_to_variations', array['jsonb'], 'convert_product_to_variations(jsonb) existe');
select has_function('public', 'get_product_deletion_impact', array['uuid', 'uuid'], 'get_product_deletion_impact existe');
select has_function('public', 'delete_product_controlled', array['jsonb'], 'delete_product_controlled(jsonb) existe');
select has_function('public', 'delete_product_category_controlled', array['uuid', 'text', 'uuid'], 'delete_product_category_controlled existe');
select has_function('public', 'restore_deleted_entity', array['text', 'uuid'], 'restore_deleted_entity existe');

do $$
declare
  v_org uuid := gen_random_uuid();
  v_other_org uuid := gen_random_uuid();
  v_store_unit uuid := gen_random_uuid();
  v_tech_unit uuid := gen_random_uuid();
  v_other_store uuid := gen_random_uuid();
  v_slug text := 'loja-sucos-' || substr(replace(v_org::text, '-', ''), 1, 6);
  v_other_slug text := 'outra-loja-' || substr(replace(v_other_org::text, '-', ''), 1, 6);
  v_auth uuid := gen_random_uuid();
  v_profile uuid := gen_random_uuid();
  v_role uuid := gen_random_uuid();
  v_res jsonb;
  v_suco_prod_id uuid;
  v_suco_listing_id uuid;
  v_var_lar_id uuid;
  v_var_uva_id uuid;
  v_var_man_id uuid;
  v_var_lar_sku uuid;
  v_var_uva_sku uuid;
  v_var_man_sku uuid;
  v_grp_id uuid;
  v_opt_copo uuid;
  v_opt_garrafa uuid;
  v_other_opt uuid;
  v_zone_id uuid;
  v_coupon_id uuid;
  v_cat1 uuid;
  v_cat2 uuid;
  v_catalog jsonb;
  v_suco_card jsonb;
  v_order1 jsonb;
  v_order2 jsonb;
  v_quote jsonb;
  v_impact jsonb;
  v_del_res jsonb;
  v_simple_res jsonb;
  v_simple_prod_id uuid;
  v_simple_listing_id uuid;
  v_exit_count integer;
  v_exit_sum numeric;
  v_err text;
  v_req_id uuid := gen_random_uuid();
  v_del_req uuid := gen_random_uuid();
  v_inv_qty numeric;
  v_ep_pub boolean;
  v_old_coupon_id uuid;
begin
  insert into public.organizations (id, name, catalog_slug, active)
  values
    (v_org, 'Organização Sucos', v_slug, true),
    (v_other_org, 'Outra Organização', v_other_slug, true);

  insert into public.business_units (id, organization_id, type, code, name, active)
  values
    (v_store_unit, v_org, 'STORE_DELIVERY', 'LOJA_SUCOS', 'Loja de Sucos', true),
    (v_tech_unit, v_org, 'TECHNICAL_ASSISTANCE', 'ASSIST_SUCOS', 'Assistência', true),
    (v_other_store, v_other_org, 'STORE_DELIVERY', 'OUTRA_LOJA', 'Outra Loja', true);

  insert into public.delivery_settings (organization_id, business_unit_id, store_name, is_open, delivery_enabled, pickup_enabled, local_enabled)
  values
    (v_org, v_store_unit, 'Loja de Sucos', true, true, true, true),
    (v_other_org, v_other_store, 'Outra Loja', true, true, true, true);

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (v_auth, 'admin-sucos@example.com', '{}'::jsonb, 'authenticated', 'authenticated');

  insert into public.roles (id, organization_id, code, name)
  values (v_role, v_org, 'ADMIN_TEST', 'Admin Teste');

  insert into public.role_permissions (role_id, permission_id)
  select v_role, p.id from public.permissions p;

  insert into public.profiles (id, organization_id, auth_user_id, name, email, role_id, is_org_admin, active)
  values (v_profile, v_org, v_auth, 'Admin Sucos', 'admin-sucos@example.com', v_role, true, true);

  insert into public.user_business_units (organization_id, profile_id, business_unit_id, role_id, is_default)
  values
    (v_org, v_profile, v_store_unit, v_role, true),
    (v_org, v_profile, v_tech_unit, v_role, false);

  perform set_config('request.jwt.claims', json_build_object('sub', v_auth::text, 'role', 'authenticated')::text, true);

  -- Create categories, zone & coupon
  insert into public.product_categories (id, organization_id, name) values (gen_random_uuid(), v_org, 'Sucos Naturais') returning id into v_cat1;
  insert into public.product_categories (id, organization_id, name) values (gen_random_uuid(), v_org, 'Bebidas Geladas') returning id into v_cat2;
  insert into public.delivery_zones (id, organization_id, business_unit_id, name, neighborhood, fee, minimum_order)
  values (gen_random_uuid(), v_org, v_store_unit, 'Centro', 'Centro', 5, 10) returning id into v_zone_id;
  insert into public.coupons (id, organization_id, business_unit_id, code, discount_type, discount_value, minimum_order, usage_limit)
  values (gen_random_uuid(), v_org, v_store_unit, 'SUCO10', 'PERCENT', 10, 10, 50) returning id into v_coupon_id;

  -- Create variable product: Suco 500 ml with Laranja (4), Uva (2), Manga (0)
  v_res := public.create_ecommerce_product(jsonb_build_object(
    'business_unit_id', v_store_unit,
    'name', 'Suco 500 ml',
    'sku', 'SUCO-500-BASE',
    'cost_price', 4,
    'sale_price', 10,
    'minimum_stock', 1,
    'unit', 'UN',
    'has_variations', true,
    'variation_attribute_name', 'Sabor',
    'display_name', 'Suco 500 ml',
    'slug', 'suco-500-ml',
    'category_id', v_cat1,
    'online_price', 10,
    'is_published', true,
    'variations', jsonb_build_array(
      jsonb_build_object('attribute_value', 'Laranja', 'sku', 'SUCO-500-LAR', 'price_override', 10, 'minimum_stock', 1, 'initial_stock', 4, 'active', true),
      jsonb_build_object('attribute_value', 'Uva', 'sku', 'SUCO-500-UVA', 'price_override', 12, 'minimum_stock', 1, 'initial_stock', 2, 'active', true),
      jsonb_build_object('attribute_value', 'Manga', 'sku', 'SUCO-500-MAN', 'price_override', 14, 'minimum_stock', 1, 'initial_stock', 0, 'active', true)
    )
  ));

  v_suco_prod_id := (v_res->>'product_id')::uuid;
  v_suco_listing_id := (v_res->>'listing_id')::uuid;

  -- Check single listing created (trigger did NOT create listings for variation SKUs)
  if (select count(*) from public.ecommerce_products where organization_id = v_org and removed_at is null) <> 1 then
    raise exception 'Esperava exatamente 1 anúncio para Suco 500 ml com 3 variações';
  end if;

  select id, product_id into v_var_lar_id, v_var_lar_sku from public.ecommerce_product_variations where ecommerce_product_id = v_suco_listing_id and attribute_value = 'Laranja';
  select id, product_id into v_var_uva_id, v_var_uva_sku from public.ecommerce_product_variations where ecommerce_product_id = v_suco_listing_id and attribute_value = 'Uva';
  select id, product_id into v_var_man_id, v_var_man_sku from public.ecommerce_product_variations where ecommerce_product_id = v_suco_listing_id and attribute_value = 'Manga';

  -- Catalog check: 2 sabores disponíveis (4 Laranja, 2 Uva, 0 Manga), total = 6, min_price = 10, has_price_range = true
  v_catalog := public.get_public_catalog(v_slug);
  select elem into v_suco_card from jsonb_array_elements(v_catalog->'products') elem where (elem->>'id')::uuid = v_suco_prod_id;
  if (v_suco_card->>'available_variations_count')::int <> 2 or (v_suco_card->>'available')::numeric <> 6 or not (v_suco_card->>'has_price_range')::boolean then
    raise exception 'Vitrine inicial incorreta: %', v_suco_card;
  end if;

  -- Add optional complement group Embalagem
  insert into public.ecommerce_option_groups (id, organization_id, ecommerce_product_id, name, minimum_selections, maximum_selections)
  values (gen_random_uuid(), v_org, v_suco_listing_id, 'Embalagem', 0, 1) returning id into v_grp_id;
  insert into public.ecommerce_options (id, organization_id, option_group_id, name, price_delta)
  values (gen_random_uuid(), v_org, v_grp_id, 'Copo', 0) returning id into v_opt_copo;
  insert into public.ecommerce_options (id, organization_id, option_group_id, name, price_delta)
  values (gen_random_uuid(), v_org, v_grp_id, 'Garrafa', 3) returning id into v_opt_garrafa;

  -- Test same-SKU aggregated demand (two lines requesting 2 + 1 = 3 Uvas when only 2 exist -> MUST fail)
  v_err := null;
  begin
    perform public.create_public_order(
      v_slug, 'Cliente Teste', '11999990001', 'PICKUP', null, null, 'PIX', null, null,
      jsonb_build_array(
        jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_uva_id, 'quantity', 2, 'option_ids', jsonb_build_array(v_opt_copo)),
        jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_uva_id, 'quantity', 1, 'option_ids', jsonb_build_array(v_opt_garrafa))
      )
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%Estoque insuficiente%' then
    raise exception 'Soma de demanda do mesmo SKU entre linhas com complementos deveria bloquear: %', coalesce(v_err, 'sem erro');
  end if;

  -- Reserve all 2 Uvas with idempotent double submit
  v_order1 := public.create_public_order(
    v_slug, 'Cliente Uva', '11999990002', 'DELIVERY', v_zone_id,
    '{"street":"Rua A","number":"10","complement":"","neighborhood":"Centro"}'::jsonb,
    'PIX', null, 'SUCO10',
    jsonb_build_array(
      jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_uva_id, 'quantity', 2, 'option_ids', jsonb_build_array(v_opt_garrafa))
    ),
    null, null, null, null, null, null, v_req_id
  );
  v_order2 := public.create_public_order(
    v_slug, 'Cliente Uva', '11999990002', 'DELIVERY', v_zone_id,
    '{"street":"Rua A","number":"10","complement":"","neighborhood":"Centro"}'::jsonb,
    'PIX', null, 'SUCO10',
    jsonb_build_array(
      jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_uva_id, 'quantity', 2, 'option_ids', jsonb_build_array(v_opt_garrafa))
    ),
    null, null, null, null, null, null, v_req_id
  );
  if (v_order1->>'id') <> (v_order2->>'id') or not (v_order2->>'idempotent')::boolean then
    raise exception 'Duplo envio com client_request_id deveria ser idempotente';
  end if;

  -- Storefront now shows 1 sabor disponível (only Laranja left)
  v_catalog := public.get_public_catalog(v_slug);
  select elem into v_suco_card from jsonb_array_elements(v_catalog->'products') elem where (elem->>'id')::uuid = v_suco_prod_id;
  if (v_suco_card->>'available_variations_count')::int <> 1 or (v_suco_card->>'has_price_range')::boolean then
    raise exception 'Vitrine pós-reserva esperada 1 sabor disponível sem range, obtido: %', v_suco_card;
  end if;

  -- Cancel order -> restores 2 Uvas -> 2 sabores disponíveis
  perform public.transition_online_order((v_order1->>'id')::uuid, 'CANCELLED', 'Cancelamento teste', null);
  v_catalog := public.get_public_catalog(v_slug);
  select elem into v_suco_card from jsonb_array_elements(v_catalog->'products') elem where (elem->>'id')::uuid = v_suco_prod_id;
  if (v_suco_card->>'available_variations_count')::int <> 2 then
    raise exception 'Cancelamento deveria restaurar Uva para 2 sabores disponíveis';
  end if;

  -- Cross-store option injection MUST fail
  insert into public.ecommerce_option_groups (id, organization_id, ecommerce_product_id, name, minimum_selections, maximum_selections)
  select gen_random_uuid(), v_other_org, ep.id, 'Grupo Outra Loja', 0, 1
  from (
    with p_ins as (
      insert into public.products (organization_id, business_unit_id, sku, name, sale_price)
      values (v_other_org, v_other_store, 'OTHER-1', 'Outro Produto', 10)
      returning id
    )
    select ep.id from public.ecommerce_products ep join p_ins on ep.product_id = p_ins.id
  ) ep
  returning id into v_other_opt;

  insert into public.ecommerce_options (id, organization_id, option_group_id, name, price_delta)
  values (gen_random_uuid(), v_other_org, v_other_opt, 'Opção Outra Loja', 1)
  returning id into v_other_opt;

  v_err := null;
  begin
    perform public.create_public_order(
      v_slug, 'Cliente Teste', '11999990003', 'PICKUP', null, null, 'PIX', null, null,
      jsonb_build_array(
        jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_lar_id, 'quantity', 1, 'option_ids', jsonb_build_array(v_other_opt))
      )
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%Opção de produto inválida%' then
    raise exception 'Opção de outra loja deveria ser rejeitada: %', coalesce(v_err, 'sem erro');
  end if;

  -- PDV MUST block selling variable parent container directly
  v_err := null;
  begin
    perform public.complete_sale(
      v_store_unit, null,
      jsonb_build_array(jsonb_build_object('product_id', v_suco_prod_id, 'quantity', 1)),
      jsonb_build_array(jsonb_build_object('method', 'PIX', 'amount', 10)),
      0, null, null
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%variação específica%' then
    raise exception 'PDV deveria bloquear venda direta do produto pai de variações: %', coalesce(v_err, 'sem erro');
  end if;

  -- Category reassign delete preserves product
  perform public.delete_product_category_controlled(v_cat1, 'REASSIGN', v_cat2);
  if (select category_id from public.products where id = v_suco_prod_id) <> v_cat2 then
    raise exception 'Reatribuição de categoria falhou';
  end if;

  -- Mandatory complement impossibility guard
  perform public.update_ecommerce_option_group(v_grp_id, 'Embalagem', 2, 2, true);
  v_err := null;
  begin
    perform public.delete_ecommerce_option(v_opt_copo);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%obrigatório precisa%' then
    raise exception 'Exclusão de opção que inviabiliza grupo obrigatório deveria falhar: %', coalesce(v_err, 'sem erro');
  end if;
  -- Relax back to optional, then delete zone/coupon -> quote detects deleted zone/coupon
  perform public.update_ecommerce_option_group(v_grp_id, 'Embalagem', 0, 1, true);
  perform public.delete_delivery_zone(v_zone_id);
  perform public.delete_coupon(v_coupon_id);
  v_quote := public.quote_public_order(
    v_slug, 'DELIVERY', v_zone_id, 'SUCO10',
    jsonb_build_array(jsonb_build_object('product_id', v_suco_prod_id, 'variation_id', v_var_lar_id, 'quantity', 1, 'option_ids', jsonb_build_array()))
  );
  if (v_quote->>'valid')::boolean or jsonb_array_length(v_quote->'issues') < 2 then
    raise exception 'Quote deveria sinalizar área e cupom excluídos: %', v_quote;
  end if;

  -- Legacy simple product conversion with exact stock check
  v_simple_res := public.create_ecommerce_product(jsonb_build_object(
    'business_unit_id', v_store_unit,
    'name', 'Suco Simples',
    'sku', 'SIMP-01',
    'cost_price', 3,
    'sale_price', 9,
    'minimum_stock', 0,
    'initial_stock', 5,
    'unit', 'UN'
  ));
  v_simple_prod_id := (v_simple_res->>'product_id')::uuid;
  perform public.convert_product_to_variations(jsonb_build_object(
    'product_id', v_simple_prod_id,
    'variation_attribute_name', 'Tamanho',
    'variations', jsonb_build_array(
      jsonb_build_object('attribute_value', '300 ml', 'sku', 'SIMP-300', 'allocated_stock', 2, 'active', true),
      jsonb_build_object('attribute_value', '500 ml', 'sku', 'SIMP-500', 'allocated_stock', 3, 'active', true)
    )
  ));
  if (select quantity from public.inventory where product_id = v_simple_prod_id and business_unit_id = v_store_unit) <> 0 then
    raise exception 'Conversão deveria zerar o estoque do pai para não duplicar';
  end if;

  -- Controlled deletion 5A..5D on Suco 500 ml (published block -> unpublish -> missing checkboxes -> delete generating 2 EXIT movements totaling 6 -> Trash restore unpublished with 0 stock)
  v_err := null;
  begin
    perform public.delete_product_controlled(jsonb_build_object(
      'product_id', v_suco_prod_id,
      'confirm_delete', true,
      'confirm_stock_writeoff', true,
      'expected_stock_total', 6,
      'expected_impact_signature', (public.get_product_deletion_impact(v_suco_prod_id, null))->>'impact_signature',
      'client_request_id', gen_random_uuid()
    ));
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%Despublique este produto no site antes de excluí-lo%' then
    raise exception 'Produto publicado deveria bloquear exclusão no servidor: %', coalesce(v_err, 'sem erro');
  end if;

  -- Unpublish Suco 500 ml
  update public.ecommerce_products set is_published = false, published_at = null where id = v_suco_listing_id;

  -- Inspect impact after unpublish
  v_impact := public.get_product_deletion_impact(v_suco_prod_id, null);
  if (v_impact->>'total_physical_stock')::numeric <> 6 then
    raise exception 'Impacto esperado = 6, obtido: %', v_impact;
  end if;

  -- Missing writeoff checkbox rejected
  v_err := null;
  begin
    perform public.delete_product_controlled(jsonb_build_object(
      'product_id', v_suco_prod_id,
      'confirm_delete', true,
      'confirm_stock_writeoff', false,
      'expected_stock_total', 6,
      'expected_impact_signature', v_impact->>'impact_signature',
      'client_request_id', gen_random_uuid()
    ));
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%Autorize expressamente a baixa%' then
    raise exception 'Deveria exigir autorização explícita de baixa: %', coalesce(v_err, 'sem erro');
  end if;

  -- Execute controlled deletion (Laranja 4, Uva 2, Manga 0 -> 2 EXIT movements totaling 6)
  v_del_res := public.delete_product_controlled(jsonb_build_object(
    'product_id', v_suco_prod_id,
    'confirm_delete', true,
    'confirm_stock_writeoff', true,
    'expected_stock_total', 6,
    'expected_impact_signature', v_impact->>'impact_signature',
    'reason', 'Encerramento teste',
    'client_request_id', v_del_req
  ));

  if (v_del_res->>'exit_movements_count')::int <> 2 or (v_del_res->>'total_written_off')::numeric <> 6 then
    raise exception 'Esperava 2 saídas totalizando 6, obtido: %', v_del_res;
  end if;

  -- Idempotent retry must NOT duplicate exits
  v_del_res := public.delete_product_controlled(jsonb_build_object(
    'product_id', v_suco_prod_id,
    'confirm_delete', true,
    'confirm_stock_writeoff', true,
    'expected_stock_total', 6,
    'expected_impact_signature', v_impact->>'impact_signature',
    'reason', 'Reenvio idempotente',
    'client_request_id', v_del_req
  ));
  if not (v_del_res->>'idempotent')::boolean then
    raise exception 'Reenvio da exclusão deveria ser idempotente';
  end if;

  select count(*), coalesce(sum(-quantity), 0)
  into v_exit_count, v_exit_sum
  from public.inventory_movements
  where organization_id = v_org
    and business_unit_id = v_store_unit
    and reference_type = 'PRODUCT_DELETION'
    and product_id in (v_suco_prod_id, v_var_lar_sku, v_var_uva_sku, v_var_man_sku);

  if v_exit_count <> 2 or v_exit_sum <> 6 then
    raise exception 'Movimentos reais de saída esperados 2 totalizando 6, obtido % total %', v_exit_count, v_exit_sum;
  end if;

  -- Restore from Trash: MUST stay unpublished with stock 0
  perform public.restore_deleted_entity('products', v_suco_prod_id);
  select is_published into v_ep_pub from public.ecommerce_products where id = v_suco_listing_id;
  select coalesce(sum(quantity), 0) into v_inv_qty from public.inventory where product_id in (v_suco_prod_id, v_var_lar_sku, v_var_uva_sku, v_var_man_sku);
  if v_ep_pub or v_inv_qty <> 0 then
    raise exception 'Produto restaurado deveria ficar despublicado (%) e com estoque 0 (%)', v_ep_pub, v_inv_qty;
  end if;
end $$;

rollback;
