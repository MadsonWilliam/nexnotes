# Relatório — E03 Design system

**Status:** Concluída. PR aberta.

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Dono escolhe a direção de cor; ela vira o padrão | ✅ Iris (D-038), escolhida no canvas de prévias. Aurora e Ember entram como temas prontos |
| 2 | Todos os pares texto/fundo dos três temas passam AA | ✅ Teste automático com 14 pares por tema (6 temas). Achou e corrigiu 1 falha: variável de código no claro (4,38 → `#92400E`) |
| 3 | Qualquer cor de destaque continua legível | ✅ Testado com preto, branco, amarelo, cinza médio, cor do fundo e mais 3, nos 6 temas (48 casos) |
| 4 | Escuro, claro e sistema; sistema acompanha o Windows ao vivo | ✅ Testes + prints de escuro e claro. ⚠️ A troca ao vivo do tema do Windows não foi exercitada no app real |
| 5 | Mica/Acrylic/nenhuma e opacidade trocam sem reiniciar | ✅ Mica conferido por pixel (fundo `#14122B` → `#181728` com Mica a 70%). ⚠️ Acrylic não conferido visualmente |
| 6 | Componentes base usáveis só com teclado | ✅ Radix (Select, menu, diálogo) + rádios nativos; tela de Aparência aberta por teclado no print. ⚠️ Leitor de tela não testado |
| 7 | Orçamento mantido (fontes ≤ +3 MB) | ✅ +1,3 MB sobre a E02. ⚠️ O total escondido (102,4 MB) segue acima dos 100 MB, como já estava |

## O que foi feito

- **Tokens** (`src/theme/`): cada cor vem de uma variável `--nn-*`, calculada a partir da direção, do tema e da cor escolhida.
- **Contraste automático** (`contrast.ts`): o texto sobre o destaque é branco ou preto, o que ler melhor; uma cor que sumiria no fundo é clareada ou escurecida até 3:1 (UI) e 4,5:1 (texto), e a tela avisa.
- **Temas:** escuro, claro, sistema (segue o Windows ao vivo); dica local para a primeira pintura, banco como fonte da verdade.
- **Transparência** (Rust, `window_set_effect`): nenhuma, Mica (escuro/claro conforme o tema) ou Acrylic; opacidade 60–100%.
- **Configurações no banco** (`db/settings.rs`, D-041), salvas ao escolher, isoladas das outras chaves.
- **Fontes embutidas:** Inter, League Spartan e JetBrains Mono (só latino, pesos usados).
- **Componentes:** botão (principal, secundário, perigo), botão de ícone, campo, Select, escolha curta, controle deslizante, menu "Mais ações", diálogo, aviso, tecla, ícones em SVG.
- **Tela Aparência** e **vitrine** (com tabela de contraste ao vivo), abertas pelo menu ⋯ da barra e carregadas só quando abertas.
- Esc dentro de diálogo ou menu fecha só ele, não a janela.

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 116 (eram 47) |
| `cargo test` | ✅ 47 (eram 44) |
| `cargo fmt --check`, `clippy -D warnings` | ✅ |
| Prints no executável de produção | ✅ Iris escuro, Iris claro, Mica 70%, tela Aparência |
| `scripts/measure.ps1` | ✅ (abaixo) |

## Desempenho

| Medida | Meta | E02 | E03 |
|---|---|---|---|
| Instalador | ≤ 10 MB | 1,77 MB | **2,02 MB** (fontes) |
| Memória privada escondida | ≤ 100 MB | 101,1 MB | **102,4 MB** ⚠️ |
| CPU parada | ~0 % | 0,05 % | **0,04 %** |
| Atalho (mediana / pior) | ≤ 120 / ≤ 150 ms | 85 / 115 ms | **83 / 105 ms** |

Antes de carregar os diálogos sob demanda, a memória escondida era 105,3 MB (D-042).

## Defeitos achados e corrigidos

1. **Contraste da cor de variável no tema claro** (Iris e Aurora) abaixo de AA. Estava também nas prévias do canvas. Achado pelo teste automático.
2. **`setState` dentro de efeitos** (renderização em cascata), apontado pelo linter.
3. **Esc com diálogo aberto** esconderia a janela inteira. Teste.
4. **Script de prints e de medição:** JSON sem aspas (PowerShell 5) e instalador antigo lido no lugar do novo. Corrigidos; o app tinha se comportado certo (recusou o JSON inválido).

## O que não foi verificado

- Acrylic na tela, troca ao vivo do tema do Windows e leitor de tela.
- A tela de Aparência no tema claro (só no escuro).
- O `::first-line` em destaque não funciona numa `textarea`: o título com estilo próprio vem com o editor do M1.

## Revisão independente

Não exigida (risco Média).

## Decisões

D-038 a D-042.

## Sugestões fora do escopo

- Ícone próprio do app (hoje é o do Tauri).
- Carregar o menu "Mais ações" sob demanda também, para ganhar ~1 MB a mais.

## Precisa do dono

1. Abrir ⋯ → **Aparência** e testar trocar tema, cor, transparência e opacidade.
2. Dizer se o Iris na tela real ficou como no canvas.

## Lição

- O print automático tomou o foco enquanto o dono jogava, e a tecla do jogo foi parar na nota de teste. A partir de agora, tudo que mostra a janela só roda com o ok do dono, e a medição tem o modo `-MemoryOnly`, que não mostra a janela.

## Análise do executor

- **Melhorias por conta própria:** tabela de contraste ao vivo na vitrine; diálogos sob demanda.
- **Riscos adiante:** o editor rico do M1 aumenta a memória do renderer; o modo econômico (M3) passa a ser necessário, não opcional.
- **Nota de confiança:** 4/5.
