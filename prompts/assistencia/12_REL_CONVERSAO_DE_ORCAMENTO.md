# 12 · RELATÓRIO · Conversão de orçamento

**Objetivo:** quantos orçamentos viram serviço, quantos são recusados e por quê. **Requer o 08.** Motivos vêm do prompt 05 (nota "Recusa: <motivo>").

**Ler:** `reports/*`, `service_order_lifecycle` (`approval_requested_at`, `approved_at`, `cancelled_at`, `cancellation_reason`), `dashboard-config.ts`.

## Fazer
1. Página `relatorios/assistencia/orcamentos/page.tsx`. **Coorte:** O.S. com `approval_requested_at` no período.
2. Desfechos: **Aprovado** (`approved_at` não nulo), **Recusado** (`cancelled_at` após o pedido de aprovação), **Pendente** (nenhum). KPIs: taxa de conversão, taxa de recusa, tempo médio de decisão, ticket médio aprovado vs recusado, **valor perdido** (Σ `total` dos recusados, só `canViewRevenue`).
3. Funil horizontal Enviados → Aprovados / Recusados / Pendentes.
4. **Motivos de recusa:** extrair de `cancellation_reason` (padrão "Recusa: <motivo>"; função pura `parseRefusalReason`, fallback "Não informado"), ranking em barras.
5. Por técnico (conversão %) e por faixa de valor (até 150, 150–400, 400+; constante em config).
6. CSV `orcamentos.csv`. Teste puro: `computeQuoteConversion`, `parseRefusalReason`.

**Aceite:** aprovados + recusados + pendentes = enviados; orçamento reaprovado após reabertura não conta duas vezes.
