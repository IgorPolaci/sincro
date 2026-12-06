# 09 · RELATÓRIO · Tempo em cada etapa

**Objetivo:** mostrar onde o aparelho fica parado (ex.: aguardando peça). **Requer o 08.**

**Ler:** `relatorios/assistencia/layout.tsx`, `reports/*` (do 08), `dashboard-config.ts`, `supabase/migrations/202610060002_service_orders.sql` (history).

## Fazer
1. **Migration** `20261206_09_stage_durations.sql`: função `public.service_order_stage_durations(p_business_unit_id uuid, p_from timestamptz, p_to timestamptz)` **security invoker** retornando por passagem em status: `service_order_id, status_id, status_code, assigned_technician_id, entered_at, left_at (lead(changed_at), null se atual), seconds` (para atuais, `now()-entered_at`). Filtra O.S. da unidade com `entered_at` no período. Use window `lead() over (partition by service_order_id order by changed_at)`.
2. Página `relatorios/assistencia/etapas/page.tsx`:
   - Agrega por grupo do funil (`groupOfStatus`): **média, mediana, P90**, nº de passagens (cálculo em TS puro `summarizeStages`; use percentis simples).
   - Gráfico de barras horizontais (média por etapa) com a etapa **gargalo** destacada; tabela abaixo.
   - Filtro por técnico. Drill-down `?etapa=<grupo>`: 10 O.S. mais lentas na etapa (nº, cliente, tempo, link).
   - KPI: tempo total médio entrada→entregue.
   - CSV `etapas.csv`.
3. Teste puro: `summarizeStages` (média/mediana/P90, lista vazia, passagem em aberto).

**Aceite:** soma dos tempos médios ≈ tempo total médio; etapa "Aguardando peça" visível quando existir.
