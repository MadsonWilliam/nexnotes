# Relatório — Versão 1.1 (ícone e boas-vindas)

Risco: **Média** (tela nova e um ajuste no início do app; não mexe em gravação de notas).

**Status:** Entregue. e2e 8/8; merge no PR #15 (ok do dono, CI verde); tag `v1.1.0` e release publicada com o ok do dono em 2026-12-10. O `latest.json` público anuncia a 1.1.0 e o instalador baixa pelo caminho do app. Manifesto do winget 1.1.0 gerado do instalador publicado e validado.

## Pedido do dono

1. Ícone próprio (o padrão parecia amador).
2. Manter Alt + / e deixar escolher outro atalho já no primeiro acesso.
3. Boas-vindas no primeiro acesso, que também possa ser reaberta.
4. Aviso honesto sobre memória e processador (parado e em uso), comparando com o Bloco de Notas do Windows.

## O que foi feito

- **Ícone:** três propostas (A: folha com "/", B: monograma N, C: tecla "/"); o dono escolheu a **B** (D-078). Aplicado em todos os tamanhos (`.ico` 16 a 256 px, PNGs); conferido extraindo o ícone do `nexnotes.exe` gerado. Fonte em `design/app-icon.svg`.
- **Boas-vindas** (D-079), em 3 passos:
  1. **Atalho:** explica o Alt + / e o Esc; campo para trocar o atalho na hora (mesmo caminho seguro das Configurações: só vale se o Windows aceitar); se outro programa (ex.: Raycast) já usa o atalho, o aviso aparece aqui.
  2. **Leveza:** tabela com memória e tempo para abrir (NexNotes escondido, no modo econômico, e o Bloco de Notas), o que acontece parado, em uso e com muitas notas, e o modo econômico para ligar ali mesmo.
  3. **Pronto:** atalhos principais, o menu `/`, iniciar com o Windows e atualização.
  - Abre sozinha só no primeiro início (o Rust mostra a janela, que normalmente inicia escondida); fecha de vez ao concluir; reabre no menu ⋯ e na paleta ("Boas-vindas e dicas"). Nunca aparece nos testes.
- Versão **1.1.0**.

## Medições (D-080)

| Medida | Resultado |
|---|---|
| NexNotes 1.1.0 escondido, 1 000 notas, nota aberta | 118,2 a 121,5 MB (4 medições) → "~120 MB" |
| NexNotes no modo econômico | 6,6 MB, 1 processo |
| NexNotes, atalho até a janela | ~10 ms (medido na 1.0.0: mediana 10,4 ms) |
| Bloco de Notas do Windows 11 (11.2609), aberto, documento vazio | **145,4 MB** de memória privada, 1 processo (1 medição, com o ok do dono) |
| Instalador | 3,03 MB |

**Ocorrência na medição do Bloco de Notas:** ao fechar a janela que eu abri, o título era "* j - Bloco de notas": um "j" tinha sido digitado nela (provavelmente uma tecla do dono enquanto ela estava com o foco). A janela não fechou pelo pedido normal e foi encerrada; esse "j" não salvo foi descartado. Só a janela aberta para medir foi fechada.

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` | ✅ 286 (eram 283) |
| `cargo test` | ✅ 100 |
| `cargo fmt --check`, `clippy -D warnings` | ✅ |
| Build de release 1.1.0 | ✅ |
| e2e no executável 1.1.0 | ✅ 8/8 (a primeira rodada deu "inconclusivo" no cenário 7 porque o foco saiu do app durante a digitação; rodado de novo sem interferência) |

Novos testes: boas-vindas abre sozinha no primeiro início, troca o atalho, liga o modo econômico, fecha de vez ao concluir; não abre depois, mas abre pela paleta; atalho ocupado explicado; no Rust, a regra do primeiro início (nunca nos testes, sem banco, nem depois de concluída).

## O que não foi verificado

- A tela de boas-vindas no app de verdade (o primeiro início real só acontece numa instalação nova ou ao atualizar da 1.0.0).
- O ícone no instalador NSIS e na barra de tarefas (conferido no executável).

## Decisões

D-078 a D-080.

## Precisa do dono

1. ~~Merge, tag e publicação~~: feitos.
2. Ver a atualização 1.0.0 → 1.1.0 no próprio PC (primeira atualização real pelo app).
3. winget: quando o PR da 1.0.0 (microsoft/winget-pkgs#501875) for aceito, avisar para eu enviar a 1.1.0 num PR novo (D-081).
