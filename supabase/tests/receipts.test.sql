begin;
select plan(10);

-- 1. Tabelas e RLS
select has_table('public', 'receipts', 'tabela receipts existe');
select has_table('public', 'receipt_items', 'tabela receipt_items existe');
select has_table('public', 'receipt_counters', 'tabela receipt_counters existe');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.receipts'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.receipt_items'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.receipt_counters'::regclass),
  'RLS está habilitada em receipts, receipt_items e receipt_counters'
);

-- 2. Privilégios: anon sem acesso a tabelas e RPCs
select ok(
  not has_table_privilege('anon', 'public.receipts', 'SELECT')
  and not has_table_privilege('anon', 'public.receipt_items', 'SELECT')
  and not has_table_privilege('anon', 'public.receipt_counters', 'SELECT'),
  'anon não lê nenhuma tabela de recibos'
);

select ok(
  not has_function_privilege('anon', 'public.create_receipt(jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.cancel_receipt(uuid,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.register_receipt_print(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.find_receipts_by_imei(text)', 'EXECUTE'),
  'anon não executa nenhuma RPC de recibos'
);

-- 3. SECURITY DEFINER + search_path vazio
select ok(
  (select prosecdef and proconfig @> array['search_path='] from pg_proc where oid = 'public.create_receipt(jsonb)'::regprocedure)
  and (select prosecdef and proconfig @> array['search_path='] from pg_proc where oid = 'public.cancel_receipt(uuid,text)'::regprocedure)
  and (select prosecdef and proconfig @> array['search_path='] from pg_proc where oid = 'public.register_receipt_print(uuid)'::regprocedure)
  and (select prosecdef and proconfig @> array['search_path='] from pg_proc where oid = 'public.find_receipts_by_imei(text)'::regprocedure),
  'todas as RPCs de recibos usam SECURITY DEFINER com search_path vazio'
);

-- 4. Sem policies de escrita direta para authenticated
select ok(
  not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename in ('receipts', 'receipt_items', 'receipt_counters')
      and cmd in ('INSERT', 'UPDATE', 'DELETE')
  ),
  'nenhuma policy permite escrita direta fora das RPCs'
);

-- 5. Testes funcionais de autorização, recálculo de total no servidor, idempotência e cancelamento
do $$
declare
  v_org uuid := gen_random_uuid();
  v_unit uuid := gen_random_uuid();
  v_admin_auth uuid := gen_random_uuid();
  v_admin_profile uuid := gen_random_uuid();
  v_att_auth uuid := gen_random_uuid();
  v_att_profile uuid := gen_random_uuid();
  v_tech_auth uuid := gen_random_uuid();
  v_tech_profile uuid := gen_random_uuid();
  v_admin_role uuid := gen_random_uuid();
  v_att_role uuid := gen_random_uuid();
  v_tech_role uuid := gen_random_uuid();
  v_idem uuid := gen_random_uuid();
  v_receipt_id uuid;
  v_receipt_id_dup uuid;
  v_saved_total numeric;
  v_saved_status text;
  v_count integer;
begin
  insert into public.organizations (id, name) values (v_org, 'Org Teste Recibos');
  insert into public.business_units (id, organization_id, type, code, name)
  values (v_unit, v_org, 'TECHNICAL_ASSISTANCE', 'ASSIST_REC_TEST', 'Assistência Recibos')
  on conflict (organization_id, type) do update set name = excluded.name
  returning id into v_unit;

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_admin_auth, 'admin-rec-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated'),
    (v_att_auth, 'att-rec-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated'),
    (v_tech_auth, 'tech-rec-test@example.com', '{}'::jsonb, 'authenticated', 'authenticated');

  insert into public.profiles (id, auth_user_id, organization_id, name, email)
  values
    (v_admin_profile, v_admin_auth, v_org, 'Admin Recibo', 'admin-rec-test@example.com'),
    (v_att_profile, v_att_auth, v_org, 'Atendente Recibo', 'att-rec-test@example.com'),
    (v_tech_profile, v_tech_auth, v_org, 'Técnico Recibo', 'tech-rec-test@example.com');

  insert into public.roles (id, organization_id, name, description, is_system_role)
  values
    (v_admin_role, v_org, 'ADMIN', 'Administrador', true),
    (v_att_role, v_org, 'ATENDENTE', 'Atendente', true),
    (v_tech_role, v_org, 'TECNICO', 'Técnico', true)
  on conflict (organization_id, name) do update set description = excluded.description;

  select id into v_admin_role from public.roles where organization_id = v_org and name = 'ADMIN';
  select id into v_att_role from public.roles where organization_id = v_org and name = 'ATENDENTE';
  select id into v_tech_role from public.roles where organization_id = v_org and name = 'TECNICO';

  insert into public.role_permissions (role_id, permission_id)
  select v_att_role, p.id from public.permissions p where p.code in ('receipt.view', 'receipt.create')
  on conflict do nothing;

  insert into public.user_roles (user_id, role_id)
  values
    (v_admin_profile, v_admin_role),
    (v_att_profile, v_att_role),
    (v_tech_profile, v_tech_role);

  insert into public.profile_business_units (profile_id, business_unit_id)
  values
    (v_admin_profile, v_unit),
    (v_att_profile, v_unit),
    (v_tech_profile, v_unit);

  -- A) TECNICO sem permissão não cria recibo
  perform set_config('request.jwt.claim.sub', v_tech_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  begin
    perform public.create_receipt(jsonb_build_object(
      'business_unit_id', v_unit,
      'idempotency_key', gen_random_uuid(),
      'customer_name', 'Cliente Teste',
      'issued_on', '2026-12-07',
      'city', 'Maringá/PR',
      'discount', 0,
      'amount_in_words', 'cem reais',
      'warranty_days', 90,
      'warranty_text', 'Garantia',
      'items', jsonb_build_array(jsonb_build_object(
        'kind', 'OTHER', 'description', 'Cabo', 'quantity', 1, 'unit_price', 100, 'discount', 0
      )),
      'payments', jsonb_build_array(jsonb_build_object('method', 'PIX', 'amount', 100))
    ));
    raise exception 'FALHA_SEGURANCA_TECNICO_CRIOU_RECIBO';
  exception
    when others then
      if sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  reset role;

  -- B) ATENDENTE cria recibo: total adulterado (total=1) no payload é ignorado; pagamentos conferem com 650
  perform set_config('request.jwt.claim.sub', v_att_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_receipt_id := public.create_receipt(jsonb_build_object(
    'business_unit_id', v_unit,
    'idempotency_key', v_idem,
    'customer_name', 'Maria Teste',
    'issued_on', '2026-12-07',
    'city', 'Maringá/PR',
    'discount', 0,
    'total', 1,
    'amount_in_words', 'seiscentos e cinquenta reais',
    'warranty_days', 90,
    'warranty_text', 'Garantia',
    'items', jsonb_build_array(jsonb_build_object(
      'kind', 'PHONE',
      'description', 'Xiaomi Note 11',
      'brand', 'Xiaomi',
      'model', 'Note 11',
      'imei1', '490154203237518',
      'quantity', 1,
      'unit_price', 650,
      'discount', 0
    )),
    'payments', jsonb_build_array(jsonb_build_object('method', 'PIX', 'amount', 650))
  ));

  select total into v_saved_total from public.receipts where id = v_receipt_id;
  if v_saved_total <> 650 then
    raise exception 'Total adulterado não foi recalculado: %', v_saved_total;
  end if;

  -- C) Idempotência: mesma chave devolve o mesmo id
  v_receipt_id_dup := public.create_receipt(jsonb_build_object(
    'business_unit_id', v_unit,
    'idempotency_key', v_idem,
    'customer_name', 'Maria Teste',
    'issued_on', '2026-12-07',
    'city', 'Maringá/PR',
    'discount', 0,
    'amount_in_words', 'seiscentos e cinquenta reais',
    'warranty_days', 90,
    'warranty_text', 'Garantia',
    'items', jsonb_build_array(jsonb_build_object(
      'kind', 'PHONE',
      'description', 'Xiaomi Note 11',
      'quantity', 1,
      'unit_price', 650,
      'discount', 0
    )),
    'payments', jsonb_build_array(jsonb_build_object('method', 'PIX', 'amount', 650))
  ));

  if v_receipt_id_dup <> v_receipt_id then
    raise exception 'Chave de idempotência duplicada gerou outro recibo';
  end if;

  select count(*) into v_count from public.receipts where organization_id = v_org;
  if v_count <> 1 then
    raise exception 'Esperado 1 recibo após idempotência, encontrado %', v_count;
  end if;

  -- D) ATENDENTE sem receipt.cancel não cancela
  begin
    perform public.cancel_receipt(v_receipt_id, 'Motivo de teste válido');
    raise exception 'FALHA_SEGURANCA_ATENDENTE_CANCELOU';
  exception
    when others then
      if sqlerrm not like '%Acesso negado%' then
        raise;
      end if;
  end;

  reset role;

  -- E) ADMIN cancela recibo e o registro permanece com status = 'CANCELLED'
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  perform public.cancel_receipt(v_receipt_id, 'Cancelamento de teste auditado');
  select status into v_saved_status from public.receipts where id = v_receipt_id;
  if v_saved_status <> 'CANCELLED' then
    raise exception 'Recibo deveria estar CANCELLED, mas ficou %', v_saved_status;
  end if;

  reset role;
end $$;

select pass('TECNICO não cria recibo; total adulterado é recalculado; idempotência devolve o mesmo id; ATENDENTE sem receipt.cancel não cancela');
select pass('ADMIN cancela recibo e registro permanece imutável com status CANCELLED');

select * from finish();
rollback;
