## OBJETIVO
Aplicar identidade visual **MH Informática e Celulares** (logo escudo vermelho/preto/prata com chaves e celular) SOMENTE na unidade `TECHNICAL_ASSISTANCE`. A unidade `STORE_DELIVERY`, `/loja/[slug]` e `storefront.tsx` NÃO mudam (exceto o card dela em `/selecionar-negocio`, que só ganha moldura neutra escura).

## REGRAS (economia de tokens)
- Leia APENAS os arquivos listados. Não explore o repo. Sem refactor, sem dependências novas, sem testes novos.
- Não quebre testes existentes. Ao final rode só `npx tsc --noEmit` e `npm run lint`; corrija erros.
- Resposta final: máx. 10 linhas (arquivos alterados + pendências). Sem explicações longas.

## ASSETS (já em `public/brand/`, não gere nem altere)
`mh-logo.png` (escudo completo, fundo transparente, proporção ~4:5) · `mh-mark.png` (mesmo escudo em canvas quadrado 1:1, p/ avatares/ícones) · `mh-monogram.png` (placa "MH" vermelha, faixa larga) · `mh-logo-mono.png` (tons de cinza p/ impressão) · `mh-logo-circle.png` (original em círculo) · `icon-512.png` · `icon-192.png` · `apple-touch-icon.png` · `favicon-32.png` · `favicon.ico` · `og-image.png` (1200x630). Logo tem texto pequeno: só use `full/mark` em ≥28px; abaixo disso use `mh-monogram`.

## PALETA (tokens)
red `#D3222A` · red-hi `#F23A3F` · red-dk `#8C0F14` · black `#0B0B0D` · graphite `#17181B` · steel `#2A2C31` · silver `#C3C5C9` · silver-dk `#8E9196`.

## TAREFAS
1. **`src/lib/brand.ts`**: exportar `MH_BRAND` = {name, tagline:"Assistência Técnica · Informática e Celulares", logo/mark/mono paths, whatsapp:"", hours:"", heroTitle:"Bancada em dia, cliente satisfeito.", heroSubtitle:""}. É a config "personalizável" da home; tudo vem daqui.
2. **`src/components/brand/mh-logo.tsx`** (novo): `<MhLogo variant="full|mark|mono|monogram" className size />` com `next/image`, `priority` opcional, alt "MH Informática e Celulares".
3. **`globals.css`**: criar escopo `.theme-mh` (aplicado junto a `.dashboard-shell`) sobrescrevendo `--primary`=red, `--primary-dark`=red-dk, `--background`=black, `--card`/`--surface`=graphite, `--surface-elevated`/`--accent`=steel, `--border`=#2A2C31, `--muted`=silver-dk. Fundo: textura fibra de carbono (repeating-linear-gradient 45° sutil) + glow radial vermelho no topo, no lugar do grid atual. Trocar `#ff3b30`/`rgb(255 59 48…)` dentro de `.theme-mh` por `var(--primary)`. Criar utilitários: `.mh-metal` (gradiente prata p/ placas de ícone), `.mh-glow` (box-shadow vermelho on hover), `.mh-shield` (clip-path de escudo p/ ilustração), `.mh-divider` (linha gradiente red→transparent). Respeitar `prefers-reduced-motion`.
4. **`(dashboard)/layout.tsx`**: adicionar classe `theme-mh` quando `currentUnit?.type === "TECHNICAL_ASSISTANCE"`. Rodapé discreto (print:hidden): `<MhLogo variant="monogram" size=28/> MH Informática e Celulares · © {ano}`. Não usar símbolo ® (confirmar registro antes).
5. **`components/layouts/app-header.tsx`**: se assistência, trocar ícone `MessageCircleMore` por `<MhLogo variant="mark">` (36px, topbar sobe p/ 56px se preciso) e nome ao lado; linha inferior do topbar com `.mh-divider`; avatar/underline ativo usando `var(--primary)` em vez de hex fixo. Delivery mantém o atual.
6. **`dashboard/page.tsx`** (ramo `!deliveryMode`): 
   - Hero novo: card escuro com borda prata/vermelha, saudação à esquerda (usa `MH_BRAND.heroTitle`), botões "Nova O.S." (primário vermelho) e "Clientes" (outline prata), chips com data/unidade; à direita `<MhLogo variant="mark">` grande com glow vermelho e 2 chaves em SVG decorativas atrás (opacity .08, rotação suave). Se `MH_BRAND.whatsapp/hours` preenchidos, mostrar chips.
   - Métricas: cada card com ícone em `.mh-metal`, número grande, barra fina vermelha animada na base; label "O.S. em aberto" ganha pulso vermelho se >0; "Aguardando retirada" usa prata.
   - Acesso rápido: tiles estilo "peça de bancada" (placa metálica no ícone, canto cortado, hover `.mh-glow` + seta).
   - Substituir todo `#ff3b30` por `text-primary/bg-primary/…`. Ramo delivery INALTERADO (manter hex atuais).
7. **`selecionar-negocio/page.tsx`** (tela “qual negócio acessar”): página inteira escura (`bg-[#0B0B0D]`, glow radial vermelho + textura), título claro, header sem ícone `Building2` genérico. 
   - Card Assistência (`TECHNICAL_ASSISTANCE`): protagonista, estilo escudo — gradiente vermelho→preto, borda prata 1px, `<MhLogo variant="mark">` grande saindo do canto, chaves em marca d’água, tags “Celulares · Informática · Laudos · Garantias”, CTA “Entrar na bancada →” (botão vermelho), hover: sobe 4px + glow + brilho metálico varrendo (CSS `@keyframes sheen`).
   - Card Loja/Delivery: mesmo tamanho, visual neutro (graphite/steel, ícone ShoppingBag verde-esmeralda atual), sem glow vermelho.
   - Manter `selectBusinessUnit` e inputs hidden como estão. Mobile: cards empilhados.
8. **`(auth)/login/page.tsx`**: painel esquerdo com fundo black + glow vermelho, `<MhLogo variant="full">` central, tagline; lado direito branco com botão primário vermelho (`bg-primary`). Aplicar `.theme-mh` só nesse escopo local (tokens inline), sem afetar o resto.
9. **`app/layout.tsx`**: `metadata.icons` → `/brand/favicon-32.png` e `/brand/icon-192.png` (apple: icon-512); `themeColor` `#0B0B0D`.
10. **`features/service-orders/print-sheet.tsx`**: cabeçalho da O.S. impressa com `<MhLogo variant="mono">` (≈48px) + nome + tagline; marca d’água `mh-mark` a 4% de opacidade no centro (só impressão).
11. **`loading.tsx` do `(dashboard)`**: spinner = `mh-mark` pulsando suave.

## CRITÉRIOS DE ACEITE
- Assistência: tudo preto/vermelho/prata, logo MH visível em seleção, header, home, login, impressão, favicon.
- Delivery: visual idêntico ao atual.
- Contraste AA em textos; foco visível em vermelho; responsivo ≥360px.
- `tsc` e `lint` sem erros.
