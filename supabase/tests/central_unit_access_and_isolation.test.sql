begin;
select plan(10);

select has_table(
  'public',
  'profile_business_unit_permission_overrides',
  'tabela profile_business_unit_permission_overrides existe'
);

select has_column(
  'public',
  'profile_business_units',
  'role_id',
  'profile_business_units possui role_id para perfil por loja'
);

select has_column(
  'public',
  'ecommerce_products',
  'removed_at',
  'ecommerce_products possui removed_at para quarentena não destrutiva'
);

select has_function(
  'public',
  'admin_create_profile_v2',
  array['uuid', 'text', 'text', 'text', 'boolean', 'jsonb', 'boolean'],
  'admin_create_profile_v2 existe'
);

select has_function(
  'public',
  'admin_update_profile_v2',
  array['uuid', 'text', 'text', 'boolean', 'jsonb'],
  'admin_update_profile_v2 existe'
);

do $$
declare
  v_org uuid;
  v_other_org uuid;
  v_tech_unit uuid;
  v_store_unit uuid;
  v_other_unit uuid;
  v_admin_auth uuid := gen_random_uuid();
  v_multi_auth uuid := gen_random_uuid();
  v_zero_auth uuid := gen_random_uuid();
  v_admin_profile uuid;
  v_multi_profile uuid;
  v_zero_profile uuid;
  v_tech_prod_id uuid;
  v_store_prod_id uuid;
  v_quarantined_listing uuid;
  v_valid_listing uuid;
  v_catalog jsonb;
  v_tech_perms text[];
  v_store_perms text[];
begin
  insert into auth.users (id, email) values
    (v_admin_auth, 'admin-central-' || v_admin_auth::text || '@test.local'),
    (v_multi_auth, 'multi-central-' || v_multi_auth::text || '@test.local'),
    (v_zero_auth, 'zero-central-' || v_zero_auth::text || '@test.local');

  v_org := public.bootstrap_organization('Org Central Test', v_admin_auth, 'Admin Central', 'admin@central.test');

  select id into v_admin_profile from public.profiles where organization_id = v_org and auth_user_id = v_admin_auth;
  select id into v_tech_unit from public.business_units where organization_id = v_org and type = 'TECHNICAL_ASSISTANCE';
  select id into v_store_unit from public.business_units where organization_id = v_org and type = 'STORE_DELIVERY';

  -- Outra organização para teste de isolamento cross-org
  insert into public.organizations (name) values ('Outra Org') returning id into v_other_org;
  insert into public.business_units (organization_id, type, code, name)
  values (v_other_org, 'STORE_DELIVERY', 'DELIVERY', 'Loja Outra Org')
  returning id into v_other_unit;

  -- Como admin autenticado, cria colaborador com O.S.-only na Assistência e Pedidos-only no Delivery
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_multi_profile := public.admin_create_profile_v2(
    v_multi_auth,
    'Colaborador Multi',
    'multi@central.test',
    '11999990000',
    false,
    jsonb_build_array(
      jsonb_build_object(
        'business_unit_id', v_tech_unit,
        'role_code', 'ATENDENTE',
        'overrides', jsonb_build_object(
          'customer.view', false,
          'customer.create', false,
          'customer.update', false,
          'product.view', false,
          'inventory.view', false,
          'quote.view', false,
          'quote.create', false,
          'quote.update', false,
          'sale.view', false,
          'sale.create', false,
          'receipt.view', false,
          'receipt.create', false,
          'monitoring.view', false
        )
      ),
      jsonb_build_object(
        'business_unit_id', v_store_unit,
        'role_code', 'ATENDENTE',
        'overrides', jsonb_build_object(
          'customer.view', false,
          'customer.create', false,
          'customer.update', false,
          'product.view', false,
          'inventory.view', false,
          'quote.view', false,
          'quote.create', false,
          'quote.update', false,
          'sale.view', false,
          'sale.create', false,
          'ecommerce.manage', false,
          'delivery_settings.manage', false
        )
      )
    ),
    false
  );

  -- Cria usuário sem vínculos (zero lojas)
  v_zero_profile := public.admin_create_profile_v2(
    v_zero_auth,
    'Sem Lojas',
    'zero@central.test',
    null,
    false,
    '[]'::jsonb,
    false
  );

  -- Admin cria produtos com mesmo SKU em Assistência e em Delivery para validar trigger e isolamento
  insert into public.products (organization_id, business_unit_id, sku, name, cost_price, sale_price, active)
  values
    (v_org, v_tech_unit, 'SAME-SKU-99', 'Tela Interna Assistência', 100, 250, true)
  returning id into v_tech_prod_id;

  insert into public.products (organization_id, business_unit_id, sku, name, cost_price, sale_price, active)
  values
    (v_org, v_store_unit, 'SAME-SKU-99', 'Cabo Delivery Mesmo SKU', 20, 49.90, true)
  returning id into v_store_prod_id;

  -- Trigger deve bloquear criação de anúncio Delivery ligado ao produto da Assistência
  begin
    insert into public.ecommerce_products (
      organization_id, business_unit_id, product_id, display_name, slug, online_price, is_published
    ) values (
      v_org, v_store_unit, v_tech_prod_id, 'Tela Vazada', 'tela-vazada', 250, true
    );
    raise exception 'FALHA_TRIGGER_UNIDADE_ECOMMERCE';
  exception
    when others then
      if sqlerrm not like '%mesma loja%' and sqlerrm not like '%Assistência%' and sqlerrm not like '%unidade%' then
        raise;
      end if;
  end;

  -- Anúncio válido na Delivery deve aparecer no catálogo público
  insert into public.ecommerce_products (
    organization_id, business_unit_id, product_id, display_name, slug, online_price, is_published
  ) values (
    v_org, v_store_unit, v_store_prod_id, 'Cabo Delivery Válido', 'cabo-delivery-valido', 49.90, true
  )
  returning id into v_valid_listing;

  -- Serviço exclusivo da Assistência: bloqueia STORE_DELIVERY, permite TECHNICAL_ASSISTANCE
  begin
    perform public.upsert_service_catalog_item(
      null, 'Serviço Proibido no Delivery', null, 120, 90, null, true, 0, v_store_unit
    );
    raise exception 'FALHA_BLOQUEIO_SERVICO_DELIVERY';
  exception
    when others then
      if sqlerrm not like '%Assistência%' and sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  perform public.upsert_service_catalog_item(
    null, 'Troca de Conector', 'Serviço técnico', 150, 90, 45, true, 0, v_tech_unit
  );

  -- Protege último admin ativo contra rebaixamento
  begin
    perform public.admin_update_profile_v2(v_admin_profile, 'Admin Central', '', false, '[]'::jsonb);
    raise exception 'FALHA_GUARD_ULTIMO_ADMIN';
  exception
    when others then
      if sqlerrm not like '%próprio perfil%' and sqlerrm not like '%administrador ativo%' then
        raise;
      end if;
  end;

  reset role;

  -- Simula anúncio legado em quarentena (removed_at preenchido) com trigger desabilitado só para semear legado
  alter table public.ecommerce_products disable trigger enforce_ecommerce_product_unit_match;
  insert into public.ecommerce_products (
    organization_id, business_unit_id, product_id, display_name, slug, online_price, is_published, removed_at, removal_reason
  ) values (
    v_org, v_store_unit, v_tech_prod_id, 'Legado Quarentena', 'legado-quarentena', 99, true, now(), 'ECOMMERCE_LISTING_QUARANTINED'
  )
  returning id into v_quarantined_listing;
  alter table public.ecommerce_products enable trigger enforce_ecommerce_product_unit_match;

  -- Usuário com zero vínculos NÃO recebe acesso automático a nenhuma unidade
  perform set_config('request.jwt.claim.sub', v_zero_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  if public.user_has_business_unit_access(v_tech_unit) or public.user_has_business_unit_access(v_store_unit) then
    raise exception 'FALHA_ZERO_VINCULOS_NAO_CONCEDE_ACESSO';
  end if;
  if public.is_org_admin() then
    raise exception 'FALHA_ZERO_NAO_ADMIN';
  end if;

  reset role;

  -- Usuário multi-loja vê apenas O.S. na Assistência e apenas Pedidos no Delivery, sem PDV e sem admin
  perform set_config('request.jwt.claim.sub', v_multi_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_tech_perms := public.my_permissions(v_tech_unit);
  v_store_perms := public.my_permissions(v_store_unit);

  if not ('service_order.view' = any(v_tech_perms)) or ('sale.view' = any(v_tech_perms)) then
    raise exception 'FALHA_PERMISSOES_ASSISTENCIA: %', v_tech_perms;
  end if;
  if not ('delivery.view' = any(v_store_perms)) or ('sale.view' = any(v_store_perms)) or ('ecommerce.manage' = any(v_store_perms)) then
    raise exception 'FALHA_PERMISSOES_DELIVERY: %', v_store_perms;
  end if;
  if public.has_permission('user.manage') or public.user_has_business_unit_access(v_other_unit) then
    raise exception 'FALHA_ISOLAMENTO_GLOBAL_OU_CROSS_ORG';
  end if;

  reset role;

  -- Admin revoga somente Delivery durante a sessão; Assistência continua acessível
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  perform public.admin_update_profile_v2(
    v_multi_profile,
    'Colaborador Multi',
    '11999990000',
    false,
    jsonb_build_array(
      jsonb_build_object('business_unit_id', v_tech_unit, 'role_code', 'TECNICO', 'overrides', '{}'::jsonb)
    )
  );

  reset role;

  perform set_config('request.jwt.claim.sub', v_multi_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  if public.user_has_business_unit_access(v_store_unit) or not public.user_has_business_unit_access(v_tech_unit) then
    raise exception 'FALHA_REVOGACAO_PARCIAL_EM_SESSAO';
  end if;

  reset role;

  -- Catálogo público exibe somente anúncio válido (nunca o produto da Assistência em quarentena)
  select public.get_public_catalog(o.catalog_slug)
  into v_catalog
  from public.organizations o
  where o.id = v_org;

  if jsonb_array_length(v_catalog->'products') <> 1
     or (v_catalog->'products'->0->>'id')::uuid <> v_valid_listing then
    raise exception 'FALHA_VITRINE_ISOLAMENTO: %', v_catalog::text;
  end if;
end $$;

select pass('zero vínculos não concede acesso implícito às lojas nem admin global');
select pass('mesmo login isola O.S. na Assistência, Pedidos no Delivery, bloqueia PDV e cross-org');
select pass('revogação parcial da Delivery durante sessão preserva acesso à Assistência');
select pass('serviços exclusivos da Assistência e produtos isolados com mesmo SKU validados no banco');
select pass('proteção do último administrador e RPCs v2 validadas com sucesso');

select * from finish();
rollback;
