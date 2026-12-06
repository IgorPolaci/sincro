# 06 · HOME · Prazo médio de conserto (SLA)

**Objetivo:** cards com tempo médio entrada→pronto e % entregue no prazo, comparando com o mês anterior.

**Ler:** `dashboard-utils.ts` (`monthRangeSP`), `dashboard-queries.ts`, `dashboard/page.tsx`.

## Fazer
1. `fetchSla(supabase, unitId)`: 1 query em `service_order_lifecycle` para O.S. com `ready_at` ou `delivered_at` nos últimos 6 meses (campos mínimos). Cálculo em TS puro `computeSla(rows, monthRange)`:
   - **Tempo médio** = média(`ready_at − created_at`) das O.S. com `ready_at` no mês (exibir "2d 4h"); mês anterior idem.
   - **% no prazo** = `delivered_at <= estimated_delivery_at` entre entregues no mês **com prazo**; mês anterior idem.
   - **Sem prazo** = entregues no mês sem `estimated_delivery_at` (aviso âmbar + link para dica "preencha o prazo na abertura da O.S.").
2. `dashboard/sla-cards.tsx`: 2 cards grandes + mini-sparkline SVG (6 meses de % no prazo, sem libs). Delta: tempo menor = verde ▼; % maior = verde ▲ (em pontos percentuais). Sem dado → "—" com texto de ajuda, nunca NaN.
3. Plugar na home em linha com as métricas (substitui nada do que existe; adicionar abaixo das métricas). `<Suspense>`.
4. Testes puros para `computeSla` (mês sem dados, sem prazo, virada de mês, fuso).

**Aceite:** números batem com cálculo manual de 3 O.S. de teste; sem divisão por zero.
