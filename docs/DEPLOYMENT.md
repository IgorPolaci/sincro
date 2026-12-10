# Deploy

Ambientes separados: `development`, `staging` e `production`. A camada de dados, Auth, Storage e RLS permanece integralmente no Supabase. A aplicação Next.js 16.3.8 pode ser publicada em um **piloto de custo zero no Cloudflare Workers Free** (via `vinext` + Wrangler em `workers.dev`) ou na Vercel. Aplique migrations primeiro em staging, execute testes RLS e smoke tests, então promova a mesma versão para produção. Node.js 24 LTS é obrigatório.

Variáveis estão documentadas em `.env.example`. Configure secrets diretamente nos provedores e nunca os grave no Git.

---

## Piloto de Custo Zero: Cloudflare Workers Free + Supabase Free (`workers.dev`)

### 1. Arquitetura e Limites do Plano Gratuito

- **Cloudflare Workers Free**:
  - Subdomínio gratuito: `https://sincro.<seu-subdominio>.workers.dev` (`workers_dev: true` em `wrangler.jsonc`).
  - Limite de requisições: 100.000 requisições/dia (UTC). Assets estáticos servidos pelo binding `ASSETS` (`dist/client`) são gratuitos e não consomem CPU do Worker.
  - Limite de CPU por requisição: **10 ms de tempo de CPU** (não inclui tempo de espera de rede / I/O aguardando respostas do Supabase REST, Auth ou Storage).
  - Limite de tamanho do bundle: 3 MB após compressão gzip (o bundle atual do Sincro compilado pelo `vinext` possui ~2.493 KiB brutos / **~674 KiB gzip**, ocupando ~22% do limite gratuito).
  - Recursos pagos da Cloudflare (**não utilizados** neste piloto): Cloudflare Images, R2, Durable Objects, D1, Hyperdrive e KV.
- **Supabase Free**:
  - PostgreSQL com RLS e funções RPC transacionais, Supabase Auth, Edge Functions (`admin-users` para gestão de usuários no Auth com `verify_jwt = true`) e Supabase Storage (`storefront-assets` público e `service-order-photos` privado com URLs assinadas).
  - Nenhuma chave `SUPABASE_SERVICE_ROLE_KEY` é usada pela aplicação web ou pelo Worker (ela permanece exclusivamente no ambiente de Edge Functions do Supabase).

### 2. Compatibilidade Next.js 16.3.8 + `vinext`

A verificação com `npx vinext check` atesta **96% de compatibilidade (23 itens suportados, 2 parciais, 0 erros)**:
- **Totalmente suportados**: App Router (`src/app/` com 42 páginas, 2 layouts, 3 Route Handlers, 4 loading boundaries, 4 error boundaries, `not-found`), `src/proxy.ts` (Next.js 16), `next/headers`, `next/navigation`, `next/server`, `next/cache`, `next/link`, `next/image`, `server-only`, `headers()` e `experimental.serverActions.bodySizeLimit` (`8mb`).
- **Suporte parcial sem impacto no piloto**:
  - `images`: servido sem o otimizador pago Cloudflare Images; imagens da loja usam URLs públicas do Supabase Storage e fotos privadas de O.S. usam `<Image unoptimized>` com URLs assinadas temporárias do Supabase Storage.
  - `turbopack`: específico da CLI do Next.js; o `vinext` compila com Vite/Rolldown e `@tailwindcss/postcss`.

### 3. Variáveis de Build vs. Variáveis de Runtime

Como `NEXT_PUBLIC_*` também é embutida no bundle do navegador durante o build (`npm run build:vinext`), e lida no servidor pelo Worker em runtime (`process.env`), configure as variáveis nos dois momentos:

| Variável | Escopo | Build (`vite build`) | Runtime (Worker Secret/Var) | Descrição |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Público + SSR | **Obrigatória** (`.env.production.local` ou ambiente de CI/build) | **Obrigatória** (`wrangler secret put` ou Dashboard) | URL HTTPS do projeto Supabase (`https://<project-ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Público + SSR | **Obrigatória** | **Obrigatória** | Chave pública `anon` / `publishable` do Supabase (nunca `service_role`). |
| `APP_URL` | Apenas Servidor | Recomendada | **Obrigatória** | URL pública final do Worker: `https://sincro.<seu-subdominio>.workers.dev` (usada em links de e-mail como recuperação de senha). |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Build + Servidor | **Obrigatória** | **Obrigatória** | Chave AES base64 de 32 bytes (`openssl rand -base64 32`) idêntica no build e no runtime para manter IDs e payloads de Server Actions estáveis entre deploys. |

#### Desenvolvimento e Teste Local no Runtime do Workers (`workerd`)

Para rodar localmente no runtime do Workers (`npm run start:vinext`):
1. Defina as variáveis em `.env.local` (usado no build pelo `vinext`) e em `.dev.vars` (lido pelo Wrangler no `workerd` local; ignorado pelo Git):
   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<sua-chave-anon-publishable>
   APP_URL=http://127.0.0.1:8787
   NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=<chave-base64-32-bytes>
   ```
2. Compile e inicie o Worker local:
   ```bash
   npm run build:vinext
   npm run start:vinext
   ```
   O Wrangler iniciará o `workerd` local em `http://127.0.0.1:8787`.

### 4. Passo a Passo para Publicar em `workers.dev`

1. **Autenticar no Wrangler** (apenas na primeira vez):
   ```bash
   npx wrangler login
   ```
2. **Garantir o subdomínio `workers.dev`** na conta Cloudflare (Workers & Pages → Overview → configurar subdomínio, caso ainda não exista).
3. **Aplicar as migrations e publicar a Edge Function no projeto Supabase**:
   ```bash
   npx supabase link --project-ref <project-ref>
   npx supabase db push --remote
   npx supabase migration list --remote
   npx supabase functions deploy admin-users
   ```
   *(As variáveis `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já são injetadas automaticamente no runtime da Edge Function pelo Supabase — nunca as configure no Next.js, no `.env` do app nem nos secrets do Cloudflare Worker.)*
4. **Gerar o build de produção para Workers** com as variáveis públicas de produção definidas no ambiente (ou em `.env.production.local`, nunca commitado):
   ```bash
   npm run build:vinext
   ```
5. **Publicar o Worker em `workers.dev`**:
   ```bash
   npm run deploy:vinext
   ```
   *(Ou executar `npx wrangler deploy --config dist/server/wrangler.json`).*
6. **Configurar os Secrets de runtime no Cloudflare Worker**:
   ```bash
   npx wrangler secret put NEXT_PUBLIC_SUPABASE_URL --name sincro
   npx wrangler secret put NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY --name sincro
   npx wrangler secret put APP_URL --name sincro
   npx wrangler secret put NEXT_SERVER_ACTIONS_ENCRYPTION_KEY --name sincro
   ```

### 5. Ajuste de URLs no Supabase Auth

No painel do Supabase (**Authentication → URL Configuration**), atualize:

- **Site URL**:
  ```text
  https://sincro.<seu-subdominio>.workers.dev
  ```
- **Redirect URLs** (adicione as URLs do piloto e mantenha o ambiente local para desenvolvimento):
  ```text
  https://sincro.<seu-subdominio>.workers.dev/**
  https://sincro.<seu-subdominio>.workers.dev/auth/confirm
  http://localhost:3000/**
  http://127.0.0.1:3000/**
  http://127.0.0.1:8787/**
  ```

Isso garante que o fluxo PKCE/OTP em `/auth/confirm?next=/redefinir-senha` funcione tanto em `workers.dev` quanto localmente.

### 6. Como Medir Tempo de CPU e Latência nas Rotas Críticas

O plano **Workers Free** impõe um teto de **10 ms de CPU** por invocação (tempo de processamento JS puro, descontado o tempo de rede aguardando o Supabase).

#### Rotas críticas para monitorar
1. `GET /api/health` (baseline de inicialização do cliente SSR + RPC leve)
2. `GET /login` e `POST /login` (Server Action de login SSR + `rateLimit` SHA-256 + `signInWithPassword` + `recordAuthEvent`)
3. `GET /dashboard` (proxy de sessão + `requireProfile` + `getBusinessUnitContext` + 7 queries paralelas)
4. `GET /loja/[slug]` e `POST /loja/[slug]` (`get_public_catalog` + Server Action `createPublicOrder` com validação Zod + rate limit + RPC transacional)
5. `GET /ordens-de-servico/[id]` (consultas paralelas da O.S. + `storage.from("service-order-photos").createSignedUrls`)
6. `GET /api/relatorios/vendas.csv` (formatação CSV em memória + auditoria `record_report_export`)

#### Medição em produção (`workers.dev`)
1. **Via CLI (`wrangler tail`) em tempo real**:
   ```bash
   npx wrangler tail sincro --format=pretty
   ```
   Ou em JSON para extrair `cpuTime` / `wallTime` de cada rota:
   ```bash
   npx wrangler tail sincro --format=json
   ```
   Em cada evento emitido pelo runtime da Cloudflare, verifique os campos `cpuTime` (em milissegundos; deve permanecer `< 10` ms, idealmente `< 5` ms) e `outcome` (`"ok"` vs `"exceededCpu"`).
2. **Via Painel da Cloudflare**:
   - Acesse **Workers & Pages → sincro → Metrics**.
   - Inspecione **CPU Time per execution** (percentis P50, P99 e P99.9) e **Errors** (verificando ausência de erro `1102 - Worker exceeded CPU time limit`).

#### Medição no runtime local (`workerd`)
Durante `npm run start:vinext`, o Wrangler expõe a API local de observabilidade do `workerd`:
```bash
curl -X POST http://127.0.0.1:8787/cdn-cgi/local/explorer/api/local/observability/query \
  -H "Content-Type: application/json" \
  -d '{"sql":"SELECT name, outcome, duration_ms FROM spans WHERE parent_id IS NULL ORDER BY start_time DESC LIMIT 20"}'
```

---

## Domínios Públicos (MH e Connect Pood) e Painel (`app.mhcelulares.com.br`)

### 1. Arquitetura em Produção (1 Worker, 3 Superfícies, 6 Hosts)

Um único Worker Cloudflare (`name: "sincro"`) atende todas as origens, isolando rotas, links, cookies e cache (`Vary: Host`) por hostname recebido:

| Host | Papel / Superfície | Comportamento |
| --- | --- | --- |
| `connectpood.com.br` | Vitrine pública Loja/Delivery | Raiz `/` serve internamente `/loja/<STORE_CATALOG_SLUG>` mantendo `connectpood.com.br/` no navegador. Permite `/pedido/[code]` (somente da loja vinculada). Bloqueia catálogos alheios e rotas do painel/MH com `404`. |
| `www.connectpood.com.br` | Redirecionamento canônico | Redireciona (`308`) para `https://connectpood.com.br` preservando caminho e query. |
| `mhcelulares.com.br` | Portal público Assistência MH | Raiz `/` exibe consulta por código ou link colado e abre `/acompanhar/[token]`. Bloqueia painel e loja com `404`. |
| `www.mhcelulares.com.br` | Redirecionamento canônico | Redireciona (`308`) para `https://mhcelulares.com.br` preservando caminho e query. |
| `app.mhcelulares.com.br` | Painel administrativo e Auth | `/` direciona para `/login`, `/selecionar-negocio` ou `/dashboard`. Centraliza login, recuperação de senha e `/auth/confirm`. |
| `app.connectpood.com.br` | Painel administrativo do Delivery | Mesmos dados de sessão após handoff de uso único; navegação operacional permanece neste host. Login e seleção central redirecionam para `app.mhcelulares.com.br`. |

### 2. Como Descobrir o `catalog_slug` Real no Supabase (Nunca Deduzir pelo Domínio)

Antes de configurar `STORE_CATALOG_SLUG`, consulte diretamente o banco de produção via Supabase SQL Editor:

```sql
select
  o.id as organization_id,
  o.name as organization_name,
  o.catalog_slug,
  bu.id as business_unit_id,
  bu.name as unit_name,
  bu.type,
  bu.active
from public.organizations o
join public.business_units bu
  on bu.organization_id = o.id
where bu.type = 'STORE_DELIVERY'
  and o.active = true
  and bu.active = true;
```

Anote os valores exatos retornados:
- `catalog_slug` → `STORE_CATALOG_SLUG`
- `organization_id` → `STORE_ORGANIZATION_ID` (verificação estrita via `verify_public_store_binding`)
- `business_unit_id` → `STORE_BUSINESS_UNIT_ID` (verificação estrita via `verify_public_store_binding`)

### 3. Variáveis de Ambiente (Build vs. Runtime)

| Variável | Build (`npm run build:vinext`) | Runtime (Worker) | Valor de Produção | Finalidade |
| --- | --- | --- | --- | --- |
| `APP_URL` | Recomendada | **Obrigatória** | `https://app.mhcelulares.com.br` | Origem do painel; usada em `redirectTo` de recuperação de senha. |
| `DELIVERY_APP_URL` | Recomendada | **Obrigatória** | `https://app.connectpood.com.br` | Origem administrativa exclusiva do Delivery. |
| `NEXT_PUBLIC_DELIVERY_APP_URL` | **Obrigatória** | Recomendada | `https://app.connectpood.com.br` | Origem do painel Delivery em links client-side. |
| `NEXT_PUBLIC_APP_URL` | Opcional | Opcional | `https://app.mhcelulares.com.br` | Espelho client opcional da origem do painel. |
| `MH_PUBLIC_URL` | Opcional | **Obrigatória** | `https://mhcelulares.com.br` | Identificação do host público MH no servidor/proxy. |
| `NEXT_PUBLIC_MH_SITE_URL` | **Obrigatória** | **Obrigatória** | `https://mhcelulares.com.br` | Garante que links copiados e WhatsApp gerados no painel usem sempre `https://mhcelulares.com.br/acompanhar/<token>`. |
| `NEXT_PUBLIC_SITE_URL` | Compatibilidade | Compatibilidade | `https://mhcelulares.com.br` | Fallback legado mantido em paralelo. |
| `STORE_PUBLIC_URL` | Opcional | **Obrigatória** | `https://connectpood.com.br` | Origem canônica da vitrine em redirects e atalhos server. |
| `NEXT_PUBLIC_STORE_URL` | **Obrigatória** | **Obrigatória** | `https://connectpood.com.br` | Atualiza `"Abrir site da loja"`, `"Abrir loja"`, `"Ver catálogo"` e links de pedido no painel. |
| `STORE_CATALOG_SLUG` | Não necessária | **Obrigatória** | `<valor de organizations.catalog_slug>` | Slug real da vitrine Connect Pood (nunca deduzido do domínio). |
| `STORE_ORGANIZATION_ID` | Não necessária | Recomendada | `<uuid de organizations.id>` | Bloqueia discrepância de organização no servidor. |
| `STORE_BUSINESS_UNIT_ID` | Não necessária | Recomendada | `<uuid de business_units.id>` | Bloqueia discrepância de unidade `STORE_DELIVERY`. |
| `ALLOWED_LEGACY_HOSTS` | Não necessária | Transição | `sincro.<subdominio>.workers.dev` | Permite acesso legado em `workers.dev` durante a janela de transição (`localhost` e `127.0.0.1` são sempre permitidos em dev). |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | **Obrigatória** | **Obrigatória** | `<mesma chave base64 32 bytes>` | Mantém Server Actions válidas entre builds. |

> **Atenção**: Sempre que alterar `NEXT_PUBLIC_*`, gere novo build (`npm run build:vinext`) antes do `wrangler deploy`, pois Vite embute variáveis `NEXT_PUBLIC_*` no bundle do cliente em tempo de build.

### 4. Configuração do Supabase Auth

Em **Authentication → URL Configuration**:

- **Site URL**:
  ```text
  https://app.mhcelulares.com.br
  ```
- **Redirect URLs**:
  ```text
  https://app.mhcelulares.com.br/auth/confirm
  https://app.mhcelulares.com.br/redefinir-senha
  https://app.mhcelulares.com.br/**
  http://localhost:3000/auth/confirm
  http://127.0.0.1:8787/auth/confirm
  ```
  *(Durante a transição, mantenha também `https://sincro.<subdominio>.workers.dev/auth/confirm` até validar a migração completa.)*

### 5. Vínculo dos 5 Hosts no Cloudflare Workers e Preservação em Novos Deploys

O `npm run build:vinext` gera `dist/server/wrangler.json` a partir do `wrangler.jsonc` da raiz. **Se você configurar Custom Domains apenas pelo Dashboard da Cloudflare e depois executar `wrangler deploy` sem declarar `routes` no `wrangler.jsonc`**, um deploy subsequente com lista de rotas divergente pode sobrescrever ou exigir conciliação manual.

**Como preservar de forma declarativa após as zonas DNS estarem no Cloudflare**:

1. Garanta que os domínios `mhcelulares.com.br` e `connectpood.com.br` estejam com nameservers ativos na mesma conta Cloudflare do Worker `sincro`.
2. **Antes de vincular**: verifique todos os registros de DNS existentes nas duas zonas para **preservar integralmente**:
   - Registros `MX`, `TXT` (`SPF`, `DKIM`, `DMARC`, Google/Microsoft/etc.), `SRV`, e subdomínios de terceiros/e-mail (`mail.`, `smtp.`, `autodiscover.`, etc.).
   - Remova apenas eventuais registros `A`, `AAAA` ou `CNAME` antigos e conflitantes nos **6 hostnames exatos** abaixo (`@`/`connectpood.com.br`, `www.connectpood.com.br`, `@`/`mhcelulares.com.br`, `www.mhcelulares.com.br`, `app.mhcelulares.com.br`, `app.connectpood.com.br`).
3. No momento da ativação, adicione o bloco `routes` em `wrangler.jsonc` (mantido fora antes da ativação para não falhar deploys enquanto as zonas externas não estiverem na Cloudflare):
   ```jsonc
   "routes": [
     { "pattern": "app.mhcelulares.com.br", "custom_domain": true },
     { "pattern": "app.connectpood.com.br", "custom_domain": true },
     { "pattern": "mhcelulares.com.br", "custom_domain": true },
     { "pattern": "www.mhcelulares.com.br", "custom_domain": true },
     { "pattern": "connectpood.com.br", "custom_domain": true },
     { "pattern": "www.connectpood.com.br", "custom_domain": true }
   ]
   ```
   *(Nunca deixe `"routes": []` no arquivo depois de ativar os domínios.)*
4. **Atenção ao HSTS**: `next.config.ts` envia `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`. Todos os subdomínios usados sob `mhcelulares.com.br` (ex.: `app.`, `www.`) e `connectpood.com.br` (`www.`) precisam ter certificado SSL/TLS ativo (`Full (strict)` no Cloudflare quando houver origem proxy, ou Custom Domain gerenciado pelo Workers) antes da ativação pública.

### 6. Ordem de Ativação

1. **Banco de dados**: aplicar a migration `supabase/migrations/202612100001_public_domain_store_binding.sql` no Supabase (`supabase db push --remote` ou SQL versionado equivalente) e validar que `verify_public_store_binding` e `get_public_order` respondem corretamente.
2. **Descoberta do slug**: rodar a query SQL da Seção 2 para confirmar `STORE_CATALOG_SLUG`, `STORE_ORGANIZATION_ID` e `STORE_BUSINESS_UNIT_ID`.
3. **Configurar variáveis/secrets**: definir em CI/build e via `wrangler secret put` no Worker `sincro` todas as variáveis da Seção 3 (mantendo `ALLOWED_LEGACY_HOSTS` durante a transição).
4. **Supabase Auth**: atualizar `Site URL` e `Redirect URLs` conforme Seção 4.
5. **DNS e Custom Domains**: confirmar preservação de `MX`/`TXT`/e-mail nas duas zonas, adicionar o bloco `routes` com os 6 `custom_domain: true` em `wrangler.jsonc`.
6. **Build e Deploy**: executar `npm run build:vinext` e `npm run deploy:vinext`.
7. **Validação completa**: executar o checklist da Seção 7 antes de encerrar a janela de transição (`ALLOWED_LEGACY_HOSTS` e `workers_dev`).

### 7. Checklist de Validação Pós-Ativação

- `curl -sI https://www.connectpood.com.br/produtos?ref=insta` → `308` com `Location: https://connectpood.com.br/produtos?ref=insta`.
- `curl -sI https://www.mhcelulares.com.br/acompanhar/0123456789abcdef?origem=wa` → `308` com `Location: https://mhcelulares.com.br/acompanhar/0123456789abcdef?origem=wa`.
- Abrir `https://connectpood.com.br/` → carrega a vitrine mantendo `connectpood.com.br/` na barra de endereços, imagens do Supabase Storage visíveis, e checkout funcional.
- Acessar `https://connectpood.com.br/loja/outro-slug`, `/login`, `/dashboard`, `/acompanhar/0123456789abcdef` → todos retornam `404`.
- Abrir `https://mhcelulares.com.br/` → carrega a consulta pública da Assistência MH; colar código ou link abre `/acompanhar/[token]` no domínio `mhcelulares.com.br`; token inválido retorna `404`; `/login`, `/dashboard` e `/loja/...` retornam `404`.
- Abrir `https://app.mhcelulares.com.br/` → redireciona para `/login` quando deslogado; após login, segue `/selecionar-negocio` ou `/dashboard`; no painel de O.S., o link copiado/WhatsApp aponta para `https://mhcelulares.com.br/acompanhar/<token>`; `"Abrir site da loja"` abre `https://connectpood.com.br/`.
- Selecionar `Loja e Delivery` em `app.mhcelulares.com.br` → abre `https://app.connectpood.com.br/dashboard` sem novo login; recarregar e abrir em aba separada mantém a sessão independente do host.
- Testar fluxo completo de recuperação de senha em `https://app.mhcelulares.com.br/recuperar-senha` → e-mail chega apontando para `https://app.mhcelulares.com.br/auth/confirm?next=/redefinir-senha` e permite salvar nova senha.
- Verificar entrega de e-mails corporativos nos dois domínios (`MX` / `SPF` / `DKIM`) após ajuste do DNS.

### 8. Reversão (Rollback)

1. **Rollback rápido de roteamento**: remover `routes` do `wrangler.jsonc` (ou desvincular os Custom Domains em **Workers & Pages → sincro → Settings → Domains & Routes**) e manter `workers.dev` ativo em `ALLOWED_LEGACY_HOSTS`.
2. **Rollback de origem pública**: restaurar `Site URL` no Supabase Auth para a URL anterior caso seja necessário durante diagnóstico.
3. **Rollback de código**: `git revert <commit>` + `npm run build:vinext` + `npm run deploy:vinext`. A migration `202612100001_public_domain_store_binding.sql` apenas adiciona `verify_public_store_binding` e acrescenta `store_slug` ao JSON de `get_public_order`, mantendo compatibilidade retroativa com versões anteriores da aplicação (não é necessário rollback destrutivo no banco).
