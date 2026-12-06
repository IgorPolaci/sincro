# 17 · APOIO · Modo TV da loja

**Objetivo:** tela cheia para a equipe acompanhar funil e atrasos sem abrir o sistema. A TV pode ser vista por clientes → **privacidade**: só nº da O.S. e primeiro nome com inicial (ex.: "Maria S."), sem valores, telefone, IMEI.

**Ler:** `src/lib/auth.ts` (`requireProfile`), `src/lib/business-units.ts`, `dashboard-queries.ts` (`fetchFunnel`, `fetchDeliveriesBoard`, `fetchStalePickups`), `globals.css` (`.theme-mh`), `src/lib/route-access.ts`.

## Fazer
1. Rota `src/app/tv/page.tsx` (fora do grupo `(dashboard)`, sem header/sidebar): exige login (`requireProfile`), unidade selecionada do tipo assistência e permissão `service_order.view`; senão redireciona. Registrar `"/tv": "service_order.view"` em `ROUTE_PERMISSIONS`.
2. Layout 16:9 em `.theme-mh`, fontes grandes (legível a 3 m): topo com `MhLogo` + relógio (client, atualiza por segundo); faixa do **funil** (reusar `bench-funnel`); coluna "Atrasadas" (máx. 8: O.S., nome abreviado, aparelho, atraso); coluna "Prontas para retirada" (contagem + máx. 6 mais antigas); contadores "Entregas hoje / Entregues hoje".
3. Auto-atualização: client `tv-refresher.tsx` com `router.refresh()` a cada 60 s e indicador "atualizado há Xs"; botão **Tela cheia** (Fullscreen API) que some após 3 s de inatividade do mouse; atalho `F`. Anti burn-in: deslocar o conteúdo 1–2 px a cada minuto.
4. Link "Abrir modo TV" no menu do usuário e na home (só assistência).
5. Função pura `maskCustomerName(name)` com teste.

**Aceite:** nenhum dado financeiro/sensível na tela; atualiza sozinho; funciona em 1080p e 4K.
