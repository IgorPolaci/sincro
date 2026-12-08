# 21 — Valores na abertura da O.S. + Catálogo de serviços (Configurações)

> Leia antes: `prompts/assistencia/00_BASE.md` (padrões, segurança, RLS, tokens). Não releia o projeto todo; use apenas os arquivos citados.

## Objetivo
1. Na tela **Nova O.S.** permitir informar **Serviços** e **Peças** já na abertura. **100% opcional**: sem itens, a O.S. abre como hoje.
2. Em **Configurações**, o **admin** cadastra **serviços pré-definidos com valor fixo** (catálogo).
3. O atendente escolhe o serviço do catálogo ao **criar** ou **editar** a O.S. (preenche descrição, valor e garantia, ainda editáveis). Sem catálogo ou sem escolha: digitação manual de descrição e valor, como hoje.

## Fatos do código (não redescubra)
- Tabela `service_catalog` **já existe** (`202610060002_service_orders.sql`): `id, organization_id, name, description, price, estimated_minutes, warranty_days default 90, active, deleted_at, unique(organization_id,name)`. É por organização (sem `business_unit_id`). RLS: select exige `service_order.view`; insert/update exigem `service_catalog.manage`. **Não existe UI/CRUD** dela. Reaproveite; não crie tabela nova.
- Permissão `service_catalog.manage` já existe (`lib/permission-catalog.ts`).
- RPC `add_service_order_service(p_service_order_id, p_description, p_quantity, p_unit_price, p_discount, p_warranty_days, p_service_id)` já aceita `p_service_id` e valida o catálogo; hoje `addServiceOrderService` (`features/service-orders/actions.ts`) passa `null`.
- RPC `add_service_order_part(p_service_order_id, p_product_id, p_quantity, p_unit_price, p_discount)` valida estoque; estoque só baixa no faturamento.
- Última definição de `create_service_order`: `202612050001_unlock_kanban_status_columns.sql` (19 parâmetros, retorna uuid). **NÃO altere essa assinatura.**
- Formulários: `features/service-orders/service-order-form.tsx` (Nova O.S.), `operations-forms.tsx` (`AddServiceForm`, `AddPartForm`). Validações em `lib/validations/service-order.ts`. Edição de itens liberada por `itemChangesAllowed` em `ordens-de-servico/[id]/page.tsx` (bloqueia FATURADO/FECHADO/CANCELADO/ESTORNADO).

## 1. Banco (migration aditiva — `supabase/migrations/<timestamp>_os_itens_na_abertura_e_catalogo.sql`)
Somente mudanças **aditivas e retrocompatíveis**:
- `service_catalog`: `add column if not exists position int not null default 0` (ordenação). Índice parcial `(organization_id, active) where deleted_at is null`. Triggers de `updated_at` se o padrão do projeto usar.
- Constraints novas com `not valid` + `validate` só se os dados atuais passarem (`price >= 0`, `warranty_days between 0 and 3650`, `char_length(name) between 2 and 120`). Antes de validar, rode SELECT de checagem; se houver linhas violando, **pare e pergunte** (ver Gate).
- RPCs de catálogo (`security definer`, `set search_path=''`, exigem `has_permission('service_catalog.manage')`, org via `current_organization_id()`, audit_logs, `revoke all ... from public, anon` e `grant execute ... to authenticated`):
  - `upsert_service_catalog_item(p_id uuid, p_name text, p_description text, p_price numeric, p_warranty_days int, p_estimated_minutes int, p_active boolean, p_position int)` — nome único por org (erro amigável em duplicidade).
  - `archive_service_catalog_item(p_id uuid)` — soft delete (`deleted_at`); itens de O.S. antigas não são afetados (já guardam descrição/valor copiados).
- **Nova RPC** `create_service_order_with_items(...)`: mesmos 19 parâmetros de `create_service_order` + `p_services jsonb default '[]'`, `p_parts jsonb default '[]'`. Em **uma transação**: chama `create_service_order(...)`, depois para cada item chama `add_service_order_service` / `add_service_order_part` (reaproveita validações, estoque, totais e audit). Limites: máx. 30 serviços e 30 peças; arrays vazios = comportamento idêntico ao atual. Qualquer erro reverte tudo (sem O.S. órfã). Não conceda a `anon`.
- Preço do serviço do catálogo: se `p_service_id` informado e o preço enviado diferir do catálogo, **aceite** (atendente pode ajustar), mas registre `service_id` para rastreio. Totais sempre recalculados no servidor.
- Rode `npm run db:types` após a migration.

## 2. Configurações → "Serviços e valores"
- Nova rota `app/(dashboard)/configuracoes/servicos/page.tsx` + card/link em `/configuracoes` (siga o layout/estilo MH existente).
- Acesso: `requireAccess('service_catalog.manage')`; registrar em `ROUTE_PERMISSIONS` (`lib/route-access.ts`). Quem não tem a permissão não vê o link nem acessa a rota. Papel ADMIN já deve ter por padrão; não conceda a outros papéis.
- UI: lista (nome, valor R$, garantia em dias, tempo estimado, status ativo/inativo), busca, criar/editar em modal ou drawer, ativar/desativar, arquivar com confirmação, reordenar (campo posição simples). Estado vazio com texto explicativo ("Sem serviços cadastrados — o atendente continuará digitando manualmente").
- Server actions em `features/service-orders/catalog-actions.ts` (ou similar) com zod (nome 2–120, descrição ≤500, preço ≥0 com 2 casas, garantia 0–3650, minutos 0–1440), chamando só as RPCs acima. Mensagens de erro em pt-BR, sem vazar detalhes de banco.
- Moeda: use os helpers de formatação já existentes.

## 3. Nova O.S. — Serviços e Peças opcionais
Em `service-order-form.tsx` adicione, após "Condição de entrada", duas seções **recolhíveis e vazias por padrão** ("Adicionar serviços (opcional)", "Adicionar peças (opcional)"):
- **Serviços**: linhas dinâmicas (adicionar/remover). Cada linha: seletor "Serviço do catálogo" (busca; só ativos) **ou** "Outro (digitar)"; descrição, quantidade, valor unitário, desconto, garantia (dias). Ao escolher do catálogo, preenche descrição/valor/garantia (todos editáveis). Se o catálogo estiver vazio, mostrar só entrada manual.
- **Peças**: linhas com seletor de produto (mesma lista de `AddPartForm`: `sku · nome · saldo`), quantidade, valor (padrão = preço de venda), desconto. Mostrar aviso quando saldo < quantidade.
- Rodapé com **resumo ao vivo**: subtotal serviços, subtotal peças, total (apenas visual; o servidor recalcula).
- Linhas totalmente em branco são **ignoradas** (não bloqueiam envio). Linha parcialmente preenchida mostra erro de campo.
- Enviar itens como campos serializados (ex.: JSON em hidden `servicesJson`/`partsJson`) validados no servidor com zod (reuse `serviceOrderServiceSchema`/`serviceOrderPartSchema` sem `serviceOrderId`, `.max(30)`).
- `createServiceOrder`: se não houver itens → chamar `create_service_order` como hoje (caminho atual intacto); se houver → `create_service_order_with_items`. Mantém `redirect` para a O.S.
- Carregar catálogo ativo e produtos na `page.tsx` de nova O.S. (queries enxutas, só colunas necessárias).
- Garantia (`isWarranty`): permitir itens normalmente; não impor regra nova.

## 4. Editar O.S. depois
- `AddServiceForm`: acrescentar seletor "Serviço do catálogo" (opcional) acima dos campos; ao escolher, preenche descrição/valor/garantia; manual continua funcionando. Passar `serviceId` para `addServiceOrderService` → `p_service_id`. Passar catálogo como prop em `ordens-de-servico/[id]/page.tsx`.
- Regras de bloqueio por status (`itemChangesAllowed`) permanecem inalteradas.

## 5. Segurança (conforme 00_BASE e auditoria)
Nada para `anon`; `search_path=''`; permissão checada no servidor **e** no banco; org sempre via `current_organization_id()`; zod com limites; sem `console.log` de dados; audit_logs em criação/edição/arquivamento do catálogo; valores nunca confiados do cliente.

## 6. Testes
- Unit: schemas zod (linha vazia ignorada, limites, preço negativo).
- Se houver infra de teste SQL/RLS: usuário sem `service_catalog.manage` não escreve no catálogo; atendente lê só ativos da própria org; `create_service_order_with_items` com item inválido não cria O.S.
- Rodar `npm run lint`, `typecheck`, `test`, `build:vinext` (ou equivalentes do projeto) — tudo verde.

## 7. GATE DE PRODUÇÃO (obrigatório, nesta ordem)
**Regra:** nada que possa afetar produção segue sem **aprovação explícita do Igor**.

**Passo A — Pré-verificação (somente leitura, antes de aplicar qualquer coisa):**
1. `supabase migration list --remote` → confirmar que só a nova migration está pendente e o histórico local = remoto.
2. Conferir que a migration contém **apenas**: `add column ... default`, `create index if not exists`, `create or replace function` de funções **novas**, grants. **Nenhum** `drop`, `alter column type`, `rename`, `delete`, `truncate`, `update` em massa, mudança de assinatura/corpo de função existente, mudança de policy RLS existente.
3. Se for adicionar constraints, consultar o remoto antes (`select count(*) ... where price < 0 ...`) para provar que nenhuma linha atual viola.
4. Confirmar que `create_service_order`, `add_service_order_service/part`, `recalculate_service_order_totals` **não** foram modificadas.
5. Confirmar que o código novo é retrocompatível: o app antigo em produção continua funcionando com o banco migrado (a coluna/RPCs novas são ignoradas por ele).

**Passo B — Decisão:**
- Se **todos** os itens acima passarem (mudança puramente aditiva): pode seguir sozinho.
- Se **qualquer** item indicar possível impacto em produção (ex.: constraint que falha com dados atuais, lock longo em tabela grande, alteração de função/policy existente, dados que precisem ser migrados, risco de quebrar O.S./faturamento em andamento): **PARE**, descreva o risco, o que seria afetado e a alternativa mais segura, e **aguarde aprovação do Igor**. Não aplique nem faça deploy até receber um "aprovado".

**Passo C — Execução (só após A/B ok):**
1. Aplicar a migration: `supabase db push` (remoto) e re-listar com `migration list --remote` para confirmar. Rodar `npm run db:types` e commitar os tipos.
2. Smoke pós-migration no remoto: `select` nas novas RPCs com usuário sem permissão deve negar; contagem de `service_orders` e `service_catalog` inalterada.
3. Só então commit e push para `main` (dispara o deploy no Cloudflare). Migration **antes** do código, nunca o contrário.
4. Após o deploy, validar: abrir Nova O.S. sem itens (caminho antigo), abrir com itens, e ver `/configuracoes/servicos` como admin. Se algo falhar, **não** tente corrigir em produção às cegas: reporte e proponha rollback (a migration é aditiva, então reverter código basta).

## Entrega
Responda curto: arquivos alterados/criados, resultado do Passo A (checklist), se houve necessidade de aprovação, e o resultado do deploy. Sem recapitular o código.
