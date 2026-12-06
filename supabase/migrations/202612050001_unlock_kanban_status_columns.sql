-- Libera todas as colunas do Kanban de O.S. para edição e ocultação (exigindo apenas que não haja O.S. e que ao menos 1 coluna permaneça ativa).

-- 1. Permitir ocultar qualquer coluna sem O.S., mantendo ao menos 1 coluna ativa na unidade
create or replace function public.set_service_order_status_active(
  p_status_id uuid,
  p_active boolean
)
returns public.service_order_statuses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_user_id uuid := public.current_profile_id();
  v_unit_type text;
  v_old public.service_order_statuses;
  v_row public.service_order_statuses;
  v_orders_count bigint;
  v_active_count bigint;
  v_next_position integer;
begin
  if not public.has_permission('service_catalog.manage') then
    raise exception 'Acesso negado para alterar visibilidade de colunas de O.S.';
  end if;

  if v_org_id is null or v_user_id is null then
    raise exception 'Sessão inválida.';
  end if;

  select *
    into v_old
  from public.service_order_statuses sos
  where sos.id = p_status_id
    and sos.organization_id = v_org_id
  for update;

  if v_old.id is null then
    raise exception 'Coluna de status não encontrada.';
  end if;

  select bu.type
    into v_unit_type
  from public.business_units bu
  where bu.id = v_old.business_unit_id
    and bu.organization_id = v_org_id
    and bu.active = true;

  if v_unit_type <> 'TECHNICAL_ASSISTANCE' or not public.user_has_business_unit_access(v_old.business_unit_id) then
    raise exception 'Unidade de negócio inválida para esta operação.';
  end if;

  if p_active = false then
    if v_old.active = false then
      return v_old;
    end if;

    select count(*)
      into v_active_count
    from public.service_order_statuses sos
    where sos.organization_id = v_org_id
      and sos.business_unit_id = v_old.business_unit_id
      and sos.active = true;

    if v_active_count <= 1 then
      raise exception 'Mantenha ao menos uma coluna ativa no quadro.';
    end if;

    select count(*)
      into v_orders_count
    from public.service_orders so
    where so.organization_id = v_org_id
      and so.business_unit_id = v_old.business_unit_id
      and so.status_id = v_old.id;

    if v_orders_count > 0 then
      raise exception 'Mova as % O.S. antes de ocultar.', v_orders_count;
    end if;

    update public.service_order_statuses
    set
      active = false,
      updated_at = timezone('utc', now())
    where id = v_old.id
      and organization_id = v_org_id
    returning * into v_row;
  else
    if exists (
      select 1
      from public.service_order_statuses sos
      where sos.organization_id = v_org_id
        and sos.business_unit_id = v_old.business_unit_id
        and sos.active = true
        and sos.id <> v_old.id
        and lower(trim(sos.name)) = lower(trim(v_old.name))
    ) then
      raise exception 'Já existe uma coluna ativa com esse nome.';
    end if;

    if v_old.active = false then
      select coalesce(max(sos.position), 0) + 10
        into v_next_position
      from public.service_order_statuses sos
      where sos.organization_id = v_org_id
        and sos.business_unit_id = v_old.business_unit_id
        and sos.active = true
        and sos.id <> v_old.id;
    else
      v_next_position := v_old.position;
    end if;

    update public.service_order_statuses
    set
      active = true,
      position = v_next_position,
      updated_at = timezone('utc', now())
    where id = v_old.id
      and organization_id = v_org_id
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    organization_id,
    user_id,
    action,
    entity,
    entity_id,
    old_data,
    new_data
  )
  values (
    v_org_id,
    v_user_id,
    case when p_active then 'service_order_status.restore' else 'service_order_status.hide' end,
    'service_order_statuses',
    v_row.id,
    to_jsonb(v_old),
    to_jsonb(v_row)
  );

  return v_row;
end;
$$;

-- 2. Garantir fallback de status inicial na abertura de O.S. caso ORCAMENTO_PENDENTE esteja oculto
create or replace function public.create_service_order(
  p_business_unit_id uuid,p_customer_id uuid,p_equipment_name text,p_reported_defect text,
  p_brand_name text default null,p_model_name text default null,p_serial_number text default null,p_imei text default null,
  p_color text default null,p_voltage text default null,p_invoice_number text default null,p_accessories text default null,
  p_visible_damage text default null,p_general_notes text default null,p_access_instructions text default null,
  p_assigned_technician_id uuid default null,p_estimated_delivery_at timestamptz default null,
  p_is_warranty boolean default false,p_warranty_reference_id uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; initial_status uuid; order_id uuid;
begin
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('service_order.create') then raise exception 'Acesso negado'; end if;
  if not exists(select 1 from public.business_units where id=p_business_unit_id and organization_id=org and type='TECHNICAL_ASSISTANCE' and active) then raise exception 'Unidade de assistência inválida'; end if;
  if not exists(select 1 from public.customers where id=p_customer_id and organization_id=org and business_unit_id=p_business_unit_id and deleted_at is null) then raise exception 'Cliente não encontrado'; end if;
  if nullif(trim(p_equipment_name),'') is null or nullif(trim(p_reported_defect),'') is null then raise exception 'Equipamento e defeito são obrigatórios'; end if;
  if p_assigned_technician_id is not null and not exists(select 1 from public.profiles where id=p_assigned_technician_id and organization_id=org and active) then raise exception 'Técnico inválido'; end if;
  if p_warranty_reference_id is not null and not exists(select 1 from public.service_orders where id=p_warranty_reference_id and organization_id=org) then raise exception 'O.S. de garantia inválida'; end if;

  select id into initial_status
  from public.service_order_statuses
  where organization_id = org
    and business_unit_id = p_business_unit_id
    and active = true
  order by (code = 'ORCAMENTO_PENDENTE') desc, is_final asc, position asc, created_at asc
  limit 1;

  if initial_status is null then raise exception 'Status inicial não configurado'; end if;
  insert into public.service_orders(organization_id,business_unit_id,number,customer_id,status_id,equipment_name,brand_name,model_name,
    serial_number,imei,color,voltage,invoice_number,accessories,reported_defect,visible_damage,general_notes,assigned_technician_id,
    estimated_delivery_at,is_warranty,warranty_reference_id,created_by,updated_by)
  values(org,p_business_unit_id,'OS-'||lpad(nextval('public.service_order_number_seq')::text,8,'0'),p_customer_id,initial_status,trim(p_equipment_name),
    nullif(trim(p_brand_name),''),nullif(trim(p_model_name),''),nullif(trim(p_serial_number),''),nullif(trim(p_imei),''),nullif(trim(p_color),''),
    nullif(trim(p_voltage),''),nullif(trim(p_invoice_number),''),nullif(trim(p_accessories),''),trim(p_reported_defect),nullif(trim(p_visible_damage),''),
    nullif(trim(p_general_notes),''),p_assigned_technician_id,p_estimated_delivery_at,p_is_warranty,p_warranty_reference_id,actor,actor)
  returning id into order_id;
  insert into public.service_order_status_history(organization_id,business_unit_id,service_order_id,to_status_id,note,changed_by)
  values(org,p_business_unit_id,order_id,initial_status,'Ordem de serviço aberta',actor);
  if nullif(trim(p_access_instructions),'') is not null then
    insert into public.service_order_access_secrets(service_order_id,organization_id,business_unit_id,access_instructions,updated_by)
    values(order_id,org,p_business_unit_id,trim(p_access_instructions),actor);
  end if;
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data)
  values(org,actor,'SERVICE_ORDER_CREATE','service_orders',order_id,jsonb_build_object('business_unit_id',p_business_unit_id,'customer_id',p_customer_id));
  return order_id;
end $$;

-- 3. Permitir faturamento mesmo que a coluna FATURADO esteja oculta no quadro Kanban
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
  select * into billed_status from public.service_order_statuses where organization_id=org and business_unit_id=order_row.business_unit_id and code='FATURADO';
  if not found then raise exception 'Status de faturamento não encontrado'; end if;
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

revoke all on function public.set_service_order_status_active(uuid, boolean) from public;
grant execute on function public.set_service_order_status_active(uuid, boolean) to authenticated;

revoke all on function public.create_service_order(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,uuid,timestamptz,boolean,uuid) from public;
grant execute on function public.create_service_order(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,uuid,timestamptz,boolean,uuid) to authenticated;

revoke all on function public.bill_service_order(uuid,jsonb,uuid) from public;
grant execute on function public.bill_service_order(uuid,jsonb,uuid) to authenticated;
