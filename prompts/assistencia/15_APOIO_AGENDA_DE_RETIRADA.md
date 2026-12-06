# 15 · APOIO · Agenda de retirada

**Objetivo:** cliente combina horário de retirada; home mostra "Retiradas de hoje".

**Ler:** `ordens-de-servico/[id]/page.tsx`, `kanban-card.tsx`, `actions.ts`, `supabase/migrations/202610060003_service_order_operations.sql` (padrão de RPC), `dashboard-queries.ts`.

## Fazer
1. **Migration** `20261206_15_pickup_schedule.sql`: `alter table service_orders add column if not exists pickup_scheduled_at timestamptz`; RPC `schedule_service_order_pickup(p_service_order_id, p_pickup_at, p_note)` (permissão `service_order.update`, valida unidade/org, grava nota interna "Retirada agendada para …" e `audit_logs`; `p_pickup_at null` = desagendar). Recriar `service_order_lifecycle` com `create or replace` **adicionando `pickup_scheduled_at` no fim** das colunas.
2. Server action `scheduleServiceOrderPickup` (zod) + `revalidatePath('/dashboard')`.
3. **Ficha da O.S.**: card "Agendar retirada" (visível em Pronto) com `datetime-local`, atalhos "Hoje 18h" / "Amanhã 10h", botão desagendar e **Enviar confirmação** (WhatsApp, novo template `pickupScheduled`).
4. **Kanban card**: ícone de relógio + hora quando houver agendamento (vermelho se passou e não foi entregue).
5. **Home**: bloco `dashboard/pickups-today.tsx` "Retiradas de hoje" (ordenado por horário; chips Hoje/Amanhã; linha: hora, cliente, aparelho, valor a receber; ações Entregar e Reagendar). Filtro `?filtro=pickup_today` (já previsto no prompt 01: implemente a regra).
6. Teste puro: `classifyPickup`.

**Aceite:** agendar/desagendar funciona; atrasou o horário → destaque; delivery inalterado.
