begin;
select plan(12);

select has_column(
  'public',
  'products',
  'client_request_id',
  'products possui client_request_id para idempotência no cadastro'
);

select has_function(
  'public',
  'normalize_product_slug',
  array['text'],
  'normalize_product_slug(text) existe'
);

select has_function(
  'public',
  'create_ecommerce_product',
  array['jsonb'],
  'create_ecommerce_product(jsonb) existe'
);

select ok(
  (select prosecdef from pg_proc where oid = 'public.create_ecommerce_product(jsonb)'::regprocedure),
  'create_ecommerce_product executa com SECURITY DEFINER controlado'
);

select ok(
  (select proconfig @> array['search_path='] from pg_proc where oid = 'public.create_ecommerce_product(jsonb)'::regprocedure),
  'create_ecommerce_product fixa search_path vazio'
);

select ok(
  not has_function_privilege('anon', 'public.create_ecommerce_product(jsonb)', 'EXECUTE'),
  'anon não executa create_ecommerce_product'
);

select is(
  public.normalize_product_slug('  Cabo USB-C / Áudio 2 m  '),
  'cabo-usb-c-audio-2-m',
  'normalize_product_slug normaliza acentos, barras e espaços corretamente'
);

-- Testes funcionais com usuários e unidades reais em transação revertida
do $$
declare
  v_org uuid := gen_random_uuid();
  v_store_unit uuid := gen_random_uuid();
  v_tech_unit uuid := gen_random_uuid();
  v_admin_auth uuid := gen_random_uuid();
  v_admin_profile uuid := gen_random_uuid();
  v_admin_role uuid := gen_random_uuid();
  v_stock_auth uuid := gen_random_uuid();
  v_stock_profile uuid := gen_random_uuid();
  v_stock_role uuid := gen_random_uuid();
  v_perm_create uuid;
  v_req_id uuid := gen_random_uuid();
  v_res1 jsonb;
  v_res2 jsonb;
  v_res_internal jsonb;
  v_tech_product uuid := gen_random_uuid();
  v_catalog jsonb;
begin
  insert into public.organizations (id, name, catalog_slug, active)
  values (v_org, 'Org Loja Teste', 'org-loja-' || substr(replace(v_org::text, '-', ''), 1, 8), true);

  insert into public.business_units (id, organization_id, type, code, name, active)
  values
    (v_store_unit, v_org, 'STORE_DELIVERY', 'LOJA_TEST', 'Loja Teste', true),
    (v_tech_unit, v_org, 'TECHNICAL_ASSISTANCE', 'ASSIST_TEST', 'Assistência Teste', true);

  insert into public.delivery_settings (organization_id, business_unit_id, store_name, is_open)
  values (v_org, v_store_unit, 'Loja Teste', true);

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_admin_auth, 'admin-ec-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated'),
    (v_stock_auth, 'stock-ec-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated');

  insert into public.profiles (id, auth_user_id, organization_id, name, email)
  values
    (v_admin_profile, v_admin_auth, v_org, 'Admin Teste', 'admin-ec-test@example.com'),
    (v_stock_profile, v_stock_auth, v_org, 'Estoquista Teste', 'stock-ec-test@example.com');

  insert into public.roles (id, organization_id, name, description, is_system_role)
  values
    (v_admin_role, v_org, 'ADMIN', 'Administrador', true),
    (v_stock_role, v_org, 'ESTOQUISTA', 'Estoquista', true);

  select id into v_perm_create from public.permissions where code = 'product.create';
  if v_perm_create is not null then
    insert into public.role_permissions (role_id, permission_id) values (v_stock_role, v_perm_create);
  end if;

  insert into public.user_roles (user_id, role_id)
  values
    (v_admin_profile, v_admin_role),
    (v_stock_profile, v_stock_role);

  -- 1) Isolamento: produto criado em TECHNICAL_ASSISTANCE não cria anúncio em ecommerce_products
  insert into public.products (
    id, organization_id, business_unit_id, sku, name, sale_price, cost_price, minimum_stock, unit, created_by, updated_by
  ) values (
    v_tech_product, v_org, v_tech_unit, 'TECH-PECA-01', 'Tela Original', 199.90, 90.00, 1, 'UN', v_admin_profile, v_admin_profile
  );

  if exists (select 1 from public.ecommerce_products where product_id = v_tech_product) then
    raise exception 'FALHA_ISOLAMENTO_TRIGGER_ECOMMERCE';
  end if;

  -- 2) Admin cria produto publicado com barcode com zeros iniciais, localização, is_accessory e descrições distintas
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_res1 := public.create_ecommerce_product(jsonb_build_object(
    'business_unit_id', v_store_unit,
    'name', 'Cabo USB-C / Áudio 2 m',
    'sku', 'CABO-2M-01',
    'barcode', '00789123456',
    'location', 'Prateleira A2',
    'is_accessory', true,
    'internal_description', 'Descrição interna exclusiva',
    'cost_price', 15,
    'sale_price', 39.90,
    'minimum_stock', 2,
    'unit', 'UN',
    'client_request_id', v_req_id,
    'display_name', 'Cabo USB-C / Áudio 2 m',
    'slug', 'Cabo USB-C / Áudio 2 m',
    'online_price', 44.90,
    'description', 'Descrição pública exclusiva da vitrine',
    'is_published', true
  ));

  -- 3) Reenvio com mesmo client_request_id retorna exatamente o mesmo produto e anúncio
  v_res2 := public.create_ecommerce_product(jsonb_build_object(
    'business_unit_id', v_store_unit,
    'name', 'Cabo USB-C / Áudio 2 m',
    'sku', 'CABO-2M-01',
    'sale_price', 39.90,
    'client_request_id', v_req_id,
    'display_name', 'Cabo USB-C / Áudio 2 m',
    'slug', 'cabo-usb-c-audio-2-m',
    'online_price', 44.90,
    'is_published', true
  ));

  if (v_res1->>'product_id') <> (v_res2->>'product_id')
     or (v_res1->>'listing_id') <> (v_res2->>'listing_id')
     or coalesce((v_res2->>'idempotent')::boolean, false) is not true then
    raise exception 'FALHA_IDEMPOTENCIA';
  end if;

  -- 4) Conflito de slug duplicado lança 23505
  begin
    perform public.create_ecommerce_product(jsonb_build_object(
      'business_unit_id', v_store_unit,
      'name', 'Outro Produto',
      'sku', 'OUTRO-SKU-01',
      'sale_price', 20,
      'display_name', 'Outro Produto',
      'slug', 'cabo-usb-c-audio-2-m',
      'online_price', 25,
      'is_published', true
    ));
    raise exception 'FALHA_CONFLITO_SLUG_ESPERADO';
  exception
    when sqlstate '23505' then
      null;
  end;

  reset role;

  -- Validar campos persistidos
  if not exists (
    select 1 from public.products
    where id = (v_res1->>'product_id')::uuid
      and barcode = '00789123456'
      and location = 'Prateleira A2'
      and is_accessory = true
      and description = 'Descrição interna exclusiva'
  ) then
    raise exception 'FALHA_CAMPOS_INTERNOS';
  end if;

  if not exists (
    select 1 from public.ecommerce_products
    where id = (v_res1->>'listing_id')::uuid
      and slug = 'cabo-usb-c-audio-2-m'
      and online_price = 44.90
      and description = 'Descrição pública exclusiva da vitrine'
      and is_published = true
  ) then
    raise exception 'FALHA_CAMPOS_VITRINE';
  end if;

  -- 5) Perfil restrito (product.create sem ecommerce.manage) cria interno e falha ao tentar publicar
  perform set_config('request.jwt.claim.sub', v_stock_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_res_internal := public.create_ecommerce_product(jsonb_build_object(
    'business_unit_id', v_store_unit,
    'name', 'Produto Uso Interno',
    'sku', 'INT-STOCK-01',
    'sale_price', 19.90,
    'is_published', false
  ));

  if v_res_internal->>'product_id' is null then
    raise exception 'FALHA_CADASTRO_INTERNO_PERFIL_RESTRITO';
  end if;

  begin
    perform public.create_ecommerce_product(jsonb_build_object(
      'business_unit_id', v_store_unit,
      'name', 'Tentativa Publicação',
      'sku', 'INT-PUB-02',
      'sale_price', 19.90,
      'display_name', 'Tentativa Publicação',
      'slug', 'tentativa-publicacao',
      'online_price', 22.00,
      'is_published', true
    ));
    raise exception 'FALHA_BLOQUEIO_PERFIL_RESTRITO';
  exception
    when others then
      if sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  reset role;

  -- 6) Catálogo público exibe o publicado (44.90) e omite o rascunho interno
  select public.get_public_catalog(o.catalog_slug)
  into v_catalog
  from public.organizations o
  where o.id = v_org;

  if jsonb_array_length(v_catalog->'products') <> 1
     or (v_catalog->'products'->0->>'slug') <> 'cabo-usb-c-audio-2-m'
     or ((v_catalog->'products'->0->>'price')::numeric) <> 44.90 then
    raise exception 'FALHA_CATALOGO_PUBLICO: %', v_catalog::text;
  end if;
end $$;

select pass('isolamento da Assistência confirmado: produto técnico não cria anúncio no e-commerce');
select pass('persistência completa, zeros iniciais, descrições distintas e idempotência confirmadas');
select pass('conflito único de slug e proteção de permissão (product.create vs ecommerce.manage) confirmados');
select pass('catálogo público omite item interno e exibe item publicado com preço online independente');
select pass('normalização e ciclo completo validados com sucesso');

select * from finish();
rollback;
