-- Configuração de colunas do Kanban de Ordens de Serviço (unidade Assistência Técnica)

create or replace function public.save_service_order_status(
  p_business_unit_id uuid,
  p_status_id uuid default null,
  p_name text default null,
  p_color text default 'slate'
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
  v_name text := trim(coalesce(p_name, ''));
  v_color text := lower(trim(coalesce(p_color, 'slate')));
  v_slug text;
  v_code text;
  v_suffix integer := 1;
  v_position integer;
  v_old public.service_order_statuses;
  v_row public.service_order_statuses;
begin
  if not public.has_permission('service_catalog.manage') then
    raise exception 'Acesso negado para gerenciar colunas de O.S.';
  end if;

  if v_org_id is null or v_user_id is null then
    raise exception 'Sessão inválida.';
  end if;

  select bu.type
    into v_unit_type
  from public.business_units bu
  where bu.id = p_business_unit_id
    and bu.organization_id = v_org_id
    and bu.active = true;

  if v_unit_type is null or not public.user_has_business_unit_access(p_business_unit_id) then
    raise exception 'Unidade de negócio inválida para a organização.';
  end if;

  if v_unit_type <> 'TECHNICAL_ASSISTANCE' then
    raise exception 'Colunas de O.S. só podem ser configuradas na Assistência Técnica.';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'O nome da coluna deve ter entre 2 e 40 caracteres.';
  end if;

  if v_color not in ('slate', 'blue', 'cyan', 'emerald', 'amber', 'orange', 'red', 'violet') then
    raise exception 'Cor de coluna inválida.';
  end if;

  if exists (
    select 1
    from public.service_order_statuses sos
    where sos.organization_id = v_org_id
      and sos.business_unit_id = p_business_unit_id
      and sos.active = true
      and lower(trim(sos.name)) = lower(v_name)
      and (p_status_id is null or sos.id <> p_status_id)
  ) then
    raise exception 'Já existe uma coluna ativa com esse nome.';
  end if;

  if p_status_id is null then
    v_slug := upper(
      translate(
        v_name,
        'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
      )
    );
    v_slug := regexp_replace(v_slug, '[^A-Z0-9]+', '_', 'g');
    v_slug := trim(both '_' from v_slug);
    if v_slug = '' then
      v_slug := 'STATUS';
    end if;
    v_slug := left(v_slug, 36);
    v_code := 'CUSTOM_' || v_slug;

    while exists (
      select 1
      from public.service_order_statuses sos
      where sos.organization_id = v_org_id
        and sos.business_unit_id = p_business_unit_id
        and sos.code = v_code
    ) loop
      v_suffix := v_suffix + 1;
      v_code := 'CUSTOM_' || left(v_slug, 32) || '_' || v_suffix::text;
    end loop;

    select coalesce(max(sos.position), 0) + 10
      into v_position
    from public.service_order_statuses sos
    where sos.organization_id = v_org_id
      and sos.business_unit_id = p_business_unit_id;

    insert into public.service_order_statuses (
      organization_id,
      business_unit_id,
      code,
      name,
      color,
      position,
      is_final,
      active
    )
    values (
      v_org_id,
      p_business_unit_id,
      v_code,
      v_name,
      v_color,
      v_position,
      false,
      true
    )
    returning * into v_row;

    insert into public.audit_logs (
      organization_id,
      user_id,
      action,
      entity,
      entity_id,
      new_data
    )
    values (
      v_org_id,
      v_user_id,
      'service_order_status.create',
      'service_order_statuses',
      v_row.id,
      to_jsonb(v_row)
    );

    return v_row;
  end if;

  select *
    into v_old
  from public.service_order_statuses sos
  where sos.id = p_status_id
    and sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
  for update;

  if v_old.id is null then
    raise exception 'Coluna de status não encontrada.';
  end if;

  update public.service_order_statuses
  set
    name = v_name,
    color = v_color,
    updated_at = timezone('utc', now())
  where id = v_old.id
    and organization_id = v_org_id
  returning * into v_row;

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
    'service_order_status.update',
    'service_order_statuses',
    v_row.id,
    to_jsonb(v_old),
    to_jsonb(v_row)
  );

  return v_row;
end;
$$;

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
    if v_old.code = any (array[
      'ORCAMENTO_PENDENTE',
      'AGUARDANDO_RETIRADA',
      'FATURADO',
      'ESTORNADO',
      'CANCELADO',
      'FECHADO'
    ]) then
      raise exception 'Status protegido não pode ser ocultado.';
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

create or replace function public.reorder_service_order_statuses(
  p_business_unit_id uuid,
  p_status_ids uuid[]
)
returns setof public.service_order_statuses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid := public.current_organization_id();
  v_user_id uuid := public.current_profile_id();
  v_unit_type text;
  v_input_count integer;
  v_unique_count integer;
  v_active_count integer;
  v_mismatch_count integer;
  v_old_order jsonb;
  v_new_order jsonb;
begin
  if not public.has_permission('service_catalog.manage') then
    raise exception 'Acesso negado para reordenar colunas de O.S.';
  end if;

  if v_org_id is null or v_user_id is null then
    raise exception 'Sessão inválida.';
  end if;

  select bu.type
    into v_unit_type
  from public.business_units bu
  where bu.id = p_business_unit_id
    and bu.organization_id = v_org_id
    and bu.active = true;

  if v_unit_type is null or not public.user_has_business_unit_access(p_business_unit_id) then
    raise exception 'Unidade de negócio inválida para a organização.';
  end if;

  if v_unit_type <> 'TECHNICAL_ASSISTANCE' then
    raise exception 'Colunas de O.S. só podem ser reordenadas na Assistência Técnica.';
  end if;

  if p_status_ids is null or cardinality(p_status_ids) = 0 then
    raise exception 'Informe todas as colunas ativas para reordenar.';
  end if;

  v_input_count := cardinality(p_status_ids);

  select count(distinct x.id)
    into v_unique_count
  from unnest(p_status_ids) as x(id);

  if v_input_count <> v_unique_count then
    raise exception 'A lista de colunas contém identificadores duplicados.';
  end if;

  select count(*)
    into v_active_count
  from public.service_order_statuses sos
  where sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
    and sos.active = true;

  select count(*)
    into v_mismatch_count
  from unnest(p_status_ids) as x(id)
  left join public.service_order_statuses sos
    on sos.id = x.id
   and sos.organization_id = v_org_id
   and sos.business_unit_id = p_business_unit_id
   and sos.active = true
  where sos.id is null;

  if v_mismatch_count > 0 or v_input_count <> v_active_count then
    raise exception 'A reordenação deve incluir exatamente todas as colunas ativas da unidade.';
  end if;

  select jsonb_agg(
    jsonb_build_object('id', sos.id, 'code', sos.code, 'position', sos.position)
    order by sos.position, sos.created_at
  )
    into v_old_order
  from public.service_order_statuses sos
  where sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
    and sos.active = true;

  update public.service_order_statuses sos
  set
    position = ord.pos * 10,
    updated_at = timezone('utc', now())
  from (
    select u.id, u.ord::integer as pos
    from unnest(p_status_ids) with ordinality as u(id, ord)
  ) ord
  where sos.id = ord.id
    and sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
    and sos.active = true;

  select jsonb_agg(
    jsonb_build_object('id', sos.id, 'code', sos.code, 'position', sos.position)
    order by sos.position, sos.created_at
  )
    into v_new_order
  from public.service_order_statuses sos
  where sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
    and sos.active = true;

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
    'service_order_status.reorder',
    'business_units',
    p_business_unit_id,
    v_old_order,
    v_new_order
  );

  return query
  select sos.*
  from public.service_order_statuses sos
  where sos.organization_id = v_org_id
    and sos.business_unit_id = p_business_unit_id
    and sos.active = true
  order by sos.position asc, sos.created_at asc;
end;
$$;

revoke all on function public.save_service_order_status(uuid, uuid, text, text) from public;
grant execute on function public.save_service_order_status(uuid, uuid, text, text) to authenticated;

revoke all on function public.set_service_order_status_active(uuid, boolean) from public;
grant execute on function public.set_service_order_status_active(uuid, boolean) to authenticated;

revoke all on function public.reorder_service_order_statuses(uuid, uuid[]) from public;
grant execute on function public.reorder_service_order_statuses(uuid, uuid[]) to authenticated;
