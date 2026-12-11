# Checklist de publicação

## Itens bloqueantes

- [ ] Variáveis públicas (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) e `APP_URL` configuradas no build e no runtime do ambiente de produção (Cloudflare Workers / `workers.dev`).
- [ ] `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` configurada com o mesmo valor de 32 bytes (base64) no build e nos secrets do Worker.
- [ ] URLs de Site e Redirect do Supabase Auth apontam para o domínio HTTPS final (`https://sincro.<subdominio>.workers.dev` e `https://sincro.<subdominio>.workers.dev/**`).
- [ ] Migrações aplicadas e conferidas com `npx supabase migration list --remote`.
- [ ] RLS/SQL validados com `supabase test db` em ambiente com Docker.
- [ ] `npm run verify`, `npm run build:vinext` e `npm run test:e2e` aprovados no commit de release.
- [ ] Bundle do Worker validado com `npx wrangler deploy --dry-run --config dist/server/wrangler.json` (< 3 MB gzip no plano Free) e CPU por rota crítica monitorada via `npx wrangler tail` (< 10 ms CPU).
- [ ] `npm audit --omit=dev` sem vulnerabilidades de runtime.
- [ ] Backup do Supabase configurado (ou exportação lógica periódica no plano Free) e teste de restauração documentado em staging.
- [ ] Monitoramento de disponibilidade do endpoint `/api/health` configurado.

## Operação

- [ ] Administração carregou a massa de apresentação, se desejada, em `/configuracoes/demonstracao`.
- [ ] Usuários, perfis e permissões foram revisados por organização.
- [ ] Foram conferidos os saldos por unidade e não existe caixa aberto indevidamente.
- [ ] Foram treinados os fluxos de O.S., venda, pedido e fechamento de caixa.
- [ ] Após aplicar as migrations, um pedido de teste da vitrine foi impresso pelo botão **Imprimir recibo** no funil ou no histórico. No navegador, selecione a impressora e a largura da bobina (58 ou 80 mm), use escala de 100% e desative cabeçalhos e rodapés.

## Fora deste deploy

Pix, WhatsApp, mapas/geocodificação e QZ Tray exigem credenciais, contratos ou hardware e permanecem deliberadamente desabilitados.
