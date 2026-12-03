-- Migration: 202612020002_customer_import.sql
-- Description: Adiciona external_ref em customers com índice único parcial e RPCs transacionais/idempotentes de importação de clientes.

alter table public.customers
  add column if not exists external_ref text;

create unique index if not exists customers_org_external_ref_idx
  on public.customers(organization_id, external_ref)
  where external_ref is not null;

create or replace function public.import_customers_batch(
  p_rows jsonb,
  p_business_unit_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_unit_id uuid;
  v_item jsonb;
  v_idx integer := 0;
  v_row_number integer;
  v_external_ref text;
  v_type_raw text;
  v_name text;
  v_legal_name text;
  v_document text;
  v_state_registration text;
  v_phone text;
  v_whatsapp text;
  v_email text;
  v_birth_date_raw text;
  v_birth_date date;
  v_zip_code text;
  v_street text;
  v_number text;
  v_complement text;
  v_neighborhood text;
  v_city text;
  v_state text;
  v_notes text;
  v_customer_id uuid;
  v_inserted integer := 0;
  v_already_imported integer := 0;
  v_skipped_document integer := 0;
  v_errors_count integer := 0;
  v_row_errors jsonb := '[]'::jsonb;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('settings.manage') then
    raise exception 'Acesso negado';
  end if;

  if p_business_unit_id is not null then
    if not public.business_unit_belongs_to_current_org(p_business_unit_id)
       or not public.user_has_business_unit_access(p_business_unit_id) then
      raise exception 'Unidade operacional inválida';
    end if;
    v_unit_id := p_business_unit_id;
  else
    select id into v_unit_id
    from public.business_units
    where organization_id = org and active = true
    order by case when type = 'TECHNICAL_ASSISTANCE' then 1 else 2 end
    limit 1;

    if v_unit_id is null then
      raise exception 'Unidade operacional não encontrada';
    end if;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Lote de clientes inválido';
  end if;

  if jsonb_array_length(p_rows) = 0 then
    raise exception 'O lote não possui linhas';
  end if;

  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Limite de 500 linhas por chamada excedido';
  end if;

  for v_item in select * from jsonb_array_elements(p_rows) loop
    v_idx := v_idx + 1;
    v_row_number := v_idx;
    v_external_ref := null;
    v_customer_id := null;
    v_birth_date := null;

    begin
      if jsonb_typeof(v_item) <> 'object' then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', null,
          'code', 'INVALID_ROW',
          'message', 'Estrutura da linha inválida.'
        );
        continue;
      end if;

      if nullif(trim(v_item->>'row_number'), '') ~ '^[0-9]+$' then
        v_row_number := (trim(v_item->>'row_number'))::integer;
      end if;

      v_external_ref := nullif(trim(v_item->>'external_ref'), '');
      v_type_raw := upper(nullif(trim(v_item->>'type'), ''));
      v_name := nullif(trim(v_item->>'name'), '');
      v_legal_name := nullif(trim(v_item->>'legal_name'), '');
      v_document := nullif(trim(v_item->>'document'), '');
      v_state_registration := nullif(trim(v_item->>'state_registration'), '');
      v_phone := nullif(trim(v_item->>'phone'), '');
      v_whatsapp := nullif(trim(v_item->>'whatsapp'), '');
      v_email := nullif(trim(v_item->>'email'), '');
      v_birth_date_raw := nullif(trim(v_item->>'birth_date'), '');
      v_zip_code := nullif(trim(v_item->>'zip_code'), '');
      v_street := nullif(trim(v_item->>'street'), '');
      v_number := nullif(trim(v_item->>'number'), '');
      v_complement := nullif(trim(v_item->>'complement'), '');
      v_neighborhood := nullif(trim(v_item->>'neighborhood'), '');
      v_city := nullif(trim(v_item->>'city'), '');
      v_state := upper(nullif(trim(v_item->>'state'), ''));
      v_notes := nullif(trim(v_item->>'notes'), '');

      if v_name is null or char_length(v_name) < 3 or char_length(v_name) > 160 then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_NAME',
          'message', 'Nome deve ter entre 3 e 160 caracteres.'
        );
        continue;
      end if;

      if v_type_raw is null or v_type_raw not in ('PERSON', 'COMPANY') then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_TYPE',
          'message', 'Tipo de cliente inválido.'
        );
        continue;
      end if;

      if v_document is not null and char_length(v_document) > 18 then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_DOCUMENT',
          'message', 'Documento excede 18 caracteres.'
        );
        continue;
      end if;

      if (v_phone is not null and char_length(v_phone) > 20)
         or (v_whatsapp is not null and char_length(v_whatsapp) > 20) then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_PHONE',
          'message', 'Telefone ou WhatsApp excede 20 caracteres.'
        );
        continue;
      end if;

      if v_state is not null and v_state !~ '^[A-Z]{2}$' then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_STATE',
          'message', 'UF deve conter 2 letras.'
        );
        continue;
      end if;

      if v_birth_date_raw is not null then
        if v_birth_date_raw !~ '^\d{4}-\d{2}-\d{2}$' then
          v_errors_count := v_errors_count + 1;
          v_row_errors := v_row_errors || jsonb_build_object(
            'row_number', v_row_number,
            'external_ref', v_external_ref,
            'code', 'INVALID_BIRTH_DATE',
            'message', 'Data de nascimento inválida.'
          );
          continue;
        end if;
        v_birth_date := v_birth_date_raw::date;
      end if;

      -- Idempotência prioritária por external_ref antes de checar documento
      if v_external_ref is not null and exists (
        select 1
        from public.customers c
        where c.organization_id = org
          and c.external_ref = v_external_ref
      ) then
        v_already_imported := v_already_imported + 1;
        continue;
      end if;

      -- Se documento já existir na organização (inclusive na lixeira), pular sem falhar o lote
      if v_document is not null and exists (
        select 1
        from public.customers c
        where c.organization_id = org
          and c.document = v_document
      ) then
        v_skipped_document := v_skipped_document + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'DOCUMENT_EXISTS',
          'message', 'Documento já cadastrado na organização.'
        );
        continue;
      end if;

      insert into public.customers (
        organization_id,
        business_unit_id,
        external_ref,
        type,
        name,
        legal_name,
        document,
        state_registration,
        phone,
        whatsapp,
        email,
        birth_date,
        notes,
        created_by,
        updated_by
      )
      values (
        org,
        v_unit_id,
        v_external_ref,
        v_type_raw::public.customer_type,
        v_name,
        v_legal_name,
        v_document,
        v_state_registration,
        v_phone,
        v_whatsapp,
        v_email,
        v_birth_date,
        v_notes,
        actor,
        actor
      )
      on conflict (organization_id, external_ref) where external_ref is not null do nothing
      returning id into v_customer_id;

      if v_customer_id is null then
        v_already_imported := v_already_imported + 1;
        continue;
      end if;

      if coalesce(v_zip_code, v_street, v_number, v_complement, v_neighborhood, v_city, v_state) is not null then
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
          v_zip_code,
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

      v_inserted := v_inserted + 1;
    exception
      when unique_violation then
        v_skipped_document := v_skipped_document + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'DOCUMENT_EXISTS',
          'message', 'Documento já cadastrado na organização.'
        );
      when invalid_datetime_format or datetime_field_overflow then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'INVALID_BIRTH_DATE',
          'message', 'Data de nascimento inválida.'
        );
      when others then
        v_errors_count := v_errors_count + 1;
        v_row_errors := v_row_errors || jsonb_build_object(
          'row_number', v_row_number,
          'external_ref', v_external_ref,
          'code', 'ROW_ERROR',
          'message', 'Não foi possível importar esta linha.'
        );
    end;
  end loop;

  return jsonb_build_object(
    'inserted', v_inserted,
    'already_imported', v_already_imported,
    'skipped_document', v_skipped_document,
    'errors_count', v_errors_count,
    'row_errors', v_row_errors
  );
end $$;

revoke all on function public.import_customers_batch(jsonb, uuid) from public;
grant execute on function public.import_customers_batch(jsonb, uuid) to authenticated;

create or replace function public.record_customer_import_job(
  p_total_rows integer,
  p_valid_rows integer,
  p_invalid_rows integer,
  p_inserted integer,
  p_already_imported integer,
  p_skipped_document integer,
  p_errors jsonb default '[]'::jsonb,
  p_status text default 'COMPLETED',
  p_business_unit_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid;
  v_job_id uuid;
  v_status text;
  v_storage_path text;
  v_safe_errors jsonb := '[]'::jsonb;
begin
  org := public.current_organization_id();
  actor := public.current_profile_id();

  if org is null or actor is null or not public.has_permission('settings.manage') then
    raise exception 'Acesso negado';
  end if;

  if p_business_unit_id is not null and (
    not public.business_unit_belongs_to_current_org(p_business_unit_id)
    or not public.user_has_business_unit_access(p_business_unit_id)
  ) then
    raise exception 'Unidade operacional inválida';
  end if;

  v_status := upper(coalesce(nullif(trim(p_status), ''), 'COMPLETED'));
  if v_status not in ('COMPLETED', 'FAILED') then
    raise exception 'Status de importação inválido';
  end if;

  if p_total_rows < 0 or p_valid_rows < 0 or p_invalid_rows < 0
     or p_inserted < 0 or p_already_imported < 0 or p_skipped_document < 0 then
    raise exception 'Contagens inválidas';
  end if;

  if p_errors is not null and jsonb_typeof(p_errors) = 'array' then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'row_number', case when (e->>'row_number') ~ '^[0-9]+$' then (e->>'row_number')::integer else null end,
          'code', left(coalesce(e->>'code', 'ERROR'), 40),
          'message', left(coalesce(e->>'message', 'Erro de validação'), 160)
        )
      ),
      '[]'::jsonb
    )
    into v_safe_errors
    from (
      select value as e
      from jsonb_array_elements(p_errors)
      limit 100
    ) sub;
  end if;

  v_storage_path := org::text || '/customers/' || to_char(now() at time zone 'UTC', 'YYYYMMDD-HH24MISS') || '-' || gen_random_uuid()::text || '.csv';

  insert into public.import_jobs (
    organization_id,
    entity,
    storage_path,
    status,
    total_rows,
    valid_rows,
    invalid_rows,
    errors,
    created_by,
    finished_at
  )
  values (
    org,
    'CUSTOMERS',
    v_storage_path,
    v_status,
    p_total_rows,
    p_valid_rows,
    p_invalid_rows,
    v_safe_errors,
    actor,
    now()
  )
  returning id into v_job_id;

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
    'CUSTOMERS_IMPORT',
    'import_jobs',
    v_job_id,
    jsonb_build_object(
      'business_unit_id', p_business_unit_id,
      'status', v_status,
      'total_rows', p_total_rows,
      'valid_rows', p_valid_rows,
      'invalid_rows', p_invalid_rows,
      'inserted', p_inserted,
      'already_imported', p_already_imported,
      'skipped_document', p_skipped_document
    )
  );

  return v_job_id;
end $$;

revoke all on function public.record_customer_import_job(integer, integer, integer, integer, integer, integer, jsonb, text, uuid) from public;
grant execute on function public.record_customer_import_job(integer, integer, integer, integer, integer, integer, jsonb, text, uuid) to authenticated;
