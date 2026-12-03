# Banco de dados

As migrations em `supabase/migrations` são a fonte de verdade. Chaves são UUID; valores monetários usam `numeric(14,2)`; entidades operacionais usam soft delete. Índices compostos começam por `organization_id`.

Estoque e caixa pertencem a uma unidade operacional (`Assistência Técnica` ou `Loja e Delivery`). Clientes e catálogo são compartilhados pela organização, mas saldos nunca são misturados entre segmentos.

Estoque, venda e faturamento de ordem de serviço não são alterados por múltiplas chamadas do cliente: funções PostgreSQL bloqueiam linhas relevantes e confirmam tudo em uma transação. Peças de O.S. são baixadas no faturamento e devolvidas pela mesma transação em cancelamentos ou estornos.

Pedidos públicos não recebem acesso direto às tabelas: RPCs de catálogo e checkout expõem somente os campos necessários. O checkout cria reservas temporárias; a confirmação converte a reserva em movimento de estoque, e o cancelamento faz a reversão apropriada.

O cadastro fiscal de `products` permanece compartilhado, enquanto `ecommerce_products` é a camada de publicação da unidade Loja/Delivery. Ela controla nome comercial, slug, conteúdo, preço online, promoção, disponibilidade por modalidade e limite por pedido. Imagens e identidade visual ficam no bucket público `storefront-assets`; a escrita exige usuário autenticado da organização com permissão de delivery. Grupos e opções são validados novamente dentro da função transacional de checkout e gravados como snapshot no item do pedido.

Vendas, delivery, O.S. e contas a pagar registram movimentos de caixa apenas para numerário físico. Transferências entre unidades geram um movimento de saída e outro de entrada com a mesma referência. Exportações de relatório registram filtros e usuário em `audit_logs`.

## Importação idempotente de clientes

A importação em massa em `/configuracoes/importacao` exige permissão `settings.manage` e utiliza a coluna `customers.external_ref` com índice único parcial `(organization_id, external_ref) where external_ref is not null` e as RPCs `import_customers_batch(p_rows, p_business_unit_id)` e `record_customer_import_job(...)`.

- **Formato do CSV**: UTF-8 (BOM tolerado), delimitador `;` (com detecção de `,`), até 50 MB, colunas `external_ref;tipo;nome;razao_social;documento;inscricao_estadual;telefone;whatsapp;email;data_nascimento;cep;endereco;numero;bairro;cidade;uf;observacoes;avisos`.
- **Normalização e campos**: `tipo` (`PERSON` ou `COMPANY`), `data_nascimento` (`AAAA-MM-DD`), `uf` (2 letras), `external_ref` (ex.: `ossystem:<id>`). Campos vazios viram `NULL`. A coluna `avisos` é apenas informativa na prévia e nunca é gravada. Endereços criam registro em `customer_addresses` (`is_primary = true`) somente quando ao menos um campo de endereço é informado.
- **Idempotência e duplicidade**: cada lote (até 200 linhas no app; limite máximo de 500 na RPC) executa em transação única. Conflitos em `(organization_id, external_ref)` aplicam `ON CONFLICT DO NOTHING` e contam como `já importado`. Se o `documento` já existir na organização (inclusive na lixeira), a linha é pulada sem falhar o lote e devolvida no relatório resumido. Ao final, `import_jobs` (`entity = 'CUSTOMERS'`) e `audit_logs` registram apenas contagens e erros resumidos sem dados pessoais.
