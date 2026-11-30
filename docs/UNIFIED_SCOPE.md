# Escopo e isolamento de ambientes

## Decisão de produto (ambientes independentes)

A plataforma atende, sob a mesma organização e autenticação, dois segmentos operacionais totalmente independentes: **Assistência Técnica** e **Loja e Delivery**.
A antiga base compartilhada de clientes e catálogo e o ranking consolidado foram substituídos pelo isolamento estrito de ambientes. Cada segmento opera como uma base autônoma:
- Clientes, catálogo de produtos, saldos de estoque, caixas, operações e relatórios são restritos à unidade operacional ativa (`business_unit_id`).
- É permitido o cadastro do mesmo SKU e clientes homônimos em unidades distintas.
- Transferências de estoque entre Assistência Técnica e Loja/Delivery são expressamente bloqueadas.
- O modo "all" (consolidado) de relatórios foi descontinuado; cada ambiente opera com seus próprios indicadores ("Vendas da unidade").
- Usuários podem ser autorizados para ambos os ambientes ou restritos a uma unidade específica.

## Assistência Técnica

- equipamentos, marcas, modelos e serviços;
- ordem de serviço com entrada, defeito, avarias, acessórios, fotos, check-list e Kanban operacional;
- clientes técnicos e catálogo próprio de peças com baixa no estoque da Assistência Técnica;
- status configuráveis, laudo, orçamento, aprovação, garantia e retirada (com priorização de fila);
- faturamento, múltiplos pagamentos e documentos A4/58/80 mm;
- avisos de status por WhatsApp.

## Loja e Delivery

- PDV de balcão (com cliente opcional) e pedidos online por delivery/retirada/local;
- clientes do varejo e catálogo comercial próprio;
- vitrine pública e checkout com cotação dinâmica no servidor, cupons, resumo e reconfirmação em caso de alteração de preços;
- Kanban/KDS, áreas e taxas de entrega;
- baixa e movimentações no estoque exclusivo da Loja e Delivery;
- métricas de conversão de checkout iniciado vs concluído (com e sem cupom).

## Invariantes

- `organization_id` e `business_unit_id` ativo são sempre validados no servidor e protegidos por RLS.
- Ao trocar de ambiente ativo, filtros, resultados, consultas em trânsito e caches do cliente são imediatamente descartados.
- Estoque nunca é atualizado sem movimento na mesma transação.
- Cada sessão e movimento de caixa pertence exatamente a uma unidade.
- Transferências de estoque entre ambientes heterogêneos (Assistência vs Loja) são proibidas em todas as camadas (banco, server actions e UI).
- Todas as operações preservam auditoria imutável.

## Limites de integração

O sistema já possui os fluxos internos e pontos de extensão. Pix automático, WhatsApp automático, mapa de raio, impressão silenciosa via QZ Tray e backup externo exigem provedores, credenciais e/ou equipamento do cliente. Até essa configuração, Pix é registrado como forma de pagamento, WhatsApp abre uma conversa manual e a impressão usa o diálogo seguro do navegador.
