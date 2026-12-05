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
