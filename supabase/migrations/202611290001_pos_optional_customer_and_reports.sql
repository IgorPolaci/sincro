-- Optional customer on counter sales (PDV) and structured accessory classification on catalog products.

alter table public.products
  add column if not exists is_accessory boolean not null default false;

create index if not exists products_org_accessory_idx
  on public.products(organization_id, is_accessory)
  where deleted_at is null;

update public.products
set is_accessory = true
where sku in ('DEMO-CABO-01', 'DEMO-CAPA-02', 'DEMO-FONE-03', 'DEMO-CARREG-04', 'DEMO-PEL-05');

create or replace function public.complete_sale(
  p_business_unit_id uuid,
  p_customer_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_payments jsonb default '[]'::jsonb,
  p_discount numeric default 0,
  p_notes text default null,
  p_cash_session_id uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  org uuid; actor uuid; sale_uuid uuid; sale_number text; item jsonb; payment jsonb;
  product_row public.products; stock_row public.inventory; cash_session_row public.cash_sessions;
  subtotal_value numeric(14,2):=0; total_value numeric(14,2); payments_total numeric(14,2);
  cash_total numeric(14,2); line_total numeric(14,2); qty numeric(14,3); payment_uuid uuid;
begin
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('sale.create') then raise exception 'Acesso negado'; end if;
  if not public.business_unit_belongs_to_current_org(p_business_unit_id) then raise exception 'Unidade operacional inválida'; end if;
  if p_customer_id is not null and not exists(
    select 1 from public.customers where id=p_customer_id and organization_id=org and deleted_at is null and active
  ) then raise exception 'Cliente não encontrado'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'A venda precisa de itens'; end if;
  if p_payments is null or jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then raise exception 'A venda precisa de pagamentos'; end if;
  if coalesce(p_discount,0)<0 then raise exception 'Desconto inválido'; end if;

  for item in select * from jsonb_array_elements(p_items) loop
    qty:=(item->>'quantity')::numeric;
    if qty<=0 then raise exception 'Quantidade inválida'; end if;
    select * into product_row from public.products
      where id=(item->>'product_id')::uuid and organization_id=org and deleted_at is null and active;
    if not found then raise exception 'Produto não encontrado'; end if;
    select * into stock_row from public.inventory
      where organization_id=org and business_unit_id=p_business_unit_id and product_id=product_row.id for update;
    if not found or stock_row.quantity<qty then raise exception 'Estoque insuficiente para %',product_row.name; end if;
    subtotal_value:=subtotal_value+round(product_row.sale_price*qty,2);
  end loop;

  total_value:=round(subtotal_value-coalesce(p_discount,0),2);
  if total_value<0 then raise exception 'Desconto maior que o subtotal'; end if;
  select coalesce(sum((x->>'amount')::numeric),0),
         coalesce(sum(case when x->>'method'='CASH' then (x->>'amount')::numeric else 0 end),0)
    into payments_total,cash_total from jsonb_array_elements(p_payments) x;
  if exists(select 1 from jsonb_array_elements(p_payments) x where (x->>'amount')::numeric<=0) then
    raise exception 'Valor de pagamento inválido';
  end if;
  if round(payments_total,2)<>total_value then raise exception 'Pagamentos não conferem com o total'; end if;

  if cash_total>0 then
    if p_cash_session_id is null then raise exception 'Abra o caixa para receber em dinheiro'; end if;
    select * into cash_session_row from public.cash_sessions
      where id=p_cash_session_id and organization_id=org and business_unit_id=p_business_unit_id and status='OPEN' for update;
    if not found then raise exception 'Sessão de caixa aberta não encontrada para esta unidade'; end if;
  end if;

  sale_number:=lpad(nextval('public.sale_number_seq')::text,8,'0');
  insert into public.sales(organization_id,business_unit_id,number,customer_id,status,subtotal,discount,total,seller_id,notes)
  values(org,p_business_unit_id,sale_number,p_customer_id,'COMPLETED',subtotal_value,coalesce(p_discount,0),total_value,actor,nullif(trim(p_notes),''))
  returning id into sale_uuid;

  for item in select * from jsonb_array_elements(p_items) loop
    qty:=(item->>'quantity')::numeric;
    select * into product_row from public.products where id=(item->>'product_id')::uuid;
    line_total:=round(product_row.sale_price*qty,2);
    insert into public.sale_items(sale_id,organization_id,product_id,product_name,sku,quantity,unit_price,discount,total,cost_price_snapshot)
    values(sale_uuid,org,product_row.id,product_row.name,product_row.sku,qty,product_row.sale_price,0,line_total,product_row.cost_price);
    select * into stock_row from public.inventory
      where organization_id=org and business_unit_id=p_business_unit_id and product_id=product_row.id for update;
    update public.inventory set quantity=stock_row.quantity-qty,updated_at=now() where id=stock_row.id;
    insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
    values(org,p_business_unit_id,product_row.id,'SALE',-qty,stock_row.quantity,stock_row.quantity-qty,'SALE',sale_uuid,'Venda concluída',actor);
  end loop;

  for payment in select * from jsonb_array_elements(p_payments) loop
    insert into public.payments(organization_id,sale_id,method,amount,status,paid_at,reference)
    values(org,sale_uuid,(payment->>'method')::public.payment_method,(payment->>'amount')::numeric,'PAID',now(),nullif(trim(payment->>'reference'),''))
    returning id into payment_uuid;
    if payment->>'method'='CASH' then
      insert into public.cash_movements(organization_id,business_unit_id,cash_session_id,type,amount,description,payment_id,reference_type,reference_id,created_by)
      values(org,p_business_unit_id,p_cash_session_id,'SALE',(payment->>'amount')::numeric,'Venda '||sale_number,payment_uuid,'SALE',sale_uuid,actor);
    end if;
  end loop;

  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data)
  values(org,actor,'SALE_CREATE','sales',sale_uuid,jsonb_build_object(
    'business_unit_id',p_business_unit_id,'customer_id',p_customer_id,'subtotal',subtotal_value,
    'discount',coalesce(p_discount,0),'total',total_value,'cash_session_id',p_cash_session_id
  ));
  return sale_uuid;
end $$;

revoke all on function public.complete_sale(uuid,uuid,jsonb,jsonb,numeric,text,uuid) from public;
grant execute on function public.complete_sale(uuid,uuid,jsonb,jsonb,numeric,text,uuid) to authenticated;

create or replace function public.populate_demo_data()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_org uuid:=public.current_organization_id(); v_actor uuid:=public.current_profile_id();
  v_store_unit uuid; v_tech_unit uuid; v_category uuid; v_brand uuid; v_product uuid; v_inserted integer; v_item record;
begin
  if v_org is null or v_actor is null or not public.has_permission('settings.manage') then raise exception 'Acesso negado'; end if;
  if exists(select 1 from public.audit_logs where organization_id=v_org and action='DEMO_DATA_SEEDED') then
    return jsonb_build_object('created',false,'message','A massa de demonstração já foi carregada nesta organização.');
  end if;
  select id into v_store_unit from public.business_units where organization_id=v_org and type='STORE_DELIVERY';
  select id into v_tech_unit from public.business_units where organization_id=v_org and type='TECHNICAL_ASSISTANCE';
  if v_store_unit is null or v_tech_unit is null then raise exception 'Unidades operacionais não encontradas'; end if;
  insert into public.product_categories(organization_id,name,description) values(v_org,'Demo · Produtos','Produtos para apresentação')
  on conflict(organization_id,name) do update set description=excluded.description returning id into v_category;
  insert into public.brands(organization_id,name) values(v_org,'DemoTech') on conflict(organization_id,name) do update set active=true returning id into v_brand;
  for v_item in select * from jsonb_to_recordset('[
    {"name":"Mariana Oliveira","phone":"11987654321","email":"mariana.oliveira@demo.local"},
    {"name":"Rafael Santos","phone":"11987654322","email":"rafael.santos@demo.local"},
    {"name":"Camila Ferreira","phone":"11987654323","email":"camila.ferreira@demo.local"},
    {"name":"João Pedro Lima","phone":"11987654324","email":"joao.lima@demo.local"},
    {"name":"Beatriz Costa","phone":"11987654325","email":"beatriz.costa@demo.local"},
    {"name":"Lucas Almeida","phone":"11987654326","email":"lucas.almeida@demo.local"}
  ]'::jsonb) as x(name text,phone text,email text) loop
    insert into public.customers(organization_id,name,phone,whatsapp,email,created_by,updated_by)
    values(v_org,v_item.name,v_item.phone,v_item.phone,v_item.email,v_actor,v_actor);
  end loop;
  for v_item in select * from jsonb_to_recordset('[
    {"sku":"DEMO-CABO-01","name":"Cabo USB-C trançado 1m","cost":18.50,"price":39.90,"stock":35,"accessory":true},
    {"sku":"DEMO-CAPA-02","name":"Capa transparente DemoPhone X","cost":12.00,"price":29.90,"stock":24,"accessory":true},
    {"sku":"DEMO-FONE-03","name":"Fone Bluetooth compacto","cost":42.00,"price":99.90,"stock":18,"accessory":true},
    {"sku":"DEMO-CARREG-04","name":"Carregador rápido 20W","cost":35.00,"price":79.90,"stock":16,"accessory":true},
    {"sku":"DEMO-PEL-05","name":"Película premium 3D","cost":8.00,"price":24.90,"stock":40,"accessory":true},
    {"sku":"DEMO-AGUA-06","name":"Água mineral 500 ml","cost":2.20,"price":5.50,"stock":48,"accessory":false},
    {"sku":"DEMO-REFRI-07","name":"Refrigerante lata 350 ml","cost":3.80,"price":8.50,"stock":36,"accessory":false},
    {"sku":"DEMO-SNACK-08","name":"Snack crocante 45 g","cost":4.50,"price":10.90,"stock":28,"accessory":false}
  ]'::jsonb) as x(sku text,name text,cost numeric,price numeric,stock numeric,accessory boolean) loop
    insert into public.products(organization_id,sku,name,category_id,brand_id,cost_price,sale_price,minimum_stock,unit,is_accessory,active,created_by,updated_by)
    values(v_org,v_item.sku,v_item.name,v_category,v_brand,v_item.cost,v_item.price,5,'UN',coalesce(v_item.accessory,false),true,v_actor,v_actor)
    on conflict(organization_id,sku) do update set name=excluded.name,sale_price=excluded.sale_price,is_accessory=excluded.is_accessory,updated_by=v_actor returning id into v_product;
    insert into public.inventory(organization_id,business_unit_id,product_id,quantity) values(v_org,v_store_unit,v_product,v_item.stock) on conflict(organization_id,business_unit_id,product_id) do nothing;
    get diagnostics v_inserted=row_count;
    if v_inserted>0 then insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reason,created_by) values(v_org,v_store_unit,v_product,'INITIAL',v_item.stock,0,v_item.stock,'DEMONSTRATION','Carga inicial para demonstração',v_actor); end if;
    insert into public.inventory(organization_id,business_unit_id,product_id,quantity) values(v_org,v_tech_unit,v_product,greatest(2,v_item.stock/4)) on conflict(organization_id,business_unit_id,product_id) do nothing;
    get diagnostics v_inserted=row_count;
    if v_inserted>0 then insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reason,created_by) values(v_org,v_tech_unit,v_product,'INITIAL',greatest(2,v_item.stock/4),0,greatest(2,v_item.stock/4),'DEMONSTRATION','Carga inicial para demonstração',v_actor); end if;
  end loop;
  update public.ecommerce_products set is_published=true,published_at=coalesce(published_at,now()) where organization_id=v_org and business_unit_id=v_store_unit and product_id in (select id from public.products where organization_id=v_org and sku like 'DEMO-%');
  insert into public.delivery_zones(organization_id,business_unit_id,name,neighborhood,fee,minimum_order) values(v_org,v_store_unit,'Centro','Centro',5,20),(v_org,v_store_unit,'Jardins','Jardins',8,30),(v_org,v_store_unit,'Vila Nova','Vila Nova',10,35) on conflict(organization_id,business_unit_id,neighborhood) do nothing;
  insert into public.coupons(organization_id,business_unit_id,code,discount_type,discount_value,minimum_order,usage_limit) values(v_org,v_store_unit,'BEMVINDO10','PERCENT',10,30,100),(v_org,v_store_unit,'DEMO15','FIXED',15,80,50) on conflict(organization_id,business_unit_id,code) do nothing;
  insert into public.audit_logs(organization_id,user_id,action,entity,new_data) values(v_org,v_actor,'DEMO_DATA_SEEDED','demonstration',jsonb_build_object('products',8,'customers',6));
  return jsonb_build_object('created',true,'customers',6,'products',8,'message','Massa de demonstração carregada.');
end $$;

revoke all on function public.populate_demo_data() from public;
grant execute on function public.populate_demo_data() to authenticated;
