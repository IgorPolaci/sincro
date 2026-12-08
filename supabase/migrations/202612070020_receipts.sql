-- Migration: 202612070020_receipts.sql
-- Description: Módulo Recibos de Venda (tabelas, RLS estrita, contadores, RPCs transacionais e permissões).

-- 1. Permissões de Recibos
insert into public.permissions (code, name, description)
values
  ('receipt.view', 'Visualizar recibos', 'Consultar e imprimir recibos de venda na Assistência Técnica'),
  ('receipt.create', 'Emitir recibos', 'Emitir novos recibos de venda de aparelhos e produtos'),
  ('receipt.cancel', 'Cancelar recibos', 'Cancelar recibos emitidos mantendo histórico imutável')
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description;

-- Conceder para organizações existentes: ADMIN (todas), ATENDENTE (view + create), TECNICO (nenhuma)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'ADMIN'
  and p.code in ('receipt.view', 'receipt.create', 'receipt.cancel')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in ('receipt.view', 'receipt.create')
where r.name = 'ATENDENTE'
on conflict do nothing;

-- Atualizar bootstrap_organization para novas organizações
create or replace function public.bootstrap_organization(org_name text, auth_id uuid, profile_name text, profile_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  org_id uuid;
  profile_id uuid;
  admin_role_id uuid;
begin
  if not exists(select 1 from auth.users where id = auth_id) then
    raise exception 'Usuário do Auth não encontrado';
  end if;
  if exists(select 1 from public.profiles where auth_user_id = auth_id) then
    raise exception 'Usuário já provisionado';
  end if;

  insert into public.organizations(name) values(org_name) returning id into org_id;
  insert into public.profiles(auth_user_id, organization_id, name, email)
  values(auth_id, org_id, profile_name, profile_email)
  returning id into profile_id;

  insert into public.roles(organization_id, name, description, is_system_role)
  values(org_id, 'ADMIN', 'Administrador', true)
  returning id into admin_role_id;

  insert into public.roles(organization_id, name, description, is_system_role)
  values
    (org_id, 'ATENDENTE', 'Atendente', true),
    (org_id, 'TECNICO', 'Técnico', true),
    (org_id, 'GERENTE', 'Gestão operacional', true),
    (org_id, 'VENDEDOR', 'Atendimento e vendas', true),
    (org_id, 'ESTOQUISTA', 'Produtos e estoque', true),
    (org_id, 'FINANCEIRO', 'Operação financeira', true);

  insert into public.role_permissions(role_id, permission_id)
  select admin_role_id, id from public.permissions;

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'ATENDENTE'
    and p.code in (
      'customer.view',
      'customer.create',
      'customer.update',
      'service_order.view',
      'service_order.create',
      'service_order.update',
      'service_order.secret.view',
      'product.view',
      'inventory.view',
      'quote.view',
      'quote.create',
      'quote.update',
      'sale.view',
      'sale.create',
      'delivery.view',
      'receipt.view',
      'receipt.create'
    );

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'TECNICO'
    and p.code in (
      'customer.view',
      'service_order.view',
      'service_order.update',
      'service_order.secret.view',
      'product.view',
      'inventory.view'
    );

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'GERENTE'
    and p.code not in ('user.manage', 'settings.manage');

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'VENDEDOR'
    and p.code in (
      'customer.view',
      'customer.create',
      'customer.update',
      'product.view',
      'inventory.view',
      'quote.view',
      'quote.create',
      'quote.update',
      'sale.view',
      'sale.create'
    );

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'ESTOQUISTA'
    and (p.code like 'product.%' or p.code like 'inventory.%');

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'FINANCEIRO'
    and p.code in ('customer.view', 'sale.view', 'finance.view', 'finance.manage', 'report.view');

  insert into public.user_roles(user_id, role_id) values(profile_id, admin_role_id);
  return org_id;
end $$;

revoke all on function public.bootstrap_organization(text, uuid, text, text) from public;

-- 2. Tabelas
create table if not exists public.receipt_counters (
  organization_id uuid not null references public.organizations(id),
  business_unit_id uuid not null references public.business_units(id),
  year integer not null,
  last_number integer not null default 0 check (last_number >= 0),
  primary key (organization_id, business_unit_id, year),
  foreign key (organization_id, business_unit_id) references public.business_units(organization_id, id)
);

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  business_unit_id uuid not null references public.business_units(id),
  number text not null,
  status text not null default 'ISSUED' check (status in ('ISSUED', 'CANCELLED')),
  customer_id uuid references public.customers(id),
  customer_name text not null,
  customer_document text,
  customer_phone text,
  customer_address text,
  issued_on date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  city text not null default 'Maringá/PR',
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total numeric(14,2) not null check (total > 0 and total <= 10000000),
  payments jsonb not null default '[]'::jsonb,
  amount_in_words text not null,
  warranty_days integer not null default 90 check (warranty_days between 0 and 3650),
  warranty_text text not null default '',
  notes text,
  show_signatures boolean not null default false,
  source_type text check (source_type is null or source_type in ('SERVICE_ORDER', 'SALE')),
  source_id uuid,
  issuer_snapshot jsonb not null default '{}'::jsonb,
  idempotency_key uuid not null,
  printed_count integer not null default 0 check (printed_count >= 0),
  last_printed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id),
  cancellation_reason text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (organization_id, number),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, business_unit_id) references public.business_units(organization_id, id)
);

create table if not exists public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete restrict,
  organization_id uuid not null references public.organizations(id),
  kind text not null check (kind in ('PHONE', 'ACCESSORY', 'PART', 'COMPUTER', 'SERVICE', 'OTHER')),
  description text not null,
  brand text,
  model text,
  color text,
  ram text,
  storage text,
  imei1 text,
  imei2 text,
  serial text,
  condition text not null default 'NEW' check (condition in ('NEW', 'USED', 'REFURBISHED')),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0 and unit_price <= 10000000),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total numeric(14,2) not null check (total >= 0 and total <= 10000000),
  position integer not null default 0,
  product_id uuid references public.products(id),
  created_at timestamptz not null default now()
);

-- Índices
create index if not exists receipts_org_unit_issued_idx
  on public.receipts(organization_id, business_unit_id, issued_on desc, created_at desc);

create index if not exists receipts_customer_idx
  on public.receipts(organization_id, customer_id)
  where customer_id is not null;

create index if not exists receipt_items_receipt_pos_idx
  on public.receipt_items(receipt_id, position);

create index if not exists receipt_items_imei1_idx
  on public.receipt_items(organization_id, imei1)
  where imei1 is not null;

create index if not exists receipt_items_imei2_idx
  on public.receipt_items(organization_id, imei2)
  where imei2 is not null;

-- 3. RLS e privilégios (escrita apenas via RPC)
alter table public.receipt_counters enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;

revoke all on public.receipt_counters from public, anon, authenticated;
revoke all on public.receipts from public, anon, authenticated;
revoke all on public.receipt_items from public, anon, authenticated;

grant select on public.receipts to authenticated;
grant select on public.receipt_items to authenticated;

drop policy if exists receipts_select on public.receipts;
create policy receipts_select
  on public.receipts
  for select to authenticated
  using (
    organization_id = public.current_organization_id()
    and public.user_has_business_unit_access(business_unit_id)
    and public.has_permission('receipt.view')
  );

drop policy if exists receipt_items_select on public.receipt_items;
create policy receipt_items_select
  on public.receipt_items
  for select to authenticated
  using (
    organization_id = public.current_organization_id()
    and public.has_permission('receipt.view')
    and exists (
      select 1
      from public.receipts r
      where r.id = receipt_items.receipt_id
        and r.organization_id = public.current_organization_id()
        and public.user_has_business_unit_access(r.business_unit_id)
    )
  );

-- 4. RPCs SECURITY DEFINER
create or replace function public.create_receipt(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_unit_id uuid;
  v_unit_type public.business_unit_type;
  v_unit_settings jsonb;
  v_org_row public.organizations;
  v_idempotency_key uuid;
  v_existing_id uuid;
  v_customer_id uuid;
  v_customer_name text;
  v_customer_doc_digits text;
  v_customer_document text;
  v_customer_phone text;
  v_customer_address text;
  v_issued_on date;
  v_city text;
  v_discount numeric(14,2);
  v_subtotal numeric(14,2) := 0;
  v_total numeric(14,2);
  v_payments_sum numeric(14,2) := 0;
  v_clean_payments jsonb := '[]'::jsonb;
  v_amount_in_words text;
  v_warranty_days integer;
  v_warranty_text text;
  v_notes text;
  v_show_signatures boolean;
  v_source_type text;
  v_source_id uuid;
  v_issuer_snapshot jsonb;
  v_year integer;
  v_seq integer;
  v_number text;
  v_receipt_id uuid;
  v_items jsonb;
  v_payments jsonb;
  v_item jsonb;
  v_pay jsonb;
  v_pos integer := 0;
  v_kind text;
  v_desc text;
  v_brand text;
  v_model text;
  v_color text;
  v_ram text;
  v_storage text;
  v_imei1 text;
  v_imei2 text;
  v_serial text;
  v_condition text;
  v_qty numeric(12,3);
  v_unit_price numeric(14,2);
  v_item_discount numeric(14,2);
  v_item_total numeric(14,2);
  v_product_id uuid;
  v_pay_method text;
  v_pay_amount numeric(14,2);
  v_pay_installments integer;
  v_luhn_sum integer;
  v_luhn_digit integer;
  v_i integer;
  v_imei_check text;
  v_first_imei_masked text := null;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('receipt.create') then
    raise exception 'Acesso negado';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Dados do recibo inválidos';
  end if;

  begin
    v_unit_id := nullif(trim(p_payload->>'business_unit_id'), '')::uuid;
    v_idempotency_key := nullif(trim(p_payload->>'idempotency_key'), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Identificador inválido no recibo';
  end;

  if v_unit_id is null
     or not public.business_unit_belongs_to_current_org(v_unit_id)
     or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  select type, settings into v_unit_type, v_unit_settings
  from public.business_units
  where id = v_unit_id
    and organization_id = org
    and active = true;

  if v_unit_type is null or v_unit_type <> 'TECHNICAL_ASSISTANCE' then
    raise exception 'Recibos disponíveis apenas na unidade Assistência Técnica';
  end if;

  if v_idempotency_key is null then
    raise exception 'Chave de idempotência obrigatória';
  end if;

  -- Idempotência: retorna recibo existente para a mesma chave
  select id into v_existing_id
  from public.receipts
  where organization_id = org
    and idempotency_key = v_idempotency_key;

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  -- Cliente (cadastrado ou avulso)
  if nullif(trim(p_payload->>'customer_id'), '') is not null then
    begin
      v_customer_id := trim(p_payload->>'customer_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Cliente inválido';
    end;

    if not exists (
      select 1 from public.customers
      where id = v_customer_id
        and organization_id = org
        and business_unit_id = v_unit_id
        and deleted_at is null
    ) then
      raise exception 'Cliente não encontrado nesta unidade';
    end if;
  else
    v_customer_id := null;
  end if;

  v_customer_name := nullif(trim(p_payload->>'customer_name'), '');
  if v_customer_name is null or char_length(v_customer_name) < 2 or char_length(v_customer_name) > 160 then
    raise exception 'Nome do cliente deve ter entre 2 e 160 caracteres';
  end if;

  v_customer_doc_digits := regexp_replace(coalesce(p_payload->>'customer_document', ''), '\D', '', 'g');
  if v_customer_doc_digits <> '' then
    if char_length(v_customer_doc_digits) = 11 then
      v_customer_document := substr(v_customer_doc_digits, 1, 3) || '.' || substr(v_customer_doc_digits, 4, 3) || '.' || substr(v_customer_doc_digits, 7, 3) || '-' || substr(v_customer_doc_digits, 10, 2);
    elsif char_length(v_customer_doc_digits) = 14 then
      v_customer_document := substr(v_customer_doc_digits, 1, 2) || '.' || substr(v_customer_doc_digits, 3, 3) || '.' || substr(v_customer_doc_digits, 6, 3) || '/' || substr(v_customer_doc_digits, 9, 4) || '-' || substr(v_customer_doc_digits, 13, 2);
    else
      raise exception 'Documento do cliente inválido';
    end if;
  else
    v_customer_document := null;
  end if;

  v_customer_phone := left(nullif(trim(p_payload->>'customer_phone'), ''), 24);
  v_customer_address := left(nullif(trim(p_payload->>'customer_address'), ''), 320);

  if nullif(trim(p_payload->>'issued_on'), '') is not null then
    begin
      v_issued_on := trim(p_payload->>'issued_on')::date;
    exception when others then
      raise exception 'Data de emissão inválida';
    end;
  else
    v_issued_on := (now() at time zone 'America/Sao_Paulo')::date;
  end if;

  v_city := coalesce(nullif(trim(p_payload->>'city'), ''), 'Maringá/PR');
  if char_length(v_city) > 100 then
    raise exception 'Cidade inválida';
  end if;

  v_discount := round(coalesce((p_payload->>'discount')::numeric, 0), 2);
  if v_discount < 0 or v_discount > 10000000 then
    raise exception 'Desconto inválido';
  end if;

  v_amount_in_words := nullif(trim(p_payload->>'amount_in_words'), '');
  if v_amount_in_words is null or char_length(v_amount_in_words) > 300 then
    raise exception 'Valor por extenso inválido';
  end if;

  v_warranty_days := coalesce((p_payload->>'warranty_days')::integer, 90);
  if v_warranty_days < 0 or v_warranty_days > 3650 then
    raise exception 'Prazo de garantia inválido';
  end if;

  v_warranty_text := left(coalesce(trim(p_payload->>'warranty_text'), ''), 2000);
  v_notes := left(nullif(trim(p_payload->>'notes'), ''), 1000);
  v_show_signatures := coalesce((p_payload->>'show_signatures')::boolean, false);

  v_source_type := upper(nullif(trim(p_payload->>'source_type'), ''));
  if v_source_type is not null then
    if v_source_type not in ('SERVICE_ORDER', 'SALE') then
      raise exception 'Origem do recibo inválida';
    end if;
    begin
      v_source_id := nullif(trim(p_payload->>'source_id'), '')::uuid;
    exception when invalid_text_representation then
      raise exception 'Identificador de origem inválido';
    end;
    if v_source_id is null then
      raise exception 'Identificador de origem obrigatório';
    end if;

    if v_source_type = 'SERVICE_ORDER' and not exists (
      select 1 from public.service_orders
      where id = v_source_id and organization_id = org and business_unit_id = v_unit_id
    ) then
      raise exception 'Ordem de serviço de origem não encontrada';
    end if;

    if v_source_type = 'SALE' and not exists (
      select 1 from public.sales
      where id = v_source_id and organization_id = org and business_unit_id = v_unit_id
    ) then
      raise exception 'Venda de origem não encontrada';
    end if;
  else
    v_source_id := null;
  end if;

  -- Validação e recálculo dos itens no servidor
  v_items := p_payload->'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) < 1 or jsonb_array_length(v_items) > 30 then
    raise exception 'O recibo deve conter entre 1 e 30 itens';
  end if;

  for v_item in select * from jsonb_array_elements(v_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Item do recibo inválido';
    end if;

    v_kind := upper(nullif(trim(v_item->>'kind'), ''));
    if v_kind is null or v_kind not in ('PHONE', 'ACCESSORY', 'PART', 'COMPUTER', 'SERVICE', 'OTHER') then
      raise exception 'Tipo de item inválido';
    end if;

    v_desc := nullif(trim(v_item->>'description'), '');
    if v_desc is null or char_length(v_desc) > 200 then
      raise exception 'Descrição do item inválida';
    end if;

    v_qty := round(coalesce((v_item->>'quantity')::numeric, 0), 3);
    v_unit_price := round(coalesce((v_item->>'unit_price')::numeric, -1), 2);
    v_item_discount := round(coalesce((v_item->>'discount')::numeric, 0), 2);

    if v_qty <= 0 or v_qty > 10000 then
      raise exception 'Quantidade do item inválida';
    end if;
    if v_unit_price < 0 or v_unit_price > 10000000 then
      raise exception 'Valor unitário do item inválido';
    end if;
    if v_item_discount < 0 or v_item_discount > 10000000 then
      raise exception 'Desconto do item inválido';
    end if;

    v_item_total := round(v_qty * v_unit_price, 2) - v_item_discount;
    if v_item_total < 0 or v_item_total > 10000000 then
      raise exception 'Total do item inválido';
    end if;
    v_subtotal := v_subtotal + v_item_total;

    v_imei1 := nullif(regexp_replace(coalesce(v_item->>'imei1', ''), '\D', '', 'g'), '');
    v_imei2 := nullif(regexp_replace(coalesce(v_item->>'imei2', ''), '\D', '', 'g'), '');

    for v_imei_check in select x from unnest(array[v_imei1, v_imei2]) as x where x is not null loop
      if v_imei_check !~ '^\d{15}$' then
        raise exception 'IMEI deve conter 15 dígitos numéricos';
      end if;
      v_luhn_sum := 0;
      for v_i in 1..15 loop
        v_luhn_digit := substr(v_imei_check, v_i, 1)::integer;
        if (v_i % 2) = 0 then
          v_luhn_digit := v_luhn_digit * 2;
          if v_luhn_digit > 9 then
            v_luhn_digit := v_luhn_digit - 9;
          end if;
        end if;
        v_luhn_sum := v_luhn_sum + v_luhn_digit;
      end loop;
      if (v_luhn_sum % 10) <> 0 then
        raise exception 'IMEI inválido (dígito verificador Luhn incorreto)';
      end if;
    end loop;

    if v_first_imei_masked is null and v_imei1 is not null then
      v_first_imei_masked := substr(v_imei1, 1, 6) || '******' || substr(v_imei1, 13, 3);
    end if;

    if nullif(trim(v_item->>'product_id'), '') is not null then
      begin
        v_product_id := trim(v_item->>'product_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Produto vinculado inválido';
      end;
      if not exists (
        select 1 from public.products
        where id = v_product_id
          and organization_id = org
          and business_unit_id = v_unit_id
          and deleted_at is null
      ) then
        raise exception 'Produto vinculado não encontrado nesta unidade';
      end if;
    end if;
  end loop;

  v_total := round(v_subtotal - v_discount, 2);
  if v_total <= 0 or v_total > 10000000 then
    raise exception 'Total do recibo deve ser maior que zero e até R$ 10.000.000,00';
  end if;

  -- Validação e soma dos pagamentos no servidor
  v_payments := p_payload->'payments';
  if v_payments is null or jsonb_typeof(v_payments) <> 'array'
     or jsonb_array_length(v_payments) < 1 or jsonb_array_length(v_payments) > 10 then
    raise exception 'Informe entre 1 e 10 formas de pagamento';
  end if;

  for v_pay in select * from jsonb_array_elements(v_payments) loop
    if jsonb_typeof(v_pay) <> 'object' then
      raise exception 'Pagamento inválido';
    end if;

    v_pay_method := upper(nullif(trim(v_pay->>'method'), ''));
    if v_pay_method is null or v_pay_method not in ('CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD', 'BANK_TRANSFER') then
      raise exception 'Forma de pagamento inválida';
    end if;

    v_pay_amount := round(coalesce((v_pay->>'amount')::numeric, 0), 2);
    if v_pay_amount <= 0 or v_pay_amount > 10000000 then
      raise exception 'Valor do pagamento inválido';
    end if;

    v_pay_installments := null;
    if v_pay ? 'installments' and nullif(trim(v_pay->>'installments'), '') is not null then
      v_pay_installments := (v_pay->>'installments')::integer;
      if v_pay_installments < 1 or v_pay_installments > 24 then
        raise exception 'Número de parcelas inválido';
      end if;
    end if;

    v_payments_sum := v_payments_sum + v_pay_amount;
    v_clean_payments := v_clean_payments || jsonb_build_object(
      'method', v_pay_method,
      'amount', v_pay_amount,
      'installments', v_pay_installments
    );
  end loop;

  if round(v_payments_sum, 2) <> v_total then
    raise exception 'A soma dos pagamentos não confere com o total do recibo';
  end if;

  -- Snapshot do emissor
  select * into v_org_row from public.organizations where id = org;
  v_issuer_snapshot := jsonb_build_object(
    'name', coalesce(nullif(trim(v_org_row.name), ''), 'MH INFORMÁTICA E CELULARES'),
    'document', coalesce(nullif(trim(v_org_row.document), ''), '34.900.334/0001-33'),
    'address', coalesce(nullif(trim(v_unit_settings->>'address'), ''), 'AV. KAKOGAWA 1334, MARINGÁ-PR – CEP: 87025-000'),
    'phone', coalesce(nullif(trim(v_org_row.phone), ''), '(44) 99919-5079'),
    'email', nullif(trim(v_org_row.email), ''),
    'logo_url', nullif(trim(v_org_row.logo_url), '')
  );

  -- Numeração sequencial atômica por organização/unidade/ano
  v_year := extract(year from v_issued_on)::integer;
  insert into public.receipt_counters (organization_id, business_unit_id, year, last_number)
  values (org, v_unit_id, v_year, 1)
  on conflict (organization_id, business_unit_id, year)
  do update set last_number = public.receipt_counters.last_number + 1
  returning last_number into v_seq;

  v_number := 'REC-' || v_year::text || '-' || lpad(v_seq::text, 6, '0');
  v_receipt_id := gen_random_uuid();

  begin
    insert into public.receipts (
      id,
      organization_id,
      business_unit_id,
      number,
      status,
      customer_id,
      customer_name,
      customer_document,
      customer_phone,
      customer_address,
      issued_on,
      city,
      discount,
      total,
      payments,
      amount_in_words,
      warranty_days,
      warranty_text,
      notes,
      show_signatures,
      source_type,
      source_id,
      issuer_snapshot,
      idempotency_key,
      created_by
    )
    values (
      v_receipt_id,
      org,
      v_unit_id,
      v_number,
      'ISSUED',
      v_customer_id,
      v_customer_name,
      v_customer_document,
      v_customer_phone,
      v_customer_address,
      v_issued_on,
      v_city,
      v_discount,
      v_total,
      v_clean_payments,
      v_amount_in_words,
      v_warranty_days,
      v_warranty_text,
      v_notes,
      v_show_signatures,
      v_source_type,
      v_source_id,
      v_issuer_snapshot,
      v_idempotency_key,
      actor
    );
  exception
    when unique_violation then
      select id into v_existing_id
      from public.receipts
      where organization_id = org
        and idempotency_key = v_idempotency_key;
      if v_existing_id is not null then
        return v_existing_id;
      end if;
      raise;
  end;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_pos := v_pos + 1;
    v_kind := upper(trim(v_item->>'kind'));
    v_desc := trim(v_item->>'description');
    v_brand := left(nullif(trim(v_item->>'brand'), ''), 80);
    v_model := left(nullif(trim(v_item->>'model'), ''), 100);
    v_color := left(nullif(trim(v_item->>'color'), ''), 40);
    v_ram := left(nullif(trim(v_item->>'ram'), ''), 40);
    v_storage := left(nullif(trim(v_item->>'storage'), ''), 40);
    v_imei1 := nullif(regexp_replace(coalesce(v_item->>'imei1', ''), '\D', '', 'g'), '');
    v_imei2 := nullif(regexp_replace(coalesce(v_item->>'imei2', ''), '\D', '', 'g'), '');
    v_serial := left(nullif(trim(v_item->>'serial'), ''), 80);
    v_condition := upper(coalesce(nullif(trim(v_item->>'condition'), ''), 'NEW'));
    if v_condition not in ('NEW', 'USED', 'REFURBISHED') then
      v_condition := 'NEW';
    end if;

    v_qty := round((v_item->>'quantity')::numeric, 3);
    v_unit_price := round((v_item->>'unit_price')::numeric, 2);
    v_item_discount := round(coalesce((v_item->>'discount')::numeric, 0), 2);
    v_item_total := round(v_qty * v_unit_price, 2) - v_item_discount;

    v_product_id := null;
    if nullif(trim(v_item->>'product_id'), '') is not null then
      v_product_id := trim(v_item->>'product_id')::uuid;
    end if;

    insert into public.receipt_items (
      receipt_id,
      organization_id,
      kind,
      description,
      brand,
      model,
      color,
      ram,
      storage,
      imei1,
      imei2,
      serial,
      condition,
      quantity,
      unit_price,
      discount,
      total,
      position,
      product_id
    )
    values (
      v_receipt_id,
      org,
      v_kind,
      v_desc,
      v_brand,
      v_model,
      v_color,
      v_ram,
      v_storage,
      v_imei1,
      v_imei2,
      v_serial,
      v_condition,
      v_qty,
      v_unit_price,
      v_item_discount,
      v_item_total,
      v_pos,
      v_product_id
    );
  end loop;

  insert into public.audit_logs (
    organization_id,
    user_id,
    action,
    entity,
    entity_id,
    new_data
  )
  values (
    org,
    actor,
    'RECEIPT_CREATE',
    'receipts',
    v_receipt_id,
    jsonb_build_object(
      'business_unit_id', v_unit_id,
      'number', v_number,
      'total', v_total,
      'items_count', v_pos,
      'customer_id', v_customer_id,
      'customer_doc_masked', case
        when v_customer_doc_digits <> '' then '***' || right(v_customer_doc_digits, 2)
        else null
      end,
      'first_imei_masked', v_first_imei_masked
    )
  );

  return v_receipt_id;
end $$;

revoke all on function public.create_receipt(jsonb) from public;
grant execute on function public.create_receipt(jsonb) to authenticated;

create or replace function public.cancel_receipt(
  p_id uuid,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_reason text;
  v_row public.receipts;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('receipt.cancel') then
    raise exception 'Acesso negado';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'Informe um motivo com ao menos 5 caracteres';
  end if;

  select * into v_row
  from public.receipts
  where id = p_id
    and organization_id = org
  for update;

  if not found or not public.user_has_business_unit_access(v_row.business_unit_id) then
    raise exception 'Recibo não encontrado';
  end if;

  if v_row.status <> 'ISSUED' then
    raise exception 'Este recibo já foi cancelado';
  end if;

  update public.receipts
  set
    status = 'CANCELLED',
    cancelled_at = now(),
    cancelled_by = actor,
    cancellation_reason = v_reason
  where id = p_id
    and organization_id = org;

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
    org,
    actor,
    'RECEIPT_CANCEL',
    'receipts',
    p_id,
    jsonb_build_object('number', v_row.number, 'status', v_row.status),
    jsonb_build_object('number', v_row.number, 'status', 'CANCELLED', 'reason', v_reason)
  );
end $$;

revoke all on function public.cancel_receipt(uuid, text) from public;
grant execute on function public.cancel_receipt(uuid, text) to authenticated;

create or replace function public.register_receipt_print(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_row public.receipts;
  v_new_count integer;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('receipt.view') then
    raise exception 'Acesso negado';
  end if;

  select * into v_row
  from public.receipts
  where id = p_id
    and organization_id = org
  for update;

  if not found or not public.user_has_business_unit_access(v_row.business_unit_id) then
    raise exception 'Recibo não encontrado';
  end if;

  update public.receipts
  set
    printed_count = printed_count + 1,
    last_printed_at = now()
  where id = p_id
    and organization_id = org
  returning printed_count into v_new_count;

  insert into public.audit_logs (
    organization_id,
    user_id,
    action,
    entity,
    entity_id,
    new_data
  )
  values (
    org,
    actor,
    'RECEIPT_PRINT',
    'receipts',
    p_id,
    jsonb_build_object('number', v_row.number, 'printed_count', v_new_count)
  );

  return v_new_count;
end $$;

revoke all on function public.register_receipt_print(uuid) from public;
grant execute on function public.register_receipt_print(uuid) to authenticated;

create or replace function public.find_receipts_by_imei(p_imei text)
returns table (
  receipt_id uuid,
  number text,
  issued_on date,
  status text,
  customer_masked text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_digits text;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null
     or not (public.has_permission('receipt.view') or public.has_permission('receipt.create')) then
    raise exception 'Acesso negado';
  end if;

  v_digits := regexp_replace(coalesce(p_imei, ''), '\D', '', 'g');
  if char_length(v_digits) <> 15 then
    return;
  end if;

  return query
  select distinct on (r.id)
    r.id as receipt_id,
    r.number,
    r.issued_on,
    r.status,
    (
      split_part(trim(r.customer_name), ' ', 1) ||
      case
        when position(' ' in trim(r.customer_name)) > 0 then ' ***'
        else ''
      end
    ) as customer_masked
  from public.receipt_items ri
  join public.receipts r on r.id = ri.receipt_id
  where ri.organization_id = org
    and r.organization_id = org
    and public.user_has_business_unit_access(r.business_unit_id)
    and (ri.imei1 = v_digits or ri.imei2 = v_digits)
  order by r.id, r.issued_on desc;
end $$;

revoke all on function public.find_receipts_by_imei(text) from public;
grant execute on function public.find_receipts_by_imei(text) to authenticated;
