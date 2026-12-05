-- RPCs administrativas para gestão de usuários, perfis, ambientes, overrides e troca obrigatória de senha.
-- Todas exigem sessão autenticada, is_org_admin() e has_permission('user.manage'), operando sempre na organização da sessão.

-- 1. Criar perfil para usuário recém-criado no Auth
create or replace function public.admin_create_profile(
  p_auth_user_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_role_code text,
  p_unit_ids uuid[],
  p_overrides jsonb default '{}'::jsonb,
  p_must_change boolean default true
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_role_id uuid;
  v_profile_id uuid;
  v_clean_name text := nullif(trim(coalesce(p_name, '')), '');
  v_clean_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_clean_units uuid[];
  v_matched_units integer;
  v_total_units integer;
  v_override_summary jsonb;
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

  if p_role_code not in ('ADMIN', 'ATENDENTE', 'TECNICO') then
    raise exception 'Perfil inválido';
  end if;

  select r.id into v_role_id
  from public.roles r
  where r.organization_id = v_org_id
    and r.name = p_role_code
    and r.is_system_role = true
  limit 1;

  if v_role_id is null then
    raise exception 'Perfil do sistema não encontrado na organização';
  end if;

  if p_overrides is not null and jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Formato de permissões inválido';
  end if;

  select array_agg(distinct u) into v_clean_units
  from unnest(coalesce(p_unit_ids, array[]::uuid[])) u;

  if coalesce(array_length(v_clean_units, 1), 0) = 0 then
    raise exception 'Selecione ao menos um ambiente operacional';
  end if;

  select count(*) into v_matched_units
  from public.business_units bu
  where bu.organization_id = v_org_id
    and bu.active = true
    and bu.id = any(v_clean_units);

  if v_matched_units <> array_length(v_clean_units, 1) then
    raise exception 'Ambiente operacional inválido';
  end if;

  select count(*) into v_total_units
  from public.business_units bu
  where bu.organization_id = v_org_id
    and bu.active = true;

  insert into public.profiles(
    auth_user_id,
    organization_id,
    name,
    email,
    phone,
    active,
    must_change_password
  )
  values (
    p_auth_user_id,
    v_org_id,
    v_clean_name,
    v_clean_email,
    v_clean_phone,
    true,
    coalesce(p_must_change, true)
  )
  returning id into v_profile_id;

  insert into public.user_roles(user_id, role_id)
  values (v_profile_id, v_role_id);

  if v_matched_units < v_total_units then
    insert into public.profile_business_units(profile_id, business_unit_id)
    select v_profile_id, u
    from unnest(v_clean_units) u;
  end if;

  if p_role_code <> 'ADMIN' and p_overrides is not null then
    insert into public.user_permission_overrides(profile_id, permission_id, granted)
    select
      v_profile_id,
      pm.id,
      (kv.value #>> '{}')::boolean
    from jsonb_each(p_overrides) kv
    join public.permissions pm on pm.code = kv.key
    where jsonb_typeof(kv.value) = 'boolean'
      and pm.code not in ('user.manage', 'settings.manage')
      and (kv.value #>> '{}')::boolean <> exists (
        select 1
        from public.role_permissions rp
        where rp.role_id = v_role_id
          and rp.permission_id = pm.id
      );
  end if;

  select coalesce(
    jsonb_object_agg(pm.code, upo.granted order by pm.code),
    '{}'::jsonb
  ) into v_override_summary
  from public.user_permission_overrides upo
  join public.permissions pm on pm.id = upo.permission_id
  where upo.profile_id = v_profile_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, new_data)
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
      'role', p_role_code,
      'unit_ids', case when v_matched_units < v_total_units then to_jsonb(v_clean_units) else to_jsonb('ALL'::text) end,
      'overrides', v_override_summary,
      'must_change_password', coalesce(p_must_change, true)
    )
  );

  return v_profile_id;
end $$;

-- 2. Atualizar dados cadastrais, perfil, ambientes e overrides do usuário
create or replace function public.admin_update_profile(
  p_profile_id uuid,
  p_name text,
  p_phone text,
  p_role_code text,
  p_unit_ids uuid[],
  p_overrides jsonb default '{}'::jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
  v_old_role_code text;
  v_old_units jsonb;
  v_old_overrides jsonb;
  v_new_role_id uuid;
  v_clean_name text := nullif(trim(coalesce(p_name, '')), '');
  v_clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_clean_units uuid[];
  v_matched_units integer;
  v_total_units integer;
  v_new_overrides jsonb;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
  end if;

  if v_clean_name is null then
    raise exception 'Nome é obrigatório';
  end if;

  if p_role_code not in ('ADMIN', 'ATENDENTE', 'TECNICO') then
    raise exception 'Perfil inválido';
  end if;

  if p_overrides is not null and jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Formato de permissões inválido';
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

  select r.name into v_old_role_code
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = p_profile_id
    and r.organization_id = v_org_id
  order by r.is_system_role desc, r.name
  limit 1;

  if p_profile_id = v_actor_id and p_role_code <> 'ADMIN' then
    raise exception 'Você não pode rebaixar o próprio perfil de administrador';
  end if;

  if v_old_role_code = 'ADMIN' and v_target.active = true and p_role_code <> 'ADMIN' then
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

  select r.id into v_new_role_id
  from public.roles r
  where r.organization_id = v_org_id
    and r.name = p_role_code
    and r.is_system_role = true
  limit 1;

  if v_new_role_id is null then
    raise exception 'Perfil do sistema não encontrado na organização';
  end if;

  select array_agg(distinct u) into v_clean_units
  from unnest(coalesce(p_unit_ids, array[]::uuid[])) u;

  if coalesce(array_length(v_clean_units, 1), 0) = 0 then
    raise exception 'Selecione ao menos um ambiente operacional';
  end if;

  select count(*) into v_matched_units
  from public.business_units bu
  where bu.organization_id = v_org_id
    and bu.active = true
    and bu.id = any(v_clean_units);

  if v_matched_units <> array_length(v_clean_units, 1) then
    raise exception 'Ambiente operacional inválido';
  end if;

  select count(*) into v_total_units
  from public.business_units bu
  where bu.organization_id = v_org_id
    and bu.active = true;

  select coalesce(
    (select jsonb_agg(pbu.business_unit_id order by pbu.business_unit_id)
     from public.profile_business_units pbu
     where pbu.profile_id = p_profile_id),
    to_jsonb('ALL'::text)
  ) into v_old_units;

  select coalesce(
    jsonb_object_agg(pm.code, upo.granted order by pm.code),
    '{}'::jsonb
  ) into v_old_overrides
  from public.user_permission_overrides upo
  join public.permissions pm on pm.id = upo.permission_id
  where upo.profile_id = p_profile_id;

  update public.profiles
  set name = v_clean_name,
      phone = v_clean_phone,
      updated_at = now()
  where id = p_profile_id;

  delete from public.user_roles
  where user_id = p_profile_id;

  insert into public.user_roles(user_id, role_id)
  values (p_profile_id, v_new_role_id);

  delete from public.profile_business_units
  where profile_id = p_profile_id;

  if v_matched_units < v_total_units then
    insert into public.profile_business_units(profile_id, business_unit_id)
    select p_profile_id, u
    from unnest(v_clean_units) u;
  end if;

  delete from public.user_permission_overrides
  where profile_id = p_profile_id;

  if p_role_code <> 'ADMIN' and p_overrides is not null then
    insert into public.user_permission_overrides(profile_id, permission_id, granted)
    select
      p_profile_id,
      pm.id,
      (kv.value #>> '{}')::boolean
    from jsonb_each(p_overrides) kv
    join public.permissions pm on pm.code = kv.key
    where jsonb_typeof(kv.value) = 'boolean'
      and pm.code not in ('user.manage', 'settings.manage')
      and (kv.value #>> '{}')::boolean <> exists (
        select 1
        from public.role_permissions rp
        where rp.role_id = v_new_role_id
          and rp.permission_id = pm.id
      );
  end if;

  select coalesce(
    jsonb_object_agg(pm.code, upo.granted order by pm.code),
    '{}'::jsonb
  ) into v_new_overrides
  from public.user_permission_overrides upo
  join public.permissions pm on pm.id = upo.permission_id
  where upo.profile_id = p_profile_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org_id,
    v_actor_id,
    'USER_UPDATED',
    'profiles',
    p_profile_id,
    jsonb_build_object(
      'name', v_target.name,
      'phone', v_target.phone,
      'role', v_old_role_code,
      'unit_ids', v_old_units,
      'overrides', v_old_overrides
    ),
    jsonb_build_object(
      'name', v_clean_name,
      'phone', v_clean_phone,
      'role', p_role_code,
      'unit_ids', case when v_matched_units < v_total_units then to_jsonb(v_clean_units) else to_jsonb('ALL'::text) end,
      'overrides', v_new_overrides
    )
  );
end $$;

-- 3. Atualizar e-mail do perfil após sincronização no Auth
create or replace function public.admin_update_profile_email(
  p_profile_id uuid,
  p_email text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
  v_clean_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
  end if;

  if v_clean_email is null then
    raise exception 'E-mail é obrigatório';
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

  if v_target.email = v_clean_email then
    return;
  end if;

  if exists(
    select 1 from public.profiles
    where organization_id = v_org_id
      and id <> p_profile_id
      and lower(email) = v_clean_email
  ) then
    raise exception 'Já existe um usuário com este e-mail nesta organização';
  end if;

  update public.profiles
  set email = v_clean_email,
      updated_at = now()
  where id = p_profile_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org_id,
    v_actor_id,
    'USER_EMAIL_UPDATED',
    'profiles',
    p_profile_id,
    jsonb_build_object('email', v_target.email),
    jsonb_build_object('email', v_clean_email)
  );
end $$;

-- 4. Registrar troca administrativa de senha sem expor a senha
create or replace function public.admin_mark_password_reset(
  p_profile_id uuid,
  p_must_change boolean default true
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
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

  update public.profiles
  set must_change_password = coalesce(p_must_change, true),
      updated_at = now()
  where id = p_profile_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org_id,
    v_actor_id,
    'USER_PASSWORD_RESET_BY_ADMIN',
    'profiles',
    p_profile_id,
    jsonb_build_object('must_change_password', v_target.must_change_password),
    jsonb_build_object('must_change_password', coalesce(p_must_change, true))
  );
end $$;

-- 5. Ativar ou inativar usuário
create or replace function public.admin_set_profile_status(
  p_profile_id uuid,
  p_active boolean
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
  v_is_target_admin boolean;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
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

  if p_profile_id = v_actor_id and not p_active then
    raise exception 'Você não pode inativar o próprio usuário';
  end if;

  if not p_active and v_target.active = true then
    select exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_profile_id
        and r.organization_id = v_org_id
        and r.is_system_role = true
        and r.name = 'ADMIN'
    ) into v_is_target_admin;

    if v_is_target_admin then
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
  end if;

  if v_target.active = p_active then
    return;
  end if;

  update public.profiles
  set active = p_active,
      updated_at = now()
  where id = p_profile_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org_id,
    v_actor_id,
    case when p_active then 'USER_ACTIVATED' else 'USER_DEACTIVATED' end,
    'profiles',
    p_profile_id,
    jsonb_build_object('active', v_target.active),
    jsonb_build_object('active', p_active)
  );
end $$;

-- 6. Arquivar ou restaurar usuário preservando histórico e auditoria
create or replace function public.admin_archive_profile(
  p_profile_id uuid,
  p_archived boolean
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := public.current_profile_id();
  v_target public.profiles;
  v_is_target_admin boolean;
begin
  if v_org_id is null or v_actor_id is null or not public.is_org_admin() or not public.has_permission('user.manage') then
    raise exception 'Acesso negado';
  end if;

  select * into v_target
  from public.profiles
  where id = p_profile_id
    and organization_id = v_org_id
  for update;

  if not found then
    raise exception 'Usuário não encontrado';
  end if;

  if p_profile_id = v_actor_id and p_archived then
    raise exception 'Você não pode arquivar o próprio usuário';
  end if;

  if p_archived and v_target.deleted_at is null then
    select exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_profile_id
        and r.organization_id = v_org_id
        and r.is_system_role = true
        and r.name = 'ADMIN'
    ) into v_is_target_admin;

    if v_is_target_admin and v_target.active = true then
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

    update public.profiles
    set active = false,
        deleted_at = now(),
        updated_at = now()
    where id = p_profile_id;

    insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
    values (
      v_org_id,
      v_actor_id,
      'USER_ARCHIVED',
      'profiles',
      p_profile_id,
      jsonb_build_object('active', v_target.active, 'deleted_at', v_target.deleted_at),
      jsonb_build_object('active', false, 'archived', true)
    );
  elsif not p_archived and v_target.deleted_at is not null then
    update public.profiles
    set active = true,
        deleted_at = null,
        updated_at = now()
    where id = p_profile_id;

    insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, old_data, new_data)
    values (
      v_org_id,
      v_actor_id,
      'USER_RESTORED',
      'profiles',
      p_profile_id,
      jsonb_build_object('active', v_target.active, 'deleted_at', v_target.deleted_at),
      jsonb_build_object('active', true, 'archived', false)
    );
  end if;
end $$;

-- 7. Limpar flag de troca obrigatória de senha do próprio usuário autenticado
create or replace function public.clear_must_change_password()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_profile_id uuid := public.current_profile_id();
begin
  if v_org_id is null or v_profile_id is null then
    raise exception 'Acesso negado';
  end if;

  update public.profiles
  set must_change_password = false,
      updated_at = now()
  where id = v_profile_id
    and organization_id = v_org_id;

  insert into public.audit_logs(organization_id, user_id, action, entity, entity_id, new_data)
  values (
    v_org_id,
    v_profile_id,
    'PASSWORD_CHANGED',
    'profiles',
    v_profile_id,
    jsonb_build_object('must_change_password', false)
  );
end $$;

revoke all on function public.admin_create_profile(uuid, text, text, text, text, uuid[], jsonb, boolean) from public;
revoke all on function public.admin_update_profile(uuid, text, text, text, uuid[], jsonb) from public;
revoke all on function public.admin_update_profile_email(uuid, text) from public;
revoke all on function public.admin_mark_password_reset(uuid, boolean) from public;
revoke all on function public.admin_set_profile_status(uuid, boolean) from public;
revoke all on function public.admin_archive_profile(uuid, boolean) from public;
revoke all on function public.clear_must_change_password() from public;

grant execute on function public.admin_create_profile(uuid, text, text, text, text, uuid[], jsonb, boolean) to authenticated;
grant execute on function public.admin_update_profile(uuid, text, text, text, uuid[], jsonb) to authenticated;
grant execute on function public.admin_update_profile_email(uuid, text) to authenticated;
grant execute on function public.admin_mark_password_reset(uuid, boolean) to authenticated;
grant execute on function public.admin_set_profile_status(uuid, boolean) to authenticated;
grant execute on function public.admin_archive_profile(uuid, boolean) to authenticated;
grant execute on function public.clear_must_change_password() to authenticated;
