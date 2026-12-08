begin;
select plan(6);

select has_column(
  'public',
  'service_catalog',
  'position',
  'service_catalog possui coluna position para ordenação'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.upsert_service_catalog_item(uuid,text,text,numeric,integer,integer,boolean,integer)',
    'EXECUTE'
  )
  and not has_function_privilege('anon', 'public.archive_service_catalog_item(uuid)', 'EXECUTE')
  and not has_function_privilege(
    'anon',
    'public.create_service_order_with_items(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,uuid,timestamptz,boolean,uuid,jsonb,jsonb)',
    'EXECUTE'
  ),
  'anon não executa nenhuma das novas RPCs de catálogo e abertura de O.S.'
);

select ok(
  (select prosecdef and (proconfig @> array['search_path=""'] or proconfig @> array['search_path=']) from pg_proc where oid = 'public.upsert_service_catalog_item(uuid,text,text,numeric,integer,integer,boolean,integer)'::regprocedure)
  and (select prosecdef and (proconfig @> array['search_path=""'] or proconfig @> array['search_path=']) from pg_proc where oid = 'public.archive_service_catalog_item(uuid)'::regprocedure)
  and (select prosecdef and (proconfig @> array['search_path=""'] or proconfig @> array['search_path=']) from pg_proc where oid = 'public.create_service_order_with_items(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,uuid,timestamptz,boolean,uuid,jsonb,jsonb)'::regprocedure),
  'todas as novas RPCs executam com SECURITY DEFINER e search_path vazio'
);

do $$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_unit_a uuid := gen_random_uuid();
  v_admin_auth uuid := gen_random_uuid();
  v_admin_profile uuid := gen_random_uuid();
  v_att_auth uuid := gen_random_uuid();
  v_att_profile uuid := gen_random_uuid();
  v_admin_role uuid := gen_random_uuid();
  v_att_role uuid := gen_random_uuid();
  v_customer_id uuid := gen_random_uuid();
  v_cat_a_active uuid;
  v_cat_a_inactive uuid;
  v_cat_b_active uuid;
  v_visible_count integer;
  v_os_count integer;
begin
  insert into public.organizations (id, name) values (v_org_a, 'Org A Cat'), (v_org_b, 'Org B Cat');
  insert into public.business_units (id, organization_id, type, code, name)
  values (v_unit_a, v_org_a, 'TECHNICAL_ASSISTANCE', 'ASSIST_CAT_TEST', 'Assistência Cat')
  on conflict (organization_id, type) do update set name = excluded.name
  returning id into v_unit_a;

  perform public.seed_service_order_statuses(v_org_a, v_unit_a);

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_admin_auth, 'admin-cat@example.com', '{}'::jsonb, 'authenticated', 'authenticated'),
    (v_att_auth, 'att-cat@example.com', '{}'::jsonb, 'authenticated', 'authenticated');

  insert into public.profiles (id, auth_user_id, organization_id, name, email)
  values
    (v_admin_profile, v_admin_auth, v_org_a, 'Admin Cat', 'admin-cat@example.com'),
    (v_att_profile, v_att_auth, v_org_a, 'Atendente Cat', 'att-cat@example.com');

  insert into public.roles (id, organization_id, name, description, is_system_role)
  values
    (v_admin_role, v_org_a, 'ADMIN', 'Administrador', true),
    (v_att_role, v_org_a, 'ATENDENTE', 'Atendente', true)
  on conflict (organization_id, name) do update set description = excluded.description;

  select id into v_admin_role from public.roles where organization_id = v_org_a and name = 'ADMIN';
  select id into v_att_role from public.roles where organization_id = v_org_a and name = 'ATENDENTE';

  insert into public.role_permissions (role_id, permission_id)
  select v_att_role, p.id
  from public.permissions p
  where p.code in ('service_order.view', 'service_order.create', 'service_order.update', 'customer.view')
  on conflict do nothing;

  insert into public.user_roles (user_id, role_id)
  values (v_admin_profile, v_admin_role), (v_att_profile, v_att_role);

  insert into public.profile_business_units (profile_id, business_unit_id)
  values (v_admin_profile, v_unit_a), (v_att_profile, v_unit_a);

  insert into public.customers (id, organization_id, business_unit_id, type, name, created_by, updated_by)
  values (v_customer_id, v_org_a, v_unit_a, 'PERSON', 'Cliente Cat', v_admin_profile, v_admin_profile);

  -- Catálogo na org A (1 ativo, 1 inativo) e org B (1 ativo)
  insert into public.service_catalog (id, organization_id, name, price, active)
  values
    (gen_random_uuid(), v_org_a, 'Serviço Ativo Org A', 100, true),
    (gen_random_uuid(), v_org_a, 'Serviço Inativo Org A', 80, false),
    (gen_random_uuid(), v_org_b, 'Serviço Ativo Org B', 120, true);

  -- 1) Usuário sem service_catalog.manage (ATENDENTE) não escreve no catálogo
  perform set_config('request.jwt.claim.sub', v_att_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  begin
    perform public.upsert_service_catalog_item(null, 'Tentativa Indevida', null, 50, 90, null, true, 0);
    raise exception 'FALHA_SEGURANCA_ATENDENTE_CAT';
  exception
    when others then
      if sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  -- 2) ATENDENTE lê apenas serviços da própria organização (ativos filtrados na query)
  select count(*) into v_visible_count
  from public.service_catalog
  where active = true and deleted_at is null;

  if v_visible_count <> 1 then
    raise exception 'Esperado 1 serviço ativo visível para org A, obtido %', v_visible_count;
  end if;

  -- 3) create_service_order_with_items com item inválido reverte tudo (zero O.S. órfã)
  begin
    perform public.create_service_order_with_items(
      v_unit_a,
      v_customer_id,
      'Smartphone',
      'Tela trincada no canto',
      null, null, null, null, null, null, null, null, null, null, null, null, null, false, null,
      jsonb_build_array(jsonb_build_object('description', 'Troca', 'quantity', 1, 'unitPrice', -10, 'discount', 0, 'warrantyDays', 90)),
      '[]'::jsonb
    );
    raise exception 'FALHA_ROLLBACK_OS_ITEM_INVALIDO';
  exception
    when others then
      if sqlerrm not like '%Dados do serviço inválidos%' then
        raise;
      end if;
  end;

  reset role;

  select count(*) into v_os_count from public.service_orders where organization_id = v_org_a;
  if v_os_count <> 0 then
    raise exception 'O.S. órfã criada após erro em item: %', v_os_count;
  end if;
end $$;

select pass('usuário sem service_catalog.manage não escreve no catálogo');
select pass('atendente lê apenas serviços da própria organização');
select pass('create_service_order_with_items com item inválido reverte toda a transação');

select * from finish();
rollback;
