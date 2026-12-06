# 01 · FUNDAÇÃO (rodar primeiro)

**Objetivo:** infraestrutura compartilhada: ciclo de vida da O.S., agrupamento de status, WhatsApp, datas e filtros do kanban/lista.

**Ler:** `supabase/migrations/202610060002_service_orders.sql` (só tabelas), `src/features/service-orders/{board-utils,queries}.ts`, `src/app/(dashboard)/ordens-de-servico/page.tsx`, `service-orders-kanban.tsx`, `service-orders-list.tsx`, `src/lib/business-units.ts`.

## Fazer
1. **Migration** `20261206_01_service_order_lifecycle.sql`
   - Índices (se faltarem): `service_order_status_history(to_status_id, changed_at)` e `(service_order_id, to_status_id)`.
   - View `public.service_order_lifecycle` (security_invoker) com 1 linha/O.S.: id, organization_id, business_unit_id, number, customer_id, assigned_technician_id, equipment_name, brand_name, model_name, reported_defect, is_warranty, warranty_reference_id, total, advance_amount, estimated_delivery_at, created_at, cancellation_reason, status_id, status_code, status_name, status_color, is_final, `status_entered_at` (último history com to_status = status atual), `approval_requested_at` (último to AGUARDANDO_APROVACAO), `approved_at` (primeiro to ORCAMENTO_APROVADO ou SERVICO_INICIADO após approval_requested_at), `ready_at` (primeiro to AGUARDANDO_RETIRADA), `delivered_at` (primeiro to FATURADO ou FECHADO), `cancelled_at`. Use `left join lateral` + `filter`. Comente a semântica "primeiro/último".
2. **`dashboard-config.ts`** (`src/features/service-orders/`):
   - `FUNNEL_GROUPS`: Recebido[ORCAMENTO_PENDENTE] · Em análise[EM_ORCAMENTO] · Aguardando aprovação[AGUARDANDO_APROVACAO] · Aguardando peça[AGUARDANDO_PECA] · Em reparo[ORCAMENTO_APROVADO,SERVICO_INICIADO,REABERTO,GARANTIA] · Pronto[AGUARDANDO_RETIRADA] · Entregue[FATURADO,FECHADO]; cada um com `id,label,codes,tone`. Status `CUSTOM_*` → grupo `outros` (só aparece se houver O.S.). CANCELADO/ESTORNADO fora do funil.
   - `groupOfStatus(code)`, `isOpenStatus(code)` (aberta = não FATURADO/FECHADO/CANCELADO/ESTORNADO), `isDeliveredStatus`.
   - Constantes: `STALE_PICKUP_DAYS=[7,15,30]`, `QUOTE_STALE_HOURS=48`, `TECH_OVERLOAD_FACTOR=1.5`, `DEFECT_KEYWORDS` (tela/display, bateria, conector de carga, placa/não liga, software, água/oxidação, câmera, alto-falante/microfone, botões, outros).
3. **`src/lib/whatsapp.ts`**: `normalizeBrPhone(raw)` (só dígitos, remove 0 inicial, prefixa 55, valida 12–13 dígitos, senão null), `buildWhatsAppUrl(phone,text)` (`https://wa.me/<n>?text=`), `contactPhone({whatsapp,phone})` (prioriza whatsapp). **`whatsapp-templates.ts`**: `ready`, `delayed`, `quoteReminder`, `pickupReminder(tone: 'friendly'|'firm'|'final')`, todos aceitam `trackingUrl?` e assinam com `MH_BRAND.name`. Texto curto, cordial, pt-BR.
4. **`dashboard-utils.ts`**: `isLate`, `isDueToday`, `daysBetween`, `hoursBetween`, `ageBucket(days)`, `formatAge`, `startOfDaySP/endOfDaySP`, `monthRangeSP(offset)`. Tudo em America/Sao_Paulo.
5. **Filtros em `/ordens-de-servico`**: params `grupo` (id do funil), `filtro` (`late|due_today|stale_pickup|quote_pending|warranty|pickup_today`), `tecnico` (uuid). Estenda `buildBoardHref`; aplique na lista (`fetchServiceOrdersListPage`) e no kanban (com `grupo`, mostrar só as colunas do grupo; com `filtro/tecnico`, filtrar cards). Mostrar chip "Filtro: … ✕" que limpa.
6. **Testes** (vitest) para `normalizeBrPhone`, `ageBucket`, `isLate`, `isDueToday`, `groupOfStatus`.

**Aceite:** view consulta sem erro sob RLS; links `/ordens-de-servico?view=list&filtro=late` funcionam; testes verdes.
