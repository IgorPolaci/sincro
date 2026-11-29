begin;
select plan(6);

select has_column(
  'public',
  'products',
  'is_accessory',
  'products possui coluna estruturada is_accessory para classificar acessórios no catálogo'
);

select col_not_null(
  'public',
  'products',
  'is_accessory',
  'products.is_accessory não permite nulo'
);

select col_is_null(
  'public',
  'sales',
  'customer_id',
  'sales.customer_id permite vínculo nulo em vendas de balcão sem cliente'
);

select has_function(
  'public',
  'complete_sale',
  array['uuid', 'uuid', 'jsonb', 'jsonb', 'numeric', 'text', 'uuid'],
  'RPC complete_sale está definida com suporte a cliente opcional'
);

select ok(
  (select prosecdef from pg_proc where oid = 'public.complete_sale(uuid,uuid,jsonb,jsonb,numeric,text,uuid)'::regprocedure),
  'complete_sale executa com SECURITY DEFINER controlado'
);

select ok(
  (select proconfig @> array['search_path='] from pg_proc where oid = 'public.complete_sale(uuid,uuid,jsonb,jsonb,numeric,text,uuid)'::regprocedure),
  'complete_sale fixa search_path vazio'
);

select * from finish();
rollback;
