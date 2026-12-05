# Segurança operacional

## Princípios aplicados

- Todas as tabelas operacionais usam RLS e as operações do painel usam o cliente autenticado do Supabase.
- A organização e a unidade operacional são derivadas da sessão/RPC; nunca são aceitas como autoridade vinda do navegador.
- Venda, cancelamento, faturamento e estorno são funções transacionais no banco.
- O aplicativo web não usa `SUPABASE_SERVICE_ROLE_KEY`.
- Operações de administração de contas no Supabase Auth (criação, troca de e-mail, redefinição de senha, inativação/bloqueio e listagem de último acesso) rodam exclusivamente na Edge Function `admin-users` (`supabase/functions/admin-users/index.ts`, com `verify_jwt = true`), onde `SUPABASE_SERVICE_ROLE_KEY` existe apenas no ambiente gerenciado do Supabase.
- A Edge Function `admin-users` valida o JWT do chamador, confirma via cliente autenticado `is_org_admin()` e `has_permission('user.manage')` antes de usar o cliente admin do Auth e executa toda escrita nas tabelas do app via RPCs com o JWT do chamador (preservando RLS, `audit_logs` e proteção contra auto-inativação/arquivamento ou remoção do último administrador).

## Funções `SECURITY DEFINER`

As funções existentes no schema `public` fixam `search_path=''`, revogam acesso de `public` e liberam somente o papel necessário.

| Função | Papel autorizado | Finalidade |
| --- | --- | --- |
| `record_auth_event` | `anon`, `authenticated` | Registra eventos de login sem retornar dados do perfil. Aceita apenas ações pré-definidas. |
| `consume_rate_limit` | `anon`, `authenticated` | Consome um contador atômico de antiabuso. |
| `health_check` | `anon`, `authenticated` | Verifica disponibilidade sem expor dados. |
| `admin_create_profile`, `admin_update_profile`, `admin_update_profile_email`, `admin_mark_password_reset`, `admin_set_profile_status`, `admin_archive_profile` | `authenticated` (exige `is_org_admin()` + `user.manage`) | Gestão auditada de perfis, ambientes e diferenças de permissão na organização da sessão. |
| `clear_must_change_password` | `authenticated` | Limpa a exigência de troca obrigatória de senha do próprio usuário logado após atualização no Auth. |

Nenhuma dessas funções concede leitura direta às tabelas de auditoria, perfis ou rate limit.

## Segredos e produção

- Configure `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` com valor estável e aleatório em todas as instâncias.
- Configure `APP_URL` para o domínio HTTPS definitivo e cadastre as URLs de redirecionamento no Supabase Auth.
- Mantenha chaves privilegiadas somente em ferramentas administrativas isoladas, nunca no Next.js nem no navegador.
- Rode `npx supabase db lint --linked --level warning`, `supabase test db`, `npm run verify` e `npm run test:e2e` antes de cada deploy.
