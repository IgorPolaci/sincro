-- One-time reset of test, demonstration, and operational records prior to onboarding real client data.
-- Preserves organizations, business_units, profiles/roles/permissions, service_order_statuses,
-- delivery_settings (resetting sneaker demo fields if present), store_opening_hours, and cash_registers.

do $$
begin
  perform set_config('sincro.inventory_operation', 'allowed', true);
  perform set_config('sincro.service_order_billing', 'allowed', true);

  -- 1. Public store & checkout data
  delete from public.checkout_attempts;
  delete from public.online_order_item_options;
  delete from public.online_order_status_history;
  delete from public.inventory_reservations;
  delete from public.online_order_items;
  delete from public.online_orders;
  delete from public.loyalty_accounts;
  delete from public.coupons;
  delete from public.delivery_zones;
  delete from public.store_closures;

  -- 2. Service orders & dependent details
  delete from public.service_order_checklist;
  delete from public.service_order_documents;
  delete from public.service_order_payments;
  delete from public.service_order_photos;
  delete from public.service_order_access_secrets;
  delete from public.service_order_notes;
  delete from public.service_order_parts;
  delete from public.service_order_services;
  delete from public.service_order_status_history;
  update public.service_orders set warranty_reference_id = null where warranty_reference_id is not null;
  delete from public.service_orders;

  -- 3. Cash movements/sessions, sales, quotes & receivables/payables
  delete from public.cash_movements;
  delete from public.cash_sessions;
  delete from public.payments;
  delete from public.sale_items;
  delete from public.accounts_receivable;
  delete from public.accounts_payable;
  delete from public.sales;
  delete from public.quote_items;
  delete from public.quotes;

  -- 4. E-commerce listings, stock & catalog
  delete from public.ecommerce_product_suggestions;
  delete from public.ecommerce_options;
  delete from public.ecommerce_option_groups;
  delete from public.ecommerce_product_images;
  delete from public.ecommerce_products;
  delete from public.inventory_movements;
  delete from public.inventory;
  delete from public.product_images;
  delete from public.products;
  delete from public.product_categories;
  delete from public.brands;
  delete from public.suppliers;

  -- 5. Customers & technical catalog templates
  delete from public.customer_addresses;
  delete from public.customers;
  delete from public.checklist_template_items;
  delete from public.checklist_templates;
  delete from public.service_catalog;
  delete from public.equipment_models;
  delete from public.equipment_types;

  -- 6. Logs & operational jobs
  delete from public.import_jobs;
  delete from public.backup_logs;
  delete from public.rate_limit_buckets;
  delete from public.audit_logs;

  -- Clean sneaker demo storefront visuals if loaded previously
  update public.delivery_settings
  set
    store_name = 'MH Informática e Celulares',
    description = null,
    banner_path = null,
    accent_color = '#126b50'
  where
    banner_path = '/demo/sneakers/hero.png'
    or coalesce(description, '') ilike '%Tênis%';
end $$;

-- Reset numbering sequences to start clean for real client records
alter sequence if exists public.service_order_number_seq restart with 1;
alter sequence if exists public.sale_number_seq restart with 1;
alter sequence if exists public.quote_number_seq restart with 1;
alter sequence if exists public.online_order_number_seq restart with 1;
