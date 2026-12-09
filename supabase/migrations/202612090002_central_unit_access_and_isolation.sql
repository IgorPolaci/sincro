-- Central per-store access control, granular module permissions,
-- strict operational unit isolation, exclusive Technical Assistance service catalog,
-- and non-destructive cleanup of cross-unit ecommerce_products listings.

-- 1. Granular permissions for independent modules
insert into public.permissions (code, name, description)
values
  ('ecommerce.manage', 'Gerenciar e-commerce e catálogo online', 'Cadastrar, editar e publicar produtos na loja online'),
  ('delivery_settings.manage', 'Configurar entrega e cupons', 'Gerenciar horários, áreas de entrega, taxas e cupons da loja'),
  ('monitoring.view', 'Visualizar monitoramento e painel TV', 'Acompanhar filas vivas e painel TV da assistência')
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description;

-- Ensure GERENTE operational role exists in all organizations (non-admin global)
insert into public.roles (organization_id, name, description, is_system_role)
select o.id, 'GERENTE', 'Gestão operacional da loja', false
from public.organizations o
on conflict (organization_id, name) do nothing;

-- Update ADMIN role permissions
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'ADMIN'
on conflict do nothing;

-- Grant operational permissions to GERENTE (never user.manage or settings.manage)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'GERENTE'
  and p.code not in ('user.manage', 'settings.manage')
on conflict do nothing;

-- Grant monitoring.view to ATENDENTE and TECNICO; preserve delivery_settings/ecommerce separated from delivery.manage
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'monitoring.view'
where r.name in ('ATENDENTE', 'TECNICO')
on conflict do nothing;

-- 2. Evolve profile_business_units with per-unit operational role + per-unit permission overrides
alter table public.profile_business_units
  add column if not exists role_id uuid references public.roles(id),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references public.profiles(id);

create table if not exists public.profile_business_unit_permission_overrides (
  profile_id uuid not null,
  business_unit_id uuid not null,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  granted boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, business_unit_id, permission_id),
  foreign key (profile_id, business_unit_id)
    references public.profile_business_units(profile_id, business_unit_id)
    on delete cascade
);

create index if not exists pbu_perm_overrides_unit_idx
  on public.profile_business_unit_permission_overrides (business_unit_id, permission_id);

alter table public.profile_business_unit_permission_overrides enable row level security;

drop policy if exists pbu_perm_overrides_select on public.profile_business_unit_permission_overrides;
create policy pbu_perm_overrides_select
  on public.profile_business_unit_permission_overrides
  for select to authenticated
  using (
    profile_id = public.current_profile_id()
    or (
      public.is_org_admin()
      and public.has_permission('user.manage')
      and exists (
        select 1
        from public.profiles p
        where p.id = profile_business_unit_permission_overrides.profile_id
          and p.organization_id = public.current_organization_id()
      )
    )
  );

-- Restrict profile_business_units management to org admins (never local roles)
drop policy if exists profile_business_units_select on public.profile_business_units;
create policy profile_business_units_select
  on public.profile_business_units
  for select to authenticated
  using (
    profile_id = public.current_profile_id()
    or (
      public.is_org_admin()
      and public.has_permission('user.manage')
      and exists (
        select 1
        from public.profiles p
        where p.id = profile_business_units.profile_id
          and p.organization_id = public.current_organization_id()
      )
    )
  );

drop policy if exists profile_business_units_manage on public.profile_business_units;
create policy profile_business_units_manage
  on public.profile_business_units
  for all to authenticated
  using (
    public.is_org_admin()
    and public.has_permission('user.manage')
    and exists (
      select 1
      from public.profiles p
      where p.id = profile_business_units.profile_id
        and p.organization_id = public.current_organization_id()
    )
  )
  with check (
    public.is_org_admin()
    and public.has_permission('user.manage')
    and exists (
      select 1
      from public.profiles p
      where p.id = profile_business_units.profile_id
        and p.organization_id = public.current_organization_id()
    )
  );

-- 3. Permission compatibility helper per business unit type
create or replace function public.is_permission_applicable_to_unit(
  p_code text,
  p_unit_type public.business_unit_type
) returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_code in ('user.manage', 'settings.manage') then false
    when p_code in (
      'service_order.view',
      'service_order.create',
      'service_order.update',
      'service_order.cancel',
      'service_order.secret.view',
      'service_catalog.manage',
      'monitoring.view',
      'receipt.view',
      'receipt.create',
      'receipt.cancel'
    ) then p_unit_type = 'TECHNICAL_ASSISTANCE'
    when p_code in (
      'delivery.view',
      'delivery.manage',
      'ecommerce.manage',
      'delivery_settings.manage'
    ) then p_unit_type = 'STORE_DELIVERY'
    else true
  end
$$;

revoke all on function public.is_permission_applicable_to_unit(text, public.business_unit_type) from public;
grant execute on function public.is_permission_applicable_to_unit(text, public.business_unit_type) to authenticated;

-- 4. Auditable migration of legacy links, roles, and overrides (before removing legacy empty-means-all fallback)
do $$
declare
  r_prof record;
  v_is_admin boolean;
  v_legacy_role_id uuid;
  v_legacy_role_name text;
  v_gerente_role_id uuid;
  v_atendente_role_id uuid;
  v_assigned_role_id uuid;
  v_has_explicit_units boolean;
  v_audit_all boolean;
  v_unit_ids uuid[];
  v_unit_id uuid;
  v_unit_type public.business_unit_type;
  v_perm_ecommerce uuid;
  v_perm_delivery_settings uuid;
  v_perm_monitoring uuid;
begin
  select id into v_perm_ecommerce from public.permissions where code = 'ecommerce.manage';
  select id into v_perm_delivery_settings from public.permissions where code = 'delivery_settings.manage';
  select id into v_perm_monitoring from public.permissions where code = 'monitoring.view';

  for r_prof in
    select p.id, p.organization_id, p.active, p.deleted_at
    from public.profiles p
  loop
    select exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = r_prof.id
        and r.organization_id = r_prof.organization_id
        and r.is_system_role = true
        and r.name = 'ADMIN'
    ) into v_is_admin;

    select id into v_gerente_role_id
    from public.roles
    where organization_id = r_prof.organization_id
      and name = 'GERENTE'
    limit 1;

    select id into v_atendente_role_id
    from public.roles
    where organization_id = r_prof.organization_id
      and name = 'ATENDENTE'
    limit 1;

    select r.id, r.name
    into v_legacy_role_id, v_legacy_role_name
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = r_prof.id
      and r.organization_id = r_prof.organization_id
    order by r.is_system_role desc, r.name
    limit 1;

    if v_is_admin then
      v_assigned_role_id := coalesce(v_gerente_role_id, v_legacy_role_id);
    else
      v_assigned_role_id := coalesce(v_legacy_role_id, v_atendente_role_id);
    end if;

    select exists (
      select 1 from public.profile_business_units pbu where pbu.profile_id = r_prof.id
    ) into v_has_explicit_units;

    if not v_has_explicit_units and r_prof.deleted_at is null then
      if v_is_admin then
        select array_agg(bu.id order by bu.type)
        into v_unit_ids
        from public.business_units bu
        where bu.organization_id = r_prof.organization_id
          and bu.active = true;

        if coalesce(array_length(v_unit_ids, 1), 0) > 0 then
          insert into public.profile_business_units (profile_id, business_unit_id, role_id)
          select r_prof.id, u, v_assigned_role_id
          from unnest(v_unit_ids) u
          on conflict do nothing;

          insert into public.audit_logs (organization_id, action, entity, entity_id, new_data)
          values (
            r_prof.organization_id,
            'ACCESS_MIGRATION_ADMIN_UNITS',
            'profiles',
            r_prof.id,
            jsonb_build_object('unit_ids', v_unit_ids, 'role_id', v_assigned_role_id)
          );
        end if;
      else
        -- Check explicit historical audit log stating ALL units were authorized
        select coalesce((al.new_data->>'unit_ids') = 'ALL', false)
        into v_audit_all
        from public.audit_logs al
        where al.organization_id = r_prof.organization_id
          and al.entity = 'profiles'
          and al.entity_id = r_prof.id
          and al.action in ('USER_CREATED', 'USER_UPDATED')
        order by al.created_at desc
        limit 1;

        if v_audit_all then
          select array_agg(bu.id order by bu.type)
          into v_unit_ids
          from public.business_units bu
          where bu.organization_id = r_prof.organization_id
            and bu.active = true;

          if coalesce(array_length(v_unit_ids, 1), 0) > 0 then
            insert into public.profile_business_units (profile_id, business_unit_id, role_id)
            select r_prof.id, u, v_assigned_role_id
            from unnest(v_unit_ids) u
            on conflict do nothing;

            insert into public.audit_logs (organization_id, action, entity, entity_id, new_data)
            values (
              r_prof.organization_id,
              'ACCESS_MIGRATION_PROVEN_AUDIT_ALL',
              'profiles',
              r_prof.id,
              jsonb_build_object('unit_ids', v_unit_ids, 'role_id', v_assigned_role_id)
            );
          end if;
        else
          -- Gather proven unit activity across operational tables
          select array_agg(distinct unit_id)
          into v_unit_ids
          from (
            select s.business_unit_id as unit_id
            from public.sales s
            where s.organization_id = r_prof.organization_id
              and s.seller_id = r_prof.id
            union
            select so.business_unit_id as unit_id
            from public.service_orders so
            where so.organization_id = r_prof.organization_id
              and (so.created_by = r_prof.id or so.assigned_technician_id = r_prof.id)
            union
            select im.business_unit_id as unit_id
            from public.inventory_movements im
            where im.organization_id = r_prof.organization_id
              and im.created_by = r_prof.id
            union
            select r.business_unit_id as unit_id
            from public.receipts r
            where r.organization_id = r_prof.organization_id
              and r.created_by = r_prof.id
            union
            select cs.business_unit_id as unit_id
            from public.cash_sessions cs
            where cs.organization_id = r_prof.organization_id
              and cs.opened_by = r_prof.id
            union
            select c.business_unit_id as unit_id
            from public.customers c
            where c.organization_id = r_prof.organization_id
              and c.created_by = r_prof.id
            union
            select p.business_unit_id as unit_id
            from public.products p
            where p.organization_id = r_prof.organization_id
              and p.created_by = r_prof.id
          ) proven
          where unit_id is not null;

          if coalesce(array_length(v_unit_ids, 1), 0) > 0 then
            insert into public.profile_business_units (profile_id, business_unit_id, role_id)
            select r_prof.id, u, v_assigned_role_id
            from unnest(v_unit_ids) u
            on conflict do nothing;

            insert into public.audit_logs (organization_id, action, entity, entity_id, new_data)
            values (
              r_prof.organization_id,
              'ACCESS_MIGRATION_PROVEN_ACTIVITY',
              'profiles',
              r_prof.id,
              jsonb_build_object('unit_ids', v_unit_ids, 'role_id', v_assigned_role_id)
            );
          else
            insert into public.audit_logs (organization_id, action, entity, entity_id, new_data)
            values (
              r_prof.organization_id,
              'ACCESS_MIGRATION_AMBIGUOUS',
              'profiles',
              r_prof.id,
              jsonb_build_object('reason', 'Nenhum vínculo explícito nem evidência operacional encontrada; aguardando revisão administrativa.')
            );
          end if;
        end if;
      end if;
    end if;

    -- Backfill role_id on all profile_business_units rows for this profile
    update public.profile_business_units
    set role_id = coalesce(role_id, v_assigned_role_id)
    where profile_id = r_prof.id;

    -- Migrate legacy user_permission_overrides to per-unit overrides for non-admin profiles
    if not v_is_admin then
      for v_unit_id, v_unit_type in
        select bu.id, bu.type
        from public.profile_business_units pbu
        join public.business_units bu on bu.id = pbu.business_unit_id
        where pbu.profile_id = r_prof.id
      loop
        insert into public.profile_business_unit_permission_overrides (
          profile_id, business_unit_id, permission_id, granted
        )
        select
          r_prof.id,
          v_unit_id,
          upo.permission_id,
          upo.granted
        from public.user_permission_overrides upo
        join public.permissions pm on pm.id = upo.permission_id
        where upo.profile_id = r_prof.id
          and public.is_permission_applicable_to_unit(pm.code, v_unit_type)
        on conflict (profile_id, business_unit_id, permission_id) do nothing;

        -- Preserve legacy delivery.manage overrides for ecommerce.manage and delivery_settings.manage
        if v_unit_type = 'STORE_DELIVERY' then
          insert into public.profile_business_unit_permission_overrides (
            profile_id, business_unit_id, permission_id, granted
          )
          select
            r_prof.id,
            v_unit_id,
            target_perm.id,
            upo.granted
          from public.user_permission_overrides upo
          join public.permissions pm on pm.id = upo.permission_id and pm.code = 'delivery.manage'
          cross join (
            select id from public.permissions where code in ('ecommerce.manage', 'delivery_settings.manage')
          ) target_perm
          where upo.profile_id = r_prof.id
          on conflict (profile_id, business_unit_id, permission_id) do nothing;
        end if;

        -- Preserve legacy service_order.view overrides for monitoring.view
        if v_unit_type = 'TECHNICAL_ASSISTANCE' and v_perm_monitoring is not null then
          insert into public.profile_business_unit_permission_overrides (
            profile_id, business_unit_id, permission_id, granted
          )
          select
            r_prof.id,
            v_unit_id,
            v_perm_monitoring,
            upo.granted
          from public.user_permission_overrides upo
          join public.permissions pm on pm.id = upo.permission_id and pm.code = 'service_order.view'
          where upo.profile_id = r_prof.id
          on conflict (profile_id, business_unit_id, permission_id) do nothing;
        end if;
      end loop;
    end if;
  end loop;
end $$;

-- Remove non-admin roles from user_roles (global roles only hold ADMIN)
delete from public.user_roles ur
using public.roles r
where r.id = ur.role_id
  and not (r.is_system_role = true and r.name = 'ADMIN');

-- 5. Hardened authorization functions (explicit links only, org + unit scoped)
create or replace function public.user_has_business_unit_access(p_business_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.profile_business_units pbu
      on pbu.profile_id = p.id
     and pbu.business_unit_id = p_business_unit_id
    join public.business_units bu
      on bu.id = pbu.business_unit_id
     and bu.organization_id = p.organization_id
     and bu.active = true
    where p.auth_user_id = auth.uid()
      and p.active = true
      and p.deleted_at is null
  )
$$;

create or replace function public.has_permission(requested text, p_business_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with active_profile as (
    select p.id, p.organization_id
    from public.profiles p
    where p.auth_user_id = auth.uid()
      and p.active = true
      and p.deleted_at is null
    limit 1
  ),
  admin_check as (
    select exists (
      select 1
      from active_profile ap
      join public.user_roles ur on ur.user_id = ap.id
      join public.roles r on r.id = ur.role_id
      where r.organization_id = ap.organization_id
        and r.is_system_role = true
        and r.name = 'ADMIN'
    ) as is_admin
  ),
  unit_access as (
    select pbu.business_unit_id, pbu.role_id, bu.type as unit_type
    from active_profile ap
    join public.profile_business_units pbu
      on pbu.profile_id = ap.id
     and pbu.business_unit_id = p_business_unit_id
    join public.business_units bu
      on bu.id = pbu.business_unit_id
     and bu.organization_id = ap.organization_id
     and bu.active = true
    limit 1
  )
  select case
    when not exists (select 1 from active_profile) then false
    when requested in ('user.manage', 'settings.manage') then (select is_admin from admin_check)
    when p_business_unit_id is null then false
    when not exists (select 1 from unit_access) then false
    when not public.is_permission_applicable_to_unit(requested, (select unit_type from unit_access)) then false
    when (select is_admin from admin_check) then true
    else coalesce(
      (
        select ov.granted
        from active_profile ap
        join public.permissions pm on pm.code = requested
        join public.profile_business_unit_permission_overrides ov
          on ov.profile_id = ap.id
         and ov.business_unit_id = p_business_unit_id
         and ov.permission_id = pm.id
        limit 1
      ),
      exists (
        select 1
        from unit_access ua
        join public.role_permissions rp on rp.role_id = ua.role_id
        join public.permissions pm on pm.id = rp.permission_id
        where pm.code = requested
      )
    )
  end
$$;

create or replace function public.has_permission(requested text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when requested in ('user.manage', 'settings.manage') then public.is_org_admin()
    else exists (
      select 1
      from public.profiles p
      join public.profile_business_units pbu on pbu.profile_id = p.id
      where p.auth_user_id = auth.uid()
        and p.active = true
        and p.deleted_at is null
        and public.has_permission(requested, pbu.business_unit_id)
    )
  end
$$;

drop function if exists public.my_permissions();
create or replace function public.my_permissions(p_business_unit_id uuid default null)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with active_profile as (
    select p.id, p.organization_id
    from public.profiles p
    where p.auth_user_id = auth.uid()
      and p.active = true
      and p.deleted_at is null
    limit 1
  )
  select case
    when not exists (select 1 from active_profile) then array[]::text[]
    when p_business_unit_id is null then
      case
        when public.is_org_admin() then array['settings.manage', 'user.manage']::text[]
        else array[]::text[]
      end
    else coalesce(
      (
        select array_agg(pm.code order by pm.code)
        from public.permissions pm
        where public.has_permission(pm.code, p_business_unit_id)
      ),
      array[]::text[]
    )
  end
$$;

revoke all on function public.user_has_business_unit_access(uuid) from public;
revoke all on function public.has_permission(text, uuid) from public;
revoke all on function public.has_permission(text) from public;
revoke all on function public.my_permissions(uuid) from public;
grant execute on function public.user_has_business_unit_access(uuid) to authenticated;
grant execute on function public.has_permission(text, uuid) to authenticated;
grant execute on function public.has_permission(text) to authenticated;
grant execute on function public.my_permissions(uuid) to authenticated;

-- 6. Update bootstrap_organization for new orgs
create or replace function public.bootstrap_organization(org_name text, auth_id uuid, profile_name text, profile_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  org_id uuid;
  profile_id uuid;
  admin_role_id uuid;
  gerente_role_id uuid;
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
  values(org_id, 'GERENTE', 'Gestão operacional da loja', false)
  returning id into gerente_role_id;

  insert into public.roles(organization_id, name, description, is_system_role)
  values
    (org_id, 'ATENDENTE', 'Atendente', true),
    (org_id, 'TECNICO', 'Técnico', true),
    (org_id, 'VENDEDOR', 'Atendimento e vendas', true),
    (org_id, 'ESTOQUISTA', 'Produtos e estoque', true),
    (org_id, 'FINANCEIRO', 'Operação financeira', true);

  insert into public.role_permissions(role_id, permission_id)
  select admin_role_id, id from public.permissions;

  insert into public.role_permissions(role_id, permission_id)
  select gerente_role_id, id from public.permissions where code not in ('user.manage', 'settings.manage');

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'ATENDENTE'
    and p.code in (
      'customer.view', 'customer.create', 'customer.update',
      'service_order.view', 'service_order.create', 'service_order.update', 'service_order.secret.view',
      'monitoring.view',
      'product.view', 'inventory.view',
      'quote.view', 'quote.create', 'quote.update',
      'sale.view', 'sale.create',
      'delivery.view', 'receipt.view', 'receipt.create'
    );

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'TECNICO'
    and p.code in (
      'customer.view',
      'service_order.view', 'service_order.update', 'service_order.secret.view',
      'monitoring.view',
      'product.view', 'inventory.view'
    );

  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r
  cross join public.permissions p
  where r.organization_id = org_id
    and r.name = 'VENDEDOR'
    and p.code in (
      'customer.view', 'customer.create', 'customer.update',
      'product.view', 'inventory.view',
      'quote.view', 'quote.create', 'quote.update',
      'sale.view', 'sale.create'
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

  insert into public.profile_business_units(profile_id, business_unit_id, role_id)
  select profile_id, bu.id, gerente_role_id
  from public.business_units bu
  where bu.organization_id = org_id
    and bu.active = true
  on conflict do nothing;

  return org_id;
end $$;

revoke all on function public.bootstrap_organization(text, uuid, text, text) from public;

-- 7. Central administrative RPCs v2 (per-store roles and overrides + org admin flag)
create or replace function public.admin_create_profile_v2(
  p_auth_user_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_is_org_admin boolean,
  p_store_accesses jsonb default '[]'::jsonb,
  p_must_change boolean default true
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_profile_id uuid;
  v_admin_role_id uuid;
  v_store_role_id uuid;
  v_clean_name text := nullif(trim(coalesce(p_name, '')), '');
  v_clean_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_item jsonb;
  v_unit_id uuid;
  v_unit_type public.business_unit_type;
  v_role_code text;
  v_overrides jsonb;
  v_seen_units uuid[] := array[]::uuid[];
  v_audit_stores jsonb := '[]'::jsonb;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
  end if;

  if p_auth_user_id is null or not exists(select 1 from auth.users where id = p_auth_user_id) then
    raise exception 'Usuário de autenticação não encontrado';
  end if;

  if exists(select 1 from public.profiles where auth_user_id = p_auth_user_id) then
    raise exception 'Usuário já possui perfil cadastrado';
  end if;

  if v_clean_name is null or v_clean_email is null then
    raise exception 'Nome e e-mail são obrigatórios';
  end if;

  if exists(
    select 1 from public.profiles
    where organization_id = v_org_id
      and lower(email) = v_clean_email
  ) then
    raise exception 'Já existe um usuário com este e-mail nesta organização';
  end if;

  if p_store_accesses is null or jsonb_typeof(p_store_accesses) <> 'array' then
    raise exception 'Formato de acessos por loja inválido';
  end if;

  insert into public.profiles (
    auth_user_id, organization_id, name, email, phone, active, must_change_password
  ) values (
    p_auth_user_id, v_org_id, v_clean_name, v_clean_email, v_clean_phone, true, coalesce(p_must_change, true)
  )
  returning id into v_profile_id;

  if coalesce(p_is_org_admin, false) then
    select r.id into v_admin_role_id
    from public.roles r
    where r.organization_id = v_org_id
      and r.is_system_role = true
      and r.name = 'ADMIN'
    limit 1;

    if v_admin_role_id is null then
      raise exception 'Perfil ADMIN não encontrado na organização';
    end if;

    insert into public.user_roles (user_id, role_id)
    values (v_profile_id, v_admin_role_id);
  end if;

  for v_item in select * from jsonb_array_elements(p_store_accesses) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Configuração de loja inválida';
    end if;

    v_unit_id := nullif(trim(coalesce(v_item->>'business_unit_id', '')), '')::uuid;
    v_role_code := trim(coalesce(v_item->>'role_code', ''));
    v_overrides := coalesce(v_item->'overrides', '{}'::jsonb);

    if v_unit_id is null or v_unit_id = any(v_seen_units) then
      raise exception 'Ambiente operacional inválido ou duplicado';
    end if;
    v_seen_units := array_append(v_seen_units, v_unit_id);

    select bu.type into v_unit_type
    from public.business_units bu
    where bu.id = v_unit_id
      and bu.organization_id = v_org_id
      and bu.active = true;

    if not found then
      raise exception 'Ambiente operacional inválido';
    end if;

    if v_role_code not in ('GERENTE', 'ATENDENTE', 'TECNICO', 'VENDEDOR', 'ESTOQUISTA', 'FINANCEIRO') then
      raise exception 'Perfil operacional inválido';
    end if;

    if v_role_code = 'TECNICO' and v_unit_type <> 'TECHNICAL_ASSISTANCE' then
      raise exception 'O perfil Técnico é exclusivo da Assistência Técnica';
    end if;

    if jsonb_typeof(v_overrides) <> 'object' then
      raise exception 'Formato de permissões inválido';
    end if;

    select r.id into v_store_role_id
    from public.roles r
    where r.organization_id = v_org_id
      and r.name = v_role_code
    limit 1;

    if v_store_role_id is null then
      raise exception 'Perfil operacional não encontrado na organização';
    end if;

    insert into public.profile_business_units (profile_id, business_unit_id, role_id, updated_by)
    values (v_profile_id, v_unit_id, v_store_role_id, v_actor_id);

    insert into public.profile_business_unit_permission_overrides (
      profile_id, business_unit_id, permission_id, granted
    )
    select
      v_profile_id,
      v_unit_id,
      pm.id,
      (kv.value #>> '{}')::boolean
    from jsonb_each(v_overrides) kv
    join public.permissions pm on pm.code = kv.key
    where jsonb_typeof(kv.value) = 'boolean'
      and public.is_permission_applicable_to_unit(pm.code, v_unit_type)
      and (kv.value #>> '{}')::boolean <> exists (
        select 1
        from public.role_permissions rp
        where rp.role_id = v_store_role_id
          and rp.permission_id = pm.id
      );

    v_audit_stores := v_audit_stores || jsonb_build_object(
      'business_unit_id', v_unit_id,
      'role_code', v_role_code,
      'overrides', v_overrides
    );
  end loop;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_org_id,
    v_actor_id,
    'USER_CREATED',
    'profiles',
    v_profile_id,
    jsonb_build_object(
      'name', v_clean_name,
      'email', v_clean_email,
      'phone', v_clean_phone,
      'is_org_admin', coalesce(p_is_org_admin, false),
      'store_accesses', v_audit_stores,
      'must_change_password', coalesce(p_must_change, true)
    )
  );

  return v_profile_id;
end $$;

create or replace function public.admin_update_profile_v2(
  p_profile_id uuid,
  p_name text,
  p_phone text,
  p_is_org_admin boolean,
  p_store_accesses jsonb default '[]'::jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
  v_was_admin boolean;
  v_admin_role_id uuid;
  v_store_role_id uuid;
  v_clean_name text := nullif(trim(coalesce(p_name, '')), '');
  v_clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_item jsonb;
  v_unit_id uuid;
  v_unit_type public.business_unit_type;
  v_role_code text;
  v_overrides jsonb;
  v_seen_units uuid[] := array[]::uuid[];
  v_old_stores jsonb;
  v_new_stores jsonb := '[]'::jsonb;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
  end if;

  if v_clean_name is null then
    raise exception 'Nome é obrigatório';
  end if;

  if p_store_accesses is null or jsonb_typeof(p_store_accesses) <> 'array' then
    raise exception 'Formato de acessos por loja inválido';
  end if;

  select * into v_target
  from public.profiles
  where id = p_profile_id
    and organization_id = v_org_id
    and deleted_at is null
  for update;

  if not found then
    raise exception 'Usuário não encontrado';
  end if;

  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_profile_id
      and r.organization_id = v_org_id
      and r.is_system_role = true
      and r.name = 'ADMIN'
  ) into v_was_admin;

  if p_profile_id = v_actor_id and not coalesce(p_is_org_admin, false) then
    raise exception 'Você não pode rebaixar o próprio perfil de administrador';
  end if;

  if v_was_admin and v_target.active = true and not coalesce(p_is_org_admin, false) then
    perform p.id
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
    where p.organization_id = v_org_id
      and p.active = true
      and p.deleted_at is null
      and r.organization_id = v_org_id
      and r.is_system_role = true
      and r.name = 'ADMIN'
    order by p.id
    for update of p;

    if not exists (
      select 1
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.id
      join public.roles r on r.id = ur.role_id
      where p.organization_id = v_org_id
        and p.id <> p_profile_id
        and p.active = true
        and p.deleted_at is null
        and r.organization_id = v_org_id
        and r.is_system_role = true
        and r.name = 'ADMIN'
    ) then
      raise exception 'A organização precisa manter ao menos um administrador ativo';
    end if;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'business_unit_id', pbu.business_unit_id,
        'role_code', r.name,
        'overrides', coalesce((
          select jsonb_object_agg(pm.code, ov.granted order by pm.code)
          from public.profile_business_unit_permission_overrides ov
          join public.permissions pm on pm.id = ov.permission_id
          where ov.profile_id = p_profile_id
            and ov.business_unit_id = pbu.business_unit_id
        ), '{}'::jsonb)
      )
      order by pbu.business_unit_id
    ),
    '[]'::jsonb
  ) into v_old_stores
  from public.profile_business_units pbu
  left join public.roles r on r.id = pbu.role_id
  where pbu.profile_id = p_profile_id;

  update public.profiles
  set name = v_clean_name,
      phone = v_clean_phone,
      updated_at = now()
  where id = p_profile_id;

  delete from public.user_roles where user_id = p_profile_id;
  if coalesce(p_is_org_admin, false) then
    select r.id into v_admin_role_id
    from public.roles r
    where r.organization_id = v_org_id
      and r.is_system_role = true
      and r.name = 'ADMIN'
    limit 1;

    if v_admin_role_id is null then
      raise exception 'Perfil ADMIN não encontrado na organização';
    end if;

    insert into public.user_roles (user_id, role_id) values (p_profile_id, v_admin_role_id);
  end if;

  delete from public.profile_business_units where profile_id = p_profile_id;

  for v_item in select * from jsonb_array_elements(p_store_accesses) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Configuração de loja inválida';
    end if;

    v_unit_id := nullif(trim(coalesce(v_item->>'business_unit_id', '')), '')::uuid;
    v_role_code := trim(coalesce(v_item->>'role_code', ''));
    v_overrides := coalesce(v_item->'overrides', '{}'::jsonb);

    if v_unit_id is null or v_unit_id = any(v_seen_units) then
      raise exception 'Ambiente operacional inválido ou duplicado';
    end if;
    v_seen_units := array_append(v_seen_units, v_unit_id);

    select bu.type into v_unit_type
    from public.business_units bu
    where bu.id = v_unit_id
      and bu.organization_id = v_org_id
      and bu.active = true;

    if not found then
      raise exception 'Ambiente operacional inválido';
    end if;

    if v_role_code not in ('GERENTE', 'ATENDENTE', 'TECNICO', 'VENDEDOR', 'ESTOQUISTA', 'FINANCEIRO') then
      raise exception 'Perfil operacional inválido';
    end if;

    if v_role_code = 'TECNICO' and v_unit_type <> 'TECHNICAL_ASSISTANCE' then
      raise exception 'O perfil Técnico é exclusivo da Assistência Técnica';
    end if;

    if jsonb_typeof(v_overrides) <> 'object' then
      raise exception 'Formato de permissões inválido';
    end if;

    select r.id into v_store_role_id
    from public.roles r
    where r.organization_id = v_org_id
      and r.name = v_role_code
    limit 1;

    if v_store_role_id is null then
      raise exception 'Perfil operacional não encontrado na organização';
    end if;

    insert into public.profile_business_units (profile_id, business_unit_id, role_id, updated_by)
    values (p_profile_id, v_unit_id, v_store_role_id, v_actor_id);

    insert into public.profile_business_unit_permission_overrides (
      profile_id, business_unit_id, permission_id, granted
    )
    select
      p_profile_id,
      v_unit_id,
      pm.id,
      (kv.value #>> '{}')::boolean
    from jsonb_each(v_overrides) kv
    join public.permissions pm on pm.code = kv.key
    where jsonb_typeof(kv.value) = 'boolean'
      and public.is_permission_applicable_to_unit(pm.code, v_unit_type)
      and (kv.value #>> '{}')::boolean <> exists (
        select 1
        from public.role_permissions rp
        where rp.role_id = v_store_role_id
          and rp.permission_id = pm.id
      );

    v_new_stores := v_new_stores || jsonb_build_object(
      'business_unit_id', v_unit_id,
      'role_code', v_role_code,
      'overrides', v_overrides
    );
  end loop;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org_id,
    v_actor_id,
    'USER_UPDATED',
    'profiles',
    p_profile_id,
    jsonb_build_object(
      'name', v_target.name,
      'phone', v_target.phone,
      'is_org_admin', v_was_admin,
      'store_accesses', v_old_stores
    ),
    jsonb_build_object(
      'name', v_clean_name,
      'phone', v_clean_phone,
      'is_org_admin', coalesce(p_is_org_admin, false),
      'store_accesses', v_new_stores
    )
  );
end $$;

revoke all on function public.admin_create_profile_v2(uuid, text, text, text, boolean, jsonb, boolean) from public;
revoke all on function public.admin_update_profile_v2(uuid, text, text, boolean, jsonb) from public;
grant execute on function public.admin_create_profile_v2(uuid, text, text, text, boolean, jsonb, boolean) to authenticated;
grant execute on function public.admin_update_profile_v2(uuid, text, text, boolean, jsonb) to authenticated;

-- 8. Unit-scoped RLS policies across operational tables
drop policy if exists customers_select on public.customers;
drop policy if exists customers_insert on public.customers;
drop policy if exists customers_update on public.customers;
create policy customers_select on public.customers for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.view', business_unit_id)
);
create policy customers_insert on public.customers for insert to authenticated
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.create', business_unit_id)
);
create policy customers_update on public.customers for update to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('customer.update', business_unit_id)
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
  and public.has_permission('product.view', business_unit_id)
);
create policy products_insert on public.products for insert to authenticated
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('product.create', business_unit_id)
);
create policy products_update on public.products for update to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('product.update', business_unit_id)
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
);

drop policy if exists inventory_select on public.inventory;
create policy inventory_select on public.inventory for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('inventory.view', business_unit_id)
);

drop policy if exists inventory_movements_select on public.inventory_movements;
create policy inventory_movements_select on public.inventory_movements for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('inventory.view', business_unit_id)
);

drop policy if exists sales_select on public.sales;
create policy sales_select on public.sales for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('sale.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
    or public.has_permission('finance.view', business_unit_id)
  )
);

drop policy if exists sale_items_select on public.sale_items;
create policy sale_items_select on public.sale_items for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.sales s
    where s.id = sale_items.sale_id
      and s.organization_id = sale_items.organization_id
      and public.user_has_business_unit_access(s.business_unit_id)
      and (
        public.has_permission('sale.view', s.business_unit_id)
        or public.has_permission('report.view', s.business_unit_id)
      )
  )
);

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.sales s
    where s.id = payments.sale_id
      and s.organization_id = payments.organization_id
      and public.user_has_business_unit_access(s.business_unit_id)
      and (
        public.has_permission('sale.view', s.business_unit_id)
        or public.has_permission('finance.view', s.business_unit_id)
      )
  )
);

drop policy if exists quotes_select on public.quotes;
create policy quotes_select on public.quotes for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('quote.view', business_unit_id)
);

drop policy if exists quote_items_select on public.quote_items;
create policy quote_items_select on public.quote_items for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.quotes q
    where q.id = quote_items.quote_id
      and q.organization_id = quote_items.organization_id
      and public.user_has_business_unit_access(q.business_unit_id)
      and public.has_permission('quote.view', q.business_unit_id)
  )
);

drop policy if exists receipts_select on public.receipts;
create policy receipts_select on public.receipts for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('receipt.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists receipt_items_select on public.receipt_items;
create policy receipt_items_select on public.receipt_items for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.receipts r
    where r.id = receipt_items.receipt_id
      and r.organization_id = receipt_items.organization_id
      and public.user_has_business_unit_access(r.business_unit_id)
      and (
        public.has_permission('receipt.view', r.business_unit_id)
        or public.has_permission('report.view', r.business_unit_id)
      )
  )
);

drop policy if exists service_orders_select on public.service_orders;
create policy service_orders_select on public.service_orders for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('service_order.view', business_unit_id)
    or public.has_permission('monitoring.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
    or public.has_permission('finance.view', business_unit_id)
  )
);

drop policy if exists service_order_services_select on public.service_order_services;
create policy service_order_services_select on public.service_order_services for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('service_order.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists service_order_parts_select on public.service_order_parts;
create policy service_order_parts_select on public.service_order_parts for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('service_order.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists service_order_notes_select on public.service_order_notes;
create policy service_order_notes_select on public.service_order_notes for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('service_order.view', business_unit_id)
);

drop policy if exists service_order_photos_select on public.service_order_photos;
create policy service_order_photos_select on public.service_order_photos for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('service_order.view', business_unit_id)
);

drop policy if exists service_order_secrets_select on public.service_order_access_secrets;
create policy service_order_secrets_select on public.service_order_access_secrets for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('service_order.secret.view', business_unit_id)
);

drop policy if exists service_order_history_select on public.service_order_status_history;
drop policy if exists service_order_status_history_select on public.service_order_status_history;
create policy service_order_history_select on public.service_order_status_history for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('service_order.view', business_unit_id)
    or public.has_permission('monitoring.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists service_order_checklist_select on public.service_order_checklist;
create policy service_order_checklist_select on public.service_order_checklist for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('service_order.view', business_unit_id)
);

drop policy if exists service_order_documents_select on public.service_order_documents;
create policy service_order_documents_select on public.service_order_documents for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('service_order.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists service_order_payments_select on public.service_order_payments;
create policy service_order_payments_select on public.service_order_payments for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('finance.view', business_unit_id)
    or public.has_permission('finance.manage', business_unit_id)
  )
);

-- Service catalog restricted exclusively to Technical Assistance with permission
drop policy if exists service_catalog_select on public.service_catalog;
drop policy if exists service_catalog_insert on public.service_catalog;
drop policy if exists service_catalog_update on public.service_catalog;

create policy service_catalog_select on public.service_catalog for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.business_units bu
    where bu.organization_id = service_catalog.organization_id
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and (
        public.has_permission('service_catalog.manage', bu.id)
        or public.has_permission('service_order.view', bu.id)
        or public.has_permission('service_order.create', bu.id)
        or public.has_permission('service_order.update', bu.id)
      )
  )
);

create policy service_catalog_insert on public.service_catalog for insert to authenticated
with check (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.business_units bu
    where bu.organization_id = service_catalog.organization_id
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id)
  )
);

create policy service_catalog_update on public.service_catalog for update to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.business_units bu
    where bu.organization_id = service_catalog.organization_id
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id)
  )
)
with check (organization_id = public.current_organization_id());

-- Delivery & E-commerce RLS scoped by unit and separated permissions
drop policy if exists delivery_settings_select on public.delivery_settings;
drop policy if exists delivery_settings_manage on public.delivery_settings;
create policy delivery_settings_select on public.delivery_settings for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('delivery_settings.manage', business_unit_id)
    or public.has_permission('ecommerce.manage', business_unit_id)
  )
);
create policy delivery_settings_manage on public.delivery_settings for all to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery_settings.manage', business_unit_id)
    or public.has_permission('ecommerce.manage', business_unit_id)
  )
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery_settings.manage', business_unit_id)
    or public.has_permission('ecommerce.manage', business_unit_id)
  )
);

drop policy if exists delivery_zones_select on public.delivery_zones;
drop policy if exists delivery_zones_manage on public.delivery_zones;
create policy delivery_zones_select on public.delivery_zones for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('delivery_settings.manage', business_unit_id)
  )
);
create policy delivery_zones_manage on public.delivery_zones for all to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
);

drop policy if exists coupons_select on public.coupons;
drop policy if exists coupons_manage on public.coupons;
create policy coupons_select on public.coupons for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('delivery_settings.manage', business_unit_id)
  )
);
create policy coupons_manage on public.coupons for all to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
);

drop policy if exists store_opening_hours_select on public.store_opening_hours;
drop policy if exists store_opening_hours_manage on public.store_opening_hours;
create policy store_opening_hours_select on public.store_opening_hours for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('delivery_settings.manage', business_unit_id)
  )
);
create policy store_opening_hours_manage on public.store_opening_hours for all to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
);

drop policy if exists store_closures_select on public.store_closures;
drop policy if exists store_closures_manage on public.store_closures;
create policy store_closures_select on public.store_closures for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('delivery_settings.manage', business_unit_id)
  )
);
create policy store_closures_manage on public.store_closures for all to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
)
with check (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and public.has_permission('delivery_settings.manage', business_unit_id)
);

drop policy if exists online_orders_select on public.online_orders;
create policy online_orders_select on public.online_orders for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('delivery.view', business_unit_id)
    or public.has_permission('report.view', business_unit_id)
  )
);

drop policy if exists online_order_items_select on public.online_order_items;
create policy online_order_items_select on public.online_order_items for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.online_orders o
    where o.id = online_order_items.order_id
      and o.organization_id = online_order_items.organization_id
      and public.user_has_business_unit_access(o.business_unit_id)
      and (
        public.has_permission('delivery.view', o.business_unit_id)
        or public.has_permission('report.view', o.business_unit_id)
      )
  )
);

drop policy if exists online_order_history_select on public.online_order_status_history;
create policy online_order_history_select on public.online_order_status_history for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.online_orders o
    where o.id = online_order_status_history.order_id
      and o.organization_id = online_order_status_history.organization_id
      and public.user_has_business_unit_access(o.business_unit_id)
      and public.has_permission('delivery.view', o.business_unit_id)
  )
);

drop policy if exists ecommerce_products_select on public.ecommerce_products;
drop policy if exists ecommerce_products_manage on public.ecommerce_products;
create policy ecommerce_products_select on public.ecommerce_products for select to authenticated
using (
  organization_id = public.current_organization_id()
  and public.user_has_business_unit_access(business_unit_id)
  and (
    public.has_permission('ecommerce.manage', business_unit_id)
    or public.has_permission('delivery.view', business_unit_id)
  )
);
create policy ecommerce_products_manage on public.ecommerce_products for all to authenticated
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

drop policy if exists ecommerce_images_select on public.ecommerce_product_images;
drop policy if exists ecommerce_images_manage on public.ecommerce_product_images;
create policy ecommerce_images_select on public.ecommerce_product_images for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_images.ecommerce_product_id
      and ep.organization_id = ecommerce_product_images.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and (
        public.has_permission('ecommerce.manage', ep.business_unit_id)
        or public.has_permission('delivery.view', ep.business_unit_id)
      )
  )
);
create policy ecommerce_images_manage on public.ecommerce_product_images for all to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_images.ecommerce_product_id
      and ep.organization_id = ecommerce_product_images.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
)
with check (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_images.ecommerce_product_id
      and ep.organization_id = ecommerce_product_images.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
);

drop policy if exists ecommerce_groups_select on public.ecommerce_option_groups;
drop policy if exists ecommerce_groups_manage on public.ecommerce_option_groups;
create policy ecommerce_groups_select on public.ecommerce_option_groups for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_option_groups.ecommerce_product_id
      and ep.organization_id = ecommerce_option_groups.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and (
        public.has_permission('ecommerce.manage', ep.business_unit_id)
        or public.has_permission('delivery.view', ep.business_unit_id)
      )
  )
);
create policy ecommerce_groups_manage on public.ecommerce_option_groups for all to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_option_groups.ecommerce_product_id
      and ep.organization_id = ecommerce_option_groups.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
)
with check (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_option_groups.ecommerce_product_id
      and ep.organization_id = ecommerce_option_groups.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
);

drop policy if exists ecommerce_options_select on public.ecommerce_options;
drop policy if exists ecommerce_options_manage on public.ecommerce_options;
create policy ecommerce_options_select on public.ecommerce_options for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.ecommerce_option_groups g
    join public.ecommerce_products ep on ep.id = g.ecommerce_product_id
    where g.id = ecommerce_options.option_group_id
      and ep.organization_id = ecommerce_options.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and (
        public.has_permission('ecommerce.manage', ep.business_unit_id)
        or public.has_permission('delivery.view', ep.business_unit_id)
      )
  )
);
create policy ecommerce_options_manage on public.ecommerce_options for all to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.ecommerce_option_groups g
    join public.ecommerce_products ep on ep.id = g.ecommerce_product_id
    where g.id = ecommerce_options.option_group_id
      and ep.organization_id = ecommerce_options.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
)
with check (
  organization_id = public.current_organization_id()
  and exists (
    select 1
    from public.ecommerce_option_groups g
    join public.ecommerce_products ep on ep.id = g.ecommerce_product_id
    where g.id = ecommerce_options.option_group_id
      and ep.organization_id = ecommerce_options.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
);

drop policy if exists ecommerce_suggestions_select on public.ecommerce_product_suggestions;
drop policy if exists ecommerce_suggestions_manage on public.ecommerce_product_suggestions;
create policy ecommerce_suggestions_select on public.ecommerce_product_suggestions for select to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_suggestions.ecommerce_product_id
      and ep.organization_id = ecommerce_product_suggestions.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and (
        public.has_permission('ecommerce.manage', ep.business_unit_id)
        or public.has_permission('delivery.view', ep.business_unit_id)
      )
  )
);
create policy ecommerce_suggestions_manage on public.ecommerce_product_suggestions for all to authenticated
using (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_suggestions.ecommerce_product_id
      and ep.organization_id = ecommerce_product_suggestions.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
)
with check (
  organization_id = public.current_organization_id()
  and exists (
    select 1 from public.ecommerce_products ep
    where ep.id = ecommerce_product_suggestions.ecommerce_product_id
      and ep.organization_id = ecommerce_product_suggestions.organization_id
      and public.user_has_business_unit_access(ep.business_unit_id)
      and public.has_permission('ecommerce.manage', ep.business_unit_id)
  )
);

-- Storage storefront-assets updated for ecommerce.manage on the target unit folder
drop policy if exists storefront_assets_insert on storage.objects;
drop policy if exists storefront_assets_update on storage.objects;
drop policy if exists storefront_assets_delete on storage.objects;

create policy storefront_assets_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'storefront-assets'
  and (storage.foldername(name))[1] = public.current_organization_id()::text
  and (storage.foldername(name))[2] ~ '^[0-9a-fA-F-]{36}$'
  and public.has_permission('ecommerce.manage', ((storage.foldername(name))[2])::uuid)
);
create policy storefront_assets_update on storage.objects for update to authenticated
using (
  bucket_id = 'storefront-assets'
  and (storage.foldername(name))[1] = public.current_organization_id()::text
  and (storage.foldername(name))[2] ~ '^[0-9a-fA-F-]{36}$'
  and public.has_permission('ecommerce.manage', ((storage.foldername(name))[2])::uuid)
)
with check (
  bucket_id = 'storefront-assets'
  and (storage.foldername(name))[1] = public.current_organization_id()::text
  and (storage.foldername(name))[2] ~ '^[0-9a-fA-F-]{36}$'
  and public.has_permission('ecommerce.manage', ((storage.foldername(name))[2])::uuid)
);
create policy storefront_assets_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'storefront-assets'
  and (storage.foldername(name))[1] = public.current_organization_id()::text
  and (storage.foldername(name))[2] ~ '^[0-9a-fA-F-]{36}$'
  and public.has_permission('ecommerce.manage', ((storage.foldername(name))[2])::uuid)
);

-- 9. Non-destructive retirement of invalid cross-unit ecommerce_products listings + enforcement trigger
alter table public.ecommerce_products
  add column if not exists removed_at timestamptz,
  add column if not exists removal_reason text;

do $$
declare
  r_con record;
begin
  for r_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.ecommerce_products'::regclass
      and c.contype = 'u'
  loop
    execute format('alter table public.ecommerce_products drop constraint if exists %I', r_con.conname);
  end loop;
end $$;

create unique index if not exists ecommerce_products_org_unit_product_active_uidx
  on public.ecommerce_products (organization_id, business_unit_id, product_id)
  where removed_at is null;

create unique index if not exists ecommerce_products_org_unit_slug_active_uidx
  on public.ecommerce_products (organization_id, business_unit_id, slug)
  where removed_at is null;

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

-- Retire cross-unit / wrong-origin listings without physical delete and without SKU/name matching
do $$
declare
  r_bad record;
begin
  for r_bad in
    select ep.id, ep.organization_id, ep.business_unit_id, ep.product_id, ep.slug,
           p.business_unit_id as product_unit_id, p.organization_id as product_org_id,
           bu.type as listing_unit_type
    from public.ecommerce_products ep
    left join public.products p on p.id = ep.product_id
    left join public.business_units bu on bu.id = ep.business_unit_id
    where ep.removed_at is null
      and (
        p.id is null
        or p.organization_id <> ep.organization_id
        or p.business_unit_id <> ep.business_unit_id
        or bu.id is null
        or bu.type <> 'STORE_DELIVERY'
      )
  loop
    update public.ecommerce_products
    set is_published = false,
        is_featured = false,
        published_at = null,
        removed_at = now(),
        removal_reason = 'CROSS_UNIT_ORIGIN_MISMATCH'
    where id = r_bad.id;

    insert into public.audit_logs (organization_id, action, entity, entity_id, old_data, new_data)
    values (
      r_bad.organization_id,
      'ECOMMERCE_LISTING_QUARANTINED',
      'ecommerce_products',
      r_bad.id,
      jsonb_build_object(
        'business_unit_id', r_bad.business_unit_id,
        'product_id', r_bad.product_id,
        'product_unit_id', r_bad.product_unit_id,
        'slug', r_bad.slug
      ),
      jsonb_build_object(
        'removed_at', now(),
        'removal_reason', 'CROSS_UNIT_ORIGIN_MISMATCH',
        'is_published', false
      )
    );
  end loop;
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

  select p.organization_id, p.business_unit_id
  into v_prod_org, v_prod_unit
  from public.products p
  where p.id = new.product_id;

  if v_prod_org is null
     or v_prod_org <> new.organization_id
     or v_prod_unit <> new.business_unit_id then
    raise exception 'Produto vinculado pertence a outra organização ou unidade operacional';
  end if;

  return new;
end $$;

drop trigger if exists ecommerce_products_unit_match_trg on public.ecommerce_products;
create trigger ecommerce_products_unit_match_trg
  before insert or update on public.ecommerce_products
  for each row execute function public.enforce_ecommerce_product_unit_match();

-- 10. Harden operational RPCs with unit-scoped permissions and removed_at filters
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
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null
     or not public.user_has_business_unit_access(p_business_unit_id)
     or not public.has_permission('sale.create', p_business_unit_id) then
    raise exception 'Acesso negado';
  end if;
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
  select coalesce(sum((x->>'amount')::numeric),0) into payments_total from jsonb_array_elements(p_payments) x;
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
  if org is null or actor is null then raise exception 'Acesso negado'; end if;
  select * into sale_row from public.sales where id=p_sale_id and organization_id=org for update;
  if not found then raise exception 'Venda não encontrada'; end if;
  if not public.user_has_business_unit_access(sale_row.business_unit_id)
     or not public.has_permission('sale.cancel', sale_row.business_unit_id) then
    raise exception 'Acesso negado';
  end if;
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
  if org is null or actor is null
     or not public.user_has_business_unit_access(p_business_unit_id)
     or not public.has_permission('service_order.create', p_business_unit_id) then
    raise exception 'Acesso negado';
  end if;
  if not exists(select 1 from public.business_units where id=p_business_unit_id and organization_id=org and type='TECHNICAL_ASSISTANCE' and active) then raise exception 'Unidade de assistência inválida'; end if;
  if not exists(select 1 from public.customers where id=p_customer_id and organization_id=org and business_unit_id=p_business_unit_id and deleted_at is null) then raise exception 'Cliente não encontrado'; end if;
  if nullif(trim(p_equipment_name),'') is null or nullif(trim(p_reported_defect),'') is null then raise exception 'Equipamento e defeito são obrigatórios'; end if;
  if p_assigned_technician_id is not null and not exists(select 1 from public.profiles where id=p_assigned_technician_id and organization_id=org and active and deleted_at is null) then raise exception 'Técnico inválido'; end if;
  if p_warranty_reference_id is not null and not exists(select 1 from public.service_orders where id=p_warranty_reference_id and organization_id=org and business_unit_id=p_business_unit_id) then raise exception 'O.S. de garantia inválida'; end if;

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

create or replace function public.transition_online_order(
  p_order_id uuid,
  p_status public.online_order_status,
  p_notes text default null,
  p_cash_session_id uuid default null
) returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid; actor uuid; order_row public.online_orders; line public.online_order_items;
  stock_row public.inventory; session_row public.cash_sessions; allowed boolean:=false;
begin
  org:=public.current_organization_id(); actor:=public.current_profile_id();
  if org is null or actor is null then raise exception 'Acesso negado'; end if;
  select * into order_row from public.online_orders where id=p_order_id and organization_id=org for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if not public.user_has_business_unit_access(order_row.business_unit_id)
     or not public.has_permission('delivery.manage', order_row.business_unit_id) then
    raise exception 'Acesso negado';
  end if;
  allowed:=case order_row.status when 'NEW' then p_status in ('CONFIRMED','CANCELLED') when 'CONFIRMED' then p_status in ('PREPARING','CANCELLED') when 'PREPARING' then p_status in ('READY','CANCELLED') when 'READY' then p_status in ('OUT_FOR_DELIVERY','DELIVERED','CANCELLED') when 'OUT_FOR_DELIVERY' then p_status in ('DELIVERED','CANCELLED') else false end;
  if not allowed then raise exception 'Transição de status inválida'; end if;
  if p_status='CONFIRMED' then
    for line in select * from public.online_order_items where order_id=p_order_id loop
      select * into stock_row from public.inventory where organization_id=org and business_unit_id=order_row.business_unit_id and product_id=line.product_id for update;
      if not found or stock_row.quantity<line.quantity then raise exception 'Estoque insuficiente para %',line.product_name; end if;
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
    if order_row.payment_method='CASH' and p_cash_session_id is not null then
      select * into session_row from public.cash_sessions where id=p_cash_session_id and organization_id=org and business_unit_id=order_row.business_unit_id and status='OPEN' for update;
      if found then
        insert into public.cash_movements(organization_id,business_unit_id,cash_session_id,type,amount,description,reference_type,reference_id,created_by)
        values(org,order_row.business_unit_id,session_row.id,'SALE',order_row.total,'Pedido online '||order_row.number,'ONLINE_ORDER',order_row.id,actor);
      end if;
    end if;
    insert into public.accounts_receivable(organization_id,business_unit_id,customer_id,description,amount,due_date,status,paid_at)
    values(org,order_row.business_unit_id,order_row.customer_id,'Pedido online '||order_row.number,order_row.total,current_date,'PAID',now());
    insert into public.loyalty_accounts(organization_id,customer_id,points,lifetime_points) values(org,order_row.customer_id,floor(order_row.total)::integer,floor(order_row.total)::integer)
    on conflict(organization_id,customer_id) do update set points=public.loyalty_accounts.points+excluded.points,lifetime_points=public.loyalty_accounts.lifetime_points+excluded.lifetime_points,updated_at=now();
  end if;
  update public.online_orders set status=p_status,confirmed_at=case when p_status='CONFIRMED' then now() else confirmed_at end,delivered_at=case when p_status='DELIVERED' then now() else delivered_at end,cancelled_at=case when p_status='CANCELLED' then now() else cancelled_at end,cancellation_reason=case when p_status='CANCELLED' then nullif(trim(p_notes),'') else cancellation_reason end where id=p_order_id;
  insert into public.online_order_status_history(order_id,organization_id,from_status,to_status,notes,changed_by) values(p_order_id,org,order_row.status,p_status,nullif(trim(p_notes),''),actor);
  insert into public.audit_logs(organization_id,user_id,action,entity,entity_id,old_data,new_data) values(org,actor,'ONLINE_ORDER_STATUS','online_orders',p_order_id,jsonb_build_object('status',order_row.status),jsonb_build_object('status',p_status,'notes',p_notes));
end $$;

-- Service catalog RPCs require authorized TECHNICAL_ASSISTANCE unit with service_catalog.manage
drop function if exists public.upsert_service_catalog_item(uuid, text, text, numeric, integer, integer, boolean, integer);
drop function if exists public.archive_service_catalog_item(uuid);

create or replace function public.upsert_service_catalog_item(
  p_id uuid default null,
  p_name text default null,
  p_description text default null,
  p_price numeric default 0,
  p_warranty_days integer default 90,
  p_estimated_minutes integer default null,
  p_active boolean default true,
  p_position integer default 0,
  p_business_unit_id uuid default null
) returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_unit_id uuid;
  v_name text;
  v_description text;
  v_price numeric(14,2);
  v_warranty integer;
  v_minutes integer;
  v_active boolean;
  v_position integer;
  v_old public.service_catalog;
  v_row public.service_catalog;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null then
    raise exception 'Acesso negado';
  end if;

  if p_business_unit_id is not null then
    select bu.id into v_unit_id
    from public.business_units bu
    where bu.id = p_business_unit_id
      and bu.organization_id = org
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id);
  else
    select bu.id into v_unit_id
    from public.business_units bu
    where bu.organization_id = org
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id)
    limit 1;
  end if;

  if v_unit_id is null then
    raise exception 'Acesso negado';
  end if;

  v_name := trim(coalesce(p_name, ''));
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'O nome do serviço deve ter entre 2 e 120 caracteres';
  end if;

  v_description := nullif(trim(coalesce(p_description, '')), '');
  if v_description is not null and char_length(v_description) > 500 then
    raise exception 'A descrição deve ter no máximo 500 caracteres';
  end if;

  v_price := round(coalesce(p_price, -1), 2);
  if v_price < 0 or v_price > 10000000 then
    raise exception 'Preço do serviço inválido';
  end if;

  v_warranty := coalesce(p_warranty_days, 90);
  if v_warranty < 0 or v_warranty > 3650 then
    raise exception 'Garantia deve estar entre 0 e 3650 dias';
  end if;

  v_minutes := nullif(p_estimated_minutes, 0);
  if v_minutes is not null and (v_minutes < 1 or v_minutes > 1440) then
    raise exception 'Tempo estimado deve estar entre 1 e 1440 minutos';
  end if;

  v_active := coalesce(p_active, true);
  v_position := least(100000, greatest(0, coalesce(p_position, 0)));

  if p_id is null then
    insert into public.service_catalog (
      organization_id, name, description, price, warranty_days, estimated_minutes, active, position
    ) values (
      org, v_name, v_description, v_price, v_warranty, v_minutes, v_active, v_position
    )
    returning * into v_row;

    insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
    values (org, actor, 'SERVICE_CATALOG_CREATE', 'service_catalog', v_row.id, to_jsonb(v_row));
  else
    select * into v_old
    from public.service_catalog
    where id = p_id
      and organization_id = org
      and deleted_at is null
    for update;

    if not found then
      raise exception 'Serviço não encontrado';
    end if;

    update public.service_catalog
    set name = v_name,
        description = v_description,
        price = v_price,
        warranty_days = v_warranty,
        estimated_minutes = v_minutes,
        active = v_active,
        position = v_position,
        updated_at = now()
    where id = p_id
      and organization_id = org
    returning * into v_row;

    insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
    values (org, actor, 'SERVICE_CATALOG_UPDATE', 'service_catalog', v_row.id, to_jsonb(v_old), to_jsonb(v_row));
  end if;

  return v_row;
exception
  when unique_violation then
    raise exception 'Já existe um serviço com este nome no catálogo.';
end $$;

create or replace function public.archive_service_catalog_item(
  p_id uuid,
  p_business_unit_id uuid default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_unit_id uuid;
  v_old public.service_catalog;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null then
    raise exception 'Acesso negado';
  end if;

  if p_business_unit_id is not null then
    select bu.id into v_unit_id
    from public.business_units bu
    where bu.id = p_business_unit_id
      and bu.organization_id = org
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id);
  else
    select bu.id into v_unit_id
    from public.business_units bu
    where bu.organization_id = org
      and bu.type = 'TECHNICAL_ASSISTANCE'
      and bu.active = true
      and public.user_has_business_unit_access(bu.id)
      and public.has_permission('service_catalog.manage', bu.id)
    limit 1;
  end if;

  if v_unit_id is null then
    raise exception 'Acesso negado';
  end if;

  if p_id is null then
    raise exception 'Serviço não encontrado';
  end if;

  select * into v_old
  from public.service_catalog
  where id = p_id
    and organization_id = org
    and deleted_at is null
  for update;

  if not found then
    raise exception 'Serviço não encontrado';
  end if;

  update public.service_catalog
  set deleted_at = now(),
      active = false,
      updated_at = now()
  where id = p_id
    and organization_id = org;

  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (org, actor, 'SERVICE_CATALOG_ARCHIVE', 'service_catalog', p_id, to_jsonb(v_old), jsonb_build_object('deleted_at', now(), 'active', false));
end $$;

revoke all on function public.upsert_service_catalog_item(uuid, text, text, numeric, integer, integer, boolean, integer, uuid) from public, anon;
revoke all on function public.archive_service_catalog_item(uuid, uuid) from public, anon;
grant execute on function public.upsert_service_catalog_item(uuid, text, text, numeric, integer, integer, boolean, integer, uuid) to authenticated;
grant execute on function public.archive_service_catalog_item(uuid, uuid) to authenticated;

-- Update create_ecommerce_product to check unit-scoped product.create + ecommerce.manage and ignore removed_at listings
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
  v_unit := coalesce(nullif(trim(p_input->>'unit'), ''), 'UN');
  v_request_id := nullif(trim(p_input->>'client_request_id'), '')::uuid;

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
    cost_price, sale_price, minimum_stock, unit, location, is_accessory, client_request_id, created_by, updated_by
  ) values (
    v_org, v_unit_id, v_product_sku, v_barcode, v_product_name, v_internal_description, v_category_id,
    v_cost_price, v_sale_price, v_minimum_stock, v_unit, v_location, v_is_accessory, v_request_id, v_actor, v_actor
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
      display_name, slug, online_price, is_published, published_at
    ) values (
      v_org, v_unit_id, v_product_id, v_category_id,
      coalesce(v_display_name_input, v_product_name), v_product_slug, v_online_price,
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
      is_published = v_is_published,
      published_at = case when v_is_published then now() else null end
  where id = v_listing_id;

  insert into public.inventory (organization_id, business_unit_id, product_id, quantity)
  values (v_org, v_unit_id, v_product_id, 0)
  on conflict do nothing;

  return jsonb_build_object(
    'product_id', v_product_id,
    'listing_id', v_listing_id,
    'idempotent', false
  );
end $$;

revoke all on function public.create_ecommerce_product(jsonb) from public;
grant execute on function public.create_ecommerce_product(jsonb) to authenticated;

-- Update public storefront RPCs to enforce removed_at is null and matching product origin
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

  if org is null then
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
        jsonb_build_object(
          'id', z.id, 'name', z.name, 'neighborhood', z.neighborhood,
          'fee', z.fee, 'minimum_order', z.minimum_order
        )
        order by z.name
      )
      from public.delivery_zones z
      where z.organization_id = org
        and z.business_unit_id = unit_id
        and z.active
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
          'description', coalesce(ep.short_description, ep.description, p.description),
          'category_id', ep.category_id,
          'price', case
            when ep.promotional_price is not null
             and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
             and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
            then ep.promotional_price
            else coalesce(ep.online_price, p.sale_price)
          end,
          'regular_price', coalesce(ep.online_price, p.sale_price),
          'promotional', (
            ep.promotional_price is not null
            and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
            and (ep.promotion_ends_at is null or ep.promotion_ends_at > now())
          ),
          'available', least(
            greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)),
            coalesce(ep.max_per_order, greatest(0, coalesce(i.quantity, 0) - coalesce(r.reserved, 0)))
          ),
          'featured', ep.is_featured,
          'delivery', ep.available_for_delivery,
          'pickup', ep.available_for_pickup,
          'images', coalesce((
            select jsonb_agg(
              jsonb_build_object('path', img.storage_path, 'alt', img.alt_text, 'primary', img.is_primary)
              order by img.is_primary desc, img.position
            )
            from public.ecommerce_product_images img
            where img.ecommerce_product_id = ep.id
              and img.removed_at is null
          ), '[]'::jsonb),
          'option_groups', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', g.id, 'name', g.name,
                'minimum', g.minimum_selections, 'maximum', g.maximum_selections,
                'options', coalesce((
                  select jsonb_agg(
                    jsonb_build_object('id', op.id, 'name', op.name, 'price_delta', op.price_delta)
                    order by op.position, op.name
                  )
                  from public.ecommerce_options op
                  where op.option_group_id = g.id and op.active
                ), '[]'::jsonb)
              )
              order by g.position, g.name
            )
            from public.ecommerce_option_groups g
            where g.ecommerce_product_id = ep.id and g.active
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
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid; unit_id uuid; result jsonb;
begin
  select o.id,bu.id into org,unit_id
  from public.organizations o
  join public.business_units bu on bu.organization_id=o.id and bu.type='STORE_DELIVERY' and bu.active
  where o.catalog_slug=lower(trim(p_slug)) and o.active limit 1;
  if org is null then raise exception 'Loja não encontrada'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('source_product_id',source.product_id,'suggested_product_id',suggested.product_id) order by s.position),'[]'::jsonb)
  into result
  from public.ecommerce_product_suggestions s
  join public.ecommerce_products source
    on source.id=s.ecommerce_product_id
   and source.organization_id=org
   and source.business_unit_id=unit_id
   and source.is_published
   and source.removed_at is null
  join public.ecommerce_products suggested
    on suggested.id=s.suggested_ecommerce_product_id
   and suggested.organization_id=org
   and suggested.business_unit_id=unit_id
   and suggested.is_published
   and suggested.removed_at is null
  join public.products p
    on p.id=suggested.product_id
   and p.organization_id=org
   and p.business_unit_id=unit_id
   and p.active
   and p.deleted_at is null
  join public.inventory i
    on i.product_id=p.id and i.business_unit_id=unit_id
  where s.organization_id=org and s.active
    and i.quantity>(select coalesce(sum(r.quantity),0) from public.inventory_reservations r where r.product_id=p.id and r.business_unit_id=unit_id and r.status='ACTIVE' and r.expires_at>now());
  return result;
end $$;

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
    if zone_row.id is not null then fee_val := zone_row.fee; end if;
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for item in select * from jsonb_array_elements(p_items) loop
      qty := (item->>'quantity')::numeric;
      if qty > 0 then
        select * into prod from public.products
        where id = (item->>'product_id')::uuid and organization_id = org and business_unit_id = unit_id and active and deleted_at is null;

        if prod.id is not null then
          select * into ep from public.ecommerce_products
          where product_id = prod.id and organization_id = org and business_unit_id = unit_id and is_published and removed_at is null;

          if ep.id is not null then
            if ep.promotional_price is not null
               and (ep.promotion_starts_at is null or ep.promotion_starts_at <= now())
               and (ep.promotion_ends_at is null or ep.promotion_ends_at > now()) then
              item_price := ep.promotional_price;
            else
              item_price := coalesce(ep.online_price, prod.sale_price);
            end if;

            options_delta := 0;
            if item ? 'option_ids' and jsonb_typeof(item->'option_ids') = 'array' then
              for option_id in select jsonb_array_elements_text(item->'option_ids') loop
                select op.* into opt
                from public.ecommerce_options op
                join public.ecommerce_option_groups g on g.id = op.option_group_id and g.active
                where op.id = option_id::uuid and op.active and g.ecommerce_product_id = ep.id;
                if opt.id is not null then options_delta := options_delta + opt.price_delta; end if;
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
      end if;
    end loop;
  end if;

  if nullif(trim(p_coupon_code), '') is not null then
    select * into coupon_row from public.coupons
    where organization_id = org and business_unit_id = unit_id and code = upper(trim(p_coupon_code)) and active;

    if coupon_row.id is null then
      coupon_valid := false;
      coupon_message := 'Cupom não encontrado ou inativo.';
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
    where product_id = product_row.id and organization_id = org and business_unit_id = unit_id and is_published and removed_at is null;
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
    select * into listing_row from public.ecommerce_products where product_id = product_row.id and business_unit_id = unit_id and removed_at is null;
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
    'total', total_value
  );
end $$;

revoke all on function public.get_public_catalog(text) from public;
revoke all on function public.get_public_store_suggestions(text) from public;
revoke all on function public.quote_public_order(text, text, uuid, text, jsonb) from public;
revoke all on function public.create_public_order(text, text, text, public.fulfillment_type, uuid, jsonb, public.payment_method, numeric, text, jsonb, text, text, numeric) from public;
grant execute on function public.get_public_catalog(text) to anon, authenticated;
grant execute on function public.get_public_store_suggestions(text) to anon, authenticated;
grant execute on function public.quote_public_order(text, text, uuid, text, jsonb) to anon, authenticated;
grant execute on function public.create_public_order(text, text, text, public.fulfillment_type, uuid, jsonb, public.payment_method, numeric, text, jsonb, text, text, numeric) to anon, authenticated;
