# 11 · RELATÓRIO · Ranking de defeitos e modelos (o que manter em estoque)

**Requer o 08.**

**Ler:** `reports/*`, `dashboard-config.ts`, `supabase/migrations/202610060001_business_units_cash.sql` (linhas do `inventory.business_unit_id`), `service_order_parts`.

## Fazer
1. Página `relatorios/assistencia/defeitos/page.tsx` para O.S. criadas no período (excluir CANCELADO).
2. Rankings top 15 (barras + %): **defeitos** (`classifyDefect` do prompt 10; clique abre lista filtrada), **marca/modelo** (normalizar `lower(trim(unaccent))`, agrupar `brand_name + model_name`), **tipo de equipamento**.
3. Cruzamento: para cada um dos 5 modelos mais frequentes, o defeito mais comum.
4. **Peças mais usadas** (`service_order_parts` com `removed_at is null`, soma de `quantity`, por `product_id`): colunas peça/SKU, qtd usada, média semanal, **estoque atual** (`inventory.quantity` da unidade, filtrar por `business_unit_id`), **cobertura em semanas** = estoque / média semanal. Selo "Repor" (red) se cobertura < 2 semanas; "Excesso" (amber) se > 12.
5. CSV `defeitos.csv`. Teste puro: `rankBy`, `coverageWeeks`.

**Aceite:** modelos com grafias diferentes ("Iphone 11", "iPhone 11 ") agrupam juntos; peça sem estoque cadastrado → cobertura 0.
