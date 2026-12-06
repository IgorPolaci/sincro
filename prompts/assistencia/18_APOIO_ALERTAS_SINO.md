# 18 · APOIO · Alertas (sino)

**Objetivo:** sino no header com avisos acionáveis: "5 aparelhos prontos há mais de 7 dias", "3 O.S. vencem hoje", "2 orçamentos sem resposta".

**Ler:** `src/components/layouts/app-header.tsx`, `src/app/(dashboard)/layout.tsx`, `dashboard-config.ts`, `dashboard-queries.ts`, `dashboard-utils.ts`.

## Fazer
1. `fetchAlertSummary(supabase, unitId)`: **1 query** em `service_order_lifecycle` (campos mínimos, só O.S. abertas/prontas) e agregação pura `buildAlerts(rows, now)` → lista ordenada por severidade: `late` (red), `due_today` (amber), `stale_pickup` ≥7d (amber/red ≥30d), `quote_pending` >48h (amber), `awaiting_part_overdue` (O.S. em AGUARDANDO_PECA com prazo < 3 dias), `no_deadline` (info). Cada alerta: `id, severity, count, text (pt-BR), href` (links de filtro do prompt 01, `view=list`).
2. `(dashboard)/layout.tsx`: se unidade = assistência e usuário tem `service_order.view`, calcular alertas (falha → lista vazia, nunca derruba o layout) e passar `alerts` ao `AppHeader`.
3. `app-header.tsx`: ícone `Bell` com **badge** (soma de red+amber, "9+"), popover (padrão do dropdown existente, fecha com Esc/clique fora) com os alertas, cada um clicável. Estado vazio: "Tudo em dia". Mobile: item no menu. Apenas assistência; delivery não muda.
4. Home: faixa fina no topo com o alerta mais grave (dispensável por sessão via `sessionStorage` em try/catch).
5. Marca `ALERT_REFRESH` simples: `router.refresh()` quando a aba volta ao foco (`visibilitychange`), no máx. 1×/min.
6. Teste puro: `buildAlerts` (ordenação, contagens zero omitidas, plural pt-BR).

**Aceite:** sem alertas → sino sem badge; clique leva à lista já filtrada; erro de query não quebra páginas.
