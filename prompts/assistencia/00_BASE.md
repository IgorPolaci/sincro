# 00 · BASE (cole 1x no início da conversa; os prompts 01–18 assumem isto)

Você é dev sênior do projeto **sincro** (Next.js App Router + TS + Tailwind v4 + Supabase/Postgres 17 com RLS + zod + vitest + lucide-react). Vamos evoluir **apenas a unidade Assistência Técnica** (`business_units.type='TECHNICAL_ASSISTANCE'`). Delivery/loja nunca muda.

## MODELO DE DADOS (já existe)
- `service_orders`: id, organization_id, business_unit_id, number, customer_id, status_id, equipment_name, brand_name, model_name, imei, reported_defect, assigned_technician_id, **estimated_delivery_at (=prazo prometido, nullable)**, is_warranty, warranty_reference_id, warranty_until, service_total, parts_total, discount, total, advance_amount, created_at, cancelled_at, cancellation_reason.
- `service_order_statuses`: id, business_unit_id, code, name, color, position, is_final, active. **Editável pelo usuário.** Códigos padrão: ORCAMENTO_PENDENTE, EM_ORCAMENTO, AGUARDANDO_PECA, AGUARDANDO_APROVACAO, ORCAMENTO_APROVADO, SERVICO_INICIADO, AGUARDANDO_RETIRADA, FATURADO, REABERTO, CANCELADO, ESTORNADO, FECHADO, GARANTIA. Customizados: `CUSTOM_*`.
- `service_order_status_history`: service_order_id, from_status_id, to_status_id, note, changed_by, changed_at.
- `service_order_parts`: service_order_id, product_id, product_name, sku, quantity, unit_price, cost_price_snapshot, total, inventory_applied, removed_at. `service_order_services`: description, quantity, total. `service_order_notes`: note, internal, created_by. `inventory`: product_id, business_unit_id, quantity (sempre filtrar por unidade).
- `customers`: name, phone, whatsapp. `profiles`: id, name, active.
- Não existe coluna "data de entrega": deriva-se do histórico (ver prompt 01).
- Ações existentes: `src/features/service-orders/actions.ts` (`updateServiceOrderStatus`, `addServiceOrderNote`, `billServiceOrder`). Fluxo: …→AGUARDANDO_RETIRADA→FATURADO (via ficha, pagamento)→FECHADO. FATURADO/ESTORNADO não são alvo de drag no kanban.

## REGRAS
- Agrupamentos de status vivem **só** em `src/features/service-orders/dashboard-config.ts` (prompt 01). Nunca hardcode códigos fora dele.
- Tudo escopado por `business_unit_id` da unidade atual (`getBusinessUnitContext`). Respeite RLS e `can()`/permissões de `lib/route-access.ts` (`ROUTE_PERMISSIONS`).
- Valores em R$ só com a mesma regra `canViewRevenue` de `(dashboard)/dashboard/page.tsx` (`finance.view` ou `report.view`).
- SQL: migrations em `supabase/migrations/20261206NNNN_nome.sql`, idempotentes. Views com `with (security_invoker = true)`. RPCs `security definer set search_path=''`, validando `current_organization_id()`, `has_permission()`, `user_has_business_unit_access()`; `revoke all … from public; grant execute … to authenticated`. Não rode `db push`. Depois: `npm run db:types` (se linkado) ou edite `database.types.ts` à mão.
- UI: Server Components; client só p/ interação. Blocos da home em `<Suspense>` com skeleton. 1 query por bloco (sem N+1), limite 8 + "Ver todos". Cores só por token do tema (`text-primary`, red=atrasado, amber=atenção, emerald=ok, cyan=info), nunca hex. pt-BR, fuso America/Sao_Paulo, mobile ≥360px, estado vazio amigável (`components/shared/empty-state.tsx`).
- Componentes novos em `src/features/service-orders/dashboard/`; queries em `dashboard-queries.ts`.
- Testes: só funções puras novas (vitest, `.test.ts` ao lado). Não quebre os existentes.
- Economia: leia só o que o prompt listar; sem refactor, sem dependências novas (gráficos = CSS/SVG). Ao fim: `npx tsc --noEmit`, `npm run lint`, `npx vitest run <seus testes>`. **Resposta final ≤10 linhas** (arquivos + pendências).

## ORDEM
01 → 02…07 (home) → 08…14 (relatórios; 08 cria a base) → 15…18 (apoio). Todos dependem do 01. Visual MH (`.theme-mh`, `MhLogo`) já aplicado; se não, use os tokens existentes.
