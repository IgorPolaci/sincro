# 05 · HOME · Orçamentos sem resposta

**Objetivo:** cobrar orçamentos parados em Aguardando aprovação há mais de 48h e permitir aprovar/recusar rápido.

**Ler:** `dashboard-config.ts` (`QUOTE_STALE_HOURS`), `dashboard-utils.ts`, `whatsapp-templates.ts`, `actions.ts` (`updateServiceOrderStatus`, regra de cancelamento exige motivo + permissão `service_order.cancel`), `src/components/ui/{button,badge}.tsx`.

## Fazer
1. `fetchPendingQuotes(supabase, unitId)`: `service_order_lifecycle` com `status_code='AGUARDANDO_APROVACAO'` e `approval_requested_at < now - QUOTE_STALE_HOURS`, + cliente. Ordem: mais antigo primeiro. Limite 8. Total geral e soma de `total` (só `canViewRevenue`).
2. `dashboard/pending-quotes.tsx`: cabeçalho "R$ X parados em N orçamentos"; chips por faixa 48–72h / 3–7d / >7d (→ `?view=list&filtro=quote_pending`); linha: O.S., cliente, aparelho, valor do orçamento, "aguardando há 3d".
3. Ações (client): **Cobrar** (WhatsApp `quoteReminder` com valor + nº O.S.); **Aprovado** → `updateServiceOrderStatus('ORCAMENTO_APROVADO', 'Aprovado pelo cliente (contato direto)')`; **Recusado** → diálogo com motivo obrigatório (select: Preço alto, Sem interesse, Vai comprar outro, Sem resposta, Outro + texto) → `updateServiceOrderStatus('CANCELADO', "Recusa: <motivo>")`. Ocultar "Recusado" sem `service_order.cancel`. O texto do motivo alimenta o relatório 12.
4. `revalidatePath('/dashboard')` já coberto no prompt 02; confirme.
5. Plugar na home ao lado do bloco de parados (grid 2 colunas ≥lg). `<Suspense>` + skeleton.
6. Teste puro: `bucketQuoteAge`.

**Aceite:** só aparecem orçamentos >48h; recusa sem motivo é bloqueada; aprovar move a O.S. e some do bloco.
