# 10 · RELATÓRIO · Retorno em garantia

**Objetivo:** taxa de aparelhos que voltam e o motivo; melhor indicador de qualidade. **Requer o 08.**

**Ler:** `reports/*` (do 08), `dashboard-config.ts` (`DEFECT_KEYWORDS`), `serviceOrderSchema` em `src/lib/validations/service-order.ts` (campos `isWarranty`, `warrantyReferenceId`).

## Fazer
1. Página `relatorios/assistencia/garantia/page.tsx`. Dados: `service_order_lifecycle` + `service_order_services` das O.S. originais.
2. **Taxa por coorte** (principal): das O.S. entregues no período, % que têm O.S. filha com `is_warranty=true` e `warranty_reference_id = original`. Mostrar aviso "garantia dura até 90 dias; períodos recentes ainda amadurecem".
3. KPIs: taxa de retorno, retornos no período, **garantias vigentes** (entregues com `warranty_until >= hoje`), tempo médio entrega→retorno.
4. Quebras (tabelas + barras): por **técnico da O.S. original**, por **serviço executado** (`service_order_services.description` da original), por **motivo**: classificar `reported_defect` da O.S. de garantia com `DEFECT_KEYWORDS` (fallback "Outros"; função pura `classifyDefect`).
5. Lista das O.S. de garantia abertas/recentes com link para a original e a filha.
6. CSV `garantia.csv`. Teste puro: `computeWarrantyRate`, `classifyDefect`.

**Aceite:** denominador zero → "—"; técnico exibido é o da original, não o da garantia.
