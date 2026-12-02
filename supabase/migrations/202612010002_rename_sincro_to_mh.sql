-- Rename legacy "Sincro" branding across organizations, business units, and delivery settings to MH Informática e Celulares.

update public.organizations
set
  name = 'MH Informática e Celulares',
  legal_name = case
    when legal_name ~* 'sincro' then 'MH Informática e Celulares'
    else legal_name
  end
where
  name is null
  or trim(name) = ''
  or name ~* 'sincro'
  or name = 'Assistência Técnica';

update public.business_units
set name = 'MH Informática e Celulares'
where
  (
    type = 'TECHNICAL_ASSISTANCE'
    and (name ~* 'sincro' or name = 'Assistência Técnica')
  )
  or (
    type = 'STORE_DELIVERY'
    and name ~* 'sincro'
  );

update public.delivery_settings
set store_name = 'MH Informática e Celulares'
where
  store_name is null
  or trim(store_name) = ''
  or store_name ~* 'sincro'
  or store_name in ('Assistência Técnica', 'Loja e Delivery');

create or replace function public.provision_default_business_units()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.business_units(organization_id, type, code, name) values
    (new.id, 'TECHNICAL_ASSISTANCE', 'ASSISTENCIA', 'MH Informática e Celulares'),
    (new.id, 'STORE_DELIVERY', 'LOJA', 'Loja e Delivery');
  insert into public.cash_registers(organization_id, business_unit_id, name)
  select new.id, id, 'Caixa principal' from public.business_units where organization_id = new.id;
  return new;
end;
$$;
