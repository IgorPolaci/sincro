# Plano de implementação — ambientes independentes

O Sincro atende, na mesma organização, dois segmentos do cliente: assistência técnica e loja/delivery. Diferente da modelagem anterior com base compartilhada, **Loja/Delivery e Assistência Técnica são ambientes independentes**, inclusive para quem opera os dois:
- Clientes, catálogo de produtos, saldos de estoque, movimentações, caixas e relatórios são restritos à unidade operacional ativa.
- Transferências de estoque entre Assistência Técnica e Loja/Delivery são proibidas.
- É permitido o mesmo SKU e clientes homônimos entre ambientes distintos.
- Relatórios não operam mais em modo "all" (consolidado); indicadores refletem as "Vendas da unidade" com composição estrita de canais (balcão na conclusão, delivery na entrega, O.S. no evento faturado).
- A regra norteadora é: nenhuma ação crítica pode causar perda de informação sem histórico, rastreabilidade ou recuperação.

## Unidades operacionais

- `Assistência Técnica`: ordens de serviço (com Kanban e priorização em retirada), equipamentos, serviços, peças/catálogo técnico e garantia.
- `Loja e Delivery`: PDV de balcão (cliente opcional), catálogo comercial, pedidos online, vitrine pública com cotação dinâmica no servidor, checkout com validação de cupons e entrega.
- Cada unidade possui clientes, catálogo, estoque, caixa e histórico estritamente independentes.
- Usuários autenticados operam o ambiente ativo selecionado. A navegação, painel, atalhos, relatórios e buscas exibem apenas dados da unidade selecionada. Ao trocar de ambiente, qualquer cache, filtro ou resposta em trânsito é imediatamente descartado.

## Fases de execução

| Fase | Entrega | Critério de saída |
|---|---|---|
| 0 | Next.js, TypeScript, qualidade, Supabase, CI e documentação | aplicação compila e pipeline passa |
| 1 | organizações, unidades operacionais, perfis, autenticação e RBAC/RLS | usuário ativo acessa apenas sua organização e unidades válidas |
| 2 | clientes e catálogo isolados por unidade, lixeira e auditoria | cadastros estritamente vinculados ao ambiente ativo com CRUD e recuperação |
| 3 | estoque independente por unidade e bloqueio de transferências cruzadas | todo saldo pertence a uma unidade; proibida transferência entre tipos diferentes de ambiente |
| 4 | caixas independentes, abertura, suprimento, sangria e fechamento | sessões conciliáveis e auditadas por unidade |
| 5 | equipamentos, serviços, check-lists e configurações de O.S. | cadastros técnicos completos no ambiente de assistência |
| 6 | O.S., fotos, peças, laudo, garantia, faturamento, retirada e Kanban | ciclo técnico completo, quadro Kanban com drag & drop e acessibilidade |
| 7 | impressão A4/58/80 mm e comunicação por WhatsApp | documentos e avisos reproduzíveis e auditados |
| 8 | PDV, múltiplos pagamentos, Pix, cancelamento e estorno | venda transacional (com cliente opcional) baixa o estoque da unidade correta |
| 9 | catálogo público, carrinho, checkout com cotação dinâmica no servidor e delivery | pedido online com cotação, cupons, reconfirmação e métrica de conversão |
| 10 | cupons, fidelidade, áreas/taxas de entrega e impressão automática | operação comercial completa |
| 11 | indicadores e relatórios da unidade, ranking para reposição e exportações | visão estrita por unidade ("Vendas da unidade"), ranking com saldo atual e mínimo, exportação auditada |
| 12 | importação, backup, restore drill e homologação | recuperação real e cenários críticos aprovados |

## Estado em 11/10/2026

- Concluído: fundação, autenticação/RLS, unidades, cadastros principais, estoques e caixas separados.
- Concluído: O.S. operacional, fotos, check-list, peças, documentos, faturamento e estorno transacionais.
- Concluído: PDV, pagamentos combinados, cancelamento, orçamentos e conversão em venda.
- Concluído: gerenciamento do e-commerce com publicação independente do cadastro-base, categorias, conteúdo comercial, preço online, promoções agendadas, fotos, logo, banner, destaques, SEO, complementos e limites por pedido.
- Concluído: catálogo público responsivo, busca/filtros, carrinho por variação, checkout, reserva de estoque, pedidos/Kanban, áreas, taxas, cupons e fidelidade por entrega.
- Concluído: transferência entre estoques, indicadores e exportação CSV auditada.
- Concluído: recuperação de senha, headers de proteção, boundaries de erro/carregamento, health check e limite de tentativas para login, recuperação e checkout.
- Concluído: massa de demonstração idempotente e auditada, disponível em `/configuracoes/demonstracao`.
- Integrações externas pendentes de credenciais/hardware: Pix com QR dinâmico e confirmação por webhook, envio automático pela API oficial do WhatsApp, mapas/geocodificação, QZ Tray e rotina externa de backup/restore.
- Homologação pendente: cenários reais do cliente, impressoras físicas e restore drill no ambiente de produção.

## Definition of Done

Código tipado, validação, autenticação/autorização, RLS, estados de UI, erros seguros, auditoria aplicável, testes, lint, typecheck, build e documentação.

## Ordem obrigatória

Segurança → unidades operacionais → dados compartilhados → estoques/caixas separados → assistência técnica → PDV/delivery → financeiro consolidado → relatórios → automações.
