# 03 · HOME · Funil da bancada

**Objetivo:** barra horizontal com a quantidade de aparelhos por etapa, destacando o gargalo; clique leva ao kanban já filtrado.

**Ler:** `dashboard-config.ts` (`FUNNEL_GROUPS`), `dashboard-queries.ts`, `dashboard/page.tsx` (ramo assistência), `globals.css` (`.theme-mh`).

## Fazer
1. `fetchFunnel(supabase, unitId)`: 1 query em `service_order_lifecycle` (apenas `status_code,status_entered_at,delivered_at`) → agrega em TS por `groupOfStatus`. Abertas contam todas; **Entregue = últimos 30 dias** (`delivered_at`). Retorna por grupo: `count`, `avgDaysInStage` (média de `now - status_entered_at`).
2. `dashboard/bench-funnel.tsx` (server): 7 segmentos (+ "Outros" só se >0) com largura proporcional (mínimo 8% para legibilidade), contagem grande, nome, "média 2,4d" abaixo. Cores por `tone` do grupo usando tokens. Segmento **gargalo** = etapa intermediária (Em análise…Pronto) com maior `count × avgDays`; ganha selo "Gargalo" e borda `var(--primary)` pulsante (respeitar reduced-motion).
3. Cada segmento é `<Link href="/ordens-de-servico?view=kanban&grupo=<id>">` (filtro do prompt 01).
4. Mobile: segmentos viram lista vertical com mini-barra; desktop: barra única segmentada com setas entre etapas.
5. Plugar abaixo do bloco de entregas (prompt 02) ou, se ainda não existir, logo abaixo do hero. `<Suspense>` + skeleton.
6. Teste puro: `computeFunnel(rows, now)`.

**Aceite:** soma dos grupos = O.S. abertas + entregues 30d; gargalo coerente; clique abre kanban só com as colunas do grupo.
