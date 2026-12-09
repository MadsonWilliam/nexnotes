# Relatório — M4 Segurança dos dados

**Status:** Concluído no código e nos testes automáticos. **Falta o e2e no executável** (8 cenários; usa a tela e o teclado e só roda com o ok do dono). Aguarda o ok do dono para o merge (risco **Crítico**).

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Um backup por dia, conferido, com rotação 7 + 4, sem timer parado | ✅ Testes com relógio injetado (dias, semanas, ano bissexto, relógio adiantado e atrasado); a cópia só entra depois de conferida. Disparo ao iniciar e ao esconder; nenhum timer. ⏳ e2e cenário 8 |
| 2 | Restaurar nunca perde o estado atual | ✅ O banco atual é movido (com o WAL) para "antes de restaurar" com o banco fechado; troca atômica; se falhar, o atual volta. Testes: restaurar por cima, numa máquina limpa, da pasta extra, esperando um comando em uso, recusando arquivo ruim e nome fora da pasta |
| 3 | Exportar e importar devolvem o mesmo texto | ✅ Teste exportar → importar (acentos, emoji, títulos repetidos e com `\ : ?`, código) |
| 4 | Pasta extra indisponível não quebra nada | ✅ Erro vira aviso na tela de Dados; a cópia no PC é feita do mesmo jeito |
| 5 | Duas revisões independentes, ok do dono | ✅ Segurança e regressão; 1 Alto e 8 Médios corrigidos (abaixo). ⏳ ok do dono |
| 6 | Memória e atalho na meta | ✅ Memória escondida: mediana **111,6 MB** (14 medições). ⏳ Tempo do atalho (mostra a janela) |

## O que foi feito

- **Backup automático diário**, conferido, com rotação 7 diárias + 4 semanais (D-065).
- **Cópia extra** opcional numa pasta escolhida; os backups dela aparecem para restaurar, o que serve para um PC novo (D-066).
- **Restaurar** com confirmação (mostra quantas notas o backup tem, foco em "Cancelar"); o estado atual fica guardado; as configurações continuam as de agora (D-067).
- **Exportar** todas as notas para uma pasta nova (um `.md` por nota, Lixeira à parte) e **importar** `.md`/`.txt` como notas novas (D-068).
- Aba **Dados** nas Configurações, com aviso de que os backups guardam também o que foi apagado.
- Seletores nativos do Windows pelo plugin oficial de diálogo, só pelo Rust (D-069).

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` (ESLint, `tsc`, Vitest) | ✅ 275 (eram 264 no M3) |
| `cargo test` | ✅ 98 (eram 78) |
| `cargo fmt --check`, `clippy --all-targets -D warnings` | ✅ |
| Build de release 0.7.0 | ✅ |
| e2e `scripts/e2e-persist.ps1` (8 cenários; novo: backup diário no executável) | ⏳ aguarda o ok do dono |

## Desempenho

| Medida | Meta | M3 | M4 |
|---|---|---|---|
| Instalador | ≤ 10 MB | 2,29 MB | **2,37 MB** (+70 KB do plugin de diálogo) |
| Memória escondida | ≤ 112 MB | mediana 111,7 | **mediana 111,6** (109,7 a 116; 14 medições) |
| Backup de um banco de 50 MB (5 000 notas de 10 KB) | não travar | — | **158 ms** copiando + **46 ms** conferindo |
| Atalho até visível | mediana ≤ 120 ms | 10,7 ms | ⏳ |

## Defeitos achados pelas revisões independentes e corrigidos

**Revisão de regressão (perda de dados):**

| Gravidade | Achado | Correção |
|---|---|---|
| **Alta** | Durante um restaurar, Ctrl+N ou a captura rápida podiam criar uma nota gravada entre a cópia de segurança e a troca: a nota se perderia | Restaurar é ação exclusiva na tela; no Rust, a cópia do estado atual e a troca acontecem com o banco **fechado** (o atual é movido, não copiado). Teste: Ctrl+N durante o restaurar não faz nada |
| Média | Relógio adiantado uma vez fazia um backup a cada esconder | Cópias com data no futuro não contam como "a mais nova" nem são apagadas. Teste |
| Média | Esconder durante um restaurar podia travar a janela | O lugar da janela é salvo fora da thread da tela. |
| Média | Restaurar que trocou o arquivo mas não reabriu o banco dizia "falhou" | Mensagem própria e a tela recarrega mesmo assim. Teste |
| Média | Testar vários restaurar seguidos podia apagar o único estado com o trabalho recente | Cópias "antes de restaurar" ficam 30 dias. Teste |
| Baixa | `-wal` antigo apagado sem conferir; mensagem "em uso por outro processo" no tempo limite; "Backup feito" sem ter feito | WAL movido junto, nunca apagado; mensagens corretas |

**Revisão de segurança:**

| Gravidade | Achado | Correção |
|---|---|---|
| Média | Restaurar com o banco atual ilegível copiava só o `.db`, perdendo o que estava no WAL | O banco é movido com o `-wal`/`-shm`. Teste |
| Média | Backup falhando (disco cheio) tentava de novo a cada esconder | Espera 6 h antes de tentar de novo sozinho |
| Média | Relógio adiantado (mesmo achado acima) | Idem |
| Média | Restaurar 6 vezes apagava a cópia mais antiga "antes de restaurar" | 30 dias (idem) |
| Baixa | Configurações regravadas fora de transação | Uma transação |
| Baixa | Backup de outro PC podia apontar a pasta extra para outro lugar | Ao restaurar sem conseguir ler o banco atual, a pasta extra é desligada |
| Baixa | Nomes reservados do Windows incompletos; uma nota que não grava abortava a exportação inteira | `CONIN$`, `CONOUT$`, `COM¹`…; a nota é pulada e listada. Teste |
| Baixa | Importar lia o arquivo inteiro antes de checar o tamanho | Lê no máximo o limite |
| Baixa | Backups guardam o que foi apagado | Aviso na tela e no M4.md |

**Conferido sem problema pelas revisões:** a tela não recebe permissão para abrir seletores nem ler caminhos; restaurar só aceita nomes da pasta de backups (ou da pasta extra); a rotação só apaga nomes do próprio app; backup de versão antiga do app passa pela migration com cópia antes; saves atrasados depois da troca viram nota nova (nunca sobrescrevem).

## O que não foi verificado

- e2e no executável e o tempo do atalho (aguardam o ok do dono).
- No app de verdade: os seletores de pasta e arquivo; restaurar pela tela; exportar e importar com arquivos reais; pasta extra no OneDrive.
- Dois PCs usando a mesma pasta extra: a rotação de um pode apagar cópias do outro. Registrado; usar uma pasta por PC.

## Decisões

D-065 a D-069.

## Sugestões fora do escopo

- Backup criptografado (para a pasta extra na nuvem).
- "Apagar backups" ao esvaziar a Lixeira, para quem apaga algo sensível.
- Uma subpasta por PC na pasta extra.

## Skills usadas

Nenhuma.

## Precisa do dono

1. **Ok para rodar o e2e e a medição do atalho** (usam a tela e o teclado por uns 2 minutos).
2. **Ok para o merge** (risco Crítico).
3. Teste à mão: Configurações > Dados > "Fazer backup agora", "Escolher pasta…" (OneDrive), "Exportar tudo…".

## Análise do executor

- **Onde discordo do plano original:** o plano dizia "o banco atual vira backup antes de restaurar" como uma cópia; a revisão mostrou que copiar com o banco aberto deixa uma janela de perda. Mover com o banco fechado é o certo.
- **Riscos adiante:** restaurar é a operação mais delicada do app; os testes cobrem os caminhos em Rust e na tela, mas o clique real ainda não foi feito.
- **Nota de confiança:** 4/5 (falta o e2e e o uso real).
