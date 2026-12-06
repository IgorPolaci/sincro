# 02 · HOME · Entregas de hoje e atrasadas

**Objetivo:** bloco mais importante da home da assistência: o que entregar hoje e o que já está atrasado, com ação direta.

**Ler:** `src/app/(dashboard)/dashboard/page.tsx` (ramo `!deliveryMode`), `dashboard-config.ts`, `dashboard-utils.ts`, `src/lib/whatsapp.ts`, `whatsapp-templates.ts`, `actions.ts` (`updateServiceOrderStatus`), `ordens-de-servico/[id]/page.tsx` (só p/ achar a seção de faturamento).

## Fazer
1. `dashboard-queries.ts` → `fetchDeliveriesBoard(supabase, unitId)`: 1 query em `service_order_lifecycle` + `customers(name,phone,whatsapp)` das O.S. **abertas** com `estimated_delivery_at <= endOfDaySP()`, mais contagem de abertas **sem prazo**. Ordem: atrasadas (mais antigas primeiro) → hoje (por hora). Limite 8.
2. `dashboard/delivery-board.tsx` (server): cabeçalho com chips "N atrasadas · N hoje · N sem prazo" (clicáveis → `?view=list&filtro=late|due_today`). Cada linha: nº O.S., cliente, aparelho (equipment_name + model), prazo relativo ("atrasada há 2d" em red / "hoje 15h" em amber), badge de status (cor do status), iniciais do técnico.
3. Ações por linha (client `delivery-row-actions.tsx`):
   - **WhatsApp**: status Pronto → template `ready`; demais → `delayed`. Desabilitado com tooltip "Cliente sem telefone" se `contactPhone` nulo. Abre `buildWhatsAppUrl` em nova aba.
   - **Entregar**: se `AGUARDANDO_RETIRADA` e restante a pagar > 0 → link para `/ordens-de-servico/[id]#faturamento` (crie o `id="faturamento"` na seção se faltar). Se `is_warranty` ou restante = 0 → confirmação + `updateServiceOrderStatus({statusCode:'FECHADO', note:'Entregue ao cliente'})`. Outros status: botão oculto.
4. Em `updateServiceOrderStatus` e `changeServiceOrderStatus` adicionar `revalidatePath('/dashboard')`.
5. Plugar no ramo assistência da home, logo abaixo do hero, dentro de `<Suspense>` + skeleton. Estado vazio: "Nenhuma entrega pendente hoje 🎉" (sem emoji se o projeto não usa; use ícone).
6. Teste puro: `classifyDelivery(order, now)` → `late|today|none`.

**Aceite:** atrasadas no topo em vermelho; WhatsApp abre com texto correto; Entregar respeita fluxo de faturamento; delivery inalterado.
