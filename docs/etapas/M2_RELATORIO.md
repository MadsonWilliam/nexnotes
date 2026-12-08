# Relatório — M2 Organização

**Status:** Concluído. Aguarda o ok do dono para o merge (risco Alto).

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Trocar de nota nunca perde o texto da anterior | ✅ Testes de ordem (salvar antes de trocar) para nova, duplicar, abrir, voltar/avançar, Lixeira e restaurar versão; editor somente leitura durante a troca (D-054). e2e cenário 6 (Ctrl+N entre duas notas) ✅ |
| 2 | Busca por palavra sem acento, prefixo, tag e aproximação no título; 5 000 notas em ≤ 50 ms (release) | ✅ Testes com banco real; teste de 5 000 notas passa no limite de 50 ms em release (duas buscas somadas) |
| 3 | Nada é apagado sem confirmação, exceto a purga de 30 dias | ✅ Confirmação na Lixeira com o foco em "Cancelar"; purga não roda com o relógio atrasado (D-052) |
| 4 | Restaurar uma versão nunca perde o texto atual | ✅ Texto atual vira versão "antes de restaurar" na mesma transação; teste de tela confere a ordem |
| 5 | Tudo só com teclado | ✅ Ctrl+N/P/K/D/[/], Ctrl+Shift+P (também na linha da busca), Ctrl+Delete na busca, setas/Enter/Esc nas listas |
| 6 | Revisão independente com achados reais corrigidos | ✅ 2 Altos, 3 Médios e os Baixos listados abaixo, cada um com teste |
| 7 | Memória escondida ≤ 112 MB | ⚠️ Mediana **111,9 MB** em 7 medições, mas 3 delas deram ~114 MB (ver Desempenho) |

## O que foi feito

- **Várias notas:** nova (Ctrl+N), duplicar (Ctrl+D), voltar/avançar (Ctrl+[ e Ctrl+]). Trocar de nota salva a anterior antes, e só troca se ela estiver gravada.
- **Busca (Ctrl+P):** fixadas e recentes sem texto; com texto, FTS5 sem acento com trecho destacado, mais aproximação no título ("pagnt" acha "Pausa do agente"); `#tag` filtra. Na linha: fixar e mandar para a Lixeira.
- **Paleta de comandos (Ctrl+K)** com todas as ações e os atalhos.
- **Fixar** (Ctrl+Shift+P), com marca no título.
- **Tags** `#palavra` (D-055), guardadas na mesma transação da nota; notas antigas recebem as tags uma vez (migration v3).
- **Lixeira** com restaurar e excluir para sempre; 30 dias.
- **Histórico** com lista, prévia e restaurar; uma versão a cada 10 minutos de edição; retenção de 30/90 dias (D-052).
- **Tabelas:** avaliadas e adiadas (D-053).

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 244 (eram 224 no M1) |
| `cargo test` | ✅ 66 (eram 50) |
| `cargo fmt`, `clippy --all-targets -D warnings` | ✅ |
| Busca com 5 000 notas, release | ✅ < 50 ms |
| e2e `scripts/e2e-persist.ps1` no build 0.5.0 (6 cenários, novo: Ctrl+N entre duas notas) | ✅ 6/6 |

## Desempenho

| Medida | Meta | M1 | M2 |
|---|---|---|---|
| Instalador | ≤ 10 MB | 2,23 MB | **2,26 MB** |
| Memória escondida (7 medições, `measure.ps1 -MemoryOnly`) | ≤ 112 MB (D-051) | 110,6 MB | **mediana 111,9 MB**; 110,8 ×3, 111,9, 113,9, 114,2, 114,3 |
| Busca, 5 000 notas (release) | ≤ 50 ms | — | ✅ dentro |

As medições se dividem em dois grupos (~110,8 e ~114 MB) sem mudança no app entre elas; a diferença está nos processos do WebView2. Os diálogos novos (busca, paleta, Lixeira, histórico) só carregam quando abertos, como os do E03 (D-042).

## Defeitos achados pela revisão independente e corrigidos

| Gravidade | Achado | Correção |
|---|---|---|
| **Alta (H1)** | Toda nota protegida pela rede do M1 (original guardado esperando) **bloqueava a troca de nota**, mesmo sem edição | Original pendente não conta como "não salvo": só importa antes de uma gravação por cima. Teste no `AutoSaver` |
| **Alta (H2)** | Texto digitado entre "salvou" e "a próxima nota abriu" podia ir para a nota errada ou se perder | Troca exclusiva com editor somente leitura até a próxima nota abrir, e conferência síncrona de que a atual está gravada antes de mostrar a outra (D-054). Teste prova que falha sem a correção |
| Média (M1) | Ctrl+Shift+P na busca fixava a nota aberta, não a linha destacada; a marca de fixada não acompanhava | Com diálogo aberto, só Ctrl+P e Ctrl+K são globais; a busca avisa a tela ao fixar. Teste |
| Média (M2) | Tag com `_` ou `-` se perdia: o editor grava `\_` e `\-` | Extrator aceita o escape dentro da tag. Teste com a saída real do editor |
| Média (M3) | "Excluir para sempre" vinha com o foco: Enter apagava | Foco no "Cancelar". Teste |
| Baixa (L1) | Mandar para a Lixeira uma nota nova recém-digitada lia o id antes de salvar | Id lido depois de salvar. Teste |
| Baixa (L2) | "Voltar" a partir de uma nota nova não ia para a nota de antes | Corrigido |
| Baixa (L3) | Fixar deixava o editor somente leitura e aceitava cliques repetidos | Fixar não troca de nota: só um pedido por vez, editor livre |
| Baixa (L5) | Lista de comandos recriada a cada tecla | `useMemo` |
| Baixa (L6) | Relógio atrasado: purga podia apagar por idade errada; versão com data futura bloqueava o histórico | Purga não roda com o relógio antes da gravação mais recente; versão futura não bloqueia. Testes |
| Baixa (L8) | Texto do M2.md diferente do feito (exclusão em lote, tabelas) | Atualizado |
| Baixa (L9) | Erro antigo da busca continuava na tela depois de dar certo | Limpo no sucesso |
| Baixa (L10) | Decisões sem registro | D-052 a D-055 |
| Baixa (L11) | Faltavam testes (confirmação, Ctrl+Shift+P na busca, troca, nova + Lixeira) | 6 testes de tela novos |

**Achado depois da revisão:** se uma troca terminasse na hora (abrir a nota já aberta), o editor poderia ficar somente leitura. Agora a troca sempre devolve o editor no fim. O teste novo passa com e sem essa proteção (o React não juntou os estados no teste), então ela fica como garantia extra.

**Fora deste relatório:** os itens L4 e L7 da revisão ficaram fora do resumo desta sessão e não foram conferidos de novo aqui.

## O que não foi verificado

- Uso real com o mouse: menu ⋯, linhas da busca, tela do histórico, tema claro das listas novas.
- Notas reais do dono.

## Decisões

D-052 (retenção e relógio), D-053 (tabelas adiadas), D-054 (troca exclusiva), D-055 (tags).

## Precisa do dono

1. **Memória:** mediana dentro da meta (111,9 MB), mas 3 de 7 medições passaram (~114 MB). Aceitar assim ou eu procuro o que cortar antes do merge.
2. **Ok para o merge** (risco Alto).

## Análise do executor

- **Onde discordo do plano original:** tabelas não deveriam ter entrado no M2 como "se der"; a extensão Beta ainda perde conteúdo dentro de células.
- **Riscos adiante:** a troca de nota é a parte mais delicada (H2). Os testes cobrem todas as entradas (nova, duplicar, abrir, voltar/avançar, Lixeira, restaurar), e o e2e passou no app de verdade.
- **Nota de confiança:** 4/5 (memória no limite).
