-- Auditoria somente-leitura. Rode no SQL Editor do Supabase (projeto de produção) e envie o resultado ao dev.
-- 1) Tabelas do schema public SEM RLS (esperado: nenhuma)
select c.relname as tabela from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r' and not c.relrowsecurity order by 1;

-- 2) Policies que atingem anon/public ou usam using(true) (esperado: só leitura de catálogo, nunca escrita)
select schemaname, tablename, policyname, cmd, roles, qual, with_check from pg_policies
where schemaname in ('public','storage')
  and (roles::text ilike '%anon%' or roles::text ilike '%public%' or qual='true' or with_check='true') order by 2,3;

-- 3) Privilégios de tabela concedidos a anon (esperado: vazio ou só o estritamente necessário)
select table_name, string_agg(privilege_type, ',') as privs from information_schema.role_table_grants
where table_schema='public' and grantee='anon' group by 1 order by 1;

-- 4) Funções SECURITY DEFINER sem search_path fixo (esperado: nenhuma)
select p.oid::regprocedure as funcao from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%');

-- 5) Funções executáveis por anon (revise cada uma)
select p.oid::regprocedure as funcao, p.prosecdef as security_definer from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute') order by 1;

-- 6) Views sem security_invoker (esperado: nenhuma exposta a anon/authenticated)
select c.relname as view, c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='v' and not coalesce(c.reloptions::text,'') ilike '%security_invoker=true%';

-- 7) Buckets de storage e se são públicos
select id, public, file_size_limit, allowed_mime_types from storage.buckets order by 1;

-- 8) Crescimento da tabela de rate limit (S10)
select count(*) as linhas, min(updated_at) as mais_antiga from public.rate_limit_buckets;

-- 9) Usuários sem vínculo de unidade (S7: hoje enxergam tudo)
select p.id, p.email from public.profiles p
where p.active and not exists (select 1 from public.profile_business_units pbu where pbu.profile_id=p.id);
