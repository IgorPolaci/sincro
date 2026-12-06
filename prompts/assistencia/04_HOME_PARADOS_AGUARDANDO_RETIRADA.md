# 04 · HOME · Aparelhos parados aguardando retirada

**Objetivo:** mostrar dinheiro e espaço parados (pronto e não retirado), envelhecimento 7/15/30 dias e cobrança em 1 clique; base para política de abandono.

**Ler:** `dashboard-config.ts`, `dashboard-utils.ts`, `whatsapp-templates.ts`, `actions.ts` (`addServiceOrderNote` — assinatura), `src/lib/brand.ts`, `src/lib/route-access.ts`, `src/app/api/relatorios/vendas.csv/route.ts` (padrão de CSV).

## Fazer
1. `fetchStalePickups(supabase, unitId)`: O.S. em `AGUARDANDO_RETIRADA` via `service_order_lifecycle` (`ready_at`), com cliente e **última nota** que comece com "Cobrança de retirada" (1 query extra agregada em `service_order_notes`, sem N+1). Retorna totais por faixa (`ageBucket`: 0–6, 7–14, 15–29, 30+), `valorAReceber = Σ(total − advance_amount)` (só com `canViewRevenue`) e as 8 mais antigas.
2. `dashboard/stale-pickups.tsx`: cabeçalho "N aparelhos · R$ X a receber"; 4 chips por faixa (emerald/amber/orange/red) clicáveis → `?view=list&filtro=stale_pickup`; lista: O.S., cliente, aparelho, "parado há Nd", valor, "último contato há Xd".
3. Ações: **Cobrar** (WhatsApp, tom por faixa: <15 friendly, 15–29 firm, ≥30 final; `final` cita `MH_BRAND.abandonPolicy`) e **Registrar contato** (chama `addServiceOrderNote` com "Cobrança de retirada enviada via WhatsApp"; atualiza o "último contato").
4. `MH_BRAND.abandonPolicy`: string editável (default: "Aparelhos não retirados em até 90 dias podem ser destinados conforme o termo de serviço assinado.") + `abandonPolicyDays=90`. Comentar no código: **validar texto com advogado**.
5. Exportação: `/api/assistencia/retiradas.csv` (O.S., cliente, telefone, aparelho, pronto em, dias parado, valor) protegida por `report.view`; adicionar ao `ROUTE_PERMISSIONS`. Botão "Exportar lista" no bloco.
6. Teste puro: `bucketStalePickups(rows, now)`.

**Aceite:** faixas somam o total; cobrança registra nota; CSV baixa só para quem tem `report.view`.
