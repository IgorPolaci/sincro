# 13 · RELATÓRIO · Lucro por O.S.

**Requer o 08.** Acesso apenas com `canViewRevenue`; sem permissão, redirecionar com `?acesso=negado`.

**Ler:** `reports/*`, `service_order_parts` (`cost_price_snapshot`, `quantity`, `removed_at`), `service_order_services`, `service_order_lifecycle`.

## Fazer
1. Página `relatorios/assistencia/lucro/page.tsx`. Base: O.S. com `delivered_at` no período (FATURADO/FECHADO).
2. Por O.S.: **receita** = `total`; **custo de peças** = Σ(`quantity × cost_price_snapshot`) das peças não removidas; **lucro bruto** = receita − custo; **margem %**. Aviso fixo: "Mão de obra não tem custo cadastrado; margem é sobre peças."
3. KPIs: receita, custo de peças, lucro bruto, margem média, ticket médio.
4. Quebras ordenadas por lucro: por **técnico**, por **serviço** (`service_order_services.description`), por **tipo de equipamento**. Top 10 O.S. mais lucrativas e 10 menos (inclui prejuízo em red, link para a O.S.).
5. Gráfico: lucro por semana (barras). CSV `lucro.csv`.
6. Uma query agregada (view ou RPC invoker `service_order_profit(p_business_unit_id,p_from,p_to)`) em vez de N+1. Teste puro: `computeProfit`.

**Aceite:** O.S. sem peças → custo 0, margem 100%; garantia (total 0) não gera divisão por zero.
