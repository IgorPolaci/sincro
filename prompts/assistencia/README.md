# Prompts Gemini · Evolução da Assistência Técnica

Como usar: abra uma conversa nova no agente, cole `00_BASE.md` **uma vez**, depois cole um prompt por vez e valide antes do próximo. Rode `npm run verify` ao fim de cada bloco.

| # | Entrega | Depende de | Migration |
|---|---------|-----------|-----------|
| 01 | Fundação (view, config, WhatsApp, filtros) | — | sim |
| 02 | Home · Entregas de hoje e atrasadas | 01 | não |
| 03 | Home · Funil da bancada | 01 | não |
| 04 | Home · Parados aguardando retirada | 01 | não |
| 05 | Home · Orçamentos sem resposta | 01 | não |
| 06 | Home · SLA / prazo médio | 01 | não |
| 07 | Home · Carga por técnico | 01 | não |
| 08 | Rel · Entregas no prazo (+ base dos relatórios) | 01 | não |
| 09 | Rel · Tempo por etapa | 08 | sim |
| 10 | Rel · Retorno em garantia | 08 | não |
| 11 | Rel · Defeitos e modelos / peças | 08, 10 | não |
| 12 | Rel · Conversão de orçamento | 05, 08 | não |
| 13 | Rel · Lucro por O.S. | 08 | talvez |
| 14 | Rel · Peças em falta | 08 | não |
| 15 | Apoio · Agenda de retirada | 01 | sim |
| 16 | Apoio · Acompanhamento público | 01 | sim |
| 17 | Apoio · Modo TV | 02, 03, 04 | não |
| 18 | Apoio · Alertas (sino) | 01 | não |

Ordem sugerida de valor: 01 → 02 → 03 → 04 → 05 → 18 → 06 → 07 → 08 → 12 → 10 → 14 → 09 → 11 → 13 → 15 → 16 → 17.

Pontos a decidir com você (assumi o padrão entre parênteses): prazo prometido obrigatório na abertura da O.S. (hoje é opcional), política de abandono (texto no prompt 04, validar com advogado), "Entregue" = FATURADO ou FECHADO.
