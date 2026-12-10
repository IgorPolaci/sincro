-- Loja/Delivery: Variações (1 atributo por produto), CRUD completo (editar/excluir)
-- com exclusão lógica auditada, revalidação de carrinho e exclusão controlada de produtos com baixa de estoque.

-- =============================================================================
-- 1. Schema extensions & partial unique indexes
-- =============================================================================

alter table public.products
  add column if not exists is_variation_parent boolean not null default false,
  add column if not exists parent_product_id uuid references public.products(id);

alter table public.products
  drop constraint if exists products_variation_parent_not_child_chk;
alter table public.products
  add constraint products_variation_parent_not_child_chk
  check (not (is_variation_parent and parent_product_id is not null));

create index if not exists products_org_unit_parent_idx
  on public.products (organization_id, business_unit_id, parent_product_id)
  where deleted_at is null;

-- Allow deleted products' SKU/barcode to be reused while keeping active ones strictly unique per store
alter table public.products drop constraint if exists products_org_unit_sku_key;
alter table public.products drop constraint if exists products_org_unit_barcode_key;
create unique index if not exists products_org_unit_sku_active_uidx
  on public.products (organization_id, business_unit_id, sku)
  where deleted_at is null;
create unique index if not exists products_org_unit_barcode_active_uidx
  on public.products (organization_id, business_unit_id, barcode)
  where deleted_at is null and barcode is not null;

alter table public.ecommerce_products
  add column if not exists has_variations boolean not null default false,
  add column if not exists variation_attribute_name text;

create table if not exists public.ecommerce_product_variations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  business_unit_id uuid not null references public.business_units(id),
  ecommerce_product_id uuid not null references public.ecommerce_products(id),
  product_id uuid not null references public.products(id),
  attribute_value text not null,
  price_override numeric(14,2) check (price_override is null or price_override >= 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  removed_at timestamptz,
  removal_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, business_unit_id) references public.business_units(organization_id, id)
);

create unique index if not exists ecommerce_product_variations_unique_value_uidx
  on public.ecommerce_product_variations (ecommerce_product_id, lower(trim(attribute_value)))
  where removed_at is null;

create unique index if not exists ecommerce_product_variations_unique_sku_uidx
  on public.ecommerce_product_variations (organization_id, business_unit_id, product_id)
  where removed_at is null;

create index if not exists ecommerce_product_variations_listing_idx
  on public.ecommerce_product_variations (ecommerce_product_id, sort_order, attribute_value)
  where removed_at is null;

alter table public.ecommerce_product_variations enable row level security;

drop policy if exists ecommerce_variations_select on public.ecommerce_product_variations;
create policy ecommerce_variations_select
  on public.ecommerce_product_variations for select to authenticated
  using (
    organization_id = public.current_organization_id()
    and public.user_has_business_unit_access(business_unit_id)
    and (
      public.has_permission('ecommerce.manage', business_unit_id)
      or public.has_permission('delivery.view', business_unit_id)
      or public.has_permission('product.view', business_unit_id)
      or public.has_permission('sale.create', business_unit_id)
      or public.has_permission('inventory.view', business_unit_id)
    )
  );

drop policy if exists ecommerce_variations_manage on public.ecommerce_product_variations;
create policy ecommerce_variations_manage
  on public.ecommerce_product_variations for all to authenticated
  using (
    organization_id = public.current_organization_id()
    and public.user_has_business_unit_access(business_unit_id)
    and public.has_permission('ecommerce.manage', business_unit_id)
  )
  with check (
    organization_id = public.current_organization_id()
    and public.user_has_business_unit_access(business_unit_id)
    and public.has_permission('ecommerce.manage', business_unit_id)
  );

drop trigger if exists ecommerce_variations_updated_at on public.ecommerce_product_variations;
create trigger ecommerce_variations_updated_at
  before update on public.ecommerce_product_variations
  for each row execute function public.set_updated_at();

drop trigger if exists ecommerce_variations_audit on public.ecommerce_product_variations;
create trigger ecommerce_variations_audit
  after insert or update on public.ecommerce_product_variations
  for each row execute function public.audit_row_change();

create or replace function public.enforce_ecommerce_product_variation_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit_type public.business_unit_type;
  v_ep_org uuid;
  v_ep_unit uuid;
  v_ep_prod uuid;
  v_ep_removed timestamptz;
  v_p_org uuid;
  v_p_unit uuid;
  v_p_parent_flag boolean;
  v_p_deleted timestamptz;
begin
  if new.removed_at is not null then
    return new;
  end if;

  if length(trim(coalesce(new.attribute_value, ''))) < 1 or length(trim(new.attribute_value)) > 80 then
    raise exception 'Informe um valor de variação entre 1 e 80 caracteres';
  end if;

  select bu.type into v_unit_type
  from public.business_units bu
  where bu.id = new.business_unit_id
    and bu.organization_id = new.organization_id
    and bu.active = true;

  if v_unit_type is distinct from 'STORE_DELIVERY' then
    raise exception 'Variações pertencem exclusivamente à unidade Loja e Delivery';
  end if;

  select ep.organization_id, ep.business_unit_id, ep.product_id, ep.removed_at
  into v_ep_org, v_ep_unit, v_ep_prod, v_ep_removed
  from public.ecommerce_products ep
  where ep.id = new.ecommerce_product_id;

  if v_ep_org is null
     or v_ep_removed is not null
     or v_ep_org <> new.organization_id
     or v_ep_unit <> new.business_unit_id then
    raise exception 'Anúncio principal inválido para a variação';
  end if;

  select p.organization_id, p.business_unit_id, p.is_variation_parent, p.deleted_at
  into v_p_org, v_p_unit, v_p_parent_flag, v_p_deleted
  from public.products p
  where p.id = new.product_id;

  if v_p_org is null
     or v_p_deleted is not null
     or v_p_org <> new.organization_id
     or v_p_unit <> new.business_unit_id then
    raise exception 'SKU vinculado pertence a outra unidade ou foi removido';
  end if;

  if v_p_parent_flag then
    raise exception 'Não é permitido vincular um produto pai de variações como variação';
  end if;

  if v_ep_prod = new.product_id then
    raise exception 'Não é permitido vincular o produto principal como sua própria variação';
  end if;

  return new;
end $$;

drop trigger if exists ecommerce_variations_integrity_trg on public.ecommerce_product_variations;
create trigger ecommerce_variations_integrity_trg
  before insert or update on public.ecommerce_product_variations
  for each row execute function public.enforce_ecommerce_product_variation_integrity();

alter table public.online_order_items
  add column if not exists variation_id uuid references public.ecommerce_product_variations(id),
  add column if not exists variation_attribute text,
  add column if not exists variation_value text;

alter table public.online_orders
  add column if not exists client_request_id uuid;

create unique index if not exists online_orders_client_request_uidx
  on public.online_orders (organization_id, business_unit_id, client_request_id)
  where client_request_id is not null;

create table if not exists public.product_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  business_unit_id uuid not null references public.business_units(id),
  client_request_id uuid not null,
  target_product_id uuid not null references public.products(id),
  target_variation_id uuid references public.ecommerce_product_variations(id),
  result jsonb not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (organization_id, business_unit_id, client_request_id)
);

alter table public.product_deletion_requests enable row level security;

drop policy if exists product_deletion_requests_select on public.product_deletion_requests;
create policy product_deletion_requests_select
  on public.product_deletion_requests for select to authenticated
  using (
    organization_id = public.current_organization_id()
    and public.user_has_business_unit_access(business_unit_id)
    and public.has_permission('product.delete', business_unit_id)
  );

-- Logical deletion columns for Categories, Complements, Delivery Zones and Coupons
alter table public.delivery_zones
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id);

alter table public.coupons
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id);

alter table public.ecommerce_option_groups
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id);

alter table public.ecommerce_options
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id);

alter table public.product_categories drop constraint if exists product_categories_organization_id_name_key;
create unique index if not exists product_categories_org_name_active_uidx
  on public.product_categories (organization_id, lower(trim(name)))
  where deleted_at is null;

alter table public.delivery_zones drop constraint if exists delivery_zones_organization_id_business_unit_id_neighborhood_key;
create unique index if not exists delivery_zones_org_unit_neighborhood_active_uidx
  on public.delivery_zones (organization_id, business_unit_id, lower(trim(neighborhood)))
  where deleted_at is null;

alter table public.coupons drop constraint if exists coupons_organization_id_business_unit_id_code_key;
create unique index if not exists coupons_org_unit_code_active_uidx
  on public.coupons (organization_id, business_unit_id, upper(trim(code)))
  where deleted_at is null;

-- =============================================================================
-- 2. Trigger updates: child variation SKUs must NOT spawn separate listings
-- =============================================================================

create or replace function public.provision_ecommerce_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit_type public.business_unit_type;
  v_slug_base text;
  v_slug text;
begin
  if new.parent_product_id is not null or new.deleted_at is not null then
    return new;
  end if;

  select bu.type
  into v_unit_type
  from public.business_units bu
  where bu.id = new.business_unit_id
    and bu.organization_id = new.organization_id
    and bu.active = true;

  if v_unit_type is distinct from 'STORE_DELIVERY' then
    return new;
  end if;

  v_slug_base := trim(both '-' from left(public.normalize_product_slug(new.name), 173));
  if length(v_slug_base) < 1 then
    v_slug_base := 'produto';
  end if;
  v_slug := v_slug_base || '-' || substr(replace(new.id::text, '-', ''), 1, 6);

  insert into public.ecommerce_products (
    organization_id,
    business_unit_id,
    product_id,
    category_id,
    display_name,
    slug,
    online_price,
    is_published,
    published_at
  ) values (
    new.organization_id,
    new.business_unit_id,
    new.id,
    new.category_id,
    new.name,
    v_slug,
    null,
    false,
    null
  )
  on conflict (organization_id, business_unit_id, product_id) where removed_at is null do nothing;

  return new;
end $$;

create or replace function public.enforce_ecommerce_product_unit_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit_type public.business_unit_type;
  v_prod_org uuid;
  v_prod_unit uuid;
  v_parent_prod uuid;
begin
  if new.removed_at is not null then
    return new;
  end if;

  select bu.type into v_unit_type
  from public.business_units bu
  where bu.id = new.business_unit_id
    and bu.organization_id = new.organization_id;

  if v_unit_type is distinct from 'STORE_DELIVERY' then
    raise exception 'Anúncios online pertencem exclusivamente à unidade Loja e Delivery';
  end if;

  select p.organization_id, p.business_unit_id, p.parent_product_id
  into v_prod_org, v_prod_unit, v_parent_prod
  from public.products p
  where p.id = new.product_id;

  if v_prod_org is null
     or v_prod_org <> new.organization_id
     or v_prod_unit <> new.business_unit_id then
    raise exception 'Produto vinculado pertence a outra organização ou unidade operacional';
  end if;

  if v_parent_prod is not null then
    raise exception 'Variação de produto não pode possuir anúncio independente';
  end if;

  return new;
end $$;

-- =============================================================================
-- 3. Unified product creation & update with variations + legacy conversion
-- =============================================================================

create or replace function public.create_ecommerce_product(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_request_id uuid;
  v_product_id uuid;
  v_listing_id uuid;
  v_movement_id uuid;
  v_category_id uuid;
  v_product_name text;
  v_product_sku text;
  v_barcode text;
  v_location text;
  v_is_accessory boolean;
  v_internal_description text;
  v_cost_price numeric;
  v_sale_price numeric;
  v_minimum_stock numeric;
  v_initial_stock numeric;
  v_unit text;
  v_display_name_input text;
  v_slug_input text;
  v_product_slug text;
  v_online_price numeric;
  v_promotional_price numeric;
  v_max_per_order numeric;
  v_short_description text;
  v_public_description text;
  v_seo_title text;
  v_seo_description text;
  v_is_featured boolean;
  v_is_published boolean;
  v_has_storefront_config boolean;
  v_has_variations boolean;
  v_variation_attribute text;
  v_variations jsonb;
  v_var record;
  v_child_id uuid;
  v_existing_prod public.products;
  v_existing_ep public.ecommerce_products;
  v_var_attr_val text;
  v_var_sku text;
  v_var_barcode text;
  v_var_price numeric;
  v_var_min_stock numeric;
  v_var_init_stock numeric;
  v_var_active boolean;
  v_existing_prod_id uuid;
  v_active_var_count integer := 0;
  v_before_qty numeric;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  v_unit_id := nullif(trim(p_input->>'business_unit_id'), '')::uuid;

  if v_org is null or v_actor is null then
    raise exception 'Acesso negado';
  end if;

  if v_unit_id is null
     or not exists (
       select 1
       from public.business_units bu
       where bu.id = v_unit_id
         and bu.organization_id = v_org
         and bu.type = 'STORE_DELIVERY'
         and bu.active = true
     )
     or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  if not public.has_permission('product.create', v_unit_id) then
    raise exception 'Acesso negado';
  end if;

  v_product_name := trim(coalesce(p_input->>'name', ''));
  v_product_sku := trim(coalesce(p_input->>'sku', ''));
  v_barcode := nullif(trim(p_input->>'barcode'), '');
  v_location := nullif(trim(p_input->>'location'), '');
  v_is_accessory := coalesce((p_input->>'is_accessory')::boolean, false);
  v_internal_description := nullif(trim(p_input->>'internal_description'), '');
  v_cost_price := coalesce(nullif(trim(p_input->>'cost_price'), '')::numeric, 0);
  v_sale_price := nullif(trim(p_input->>'sale_price'), '')::numeric;
  v_minimum_stock := coalesce(nullif(trim(p_input->>'minimum_stock'), '')::numeric, 0);
  v_initial_stock := coalesce(nullif(trim(p_input->>'initial_stock'), '')::numeric, 0);
  v_unit := coalesce(nullif(trim(p_input->>'unit'), ''), 'UN');
  v_request_id := nullif(trim(p_input->>'client_request_id'), '')::uuid;

  v_has_variations := coalesce((p_input->>'has_variations')::boolean, false);
  v_variation_attribute := nullif(trim(p_input->>'variation_attribute_name'), '');
  v_variations := coalesce(p_input->'variations', '[]'::jsonb);

  v_display_name_input := nullif(trim(p_input->>'display_name'), '');
  v_slug_input := nullif(trim(p_input->>'slug'), '');
  v_category_id := nullif(trim(p_input->>'category_id'), '')::uuid;
  v_online_price := nullif(trim(p_input->>'online_price'), '')::numeric;
  v_promotional_price := nullif(trim(p_input->>'promotional_price'), '')::numeric;
  v_max_per_order := nullif(trim(p_input->>'max_per_order'), '')::numeric;
  v_short_description := nullif(trim(p_input->>'short_description'), '');
  v_public_description := nullif(trim(p_input->>'description'), '');
  v_seo_title := nullif(trim(p_input->>'seo_title'), '');
  v_seo_description := nullif(trim(p_input->>'seo_description'), '');
  v_is_featured := coalesce((p_input->>'is_featured')::boolean, false);
  v_is_published := coalesce((p_input->>'is_published')::boolean, false);

  v_has_storefront_config := (
    v_is_published
    or v_is_featured
    or v_has_variations
    or v_display_name_input is not null
    or v_slug_input is not null
    or v_category_id is not null
    or v_online_price is not null
    or v_promotional_price is not null
    or v_max_per_order is not null
    or v_short_description is not null
    or v_public_description is not null
    or v_seo_title is not null
    or v_seo_description is not null
  );

  if v_has_storefront_config and not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado para publicar ou configurar a loja online';
  end if;

  if not v_has_variations then
    if v_initial_stock < 0 or v_initial_stock > 999999999 then
      raise exception 'Estoque inicial inválido';
    end if;
    if v_initial_stock > 0 and not public.has_permission('inventory.entry', v_unit_id) then
      raise exception 'Acesso negado para registrar estoque inicial';
    end if;
  end if;

  if v_request_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_org::text || ':' || v_unit_id::text || ':' || v_request_id::text));
    select p.id, ep.id
    into v_product_id, v_listing_id
    from public.products p
    left join public.ecommerce_products ep
      on ep.product_id = p.id
     and ep.organization_id = v_org
     and ep.business_unit_id = v_unit_id
     and ep.removed_at is null
    where p.organization_id = v_org
      and p.business_unit_id = v_unit_id
      and p.client_request_id = v_request_id
    limit 1;

    if v_product_id is not null then
      return jsonb_build_object(
        'product_id', v_product_id,
        'listing_id', v_listing_id,
        'idempotent', true
      );
    end if;
  end if;

  if length(v_product_name) < 3 or length(v_product_name) > 180
     or length(v_product_sku) < 1 or length(v_product_sku) > 60
     or (v_barcode is not null and length(v_barcode) > 80)
     or (v_location is not null and length(v_location) > 80)
     or length(v_unit) < 1 or length(v_unit) > 10
     or (v_internal_description is not null and length(v_internal_description) > 2000)
     or v_sale_price is null or v_sale_price < 0
     or v_cost_price < 0
     or v_minimum_stock < 0
     or (v_online_price is not null and v_online_price < 0)
     or (v_promotional_price is not null and v_promotional_price < 0)
     or (v_max_per_order is not null and v_max_per_order <= 0)
     or (v_short_description is not null and length(v_short_description) > 300)
     or (v_public_description is not null and length(v_public_description) > 5000)
     or (v_seo_title is not null and length(v_seo_title) > 70)
     or (v_seo_description is not null and length(v_seo_description) > 170) then
    raise exception 'Dados do produto inválidos';
  end if;

  if v_has_variations then
    if v_variation_attribute is null or length(v_variation_attribute) < 2 or length(v_variation_attribute) > 60 then
      raise exception 'Informe o nome do atributo de variação (ex.: Sabor, Cor ou Tamanho)';
    end if;
    if jsonb_typeof(v_variations) <> 'array' or jsonb_array_length(v_variations) < 1 then
      raise exception 'Cadastre pelo menos uma variação para o produto';
    end if;
  end if;

  if v_promotional_price is not null and v_promotional_price > coalesce(v_online_price, v_sale_price) then
    raise exception 'O preço promocional não pode superar o preço de venda online';
  end if;

  if v_is_published and (v_display_name_input is null or length(v_display_name_input) < 2 or length(v_display_name_input) > 180 or v_online_price is null) then
    raise exception 'Nome comercial e preço online são obrigatórios para publicar no site';
  end if;

  if v_display_name_input is not null and (length(v_display_name_input) < 2 or length(v_display_name_input) > 180) then
    raise exception 'Nome comercial inválido';
  end if;

  if v_category_id is not null and not exists (
    select 1
    from public.product_categories c
    where c.id = v_category_id
      and c.organization_id = v_org
      and c.active = true
      and c.deleted_at is null
  ) then
    raise exception 'Categoria inválida';
  end if;

  if v_slug_input is not null then
    v_product_slug := public.normalize_product_slug(v_slug_input);
    if length(v_product_slug) < 2 or length(v_product_slug) > 180 or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception 'Endereço (slug) inválido';
    end if;
  end if;

  insert into public.products (
    organization_id, business_unit_id, sku, barcode, name, description, category_id,
    cost_price, sale_price, minimum_stock, unit, location, is_accessory,
    is_variation_parent, client_request_id, created_by, updated_by
  ) values (
    v_org, v_unit_id, v_product_sku, v_barcode, v_product_name, v_internal_description, v_category_id,
    v_cost_price, v_sale_price, v_minimum_stock, v_unit, v_location, v_is_accessory,
    v_has_variations, v_request_id, v_actor, v_actor
  )
  returning id into v_product_id;

  if v_slug_input is null then
    v_product_slug := trim(both '-' from left(public.normalize_product_slug(coalesce(v_display_name_input, v_product_name)), 180));
    if v_is_published then
      if length(v_product_slug) < 2 or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
        raise exception 'Endereço (slug) inválido';
      end if;
    else
      if length(v_product_slug) < 2
         or v_product_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
         or exists (
           select 1
           from public.ecommerce_products ep
           where ep.organization_id = v_org
             and ep.business_unit_id = v_unit_id
             and ep.slug = v_product_slug
             and ep.product_id <> v_product_id
             and ep.removed_at is null
         ) then
        v_product_slug := coalesce(nullif(trim(both '-' from left(v_product_slug, 173)), ''), 'produto')
          || '-' || substr(replace(v_product_id::text, '-', ''), 1, 6);
      end if;
    end if;
  end if;

  select ep.id
  into v_listing_id
  from public.ecommerce_products ep
  where ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.product_id = v_product_id
    and ep.removed_at is null;

  if v_listing_id is null then
    insert into public.ecommerce_products (
      organization_id, business_unit_id, product_id, category_id,
      display_name, slug, online_price, has_variations, variation_attribute_name,
      is_published, published_at
    ) values (
      v_org, v_unit_id, v_product_id, v_category_id,
      coalesce(v_display_name_input, v_product_name), v_product_slug, v_online_price,
      v_has_variations, case when v_has_variations then v_variation_attribute else null end,
      v_is_published, case when v_is_published then now() else null end
    )
    returning id into v_listing_id;
  end if;

  update public.ecommerce_products
  set category_id = v_category_id,
      display_name = coalesce(v_display_name_input, v_product_name),
      slug = v_product_slug,
      online_price = v_online_price,
      promotional_price = v_promotional_price,
      short_description = v_short_description,
      description = v_public_description,
      seo_title = v_seo_title,
      seo_description = v_seo_description,
      max_per_order = v_max_per_order,
      is_featured = v_is_featured,
      has_variations = v_has_variations,
      variation_attribute_name = case when v_has_variations then v_variation_attribute else null end,
      is_published = v_is_published,
      published_at = case when v_is_published then now() else null end
  where id = v_listing_id;

  if v_has_variations then
    insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
    values (v_org, v_unit_id, v_product_id, 0)
    on conflict do nothing;

    for v_var in
      select val, idx from jsonb_array_elements(v_variations) with ordinality as t(val, idx)
    loop
      v_var_attr_val := trim(coalesce(v_var.val->>'attribute_value', ''));
      v_var_sku := trim(coalesce(v_var.val->>'sku', ''));
      v_var_barcode := nullif(trim(v_var.val->>'barcode'), '');
      v_var_price := nullif(trim(v_var.val->>'price_override'), '')::numeric;
      v_var_min_stock := coalesce(nullif(trim(v_var.val->>'minimum_stock'), '')::numeric, v_minimum_stock, 0);
      v_var_init_stock := coalesce(nullif(trim(v_var.val->>'initial_stock'), '')::numeric, 0);
      v_var_active := coalesce((v_var.val->>'active')::boolean, true);
      v_existing_prod_id := nullif(trim(v_var.val->>'existing_product_id'), '')::uuid;

      if length(v_var_attr_val) < 1 or length(v_var_attr_val) > 80 then
        raise exception 'Informe o nome de cada variação';
      end if;
      if v_var_min_stock < 0 or v_var_init_stock < 0 or v_var_init_stock > 999999999 then
        raise exception 'Quantidade inválida para a variação %', v_var_attr_val;
      end if;
      if v_var_init_stock > 0 and not public.has_permission('inventory.entry', v_unit_id) then
        raise exception 'Acesso negado para registrar estoque inicial';
      end if;
      if v_var_price is not null and v_var_price < 0 then
        raise exception 'Preço inválido para a variação %', v_var_attr_val;
      end if;
      if v_var_active then
        v_active_var_count := v_active_var_count + 1;
      end if;

      if v_existing_prod_id is not null then
        select * into v_existing_prod
        from public.products p
        where p.id = v_existing_prod_id
          and p.organization_id = v_org
          and p.business_unit_id = v_unit_id
          and p.deleted_at is null
          and p.active = true
        for update;

        if not found then
          raise exception 'SKU existente inválido ou pertence a outra loja';
        end if;
        if v_existing_prod.is_variation_parent or v_existing_prod.parent_product_id is not null or v_existing_prod.id = v_product_id then
          raise exception 'O produto selecionado (%) já pertence a uma estrutura de variações', v_existing_prod.sku;
        end if;
        if exists (
          select 1 from public.ecommerce_product_variations epv
          where epv.organization_id = v_org
            and epv.business_unit_id = v_unit_id
            and epv.product_id = v_existing_prod.id
            and epv.removed_at is null
        ) then
          raise exception 'O SKU % já está vinculado a outra variação', v_existing_prod.sku;
        end if;

        select * into v_existing_ep
        from public.ecommerce_products ep
        where ep.organization_id = v_org
          and ep.business_unit_id = v_unit_id
          and ep.product_id = v_existing_prod.id
          and ep.removed_at is null
        for update;

        if v_existing_ep.id is not null then
          if v_existing_ep.is_published then
            raise exception 'O SKU % possui anúncio publicado próprio. Despublique-o antes de vincular.', v_existing_prod.sku;
          end if;
          update public.ecommerce_products
          set removed_at = now(),
              removal_reason = 'LINKED_AS_VARIATION',
              is_published = false,
              is_featured = false
          where id = v_existing_ep.id;
        end if;

        update public.products
        set parent_product_id = v_product_id,
            updated_by = v_actor
        where id = v_existing_prod.id;

        v_child_id := v_existing_prod.id;

        insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
        values (v_org, v_unit_id, v_child_id, 0)
        on conflict do nothing;

        if v_var_init_stock > 0 then
          select quantity into v_before_qty
          from public.inventory
          where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id
          for update;
          v_before_qty := coalesce(v_before_qty, 0);

          update public.inventory
          set quantity = v_before_qty + v_var_init_stock, updated_at = now()
          where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id;

          insert into public.inventory_movements (
            organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
            reference_type, reference_id, reason, created_by
          ) values (
            v_org, v_unit_id, v_child_id, 'ENTRY', v_var_init_stock, v_before_qty, v_before_qty + v_var_init_stock,
            'PRODUCT', v_child_id, 'Entrada inicial no vínculo de variação', v_actor
          );
        end if;
      else
        if length(v_var_sku) < 1 or length(v_var_sku) > 60 then
          raise exception 'Informe um SKU válido para a variação %', v_var_attr_val;
        end if;
        if v_var_barcode is not null and length(v_var_barcode) > 80 then
          raise exception 'Código de barras inválido para a variação %', v_var_attr_val;
        end if;

        insert into public.products (
          organization_id, business_unit_id, sku, barcode, name, description, category_id,
          cost_price, sale_price, minimum_stock, unit, location, is_accessory,
          is_variation_parent, parent_product_id, active, created_by, updated_by
        ) values (
          v_org, v_unit_id, v_var_sku, v_var_barcode,
          left(v_product_name || ' — ' || v_var_attr_val, 180),
          v_internal_description, v_category_id,
          v_cost_price, coalesce(v_var_price, v_online_price, v_sale_price),
          v_var_min_stock, v_unit, v_location, v_is_accessory,
          false, v_product_id, v_var_active, v_actor, v_actor
        )
        returning id into v_child_id;

        insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
        values (v_org, v_unit_id, v_child_id, v_var_init_stock)
        on conflict (organization_id, business_unit_id, product_id) do update
          set quantity = public.inventory.quantity + excluded.quantity,
              updated_at = now();

        if v_var_init_stock > 0 then
          insert into public.inventory_movements (
            organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
            reference_type, reference_id, reason, created_by
          ) values (
            v_org, v_unit_id, v_child_id, 'INITIAL', v_var_init_stock, 0, v_var_init_stock,
            'PRODUCT', v_child_id, 'Estoque inicial da variação ' || v_var_attr_val, v_actor
          )
          returning id into v_movement_id;

          insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
          values (
            v_org, v_actor, 'INVENTORY_INITIAL', 'inventory_movements', v_movement_id,
            jsonb_build_object(
              'business_unit_id', v_unit_id,
              'product_id', v_child_id,
              'parent_product_id', v_product_id,
              'attribute_value', v_var_attr_val,
              'quantity', v_var_init_stock,
              'type', 'INITIAL'
            )
          );
        end if;
      end if;

      insert into public.ecommerce_product_variations (
        organization_id, business_unit_id, ecommerce_product_id, product_id,
        attribute_value, price_override, active, sort_order
      ) values (
        v_org, v_unit_id, v_listing_id, v_child_id,
        v_var_attr_val, v_var_price, v_var_active, v_var.idx::integer
      );
    end loop;

    if v_is_published and v_active_var_count = 0 then
      raise exception 'Ative pelo menos uma variação para publicar o produto';
    end if;
  else
    if v_initial_stock > 0 then
      insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
      values (v_org, v_unit_id, v_product_id, v_initial_stock)
      on conflict (organization_id, business_unit_id, product_id) do update
        set quantity = public.inventory.quantity + excluded.quantity,
            updated_at = now();

      insert into public.inventory_movements (
        organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
        reference_type, reference_id, reason, created_by
      ) values (
        v_org, v_unit_id, v_product_id, 'INITIAL', v_initial_stock, 0, v_initial_stock,
        'PRODUCT', v_product_id, 'Estoque inicial no cadastro do produto', v_actor
      )
      returning id into v_movement_id;

      insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
      values (
        v_org, v_actor, 'INVENTORY_INITIAL', 'inventory_movements', v_movement_id,
        jsonb_build_object(
          'business_unit_id', v_unit_id,
          'product_id', v_product_id,
          'quantity', v_initial_stock,
          'type', 'INITIAL'
        )
      );
    else
      insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
      values (v_org, v_unit_id, v_product_id, 0)
      on conflict do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'product_id', v_product_id,
    'listing_id', v_listing_id,
    'idempotent', false
  );
end $$;

create or replace function public.update_store_product(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_product_id uuid;
  v_listing_id uuid;
  v_prod public.products;
  v_ep public.ecommerce_products;
  v_name text;
  v_sku text;
  v_barcode text;
  v_location text;
  v_is_accessory boolean;
  v_internal_description text;
  v_cost_price numeric;
  v_sale_price numeric;
  v_minimum_stock numeric;
  v_unit text;
  v_active boolean;
  v_category_id uuid;
  v_variation_attribute text;
  v_variations jsonb;
  v_var record;
  v_var_id uuid;
  v_child_id uuid;
  v_existing_prod_id uuid;
  v_existing_prod public.products;
  v_existing_ep public.ecommerce_products;
  v_var_attr_val text;
  v_var_sku text;
  v_var_barcode text;
  v_var_price numeric;
  v_var_min_stock numeric;
  v_var_init_stock numeric;
  v_var_active boolean;
  v_before_qty numeric;
  v_active_var_count integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then
    raise exception 'Acesso negado';
  end if;

  v_product_id := nullif(trim(p_input->>'product_id'), '')::uuid;
  if v_product_id is null then
    raise exception 'Produto inválido';
  end if;

  select * into v_prod
  from public.products p
  where p.id = v_product_id
    and p.organization_id = v_org
    and p.deleted_at is null
  for update;

  if not found then
    raise exception 'Produto não encontrado';
  end if;

  v_unit_id := v_prod.business_unit_id;
  if not exists (
    select 1 from public.business_units bu
    where bu.id = v_unit_id and bu.organization_id = v_org and bu.type = 'STORE_DELIVERY' and bu.active = true
  ) or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  if not (public.has_permission('product.update', v_unit_id) or public.has_permission('ecommerce.manage', v_unit_id)) then
    raise exception 'Acesso negado para editar o produto';
  end if;

  select * into v_ep
  from public.ecommerce_products ep
  where ep.product_id = v_product_id
    and ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.removed_at is null
  for update;

  v_listing_id := v_ep.id;

  v_name := trim(coalesce(p_input->>'name', v_prod.name));
  v_sku := trim(coalesce(p_input->>'sku', v_prod.sku));
  v_barcode := case when p_input ? 'barcode' then nullif(trim(p_input->>'barcode'), '') else v_prod.barcode end;
  v_location := case when p_input ? 'location' then nullif(trim(p_input->>'location'), '') else v_prod.location end;
  v_is_accessory := coalesce((p_input->>'is_accessory')::boolean, v_prod.is_accessory);
  v_internal_description := case when p_input ? 'internal_description' then nullif(trim(p_input->>'internal_description'), '') else v_prod.description end;
  v_cost_price := coalesce(nullif(trim(p_input->>'cost_price'), '')::numeric, v_prod.cost_price);
  v_sale_price := coalesce(nullif(trim(p_input->>'sale_price'), '')::numeric, v_prod.sale_price);
  v_minimum_stock := coalesce(nullif(trim(p_input->>'minimum_stock'), '')::numeric, v_prod.minimum_stock);
  v_unit := coalesce(nullif(trim(p_input->>'unit'), ''), v_prod.unit);
  v_active := coalesce((p_input->>'active')::boolean, v_prod.active);
  v_category_id := case when p_input ? 'category_id' then nullif(trim(p_input->>'category_id'), '')::uuid else v_prod.category_id end;

  if length(v_name) < 3 or length(v_name) > 180
     or length(v_sku) < 1 or length(v_sku) > 60
     or (v_barcode is not null and length(v_barcode) > 80)
     or (v_location is not null and length(v_location) > 80)
     or length(v_unit) < 1 or length(v_unit) > 10
     or (v_internal_description is not null and length(v_internal_description) > 2000)
     or v_sale_price < 0 or v_cost_price < 0 or v_minimum_stock < 0 then
    raise exception 'Dados internos inválidos';
  end if;

  if v_category_id is not null and not exists (
    select 1 from public.product_categories c
    where c.id = v_category_id and c.organization_id = v_org and c.active = true and c.deleted_at is null
  ) then
    raise exception 'Categoria inválida';
  end if;

  update public.products
  set name = v_name,
      sku = v_sku,
      barcode = v_barcode,
      location = v_location,
      is_accessory = v_is_accessory,
      description = v_internal_description,
      cost_price = v_cost_price,
      sale_price = v_sale_price,
      minimum_stock = v_minimum_stock,
      unit = v_unit,
      active = v_active,
      category_id = v_category_id,
      updated_by = v_actor
  where id = v_product_id;

  if v_ep.id is not null and v_ep.has_variations and p_input ? 'variations' then
    if not public.has_permission('ecommerce.manage', v_unit_id) then
      raise exception 'Acesso negado para editar variações';
    end if;

    v_variation_attribute := trim(coalesce(p_input->>'variation_attribute_name', v_ep.variation_attribute_name, ''));
    if length(v_variation_attribute) < 2 or length(v_variation_attribute) > 60 then
      raise exception 'Informe um nome válido para o atributo de variação';
    end if;

    v_variations := p_input->'variations';
    if jsonb_typeof(v_variations) <> 'array' or jsonb_array_length(v_variations) < 1 then
      raise exception 'O produto precisa manter ao menos uma variação';
    end if;

    update public.ecommerce_products
    set variation_attribute_name = v_variation_attribute,
        category_id = coalesce(v_category_id, category_id)
    where id = v_ep.id;

    for v_var in
      select val, idx from jsonb_array_elements(v_variations) with ordinality as t(val, idx)
    loop
      v_var_id := nullif(trim(v_var.val->>'id'), '')::uuid;
      v_existing_prod_id := nullif(trim(v_var.val->>'existing_product_id'), '')::uuid;
      v_var_attr_val := trim(coalesce(v_var.val->>'attribute_value', ''));
      v_var_sku := trim(coalesce(v_var.val->>'sku', ''));
      v_var_barcode := nullif(trim(v_var.val->>'barcode'), '');
      v_var_price := nullif(trim(v_var.val->>'price_override'), '')::numeric;
      v_var_min_stock := coalesce(nullif(trim(v_var.val->>'minimum_stock'), '')::numeric, v_minimum_stock, 0);
      v_var_init_stock := coalesce(nullif(trim(v_var.val->>'initial_stock'), '')::numeric, 0);
      v_var_active := coalesce((v_var.val->>'active')::boolean, true);

      if length(v_var_attr_val) < 1 or length(v_var_attr_val) > 80 then
        raise exception 'Informe o nome de cada variação';
      end if;
      if v_var_min_stock < 0 or v_var_init_stock < 0 or v_var_init_stock > 999999999 then
        raise exception 'Quantidade inválida para a variação %', v_var_attr_val;
      end if;
      if v_var_price is not null and v_var_price < 0 then
        raise exception 'Preço inválido para a variação %', v_var_attr_val;
      end if;
      if v_var_active then
        v_active_var_count := v_active_var_count + 1;
      end if;

      if v_var_id is not null then
        select epv.product_id into v_child_id
        from public.ecommerce_product_variations epv
        where epv.id = v_var_id
          and epv.ecommerce_product_id = v_ep.id
          and epv.removed_at is null
        for update;

        if v_child_id is null then
          raise exception 'Variação não encontrada para atualização';
        end if;

        if length(v_var_sku) < 1 or length(v_var_sku) > 60 then
          raise exception 'SKU inválido para a variação %', v_var_attr_val;
        end if;

        update public.products
        set sku = v_var_sku,
            barcode = v_var_barcode,
            name = left(v_name || ' — ' || v_var_attr_val, 180),
            minimum_stock = v_var_min_stock,
            sale_price = coalesce(v_var_price, v_ep.online_price, v_sale_price),
            category_id = coalesce(v_category_id, category_id),
            active = v_var_active,
            updated_by = v_actor
        where id = v_child_id;

        update public.ecommerce_product_variations
        set attribute_value = v_var_attr_val,
            price_override = v_var_price,
            active = v_var_active,
            sort_order = v_var.idx::integer
        where id = v_var_id;
      else
        if v_var_init_stock > 0 and not public.has_permission('inventory.entry', v_unit_id) then
          raise exception 'Acesso negado para registrar estoque inicial';
        end if;

        if v_existing_prod_id is not null then
          select * into v_existing_prod
          from public.products p
          where p.id = v_existing_prod_id
            and p.organization_id = v_org
            and p.business_unit_id = v_unit_id
            and p.deleted_at is null
            and p.active = true
          for update;

          if not found or v_existing_prod.is_variation_parent or v_existing_prod.parent_product_id is not null or v_existing_prod.id = v_product_id then
            raise exception 'SKU selecionado não é elegível para vínculo nesta loja';
          end if;
          if exists (
            select 1 from public.ecommerce_product_variations epv
            where epv.organization_id = v_org and epv.business_unit_id = v_unit_id
              and epv.product_id = v_existing_prod.id and epv.removed_at is null
          ) then
            raise exception 'O SKU % já está vinculado a outra variação', v_existing_prod.sku;
          end if;

          select * into v_existing_ep
          from public.ecommerce_products ep
          where ep.organization_id = v_org and ep.business_unit_id = v_unit_id
            and ep.product_id = v_existing_prod.id and ep.removed_at is null
          for update;

          if v_existing_ep.id is not null then
            if v_existing_ep.is_published then
              raise exception 'O SKU % possui anúncio publicado próprio. Despublique-o antes de vincular.', v_existing_prod.sku;
            end if;
            update public.ecommerce_products
            set removed_at = now(), removal_reason = 'LINKED_AS_VARIATION', is_published = false, is_featured = false
            where id = v_existing_ep.id;
          end if;

          update public.products
          set parent_product_id = v_product_id, updated_by = v_actor
          where id = v_existing_prod.id;

          v_child_id := v_existing_prod.id;
          insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
          values (v_org, v_unit_id, v_child_id, 0) on conflict do nothing;

          if v_var_init_stock > 0 then
            select quantity into v_before_qty
            from public.inventory
            where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id
            for update;
            v_before_qty := coalesce(v_before_qty, 0);
            update public.inventory
            set quantity = v_before_qty + v_var_init_stock, updated_at = now()
            where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id;
            insert into public.inventory_movements (
              organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
              reference_type, reference_id, reason, created_by
            ) values (
              v_org, v_unit_id, v_child_id, 'ENTRY', v_var_init_stock, v_before_qty, v_before_qty + v_var_init_stock,
              'PRODUCT', v_child_id, 'Entrada inicial no vínculo de variação', v_actor
            );
          end if;
        else
          if length(v_var_sku) < 1 or length(v_var_sku) > 60 then
            raise exception 'Informe um SKU válido para a variação %', v_var_attr_val;
          end if;

          insert into public.products (
            organization_id, business_unit_id, sku, barcode, name, description, category_id,
            cost_price, sale_price, minimum_stock, unit, location, is_accessory,
            is_variation_parent, parent_product_id, active, created_by, updated_by
          ) values (
            v_org, v_unit_id, v_var_sku, v_var_barcode,
            left(v_name || ' — ' || v_var_attr_val, 180),
            v_internal_description, v_category_id,
            v_cost_price, coalesce(v_var_price, v_ep.online_price, v_sale_price),
            v_var_min_stock, v_unit, v_location, v_is_accessory,
            false, v_product_id, v_var_active, v_actor, v_actor
          )
          returning id into v_child_id;

          insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
          values (v_org, v_unit_id, v_child_id, v_var_init_stock)
          on conflict (organization_id, business_unit_id, product_id) do update
            set quantity = public.inventory.quantity + excluded.quantity, updated_at = now();

          if v_var_init_stock > 0 then
            insert into public.inventory_movements (
              organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
              reference_type, reference_id, reason, created_by
            ) values (
              v_org, v_unit_id, v_child_id, 'INITIAL', v_var_init_stock, 0, v_var_init_stock,
              'PRODUCT', v_child_id, 'Estoque inicial da variação ' || v_var_attr_val, v_actor
            );
          end if;
        end if;

        insert into public.ecommerce_product_variations (
          organization_id, business_unit_id, ecommerce_product_id, product_id,
          attribute_value, price_override, active, sort_order
        ) values (
          v_org, v_unit_id, v_ep.id, v_child_id,
          v_var_attr_val, v_var_price, v_var_active, v_var.idx::integer
        );
      end if;
    end loop;

    if v_ep.is_published and v_active_var_count = 0 then
      raise exception 'Despublique o produto ou mantenha ao menos uma variação ativa';
    end if;
  end if;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_org, v_actor, 'STORE_PRODUCT_UPDATE', 'products', v_product_id,
    jsonb_build_object('product_id', v_product_id, 'listing_id', v_listing_id, 'name', v_name, 'sku', v_sku)
  );

  return jsonb_build_object('product_id', v_product_id, 'listing_id', v_listing_id);
end $$;

create or replace function public.convert_product_to_variations(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_product_id uuid;
  v_prod public.products;
  v_ep public.ecommerce_products;
  v_inv public.inventory;
  v_parent_stock numeric(14,3) := 0;
  v_active_reserved numeric(14,3) := 0;
  v_attr_name text;
  v_variations jsonb;
  v_var record;
  v_alloc_sum numeric(14,3) := 0;
  v_var_attr_val text;
  v_var_sku text;
  v_var_barcode text;
  v_var_price numeric;
  v_var_min_stock numeric;
  v_var_alloc numeric(14,3);
  v_var_active boolean;
  v_existing_prod_id uuid;
  v_existing_prod public.products;
  v_existing_ep public.ecommerce_products;
  v_child_id uuid;
  v_before_qty numeric(14,3);
  v_active_var_count integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then
    raise exception 'Acesso negado';
  end if;

  v_product_id := nullif(trim(p_input->>'product_id'), '')::uuid;
  if v_product_id is null then
    raise exception 'Produto inválido';
  end if;

  select * into v_prod
  from public.products p
  where p.id = v_product_id
    and p.organization_id = v_org
    and p.deleted_at is null
  for update;

  if not found then
    raise exception 'Produto não encontrado';
  end if;

  v_unit_id := v_prod.business_unit_id;
  if not exists (
    select 1 from public.business_units bu
    where bu.id = v_unit_id and bu.organization_id = v_org and bu.type = 'STORE_DELIVERY' and bu.active = true
  ) or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  if not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado para converter produto em variações';
  end if;

  if v_prod.is_variation_parent or v_prod.parent_product_id is not null then
    raise exception 'Este produto já faz parte de uma estrutura com variações';
  end if;

  select * into v_ep
  from public.ecommerce_products ep
  where ep.product_id = v_product_id
    and ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.removed_at is null
  for update;

  if not found then
    raise exception 'Anúncio da loja não encontrado para este produto';
  end if;

  if v_ep.has_variations then
    raise exception 'Este produto já possui variações cadastradas';
  end if;

  select * into v_inv
  from public.inventory i
  where i.organization_id = v_org
    and i.business_unit_id = v_unit_id
    and i.product_id = v_product_id
  for update;

  v_parent_stock := coalesce(v_inv.quantity, 0);

  select coalesce(sum(ir.quantity), 0) into v_active_reserved
  from public.inventory_reservations ir
  where ir.organization_id = v_org
    and ir.business_unit_id = v_unit_id
    and ir.product_id = v_product_id
    and ir.status = 'ACTIVE'
    and ir.expires_at > now();

  if v_active_reserved > 0 then
    raise exception 'Resolva as reservas ativas (%) antes de converter este produto em variações', v_active_reserved;
  end if;

  if exists (
    select 1
    from public.online_order_items oi
    join public.online_orders o on o.id = oi.order_id
    where oi.product_id = v_product_id
      and o.organization_id = v_org
      and o.business_unit_id = v_unit_id
      and o.status in ('NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
  ) then
    raise exception 'Finalize ou cancele os pedidos online em andamento deste produto antes de convertê-lo';
  end if;

  v_attr_name := trim(coalesce(p_input->>'variation_attribute_name', ''));
  if length(v_attr_name) < 2 or length(v_attr_name) > 60 then
    raise exception 'Informe o nome do atributo de variação (2 a 60 caracteres)';
  end if;

  v_variations := p_input->'variations';
  if v_variations is null or jsonb_typeof(v_variations) <> 'array' or jsonb_array_length(v_variations) < 1 then
    raise exception 'Informe pelo menos uma variação para a conversão';
  end if;

  for v_var in select val from jsonb_array_elements(v_variations) as t(val) loop
    v_var_alloc := coalesce(nullif(trim(v_var.val->>'allocated_stock'), '')::numeric, 0);
    if v_var_alloc < 0 or v_var_alloc > 999999999 then
      raise exception 'Saldo distribuído inválido na conversão';
    end if;
    v_alloc_sum := v_alloc_sum + v_var_alloc;
  end loop;

  if round(v_alloc_sum, 3) <> round(v_parent_stock, 3) then
    raise exception 'A soma distribuída (%) deve ser exatamente igual ao estoque atual do produto (%)', v_alloc_sum, v_parent_stock;
  end if;

  if v_parent_stock > 0 and not (public.has_permission('inventory.adjust', v_unit_id) or public.has_permission('inventory.entry', v_unit_id)) then
    raise exception 'Sem permissão de estoque para distribuir o saldo entre as variações';
  end if;

  if v_parent_stock > 0 then
    update public.inventory
    set quantity = 0, updated_at = now()
    where id = v_inv.id;

    insert into public.inventory_movements (
      organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
      reference_type, reference_id, reason, created_by
    ) values (
      v_org, v_unit_id, v_product_id, 'ADJUSTMENT', -v_parent_stock, v_parent_stock, 0,
      'VARIATION_CONVERSION', v_product_id, 'Saída do produto principal ao distribuir estoque em variações', v_actor
    );
  end if;

  update public.products
  set is_variation_parent = true, updated_by = v_actor
  where id = v_product_id;

  update public.ecommerce_products
  set has_variations = true,
      variation_attribute_name = v_attr_name
  where id = v_ep.id;

  for v_var in
    select val, idx from jsonb_array_elements(v_variations) with ordinality as t(val, idx)
  loop
    v_var_attr_val := trim(coalesce(v_var.val->>'attribute_value', ''));
    v_var_sku := trim(coalesce(v_var.val->>'sku', ''));
    v_var_barcode := nullif(trim(v_var.val->>'barcode'), '');
    v_var_price := nullif(trim(v_var.val->>'price_override'), '')::numeric;
    v_var_min_stock := coalesce(nullif(trim(v_var.val->>'minimum_stock'), '')::numeric, v_prod.minimum_stock, 0);
    v_var_alloc := coalesce(nullif(trim(v_var.val->>'allocated_stock'), '')::numeric, 0);
    v_var_active := coalesce((v_var.val->>'active')::boolean, true);
    v_existing_prod_id := nullif(trim(v_var.val->>'existing_product_id'), '')::uuid;

    if length(v_var_attr_val) < 1 or length(v_var_attr_val) > 80 then
      raise exception 'Informe o nome de cada variação';
    end if;
    if v_var_min_stock < 0 or (v_var_price is not null and v_var_price < 0) then
      raise exception 'Dados inválidos para a variação %', v_var_attr_val;
    end if;
    if v_var_active then
      v_active_var_count := v_active_var_count + 1;
    end if;

    if v_existing_prod_id is not null then
      select * into v_existing_prod
      from public.products p
      where p.id = v_existing_prod_id
        and p.organization_id = v_org
        and p.business_unit_id = v_unit_id
        and p.deleted_at is null
        and p.active = true
      for update;

      if not found or v_existing_prod.is_variation_parent or v_existing_prod.parent_product_id is not null or v_existing_prod.id = v_product_id then
        raise exception 'SKU selecionado não pode ser vinculado como variação';
      end if;
      if exists (
        select 1 from public.ecommerce_product_variations epv
        where epv.organization_id = v_org and epv.business_unit_id = v_unit_id
          and epv.product_id = v_existing_prod.id and epv.removed_at is null
      ) then
        raise exception 'O SKU % já está vinculado a outra variação', v_existing_prod.sku;
      end if;

      select * into v_existing_ep
      from public.ecommerce_products ep
      where ep.organization_id = v_org and ep.business_unit_id = v_unit_id
        and ep.product_id = v_existing_prod.id and ep.removed_at is null
      for update;

      if v_existing_ep.id is not null then
        if v_existing_ep.is_published then
          raise exception 'O SKU % possui anúncio publicado próprio. Despublique-o antes de vincular.', v_existing_prod.sku;
        end if;
        update public.ecommerce_products
        set removed_at = now(), removal_reason = 'LINKED_AS_VARIATION', is_published = false, is_featured = false
        where id = v_existing_ep.id;
      end if;

      update public.products
      set parent_product_id = v_product_id, updated_by = v_actor
      where id = v_existing_prod.id;
      v_child_id := v_existing_prod.id;
    else
      if length(v_var_sku) < 1 or length(v_var_sku) > 60 then
        raise exception 'Informe um SKU válido para a variação %', v_var_attr_val;
      end if;

      insert into public.products (
        organization_id, business_unit_id, sku, barcode, name, description, category_id,
        cost_price, sale_price, minimum_stock, unit, location, is_accessory,
        is_variation_parent, parent_product_id, active, created_by, updated_by
      ) values (
        v_org, v_unit_id, v_var_sku, v_var_barcode,
        left(v_prod.name || ' — ' || v_var_attr_val, 180),
        v_prod.description, v_prod.category_id,
        v_prod.cost_price, coalesce(v_var_price, v_ep.online_price, v_prod.sale_price),
        v_var_min_stock, v_prod.unit, v_prod.location, v_prod.is_accessory,
        false, v_product_id, v_var_active, v_actor, v_actor
      )
      returning id into v_child_id;
    end if;

    insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
    values (v_org, v_unit_id, v_child_id, 0)
    on conflict do nothing;

    if v_var_alloc > 0 then
      select quantity into v_before_qty
      from public.inventory
      where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id
      for update;
      v_before_qty := coalesce(v_before_qty, 0);

      update public.inventory
      set quantity = v_before_qty + v_var_alloc, updated_at = now()
      where organization_id = v_org and business_unit_id = v_unit_id and product_id = v_child_id;

      insert into public.inventory_movements (
        organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
        reference_type, reference_id, reason, created_by
      ) values (
        v_org, v_unit_id, v_child_id, 'ADJUSTMENT', v_var_alloc, v_before_qty, v_before_qty + v_var_alloc,
        'VARIATION_CONVERSION', v_product_id, 'Saldo distribuído da conversão de ' || v_prod.name || ' (' || v_var_attr_val || ')', v_actor
      );
    end if;

    insert into public.ecommerce_product_variations (
      organization_id, business_unit_id, ecommerce_product_id, product_id,
      attribute_value, price_override, active, sort_order
    ) values (
      v_org, v_unit_id, v_ep.id, v_child_id,
      v_var_attr_val, v_var_price, v_var_active, v_var.idx::integer
    );
  end loop;

  if v_ep.is_published and v_active_var_count = 0 then
    raise exception 'Ative pelo menos uma variação para manter o produto publicado';
  end if;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_org, v_actor, 'PRODUCT_CONVERTED_TO_VARIATIONS', 'products', v_product_id,
    jsonb_build_object(
      'product_id', v_product_id,
      'listing_id', v_ep.id,
      'attribute', v_attr_name,
      'distributed_stock', v_parent_stock
    )
  );

  return jsonb_build_object(
    'product_id', v_product_id,
    'listing_id', v_ep.id,
    'distributed_stock', v_parent_stock
  );
end $$;

-- =============================================================================
-- 4. Controlled product & variation deletion (Impact inspection + Transactional execution)
-- =============================================================================

create or replace function public.get_product_deletion_impact(
  p_product_id uuid,
  p_variation_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_prod public.products;
  v_unit_id uuid;
  v_ep public.ecommerce_products;
  v_single_var public.ecommerce_product_variations;
  v_is_published boolean := false;
  v_skus jsonb := '[]'::jsonb;
  v_block_reasons jsonb := '[]'::jsonb;
  v_total_physical numeric(14,3) := 0;
  v_total_reserved numeric(14,3) := 0;
  v_pending_orders integer := 0;
  v_open_service_orders integer := 0;
  v_sig_parts text := '';
  v_rec record;
  v_can_adjust boolean := false;
  v_can_delete boolean := false;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then
    raise exception 'Acesso negado';
  end if;

  select * into v_prod
  from public.products p
  where p.id = p_product_id
    and p.organization_id = v_org
    and p.deleted_at is null;

  if not found then
    raise exception 'Produto não encontrado ou já excluído';
  end if;

  v_unit_id := v_prod.business_unit_id;
  if not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Acesso negado à unidade';
  end if;

  if not (public.has_permission('product.delete', v_unit_id) or (p_variation_id is not null and public.has_permission('ecommerce.manage', v_unit_id))) then
    raise exception 'Você não possui permissão para excluir produtos';
  end if;

  v_can_adjust := public.has_permission('inventory.adjust', v_unit_id);

  select * into v_ep
  from public.ecommerce_products ep
  where ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.product_id = v_prod.id
    and ep.removed_at is null;

  v_is_published := coalesce(v_ep.is_published, false);

  if p_variation_id is not null then
    select * into v_single_var
    from public.ecommerce_product_variations epv
    where epv.id = p_variation_id
      and epv.organization_id = v_org
      and epv.business_unit_id = v_unit_id
      and epv.removed_at is null
      and (v_ep.id is not null and epv.ecommerce_product_id = v_ep.id);

    if not found then
      raise exception 'Variação não encontrada para este produto';
    end if;

    if v_is_published and v_single_var.active then
      v_block_reasons := v_block_reasons || to_jsonb('Despublique este produto no site antes de excluí-lo.'::text);
    end if;
  else
    if v_is_published then
      v_block_reasons := v_block_reasons || to_jsonb('Despublique este produto no site antes de excluí-lo.'::text);
    end if;
  end if;

  for v_rec in
    with target_skus as (
      select
        v_single_var.id as variation_id,
        v_single_var.attribute_value as attribute_value,
        v_single_var.active as variation_active,
        p.id as sku_product_id,
        p.sku,
        p.name,
        false as is_parent_container
      from public.products p
      where p_variation_id is not null
        and p.id = v_single_var.product_id
      union all
      select
        epv.id as variation_id,
        epv.attribute_value,
        epv.active as variation_active,
        p.id as sku_product_id,
        p.sku,
        p.name,
        false as is_parent_container
      from public.ecommerce_product_variations epv
      join public.products p on p.id = epv.product_id
      where p_variation_id is null
        and v_ep.id is not null
        and epv.ecommerce_product_id = v_ep.id
        and epv.removed_at is null
        and p.deleted_at is null
      union all
      select
        null::uuid as variation_id,
        null::text as attribute_value,
        v_prod.active as variation_active,
        v_prod.id as sku_product_id,
        v_prod.sku,
        v_prod.name,
        v_prod.is_variation_parent as is_parent_container
      where p_variation_id is null
        and (not v_prod.is_variation_parent or coalesce((select i.quantity from public.inventory i where i.product_id = v_prod.id and i.business_unit_id = v_unit_id), 0) > 0)
    )
    select
      t.*,
      coalesce(inv.quantity, 0) as physical_stock,
      coalesce((
        select sum(ir.quantity)
        from public.inventory_reservations ir
        where ir.organization_id = v_org
          and ir.business_unit_id = v_unit_id
          and ir.product_id = t.sku_product_id
          and ir.status = 'ACTIVE'
          and ir.expires_at > now()
      ), 0) as reserved_stock,
      (
        select count(*)::integer
        from public.online_order_items oi
        join public.online_orders o on o.id = oi.order_id
        where oi.product_id = t.sku_product_id
          and o.organization_id = v_org
          and o.business_unit_id = v_unit_id
          and o.status in ('NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
      ) as pending_online_orders,
      (
        select count(*)::integer
        from public.service_order_parts sp
        join public.service_orders so on so.id = sp.service_order_id
        join public.service_order_statuses sos on sos.id = so.status_id
        where sp.product_id = t.sku_product_id
          and sp.removed_at is null
          and so.organization_id = v_org
          and so.cancelled_at is null
          and not coalesce(sos.is_final, false)
      ) as open_so_parts,
      (
        exists (
          select 1
          from public.ecommerce_products ep2
          where ep2.organization_id = v_org
            and ep2.business_unit_id = v_unit_id
            and ep2.product_id = t.sku_product_id
            and ep2.removed_at is null
            and (v_ep.id is null or ep2.id <> v_ep.id)
        )
        or exists (
          select 1
          from public.ecommerce_product_variations epv2
          where epv2.organization_id = v_org
            and epv2.business_unit_id = v_unit_id
            and epv2.product_id = t.sku_product_id
            and epv2.removed_at is null
            and (v_ep.id is null or epv2.ecommerce_product_id <> v_ep.id or (p_variation_id is not null and epv2.id <> p_variation_id))
        )
      ) as is_shared_link
    from target_skus t
    left join public.inventory inv
      on inv.organization_id = v_org
     and inv.business_unit_id = v_unit_id
     and inv.product_id = t.sku_product_id
    order by t.is_parent_container asc, t.attribute_value nulls last, t.sku
  loop
    v_pending_orders := v_pending_orders + v_rec.pending_online_orders;
    v_open_service_orders := v_open_service_orders + v_rec.open_so_parts;
    v_total_reserved := v_total_reserved + v_rec.reserved_stock;
    if not v_rec.is_shared_link and not v_rec.is_parent_container then
      v_total_physical := v_total_physical + v_rec.physical_stock;
    end if;

    v_skus := v_skus || jsonb_build_object(
      'variation_id', v_rec.variation_id,
      'attribute_value', v_rec.attribute_value,
      'variation_active', v_rec.variation_active,
      'product_id', v_rec.sku_product_id,
      'sku', v_rec.sku,
      'name', v_rec.name,
      'physical_stock', v_rec.physical_stock,
      'reserved_stock', v_rec.reserved_stock,
      'pending_online_orders', v_rec.pending_online_orders,
      'open_service_orders', v_rec.open_so_parts,
      'is_shared_link', v_rec.is_shared_link,
      'is_parent_container', v_rec.is_parent_container
    );

    v_sig_parts := v_sig_parts || format(
      '%s:%s:%s:%s:%s:%s;',
      v_rec.sku_product_id,
      coalesce(v_rec.variation_id::text, 'none'),
      v_rec.physical_stock,
      v_rec.reserved_stock,
      v_rec.is_shared_link,
      v_rec.pending_online_orders + v_rec.open_so_parts
    );
  end loop;

  if v_total_reserved > 0 or v_pending_orders > 0 then
    v_block_reasons := v_block_reasons || to_jsonb(
      'Há reservas ou pedidos em andamento usando este estoque. Confirme, entregue ou cancele os pedidos pendentes em Pedidos antes de excluir.'::text
    );
  end if;

  if v_open_service_orders > 0 then
    v_block_reasons := v_block_reasons || to_jsonb(
      'Há ordens de serviço abertas vinculadas a este SKU. Conclua ou remova o item da O.S. antes de excluir.'::text
    );
  end if;

  if v_total_physical > 0 and not v_can_adjust then
    v_block_reasons := v_block_reasons || to_jsonb(
      'Este cadastro possui saldo em estoque e exige permissão de ajuste de estoque para registrar a baixa.'::text
    );
  end if;

  v_can_delete := (jsonb_array_length(v_block_reasons) = 0);

  return jsonb_build_object(
    'product_id', v_prod.id,
    'variation_id', p_variation_id,
    'listing_id', v_ep.id,
    'product_name', coalesce(v_ep.display_name, v_prod.name),
    'is_published', v_is_published,
    'is_variable', (v_prod.is_variation_parent or coalesce(v_ep.has_variations, false)),
    'variation_attribute_name', v_ep.variation_attribute_name,
    'target_label', coalesce(v_single_var.attribute_value, coalesce(v_ep.display_name, v_prod.name)),
    'can_delete', v_can_delete,
    'can_adjust_inventory', v_can_adjust,
    'block_reasons', v_block_reasons,
    'total_physical_stock', v_total_physical,
    'total_reserved_stock', v_total_reserved,
    'skus', v_skus,
    'impact_signature', md5(v_is_published::text || '|' || coalesce(v_single_var.active::text, 'none') || '|' || v_sig_parts)
  );
end $$;

create or replace function public.delete_product_controlled(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_product_id uuid;
  v_variation_id uuid;
  v_request_id uuid;
  v_confirm_delete boolean;
  v_confirm_writeoff boolean;
  v_expected_total numeric(14,3);
  v_expected_sig text;
  v_reason text;
  v_prod public.products;
  v_ep public.ecommerce_products;
  v_single_var public.ecommerce_product_variations;
  v_live_impact jsonb;
  v_live_total numeric(14,3);
  v_live_sig text;
  v_existing_req public.product_deletion_requests;
  v_sku_item jsonb;
  v_sku_pid uuid;
  v_var_row_id uuid;
  v_phys numeric(14,3);
  v_is_shared boolean;
  v_is_parent_ctr boolean;
  v_exit_count integer := 0;
  v_written_off numeric(14,3) := 0;
  v_archived_skus jsonb := '[]'::jsonb;
  v_del_time timestamptz := now();
  v_result jsonb;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then
    raise exception 'Acesso negado';
  end if;

  v_product_id := nullif(trim(p_input->>'product_id'), '')::uuid;
  v_variation_id := nullif(trim(p_input->>'variation_id'), '')::uuid;
  v_request_id := nullif(trim(p_input->>'client_request_id'), '')::uuid;
  v_confirm_delete := coalesce((p_input->>'confirm_delete')::boolean, false);
  v_confirm_writeoff := coalesce((p_input->>'confirm_stock_writeoff')::boolean, false);
  v_expected_total := coalesce(nullif(trim(p_input->>'expected_stock_total'), '')::numeric, 0);
  v_expected_sig := nullif(trim(p_input->>'expected_impact_signature'), '');
  v_reason := nullif(trim(p_input->>'reason'), '');

  if v_product_id is null then
    raise exception 'Produto inválido para exclusão';
  end if;

  -- Locate unit even if idempotent retry arrives after soft delete
  select business_unit_id into v_unit_id
  from public.products
  where id = v_product_id and organization_id = v_org;

  if v_unit_id is null or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Produto ou unidade inválida';
  end if;

  if not (public.has_permission('product.delete', v_unit_id) or (v_variation_id is not null and public.has_permission('ecommerce.manage', v_unit_id))) then
    raise exception 'Você não possui permissão para excluir produtos';
  end if;

  if v_request_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_org::text || ':' || v_unit_id::text || ':del:' || v_request_id::text));
    select * into v_existing_req
    from public.product_deletion_requests
    where organization_id = v_org
      and business_unit_id = v_unit_id
      and client_request_id = v_request_id;

    if found then
      return v_existing_req.result || jsonb_build_object('idempotent', true);
    end if;
  end if;

  select * into v_prod
  from public.products p
  where p.id = v_product_id and p.organization_id = v_org and p.deleted_at is null
  for update;

  if not found then
    raise exception 'Produto não encontrado ou já excluído';
  end if;

  select * into v_ep
  from public.ecommerce_products ep
  where ep.organization_id = v_org
    and ep.business_unit_id = v_unit_id
    and ep.product_id = v_product_id
    and ep.removed_at is null
  for update;

  if v_variation_id is not null then
    select * into v_single_var
    from public.ecommerce_product_variations epv
    where epv.id = v_variation_id
      and epv.ecommerce_product_id = v_ep.id
      and epv.removed_at is null
    for update;

    if not found then
      raise exception 'Variação não encontrada ou já removida';
    end if;
  end if;

  -- Lock all target products and inventories in deterministic order to stay compatible with sales & publishing
  perform 1
  from public.products p
  where p.organization_id = v_org
    and p.business_unit_id = v_unit_id
    and p.deleted_at is null
    and (
      p.id = v_product_id
      or (v_variation_id is not null and p.id = v_single_var.product_id)
      or (v_variation_id is null and v_ep.id is not null and p.id in (
        select epv.product_id from public.ecommerce_product_variations epv
        where epv.ecommerce_product_id = v_ep.id and epv.removed_at is null
      ))
    )
  order by p.id
  for update;

  perform 1
  from public.inventory i
  where i.organization_id = v_org
    and i.business_unit_id = v_unit_id
    and (
      i.product_id = v_product_id
      or (v_variation_id is not null and i.product_id = v_single_var.product_id)
      or (v_variation_id is null and v_ep.id is not null and i.product_id in (
        select epv.product_id from public.ecommerce_product_variations epv
        where epv.ecommerce_product_id = v_ep.id and epv.removed_at is null
      ))
    )
  order by i.product_id
  for update;

  v_live_impact := public.get_product_deletion_impact(v_product_id, v_variation_id);

  if coalesce((v_live_impact->>'is_published')::boolean, false)
     and (v_variation_id is null or coalesce(v_single_var.active, false)) then
    raise exception 'Despublique este produto no site antes de excluí-lo.';
  end if;

  if not coalesce((v_live_impact->>'can_delete')::boolean, false) then
    raise exception '%', coalesce(v_live_impact->'block_reasons'->>0, 'Exclusão bloqueada pelas regras de operação');
  end if;

  v_live_total := coalesce((v_live_impact->>'total_physical_stock')::numeric, 0);
  v_live_sig := v_live_impact->>'impact_signature';

  if v_expected_sig is null or v_expected_sig <> v_live_sig or round(v_expected_total, 3) <> round(v_live_total, 3) then
    raise exception 'O estoque ou o status deste produto mudou desde a verificação. Recarregue o impacto e confirme novamente.';
  end if;

  if not v_confirm_delete then
    raise exception 'Confirme a exclusão do cadastro antes de prosseguir';
  end if;

  if v_live_total > 0 then
    if not v_confirm_writeoff then
      raise exception 'Autorize expressamente a baixa do estoque antes de excluir';
    end if;
    if not public.has_permission('inventory.adjust', v_unit_id) then
      raise exception 'Você não possui permissão para dar baixa no estoque';
    end if;
  end if;

  for v_sku_item in select * from jsonb_array_elements(coalesce(v_live_impact->'skus', '[]'::jsonb)) loop
    v_sku_pid := (v_sku_item->>'product_id')::uuid;
    v_var_row_id := nullif(v_sku_item->>'variation_id', '')::uuid;
    v_phys := coalesce((v_sku_item->>'physical_stock')::numeric, 0);
    v_is_shared := coalesce((v_sku_item->>'is_shared_link')::boolean, false);
    v_is_parent_ctr := coalesce((v_sku_item->>'is_parent_container')::boolean, false);

    if not v_is_shared and not v_is_parent_ctr and v_phys > 0 then
      update public.inventory
      set quantity = 0, updated_at = v_del_time
      where organization_id = v_org
        and business_unit_id = v_unit_id
        and product_id = v_sku_pid;

      insert into public.inventory_movements (
        organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
        reference_type, reference_id, reason, created_by
      ) values (
        v_org, v_unit_id, v_sku_pid, 'EXIT', -v_phys, v_phys, 0,
        'PRODUCT_DELETION', coalesce(v_var_row_id, v_product_id),
        coalesce(v_reason, 'Baixa de estoque por exclusão de cadastro'), v_actor
      );

      v_exit_count := v_exit_count + 1;
      v_written_off := v_written_off + v_phys;
    end if;

    if v_var_row_id is not null then
      update public.ecommerce_product_variations
      set removed_at = v_del_time,
          active = false,
          removal_reason = coalesce(v_reason, case when v_variation_id is not null then 'VARIATION_DELETED' else 'PARENT_PRODUCT_DELETED' end)
      where id = v_var_row_id
        and removed_at is null;
    end if;

    if not v_is_shared then
      update public.products
      set deleted_at = v_del_time,
          deleted_by = v_actor,
          active = false,
          updated_by = v_actor
      where id = v_sku_pid
        and deleted_at is null;

      v_archived_skus := v_archived_skus || to_jsonb(v_sku_item->>'sku');
    end if;
  end loop;

  if v_variation_id is null then
    -- Ensure parent is archived even if excluded from skus list when parent container has 0 stock
    update public.products
    set deleted_at = v_del_time,
        deleted_by = v_actor,
        active = false,
        updated_by = v_actor
    where id = v_product_id
      and deleted_at is null;

    if v_ep.id is not null then
      update public.ecommerce_products
      set removed_at = v_del_time,
          removal_reason = coalesce(v_reason, 'PRODUCT_DELETED'),
          is_published = false,
          is_featured = false,
          published_at = null
      where id = v_ep.id;

      update public.ecommerce_product_suggestions
      set active = false
      where organization_id = v_org
        and (ecommerce_product_id = v_ep.id or suggested_ecommerce_product_id = v_ep.id);
    end if;
  end if;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_org,
    v_actor,
    case when v_variation_id is not null then 'VARIATION_CONTROLLED_DELETE' else 'PRODUCT_CONTROLLED_DELETE' end,
    case when v_variation_id is not null then 'ecommerce_product_variations' else 'products' end,
    coalesce(v_variation_id, v_product_id),
    jsonb_build_object(
      'product_id', v_product_id,
      'variation_id', v_variation_id,
      'exit_movements_count', v_exit_count,
      'total_written_off', v_written_off,
      'archived_skus', v_archived_skus,
      'reason', v_reason
    )
  );

  v_result := jsonb_build_object(
    'deleted', true,
    'idempotent', false,
    'product_id', v_product_id,
    'variation_id', v_variation_id,
    'exit_movements_count', v_exit_count,
    'total_written_off', v_written_off,
    'archived_skus', v_archived_skus
  );

  if v_request_id is not null then
    insert into public.product_deletion_requests (
      organization_id, business_unit_id, client_request_id,
      target_product_id, target_variation_id, result, created_by
    ) values (
      v_org, v_unit_id, v_request_id,
      v_product_id, v_variation_id, v_result, v_actor
    );
  end if;

  return v_result;
end $$;

-- =============================================================================
-- 5. Categories, Complements, Delivery Zones, Coupons & Trash Restore RPCs
-- =============================================================================

create or replace function public.delete_product_category_controlled(
  p_category_id uuid,
  p_mode text,
  p_reassign_category_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_cat public.product_categories;
  v_target public.product_categories;
  v_affected_products integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null or not public.has_permission('ecommerce.manage') then
    raise exception 'Acesso negado';
  end if;

  select * into v_cat
  from public.product_categories
  where id = p_category_id and organization_id = v_org and deleted_at is null
  for update;

  if not found then
    raise exception 'Categoria não encontrada';
  end if;

  if p_mode not in ('REASSIGN', 'UNLINK') then
    raise exception 'Modo de exclusão inválido';
  end if;

  if p_mode = 'REASSIGN' then
    if p_reassign_category_id is null or p_reassign_category_id = p_category_id then
      raise exception 'Selecione outra categoria ativa para reatribuir os produtos';
    end if;

    select * into v_target
    from public.product_categories
    where id = p_reassign_category_id and organization_id = v_org and active = true and deleted_at is null;

    if not found then
      raise exception 'Categoria de destino inválida';
    end if;

    update public.products
    set category_id = v_target.id, updated_by = v_actor
    where organization_id = v_org and category_id = p_category_id;

    update public.ecommerce_products
    set category_id = v_target.id
    where organization_id = v_org and category_id = p_category_id and removed_at is null;
  else
    update public.products
    set category_id = null, updated_by = v_actor
    where organization_id = v_org and category_id = p_category_id;

    update public.ecommerce_products
    set category_id = null
    where organization_id = v_org and category_id = p_category_id and removed_at is null;
  end if;

  get diagnostics v_affected_products = row_count;

  update public.product_categories
  set deleted_at = now(), active = false
  where id = p_category_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org, v_actor, 'CATEGORY_SOFT_DELETE', 'product_categories', p_category_id,
    jsonb_build_object('name', v_cat.name),
    jsonb_build_object('mode', p_mode, 'reassign_category_id', p_reassign_category_id, 'affected_listings', v_affected_products)
  );

  return jsonb_build_object('deleted', true, 'mode', p_mode, 'affected', v_affected_products);
end $$;

create or replace function public.update_ecommerce_option_group(
  p_group_id uuid,
  p_name text,
  p_minimum_selections integer,
  p_maximum_selections integer,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_group public.ecommerce_option_groups;
  v_unit_id uuid;
  v_active_options integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select g.*
  into v_group
  from public.ecommerce_option_groups g
  join public.ecommerce_products ep on ep.id = g.ecommerce_product_id and ep.removed_at is null
  where g.id = p_group_id and g.organization_id = v_org and g.deleted_at is null
  for update of g;

  if not found then raise exception 'Grupo de complementos não encontrado'; end if;
  select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;

  if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado';
  end if;

  if length(trim(coalesce(p_name, ''))) < 1 or length(trim(p_name)) > 80 then
    raise exception 'Informe um nome válido para o grupo';
  end if;
  if p_minimum_selections < 0 or p_maximum_selections < 1 or p_maximum_selections < p_minimum_selections then
    raise exception 'Os limites mínimo e máximo de escolha são inválidos';
  end if;

  if p_active and p_minimum_selections > 0 then
    select count(*)::integer into v_active_options
    from public.ecommerce_options op
    where op.option_group_id = p_group_id and op.active = true and op.deleted_at is null;

    if v_active_options < p_minimum_selections then
      raise exception 'Este grupo obrigatório precisa de pelo menos % opção(ões) ativa(s). Cadastre mais opções ou reduza o mínimo.', p_minimum_selections;
    end if;
  end if;

  update public.ecommerce_option_groups
  set name = trim(p_name),
      minimum_selections = p_minimum_selections,
      maximum_selections = p_maximum_selections,
      active = p_active
  where id = p_group_id;

  return jsonb_build_object('updated', true, 'id', p_group_id);
end $$;

create or replace function public.delete_ecommerce_option_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_group public.ecommerce_option_groups;
  v_unit_id uuid;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select g.* into v_group
  from public.ecommerce_option_groups g
  where g.id = p_group_id and g.organization_id = v_org and g.deleted_at is null
  for update;

  if not found then raise exception 'Grupo de complementos não encontrado'; end if;
  select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;

  if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado';
  end if;

  update public.ecommerce_option_groups
  set deleted_at = now(), deleted_by = v_actor, active = false
  where id = p_group_id;

  update public.ecommerce_options
  set deleted_at = now(), deleted_by = v_actor, active = false
  where option_group_id = p_group_id and deleted_at is null;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data)
  values (v_org, v_actor, 'OPTION_GROUP_SOFT_DELETE', 'ecommerce_option_groups', p_group_id, jsonb_build_object('name', v_group.name));

  return jsonb_build_object('deleted', true, 'id', p_group_id);
end $$;

create or replace function public.update_ecommerce_option(
  p_option_id uuid,
  p_name text,
  p_price_delta numeric,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_opt public.ecommerce_options;
  v_group public.ecommerce_option_groups;
  v_unit_id uuid;
  v_remaining_active integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select op.* into v_opt
  from public.ecommerce_options op
  where op.id = p_option_id and op.organization_id = v_org and op.deleted_at is null
  for update;

  if not found then raise exception 'Opção não encontrada'; end if;
  select g.* into v_group from public.ecommerce_option_groups g where g.id = v_opt.option_group_id for update;
  select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;

  if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado';
  end if;

  if length(trim(coalesce(p_name, ''))) < 1 or length(trim(p_name)) > 80 then
    raise exception 'Informe um nome válido para a opção';
  end if;

  if not p_active and v_group.active and v_group.deleted_at is null and v_group.minimum_selections > 0 then
    select count(*)::integer into v_remaining_active
    from public.ecommerce_options op
    where op.option_group_id = v_group.id and op.id <> p_option_id and op.active = true and op.deleted_at is null;

    if v_remaining_active < v_group.minimum_selections then
      raise exception 'Este grupo obrigatório precisa de pelo menos % opção(ões) ativa(s). Reduza o mínimo ou desative o grupo primeiro.', v_group.minimum_selections;
    end if;
  end if;

  update public.ecommerce_options
  set name = trim(p_name),
      price_delta = coalesce(p_price_delta, 0),
      active = p_active
  where id = p_option_id;

  return jsonb_build_object('updated', true, 'id', p_option_id);
end $$;

create or replace function public.delete_ecommerce_option(p_option_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_opt public.ecommerce_options;
  v_group public.ecommerce_option_groups;
  v_unit_id uuid;
  v_remaining_active integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select op.* into v_opt
  from public.ecommerce_options op
  where op.id = p_option_id and op.organization_id = v_org and op.deleted_at is null
  for update;

  if not found then raise exception 'Opção não encontrada'; end if;
  select g.* into v_group from public.ecommerce_option_groups g where g.id = v_opt.option_group_id for update;
  select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;

  if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
    raise exception 'Acesso negado';
  end if;

  if v_group.active and v_group.deleted_at is null and v_group.minimum_selections > 0 then
    select count(*)::integer into v_remaining_active
    from public.ecommerce_options op
    where op.option_group_id = v_group.id and op.id <> p_option_id and op.active = true and op.deleted_at is null;

    if v_remaining_active < v_group.minimum_selections then
      raise exception 'Este grupo obrigatório precisa de pelo menos % opção(ões) ativa(s). Reduza o mínimo ou desative o grupo primeiro.', v_group.minimum_selections;
    end if;
  end if;

  update public.ecommerce_options
  set deleted_at = now(), deleted_by = v_actor, active = false
  where id = p_option_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data)
  values (v_org, v_actor, 'OPTION_SOFT_DELETE', 'ecommerce_options', p_option_id, jsonb_build_object('name', v_opt.name));

  return jsonb_build_object('deleted', true, 'id', p_option_id);
end $$;

create or replace function public.toggle_ecommerce_entity_safe(
  p_id uuid,
  p_entity text,
  p_active boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_unit_id uuid;
  v_group public.ecommerce_option_groups;
  v_opt public.ecommerce_options;
  v_img public.ecommerce_product_images;
  v_cnt integer := 0;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  if p_entity = 'GROUP' then
    select * into v_group from public.ecommerce_option_groups where id = p_id and organization_id = v_org and deleted_at is null for update;
    if not found then raise exception 'Grupo não encontrado'; end if;
    select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;
    if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
      raise exception 'Acesso negado';
    end if;
    if p_active and v_group.minimum_selections > 0 then
      select count(*)::integer into v_cnt
      from public.ecommerce_options op
      where op.option_group_id = v_group.id and op.active = true and op.deleted_at is null;
      if v_cnt < v_group.minimum_selections then
        raise exception 'Este grupo obrigatório precisa de pelo menos % opção(ões) ativa(s).', v_group.minimum_selections;
      end if;
    end if;
    update public.ecommerce_option_groups set active = p_active where id = p_id;
  elsif p_entity = 'OPTION' then
    select * into v_opt from public.ecommerce_options where id = p_id and organization_id = v_org and deleted_at is null for update;
    if not found then raise exception 'Opção não encontrada'; end if;
    select * into v_group from public.ecommerce_option_groups where id = v_opt.option_group_id for update;
    select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_group.ecommerce_product_id;
    if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
      raise exception 'Acesso negado';
    end if;
    if not p_active and v_group.active and v_group.deleted_at is null and v_group.minimum_selections > 0 then
      select count(*)::integer into v_cnt
      from public.ecommerce_options op
      where op.option_group_id = v_group.id and op.id <> p_id and op.active = true and op.deleted_at is null;
      if v_cnt < v_group.minimum_selections then
        raise exception 'Este grupo obrigatório precisa de pelo menos % opção(ões) ativa(s). Reduza o mínimo ou desative o grupo primeiro.', v_group.minimum_selections;
      end if;
    end if;
    update public.ecommerce_options set active = p_active where id = p_id;
  elsif p_entity = 'IMAGE' then
    select * into v_img from public.ecommerce_product_images where id = p_id and organization_id = v_org for update;
    if not found then raise exception 'Imagem não encontrada'; end if;
    select ep.business_unit_id into v_unit_id from public.ecommerce_products ep where ep.id = v_img.ecommerce_product_id;
    if not public.user_has_business_unit_access(v_unit_id) or not public.has_permission('ecommerce.manage', v_unit_id) then
      raise exception 'Acesso negado';
    end if;
    update public.ecommerce_product_images set removed_at = case when p_active then null else now() end where id = p_id;
  else
    raise exception 'Entidade inválida';
  end if;

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.restore_deleted_entity(
  p_entity text,
  p_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_prod public.products;
  v_cust public.customers;
  v_sup public.suppliers;
  v_cat public.product_categories;
  v_zone public.delivery_zones;
  v_coupon public.coupons;
  v_ep public.ecommerce_products;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null or not public.has_permission('settings.manage') then
    raise exception 'Acesso negado';
  end if;

  if p_entity = 'products' then
    select * into v_prod from public.products where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Produto não encontrado na lixeira'; end if;

    if exists (
      select 1 from public.products p
      where p.organization_id = v_org and p.business_unit_id = v_prod.business_unit_id
        and p.sku = v_prod.sku and p.deleted_at is null
    ) then
      raise exception 'Já existe outro produto ativo com o SKU % nesta unidade', v_prod.sku;
    end if;

    if v_prod.barcode is not null and exists (
      select 1 from public.products p
      where p.organization_id = v_org and p.business_unit_id = v_prod.business_unit_id
        and p.barcode = v_prod.barcode and p.deleted_at is null
    ) then
      raise exception 'Já existe outro produto ativo com o código de barras % nesta unidade', v_prod.barcode;
    end if;

    -- Restored products MUST stay unpublished (is_published = false) and never restore stock automatically
    update public.products
    set deleted_at = null,
        deleted_by = null,
        active = true,
        updated_by = v_actor
    where id = v_prod.id;

    -- Restore child SKUs deleted in the same deletion event (for variable products), keeping stock at 0
    if v_prod.is_variation_parent then
      update public.products
      set deleted_at = null, deleted_by = null, active = true, updated_by = v_actor
      where organization_id = v_org
        and business_unit_id = v_prod.business_unit_id
        and parent_product_id = v_prod.id
        and deleted_at = v_prod.deleted_at;
    end if;

    select * into v_ep
    from public.ecommerce_products
    where organization_id = v_org
      and business_unit_id = v_prod.business_unit_id
      and product_id = v_prod.id
      and removed_at is not null
    order by removed_at desc
    limit 1
    for update;

    if v_ep.id is not null and not exists (
      select 1 from public.ecommerce_products ep2
      where ep2.organization_id = v_org and ep2.business_unit_id = v_ep.business_unit_id
        and ep2.slug = v_ep.slug and ep2.removed_at is null
    ) then
      update public.ecommerce_products
      set removed_at = null,
          removal_reason = null,
          is_published = false,
          is_featured = false,
          published_at = null
      where id = v_ep.id;

      if v_prod.is_variation_parent then
        update public.ecommerce_product_variations
        set removed_at = null, removal_reason = null
        where ecommerce_product_id = v_ep.id
          and removed_at = v_ep.removed_at
          and product_id in (
            select p.id from public.products p where p.deleted_at is null and p.organization_id = v_org
          );
      end if;
    end if;

  elsif p_entity = 'customers' then
    select * into v_cust from public.customers where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Cliente não encontrado na lixeira'; end if;
    update public.customers set deleted_at = null, deleted_by = null, active = true, updated_by = v_actor where id = v_cust.id;

  elsif p_entity = 'suppliers' then
    select * into v_sup from public.suppliers where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Fornecedor não encontrado na lixeira'; end if;
    update public.suppliers set deleted_at = null, deleted_by = null, active = true, updated_by = v_actor where id = v_sup.id;

  elsif p_entity = 'product_categories' then
    select * into v_cat from public.product_categories where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Categoria não encontrada na lixeira'; end if;
    if exists (
      select 1 from public.product_categories c
      where c.organization_id = v_org and lower(trim(c.name)) = lower(trim(v_cat.name)) and c.deleted_at is null
    ) then
      raise exception 'Já existe outra categoria ativa com o nome %', v_cat.name;
    end if;
    update public.product_categories set deleted_at = null, active = true where id = v_cat.id;

  elsif p_entity = 'delivery_zones' then
    select * into v_zone from public.delivery_zones where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Área de entrega não encontrada na lixeira'; end if;
    if exists (
      select 1 from public.delivery_zones z
      where z.organization_id = v_org and z.business_unit_id = v_zone.business_unit_id
        and lower(trim(z.neighborhood)) = lower(trim(v_zone.neighborhood)) and z.deleted_at is null
    ) then
      raise exception 'Já existe uma área ativa para o bairro %', v_zone.neighborhood;
    end if;
    update public.delivery_zones set deleted_at = null, deleted_by = null, active = true where id = v_zone.id;

  elsif p_entity = 'coupons' then
    select * into v_coupon from public.coupons where id = p_id and organization_id = v_org and deleted_at is not null for update;
    if not found then raise exception 'Cupom não encontrado na lixeira'; end if;
    if exists (
      select 1 from public.coupons c
      where c.organization_id = v_org and c.business_unit_id = v_coupon.business_unit_id
        and upper(trim(c.code)) = upper(trim(v_coupon.code)) and c.deleted_at is null
    ) then
      raise exception 'Já existe um cupom ativo com o código %', v_coupon.code;
    end if;
    update public.coupons set deleted_at = null, deleted_by = null, active = true where id = v_coupon.id;

  else
    raise exception 'Tipo de registro inválido';
  end if;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (v_org, v_actor, 'TRASH_RESTORE', p_entity, p_id, jsonb_build_object('restored', true));

  return jsonb_build_object('restored', true, 'entity', p_entity, 'id', p_id);
end $$;

-- =============================================================================
-- 6. Public Catalog, Suggestions, Order Tracking, Quote, Create Order & PDV
-- =============================================================================

create or replace function public.get_public_catalog(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  unit_id uuid;
  settings_row public.delivery_settings;
  result jsonb;
begin
  select o.id, bu.id
  into org, unit_id
  from public.organizations o
  join public.business_units bu
    on bu.organization_id = o.id
   and bu.type = 'STORE_DELIVERY'
   and bu.active
  where o.catalog_slug = lower(trim(p_slug))
    and o.active
  limit 1;

  if org is null or unit_id is null then
    raise exception 'Loja não encontrada';
  end if;

  select *
  into settings_row
  from public.delivery_settings
  where organization_id = org
    and business_unit_id = unit_id;

  select jsonb_build_object(
    'store', jsonb_build_object(
      'name', settings_row.store_name,
      'slug', lower(trim(p_slug)),
      'description', settings_row.description,
      'is_open', settings_row.is_open,
      'minimum_order', settings_row.minimum_order,
      'delivery_enabled', settings_row.delivery_enabled,
      'pickup_enabled', settings_row.pickup_enabled,
      'local_enabled', settings_row.local_enabled,
      'whatsapp', settings_row.whatsapp,
      'opening_hours', settings_row.opening_hours,
      'accent_color', settings_row.accent_color,
      'logo_path', settings_row.logo_path,
      'banner_path', settings_row.banner_path
    ),
    'zones', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', z.id, 'name', z.name, 'neighborhood', z.neighborhood, 'fee', z.fee, 'minimum_order', z.minimum_order)
        order by z.name
      )
      from public.delivery_zones z
      where z.organization_id = org
        and z.business_unit_id = unit_id
        and z.active
        and z.deleted_at is null
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description)
        order by c.name
      )
      from public.product_categories c
      where c.organization_id = org
        and c.active
        and c.deleted_at is null
        and exists (
          select 1
          from public.ecommerce_products ep
          join public.products p
            on p.id = ep.product_id
           and p.organization_id = ep.organization_id
           and p.business_unit_id = ep.business_unit_id
          where ep.category_id = c.id
            and ep.business_unit_id = unit_id
            and ep.is_published
            and ep.removed_at is null
            and p.active
            and p.deleted_at is null
        )
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'listing_id', ep.id,
          'name', ep.display_name,
          'slug', ep.slug,
          'short_description', ep.short_description,
          'description', coalesce(ep.short_description, ep.description, p.description),
          'sku', p.sku,
          'unit', p.unit,
          'price', case
            when ep.has_variations then coalesce(var_agg.min_buyable_price, var_agg.min_active_price, var_agg.listing_base_price)
            else var_agg.listing_base_price
          end,
          'min_price', case
            when ep.has_variations then coalesce(var_agg.min_buyable_price, var_agg.min_active_price, var_agg.listing_base_price)
            else var_agg.listing_base_price
          end,
          'max_price', case
            when ep.has_variations then coalesce(var_agg.max_buyable_price, var_agg.max_active_price, var_agg.listing_base_price)
            else var_agg.listing_base_price
          end,
          'has_price_range', case
            when ep.has_variations then coalesce(var_agg.buyable_min_lt_max, false)
            else false
          end,
          'regular_price', coalesce(ep.online_price, p.sale_price),
          'promotional', case
            when ep.promotional_price is not null
                 and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                 and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
            then true else false
          end,
          'featured', ep.is_featured,
          'delivery', ep.available_for_delivery,
          'pickup', ep.available_for_pickup,
          'available_for_delivery', ep.available_for_delivery,
          'available_for_pickup', ep.available_for_pickup,
          'max_per_order', ep.max_per_order,
          'category_id', ep.category_id,
          'has_variations', ep.has_variations,
          'variation_attribute_name', ep.variation_attribute_name,
          'available_variations_count', case
            when ep.has_variations then coalesce(var_agg.buyable_count, 0)
            else case when greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)) > 0 then 1 else 0 end
          end,
          'available', case
            when ep.has_variations then coalesce(var_agg.total_available, 0)
            else least(
              greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)),
              coalesce(ep.max_per_order, greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)))
            )
          end,
          'variations', case
            when ep.has_variations then coalesce(var_agg.variations_json, '[]'::jsonb)
            else '[]'::jsonb
          end,
          'images', coalesce((
            select jsonb_agg(
              jsonb_build_object('path', img.storage_path, 'alt', img.alt_text, 'primary', img.is_primary)
              order by img.is_primary desc, img.position
            )
            from public.ecommerce_product_images img
            where img.ecommerce_product_id = ep.id and img.removed_at is null
          ), '[]'::jsonb),
          'option_groups', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', g.id,
                'name', g.name,
                'minimum', g.minimum_selections,
                'maximum', g.maximum_selections,
                'options', coalesce((
                  select jsonb_agg(
                    jsonb_build_object('id', op.id, 'name', op.name, 'price_delta', op.price_delta)
                    order by op.position, op.name
                  )
                  from public.ecommerce_options op
                  where op.option_group_id = g.id and op.active and op.deleted_at is null
                ), '[]'::jsonb)
              )
              order by g.position, g.name
            )
            from public.ecommerce_option_groups g
            where g.ecommerce_product_id = ep.id and g.active and g.deleted_at is null
          ), '[]'::jsonb)
        )
        order by ep.is_featured desc, ep.sort_order, ep.display_name
      )
      from public.ecommerce_products ep
      join public.products p
        on p.id = ep.product_id
       and p.organization_id = ep.organization_id
       and p.business_unit_id = ep.business_unit_id
      left join public.inventory i
        on i.organization_id = org
       and i.business_unit_id = unit_id
       and i.product_id = p.id
      left join lateral (
        select sum(ir.quantity) reserved
        from public.inventory_reservations ir
        where ir.organization_id = org
          and ir.business_unit_id = unit_id
          and ir.product_id = p.id
          and ir.status = 'ACTIVE'
          and ir.expires_at > now()
      ) r on true
      left join lateral (
        select
          case
            when ep.promotional_price is not null
                 and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                 and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
            then ep.promotional_price
            else coalesce(ep.online_price, p.sale_price)
          end as listing_base_price,
          coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', v.id,
                'product_id', vp.id,
                'sku', vp.sku,
                'attribute_value', v.attribute_value,
                'price', v_eff.eff_price,
                'available', v_eff.avail_qty,
                'active', v.active
              )
              order by v.sort_order, v.attribute_value
            )
            from public.ecommerce_product_variations v
            join public.products vp
              on vp.id = v.product_id
             and vp.organization_id = org
             and vp.business_unit_id = unit_id
             and vp.active
             and vp.deleted_at is null
            left join public.inventory vi
              on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
            left join lateral (
              select
                coalesce(v.price_override, case
                  when ep.promotional_price is not null
                       and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                       and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
                  then ep.promotional_price
                  else coalesce(ep.online_price, p.sale_price)
                end) as eff_price,
                greatest(0, coalesce(vi.quantity, 0) - coalesce((
                  select sum(vr.quantity)
                  from public.inventory_reservations vr
                  where vr.organization_id = org
                    and vr.business_unit_id = unit_id
                    and vr.product_id = vp.id
                    and vr.status = 'ACTIVE'
                    and vr.expires_at > now()
                ), 0)) as avail_qty
            ) v_eff on true
            where v.ecommerce_product_id = ep.id
              and v.active
              and v.removed_at is null
          ), '[]'::jsonb) as variations_json,
          (
            select count(*)::integer
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            left join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
              and greatest(0, coalesce(vi.quantity, 0) - coalesce((
                select sum(vr.quantity) from public.inventory_reservations vr
                where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                  and vr.status = 'ACTIVE' and vr.expires_at > now()
              ), 0)) > 0
          ) as buyable_count,
          (
            select coalesce(sum(greatest(0, coalesce(vi.quantity, 0) - coalesce((
              select sum(vr.quantity) from public.inventory_reservations vr
              where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                and vr.status = 'ACTIVE' and vr.expires_at > now()
            ), 0))), 0)
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            left join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
          ) as total_available,
          (
            select min(coalesce(v.price_override, case
              when ep.promotional_price is not null
                   and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                   and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
              then ep.promotional_price
              else coalesce(ep.online_price, p.sale_price)
            end))
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            left join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
              and greatest(0, coalesce(vi.quantity, 0) - coalesce((
                select sum(vr.quantity) from public.inventory_reservations vr
                where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                  and vr.status = 'ACTIVE' and vr.expires_at > now()
              ), 0)) > 0
          ) as min_buyable_price,
          (
            select max(coalesce(v.price_override, case
              when ep.promotional_price is not null
                   and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                   and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
              then ep.promotional_price
              else coalesce(ep.online_price, p.sale_price)
            end))
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            left join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
              and greatest(0, coalesce(vi.quantity, 0) - coalesce((
                select sum(vr.quantity) from public.inventory_reservations vr
                where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                  and vr.status = 'ACTIVE' and vr.expires_at > now()
              ), 0)) > 0
          ) as max_buyable_price,
          (
            select min(coalesce(v.price_override, coalesce(ep.online_price, p.sale_price)))
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
          ) as min_active_price,
          (
            select max(coalesce(v.price_override, coalesce(ep.online_price, p.sale_price)))
            from public.ecommerce_product_variations v
            join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
            where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
          ) as max_active_price,
          (
            select coalesce(min(p_eff), 0) < coalesce(max(p_eff), 0)
            from (
              select coalesce(v.price_override, case
                when ep.promotional_price is not null
                     and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
                     and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
                then ep.promotional_price
                else coalesce(ep.online_price, p.sale_price)
              end) as p_eff
              from public.ecommerce_product_variations v
              join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
              left join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
              where v.ecommerce_product_id = ep.id and v.active and v.removed_at is null
                and greatest(0, coalesce(vi.quantity, 0) - coalesce((
                  select sum(vr.quantity) from public.inventory_reservations vr
                  where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                    and vr.status = 'ACTIVE' and vr.expires_at > now()
                ), 0)) > 0
            ) buyable_prices
          ) as buyable_min_lt_max
      ) var_agg on true
      where ep.organization_id = org
        and ep.business_unit_id = unit_id
        and ep.is_published
        and ep.removed_at is null
        and p.active
        and p.deleted_at is null
    ), '[]'::jsonb)
  ) into result;

  return result;
end $$;

create or replace function public.get_public_store_suggestions(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  unit_id uuid;
  result jsonb;
begin
  select o.id, bu.id
  into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active
  limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('source_product_id', source.product_id, 'suggested_product_id', suggested.product_id) order by s.position), '[]'::jsonb)
  into result
  from public.ecommerce_product_suggestions s
  join public.ecommerce_products source
    on source.id = s.ecommerce_product_id
   and source.organization_id = org
   and source.business_unit_id = unit_id
   and source.is_published
   and source.removed_at is null
  join public.ecommerce_products suggested
    on suggested.id = s.suggested_ecommerce_product_id
   and suggested.organization_id = org
   and suggested.business_unit_id = unit_id
   and suggested.is_published
   and suggested.removed_at is null
  join public.products p
    on p.id = suggested.product_id
   and p.organization_id = org
   and p.business_unit_id = unit_id
   and p.active
   and p.deleted_at is null
  left join public.inventory i
    on i.organization_id = org and i.business_unit_id = unit_id and i.product_id = p.id
  where s.organization_id = org and s.active
    and (
      (
        not suggested.has_variations
        and coalesce(i.quantity, 0) > coalesce((
          select sum(r.quantity) from public.inventory_reservations r
          where r.organization_id = org and r.business_unit_id = unit_id and r.product_id = p.id
            and r.status = 'ACTIVE' and r.expires_at > now()
        ), 0)
      )
      or (
        suggested.has_variations
        and exists (
          select 1
          from public.ecommerce_product_variations v
          join public.products vp on vp.id = v.product_id and vp.active and vp.deleted_at is null
          join public.inventory vi on vi.organization_id = org and vi.business_unit_id = unit_id and vi.product_id = vp.id
          where v.ecommerce_product_id = suggested.id and v.active and v.removed_at is null
            and vi.quantity > coalesce((
              select sum(vr.quantity) from public.inventory_reservations vr
              where vr.organization_id = org and vr.business_unit_id = unit_id and vr.product_id = vp.id
                and vr.status = 'ACTIVE' and vr.expires_at > now()
            ), 0)
        )
      )
    );
  return result;
end $$;

create or replace function public.get_public_order(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number,
    'code', o.public_code,
    'customer_name', o.customer_name,
    'status', o.status,
    'fulfillment', o.fulfillment,
    'payment_method', o.payment_method,
    'subtotal', o.subtotal,
    'discount', o.discount,
    'delivery_fee', o.delivery_fee,
    'total', o.total,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'product_name', oi.product_name,
          'sku', oi.sku,
          'variation_attribute', oi.variation_attribute,
          'variation_value', oi.variation_value,
          'quantity', oi.quantity,
          'unit_price', oi.unit_price,
          'total', oi.total,
          'options', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'group_name', opt.group_name,
                'option_name', opt.option_name,
                'price_delta', opt.price_delta
              )
              order by opt.group_name, opt.option_name
            )
            from public.online_order_item_options opt
            where opt.online_order_item_id = oi.id
          ), '[]'::jsonb)
        )
        order by oi.id
      )
      from public.online_order_items oi
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.online_orders o
  where o.public_code = upper(trim(p_code))
  limit 1
$$;

create or replace function public.quote_public_order(
  p_slug text,
  p_fulfillment text,
  p_delivery_zone_id uuid default null,
  p_coupon_code text default null,
  p_items jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  unit_id uuid;
  settings_row public.delivery_settings;
  zone_row public.delivery_zones;
  coupon_row public.coupons;
  item jsonb;
  prod public.products;
  ep public.ecommerce_products;
  var_row public.ecommerce_product_variations;
  var_prod public.products;
  stock_product_id uuid;
  stock_sku text;
  option_id text;
  opt public.ecommerce_options;
  selected_options jsonb;
  selected_opt_count integer;
  group_row public.ecommerce_option_groups;
  item_price numeric(14,2);
  options_delta numeric(14,2);
  line_unit_price numeric(14,2);
  line_total numeric(14,2);
  qty numeric(14,3);
  avail numeric(14,3);
  reserved numeric(14,3);
  prev_demand numeric(14,3);
  demand_map jsonb := '{}'::jsonb;
  subtotal_val numeric(14,2) := 0;
  fee_val numeric(14,2) := 0;
  discount_val numeric(14,2) := 0;
  total_val numeric(14,2) := 0;
  coupon_valid boolean := false;
  coupon_message text := null;
  items_breakdown jsonb := '[]'::jsonb;
  issues jsonb := '[]'::jsonb;
  req_var_id uuid;
  group_sel_count integer;
begin
  select o.id, bu.id into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active
  limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;

  select * into settings_row from public.delivery_settings where organization_id = org and business_unit_id = unit_id;

  if p_fulfillment = 'DELIVERY' and p_delivery_zone_id is not null then
    select * into zone_row
    from public.delivery_zones
    where id = p_delivery_zone_id
      and organization_id = org
      and business_unit_id = unit_id
      and active
      and deleted_at is null;

    if zone_row.id is not null then
      fee_val := zone_row.fee;
    else
      issues := issues || jsonb_build_object(
        'code', 'ZONE_UNAVAILABLE',
        'zone_id', p_delivery_zone_id,
        'message', 'A área de entrega selecionada foi removida ou desativada.'
      );
    end if;
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for item in select * from jsonb_array_elements(p_items) loop
      qty := coalesce(nullif(item->>'quantity', '')::numeric, 0);
      if qty <= 0 then
        issues := issues || jsonb_build_object('code', 'INVALID_QUANTITY', 'message', 'Quantidade inválida no carrinho.');
        continue;
      end if;

      select * into prod
      from public.products
      where id = nullif(item->>'product_id', '')::uuid
        and organization_id = org
        and business_unit_id = unit_id
        and active
        and deleted_at is null;

      if prod.id is null then
        issues := issues || jsonb_build_object(
          'code', 'ITEM_UNAVAILABLE',
          'product_id', item->>'product_id',
          'message', 'Um produto do seu carrinho não está mais disponível.'
        );
        continue;
      end if;

      select * into ep
      from public.ecommerce_products
      where product_id = prod.id
        and organization_id = org
        and business_unit_id = unit_id
        and is_published
        and removed_at is null;

      if ep.id is null then
        issues := issues || jsonb_build_object(
          'code', 'ITEM_UNAVAILABLE',
          'product_id', prod.id,
          'message', format('%s foi despublicado ou removido do catálogo.', prod.name)
        );
        continue;
      end if;

      req_var_id := nullif(item->>'variation_id', '')::uuid;
      var_row := null;
      var_prod := null;

      if ep.has_variations then
        if req_var_id is null then
          issues := issues || jsonb_build_object(
            'code', 'VARIATION_REQUIRED',
            'product_id', prod.id,
            'message', format('Selecione %s para %s.', lower(coalesce(ep.variation_attribute_name, 'uma variação')), ep.display_name)
          );
          continue;
        end if;

        select v.* into var_row
        from public.ecommerce_product_variations v
        where v.id = req_var_id
          and v.ecommerce_product_id = ep.id
          and v.organization_id = org
          and v.business_unit_id = unit_id
          and v.active
          and v.removed_at is null;

        if var_row.id is null then
          issues := issues || jsonb_build_object(
            'code', 'VARIATION_UNAVAILABLE',
            'product_id', prod.id,
            'variation_id', req_var_id,
            'message', format('Uma variação selecionada de %s não está mais disponível.', ep.display_name)
          );
          continue;
        end if;

        select * into var_prod
        from public.products
        where id = var_row.product_id
          and organization_id = org
          and business_unit_id = unit_id
          and active
          and deleted_at is null;

        if var_prod.id is null then
          issues := issues || jsonb_build_object(
            'code', 'VARIATION_UNAVAILABLE',
            'product_id', prod.id,
            'variation_id', req_var_id,
            'message', format('A variação %s de %s foi removida.', var_row.attribute_value, ep.display_name)
          );
          continue;
        end if;

        stock_product_id := var_prod.id;
        stock_sku := var_prod.sku;
      else
        if prod.is_variation_parent then
          issues := issues || jsonb_build_object(
            'code', 'VARIATION_REQUIRED',
            'product_id', prod.id,
            'message', format('%s exige seleção de variação.', ep.display_name)
          );
          continue;
        end if;
        stock_product_id := prod.id;
        stock_sku := prod.sku;
      end if;

      item_price := case
        when ep.promotional_price is not null
             and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
             and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
        then ep.promotional_price
        else coalesce(ep.online_price, prod.sale_price)
      end;

      if ep.has_variations and var_row.price_override is not null then
        item_price := var_row.price_override;
      end if;

      options_delta := 0;
      selected_options := coalesce(item->'option_ids', '[]'::jsonb);
      if jsonb_typeof(selected_options) = 'array' then
        selected_opt_count := 0;
        for option_id in select jsonb_array_elements_text(selected_options) loop
          select op.* into opt
          from public.ecommerce_options op
          join public.ecommerce_option_groups g
            on g.id = op.option_group_id
           and g.active
           and g.deleted_at is null
          where op.id = option_id::uuid
            and op.active
            and op.deleted_at is null
            and g.ecommerce_product_id = ep.id;

          if opt.id is not null then
            options_delta := options_delta + opt.price_delta;
            selected_opt_count := selected_opt_count + 1;
          else
            issues := issues || jsonb_build_object(
              'code', 'OPTION_UNAVAILABLE',
              'product_id', prod.id,
              'variation_id', var_row.id,
              'message', format('Um complemento de %s foi alterado ou removido.', ep.display_name)
            );
          end if;
        end loop;

        for group_row in
          select * from public.ecommerce_option_groups
          where ecommerce_product_id = ep.id and active and deleted_at is null
        loop
          select count(*)::integer into group_sel_count
          from jsonb_array_elements_text(selected_options) s
          join public.ecommerce_options op on op.id = s.value::uuid and op.active and op.deleted_at is null
          where op.option_group_id = group_row.id;

          if group_sel_count < group_row.minimum_selections or group_sel_count > group_row.maximum_selections then
            issues := issues || jsonb_build_object(
              'code', 'OPTION_LIMIT_INVALID',
              'product_id', prod.id,
              'variation_id', var_row.id,
              'message', format('Revise as opções obrigatórias (%s) de %s.', group_row.name, ep.display_name)
            );
          end if;
        end loop;
      end if;

      select coalesce(sum(ir.quantity), 0) into reserved
      from public.inventory_reservations ir
      where ir.organization_id = org
        and ir.business_unit_id = unit_id
        and ir.product_id = stock_product_id
        and ir.status = 'ACTIVE'
        and ir.expires_at > now();

      select greatest(0, coalesce(inv.quantity, 0) - reserved) into avail
      from public.inventory inv
      where inv.organization_id = org and inv.business_unit_id = unit_id and inv.product_id = stock_product_id;
      avail := coalesce(avail, 0);

      prev_demand := coalesce((demand_map->>stock_product_id::text)::numeric, 0);
      demand_map := jsonb_set(demand_map, array[stock_product_id::text], to_jsonb(prev_demand + qty), true);

      if prev_demand + qty > avail then
        issues := issues || jsonb_build_object(
          'code', 'INSUFFICIENT_STOCK',
          'product_id', prod.id,
          'variation_id', var_row.id,
          'available', avail,
          'message', format('Estoque disponível insuficiente para %s%s (disponível: %s).',
            ep.display_name,
            case when var_row.id is not null then ' — ' || var_row.attribute_value else '' end,
            avail::text
          )
        );
      end if;

      line_unit_price := item_price + options_delta;
      line_total := round(line_unit_price * qty, 2);
      subtotal_val := subtotal_val + line_total;

      items_breakdown := items_breakdown || jsonb_build_object(
        'product_id', prod.id,
        'variation_id', var_row.id,
        'variation_attribute', case when var_row.id is not null then ep.variation_attribute_name else null end,
        'variation_value', var_row.attribute_value,
        'sku', stock_sku,
        'name', coalesce(ep.display_name, prod.name),
        'quantity', qty,
        'unit_price', line_unit_price,
        'total', line_total,
        'available', avail
      );
    end loop;
  end if;

  if nullif(trim(p_coupon_code), '') is not null then
    select * into coupon_row
    from public.coupons
    where organization_id = org
      and business_unit_id = unit_id
      and code = upper(trim(p_coupon_code))
      and active
      and deleted_at is null;

    if coupon_row.id is null then
      coupon_valid := false;
      coupon_message := 'Cupom não encontrado ou removido.';
    elsif coupon_row.starts_at is not null and coupon_row.starts_at > now() then
      coupon_valid := false;
      coupon_message := 'Cupom ainda não vigente.';
    elsif coupon_row.ends_at is not null and coupon_row.ends_at < now() then
      coupon_valid := false;
      coupon_message := 'Cupom expirado.';
    elsif coupon_row.usage_limit is not null and coupon_row.usage_count >= coupon_row.usage_limit then
      coupon_valid := false;
      coupon_message := 'Cupom esgotado.';
    elsif coupon_row.minimum_order is not null and subtotal_val < coupon_row.minimum_order then
      coupon_valid := false;
      coupon_message := format('Pedido mínimo para este cupom é %s.', coupon_row.minimum_order::text);
    else
      coupon_valid := true;
      if coupon_row.discount_type = 'PERCENT' then
        discount_val := round(subtotal_val * (coupon_row.discount_value / 100), 2);
        if coupon_row.maximum_discount is not null then
          discount_val := least(discount_val, coupon_row.maximum_discount);
        end if;
      else
        discount_val := least(coupon_row.discount_value, subtotal_val);
      end if;
      coupon_message := 'Cupom aplicado com sucesso.';
    end if;

    if not coupon_valid then
      issues := issues || jsonb_build_object(
        'code', 'COUPON_INVALID',
        'coupon_code', upper(trim(p_coupon_code)),
        'message', coupon_message
      );
    end if;
  end if;

  total_val := greatest(0, subtotal_val + fee_val - discount_val);

  return jsonb_build_object(
    'valid', (jsonb_array_length(issues) = 0),
    'issues', issues,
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

-- Drop old 13-arg overload if replacing with expanded signature, or keep compatible overloaded signature
drop function if exists public.create_public_order(
  text, text, text, public.fulfillment_type, uuid, jsonb,
  public.payment_method, numeric, text, jsonb, text, text, numeric
);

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
  p_expected_total numeric default null,
  p_expected_subtotal numeric default null,
  p_expected_delivery_fee numeric default null,
  p_expected_discount numeric default null,
  p_client_request_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  unit_id uuid;
  settings_row public.delivery_settings;
  zone_row public.delivery_zones;
  coupon_row public.coupons;
  existing_order public.online_orders;
  order_uuid uuid;
  customer_uuid uuid;
  item jsonb;
  product_row public.products;
  listing_row public.ecommerce_products;
  var_row public.ecommerce_product_variations;
  var_prod public.products;
  stock_product_id uuid;
  stock_sku text;
  inventory_row public.inventory;
  qty numeric(14,3);
  reserved numeric(14,3);
  base_price numeric(14,2);
  options_price numeric(14,2);
  line_price numeric(14,2);
  subtotal_value numeric(14,2) := 0;
  discount_value numeric(14,2) := 0;
  fee_value numeric(14,2) := 0;
  total_value numeric(14,2);
  order_number text;
  selected_options jsonb;
  selected_count integer;
  group_row public.ecommerce_option_groups;
  option_row record;
  order_item_id uuid;
  req_var_id uuid;
  resolved_lines jsonb := '[]'::jsonb;
  resolved_line jsonb;
  sku_demand record;
begin
  if length(trim(p_customer_name)) < 2 or length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 8 then
    raise exception 'Dados do cliente inválidos';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then
    raise exception 'Pedido sem itens';
  end if;

  select o.id, bu.id into org, unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id = o.id and bu.type = 'STORE_DELIVERY' and bu.active
  where o.catalog_slug = lower(trim(p_slug)) and o.active
  limit 1;

  if org is null then raise exception 'Loja não encontrada'; end if;

  if p_client_request_id is not null then
    perform pg_advisory_xact_lock(hashtext(org::text || ':' || unit_id::text || ':order:' || p_client_request_id::text));
    select * into existing_order
    from public.online_orders
    where organization_id = org and business_unit_id = unit_id and client_request_id = p_client_request_id
    limit 1;

    if found then
      return jsonb_build_object(
        'id', existing_order.id,
        'number', existing_order.number,
        'public_code', existing_order.public_code,
        'total', existing_order.total,
        'idempotent', true
      );
    end if;
  end if;

  select * into settings_row from public.delivery_settings where organization_id = org and business_unit_id = unit_id;
  if not found or not settings_row.is_open then raise exception 'Loja fechada'; end if;
  if (p_fulfillment = 'DELIVERY' and not settings_row.delivery_enabled)
     or (p_fulfillment = 'PICKUP' and not settings_row.pickup_enabled)
     or (p_fulfillment = 'LOCAL' and not settings_row.local_enabled) then
    raise exception 'Modalidade indisponível';
  end if;

  if p_fulfillment = 'DELIVERY' then
    select * into zone_row
    from public.delivery_zones
    where id = p_delivery_zone_id
      and organization_id = org
      and business_unit_id = unit_id
      and active
      and deleted_at is null;
    if not found or p_address is null then raise exception 'Área ou endereço de entrega inválido'; end if;
    fee_value := zone_row.fee;
  end if;

  -- First pass: strictly resolve every line (listing, variation, options, pricing)
  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item->>'quantity')::numeric;
    if qty is null or qty <= 0 then raise exception 'Quantidade inválida'; end if;

    select * into product_row
    from public.products
    where id = (item->>'product_id')::uuid
      and organization_id = org
      and business_unit_id = unit_id
      and active
      and deleted_at is null;
    if not found then raise exception 'Produto indisponível'; end if;

    select * into listing_row
    from public.ecommerce_products
    where product_id = product_row.id
      and organization_id = org
      and business_unit_id = unit_id
      and is_published
      and removed_at is null;
    if not found then raise exception 'Produto não publicado'; end if;

    if (p_fulfillment = 'DELIVERY' and not listing_row.available_for_delivery)
       or (p_fulfillment = 'PICKUP' and not listing_row.available_for_pickup) then
      raise exception 'Produto indisponível para esta modalidade';
    end if;

    if listing_row.max_per_order is not null and qty > listing_row.max_per_order then
      raise exception 'Quantidade máxima excedida para %', listing_row.display_name;
    end if;

    req_var_id := nullif(item->>'variation_id', '')::uuid;
    var_row := null;
    var_prod := null;

    if listing_row.has_variations then
      if req_var_id is null then
        raise exception 'Selecione uma variação para %', listing_row.display_name;
      end if;

      select * into var_row
      from public.ecommerce_product_variations v
      where v.id = req_var_id
        and v.ecommerce_product_id = listing_row.id
        and v.organization_id = org
        and v.business_unit_id = unit_id
        and v.active
        and v.removed_at is null;

      if not found then
        raise exception 'Variação selecionada indisponível para %', listing_row.display_name;
      end if;

      select * into var_prod
      from public.products p
      where p.id = var_row.product_id
        and p.organization_id = org
        and p.business_unit_id = unit_id
        and p.active
        and p.deleted_at is null;

      if not found then
        raise exception 'SKU da variação indisponível para %', listing_row.display_name;
      end if;

      stock_product_id := var_prod.id;
      stock_sku := var_prod.sku;
    else
      if product_row.is_variation_parent then
        raise exception 'Selecione uma variação para %', listing_row.display_name;
      end if;
      stock_product_id := product_row.id;
      stock_sku := product_row.sku;
    end if;

    selected_options := coalesce(item->'option_ids', '[]'::jsonb);
    if jsonb_typeof(selected_options) <> 'array' then raise exception 'Opções inválidas'; end if;

    select count(distinct op.id), coalesce(sum(op.price_delta), 0)
    into selected_count, options_price
    from jsonb_array_elements_text(selected_options) s
    join public.ecommerce_options op on op.id = s.value::uuid and op.active and op.deleted_at is null
    join public.ecommerce_option_groups g on g.id = op.option_group_id and g.active and g.deleted_at is null
    where g.ecommerce_product_id = listing_row.id;

    if selected_count <> jsonb_array_length(selected_options) then
      raise exception 'Opção de produto inválida';
    end if;

    for group_row in
      select * from public.ecommerce_option_groups
      where ecommerce_product_id = listing_row.id and active and deleted_at is null
    loop
      select count(*) into selected_count
      from jsonb_array_elements_text(selected_options) s
      join public.ecommerce_options op on op.id = s.value::uuid and op.active and op.deleted_at is null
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
    if listing_row.has_variations and var_row.price_override is not null then
      base_price := var_row.price_override;
    end if;

    line_price := base_price + options_price;
    if line_price < 0 then raise exception 'Preço de produto inválido'; end if;
    subtotal_value := subtotal_value + round(line_price * qty, 2);

    resolved_lines := resolved_lines || jsonb_build_object(
      'stock_product_id', stock_product_id,
      'stock_sku', stock_sku,
      'display_name', listing_row.display_name,
      'variation_id', var_row.id,
      'variation_attribute', case when var_row.id is not null then listing_row.variation_attribute_name else null end,
      'variation_value', var_row.attribute_value,
      'qty', qty,
      'line_price', line_price,
      'line_total', round(line_price * qty, 2),
      'option_ids', selected_options
    );
  end loop;

  -- Second pass: aggregate demand per SKU, lock inventory deterministically, and verify availability
  for sku_demand in
    select
      (l.val->>'stock_product_id')::uuid as sku_pid,
      max(l.val->>'display_name') as prod_label,
      max(l.val->>'variation_value') as var_label,
      sum((l.val->>'qty')::numeric) as total_qty
    from jsonb_array_elements(resolved_lines) as l(val)
    group by (l.val->>'stock_product_id')::uuid
    order by (l.val->>'stock_product_id')::uuid
  loop
    select * into inventory_row
    from public.inventory
    where organization_id = org
      and business_unit_id = unit_id
      and product_id = sku_demand.sku_pid
    for update;

    select coalesce(sum(quantity), 0) into reserved
    from public.inventory_reservations
    where organization_id = org
      and business_unit_id = unit_id
      and product_id = sku_demand.sku_pid
      and status = 'ACTIVE'
      and expires_at > now();

    if inventory_row.id is null or inventory_row.quantity - reserved < sku_demand.total_qty then
      raise exception 'Estoque insuficiente para %',
        sku_demand.prod_label || case when sku_demand.var_label is not null then ' — ' || sku_demand.var_label else '' end;
    end if;
  end loop;

  if subtotal_value < greatest(settings_row.minimum_order, coalesce(zone_row.minimum_order, 0)) then
    raise exception 'Pedido abaixo do valor mínimo';
  end if;

  if nullif(upper(trim(p_coupon_code)), '') is not null then
    select * into coupon_row
    from public.coupons
    where organization_id = org
      and business_unit_id = unit_id
      and code = upper(trim(p_coupon_code))
      and active
      and deleted_at is null
    for update;

    if not found
       or (coupon_row.starts_at is not null and coupon_row.starts_at > now())
       or (coupon_row.ends_at is not null and coupon_row.ends_at < now())
       or (coupon_row.usage_limit is not null and coupon_row.usage_count >= coupon_row.usage_limit)
       or subtotal_value < coupon_row.minimum_order then
      raise exception 'Cupom inválido';
    end if;

    discount_value := case
      when coupon_row.discount_type = 'PERCENT' then round(subtotal_value * coupon_row.discount_value / 100, 2)
      else coupon_row.discount_value
    end;
    discount_value := least(discount_value, coalesce(coupon_row.maximum_discount, discount_value), subtotal_value);
  end if;

  total_value := greatest(0, subtotal_value - discount_value + fee_value);

  if (p_expected_total is not null and round(total_value, 2) <> round(p_expected_total, 2))
     or (p_expected_subtotal is not null and round(subtotal_value, 2) <> round(p_expected_subtotal, 2))
     or (p_expected_delivery_fee is not null and round(fee_value, 2) <> round(p_expected_delivery_fee, 2))
     or (p_expected_discount is not null and round(discount_value, 2) <> round(p_expected_discount, 2)) then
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

  select id into customer_uuid
  from public.customers
  where organization_id = org
    and business_unit_id = unit_id
    and regexp_replace(coalesce(phone, whatsapp, ''), '\D', '', 'g') = regexp_replace(p_customer_phone, '\D', '', 'g')
    and deleted_at is null
  limit 1;

  if customer_uuid is null then
    insert into public.customers (organization_id, business_unit_id, name, phone, whatsapp)
    values (org, unit_id, trim(p_customer_name), trim(p_customer_phone), trim(p_customer_phone))
    returning id into customer_uuid;
  end if;

  order_number := lpad(nextval('public.online_order_number_seq')::text, 8, '0');

  insert into public.online_orders (
    organization_id, business_unit_id, number, customer_id, customer_name, customer_phone,
    fulfillment, delivery_address, delivery_zone_id, subtotal, discount, delivery_fee, total,
    coupon_id, payment_method, cash_change_for, notes, client_request_id
  ) values (
    org, unit_id, order_number, customer_uuid, trim(p_customer_name), trim(p_customer_phone),
    p_fulfillment, p_address, p_delivery_zone_id, subtotal_value, discount_value, fee_value, total_value,
    coupon_row.id, p_payment_method, case when p_payment_method = 'CASH' then p_cash_change_for else null end,
    nullif(trim(p_notes), ''), p_client_request_id
  ) returning id into order_uuid;

  for resolved_line in select * from jsonb_array_elements(resolved_lines) loop
    insert into public.online_order_items (
      order_id, organization_id, product_id, product_name, sku,
      variation_id, variation_attribute, variation_value,
      quantity, unit_price, total
    ) values (
      order_uuid, org,
      (resolved_line->>'stock_product_id')::uuid,
      resolved_line->>'display_name',
      resolved_line->>'stock_sku',
      nullif(resolved_line->>'variation_id', '')::uuid,
      nullif(resolved_line->>'variation_attribute', ''),
      nullif(resolved_line->>'variation_value', ''),
      (resolved_line->>'qty')::numeric,
      (resolved_line->>'line_price')::numeric,
      (resolved_line->>'line_total')::numeric
    )
    returning id into order_item_id;

    for option_row in
      select g.name group_name, op.id, op.name, op.price_delta
      from jsonb_array_elements_text(resolved_line->'option_ids') s
      join public.ecommerce_options op on op.id = s.value::uuid
      join public.ecommerce_option_groups g on g.id = op.option_group_id
    loop
      insert into public.online_order_item_options (organization_id, online_order_item_id, option_id, group_name, option_name, price_delta)
      values (org, order_item_id, option_row.id, option_row.group_name, option_row.name, option_row.price_delta);
    end loop;

    insert into public.inventory_reservations (organization_id, business_unit_id, order_id, product_id, quantity)
    values (org, unit_id, order_uuid, (resolved_line->>'stock_product_id')::uuid, (resolved_line->>'qty')::numeric);
  end loop;

  if coupon_row.id is not null then
    update public.coupons set usage_count = usage_count + 1 where id = coupon_row.id;
  end if;

  insert into public.online_order_status_history (order_id, organization_id, to_status, notes)
  values (order_uuid, org, 'NEW', 'Pedido criado pelo catálogo público');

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
    'total', total_value,
    'idempotent', false
  );
end $$;

create or replace function public.transition_online_order(
  p_order_id uuid,
  p_status public.online_order_status,
  p_notes text default null,
  p_cash_session_id uuid default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  order_row public.online_orders;
  line public.online_order_items;
  stock_row public.inventory;
  session_row public.cash_sessions;
  allowed boolean := false;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null then raise exception 'Acesso negado'; end if;

  select * into order_row
  from public.online_orders
  where id = p_order_id and organization_id = org
  for update;

  if not found then raise exception 'Pedido não encontrado'; end if;

  if not public.user_has_business_unit_access(order_row.business_unit_id)
     or not public.has_permission('delivery.manage', order_row.business_unit_id) then
    raise exception 'Acesso negado';
  end if;

  allowed := case order_row.status
    when 'NEW' then p_status in ('CONFIRMED', 'CANCELLED')
    when 'CONFIRMED' then p_status in ('PREPARING', 'CANCELLED')
    when 'PREPARING' then p_status in ('READY', 'CANCELLED')
    when 'READY' then p_status in ('OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
    when 'OUT_FOR_DELIVERY' then p_status in ('DELIVERED', 'CANCELLED')
    else false
  end;
  if not allowed then raise exception 'Transição de status inválida'; end if;

  if p_status = 'CONFIRMED' then
    for line in
      select * from public.online_order_items
      where order_id = p_order_id
      order by product_id, id
    loop
      select * into stock_row
      from public.inventory
      where organization_id = org and business_unit_id = order_row.business_unit_id and product_id = line.product_id
      for update;

      if not found or stock_row.quantity < line.quantity then
        raise exception 'Estoque insuficiente para %', line.product_name;
      end if;

      update public.inventory
      set quantity = stock_row.quantity - line.quantity, updated_at = now()
      where id = stock_row.id;

      insert into public.inventory_movements(
        organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
        reference_type, reference_id, reason, created_by
      ) values (
        org, order_row.business_unit_id, line.product_id, 'SALE', -line.quantity,
        stock_row.quantity, stock_row.quantity - line.quantity,
        'ONLINE_ORDER', p_order_id, 'Pedido online confirmado', actor
      );
    end loop;
    update public.inventory_reservations set status = 'CONSUMED' where order_id = p_order_id and status = 'ACTIVE';

  elsif p_status = 'CANCELLED' then
    if order_row.status = 'NEW' then
      update public.inventory_reservations set status = 'RELEASED' where order_id = p_order_id and status = 'ACTIVE';
    else
      for line in
        select * from public.online_order_items
        where order_id = p_order_id
        order by product_id, id
      loop
        select * into stock_row
        from public.inventory
        where organization_id = org and business_unit_id = order_row.business_unit_id and product_id = line.product_id
        for update;

        update public.inventory
        set quantity = stock_row.quantity + line.quantity, updated_at = now()
        where id = stock_row.id;

        insert into public.inventory_movements(
          organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
          reference_type, reference_id, reason, created_by
        ) values (
          org, order_row.business_unit_id, line.product_id, 'CANCELLATION', line.quantity,
          stock_row.quantity, stock_row.quantity + line.quantity,
          'ONLINE_ORDER', p_order_id, coalesce(nullif(trim(p_notes), ''), 'Pedido online cancelado'), actor
        );
      end loop;
    end if;
    if order_row.coupon_id is not null then
      update public.coupons set usage_count = greatest(0, usage_count - 1) where id = order_row.coupon_id;
    end if;

  elsif p_status = 'DELIVERED' then
    if order_row.payment_method = 'CASH' and p_cash_session_id is not null then
      select * into session_row
      from public.cash_sessions
      where id = p_cash_session_id and organization_id = org and business_unit_id = order_row.business_unit_id and status = 'OPEN'
      for update;
      if found then
        insert into public.cash_movements(organization_id, business_unit_id, cash_session_id, type, amount, description, reference_type, reference_id, created_by)
        values (org, order_row.business_unit_id, session_row.id, 'SALE', order_row.total, 'Pedido online ' || order_row.number, 'ONLINE_ORDER', order_row.id, actor);
      end if;
    end if;
    insert into public.accounts_receivable(organization_id, business_unit_id, customer_id, description, amount, due_date, status, paid_at)
    values (org, order_row.business_unit_id, order_row.customer_id, 'Pedido online ' || order_row.number, order_row.total, current_date, 'PAID', now());
    insert into public.loyalty_accounts(organization_id, customer_id, points, lifetime_points)
    values (org, order_row.customer_id, floor(order_row.total)::integer, floor(order_row.total)::integer)
    on conflict(organization_id, customer_id) do update
      set points = public.loyalty_accounts.points + excluded.points,
          lifetime_points = public.loyalty_accounts.lifetime_points + excluded.lifetime_points,
          updated_at = now();
  end if;

  update public.online_orders
  set status = p_status,
      confirmed_at = case when p_status = 'CONFIRMED' then now() else confirmed_at end,
      delivered_at = case when p_status = 'DELIVERED' then now() else delivered_at end,
      cancelled_at = case when p_status = 'CANCELLED' then now() else cancelled_at end,
      cancellation_reason = case when p_status = 'CANCELLED' then nullif(trim(p_notes), '') else cancellation_reason end
  where id = p_order_id;

  insert into public.online_order_status_history(order_id, organization_id, from_status, to_status, notes, changed_by)
  values (p_order_id, org, order_row.status, p_status, nullif(trim(p_notes), ''), actor);

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (org, actor, 'ONLINE_ORDER_STATUS', 'online_orders', p_order_id, jsonb_build_object('status', order_row.status), jsonb_build_object('status', p_status, 'notes', p_notes));
end $$;

-- Update complete_sale to block variable parent container SKUs and honor active online reservations
create or replace function public.complete_sale(
  p_business_unit_id uuid,
  p_customer_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_payments jsonb default '[]'::jsonb,
  p_discount numeric default 0,
  p_notes text default null,
  p_cash_session_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  sale_uuid uuid;
  sale_number text;
  item jsonb;
  payment jsonb;
  product_row public.products;
  stock_row public.inventory;
  subtotal_value numeric(14,2) := 0;
  total_value numeric(14,2);
  payments_total numeric(14,2);
  qty numeric(14,3);
  reserved numeric(14,3);
  payment_uuid uuid;
  sku_demand record;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();
  if org is null or actor is null
     or not public.user_has_business_unit_access(p_business_unit_id)
     or not public.has_permission('sale.create', p_business_unit_id) then
    raise exception 'Acesso negado';
  end if;
  if not public.business_unit_belongs_to_current_org(p_business_unit_id) then raise exception 'Unidade operacional inválida'; end if;
  if p_customer_id is not null and not exists(
    select 1 from public.customers
    where id = p_customer_id and organization_id = org and business_unit_id = p_business_unit_id and deleted_at is null and active
  ) then raise exception 'Cliente não encontrado'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'A venda precisa de itens'; end if;
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then raise exception 'A venda precisa de pagamentos'; end if;
  if coalesce(p_discount, 0) < 0 then raise exception 'Desconto inválido'; end if;

  for sku_demand in
    select (x->>'product_id')::uuid as pid, sum((x->>'quantity')::numeric) as total_qty
    from jsonb_array_elements(p_items) x
    group by (x->>'product_id')::uuid
    order by (x->>'product_id')::uuid
  loop
    if sku_demand.total_qty is null or sku_demand.total_qty <= 0 then
      raise exception 'Quantidade inválida';
    end if;
    select * into product_row
    from public.products
    where id = sku_demand.pid and organization_id = org and business_unit_id = p_business_unit_id and deleted_at is null and active;
    if not found then raise exception 'Produto não encontrado'; end if;
    if product_row.is_variation_parent then
      raise exception 'Selecione uma variação específica para vender %', product_row.name;
    end if;

    select * into stock_row
    from public.inventory
    where organization_id = org and business_unit_id = p_business_unit_id and product_id = product_row.id
    for update;

    select coalesce(sum(ir.quantity), 0) into reserved
    from public.inventory_reservations ir
    where ir.organization_id = org
      and ir.business_unit_id = p_business_unit_id
      and ir.product_id = product_row.id
      and ir.status = 'ACTIVE'
      and ir.expires_at > now();

    if stock_row.id is null or stock_row.quantity - reserved < sku_demand.total_qty then
      raise exception 'Estoque insuficiente para %', product_row.name;
    end if;
    subtotal_value := subtotal_value + round(product_row.sale_price * sku_demand.total_qty, 2);
  end loop;

  total_value := round(subtotal_value - coalesce(p_discount, 0), 2);
  if total_value < 0 then raise exception 'Desconto maior que o subtotal'; end if;
  select coalesce(sum((x->>'amount')::numeric), 0) into payments_total from jsonb_array_elements(p_payments) x;
  if exists(select 1 from jsonb_array_elements(p_payments) x where (x->>'amount')::numeric <= 0) then
    raise exception 'Valor de pagamento inválido';
  end if;
  if round(payments_total, 2) <> total_value then raise exception 'Pagamentos não conferem com o total'; end if;

  sale_uuid := gen_random_uuid();
  sale_number := 'VND-' || lpad(nextval('public.sale_number_seq')::text, 8, '0');
  insert into public.sales(
    id, organization_id, business_unit_id, number, customer_id, status,
    subtotal, discount, total, seller_id, notes
  ) values (
    sale_uuid, org, p_business_unit_id, sale_number, p_customer_id, 'COMPLETED',
    subtotal_value, coalesce(p_discount, 0), total_value, actor, nullif(trim(p_notes), '')
  );

  for item in select * from jsonb_array_elements(p_items) order by (value->>'product_id')::uuid loop
    qty := (item->>'quantity')::numeric;
    select * into product_row from public.products where id = (item->>'product_id')::uuid;
    select * into stock_row
    from public.inventory
    where organization_id = org and business_unit_id = p_business_unit_id and product_id = product_row.id
    for update;

    update public.inventory set quantity = stock_row.quantity - qty, updated_at = now() where id = stock_row.id;

    insert into public.inventory_movements(
      organization_id, business_unit_id, product_id, type, quantity, quantity_before, quantity_after,
      reference_type, reference_id, reason, created_by
    ) values (
      org, p_business_unit_id, product_row.id, 'SALE', -qty, stock_row.quantity, stock_row.quantity - qty,
      'SALE', sale_uuid, 'Venda concluída', actor
    );

    insert into public.sale_items(
      organization_id, sale_id, product_id, product_name, sku, quantity, unit_price, discount, total, cost_price_snapshot
    ) values (
      org, sale_uuid, product_row.id, product_row.name, product_row.sku, qty, product_row.sale_price, 0,
      round(product_row.sale_price * qty, 2), product_row.cost_price
    );
  end loop;

  for payment in select * from jsonb_array_elements(p_payments) loop
    payment_uuid := gen_random_uuid();
    insert into public.payments(id, organization_id, sale_id, method, amount, status, paid_at, reference)
    values (
      payment_uuid, org, sale_uuid, (payment->>'method')::public.payment_method,
      (payment->>'amount')::numeric, 'PAID', now(), nullif(trim(payment->>'reference'), '')
    );
  end loop;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, new_data)
  values (
    org, actor, 'SALE_COMPLETE', 'sales', sale_uuid,
    jsonb_build_object(
      'business_unit_id', p_business_unit_id,
      'customer_id', p_customer_id,
      'subtotal', subtotal_value,
      'discount', p_discount,
      'total', total_value,
      'number', sale_number
    )
  );

  return sale_uuid;
end $$;

-- Grants
revoke all on function public.update_store_product(jsonb) from public;
grant execute on function public.update_store_product(jsonb) to authenticated;

revoke all on function public.convert_product_to_variations(jsonb) from public;
grant execute on function public.convert_product_to_variations(jsonb) to authenticated;

revoke all on function public.get_product_deletion_impact(uuid, uuid) from public;
grant execute on function public.get_product_deletion_impact(uuid, uuid) to authenticated;

revoke all on function public.delete_product_controlled(jsonb) from public;
grant execute on function public.delete_product_controlled(jsonb) to authenticated;

revoke all on function public.delete_product_category_controlled(uuid, text, uuid) from public;
grant execute on function public.delete_product_category_controlled(uuid, text, uuid) to authenticated;

revoke all on function public.update_ecommerce_option_group(uuid, text, integer, integer, boolean) from public;
grant execute on function public.update_ecommerce_option_group(uuid, text, integer, integer, boolean) to authenticated;

revoke all on function public.delete_ecommerce_option_group(uuid) from public;
grant execute on function public.delete_ecommerce_option_group(uuid) to authenticated;

revoke all on function public.update_ecommerce_option(uuid, text, numeric, boolean) from public;
grant execute on function public.update_ecommerce_option(uuid, text, numeric, boolean) to authenticated;

revoke all on function public.delete_ecommerce_option(uuid) from public;
grant execute on function public.delete_ecommerce_option(uuid) to authenticated;

revoke all on function public.toggle_ecommerce_entity_safe(uuid, text, boolean) from public;
grant execute on function public.toggle_ecommerce_entity_safe(uuid, text, boolean) to authenticated;

revoke all on function public.restore_deleted_entity(text, uuid) from public;
grant execute on function public.restore_deleted_entity(text, uuid) to authenticated;

revoke all on function public.get_public_catalog(text) from public;
grant execute on function public.get_public_catalog(text) to anon, authenticated;

revoke all on function public.get_public_store_suggestions(text) from public;
grant execute on function public.get_public_store_suggestions(text) to anon, authenticated;

revoke all on function public.get_public_order(text) from public;
grant execute on function public.get_public_order(text) to anon, authenticated;

revoke all on function public.quote_public_order(text, text, uuid, text, jsonb) from public;
grant execute on function public.quote_public_order(text, text, uuid, text, jsonb) to anon, authenticated;

revoke all on function public.create_public_order(
  text, text, text, public.fulfillment_type, uuid, jsonb,
  public.payment_method, numeric, text, jsonb, text, text,
  numeric, numeric, numeric, numeric, uuid
) from public;
grant execute on function public.create_public_order(
  text, text, text, public.fulfillment_type, uuid, jsonb,
  public.payment_method, numeric, text, jsonb, text, text,
  numeric, numeric, numeric, numeric, uuid
) to anon, authenticated;

revoke all on function public.transition_online_order(uuid, public.online_order_status, text, uuid) from public;
grant execute on function public.transition_online_order(uuid, public.online_order_status, text, uuid) to authenticated;

revoke all on function public.complete_sale(uuid, uuid, jsonb, jsonb, numeric, text, uuid) from public;
grant execute on function public.complete_sale(uuid, uuid, jsonb, jsonb, numeric, text, uuid) to authenticated;


-- =============================================================================
-- 7. Delivery zone and coupon update/delete RPCs (audited & unit-scoped)
-- =============================================================================

create or replace function public.update_delivery_zone(
  p_zone_id uuid,
  p_name text,
  p_neighborhood text,
  p_fee numeric,
  p_minimum_order numeric,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_zone public.delivery_zones;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select * into v_zone
  from public.delivery_zones
  where id = p_zone_id and organization_id = v_org and deleted_at is null
  for update;

  if not found then raise exception 'Área de entrega não encontrada'; end if;
  if not public.user_has_business_unit_access(v_zone.business_unit_id)
     or not public.has_permission('delivery_settings.manage', v_zone.business_unit_id) then
    raise exception 'Você não possui permissão para alterar áreas de entrega';
  end if;

  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(coalesce(p_neighborhood, ''))) < 2 then
    raise exception 'Informe nome e bairro válidos';
  end if;
  if coalesce(p_fee, -1) < 0 or coalesce(p_minimum_order, -1) < 0 then
    raise exception 'Taxa e pedido mínimo não podem ser negativos';
  end if;

  update public.delivery_zones
  set name = trim(p_name),
      neighborhood = trim(p_neighborhood),
      fee = p_fee,
      minimum_order = p_minimum_order,
      active = p_active
  where id = p_zone_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org, v_actor, 'DELIVERY_ZONE_UPDATE', 'delivery_zones', p_zone_id,
    jsonb_build_object('name', v_zone.name, 'neighborhood', v_zone.neighborhood, 'fee', v_zone.fee, 'minimum_order', v_zone.minimum_order, 'active', v_zone.active),
    jsonb_build_object('name', trim(p_name), 'neighborhood', trim(p_neighborhood), 'fee', p_fee, 'minimum_order', p_minimum_order, 'active', p_active)
  );

  return jsonb_build_object('updated', true, 'id', p_zone_id);
end $$;

create or replace function public.delete_delivery_zone(p_zone_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_zone public.delivery_zones;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select * into v_zone
  from public.delivery_zones
  where id = p_zone_id and organization_id = v_org and deleted_at is null
  for update;

  if not found then raise exception 'Área de entrega não encontrada'; end if;
  if not public.user_has_business_unit_access(v_zone.business_unit_id)
     or not public.has_permission('delivery_settings.manage', v_zone.business_unit_id) then
    raise exception 'Você não possui permissão para excluir áreas de entrega';
  end if;

  update public.delivery_zones
  set deleted_at = now(), deleted_by = v_actor, active = false
  where id = p_zone_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data)
  values (v_org, v_actor, 'DELIVERY_ZONE_SOFT_DELETE', 'delivery_zones', p_zone_id, jsonb_build_object('name', v_zone.name, 'neighborhood', v_zone.neighborhood));

  return jsonb_build_object('deleted', true, 'id', p_zone_id);
end $$;

create or replace function public.update_coupon(
  p_coupon_id uuid,
  p_code text,
  p_discount_type public.coupon_discount_type,
  p_discount_value numeric,
  p_minimum_order numeric,
  p_maximum_discount numeric default null,
  p_usage_limit integer default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_coupon public.coupons;
  v_code text;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select * into v_coupon
  from public.coupons
  where id = p_coupon_id and organization_id = v_org and deleted_at is null
  for update;

  if not found then raise exception 'Cupom não encontrado'; end if;
  if not public.user_has_business_unit_access(v_coupon.business_unit_id)
     or not public.has_permission('delivery_settings.manage', v_coupon.business_unit_id) then
    raise exception 'Você não possui permissão para alterar cupons';
  end if;

  v_code := upper(trim(coalesce(p_code, '')));
  if v_code !~ '^[A-Z0-9_-]{3,30}$' then
    raise exception 'Código de cupom inválido (use 3 a 30 letras, números, hífen ou _)';
  end if;
  if coalesce(p_discount_value, 0) <= 0 or coalesce(p_minimum_order, -1) < 0 then
    raise exception 'Valor de desconto e pedido mínimo inválidos';
  end if;
  if p_discount_type = 'PERCENT' and p_discount_value > 100 then
    raise exception 'Desconto percentual não pode exceder 100%%';
  end if;
  if p_maximum_discount is not null and p_maximum_discount < 0 then
    raise exception 'Desconto máximo inválido';
  end if;
  if p_usage_limit is not null and p_usage_limit < v_coupon.usage_count then
    raise exception 'O limite de usos (%) não pode ser menor que os usos já realizados (%)', p_usage_limit, v_coupon.usage_count;
  end if;
  if p_starts_at is not null and p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'A data final do cupom deve ser posterior à data inicial';
  end if;

  update public.coupons
  set code = v_code,
      discount_type = p_discount_type,
      discount_value = p_discount_value,
      minimum_order = p_minimum_order,
      maximum_discount = p_maximum_discount,
      usage_limit = p_usage_limit,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      active = p_active
  where id = p_coupon_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org, v_actor, 'COUPON_UPDATE', 'coupons', p_coupon_id,
    jsonb_build_object('code', v_coupon.code, 'discount_type', v_coupon.discount_type, 'discount_value', v_coupon.discount_value, 'usage_limit', v_coupon.usage_limit, 'active', v_coupon.active),
    jsonb_build_object('code', v_code, 'discount_type', p_discount_type, 'discount_value', p_discount_value, 'usage_limit', p_usage_limit, 'active', p_active)
  );

  return jsonb_build_object('updated', true, 'id', p_coupon_id);
end $$;

create or replace function public.delete_coupon(p_coupon_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_actor uuid;
  v_coupon public.coupons;
begin
  v_org := public.current_organization_id();
  v_actor := public.current_profile_id();
  if v_org is null or v_actor is null then raise exception 'Acesso negado'; end if;

  select * into v_coupon
  from public.coupons
  where id = p_coupon_id and organization_id = v_org and deleted_at is null
  for update;

  if not found then raise exception 'Cupom não encontrado'; end if;
  if not public.user_has_business_unit_access(v_coupon.business_unit_id)
     or not public.has_permission('delivery_settings.manage', v_coupon.business_unit_id) then
    raise exception 'Você não possui permissão para excluir cupons';
  end if;

  update public.coupons
  set deleted_at = now(), deleted_by = v_actor, active = false
  where id = p_coupon_id;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data)
  values (v_org, v_actor, 'COUPON_SOFT_DELETE', 'coupons', p_coupon_id, jsonb_build_object('code', v_coupon.code, 'usage_count', v_coupon.usage_count));

  return jsonb_build_object('deleted', true, 'id', p_coupon_id);
end $$;

revoke all on function public.update_delivery_zone(uuid, text, text, numeric, numeric, boolean) from public;
grant execute on function public.update_delivery_zone(uuid, text, text, numeric, numeric, boolean) to authenticated;

revoke all on function public.delete_delivery_zone(uuid) from public;
grant execute on function public.delete_delivery_zone(uuid) to authenticated;

revoke all on function public.update_coupon(uuid, text, public.coupon_discount_type, numeric, numeric, numeric, integer, timestamptz, timestamptz, boolean) from public;
grant execute on function public.update_coupon(uuid, text, public.coupon_discount_type, numeric, numeric, numeric, integer, timestamptz, timestamptz, boolean) to authenticated;

revoke all on function public.delete_coupon(uuid) from public;
grant execute on function public.delete_coupon(uuid) to authenticated;

revoke all on function public.update_store_product(jsonb) from public;
grant execute on function public.update_store_product(jsonb) to authenticated;

revoke all on function public.convert_product_to_variations(jsonb) from public;
grant execute on function public.convert_product_to_variations(jsonb) to authenticated;
