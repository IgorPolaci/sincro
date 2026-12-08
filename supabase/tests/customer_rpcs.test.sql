begin;
select plan(8);

select has_function(
  'public',
  'create_customer',
  array['jsonb', 'jsonb'],
  'RPC create_customer existe'
);

select has_function(
  'public',
  'update_customer',
  array['uuid', 'jsonb', 'jsonb'],
  'RPC update_customer existe'
);

select ok(
  (select prosecdef from pg_proc where oid = 'public.create_customer(jsonb,jsonb)'::regprocedure),
  'create_customer usa SECURITY DEFINER'
);

select ok(
  (select proconfig @> array['search_path='] from pg_proc where oid = 'public.create_customer(jsonb,jsonb)'::regprocedure),
  'create_customer fixa search_path vazio'
);

select ok(
  not has_function_privilege('anon', 'public.create_customer(jsonb,jsonb)', 'EXECUTE'),
  'anon não executa create_customer'
);

select ok(
  not has_function_privilege('anon', 'public.update_customer(uuid,jsonb,jsonb)', 'EXECUTE'),
  'anon não executa update_customer'
);

select ok(
  has_function_privilege('authenticated', 'public.create_customer(jsonb,jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.update_customer(uuid,jsonb,jsonb)', 'EXECUTE'),
  'authenticated pode invocar create_customer e update_customer'
);

-- Teste funcional: usuário TECNICO (sem customer.update) não consegue editar cliente
do $$
declare
  v_org uuid := gen_random_uuid();
  v_unit uuid := gen_random_uuid();
  v_tech_auth uuid := gen_random_uuid();
  v_tech_profile uuid := gen_random_uuid();
  v_tech_role uuid := gen_random_uuid();
  v_perm_id uuid;
  v_customer_id uuid := gen_random_uuid();
begin
  insert into public.organizations (id, name) values (v_org, 'Org Teste Cliente');
  insert into public.business_units (id, organization_id, type, code, name)
  values (v_unit, v_org, 'TECHNICAL_ASSISTANCE', 'ASSIST_TEST', 'Assistência Teste')
  on conflict (organization_id, type) do update set name = excluded.name
  returning id into v_unit;

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (v_tech_auth, 'tech-cust-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated');

  insert into public.profiles (id, auth_user_id, organization_id, name, email)
  values (v_tech_profile, v_tech_auth, v_org, 'Técnico Teste', 'tech-cust-test@example.com');

  insert into public.roles (id, organization_id, name, description, is_system_role)
  values (v_tech_role, v_org, 'TECNICO', 'Técnico', true)
  on conflict (organization_id, name) do update set description = excluded.description
  returning id into v_tech_role;

  select id into v_perm_id from public.permissions where code = 'customer.view';
  if v_perm_id is not null then
    insert into public.role_permissions (role_id, permission_id) values (v_tech_role, v_perm_id) on conflict do nothing;
  end if;

  insert into public.user_roles (user_id, role_id) values (v_tech_profile, v_tech_role);
  insert into public.profile_business_units (profile_id, business_unit_id) values (v_tech_profile, v_unit);

  insert into public.customers (id, organization_id, business_unit_id, type, name, created_by, updated_by)
  values (v_customer_id, v_org, v_unit, 'PERSON', 'Cliente Original', v_tech_profile, v_tech_profile);

  perform set_config('request.jwt.claim.sub', v_tech_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  begin
    perform public.update_customer(
      v_customer_id,
      jsonb_build_object('name', 'Tentativa Indevida', 'type', 'PERSON'),
      null
    );
    raise exception 'FALHA_SEGURANCA_UPDATE_CUSTOMER';
  exception
    when others then
      if sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  reset role;
end $$;

select pass('usuário sem customer.update recebe Acesso negado ao chamar update_customer');

select * from finish();
rollback;
