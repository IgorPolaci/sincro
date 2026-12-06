# 16 · APOIO · Acompanhamento público da O.S. (link por WhatsApp)

**Atenção:** `/pedido/[code]` é do delivery (`get_public_order`). Esta é uma rota **nova** só da assistência. Segurança é crítica: acesso por **token aleatório**, sem login, mostrando o mínimo.

**Ler:** `src/lib/supabase/proxy.ts` (rotas públicas), `src/lib/rate-limit.ts`, `src/app/pedido/[code]/page.tsx` (padrão), `whatsapp-templates.ts`, `ordens-de-servico/[id]/page.tsx`, `src/components/brand/mh-logo.tsx`.

## Fazer
1. **Migration** `20261206_16_public_tracking.sql`: coluna `service_orders.public_token text unique not null default encode(gen_random_bytes(16),'hex')` (backfill das existentes). RPC `get_public_service_order(p_token text)` **security definer**, `grant execute to anon, authenticated`, retorna JSON **somente**: nº da O.S., primeiro nome do cliente, equipamento (nome/modelo), status atual (nome) e `step` do funil, `estimated_delivery_at`, `pickup_scheduled_at` (se existir), linha do tempo (nomes de status + data, **sem notas internas, valores, IMEI ou técnico**), nome da unidade. Token inválido → null.
2. Rota pública `src/app/acompanhar/[token]/page.tsx`: tema MH escuro, `MhLogo`, linha do tempo vertical animada (etapas do funil com a atual em destaque vermelho), mensagem amigável por etapa ("Seu aparelho está em reparo"), prazo estimado, botão "Falar com a MH" (WhatsApp da loja via `MH_BRAND.whatsapp`). `robots: noindex,nofollow`. Rate limit por IP+token com `rateLimit()`. Adicionar `/acompanhar/` às rotas públicas do `proxy.ts`. Token inválido → `notFound()`.
3. Helper `trackingUrl(token)` usando `NEXT_PUBLIC_SITE_URL` (fallback `window.location.origin` no client).
4. **Ficha da O.S.**: botões "Copiar link" e "Enviar acompanhamento por WhatsApp". Todos os templates do prompt 01 passam a incluir o link quando disponível. Nas listas da home, incluir `public_token` na view `service_order_lifecycle` (`create or replace`, coluna no fim).
5. Opcional (flag `MH_BRAND.autoNotify=false`): ao mudar status para Pronto, exibir toast com atalho "Avisar cliente".
6. Teste puro: `trackingUrl`, mapeamento `stepFromStatus`.

**Aceite:** token errado nunca revela dado; resposta da RPC não contém campos sensíveis (revise o JSON); página funciona sem login e é responsiva.
