# 14 · RELATÓRIO · Peças em falta (liga compra de peças ao prazo)

**Requer o 08.**

**Ler:** `reports/*`, `service_order_parts`, `inventory` (tem `business_unit_id`), `service_order_lifecycle`, `dashboard-config.ts`.

## Fazer
1. Página `relatorios/assistencia/pecas/page.tsx` (sem filtro de período; estado atual).
2. Demanda = linhas de `service_order_parts` (`removed_at is null`, `inventory_applied=false`) de O.S. **abertas**. Agrupar por `product_id`: demanda total, estoque atual (`inventory.quantity` da unidade), **faltante = max(0, demanda − estoque)**, nº de O.S. travadas, valor das O.S. travadas (`total`, só `canViewRevenue`), **espera mais antiga** (dias em AGUARDANDO_PECA via `status_entered_at`), **prazo mais próximo** (`min(estimated_delivery_at)`).
3. Tabela ordenada por urgência (prazo mais próximo, depois espera). Linha expansível com as O.S. (número, cliente, prazo, link). Selo red se prazo < 3 dias ou já vencido.
4. Alertas: O.S. em AGUARDANDO_PECA **sem peça cadastrada** ("defina a peça") e peças com estoque 0 sem O.S. (ignorar).
5. Botão **Copiar lista de compra** (client, clipboard: "2x Tela iPhone 11 — SKU…") e CSV `pecas.csv`.
6. Teste puro: `computeShortages`.

**Aceite:** peça com estoque suficiente não aparece; faltante respeita a soma de várias O.S.
