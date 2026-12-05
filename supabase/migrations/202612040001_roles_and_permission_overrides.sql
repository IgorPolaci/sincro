-- Perfis de sistema (ADMIN, ATENDENTE, TECNICO), overrides por usuário, arquivamento de perfil e endurecimento de RLS financeiro.
--
-- Matriz inicial de permissões por perfil de sistema:
--   ADMIN (Administrador): todas as permissões atuais e futuras (inclusive user.manage e settings.manage).
--   ATENDENTE (Atendente): customer.view, customer.create, customer.update,
--     service_order.view, service_order.create, service_order.update, service_order.secret.view,
--     product.view, inventory.view, quote.view, quote.create, quote.update,
--     sale.view, sale.create, delivery.view.
--   TECNICO (Técnico): customer.view, service_order.view, service_order.update,
--     service_order.secret.view, product.view, inventory.view.
--   Restrição: nem ATENDENTE nem TECNICO recebem finance.*, report.view, audit.view,
--     settings.manage, user.manage, service_catalog.manage, cash.*, service_order.cancel ou product.view_cost.

-- 1. Colunas de arquivamento e troca obrigatória de senha em profiles
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles add column if not exists must_change_password boolean not null default false;

create index if not exists profiles_active_idx on public.profiles(auth_user_id)
  where active = true and deleted_at is null;

-- 2. Helpers de sessão ignoram perfis inativos ou arquivados
create or replace function public.current_profile_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id
  from public.profiles
  where auth_user_id = auth.uid()
    and active = true
    and deleted_at is null
  limit 1
$$;

create or replace function public.current_organization_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select organization_id
  from public.profiles
  where auth_user_id = auth.uid()
    and active = true
    and deleted_at is null
  limit 1
$$;

revoke all on function public.current_profile_id() from public;
revoke all on function public.current_organization_id() from public;
grant execute on function public.current_profile_id() to authenticated;
grant execute on function public.current_organization_id() to authenticated;

-- 3. Perfis de sistema ADMIN, ATENDENTE e TECNICO nas organizações existentes
update public.roles
set description = 'Administrador',
    is_system_role = true
where name = 'ADMIN';

insert into public.roles(organization_id, name, description, is_system_role)
select o.id, v.name, v.description, true
from public.organizations o
cross join (
  values
    ('ATENDENTE', 'Atendente'),
    ('TECNICO', 'Técnico')
) as v(name, description)
on conflict (organization_id, name) do update
  set description = excluded.description,
      is_system_role = true;

-- ADMIN: todas as permissões cadastradas
insert into public.role_permissions(role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'ADMIN'
on conflict do nothing;

-- ATENDENTE: conjunto inicial
insert into public.role_permissions(role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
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
  'delivery.view'
)
where r.name = 'ATENDENTE'
on conflict do nothing;

-- TECNICO: conjunto inicial
insert into public.role_permissions(role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'customer.view',
  'service_order.view',
  'service_order.update',
  'service_order.secret.view',
  'product.view',
  'inventory.view'
)
where r.name = 'TECNICO'
on conflict do nothing;

-- 4. Atualizar bootstrap_organization preservando papéis legados e criando ATENDENTE e TECNICO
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
      'delivery.view'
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

-- 5. Tabela de overrides por usuário (armazena apenas diferenças em relação ao perfil)
create table if not exists public.user_permission_overrides (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  granted boolean not null,
  primary key (profile_id, permission_id)
);

create index if not exists user_permission_overrides_perm_idx
  on public.user_permission_overrides(permission_id);

alter table public.user_permission_overrides enable row level security;

drop policy if exists user_permission_overrides_select on public.user_permission_overrides;
create policy user_permission_overrides_select
  on public.user_permission_overrides
  for select to authenticated
  using (
    profile_id = public.current_profile_id()
    or (
      public.has_permission('user.manage')
      and exists (
        select 1 from public.profiles p
        where p.id = user_permission_overrides.profile_id
          and p.organization_id = public.current_organization_id()
      )
    )
  );

-- 6. Reescrever has_permission com suporte a ADMIN universal, overrides e bloqueio administrativo
create or replace function public.has_permission(requested text)
returns boolean language sql stable security definer set search_path = '' as $$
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
  )
  select case
    when not exists (select 1 from active_profile) then false
    when (select is_admin from admin_check) then true
    when requested in ('user.manage', 'settings.manage') then false
    else coalesce(
      (
        select upo.granted
        from active_profile ap
        join public.permissions pm on pm.code = requested
        join public.user_permission_overrides upo
          on upo.profile_id = ap.id
         and upo.permission_id = pm.id
        limit 1
      ),
      exists (
        select 1
        from active_profile ap
        join public.user_roles ur on ur.user_id = ap.id
        join public.roles r on r.id = ur.role_id
        join public.role_permissions rp on rp.role_id = r.id
        join public.permissions pm on pm.id = rp.permission_id
        where r.organization_id = ap.organization_id
          and pm.code = requested
      )
    )
  end
$$;

revoke all on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to authenticated;

-- 7. RPCs auxiliares: is_org_admin() e my_permissions()
create or replace function public.is_org_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
    where p.auth_user_id = auth.uid()
      and p.active = true
      and p.deleted_at is null
      and r.organization_id = p.organization_id
      and r.is_system_role = true
      and r.name = 'ADMIN'
  )
$$;

create or replace function public.my_permissions()
returns text[] language sql stable security definer set search_path = '' as $$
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
  )
  select case
    when not exists (select 1 from active_profile) then array[]::text[]
    when (select is_admin from admin_check) then coalesce(
      (select array_agg(pm.code order by pm.code) from public.permissions pm),
      array[]::text[]
    )
    else coalesce(
      (
        select array_agg(pm.code order by pm.code)
        from public.permissions pm
        cross join active_profile ap
        left join public.user_permission_overrides upo
          on upo.profile_id = ap.id
         and upo.permission_id = pm.id
        where pm.code not in ('user.manage', 'settings.manage')
          and coalesce(
            upo.granted,
            exists (
              select 1
              from public.user_roles ur
              join public.roles r on r.id = ur.role_id
              join public.role_permissions rp on rp.role_id = r.id
              where ur.user_id = ap.id
                and r.organization_id = ap.organization_id
                and rp.permission_id = pm.id
            )
          )
      ),
      array[]::text[]
    )
  end
$$;

revoke all on function public.is_org_admin() from public;
revoke all on function public.my_permissions() from public;
grant execute on function public.is_org_admin() to authenticated;
grant execute on function public.my_permissions() to authenticated;

-- 8. Endurecimento de RLS financeiro: leitura de pagamentos de O.S. restrita a finance.view / finance.manage
-- (accounts_receivable e accounts_payable já exigem finance.view; cash_registers, cash_sessions e cash_movements já exigem cash.view)
drop policy if exists service_order_payments_select on public.service_order_payments;
create policy service_order_payments_select
  on public.service_order_payments
  for select to authenticated
  using (
    organization_id = public.current_organization_id()
    and (public.has_permission('finance.view') or public.has_permission('finance.manage'))
  );
