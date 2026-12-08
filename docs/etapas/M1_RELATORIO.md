# Relatório — M1 Editor

**Status:** Concluído. Aguarda o ok do dono para o merge (risco Alto).

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Nenhuma nota muda ao ser só aberta | ✅ Teste de tela + teste do `AutoSaver` (abrir nunca grava, nem cópia) |
| 2 | Nota que não volta idêntica tem o original guardado antes da primeira gravação | ✅ `note_versions` (migration v2); testes de ponta a ponta na tela; fila para mais de um original (rascunho recuperado) |
| 3 | Elementos do escopo funcionam e voltam iguais do Markdown | ✅ 97 testes de ida e volta nos dois sentidos (Markdown → documento → Markdown e documento → Markdown → documento) |
| 4 | Menu `/` e barra usáveis só com teclado | ✅ setas, Enter/Tab, Esc (Esc fecha o menu, não a janela). ⚠️ Posição do menu corrigida depois do print e não conferida de novo na tela |
| 5 | e2e da E02 passa com o editor | ✅ 15/15 (3 rodadas) no build final |
| 6 | Revisão independente com achados reais corrigidos | ✅ 2 Altos, 3 Médios e 10 Baixos (abaixo) |
| 7 | Memória escondida ≤ 110 MB, senão adiantar o modo econômico | ⚠️ Modo econômico adiantado (memória baixa do WebView2 quando escondido): 113,4 → **110,6 MB**. No limite; ver "Precisa do dono" |

## O que foi feito

- **Editor Tiptap 3.35.2** (versões fixas) guardando Markdown, com a primeira linha em estilo de título.
- **Bloco de código** com cores (PowerShell, Bash, SQL, JSON, JS, TS, Python, YAML, C#, Go), escolha de linguagem e **Copiar** (Ctrl+Shift+C).
- **Spoiler** `||x||` (borrado até passar o mouse), **marca-texto** `==x==`, **avisos** `> [!NOTE]`/`[!WARNING]`, tarefas, listas, citação, títulos 1–6, divisor, links (Ctrl+clique abre no navegador).
- **Menu `/`** com 16 comandos e filtro sem acento; **barra de formatação** ao selecionar (negrito, itálico, riscado, código, marca-texto, spoiler, link).
- **Colar** de páginas web sem estilos, scripts nem eventos.
- Contador de caracteres e palavras.
- **Rede de proteção:** nota cujo Markdown mudaria tem o original guardado antes da primeira gravação, e a tela avisa.
- **Modo econômico adiantado:** o WebView2 usa pouca memória enquanto a janela está escondida.

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 224 (eram 116) |
| `cargo test` | ✅ 50 |
| `cargo fmt --check`, `clippy -D warnings` | ✅ |
| e2e `scripts/e2e-persist.ps1`, build final | ✅ 15/15 |
| Prints (escuro, menu `/`) | ✅ visual do editor conforme o planejado |

## Desempenho

| Medida | Meta | E03 | M1 |
|---|---|---|---|
| Instalador | ≤ 10 MB | 2,02 MB | **2,23 MB** |
| Memória escondida | ≤ 100 MB (D-020) | 102,4 MB | **110,6 MB** ⚠️ |
| CPU parada | ~0 % | 0,04 % | **0,08 %** |
| Abrir nota de ~1 MB (interpretar) | — | — | **111 ms** (era ~37 s, ver defeito 6) |
| Converter nota de ~1 MB para salvar | — | — | **92 ms** |

## Defeitos achados e corrigidos

**Pelos testes e pelo e2e (antes da revisão):**
1. **Digitar logo após Alt + / não chegava ao editor.** O e2e mostrou 0 notas gravadas. O foco do Tiptap esperava um quadro de animação que o WebView2 segura com a janela escondida. Corrigido; teste.
2. **Link solto virava `[url](url)`** e, com `_` ou `&`, ganhava escapes que corromperiam o endereço. Corrigido; teste confere o endereço depois de salvar e reabrir.
3. **Spoiler com negrito dentro** trocava a ordem das marcas. Corrigido.
4. **Menu `/` aparecia longe do `/`** (posição fixa calculada como absoluta). Corrigido; não conferido de novo na tela.
5. **Memória escondida 113 MB** (+10 MB do editor). Adiantado o modo econômico: 110,6 MB.

**Pela revisão independente:**

| Gravidade | Achado | Correção |
|---|---|---|
| **Alta** | Texto puro digitado ou colado (`# comentário`, linhas recuadas, `- item`, `1. passo`, `---`, `||x||` à mão) era salvo sem escape e voltava como título, bloco de código, lista ou spoiler, **perdendo caracteres**, e a rede de proteção não via | Começo de cada linha de parágrafo protegido; `||`/`==` soltos escapados; 25 casos + script colado, testados nos dois sentidos |
| **Alta** | Bloco de código com ```` ``` ```` dentro se deformava a cada gravação | Cerca com uma crase a mais que a maior sequência; teste de 3 gravações seguidas |
| Média | Aviso dentro de lista gerava documento inválido; editar dentro dele dava erro | Parágrafo montado; documento inválido abre como texto bruto (nada se perde); erro ao converter vira aviso na tela |
| Média | Spoiler com `\|` (senha) perdia o spoiler e **mostrava a senha** | *Tokenizer* aceita `\|`; testes |
| Média | Notas antigas com tabela, imagem, HTML ou `####` perdiam conteúdo visível | Títulos 4–6 suportados; aviso na tela quando a nota tem algo que o editor mostra diferente; original guardado. Tabelas: M2 |
| Baixa | Rascunho recuperado não guardava o próprio original | Fila de originais |
| Baixa | Tipo de aviso vindo de HTML colado sem validação | Validado |
| Baixa | Link com espaço ou `)` quebrava | Forma `[x](<endereço>)`, endereço exato |
| Baixa | Escopo do link liberava `http://` sem estar documentado | Mantido para links de intranet (D-046), comentário corrigido |
| Baixa | Cópia de segurança sem limite de tamanho | Mesmo limite da nota (10 MB) |
| Baixa | Título mostrava Markdown cru (`||senha||` expunha a senha) | Título limpo, spoiler vira "•••", igual em Rust e TS |
| Baixa | Link `www.x.com` sem protocolo não fazia nada | Ganha `https://` |
| Baixa | Desempenho de nota grande não medido | Medido; **achado o defeito 6** |

6. **(achado ao medir a Baixa acima) Abrir uma nota grande era quadrático:** 1 MB levava ~37 s. Causa: o *tokenizer* de lista de tarefas da própria biblioteca reprocessava o resto do documento a cada bloco. Corrigido com uma verificação rápida antes (`FastTaskList`): 400 KB em 34 ms (era 1,7 s), 1 MB em 111 ms.

**Aceitos sem correção (registrados):**
- Quebra de linha forçada dentro do título vira título + parágrafo ao reabrir (cosmético).
- Recuperação de nota "desconectada" (banco fora do ar) não guarda o original antes de gravar (comportamento da E02).
- Tabelas, imagens e HTML continuam fora do editor: o conteúdo some da tela, mas o original fica guardado e a tela avisa. Tabelas entram no M2.
- Spoiler com espaço na borda: o espaço sai do spoiler (cosmético).

## O que não foi verificado

- Posição do menu `/` depois da correção, colar de páginas web reais, Ctrl+clique abrindo o navegador, barra de formatação com o mouse — no app de verdade.
- Tema claro do editor.
- Notas reais do dono (ele vai trazer do Raycast).

## Decisões

D-044 a D-050.

## Sugestões fora do escopo

- M2: tela de histórico lendo `note_versions` (os originais guardados já estão lá).
- M2: tabelas (extensão de tabela + testes de ida e volta).
- Tiptap é Beta no Markdown: a cada atualização de versão, rodar a bateria de ida e volta antes.

## Skills usadas

Nenhuma.

## Precisa do dono

1. **Memória:** a meta de 100 MB (D-020) virou ~110 MB com o editor, mesmo com o modo econômico. Aceitar ~112 MB como nova meta (o Raycast usa 635 MB) ou pedir que eu procure mais cortes antes do merge?
2. **Ok para o merge** (risco Alto).
3. Teste à mão: `/` (menu perto do cursor), colar um script do PowerShell com `#` e recuo, Ctrl+clique num link, tema claro.

## Análise do executor

- **Onde discordo do plano original:** confiei demais na extensão Beta de Markdown. A revisão mostrou que testar só Markdown → Markdown não basta; o certo é documento → Markdown → documento, e isso virou regra (D-045).
- **Riscos adiante:** atualizar o Tiptap pode desfazer as proteções (são substituições de partes da extensão Beta). Os testes falham se isso acontecer.
- **Nota de confiança:** 4/5 para o editor; 5/5 para "nada se perde" (dupla proteção: escape + cópia antes de gravar).
