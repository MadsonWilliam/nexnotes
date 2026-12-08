# Relatório — E01 Fundação

**Status:** Concluída. Repositório público criado; o CI roda na PR da E01.

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | `pnpm tauri build` gera o instalador | ✅ `NexNotes_0.1.0_x64-setup.exe` |
| 2 | Alt + / mostra por cima com cursor pronto; Alt + / ou Esc esconde | ✅ com atalho de teste (Ctrl + Shift + /), 10 de 10 com foco. ⚠️ O Alt + / real não foi testado: o Raycast está aberto e ocupa esse atalho (ver "Precisa do dono") |
| 3 | Abrir duas vezes não cria duas janelas | ✅ instância única pelo plugin oficial (conferido por código e docs; não automatizado) |
| 4 | Bandeja mostra o app e "Sair" encerra | ⚠️ implementado; clique na bandeja não foi exercitado pelo executor |
| 5 | Instalador ≤ 10 MB; memória e tempo registrados | ✅ 1,23 MB; números abaixo |
| 6 | Lint, typecheck, clippy e testes verdes | ✅ |

## O que foi feito

- Tauri 2.13 + React 19 + Vite 8 + TypeScript 6, versões fixadas (`package.json`, `Cargo.lock`, `pnpm-lock.yaml`).
- Janela sem moldura, transparente, sempre por cima, fora da barra de tarefas, que começa escondida; fechar só esconde (D-017).
- **Atalho global próprio** (`src-tauri/src/hotkey.rs`) direto na API do Windows, pelo caractere "/" no layout atual (D-014). Escuta bloqueada em `GetMessageW`: zero CPU.
- Se o atalho estiver ocupado, a janela abre com o aviso em português (D-021).
- Bandeja com "Abrir NexNotes" e "Sair"; instância única.
- Tela provisória: título da primeira linha na barra, primeira linha em destaque, contador. Sem salvar (E02).
- CSP restrita; permissões mínimas (`core:default` + arrastar janela).
- CI (`.github/workflows/ci.yml`): lint, tipos, testes, `cargo fmt`, clippy, testes Rust, build e trava de 10 MB no instalador.
- `scripts/measure.ps1`: mede o orçamento de desempenho de forma repetível.

**Arquivos principais:** `src-tauri/src/{lib,hotkey,window}.rs`, `src-tauri/tauri.conf.json`, `src/App.tsx`, `src/lib/window.ts`, `scripts/measure.ps1`.
**Recursos criados fora do código:** Rust 1.100.1 instalado na máquina (com ok do dono). Nenhum servidor, nenhum serviço pago.

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 9 testes |
| `cargo test` | ✅ 13 testes |
| `cargo clippy --all-targets -D warnings` e `cargo fmt --check` | ✅ |
| `pnpm tauri build` | ✅ |
| `scripts/measure.ps1` no executável de produção | ✅ (abaixo) |
| Conferência visual (print da janela aberta) | ✅ cantos, sombra, título, contador |

## Desempenho (executável de produção, máquina do dono)

| Medida | Meta (D-020) | Medido |
|---|---|---|
| Instalador | ≤ 10 MB | **1,23 MB** |
| Memória privada escondida | ≤ 100 MB | **100,5 MB** (7 processos; o NexNotes em si: 6,4 MB) |
| Memória privada aberta | ≤ 130 MB | **101,3 MB** |
| CPU parada (10 s) | ~0 % | **0,04 %** |
| Atalho até visível e com foco | mediana ≤ 120 / pior ≤ 150 ms | **117 / 167 ms** |
| Início até a janela existir | — | 245 ms |

Referência na mesma máquina: **Raycast usa 635 MB** (11 processos).

O pior caso do atalho (167 ms) passou da meta de 150 ms em 1 de 10 rodadas. A medição inclui a sondagem do script, mas fica registrado: reavaliar no M3, junto com o modo econômico.

## Defeitos achados e corrigidos (cada um com teste)

1. **Atalho na tecla errada no ABNT2.** O plugin oficial do Tauri registraria Alt + ";". Trocado por registro próprio pelo caractere.
2. **`VkKeyScanW` respondia AltGr + Q para "/" no ABNT2.** "Alt + /" virava Ctrl + Alt + Q e roubaria o "/" digitado com AltGr + Q. Achado na medição, quando o atalho não respondia. Corrigido com busca da tecla sem AltGr e teste com layout ABNT2 simulado (`abnt2_slash_is_the_key_next_to_right_shift`). O mesmo padrão foi corrigido no script de medição.
3. **Memória 65% acima do necessário.** O processo de GPU do WebView2 ocupava 77 MB. `--disable-gpu` tirou 65 MB sem perda visual (D-019).

## O que não foi verificado

- O Alt + / real (o Raycast ocupa o atalho; não fechei o seu Raycast).
- Instalar pelo instalador (só rodei o executável; não instalei nada no seu Windows).
- Clique na bandeja, "Sair" e segunda instância, exercitados à mão.
- CI no GitHub (o repositório ainda não existe).

## Decisões tomadas

D-014 a D-021 em `docs/DECISOES.md`.

## Sugestões fora do escopo

- **Modo econômico (M3):** baixar a memória do WebView2 e suspendê-lo quando escondido (`MemoryUsageTargetLevel` e `TrySuspend` do WebView2), mirando ~60–70 MB escondido.
- **Ícone próprio** (o símbolo X da Nexium com uma folha) na E03; hoje está o ícone padrão do Tauri.

## Skills usadas

Nenhuma. Para a E03, sugiro `frontend-design`.

## Precisa do dono

1. **Testar o Alt + / de verdade:** saia do Raycast (ou troque o atalho dele), depois rode `src-tauri\target\release\nexnotes.exe` ou instale `src-tauri\target\release\bundle\nsis\NexNotes_0.1.0_x64-setup.exe`. Se o Raycast continuar aberto, o NexNotes abre avisando que o atalho está ocupado. Isso também é um teste válido.
2. ~~GitHub~~: respondido, repositório público `MadsonWilliam/nexnotes` (D-024).
3. ~~Commit~~: autorizado em 2026-12-08.

## Análise do executor

- **Melhorias por conta própria:** aviso de atalho ocupado; variável `NEXNOTES_HOTKEY` para medir sem brigar com outro app; trava de tamanho do instalador no CI.
- **Onde discordo do plano original:** a meta de 60 MB foi otimista demais para WebView2. Revisada com números (D-020).
- **Riscos adiante:** `--disable-gpu` pode pesar ao rolar notas enormes (medir no M1). O WebView2 é atualizado pelo Windows, então o consumo pode mudar sem mudarmos nada; o `measure.ps1` serve para conferir.
- **Nota de confiança:** 4/5. Falta o Alt + / real e a instalação, que só o dono pode conferir sem mexer no Raycast.
