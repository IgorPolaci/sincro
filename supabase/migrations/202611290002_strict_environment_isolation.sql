-- Strict environment isolation between Loja/Delivery and Assistência Técnica.
-- Independent catalogs, customers, inventory, operations, and replenishment ranking.

-- 1. Table for restricted user access per business unit (when not all units are allowed)
create table if not exists public.profile_business_units (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  business_unit_id uuid not null references public.business_units(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, business_unit_id)
);

create index if not exists profile_business_units_bu_idx on public.profile_business_units(business_unit_id);
alter table public.profile_business_units enable row level security;

create policy profile_business_units_select on public.profile_business_units
  for select to authenticated
  using (
    profile_id = public.current_profile_id()
    or public.has_permission('user.manage')
  );

create policy profile_business_units_manage on public.profile_business_units
  for all to authenticated
  using (public.has_permission('user.manage'))
  with check (public.has_permission('user.manage'));

-- Function to check whether the current user has access to a given business unit
create or replace function public.user_has_business_unit_access(p_business_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.business_units bu
    where bu.id = p_business_unit_id
      and bu.organization_id = public.current_organization_id()
      and bu.active = true
      and (
        not exists (
          select 1 from public.profile_business_units pbu
          join public.profiles p on p.id = pbu.profile_id
          where p.auth_user_id = auth.uid()
        )
        or exists (
          select 1 from public.profile_business_units pbu
          join public.profiles p on p.id = pbu.profile_id
          where p.auth_user_id = auth.uid() and pbu.business_unit_id = p_business_unit_id
        )
      )
  )
$$;
revoke all on function public.user_has_business_unit_access(uuid) from public;
grant execute on function public.user_has_business_unit_access(uuid) to authenticated;

-- Update business units RLS policy to respect user assignment
drop policy if exists business_units_select on public.business_units;
create policy business_units_select on public.business_units for select to authenticated
using(organization_id = public.current_organization_id() and public.user_has_business_unit_access(id));

-- 2. Add business_unit_id to customers and products
alter table public.customers add column if not exists business_unit_id uuid references public.business_units(id);
alter table public.products add column if not exists business_unit_id uuid references public.business_units(id);

-- Drop legacy unique constraints prior to splitting/cloning records across units
alter table public.customers drop constraint if exists customers_organization_id_document_key;
alter table public.products drop constraint if exists products_organization_id_sku_key;
alter table public.products drop constraint if exists products_organization_id_barcode_key;

-- 3. Data migration: Evidence-based attribution and splitting of existing products & customers
do $$
declare
  r_org record;
  v_store_unit uuid;
  v_tech_unit uuid;
  r_prod record;
  has_store boolean;
  has_tech boolean;
  new_prod_id uuid;
  r_cust record;
  new_cust_id uuid;
begin
  for r_org in select id from public.organizations loop
    select id into v_store_unit from public.business_units where organization_id = r_org.id and type = 'STORE_DELIVERY' limit 1;
    select id into v_tech_unit from public.business_units where organization_id = r_org.id and type = 'TECHNICAL_ASSISTANCE' limit 1;

    if v_store_unit is not null and v_tech_unit is not null then
      -- Migrate products
      for r_prod in select * from public.products where organization_id = r_org.id and business_unit_id is null loop
        has_tech := exists(
          select 1 from public.service_order_parts where product_id = r_prod.id
        ) or exists(
          select 1 from public.inventory_movements im
          join public.business_units bu on bu.id = im.business_unit_id
          where im.product_id = r_prod.id and bu.type = 'TECHNICAL_ASSISTANCE'
        );

        has_store := exists(
          select 1 from public.sale_items si
          join public.sales s on s.id = si.sale_id
          join public.business_units bu on bu.id = s.business_unit_id
          where si.product_id = r_prod.id and bu.type = 'STORE_DELIVERY'
        ) or exists(
          select 1 from public.online_order_items oi
          join public.online_orders o on o.id = oi.order_id
          join public.business_units bu on bu.id = o.business_unit_id
          where oi.product_id = r_prod.id and bu.type = 'STORE_DELIVERY'
        ) or exists(
          select 1 from public.ecommerce_products where product_id = r_prod.id
        ) or exists(
          select 1 from public.inventory_movements im
          join public.business_units bu on bu.id = im.business_unit_id
          where im.product_id = r_prod.id and bu.type = 'STORE_DELIVERY'
        );

        if has_tech and not has_store then
          update public.products set business_unit_id = v_tech_unit where id = r_prod.id;
        elsif has_store and not has_tech then
          update public.products set business_unit_id = v_store_unit where id = r_prod.id;
        elsif has_tech and has_store then
          -- Split used in both: keep original for store, clone for tech
          update public.products set business_unit_id = v_store_unit where id = r_prod.id;
          new_prod_id := gen_random_uuid();
          insert into public.products (
            id, organization_id, business_unit_id, sku, barcode, name, description,
            category_id, brand_id, supplier_id, cost_price, sale_price, minimum_stock,
            unit, location, active, is_accessory, notes, created_at, updated_at, created_by, updated_by
          ) values (
            new_prod_id, r_prod.organization_id, v_tech_unit, r_prod.sku, null, r_prod.name, r_prod.description,
            r_prod.category_id, r_prod.brand_id, r_prod.supplier_id, r_prod.cost_price, r_prod.sale_price, r_prod.minimum_stock,
            r_prod.unit, r_prod.location, r_prod.active, r_prod.is_accessory, r_prod.notes, r_prod.created_at, r_prod.updated_at, r_prod.created_by, r_prod.updated_by
          );
          update public.service_order_parts set product_id = new_prod_id where product_id = r_prod.id and business_unit_id = v_tech_unit;
          update public.inventory set product_id = new_prod_id where product_id = r_prod.id and business_unit_id = v_tech_unit;
          update public.inventory_movements set product_id = new_prod_id where product_id = r_prod.id and business_unit_id = v_tech_unit;
          insert into public.audit_logs(organization_id, action, entity, entity_id, new_data)
          values (r_prod.organization_id, 'PRODUCT_SPLIT_CROSS_ENVIRONMENT', 'products', new_prod_id,
            jsonb_build_object('source_product_id', r_prod.id, 'sku', r_prod.sku, 'name', r_prod.name, 'target_unit', v_tech_unit));
        else
          -- Unproven origin: link to store and duplicate to tech for operator reconciliation
          update public.products set business_unit_id = v_store_unit where id = r_prod.id;
          new_prod_id := gen_random_uuid();
          insert into public.products (
            id, organization_id, business_unit_id, sku, barcode, name, description,
            category_id, brand_id, supplier_id, cost_price, sale_price, minimum_stock,
            unit, location, active, is_accessory, notes, created_at, updated_at, created_by, updated_by
          ) values (
            new_prod_id, r_prod.organization_id, v_tech_unit, r_prod.sku, null, r_prod.name, r_prod.description,
            r_prod.category_id, r_prod.brand_id, r_prod.supplier_id, r_prod.cost_price, r_prod.sale_price, r_prod.minimum_stock,
            r_prod.unit, r_prod.location, r_prod.active, r_prod.is_accessory, r_prod.notes, r_prod.created_at, r_prod.updated_at, r_prod.created_by, r_prod.updated_by
          );
          update public.inventory set product_id = new_prod_id where product_id = r_prod.id and business_unit_id = v_tech_unit;
          insert into public.audit_logs(organization_id, action, entity, entity_id, new_data)
          values (r_prod.organization_id, 'PRODUCT_UNRECONCILED_ORIGIN_CLONED', 'products', new_prod_id,
            jsonb_build_object('source_product_id', r_prod.id, 'sku', r_prod.sku, 'name', r_prod.name, 'target_unit', v_tech_unit));
        end if;
      end loop;

      -- Migrate customers
      for r_cust in select * from public.customers where organization_id = r_org.id and business_unit_id is null loop
        has_tech := exists(
          select 1 from public.service_orders where customer_id = r_cust.id and business_unit_id = v_tech_unit
        );

        has_store := exists(
          select 1 from public.sales where customer_id = r_cust.id and business_unit_id = v_store_unit
        ) or exists(
          select 1 from public.online_orders where customer_id = r_cust.id and business_unit_id = v_store_unit
        );

        if has_tech and not has_store then
          update public.customers set business_unit_id = v_tech_unit where id = r_cust.id;
        elsif has_store and not has_tech then
          update public.customers set business_unit_id = v_store_unit where id = r_cust.id;
        elsif has_tech and has_store then
          -- Split customer for independent environment records
          update public.customers set business_unit_id = v_store_unit where id = r_cust.id;
          new_cust_id := gen_random_uuid();
          insert into public.customers (
            id, organization_id, business_unit_id, type, name, legal_name, document,
            state_registration, phone, whatsapp, email, birth_date, notes, active,
            created_at, updated_at, created_by, updated_by
          ) values (
            new_cust_id, r_cust.organization_id, v_tech_unit, r_cust.type, r_cust.name, r_cust.legal_name, r_cust.document,
            r_cust.state_registration, r_cust.phone, r_cust.whatsapp, r_cust.email, r_cust.birth_date, r_cust.notes, r_cust.active,
            r_cust.created_at, r_cust.updated_at, r_cust.created_by, r_cust.updated_by
          );
          update public.service_orders set customer_id = new_cust_id where customer_id = r_cust.id and business_unit_id = v_tech_unit;
          insert into public.audit_logs(organization_id, action, entity, entity_id, new_data)
          values (r_cust.organization_id, 'CUSTOMER_SPLIT_CROSS_ENVIRONMENT', 'customers', new_cust_id,
            jsonb_build_object('source_customer_id', r_cust.id, 'name', r_cust.name, 'target_unit', v_tech_unit));
        else
          -- Unreconciled customer origin: clone for both
          update public.customers set business_unit_id = v_store_unit where id = r_cust.id;
          new_cust_id := gen_random_uuid();
          insert into public.customers (
            id, organization_id, business_unit_id, type, name, legal_name, document,
            state_registration, phone, whatsapp, email, birth_date, notes, active,
            created_at, updated_at, created_by, updated_by
          ) values (
            new_cust_id, r_cust.organization_id, v_tech_unit, r_cust.type, r_cust.name, r_cust.legal_name, r_cust.document,
            r_cust.state_registration, r_cust.phone, r_cust.whatsapp, r_cust.email, r_cust.birth_date, r_cust.notes, r_cust.active,
            r_cust.created_at, r_cust.updated_at, r_cust.created_by, r_cust.updated_by
          );
          insert into public.audit_logs(organization_id, action, entity, entity_id, new_data)
          values (r_cust.organization_id, 'CUSTOMER_UNRECONCILED_ORIGIN_CLONED', 'customers', new_cust_id,
            jsonb_build_object('source_customer_id', r_cust.id, 'name', r_cust.name, 'target_unit', v_tech_unit));
        end if;
      end loop;
    elsif v_store_unit is not null then
      update public.products set business_unit_id = v_store_unit where organization_id = r_org.id and business_unit_id is null;
      update public.customers set business_unit_id = v_store_unit where organization_id = r_org.id and business_unit_id is null;
    elsif v_tech_unit is not null then
      update public.products set business_unit_id = v_tech_unit where organization_id = r_org.id and business_unit_id is null;
      update public.customers set business_unit_id = v_tech_unit where organization_id = r_org.id and business_unit_id is null;
    end if;
  end loop;

  -- Fallback for any product or customer that might still have null business_unit_id
  update public.products p
  set business_unit_id = (
    select bu.id from public.business_units bu
    where bu.organization_id = p.organization_id
    order by case when bu.type = 'STORE_DELIVERY' then 1 else 2 end
    limit 1
  )
  where p.business_unit_id is null;

  update public.customers c
  set business_unit_id = (
    select bu.id from public.business_units bu
    where bu.organization_id = c.organization_id
    order by case when bu.type = 'STORE_DELIVERY' then 1 else 2 end
    limit 1
  )
  where c.business_unit_id is null;
end $$;

-- Enforce inventory consistency before applying composite foreign key
do $$
declare
  r_inv record;
  v_matching_prod uuid;
begin
  for r_inv in
    select inv.organization_id, inv.business_unit_id, inv.product_id, p.name, p.sku, p.category_id, p.brand_id, p.supplier_id, p.cost_price, p.sale_price, p.minimum_stock, p.unit, p.location, p.active, p.is_accessory
    from public.inventory inv
    join public.products p on p.id = inv.product_id
    where p.business_unit_id != inv.business_unit_id
  loop
    select id into v_matching_prod
    from public.products
    where organization_id = r_inv.organization_id and business_unit_id = r_inv.business_unit_id and (sku = r_inv.sku or name = r_inv.name)
    limit 1;

    if v_matching_prod is null then
      v_matching_prod := gen_random_uuid();
      insert into public.products (
        id, organization_id, business_unit_id, sku, barcode, name,
        category_id, brand_id, supplier_id, cost_price, sale_price, minimum_stock,
        unit, location, active, is_accessory
      ) values (
        v_matching_prod, r_inv.organization_id, r_inv.business_unit_id, r_inv.sku, null, r_inv.name,
        r_inv.category_id, r_inv.brand_id, r_inv.supplier_id, r_inv.cost_price, r_inv.sale_price, r_inv.minimum_stock,
        r_inv.unit, r_inv.location, r_inv.active, r_inv.is_accessory
      );
    end if;

    update public.inventory set product_id = v_matching_prod
    where organization_id = r_inv.organization_id and business_unit_id = r_inv.business_unit_id and product_id = r_inv.product_id;

    update public.inventory_movements set product_id = v_matching_prod
    where organization_id = r_inv.organization_id and business_unit_id = r_inv.business_unit_id and product_id = r_inv.product_id;
  end loop;
end $$;

-- Enforce not null and scoped constraints
alter table public.customers alter column business_unit_id set not null;
alter table public.customers add constraint customers_org_unit_document_key unique(organization_id, business_unit_id, document);
alter table public.customers drop constraint if exists customers_org_unit_fk;
alter table public.customers add constraint customers_org_unit_fk foreign key(organization_id, business_unit_id) references public.business_units(organization_id, id);
alter table public.customers drop constraint if exists customers_id_org_unit_key;
alter table public.customers add constraint customers_id_org_unit_key unique(id, organization_id, business_unit_id);

alter table public.products alter column business_unit_id set not null;
alter table public.products add constraint products_org_unit_sku_key unique(organization_id, business_unit_id, sku);
alter table public.products add constraint products_org_unit_barcode_key unique(organization_id, business_unit_id, barcode);
alter table public.products drop constraint if exists products_org_unit_fk;
alter table public.products add constraint products_org_unit_fk foreign key(organization_id, business_unit_id) references public.business_units(organization_id, id);
alter table public.products drop constraint if exists products_id_org_unit_key;
alter table public.products add constraint products_id_org_unit_key unique(id, organization_id, business_unit_id);

-- Enforce inventory reference to the same business unit
alter table public.inventory drop constraint if exists inventory_product_id_fkey;
alter table public.inventory drop constraint if exists inventory_product_org_unit_fk;
alter table public.inventory add constraint inventory_product_org_unit_fk
  foreign key (product_id, organization_id, business_unit_id)
  references public.products(id, organization_id, business_unit_id);

-- Update RLS policies for customers and products to enforce active unit access
drop policy if exists customers_select on public.customers;
drop policy if exists customers_insert on public.customers;
drop policy if exists customers_update on public.customers;

create policy customers_select on public.customers for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.view')
);
create policy customers_insert on public.customers for insert to authenticated
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.create')
);
create policy customers_update on public.customers for update to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.update')
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
);

drop policy if exists products_select on public.products;
drop policy if exists products_insert on public.products;
drop policy if exists products_update on public.products;

create policy products_select on public.products for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('product.view')
);
create policy products_insert on public.products for insert to authenticated
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('product.create')
);
create policy products_update on public.products for update to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('product.update')
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
);

-- 4. Block cross-environment inventory transfers
create or replace function public.transfer_inventory(
  p_from_business_unit_id uuid,
  p_to_business_unit_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_reason text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  actor uuid;
  from_row public.inventory;
  to_row public.inventory;
  from_type public.business_unit_type;
  to_type public.business_unit_type;
  dest_product_id uuid;
  orig_product public.products;
  transfer_id uuid := gen_random_uuid();
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null or not public.has_permission('inventory.adjust') then
    raise exception 'Acesso negado';
  end if;
  if p_from_business_unit_id = p_to_business_unit_id then
    raise exception 'As unidades devem ser diferentes';
  end if;
  if p_quantity <= 0 or nullif(trim(p_reason),'') is null then
    raise exception 'Dados da transferência inválidos';
  end if;
  if not public.business_unit_belongs_to_current_org(p_from_business_unit_id)
     or not public.business_unit_belongs_to_current_org(p_to_business_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  select type into from_type from public.business_units where id = p_from_business_unit_id;
  select type into to_type from public.business_units where id = p_to_business_unit_id;

  -- Block transfers between different operational environments
  if from_type <> to_type then
    raise exception 'Transferências entre Assistência Técnica e Loja/Delivery não são permitidas';
  end if;

  select * into orig_product from public.products
  where id = p_product_id and organization_id = org and business_unit_id = p_from_business_unit_id and active and deleted_at is null;
  if not found then
    raise exception 'Produto não encontrado';
  end if;

  -- Find corresponding product in destination unit (same SKU)
  select id into dest_product_id from public.products
  where organization_id = org and business_unit_id = p_to_business_unit_id and sku = orig_product.sku and active and deleted_at is null;
  if dest_product_id is null then
    dest_product_id := p_product_id;
  end if;

  insert into public.inventory(organization_id, business_unit_id, product_id, quantity)
  values(org, p_from_business_unit_id, p_product_id, 0) on conflict do nothing;
  insert into public.inventory(organization_id, business_unit_id, product_id, quantity)
  values(org, p_to_business_unit_id, dest_product_id, 0) on conflict do nothing;

  perform 1 from public.inventory
  where organization_id = org and ((business_unit_id = p_from_business_unit_id and product_id = p_product_id)
     or (business_unit_id = p_to_business_unit_id and product_id = dest_product_id))
  order by business_unit_id for update;

  select * into from_row from public.inventory
  where organization_id = org and business_unit_id = p_from_business_unit_id and product_id = p_product_id;
  select * into to_row from public.inventory
  where organization_id = org and business_unit_id = p_to_business_unit_id and product_id = dest_product_id;

  if from_row.quantity < p_quantity then
    raise exception 'Estoque insuficiente na unidade de origem';
  end if;

  update public.inventory set quantity = from_row.quantity - p_quantity, updated_at = now() where id = from_row.id;
  update public.inventory set quantity = to_row.quantity + p_quantity, updated_at = now() where id = to_row.id;

  insert into public.inventory_movements(organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after, reference_type, reference_id, reason, created_by)
  values
    (org, p_from_business_unit_id, p_product_id, 'EXIT', -p_quantity, from_row.quantity, from_row.quantity - p_quantity, 'INVENTORY_TRANSFER', transfer_id, 'Transferência: ' || trim(p_reason), actor),
    (org, p_to_business_unit_id, dest_product_id, 'ENTRY', p_quantity, to_row.quantity, to_row.quantity + p_quantity, 'INVENTORY_TRANSFER', transfer_id, 'Transferência: ' || trim(p_reason), actor);

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, new_data)
  values(org, actor, 'INVENTORY_TRANSFER', 'inventory_movements', transfer_id,
    jsonb_build_object('from_business_unit_id', p_from_business_unit_id, 'to_business_unit_id', p_to_business_unit_id, 'product_id', p_product_id, 'quantity', p_quantity, 'reason', trim(p_reason)));

  return transfer_id;
end $$;

-- 5. Update complete_sale to validate product and customer in active unit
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
  cash_total numeric(14,2); qty numeric(14,3); payment_uuid uuid;
begin
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null or not public.has_permission('sale.create') then raise exception 'Acesso negado'; end if;
  if not public.business_unit_belongs_to_current_org(p_business_unit_id) then raise exception 'Unidade operacional inválida'; end if;
  if p_customer_id is not null and not exists(
    select 1 from public.customers
    where id=p_customer_id and organization_id=org and business_unit_id=p_business_unit_id and deleted_at is null and active
  ) then raise exception 'Cliente não encontrado'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'A venda precisa de itens'; end if;
  if p_payments is null or jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then raise exception 'A venda precisa de pagamentos'; end if;
  if coalesce(p_discount,0)<0 then raise exception 'Desconto inválido'; end if;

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
  select coalesce(sum((x->>'amount')::numeric),0),
         coalesce(sum(case when x->>'method'='CASH' then (x->>'amount')::numeric else 0 end),0)
    into payments_total,cash_total from jsonb_array_elements(p_payments) x;
  if exists(select 1 from jsonb_array_elements(p_payments) x where (x->>'amount')::numeric<=0) then
    raise exception 'Valor de pagamento inválido';
  end if;
  if round(payments_total,2)<>total_value then raise exception 'Pagamentos não conferem com o total'; end if;

  if p_cash_session_id is not null then
    select * into cash_session_row from public.cash_sessions
      where id=p_cash_session_id and organization_id=org and business_unit_id=p_business_unit_id and status='OPEN' for update;
    if not found then raise exception 'Sessão de caixa inválida ou fechada'; end if;
  end if;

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

    if p_cash_session_id is not null then
      insert into public.cash_movements(organization_id,business_unit_id,cash_session_id,type,amount,description,payment_id,reference_type,reference_id,created_by)
      values(org,p_business_unit_id,p_cash_session_id,'SALE',(payment->>'amount')::numeric,'Venda '||sale_number,payment_uuid,'SALE',sale_uuid,actor);
    end if;
  end loop;

  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,new_data)
  values(org,actor,'SALE_COMPLETE','sales',sale_uuid,jsonb_build_object(
    'business_unit_id',p_business_unit_id,'customer_id',p_customer_id,'subtotal',subtotal_value,
    'discount',p_discount,'total',total_value,'number',sale_number
  ));

  return sale_uuid;
end $$;

-- 6. Server-side quote and delivery checkout metrics
create table if not exists public.checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  business_unit_id uuid not null references public.business_units(id),
  session_token text not null,
  had_coupon_attempt boolean not null default false,
  coupon_code text,
  completed boolean not null default false,
  order_id uuid references public.online_orders(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organization_id, business_unit_id, session_token)
);

create index if not exists checkout_attempts_org_unit_idx on public.checkout_attempts(organization_id, business_unit_id, created_at desc);
alter table public.checkout_attempts enable row level security;
drop policy if exists checkout_attempts_policy on public.checkout_attempts;
create policy checkout_attempts_policy on public.checkout_attempts for all to anon, authenticated using (true) with check (true);

create or replace function public.record_checkout_attempt(
  p_slug text,
  p_session_token text,
  p_had_coupon_attempt boolean default false,
  p_coupon_code text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  unit_id uuid;
begin
  select o.id, bu.id into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;
  if nullif(trim(p_session_token),'') is null then raise exception 'Token inválido'; end if;

  insert into public.checkout_attempts (organization_id, business_unit_id, session_token, had_coupon_attempt, coupon_code)
  values (org, unit_id, trim(p_session_token), p_had_coupon_attempt, nullif(trim(p_coupon_code),''))
  on conflict (organization_id, business_unit_id, session_token) do update
  set had_coupon_attempt = checkout_attempts.had_coupon_attempt or excluded.had_coupon_attempt,
      coupon_code = coalesce(excluded.coupon_code, checkout_attempts.coupon_code);

  return jsonb_build_object('success', true);
end $$;
revoke all on function public.record_checkout_attempt(text,text,boolean,text) from public;
grant execute on function public.record_checkout_attempt(text,text,boolean,text) to anon, authenticated;

-- Function for server-side dynamic quote
create or replace function public.quote_public_order(
  p_slug text,
  p_fulfillment text,
  p_delivery_zone_id uuid default null,
  p_coupon_code text default null,
  p_items jsonb default '[]'::jsonb
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  org uuid; unit_id uuid; settings_row public.delivery_settings; zone_row public.delivery_zones;
  coupon_row public.coupons; item jsonb; prod public.products; ep public.ecommerce_products;
  option_id text; opt public.ecommerce_options;
  item_price numeric(14,2); options_delta numeric(14,2); line_unit_price numeric(14,2);
  line_total numeric(14,2); qty numeric(14,3); subtotal_val numeric(14,2) := 0;
  fee_val numeric(14,2) := 0; discount_val numeric(14,2) := 0; total_val numeric(14,2) := 0;
  coupon_valid boolean := false; coupon_message text := null;
  items_breakdown jsonb := '[]'::jsonb;
begin
  select o.id, bu.id into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;

  select * into settings_row from public.delivery_settings where organization_id = org and business_unit_id = unit_id;

  if p_fulfillment = 'DELIVERY' and p_delivery_zone_id is not null then
    select * into zone_row from public.delivery_zones
    where id = p_delivery_zone_id and organization_id = org and business_unit_id = unit_id and active;
    if zone_row.id is not null then
      fee_val := zone_row.fee;
    end if;
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for item in select * from jsonb_array_elements(p_items) loop
      qty := (item->>'quantity')::numeric;
      if qty > 0 then
        select * into prod from public.products
        where id = (item->>'product_id')::uuid and organization_id = org and business_unit_id = unit_id and active and deleted_at is null;

        if prod.id is not null then
          select * into ep from public.ecommerce_products
          where product_id = prod.id and organization_id = org and business_unit_id = unit_id and is_published;

          if ep.id is not null and ep.promotional_price is not null
             and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
             and (ep.promotion_ends_at is null or ep.promotion_ends_at > now()) then
            item_price := ep.promotional_price;
          else
            item_price := coalesce(ep.online_price, prod.sale_price);
          end if;

          options_delta := 0;
          if item ? 'option_ids' and jsonb_typeof(item->'option_ids') = 'array' then
            for option_id in select jsonb_array_elements_text(item->'option_ids') loop
              select * into opt from public.ecommerce_options
              where id = option_id::uuid and active;
              if opt.id is not null then
                options_delta := options_delta + opt.price_delta;
              end if;
            end loop;
          end if;

          line_unit_price := item_price + options_delta;
          line_total := round(line_unit_price * qty, 2);
          subtotal_val := subtotal_val + line_total;

          items_breakdown := items_breakdown || jsonb_build_object(
            'product_id', prod.id,
            'name', coalesce(ep.display_name, prod.name),
            'quantity', qty,
            'unit_price', line_unit_price,
            'total', line_total
          );
        end if;
      end if;
    end loop;
  end if;

  -- Coupon validation
  if nullif(trim(p_coupon_code), '') is not null then
    select * into coupon_row from public.coupons
    where organization_id = org and business_unit_id = unit_id and code = upper(trim(p_coupon_code)) and active;

    if coupon_row.id is null then
      coupon_valid := false;
      coupon_message := 'Cupom não encontrado ou inativo.';
    elsif coupon_row.starts_at is not null and coupon_row.starts_at > now() then
      coupon_valid := false;
      coupon_message := 'Cupom ainda não vigente.';
    elsif coupon_row.expires_at is not null and coupon_row.expires_at < now() then
      coupon_valid := false;
      coupon_message := 'Cupom expirado.';
    elsif coupon_row.usage_limit is not null and coupon_row.times_used >= coupon_row.usage_limit then
      coupon_valid := false;
      coupon_message := 'Cupom esgotado.';
    elsif coupon_row.minimum_order is not null and subtotal_val < coupon_row.minimum_order then
      coupon_valid := false;
      coupon_message := format('Pedido mínimo para este cupom é %s.', coupon_row.minimum_order::text);
    else
      coupon_valid := true;
      if coupon_row.discount_type = 'PERCENT' then
        discount_val := round(subtotal_val * (coupon_row.discount_value / 100), 2);
        if coupon_row.max_discount is not null then
          discount_val := least(discount_val, coupon_row.max_discount);
        end if;
      else
        discount_val := least(coupon_row.discount_value, subtotal_val);
      end if;
      coupon_message := 'Cupom aplicado com sucesso.';
    end if;
  end if;

  total_val := greatest(0, subtotal_val + fee_val - discount_val);

  return jsonb_build_object(
    'subtotal', subtotal_val,
    'delivery_fee', fee_val,
    'discount', discount_val,
    'total', total_val,
    'coupon', jsonb_build_object(
      'code', upper(trim(p_coupon_code)),
      'valid', coupon_valid,
      'discount', discount_val,
      'message', coupon_message
    ),
    'items', items_breakdown
  );
end $$;
revoke all on function public.quote_public_order(text,text,uuid,text,jsonb) from public;
grant execute on function public.quote_public_order(text,text,uuid,text,jsonb) to anon, authenticated;

-- Function for querying conversion metrics
create or replace function public.get_checkout_conversion_metrics(
  p_business_unit_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  org uuid;
  total_initiated int;
  total_completed int;
  with_coupon_initiated int;
  with_coupon_completed int;
  without_coupon_initiated int;
  without_coupon_completed int;
begin
  org := public.current_organization_id();
  if org is null or not public.business_unit_belongs_to_current_org(p_business_unit_id) then
    raise exception 'Acesso negado';
  end if;

  select
    count(*),
    count(*) filter (where completed = true),
    count(*) filter (where had_coupon_attempt = true),
    count(*) filter (where had_coupon_attempt = true and completed = true),
    count(*) filter (where had_coupon_attempt = false),
    count(*) filter (where had_coupon_attempt = false and completed = true)
  into
    total_initiated,
    total_completed,
    with_coupon_initiated,
    with_coupon_completed,
    without_coupon_initiated,
    without_coupon_completed
  from public.checkout_attempts
  where organization_id = org
    and business_unit_id = p_business_unit_id
    and (p_from is null or created_at >= p_from)
    and (p_to is null or created_at <= p_to);

  return jsonb_build_object(
    'initiated', coalesce(total_initiated, 0),
    'completed', coalesce(total_completed, 0),
    'conversion_rate', case when coalesce(total_initiated, 0) > 0 then round((coalesce(total_completed, 0)::numeric / total_initiated::numeric) * 100, 2) else 0 end,
    'with_coupon', jsonb_build_object(
      'initiated', coalesce(with_coupon_initiated, 0),
      'completed', coalesce(with_coupon_completed, 0),
      'conversion_rate', case when coalesce(with_coupon_initiated, 0) > 0 then round((coalesce(with_coupon_completed, 0)::numeric / with_coupon_initiated::numeric) * 100, 2) else 0 end
    ),
    'without_coupon', jsonb_build_object(
      'initiated', coalesce(without_coupon_initiated, 0),
      'completed', coalesce(without_coupon_completed, 0),
      'conversion_rate', case when coalesce(without_coupon_initiated, 0) > 0 then round((coalesce(without_coupon_completed, 0)::numeric / without_coupon_initiated::numeric) * 100, 2) else 0 end
    )
  );
end $$;
revoke all on function public.get_checkout_conversion_metrics(uuid,timestamptz,timestamptz) from public;
grant execute on function public.get_checkout_conversion_metrics(uuid,timestamptz,timestamptz) to authenticated;

-- 7. Update create_public_order with unit isolation, price change detection, and metrics completion
create or replace function public.create_public_order(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_fulfillment public.fulfillment_type,
  p_delivery_zone_id uuid,
  p_address jsonb,
  p_payment_method public.payment_method,
  p_cash_change_for numeric,
  p_coupon_code text,
  p_items jsonb,
  p_notes text default null,
  p_checkout_token text default null,
  p_expected_total numeric default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid; unit_id uuid; settings_row public.delivery_settings; zone_row public.delivery_zones; coupon_row public.coupons;
  order_uuid uuid; customer_uuid uuid; item jsonb; product_row public.products; listing_row public.ecommerce_products; inventory_row public.inventory;
  qty numeric(14,3); reserved numeric(14,3); base_price numeric(14,2); options_price numeric(14,2); line_price numeric(14,2);
  subtotal_value numeric(14,2):=0; discount_value numeric(14,2):=0; fee_value numeric(14,2):=0; total_value numeric(14,2); order_number text;
  selected_options jsonb; selected_count integer; group_row public.ecommerce_option_groups; option_row record; order_item_id uuid;
begin
  if length(trim(p_customer_name))<2 or length(regexp_replace(p_customer_phone,'\D','','g'))<8 then
    raise exception 'Dados do cliente inválidos';
  end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>100 then
    raise exception 'Pedido sem itens';
  end if;

  select o.id, bu.id into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;

  select * into settings_row from public.delivery_settings where organization_id = org and business_unit_id = unit_id;
  if not found or not settings_row.is_open then raise exception 'Loja fechada'; end if;
  if (p_fulfillment='DELIVERY' and not settings_row.delivery_enabled)
     or (p_fulfillment='PICKUP' and not settings_row.pickup_enabled)
     or (p_fulfillment='LOCAL' and not settings_row.local_enabled) then
    raise exception 'Modalidade indisponível';
  end if;

  if p_fulfillment='DELIVERY' then
    select * into zone_row from public.delivery_zones where id = p_delivery_zone_id and organization_id = org and business_unit_id = unit_id and active;
    if not found or p_address is null then raise exception 'Área ou endereço de entrega inválido'; end if;
    fee_value := zone_row.fee;
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item->>'quantity')::numeric;
    if qty <= 0 then raise exception 'Quantidade inválida'; end if;

    select * into product_row from public.products
    where id = (item->>'product_id')::uuid and organization_id = org and business_unit_id = unit_id and active and deleted_at is null;
    if not found then raise exception 'Produto indisponível'; end if;

    select * into listing_row from public.ecommerce_products
    where product_id = product_row.id and organization_id = org and business_unit_id = unit_id and is_published;
    if not found then raise exception 'Produto não publicado'; end if;

    if (p_fulfillment='DELIVERY' and not listing_row.available_for_delivery)
       or (p_fulfillment='PICKUP' and not listing_row.available_for_pickup) then
      raise exception 'Produto indisponível para esta modalidade';
    end if;

    if listing_row.max_per_order is not null and qty > listing_row.max_per_order then
      raise exception 'Quantidade máxima excedida para %', listing_row.display_name;
    end if;

    select * into inventory_row from public.inventory
    where organization_id = org and business_unit_id = unit_id and product_id = product_row.id for update;

    select coalesce(sum(quantity),0) into reserved from public.inventory_reservations
    where organization_id = org and business_unit_id = unit_id and product_id = product_row.id and status = 'ACTIVE' and expires_at > now();

    if inventory_row.id is null or inventory_row.quantity - reserved < qty then
      raise exception 'Estoque insuficiente para %', listing_row.display_name;
    end if;

    selected_options := coalesce(item->'option_ids', '[]'::jsonb);
    if jsonb_typeof(selected_options) <> 'array' then raise exception 'Opções inválidas'; end if;

    select count(distinct op.id), coalesce(sum(op.price_delta),0)
    into selected_count, options_price
    from jsonb_array_elements_text(selected_options) s
    join public.ecommerce_options op on op.id = s.value::uuid and op.active
    join public.ecommerce_option_groups g on g.id = op.option_group_id and g.active
    where g.ecommerce_product_id = listing_row.id;

    if selected_count <> jsonb_array_length(selected_options) then
      raise exception 'Opção de produto inválida';
    end if;

    for group_row in select * from public.ecommerce_option_groups where ecommerce_product_id = listing_row.id and active loop
      select count(*) into selected_count
      from jsonb_array_elements_text(selected_options) s
      join public.ecommerce_options op on op.id = s.value::uuid and op.active
      where op.option_group_id = group_row.id;
      if selected_count < group_row.minimum_selections or selected_count > group_row.maximum_selections then
        raise exception 'Selecione corretamente %', group_row.name;
      end if;
    end loop;

    base_price := case
      when listing_row.promotional_price is not null
           and (listing_row.promotion_starts_at is null or listing_row.promotion_starts_at <= now())
           and (listing_row.promotion_ends_at is null or listing_row.promotion_ends_at > now())
      then listing_row.promotional_price
      else coalesce(listing_row.online_price, product_row.sale_price)
    end;

    line_price := base_price + options_price;
    if line_price < 0 then raise exception 'Preço de produto inválido'; end if;
    subtotal_value := subtotal_value + round(line_price * qty, 2);
  end loop;

  if subtotal_value < greatest(settings_row.minimum_order, coalesce(zone_row.minimum_order, 0)) then
    raise exception 'Pedido abaixo do valor mínimo';
  end if;

  if nullif(upper(trim(p_coupon_code)), '') is not null then
    select * into coupon_row from public.coupons
    where organization_id = org and business_unit_id = unit_id and code = upper(trim(p_coupon_code)) and active for update;

    if not found
       or (coupon_row.starts_at is not null and coupon_row.starts_at > now())
       or (coupon_row.expires_at is not null and coupon_row.expires_at < now())
       or (coupon_row.usage_limit is not null and coupon_row.times_used >= coupon_row.usage_limit)
       or subtotal_value < coupon_row.minimum_order then
      raise exception 'Cupom inválido';
    end if;

    discount_value := case
      when coupon_row.discount_type = 'PERCENT' then round(subtotal_value * coupon_row.discount_value / 100, 2)
      else coupon_row.discount_value
    end;
    discount_value := least(discount_value, coalesce(coupon_row.max_discount, discount_value), subtotal_value);
  end if;

  total_value := greatest(0, subtotal_value - discount_value + fee_value);

  -- Reconfirmation check if client provided expected total
  if p_expected_total is not null and round(total_value, 2) <> round(p_expected_total, 2) then
    raise exception 'PRECO_ALTERADO:%', jsonb_build_object(
      'subtotal', subtotal_value,
      'delivery_fee', fee_value,
      'discount', discount_value,
      'total', total_value
    )::text;
  end if;

  if p_payment_method = 'CASH' and p_cash_change_for is not null and p_cash_change_for < total_value then
    raise exception 'Troco inválido';
  end if;

  -- Customer isolated to unit
  select id into customer_uuid from public.customers
  where organization_id = org and business_unit_id = unit_id
    and regexp_replace(coalesce(phone, whatsapp, ''), '\D', '', 'g') = regexp_replace(p_customer_phone, '\D', '', 'g')
    and deleted_at is null limit 1;

  if customer_uuid is null then
    insert into public.customers (organization_id, business_unit_id, name, phone, whatsapp)
    values (org, unit_id, trim(p_customer_name), trim(p_customer_phone), trim(p_customer_phone))
    returning id into customer_uuid;
  end if;

  order_number := lpad(nextval('public.online_order_number_seq')::text, 8, '0');

  insert into public.online_orders (
    organization_id, business_unit_id, number, customer_id, customer_name, customer_phone,
    fulfillment, delivery_address, delivery_zone_id, subtotal, discount, delivery_fee, total,
    coupon_id, payment_method, cash_change_for, notes
  ) values (
    org, unit_id, order_number, customer_uuid, trim(p_customer_name), trim(p_customer_phone),
    p_fulfillment, p_address, p_delivery_zone_id, subtotal_value, discount_value, fee_value, total_value,
    coupon_row.id, p_payment_method, case when p_payment_method = 'CASH' then p_cash_change_for else null end,
    nullif(trim(p_notes), '')
  ) returning id into order_uuid;

  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item->>'quantity')::numeric;
    select * into product_row from public.products where id = (item->>'product_id')::uuid and business_unit_id = unit_id;
    select * into listing_row from public.ecommerce_products where product_id = product_row.id and business_unit_id = unit_id;
    selected_options := coalesce(item->'option_ids', '[]'::jsonb);
    select coalesce(sum(op.price_delta), 0) into options_price from jsonb_array_elements_text(selected_options) s join public.ecommerce_options op on op.id = s.value::uuid;
    base_price := case
      when listing_row.promotional_price is not null
           and (listing_row.promotion_starts_at is null or listing_row.promotion_starts_at <= now())
           and (listing_row.promotion_ends_at is null or listing_row.promotion_ends_at > now())
      then listing_row.promotional_price
      else coalesce(listing_row.online_price, product_row.sale_price)
    end;
    line_price := base_price + options_price;

    insert into public.online_order_items (order_id, organization_id, product_id, product_name, sku, quantity, unit_price, total)
    values (order_uuid, org, product_row.id, listing_row.display_name, product_row.sku, qty, line_price, round(line_price * qty, 2))
    returning id into order_item_id;

    for option_row in select g.name group_name, op.id, op.name, op.price_delta from jsonb_array_elements_text(selected_options) s join public.ecommerce_options op on op.id = s.value::uuid join public.ecommerce_option_groups g on g.id = op.option_group_id loop
      insert into public.online_order_item_options (organization_id, online_order_item_id, option_id, group_name, option_name, price_delta)
      values (org, order_item_id, option_row.id, option_row.group_name, option_row.name, option_row.price_delta);
    end loop;

    insert into public.inventory_reservations (organization_id, business_unit_id, order_id, product_id, quantity)
    values (org, unit_id, order_uuid, product_row.id, qty);
  end loop;

  if coupon_row.id is not null then
    update public.coupons set times_used = times_used + 1 where id = coupon_row.id;
  end if;

  insert into public.online_order_status_history (order_id, organization_id, to_status, notes)
  values (order_uuid, org, 'NEW', 'Pedido criado pelo catálogo público');

  -- Record completion in checkout_attempts if token provided
  if nullif(trim(p_checkout_token), '') is not null then
    insert into public.checkout_attempts (organization_id, business_unit_id, session_token, had_coupon_attempt, coupon_code, completed, order_id, completed_at)
    values (org, unit_id, trim(p_checkout_token), coupon_row.id is not null, coupon_row.code, true, order_uuid, now())
    on conflict (organization_id, business_unit_id, session_token) do update
    set completed = true, completed_at = now(), order_id = order_uuid;
  end if;

  insert into public.audit_logs (organization_id, action, entity, entity_id, new_data)
  values (org, 'ONLINE_ORDER_CREATE', 'online_orders', order_uuid, jsonb_build_object('number', order_number, 'total', total_value, 'business_unit_id', unit_id));

  return jsonb_build_object(
    'id', order_uuid,
    'number', order_number,
    'public_code', (select public_code from public.online_orders where id = order_uuid),
    'total', total_value
  );
end $$;
revoke all on function public.create_public_order(text,text,text,public.fulfillment_type,uuid,jsonb,public.payment_method,numeric,text,jsonb,text,text,numeric) from public;
grant execute on function public.create_public_order(text,text,text,public.fulfillment_type,uuid,jsonb,public.payment_method,numeric,text,jsonb,text,text,numeric) to anon, authenticated;

-- Also update create_service_order customer check to enforce unit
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
  select id into initial_status from public.service_order_statuses
  where organization_id=org and business_unit_id=p_business_unit_id and code='ORCAMENTO_PENDENTE' and active;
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

-- 8. Update populate_demo_data to respect independent environments
create or replace function public.populate_demo_data()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_org uuid:=public.current_organization_id(); v_actor uuid:=public.current_profile_id();
  v_store_unit uuid; v_tech_unit uuid; v_category uuid; v_brand uuid;
  v_prod_store uuid; v_prod_tech uuid; v_inserted integer; v_item record;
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

  -- Customers for Store
  for v_item in select * from jsonb_to_recordset('[
    {"name":"Mariana Oliveira","phone":"11987654321","email":"mariana.oliveira@demo.local"},
    {"name":"Rafael Santos","phone":"11987654322","email":"rafael.santos@demo.local"},
    {"name":"Camila Ferreira","phone":"11987654323","email":"camila.ferreira@demo.local"}
  ]'::jsonb) as x(name text,phone text,email text) loop
    insert into public.customers(organization_id,business_unit_id,name,phone,whatsapp,email,created_by,updated_by)
    values(v_org,v_store_unit,v_item.name,v_item.phone,v_item.phone,v_item.email,v_actor,v_actor);
  end loop;

  -- Customers for Technical Assistance
  for v_item in select * from jsonb_to_recordset('[
    {"name":"João Pedro Lima","phone":"11987654324","email":"joao.lima@demo.local"},
    {"name":"Beatriz Costa","phone":"11987654325","email":"beatriz.costa@demo.local"},
    {"name":"Lucas Almeida","phone":"11987654326","email":"lucas.almeida@demo.local"}
  ]'::jsonb) as x(name text,phone text,email text) loop
    insert into public.customers(organization_id,business_unit_id,name,phone,whatsapp,email,created_by,updated_by)
    values(v_org,v_tech_unit,v_item.name,v_item.phone,v_item.phone,v_item.email,v_actor,v_actor);
  end loop;

  -- Products with same SKU allowed in independent units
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
    -- Product in Store unit
    insert into public.products(organization_id,business_unit_id,sku,name,category_id,brand_id,cost_price,sale_price,minimum_stock,unit,is_accessory,active,created_by,updated_by)
    values(v_org,v_store_unit,v_item.sku,v_item.name,v_category,v_brand,v_item.cost,v_item.price,5,'UN',coalesce(v_item.accessory,false),true,v_actor,v_actor)
    on conflict(organization_id,business_unit_id,sku) do update set name=excluded.name,sale_price=excluded.sale_price,is_accessory=excluded.is_accessory,updated_by=v_actor returning id into v_prod_store;

    insert into public.inventory(organization_id,business_unit_id,product_id,quantity) values(v_org,v_store_unit,v_prod_store,v_item.stock) on conflict(organization_id,business_unit_id,product_id) do nothing;
    get diagnostics v_inserted=row_count;
    if v_inserted>0 then insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reason,created_by) values(v_org,v_store_unit,v_prod_store,'INITIAL',v_item.stock,0,v_item.stock,'DEMONSTRATION','Carga inicial para demonstração',v_actor); end if;

    -- Product in Tech unit (same SKU, independent balance and product record)
    insert into public.products(organization_id,business_unit_id,sku,name,category_id,brand_id,cost_price,sale_price,minimum_stock,unit,is_accessory,active,created_by,updated_by)
    values(v_org,v_tech_unit,v_item.sku,v_item.name,v_category,v_brand,v_item.cost,v_item.price,2,'UN',coalesce(v_item.accessory,false),true,v_actor,v_actor)
    on conflict(organization_id,business_unit_id,sku) do update set name=excluded.name,sale_price=excluded.sale_price,is_accessory=excluded.is_accessory,updated_by=v_actor returning id into v_prod_tech;

    insert into public.inventory(organization_id,business_unit_id,product_id,quantity) values(v_org,v_tech_unit,v_prod_tech,greatest(2,v_item.stock/4)) on conflict(organization_id,business_unit_id,product_id) do nothing;
    get diagnostics v_inserted=row_count;
    if v_inserted>0 then insert into public.inventory_movements(organization_id,business_unit_id,product_id,type,quantity,quantity_before,quantity_after,reference_type,reason,created_by) values(v_org,v_tech_unit,v_prod_tech,'INITIAL',greatest(2,v_item.stock/4),0,greatest(2,v_item.stock/4),'DEMONSTRATION','Carga inicial para demonstração',v_actor); end if;
  end loop;

  update public.ecommerce_products set is_published=true,published_at=coalesce(published_at,now()) where organization_id=v_org and business_unit_id=v_store_unit and product_id in (select id from public.products where organization_id=v_org and business_unit_id=v_store_unit and sku like 'DEMO-%');
  insert into public.delivery_zones(organization_id,business_unit_id,name,neighborhood,fee,minimum_order) values(v_org,v_store_unit,'Centro','Centro',5,20),(v_org,v_store_unit,'Jardins','Jardins',8,30),(v_org,v_store_unit,'Vila Nova','Vila Nova',10,35) on conflict(organization_id,business_unit_id,neighborhood) do nothing;
  insert into public.coupons(organization_id,business_unit_id,code,discount_type,discount_value,minimum_order,usage_limit) values(v_org,v_store_unit,'BEMVINDO10','PERCENT',10,30,100),(v_org,v_store_unit,'DEMO15','FIXED',15,80,50) on conflict(organization_id,business_unit_id,code) do nothing;
  insert into public.audit_logs(organization_id,user_id,action,entity,new_data) values(v_org,v_actor,'DEMO_DATA_SEEDED','demonstration',jsonb_build_object('products',16,'customers',6));
  return jsonb_build_object('created',true,'customers',6,'products',16,'message','Massa de demonstração carregada.');
end $$;


