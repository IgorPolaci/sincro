-- Migration: 202612060019_customer_address_rpcs.sql
-- Description: RPCs transacionais create_customer e update_customer com upsert/remoção de endereço principal e auditoria.

create or replace function public.create_customer(
  p_customer jsonb,
  p_address jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_unit_id uuid;
  v_type_raw text;
  v_name text;
  v_legal_name text;
  v_doc_digits text;
  v_document text;
  v_phone text;
  v_whatsapp text;
  v_email text;
  v_notes text;
  v_zip_digits text;
  v_street text;
  v_number text;
  v_complement text;
  v_neighborhood text;
  v_city text;
  v_state text;
  v_has_address boolean := false;
  v_customer_id uuid;
  v_valid_ufs constant text[] := array[
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
    'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
  ];
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('customer.create') then
    raise exception 'Acesso negado';
  end if;

  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then
    raise exception 'Dados do cliente inválidos';
  end if;

  begin
    v_unit_id := nullif(trim(p_customer->>'business_unit_id'), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Unidade operacional inválida';
  end;

  if v_unit_id is null
     or not public.business_unit_belongs_to_current_org(v_unit_id)
     or not public.user_has_business_unit_access(v_unit_id) then
    raise exception 'Unidade operacional inválida';
  end if;

  v_type_raw := upper(coalesce(nullif(trim(p_customer->>'type'), ''), 'PERSON'));
  if v_type_raw not in ('PERSON', 'COMPANY') then
    raise exception 'Tipo de cliente inválido';
  end if;

  v_name := nullif(trim(p_customer->>'name'), '');
  if v_name is null or char_length(v_name) < 3 or char_length(v_name) > 160 then
    raise exception 'Nome deve ter entre 3 e 160 caracteres';
  end if;

  v_legal_name := nullif(trim(p_customer->>'legal_name'), '');
  if v_legal_name is not null and char_length(v_legal_name) > 180 then
    raise exception 'Razão social deve ter no máximo 180 caracteres';
  end if;

  v_doc_digits := regexp_replace(coalesce(p_customer->>'document', ''), '\D', '', 'g');
  if v_doc_digits <> '' then
    if v_type_raw = 'PERSON' then
      if char_length(v_doc_digits) <> 11 then
        raise exception 'CPF inválido';
      end if;
      v_document := substr(v_doc_digits, 1, 3) || '.' || substr(v_doc_digits, 4, 3) || '.' || substr(v_doc_digits, 7, 3) || '-' || substr(v_doc_digits, 10, 2);
    else
      if char_length(v_doc_digits) <> 14 then
        raise exception 'CNPJ inválido';
      end if;
      v_document := substr(v_doc_digits, 1, 2) || '.' || substr(v_doc_digits, 3, 3) || '.' || substr(v_doc_digits, 6, 3) || '/' || substr(v_doc_digits, 9, 4) || '-' || substr(v_doc_digits, 13, 2);
    end if;
  else
    v_document := null;
  end if;

  v_phone := nullif(trim(p_customer->>'phone'), '');
  if v_phone is not null and char_length(v_phone) > 20 then
    raise exception 'Telefone deve ter no máximo 20 caracteres';
  end if;

  v_whatsapp := nullif(trim(p_customer->>'whatsapp'), '');
  if v_whatsapp is not null and char_length(v_whatsapp) > 20 then
    raise exception 'WhatsApp deve ter no máximo 20 caracteres';
  end if;

  v_email := lower(nullif(trim(p_customer->>'email'), ''));
  if v_email is not null and char_length(v_email) > 180 then
    raise exception 'E-mail deve ter no máximo 180 caracteres';
  end if;

  v_notes := nullif(trim(p_customer->>'notes'), '');
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'Observações devem ter no máximo 2000 caracteres';
  end if;

  if p_address is not null and jsonb_typeof(p_address) = 'object' then
    v_zip_digits := nullif(regexp_replace(coalesce(p_address->>'zip_code', ''), '\D', '', 'g'), '');
    v_street := nullif(trim(p_address->>'street'), '');
    v_number := nullif(trim(p_address->>'number'), '');
    v_complement := nullif(trim(p_address->>'complement'), '');
    v_neighborhood := nullif(trim(p_address->>'neighborhood'), '');
    v_city := nullif(trim(p_address->>'city'), '');
    v_state := upper(nullif(trim(p_address->>'state'), ''));

    v_has_address := coalesce(v_zip_digits, v_street, v_number, v_complement, v_neighborhood, v_city, v_state) is not null;

    if v_has_address then
      if v_zip_digits is not null and char_length(v_zip_digits) <> 8 then
        raise exception 'CEP deve conter 8 dígitos';
      end if;
      if v_street is null or char_length(v_street) > 160 then
        raise exception 'Logradouro inválido';
      end if;
      if v_number is not null and char_length(v_number) > 20 then
        raise exception 'Número do endereço deve ter no máximo 20 caracteres';
      end if;
      if v_complement is not null and char_length(v_complement) > 80 then
        raise exception 'Complemento deve ter no máximo 80 caracteres';
      end if;
      if v_neighborhood is not null and char_length(v_neighborhood) > 80 then
        raise exception 'Bairro deve ter no máximo 80 caracteres';
      end if;
      if v_city is null or char_length(v_city) > 80 then
        raise exception 'Cidade inválida';
      end if;
      if v_state is null or not (v_state = any(v_valid_ufs)) then
        raise exception 'UF inválida';
      end if;
    end if;
  end if;

  insert into public.customers (
    organization_id,
    business_unit_id,
    type,
    name,
    legal_name,
    document,
    phone,
    whatsapp,
    email,
    notes,
    created_by,
    updated_by
  )
  values (
    org,
    v_unit_id,
    v_type_raw::public.customer_type,
    v_name,
    v_legal_name,
    v_document,
    v_phone,
    v_whatsapp,
    v_email,
    v_notes,
    actor,
    actor
  )
  returning id into v_customer_id;

  if v_has_address then
    insert into public.customer_addresses (
      customer_id,
      organization_id,
      type,
      zip_code,
      street,
      number,
      complement,
      neighborhood,
      city,
      state,
      country,
      is_primary
    )
    values (
      v_customer_id,
      org,
      'MAIN',
      v_zip_digits,
      v_street,
      v_number,
      v_complement,
      v_neighborhood,
      v_city,
      v_state,
      'BR',
      true
    );
  end if;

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
    'CUSTOMER_CREATE',
    'customers',
    v_customer_id,
    jsonb_build_object(
      'business_unit_id', v_unit_id,
      'type', v_type_raw,
      'name', v_name,
      'has_document', v_document is not null,
      'has_address', v_has_address
    )
  );

  return v_customer_id;
end $$;

revoke all on function public.create_customer(jsonb, jsonb) from public;
grant execute on function public.create_customer(jsonb, jsonb) to authenticated;

create or replace function public.update_customer(
  p_customer_id uuid,
  p_customer jsonb,
  p_address jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_existing public.customers;
  v_type_raw text;
  v_name text;
  v_legal_name text;
  v_doc_digits text;
  v_document text;
  v_phone text;
  v_whatsapp text;
  v_email text;
  v_notes text;
  v_zip_digits text;
  v_street text;
  v_number text;
  v_complement text;
  v_neighborhood text;
  v_city text;
  v_state text;
  v_has_address boolean := false;
  v_addr_id uuid;
  v_old_addr jsonb := null;
  v_valid_ufs constant text[] := array[
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
    'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
  ];
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('customer.update') then
    raise exception 'Acesso negado';
  end if;

  if p_customer_id is null or p_customer is null or jsonb_typeof(p_customer) <> 'object' then
    raise exception 'Dados do cliente inválidos';
  end if;

  select * into v_existing
  from public.customers
  where id = p_customer_id
    and organization_id = org
    and deleted_at is null
  for update;

  if not found then
    raise exception 'Cliente não encontrado';
  end if;

  if not public.user_has_business_unit_access(v_existing.business_unit_id) then
    raise exception 'Acesso negado';
  end if;

  v_type_raw := upper(coalesce(nullif(trim(p_customer->>'type'), ''), v_existing.type::text));
  if v_type_raw not in ('PERSON', 'COMPANY') then
    raise exception 'Tipo de cliente inválido';
  end if;

  v_name := nullif(trim(p_customer->>'name'), '');
  if v_name is null or char_length(v_name) < 3 or char_length(v_name) > 160 then
    raise exception 'Nome deve ter entre 3 e 160 caracteres';
  end if;

  v_legal_name := nullif(trim(p_customer->>'legal_name'), '');
  if v_legal_name is not null and char_length(v_legal_name) > 180 then
    raise exception 'Razão social deve ter no máximo 180 caracteres';
  end if;

  v_doc_digits := regexp_replace(coalesce(p_customer->>'document', ''), '\D', '', 'g');
  if v_doc_digits <> '' then
    if v_type_raw = 'PERSON' then
      if char_length(v_doc_digits) <> 11 then
        raise exception 'CPF inválido';
      end if;
      v_document := substr(v_doc_digits, 1, 3) || '.' || substr(v_doc_digits, 4, 3) || '.' || substr(v_doc_digits, 7, 3) || '-' || substr(v_doc_digits, 10, 2);
    else
      if char_length(v_doc_digits) <> 14 then
        raise exception 'CNPJ inválido';
      end if;
      v_document := substr(v_doc_digits, 1, 2) || '.' || substr(v_doc_digits, 3, 3) || '.' || substr(v_doc_digits, 6, 3) || '/' || substr(v_doc_digits, 9, 4) || '-' || substr(v_doc_digits, 13, 2);
    end if;
  else
    v_document := null;
  end if;

  v_phone := nullif(trim(p_customer->>'phone'), '');
  if v_phone is not null and char_length(v_phone) > 20 then
    raise exception 'Telefone deve ter no máximo 20 caracteres';
  end if;

  v_whatsapp := nullif(trim(p_customer->>'whatsapp'), '');
  if v_whatsapp is not null and char_length(v_whatsapp) > 20 then
    raise exception 'WhatsApp deve ter no máximo 20 caracteres';
  end if;

  v_email := lower(nullif(trim(p_customer->>'email'), ''));
  if v_email is not null and char_length(v_email) > 180 then
    raise exception 'E-mail deve ter no máximo 180 caracteres';
  end if;

  v_notes := nullif(trim(p_customer->>'notes'), '');
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'Observações devem ter no máximo 2000 caracteres';
  end if;

  if p_address is not null and jsonb_typeof(p_address) = 'object' then
    v_zip_digits := nullif(regexp_replace(coalesce(p_address->>'zip_code', ''), '\D', '', 'g'), '');
    v_street := nullif(trim(p_address->>'street'), '');
    v_number := nullif(trim(p_address->>'number'), '');
    v_complement := nullif(trim(p_address->>'complement'), '');
    v_neighborhood := nullif(trim(p_address->>'neighborhood'), '');
    v_city := nullif(trim(p_address->>'city'), '');
    v_state := upper(nullif(trim(p_address->>'state'), ''));

    v_has_address := coalesce(v_zip_digits, v_street, v_number, v_complement, v_neighborhood, v_city, v_state) is not null;

    if v_has_address then
      if v_zip_digits is not null and char_length(v_zip_digits) <> 8 then
        raise exception 'CEP deve conter 8 dígitos';
      end if;
      if v_street is null or char_length(v_street) > 160 then
        raise exception 'Logradouro inválido';
      end if;
      if v_number is not null and char_length(v_number) > 20 then
        raise exception 'Número do endereço deve ter no máximo 20 caracteres';
      end if;
      if v_complement is not null and char_length(v_complement) > 80 then
        raise exception 'Complemento deve ter no máximo 80 caracteres';
      end if;
      if v_neighborhood is not null and char_length(v_neighborhood) > 80 then
        raise exception 'Bairro deve ter no máximo 80 caracteres';
      end if;
      if v_city is null or char_length(v_city) > 80 then
        raise exception 'Cidade inválida';
      end if;
      if v_state is null or not (v_state = any(v_valid_ufs)) then
        raise exception 'UF inválida';
      end if;
    end if;
  end if;

  update public.customers
  set
    type = v_type_raw::public.customer_type,
    name = v_name,
    legal_name = v_legal_name,
    document = v_document,
    phone = v_phone,
    whatsapp = v_whatsapp,
    email = v_email,
    notes = v_notes,
    updated_by = actor
  where id = p_customer_id
    and organization_id = org;

  if p_address is not null and jsonb_typeof(p_address) = 'object' then
    select id, to_jsonb(ca) into v_addr_id, v_old_addr
    from public.customer_addresses ca
    where ca.customer_id = p_customer_id
      and ca.organization_id = org
    order by ca.is_primary desc, case when ca.type = 'MAIN' then 0 else 1 end, ca.created_at asc
    limit 1
    for update;

    if v_has_address then
      if v_addr_id is not null then
        update public.customer_addresses
        set
          type = 'MAIN',
          zip_code = v_zip_digits,
          street = v_street,
          number = v_number,
          complement = v_complement,
          neighborhood = v_neighborhood,
          city = v_city,
          state = v_state,
          country = 'BR',
          is_primary = true,
          updated_at = now()
        where id = v_addr_id
          and organization_id = org;
      else
        insert into public.customer_addresses (
          customer_id,
          organization_id,
          type,
          zip_code,
          street,
          number,
          complement,
          neighborhood,
          city,
          state,
          country,
          is_primary
        )
        values (
          p_customer_id,
          org,
          'MAIN',
          v_zip_digits,
          v_street,
          v_number,
          v_complement,
          v_neighborhood,
          v_city,
          v_state,
          'BR',
          true
        );
      end if;
    elsif v_addr_id is not null then
      delete from public.customer_addresses
      where id = v_addr_id
        and organization_id = org;
    end if;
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
    org,
    actor,
    'CUSTOMER_UPDATE',
    'customers',
    p_customer_id,
    jsonb_build_object(
      'name', v_existing.name,
      'type', v_existing.type,
      'has_document', v_existing.document is not null,
      'address_removed', (not v_has_address and v_addr_id is not null)
    ),
    jsonb_build_object(
      'name', v_name,
      'type', v_type_raw,
      'has_document', v_document is not null,
      'has_address', v_has_address
    )
  );

  return p_customer_id;
end $$;

revoke all on function public.update_customer(uuid, jsonb, jsonb) from public;
grant execute on function public.update_customer(uuid, jsonb, jsonb) to authenticated;
