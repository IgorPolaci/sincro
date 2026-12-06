# 07 · HOME · Carga por técnico

**Objetivo:** ver quantos aparelhos cada técnico tem agora e quantos entregou na semana, destacando sobrecarga.

**Ler:** `dashboard-config.ts` (`TECH_OVERLOAD_FACTOR`), `dashboard-utils.ts`, `board-utils.ts` (`getInitials`), `dashboard-queries.ts`.

## Fazer
1. `fetchTechLoad(supabase, unitId)`: `service_order_lifecycle` das O.S. abertas + entregues no mês (campos mínimos) e `profiles(id,name)` dos técnicos envolvidos (1 query). Cálculo puro `computeTechLoad(rows, profiles, now)`: por técnico → `open`, `late`, `waitingPartOrApproval`, `deliveredWeek` (semana ISO SP), `deliveredMonth`. Linha extra **"Sem técnico"** se houver O.S. abertas sem responsável.
2. `dashboard/tech-load.tsx`: tabela compacta (avatar com iniciais, nome, barra de carga relativa ao maior, números). Selo **"Sobrecarregado"** (amber) se `open > média × TECH_OVERLOAD_FACTOR` e `open ≥ 5`. Atrasadas em red.
3. Clique na linha → `/ordens-de-servico?view=list&tecnico=<id>` (filtro do prompt 01); "Sem técnico" → `tecnico=none` (ajuste o filtro p/ aceitar `none`).
4. Visível a quem tem `service_order.view`; sem nomes de clientes aqui.
5. Plugar na home (coluna lateral ≥lg). `<Suspense>`.
6. Testes puros para `computeTechLoad`.

**Aceite:** soma das abertas por técnico + sem técnico = total de abertas; semana usa fuso SP.
