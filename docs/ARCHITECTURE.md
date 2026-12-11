# Arquitetura

Aplicação modular full-stack em Next.js App Router. Server Components fazem leitura; Server Actions validam com Zod e chamam serviços de domínio; o PostgreSQL aplica a última barreira por RLS e integridade referencial. Operações críticas são funções SQL transacionais..

```text
Browser → Next.js (RSC / Actions / Handlers) → serviços de domínio → Supabase
                                                        ├ PostgreSQL + RLS
                                                        ├ Auth
                                                        └ Storage
```

Cada feature separa schemas, queries, actions, services, components e types. O frontend nunca fornece a organização ou unidade considerada confiável.

## Isolamento Estrito de Ambientes

A plataforma opera dois ambientes independentes por organização:
- **Assistência Técnica** (`TECHNICAL_ASSISTANCE`)
- **Loja e Delivery** (`STORE_DELIVERY`)

O isolamento é aplicado de ponta a ponta:
- **Banco de Dados (PostgreSQL / RLS)**: Tabelas como `customers`, `products`, `inventory`, `sales`, `service_orders` e `cash_sessions` são delimitadas por `(organization_id, business_unit_id)`. RLS e constraints garantem que dados de um ambiente não vazem nem sejam referenciados pelo outro.
- **Transações e Transferências**: Bloqueio estrito de transferência de estoque entre ambientes de tipos diferentes.
- **Sessão e Cache**: O ambiente ativo é validado em cada requisição. Ao alternar de ambiente, cookies e revalidações garantem descarte completo de filtros, caches e dados anteriores.
- **Relatórios**: Todas as métricas são apuradas estritamente na unidade ativa ("Vendas da unidade"), sem agregação cruzada indevida.
