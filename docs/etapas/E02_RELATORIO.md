# Relatório — E02 Dados

**Status:** Concluída e na `main` (PR #3, 2026-12-08), com ok do dono e CI verde (build 6 min 50 s).

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Texto igual depois de matar o processo (perda máxima: os últimos 300 ms) | ✅ e2e cenário 1, 3 de 3 rodadas |
| 2 | Sair pela bandeja não perde nada | ✅ e2e cenário 3 (`--quit` 50 ms depois de digitar, mesmo caminho da bandeja), 3 de 3. Rascunho de emergência gravado antes de sair (achado Alto da revisão, corrigido) |
| 3 | Abre na última nota editada | ✅ e2e cenário 2 + testes Rust e de tela |
| 4 | Nota vazia não vira registro | ✅ testes Rust e de tela (inclui BOM, NEL e só quebras de linha) |
| 5 | Banco corrompido não impede abrir; original preservado | ✅ e2e cenário 4 + testes (página danificada, lixo, WAL junto, versão mais nova recusada) |
| 6 | Falha de gravação avisada e texto preservado | ✅ testes: rascunho, novas tentativas pelo relógio, erro permanente, aviso quando nem o rascunho grava |
| 7 | Testes verdes; orçamento dentro de D-020 | ✅ testes. ⚠️ memória escondida: 101,1 MB (meta 100) |
| 8 | Duas revisões independentes, achados reais corrigidos | ✅ (abaixo) |

## O que foi feito

- **Banco** (`src-tauri/src/db/`): SQLite 3.54 embutido, WAL + `synchronous=FULL` + bloqueio exclusivo, migrations por `user_version` em transação, cópia antes de migrar, quarentena de arquivo danificado (renomeia `-wal`/`-shm` antes e desfaz se falhar), versão mais nova recusada pelo cabeçalho.
- **Notas** (`db/notes.rs`): criar, salvar com `rev`, abrir, última nota, listar paginado, Lixeira e restaurar, índice de busca FTS5 por gatilhos (pronto para o M2), limite de 10 MB por nota.
- **Comandos** (`commands.rs`): fora da thread da tela; o banco reabre sozinho se estava travado; portão de saída que espera a tela salvar (e ignora um segundo "Sair").
- **Tela** (`src/lib/autosave.ts`, `startup.ts`, `App.tsx`): salvar 300 ms depois de parar de digitar, ao perder o foco, ao esconder e ao sair; gravações em fila; **rascunho de emergência antes de cada gravação**; novas tentativas com espera crescente; conflito vira nota nova; rascunho reaplicado ao abrir; indicador "Salvo / Salvando… / Não salvo".
- `nexnotes.exe --quit`; `NEXNOTES_DATA_DIR` para testes.
- `scripts/e2e-persist.ps1` (ponta a ponta) e `scripts/measure.ps1` agora sempre em pasta temporária.

## Testes executados

| Suíte | Resultado |
|---|---|
| `cargo test` (banco real em pasta temporária) | ✅ 44 |
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 47 |
| `cargo fmt --check`, `cargo clippy -D warnings` | ✅ |
| Checagem por mutação (código quebrado de propósito) | ✅ esconder antes de salvar → 4 testes falham; sem novas tentativas → 5; rascunho depois da gravação → 1 |
| `scripts/e2e-persist.ps1` no executável de produção | ✅ 5 cenários × 3 rodadas = 15/15 |
| `scripts/measure.ps1` | ✅ (abaixo) |

## Desempenho (executável de produção)

| Medida | Meta (D-020) | E01 | E02 |
|---|---|---|---|
| Instalador | ≤ 10 MB | 1,23 MB | **1,77 MB** (SQLite embutido) |
| Memória privada escondida | ≤ 100 MB | 100,5 MB | **101,1 MB** ⚠️ |
| Memória privada aberta | ≤ 130 MB | 101,3 MB | **101,9 MB** |
| CPU parada | ~0 % | 0,04 % | **0,05 %** |
| Atalho até visível + foco (mediana / pior) | ≤ 120 / ≤ 150 ms | 117 / 167 ms | **85 / 115 ms** |

A memória escondida passou 1 MB da meta. O próprio NexNotes ocupa ~6,5 MB; o resto é o WebView2. Fica para o modo econômico (M3).

## Revisão independente

Duas revisões com contexto limpo: (1) perda de dados e segurança, (2) regressão. Nenhuma achou regressão da E01, falha de SQL injection ou permissão nova.

| Gravidade | Achado | O que foi feito |
|---|---|---|
| **Alta** | Sair/Esc com gravação lenta (> 1,5 s) fechava no meio: o texto não ia nem ao banco nem ao rascunho | ✅ Rascunho gravado **antes** de cada gravação e na hora de sair; apagado só depois da confirmação. Espera da saída: 4 s (tela) / 5 s (Rust). Teste + mutação |
| Média | Dois "Sair" seguidos fechavam sem esperar | ✅ Segundo pedido ignorado. Teste |
| Média | `measure.ps1` abriria o banco real do dono | ✅ Pasta temporária própria. Conferido: a pasta real nunca foi criada |
| Média | Banco travado na abertura ficava indisponível a sessão toda | ✅ Reabre na próxima tentativa. Teste |
| Média | Testes de ordem e de novas tentativas que passariam com o código errado | ✅ Reescritos + checagem por mutação |
| Média | Tempo cravado em teste de build de depuração (instável no CI) | ✅ Limites folgados fora do modo release |
| Baixa | Título e "em branco" diferentes entre Rust e tela (BOM, NEL) | ✅ Mesma regra nos dois, mesmos casos de teste |
| Baixa | Aviso de erro preso depois de desviar texto em branco | ✅ Teste |
| Baixa | Gravação antiga apagava o rascunho de digitação mais nova | ✅ Teste |
| Baixa | Banco fora do ar perdia o vínculo do texto com a nota (virava duplicata) | ✅ Vínculo mantido e reaberto. Testes |
| Baixa | Erro permanente (nota grande demais) tentava para sempre; falha do rascunho era silenciosa | ✅ Para e avisa. Testes |
| Baixa | Esconder atrasado podia esconder a janela reaberta | ✅ Cancelado ao reabrir. Teste |
| Baixa | `--quit` sem app aberto abria o app | ✅ Sai na hora. e2e cenário 5 |
| Baixa | Quarentena não atômica; versão mais nova poderia ir para quarentena | ✅ Testes |
| Baixa | e2e sem proteção contra NexNotes já aberto | ✅ Recusa rodar |

**Achado do executor durante as correções:** a lista usava o `trim()` do SQLite, que só tira espaços (nota só com quebras de linha aparecia na lista). Trocado por uma coluna `is_blank` calculada no Rust. Teste.

**Aceitos sem correção (registrados):**
- `PRAGMA quick_check` na abertura cresce com o tamanho do banco. Não medido com banco grande; medir no M2 com 10 000 notas.
- Se uma chamada ao Rust nunca responder, a fila de gravações fica parada (o rascunho de emergência continua sendo escrito a cada tecla enquanto houver erro, mas não nesse caso). Risco não reproduzido.
- Notas acima de ~5 milhões de caracteres não cabem no rascunho de emergência (limite do WebView2). Agora o app avisa.

## O que não foi verificado

- O "Sair" clicado na bandeja de verdade (o e2e usa `--quit`, que chama a mesma função).
- Gravação com disco realmente cheio ou pasta sem permissão (simulado nos testes de tela; não no Windows).
- Desligamento do Windows com o app aberto (fora do controle do app; perda máxima esperada: 300 ms digitados).

## Decisões tomadas

D-028 a D-036 em `docs/DECISOES.md`.

## Sugestões fora do escopo

- No M4, um "Restaurar rascunho de emergência" visível em Configurações, além da reaplicação automática.
- No M3, o modo econômico para trazer a memória escondida para baixo de 100 MB com folga.

## Skills usadas

Nenhuma.

## Precisa do dono

1. ~~Ok para o merge da E02~~: dado em 2026-12-08.
2. Teste rápido seu (pendente): instalar o `src-tauri\target\release\bundle\nsis\NexNotes_0.2.0_x64-setup.exe` (ou rodar o `.exe`), escrever, fechar pela bandeja, abrir de novo. Com o Raycast aberto, o NexNotes vai avisar que o Alt + / está ocupado.

## Análise do executor

- **Melhorias por conta própria:** `--quit`, coluna `is_blank`, checagem por mutação, e2e que para se o foco sair.
- **Onde discordo do plano original:** a espera de 2 s para sair era curta para notas grandes; o que protege de verdade é o rascunho antes de gravar, não o tempo.
- **Riscos adiante:** o editor rico do M1 troca a `textarea` e reabre os caminhos de gravação; os testes da `AutoSaver` e o e2e precisam continuar passando.
- **Lição:** o teste de ponta a ponta com teclado simulado não pode rodar com alguém usando o PC. Agora ele detecta isso e diz "inconclusivo" em vez de mentir.
- **Nota de confiança:** 4/5. O caminho de gravação foi revisado duas vezes e testado de ponta a ponta; falta o teste manual do dono pela bandeja.
