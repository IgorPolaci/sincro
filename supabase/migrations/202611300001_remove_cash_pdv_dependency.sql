-- Migration: 202611300001_remove_cash_pdv_dependency.sql
-- Description: Desvincula completamente operações de venda, cancelamento, faturamento de O.S.,
-- pedidos e orçamentos do controle de sessão/movimentações de caixa (PDV).
-- Vendas e pagamentos continuam gravados com todos os seus métodos (dinheiro, pix, cartão, etc.) e valores.

-- 1. complete_sale sem dependência de cash_sessions / cash_movements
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
  product_row public.products; stock_row public.inventory;
  subtotal_value numeric(14,2):=0; total_value numeric(14,2); payments_total numeric(14,2);
  qty numeric(14,3); payment_uuid uuid;
begin
  org:=public.current_organization_id();
  actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('sale.create') then
    raise exception 'Acesso negado';
  end if;
  if not public.business_unit_belongs_to_current_org(p_business_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;
  if p_customer_id is not null and not exists(
    select 1 from public.customers
    where id=p_customer_id and organization_id=org and business_unit_id=p_business_unit_id and deleted_at is null and active
  ) then
    raise exception 'Cliente não encontrado';
  end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then
    raise exception 'A venda precisa de itens';
  end if;
  if p_payments is null or jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then
    raise exception 'A venda precisa de pagamentos';
  end if;
  if coalesce(p_discount,0)<0 then
    raise exception 'Desconto inválido';
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    qty:=(item->>'quantity')::numeric;
    if qty<=0 then raise exception 'Quantidade inválida'; end if;
    select * into product_row from public.products
      where id=(item->>'product_id')::uuid and organization_id=org and business_unit_id=p_business_unit_id and deleted_at is null and active;
    if not found then raise exception 'Produto não encontrado'; end if;
    select * into stock_row from public.inventory
      where organization_id=org and business_unit_id=p_business_unit_id and product_id=product_row.id for update;
    if not found or stock_row.quantity<qty then raise exception 'Estoque insuficiente para %',product_row.name; end if;
    subtotal_value:=subtotal_value+round(product_row.sale_price*qty,2);
  end loop;

  total_value:=round(subtotal_value-coalesce(p_discount,0),2);
  if total_value<0 then raise exception 'Desconto maior que o subtotal'; end if;

  select coalesce(sum((x->>'amount')::numeric),0)
    into payments_total
    from jsonb_array_elements(p_payments) x;

  if exists(select 1 from jsonb_array_elements(p_payments) x where (x->>'amount')::numeric<=0) then
    raise exception 'Valor de pagamento inválido';
  end if;
  if round(payments_total,2)<>total_value then raise exception 'Pagamentos não conferem com o total'; end if;

  sale_uuid:=gen_random_uuid();
  sale_number:='VND-'||lpad(nextval('public.sale_number_seq')::text,8,'0');

  insert into public.sales(id,organization_id,business_unit_id,number,customer_id,status,subtotal,discount,total,seller_id,notes)
  values(sale_uuid,org,p_business_unit_id,sale_number,p_customer_id,'COMPLETED',subtotal_value,coalesce(p_discount,0),total_value,actor,nullif(trim(p_notes),''));

  for item in select * from jsonb_array_elements(p_items) loop
    qty:=(item->>'quantity')::numeric;
    select * into product_row from public.products
      where id=(item->>'product_id')::uuid and organization_id=org and business_unit_id=p_business_unit_id;
    select * into stock_row from public.inventory
      where organization_id=org and business_unit_id=p_business_unit_id and product_id=product_row.id for update;

    update public.inventory set quantity=stock_row.quantity-qty,updated_at=now() where id=stock_row.id;
    insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
    values(org,p_business_unit_id,product_row.id,'SALE',-qty,stock_row.quantity,stock_row.quantity-qty,'SALE',sale_uuid,'Venda concluída',actor);

    insert into public.sale_items(organization_id,sale_id,product_id,product_name,sku,quantity,unit_price,discount,total,cost_price_snapshot)
    values(org,sale_uuid,product_row.id,product_row.name,product_row.sku,qty,product_row.sale_price,0,round(product_row.sale_price*qty,2),product_row.cost_price);
  end loop;

  for payment in select * from jsonb_array_elements(p_payments) loop
    payment_uuid:=gen_random_uuid();
    insert into public.payments(id,organization_id,sale_id,method,amount,status,paid_at,reference)
    values(payment_uuid,org,sale_uuid,(payment->>'method')::public.payment_method,(payment->>'amount')::numeric,'PAID',now(),nullif(trim(payment->>'reference'),''));
  end loop;

  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data)
  values(org,actor,'SALE_COMPLETE','sales',sale_uuid,jsonb_build_object(
    'business_unit_id',p_business_unit_id,'customer_id',p_customer_id,'subtotal',subtotal_value,
    'discount',p_discount,'total',total_value,'number',sale_number
  ));

  return sale_uuid;
end $$;

-- 2. cancel_sale sem dependência de cash_sessions / cash_movements
create or replace function public.cancel_sale(
  p_sale_id uuid,
  p_reason text,
  p_cash_session_id uuid default null
)
returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid; actor uuid; sale_row public.sales; line public.sale_items; stock_row public.inventory;
begin
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('sale.cancel') then raise exception 'Acesso negado'; end if;
  select * into sale_row from public.sales where id=p_sale_id and organization_id=org for update;
  if not found then raise exception 'Venda não encontrada'; end if;
  if sale_row.status<>'COMPLETED' then raise exception 'Somente vendas concluídas podem ser canceladas'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Informe o motivo'; end if;

  for line in select * from public.sale_items where sale_id=p_sale_id loop
    select * into stock_row from public.inventory
      where organization_id=org and business_unit_id=sale_row.business_unit_id and product_id=line.product_id for update;
    if not found then
      insert into public.inventory(organization_id,business_unit_id,product_id,quantity)
      values(org,sale_row.business_unit_id,line.product_id,line.quantity) returning * into stock_row;
      insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
      values(org,sale_row.business_unit_id,line.product_id,'CANCELLATION',line.quantity,0,line.quantity,'SALE',p_sale_id,trim(p_reason),actor);
    else
      update public.inventory set quantity=stock_row.quantity+line.quantity,updated_at=now() where id=stock_row.id;
      insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
      values(org,sale_row.business_unit_id,line.product_id,'CANCELLATION',line.quantity,stock_row.quantity,stock_row.quantity+line.quantity,'SALE',p_sale_id,trim(p_reason),actor);
    end if;
  end loop;

  update public.sales set status='CANCELLED',cancelled_at=now(),cancelled_by=actor,cancellation_reason=trim(p_reason),updated_at=now() where id=p_sale_id;
  update public.payments set status='CANCELLED' where sale_id=p_sale_id;

  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,old_data,new_data)
  values(org,actor,'SALE_CANCEL','sales',p_sale_id,to_jsonb(sale_row),jsonb_build_object(
    'status','CANCELLED','reason',trim(p_reason)
  ));
end $$;

-- 3. convert_quote_to_sale sem dependência de caixa
create or replace function public.convert_quote_to_sale(
  p_quote_id uuid,
  p_payments jsonb,
  p_cash_session_id uuid default null
)
returns uuid language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; quote_row public.quotes; items jsonb; sale_uuid uuid;
begin
  org:=public.current_organization_id();actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('sale.create') then raise exception 'Acesso negado'; end if;
  select * into quote_row from public.quotes where id=p_quote_id and organization_id=org and deleted_at is null for update;
  if not found then raise exception 'Orçamento não encontrado'; end if;
  if quote_row.status not in ('SENT','APPROVED') then raise exception 'Aprove ou envie o orçamento antes de converter'; end if;
  select jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity)) into items from public.quote_items where quote_id=p_quote_id;
  sale_uuid:=public.complete_sale(quote_row.business_unit_id,quote_row.customer_id,items,p_payments,quote_row.discount,'Convertida do orçamento '||quote_row.number,p_cash_session_id);
  update public.sales set quote_id=p_quote_id where id=sale_uuid;
  update public.quotes set status='CONVERTED',updated_at=now() where id=p_quote_id;
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data) values(org,actor,'QUOTE_CONVERT','quotes',p_quote_id,jsonb_build_object('sale_id',sale_uuid));
  return sale_uuid;
end $$;

-- 4. bill_service_order sem dependência de caixa
create or replace function public.bill_service_order(
  p_service_order_id uuid,
  p_payments jsonb,
  p_cash_session_id uuid default null
)
returns void language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; order_row public.service_orders; current_status public.service_order_statuses; billed_status public.service_order_statuses;
declare part public.service_order_parts; stock_row public.inventory; payment jsonb; payment_total numeric(14,2); due_value numeric(14,2); payment_id uuid;
begin
  org:=public.current_organization_id();actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.update') or not public.has_permission('finance.manage') then raise exception 'Acesso negado'; end if;
  select * into order_row from public.service_orders where id=p_service_order_id and organization_id=org for update;
  if not found then raise exception 'Ordem de serviço não encontrada'; end if;
  select * into current_status from public.service_order_statuses where id=order_row.status_id;
  if current_status.is_final or current_status.code='FATURADO' then raise exception 'Esta O.S. não pode ser faturada'; end if;
  select * into billed_status from public.service_order_statuses where organization_id=org and business_unit_id=order_row.business_unit_id and code='FATURADO' and active;
  due_value:=round(order_row.total-order_row.advance_amount,2);
  if due_value>0 and (jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0) then raise exception 'Informe os pagamentos'; end if;
  select coalesce(sum((x->>'amount')::numeric),0) into payment_total from jsonb_array_elements(coalesce(p_payments,'[]'::jsonb)) x;
  if round(payment_total,2)<>due_value then raise exception 'Pagamentos não conferem com o valor restante'; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(p_payments,'[]'::jsonb)) x where (x->>'amount')::numeric<=0) then raise exception 'Pagamento inválido'; end if;

  for part in select * from public.service_order_parts where service_order_id=order_row.id and removed_at is null and inventory_applied=false for update loop
    select * into stock_row from public.inventory where organization_id=org and business_unit_id=order_row.business_unit_id and product_id=part.product_id for update;
    if not found or stock_row.quantity<part.quantity then raise exception 'Estoque insuficiente para %',part.product_name; end if;
    update public.inventory set quantity=stock_row.quantity-part.quantity,updated_at=now() where id=stock_row.id;
    insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
    values(org,order_row.business_unit_id,part.product_id,'EXIT',-part.quantity,stock_row.quantity,stock_row.quantity-part.quantity,'SERVICE_ORDER',order_row.id,'Peça aplicada na '||order_row.number,actor);
    update public.service_order_parts set inventory_applied=true where id=part.id;
  end loop;

  for payment in select * from jsonb_array_elements(coalesce(p_payments,'[]'::jsonb)) loop
    insert into public.service_order_payments(organization_id,business_unit_id,service_order_id,method,amount,reference,created_by)
    values(org,order_row.business_unit_id,order_row.id,(payment->>'method')::public.payment_method,(payment->>'amount')::numeric,nullif(trim(payment->>'reference'),''),actor) returning id into payment_id;
  end loop;

  insert into public.accounts_receivable(organization_id,business_unit_id,customer_id,description,amount,due_date,status,paid_at)
  values(org,order_row.business_unit_id,order_row.customer_id,'Faturamento '||order_row.number,order_row.total,current_date,'PAID',now());
  perform set_config('sincro.service_order_billing','allowed',true);
  update public.service_orders set status_id=billed_status.id,updated_by=actor,updated_at=now() where id=order_row.id;
  insert into public.service_order_status_history(organization_id,business_unit_id,service_order_id,from_status_id,to_status_id,note,changed_by)
  values(org,order_row.business_unit_id,order_row.id,order_row.status_id,billed_status.id,'Faturamento concluído',actor);
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data) values(org,actor,'SERVICE_ORDER_BILL','service_orders',order_row.id,jsonb_build_object('total',order_row.total,'advance',order_row.advance_amount,'paid_now',due_value));
end $$;

-- 5. reverse_service_order_billing sem dependência de caixa
create or replace function public.reverse_service_order_billing(
  p_service_order_id uuid,
  p_reason text,
  p_cash_session_id uuid default null
)
returns void language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; order_row public.service_orders; current_status public.service_order_statuses; reversed_status public.service_order_statuses; part public.service_order_parts; stock_row public.inventory;
begin
  org:=public.current_organization_id();actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.cancel') or not public.has_permission('finance.manage') then raise exception 'Acesso negado'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Informe o motivo'; end if;
  select * into order_row from public.service_orders where id=p_service_order_id and organization_id=org for update;
  if not found then raise exception 'Ordem de serviço não encontrada'; end if;
  select * into current_status from public.service_order_statuses where id=order_row.status_id;
  if current_status.code<>'FATURADO' then raise exception 'Somente O.S. faturada pode ser estornada'; end if;

  for part in select * from public.service_order_parts where service_order_id=order_row.id and removed_at is null and inventory_applied=true for update loop
    select * into stock_row from public.inventory where organization_id=org and business_unit_id=order_row.business_unit_id and product_id=part.product_id for update;
    update public.inventory set quantity=stock_row.quantity+part.quantity,updated_at=now() where id=stock_row.id;
    insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
    values(org,order_row.business_unit_id,part.product_id,'RETURN',part.quantity,stock_row.quantity,stock_row.quantity+part.quantity,'SERVICE_ORDER',order_row.id,'Estorno da '||order_row.number||': '||trim(p_reason),actor);
    update public.service_order_parts set inventory_applied=false where id=part.id;
  end loop;

  update public.service_order_payments set status='REFUNDED' where service_order_id=order_row.id and status='PAID';
  update public.accounts_receivable set status='CANCELLED',updated_at=now() where organization_id=org and description='Faturamento '||order_row.number and status='PAID';
  select * into reversed_status from public.service_order_statuses where organization_id=org and business_unit_id=order_row.business_unit_id and code='ESTORNADO';
  perform set_config('sincro.service_order_billing','allowed',true);
  update public.service_orders set status_id=reversed_status.id,cancelled_at=now(),cancelled_by=actor,cancellation_reason=trim(p_reason),updated_by=actor,updated_at=now() where id=order_row.id;
  insert into public.service_order_status_history(organization_id,business_unit_id,service_order_id,from_status_id,to_status_id,note,changed_by) values(org,order_row.business_unit_id,order_row.id,order_row.status_id,reversed_status.id,trim(p_reason),actor);
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,old_data,new_data) values(org,actor,'SERVICE_ORDER_REFUND','service_orders',order_row.id,jsonb_build_object('status','FATURADO'),jsonb_build_object('status','ESTORNADO','reason',trim(p_reason)));
end $$;

-- 6. set_online_order_status sem dependência de caixa
create or replace function public.set_online_order_status(
  p_order_id uuid,
  p_status public.online_order_status,
  p_notes text default null,
  p_cash_session_id uuid default null
) returns void language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; order_row public.online_orders; line public.online_order_items; stock_row public.inventory; allowed boolean:=false;
begin
  org:=public.current_organization_id();actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('ecommerce.manage') then raise exception 'Acesso negado'; end if;
  select * into order_row from public.online_orders where id=p_order_id and organization_id=org for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if p_status=order_row.status then return; end if;
  if order_row.status='NEW' and p_status in ('CONFIRMED','CANCELLED') then allowed:=true;
  elsif order_row.status='CONFIRMED' and p_status in ('PREPARING','CANCELLED') then allowed:=true;
  elsif order_row.status='PREPARING' and p_status in ('DISPATCHED','CANCELLED') then allowed:=true;
  elsif order_row.status='DISPATCHED' and p_status in ('DELIVERED','CANCELLED') then allowed:=true;
  end if;
  if not allowed then raise exception 'Transição de status inválida'; end if;

  if p_status='CONFIRMED' then
    for line in select * from public.online_order_items where order_id=p_order_id loop
      select * into stock_row from public.inventory where organization_id=org and business_unit_id=order_row.business_unit_id and product_id=line.product_id for update;
      if not found or stock_row.quantity<line.quantity then raise exception 'Estoque insuficiente para o produto'; end if;
      update public.inventory set quantity=stock_row.quantity-line.quantity,updated_at=now() where id=stock_row.id;
      insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
      values(org,order_row.business_unit_id,line.product_id,'SALE',-line.quantity,stock_row.quantity,stock_row.quantity-line.quantity,'ONLINE_ORDER',p_order_id,'Pedido online confirmado',actor);
    end loop;
    update public.inventory_reservations set status='CONSUMED' where order_id=p_order_id and status='ACTIVE';
  elsif p_status='CANCELLED' then
    if order_row.status='NEW' then update public.inventory_reservations set status='RELEASED' where order_id=p_order_id and status='ACTIVE';
    else
      for line in select * from public.online_order_items where order_id=p_order_id loop
        select * into stock_row from public.inventory where organization_id=org and business_unit_id=order_row.business_unit_id and product_id=line.product_id for update;
        update public.inventory set quantity=stock_row.quantity+line.quantity,updated_at=now() where id=stock_row.id;
        insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reference_id,reason,created_by)
        values(org,order_row.business_unit_id,line.product_id,'CANCELLATION',line.quantity,stock_row.quantity,stock_row.quantity+line.quantity,'ONLINE_ORDER',p_order_id,coalesce(nullif(trim(p_notes),''),'Pedido online cancelado'),actor);
      end loop;
    end if;
    if order_row.coupon_id is not null then update public.coupons set usage_count=greatest(0,usage_count-1) where id=order_row.coupon_id; end if;
  elsif p_status='DELIVERED' then
    insert into public.accounts_receivable(organization_id,business_unit_id,customer_id,description,amount,due_date,status,paid_at)
    values(org,order_row.business_unit_id,order_row.customer_id,'Pedido online '||order_row.number,order_row.total,current_date,'PAID',now());
    insert into public.loyalty_accounts(organization_id,customer_id,points,lifetime_points) values(org,order_row.customer_id,floor(order_row.total)::integer,floor(order_row.total)::integer)
    on conflict(organization_id,customer_id) do update set points=public.loyalty_accounts.points+excluded.points,lifetime_points=public.loyalty_accounts.lifetime_points+excluded.lifetime_points,updated_at=now();
  end if;
  update public.online_orders set status=p_status,confirmed_at=case when p_status='CONFIRMED' then now() else confirmed_at end,delivered_at=case when p_status='DELIVERED' then now() else delivered_at end,cancelled_at=case when p_status='CANCELLED' then now() else cancelled_at end,cancellation_reason=case when p_status='CANCELLED' then nullif(trim(p_notes),'') else cancellation_reason end where id=p_order_id;
  insert into public.online_order_status_history(order_id,organization_id,from_status,to_status,notes,changed_by) values(p_order_id,org,order_row.status,p_status,nullif(trim(p_notes),''),actor);
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,old_data,new_data) values(org,actor,'ONLINE_ORDER_STATUS','online_orders',p_order_id,jsonb_build_object('status',order_row.status),jsonb_build_object('status',p_status,'notes',p_notes));
end $$;

-- 7. settle_account_payable sem dependência de caixa
create or replace function public.settle_account_payable(
  p_payable_id uuid,
  p_payment_method public.payment_method,
  p_cash_session_id uuid default null
)
returns void language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; payable_row public.accounts_payable;
begin
  org:=public.current_organization_id();actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('finance.manage') then raise exception 'Acesso negado'; end if;
  select * into payable_row from public.accounts_payable where id=p_payable_id and organization_id=org and deleted_at is null for update;
  if not found then raise exception 'Conta não encontrada'; end if;
  if payable_row.status not in ('PENDING','PARTIAL','OVERDUE') then raise exception 'Esta conta não pode ser quitada'; end if;
  update public.accounts_payable set status='PAID',paid_at=now(),paid_by=actor,payment_method=p_payment_method,updated_at=now() where id=p_payable_id;
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,old_data,new_data)
  values(org,actor,'ACCOUNT_PAYABLE_SETTLE','accounts_payable',p_payable_id,to_jsonb(payable_row),jsonb_build_object('status','PAID','payment_method',p_payment_method));
end $$;
