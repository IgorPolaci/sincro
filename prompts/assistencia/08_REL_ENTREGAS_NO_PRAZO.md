# 08 · RELATÓRIO · Entregas no prazo vs atrasadas (cria a base dos relatórios da assistência)

**Objetivo:** relatório semanal/por técnico de pontualidade **e** infraestrutura compartilhada dos relatórios 08–14.

**Ler:** `src/app/(dashboard)/relatorios/page.tsx` (padrão de filtros/KPIs), `src/app/api/relatorios/vendas.csv/route.ts`, `src/lib/route-access.ts`, `dashboard-config.ts`, `dashboard-utils.ts`.

## Fazer
1. **Base compartilhada** (usada por 09–14):
   - `src/app/(dashboard)/relatorios/assistencia/layout.tsx`: título, **abas** dos 7 relatórios (Pontualidade, Etapas, Garantia, Defeitos e modelos, Orçamentos, Lucro, Peças em falta) e filtros por URL: `from`, `to` (padrão: mês atual, fuso SP), `tecnico`. Bloqueia unidade ≠ assistência (redirect `/dashboard`).
   - `src/features/service-orders/reports/`: `report-filters.tsx` (form GET), `kpi-card.tsx`, `bar-chart.tsx` (barras CSS/SVG, empilhável, sem libs), `report-table.tsx`, `csv.ts` (helper reaproveitando o padrão do CSV de vendas, BOM + `;`).
   - `ROUTE_PERMISSIONS`: `"/relatorios/assistencia": "report.view"` e `"/api/relatorios/assistencia": "report.view"`. Item "Relatórios da assistência" em `ASSISTANCE_MENU` (grupo Gestão) e card de atalho em `/relatorios` quando a unidade é assistência.
2. **Esta página** `relatorios/assistencia/page.tsx` (aba Pontualidade): entregues no período via `service_order_lifecycle` (`delivered_at`).
   - KPIs: % no prazo, atraso médio (dias, só atrasadas), entregues, entregues **sem prazo informado**.
   - Gráfico: barras empilhadas por semana ISO (no prazo = emerald, atrasadas = red).
   - Tabela por técnico: entregues, % no prazo, atraso médio. Lista das 10 maiores atrasadas (link para a O.S.).
   - Também: O.S. **abertas já atrasadas hoje** (card).
   - CSV `/api/relatorios/assistencia/pontualidade.csv`.
3. Teste puro: `computeOnTime(rows, range)`.

**Aceite:** período vazio não quebra; aba ativa destacada em `var(--primary)`; CSV respeita filtros e permissão.
