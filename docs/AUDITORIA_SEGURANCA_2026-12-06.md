# Auditoria de segurança · 2026-12-06

Escopo: código do repositório (Next/vinext, Server Actions, rotas API, Edge Function `admin-users`, 40 migrations SQL, config Cloudflare), `npm audit`, histórico git e verificação anônima do deploy `https://sincro.igorpolaci88.workers.dev`.

**Não verificado:** fluxos autenticados (login não foi usado), cabeçalhos HTTP reais (o sandbox bloqueou `curl`; só o corpo foi lido), configurações do painel Supabase (Auth/signup/MFA) e o estado real do banco (grants/policies reais podem divergir das migrations → rode `prompts/seguranca/audit_rls.sql`).

## Resumo

| # | Sev. | Achado | Onde |
|---|------|--------|------|
| S1 | Alta | Policy RLS `using(true)` para `anon` em `checkout_attempts` | `migrations/202611290002…sql:555` |
| S2 | Alta | Rate limit contornável: IP vem do 1º valor de `x-forwarded-for` (controlado pelo cliente) | `lib/rate-limit.ts:8`, `features/auth/actions.ts:56` |
| S3 | Alta | Dependências: `next 16.3.8` (crítico, 4 advisories), `zod <4.6.6` (DoS), transitivas | `package.json` |
| S4 | Alta | Senha fraca aceita (`123456` em uso) e política do Supabase Auth sem endurecimento | Supabase Auth |
| S5 | Média-Alta | `record_auth_event` executável por `anon`: qualquer um forja/inunda auditoria de login de qualquer e-mail | `migrations/202610150001…sql:45` |
| S6 | Média | Open redirect em `/auth/confirm` (`next=//evil.com`) | `app/auth/confirm/route.ts:6` |
| S7 | Média | `user_has_business_unit_access` é fail-open: usuário sem vínculo enxerga todas as unidades | `migrations/202611290002…sql:28-40` |
| S8 | Média | Senha/padrão do aparelho em texto puro (`access_instructions`); `DEVICE_SECRET_KEY` nunca usada | `service_order_access_secrets` |
| S9 | Média | Código público do pedido com 8 hex (32 bits), sem rate limit na página nem na RPC | `get_public_order`, `app/pedido/[code]` |
| S10 | Média | `rate_limit_buckets` cresce sem limpeza (nada agenda `rate_limit_cleanup`); GETs públicos escrevem no banco | `rate-limit.ts`, `acompanhar/[token]` |
| S11 | Média | Checkout público sem CAPTCHA (Turnstile previsto e não usado); limite por telefone escolhido pelo atacante; `recordCheckoutAttempt` sem limite e devolve `error.message` cru | `features/delivery/actions.ts` |
| S12 | Média-Baixa | CSP fraca: `unsafe-inline`/`unsafe-eval`, `connect-src https: wss:`, `img-src https:` | `next.config.ts` |
| S13 | Baixa | `must_change_password` só é imposto por redirect de página, não em actions/API | `(dashboard)/layout.tsx` |
| S14 | Baixa | Autorização inconsistente: guard em `layout` (não reexecuta em navegação client) e actions de delivery sem `can()` (só RLS) | `relatorios/assistencia/layout.tsx`, `delivery/settings-actions.ts` |
| S15 | Baixa | CSV: neutralização de fórmula ignora tab/CR; `/api/health` público consulta o banco | `api/relatorios/vendas.csv`, `api/health` |

## Detalhes e correção

**S1.** A policy `checkout_attempts_policy for all to anon, authenticated using(true) with check(true)` dá leitura/escrita/exclusão total a qualquer portador da chave pública (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` está no bundle do navegador). Vaza `coupon_code` (códigos de cupom válidos), `session_token`, `order_id` entre organizações e permite apagar/forjar métricas. *Correção:* `drop policy`; `revoke all on public.checkout_attempts from anon, authenticated`; manter só a RPC `security definer`; se o painel lê a tabela, policy `select` para `authenticated` com `organization_id = current_organization_id()` e `has_permission('delivery.manage')`.

**S2.** No Cloudflare, `X-Forwarded-For` preserva o que o cliente enviar e anexa o IP real no fim; o código usa o primeiro item, então basta variar o header para ganhar um bucket novo a cada tentativa (login 10/15 min, reset 3/15 min, checkout 8/15 min). *Correção:* usar `cf-connecting-ip`; adicionar bucket por identificador (e-mail) **sem IP**; bucket global por IP para rotas públicas; regra de Rate Limiting no WAF da Cloudflare; Turnstile no login/recuperação/checkout.

**S3.** `npm audit --omit=dev`: 12 vulnerabilidades (1 crítica, 5 altas, 6 moderadas). `next` 16.0.0–16.4.4 (RCE no otimizador de imagens com SVG, RCE em `use cache`, DoS em Server Actions, vazamento entre root params) → corrigido em `next@16.5.0`. Como o deploy roda em vinext/Workers sem o otimizador do Next, a exploração direta é menos provável, mas atualize. `zod <4.6.6`: DoS de memória em coleções grandes (afeta `items` do pedido público). `wrangler/miniflare/ws` são só de build/dev. *Correção:* `next` e `eslint-config-next` ≥ 16.5.0, `zod` ≥ 4.6.6, `npm audit fix` sem `--force`; rodar `verify`, `build:vinext` e o dry-run. **Não aceitar o "fix" que rebaixa `vinext` para 0.2.1.**

**S4.** O login aceita `min(6)` e o projeto Supabase aceitou `123456`. A senha foi compartilhada em texto no chat: **troque agora**. No painel Supabase: tamanho mínimo ≥ 12 com complexidade, proteção contra senhas vazadas (planos que oferecem), **desativar cadastro público** e login anônimo, MFA TOTP para administradores, CAPTCHA (Turnstile) no Auth, expiração de sessão/JWT curta, SMTP próprio, lista de Redirect URLs só com o domínio final.

**S5.** `record_auth_event(text,text,inet,text)` concedida a `anon` com e-mail livre: permite registrar `LOGIN` falso para qualquer usuário real e inundar `audit_logs`. *Correção:* para `LOGIN`/`PASSWORD_CHANGED` usar `auth.uid()` (só `authenticated`, ignorar `p_email`); `LOGIN_FAILED` em tabela própria (`auth_failed_attempts`, e-mail com hash, limitada por rate limit, sem FK com a trilha do usuário).

**S6.** `next.startsWith("/")` aceita `//evil.com` e `/\evil.com`, que `new URL(next, url)` resolve para fora do domínio. *Correção:* allowlist (`/redefinir-senha`, `/alterar-senha`, `/dashboard`) ou validar `url.origin` e rejeitar `//` e `\`.

**S7.** `user_has_business_unit_access` libera tudo quando o usuário não tem linhas em `profile_business_units`. *Correção:* vínculo explícito; migrar usuários antigos atribuindo unidades de forma deliberada; admins por regra explícita; depois fail-closed.

**S8.** Códigos de desbloqueio ficam legíveis no banco/backups e são exibidos sem trilha. *Correção:* criptografia AES-GCM no servidor (chave `DEVICE_SECRET_KEY` + `DEVICE_SECRET_KEY_ID` para rotação) ou Vault; mostrar mascarado com botão "revelar" que grava `audit_logs`; apagar automaticamente na entrega (FATURADO/FECHADO) e após N dias.

**S9–S11.** Subir `public_code` para ≥ 16 caracteres (base32, ~80 bits) nos novos pedidos; devolver apenas o primeiro nome; limitar por IP real; agendar `rate_limit_cleanup` (pg_cron) ou limpar de forma oportunista; Turnstile verificado no servidor no checkout; erros genéricos em `recordCheckoutAttempt`; limites de tamanho nos arrays do zod.

**S12.** Restringir `connect-src`/`img-src` ao próprio domínio + host do Supabase; testar remover `unsafe-eval` no build de produção; avaliar CSP com nonce via `proxy.ts`; adicionar `Cross-Origin-Opener-Policy: same-origin`.

## Pontos positivos verificados
RLS habilitada nas 65 tabelas (análise estática); todo `security definer` define `search_path`; nenhuma chave service-role no app (só na Edge Function); sem segredos no HEAD nem no histórico git (9 commits); `.env*` ignorado; Edge Function valida JWT, admin e permissão; buckets com limite de MIME e pasta por organização; rotas privadas redirecionam para `/login` no deploy; `/acompanhar` expõe o mínimo e usa `noindex`; exportação CSV auditada.

## Camada Cloudflare (recomendado)
Domínio próprio e desativar `workers.dev`; regra de Rate Limiting em `/login`, `/recuperar-senha` e Server Actions; Bot Fight Mode; Turnstile; TLS mínimo 1.2 e "Always HTTPS"; opcionalmente **Cloudflare Access** (grátis até 50 usuários) na frente de tudo exceto `/loja`, `/pedido`, `/acompanhar`; alertas para erro 1102 e picos de 4xx/5xx.
