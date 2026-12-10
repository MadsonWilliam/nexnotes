# Relatório — M5 Versão 1.0

**Status:** Entregue. Merge no PR #13 (ok do dono, CI verde); tag `v1.0.0` criada com o ok do dono; workflow de release com sucesso; release **publicada** em 2026-12-09 pelo dono. O `latest.json` público responde (versão 1.0.0) e o instalador baixa pela mesma URL e cabeçalho que o app usa, idêntico ao link público (SHA-256 `204F40C7…`). Manifesto do winget gerado a partir do instalador publicado e validado (`winget validate`); licença `Proprietary` (D-077). Manifesto (schema 1.28) enviado ao `microsoft/winget-pkgs` com o ok do dono: PR microsoft/winget-pkgs#501875, aguardando a validação e a revisão deles (e a assinatura do CLA da Microsoft pelo dono, se o robô pedir).

## Critérios de aceite

| # | Critério | Resultado |
|---|---|---|
| 1 | Uma tag gera a release com instalador, `latest.json` assinado e notas da versão | ✅ Workflow `release.yml` pronto. ✅ A assinatura foi testada localmente com a mesma chave (gera o `.sig`). ⏳ A primeira execução de verdade acontece com a tag `v1.0.0` |
| 2 | O app avisa de uma versão nova e só instala com o clique; salva a nota antes; recusa assinatura errada | ✅ Testes de tela: aviso, "Atualizar agora" salva antes e trava o editor durante o download, falha ao salvar impede a instalação, "Depois" esconde. Assinatura: conferida pelo plugin oficial com a chave pública embutida. ⏳ Uma atualização real (1.0.0 → 1.0.1) só pode ser testada depois da primeira release publicada |
| 3 | `winget validate` passa; instalar e desinstalar | ✅ `winget validate`: "Êxito na validação do manifesto". ⏳ Instalar pelo manifesto exige a release publicada (o hash é o do `.exe` da release) |
| 4 | Metas de desempenho | ✅ Com a nova meta de memória decidida pelo dono (D-073). Números abaixo |
| 5 | Revisões de acessibilidade e de segurança com achados reais corrigidos | ✅ Abaixo |

## O que foi feito

- **Atualização automática** (`tauri-plugin-updater`, chave própria, D-070/D-071): consulta ao iniciar e ao mostrar, no máximo uma vez por dia, desligável; aviso "Versão X disponível" com **Atualizar agora** e **Depois**; "Procurar atualização" em Configurações > Sistema. Nunca consulta em testes nem em build de depuração.
- **Release automática** por tag (`.github/workflows/release.yml`): confere versão e testes, gera e assina, cria a release como **rascunho** com as notas do CHANGELOG.
- **winget**: `scripts/winget-manifest.ps1` gera e valida o manifesto (`MadsonWilliam.NexNotes`, apelido `nexnotes`, D-072).
- **README** de instalação, atualização, onde ficam as notas e atalhos.
- `measure.ps1 -Notes 1000` (com `scripts/seed-notes.py`, só em pasta de teste) para medir com notas reais.
- Versão **1.0.0**.

## Testes executados

| Suíte | Resultado |
|---|---|
| `pnpm check` | ✅ 283 (eram 275 no M4) |
| `cargo test` | ✅ 99 |
| `cargo fmt --check`, `clippy -D warnings` | ✅ |
| `pnpm audit --prod` | ✅ sem vulnerabilidades |
| e2e `scripts/e2e-persist.ps1` no build 1.0.0 | ✅ 8/8 |
| `winget validate` | ✅ |

## Desempenho (seção 6 do BLUEPRINT)

| Medida | Meta | Resultado |
|---|---|---|
| Instalador | ≤ 10 MB | **3,05 MB** (era 2,37: +0,7 MB do plugin de atualização) |
| Memória escondida, nota aberta, 1 000 notas | ≤ 125 MB (D-073) | **mediana ~122 MB** (118,5 a 123,6; 9 medições) |
| Memória aberta, 1 000 notas | ≤ 130 MB | **119 MB** |
| CPU parada | ~0 % | **0,04 a 0,09 %** |
| Atalho até visível e com foco | mediana ≤ 120 ms | **10,4 ms** (pior 33,5; foco 10 de 10) |
| Início até a janela existir | ≤ 1 s | **79 ms** |
| Modo econômico | — | ~6 MB, 1 processo |

**Achado da medição:** até o M4 a memória escondida era medida com a pasta de dados vazia, isto é, sem nenhuma nota aberta (~111 MB). Com uma nota real o editor montado custa ~+7 MB. O dono decidiu a nova meta (D-073).

## Revisão de segurança (independente)

Nenhum achado Crítico ou Alto. Corrigidos:

| Gravidade | Achado | Correção |
|---|---|---|
| Média | Ações de terceiros por tag mutável no job que recebe a chave de assinatura | Fixadas por commit (SHA) (D-075) |
| Média | Scripts de instalação de dependências no job que assina | `pnpm install --ignore-scripts` |
| Média | Texto digitado durante o download da atualização podia se perder (o instalador fecha o app) | Atualizar é ação exclusiva: editor travado até o fim. Teste |
| Baixa | Nome da tag interpolado dentro de script | Variável de ambiente + validação `^v\d+\.\d+\.\d+$` |
| Baixa | Delimitador fixo no `GITHUB_OUTPUT` | Delimitador aleatório |
| Baixa | Versão conferida só no `tauri.conf.json` | Os três arquivos |

**Aceitos (registrados):** a chave não tem senha (D-071; quem tiver o segredo já pode assinar); um `latest.json` falso apontando para um instalador antigo assinado exige acesso à conta do GitHub (proteger a conta com 2FA); mensagens de erro da atualização mostram o erro do plugin (só para o próprio usuário). Sugestão: proteger o segredo com um *environment* do GitHub com aprovação manual.

## Revisão de acessibilidade (independente)

Corrigidos:

| Gravidade | Achado | Correção |
|---|---|---|
| **Alta** | Botões invisíveis (fixar, Lixeira) recebiam foco pelo Tab em cada linha da busca e entravam no nome da opção | Fora do Tab e do leitor de tela; o teclado usa Ctrl+Shift+P e Ctrl+Delete (D-076). Teste |
| Média | Anel de foco abaixo de 3:1 em 5 dos 6 temas | Anel opaco na cor de destaque (já garantida ≥ 3:1) |
| Média | Linha ativa das listas e menus quase invisível | Barra de destaque à esquerda |
| Média | Avisos inseridos já com texto podiam não ser lidos; "Salvando…/Salvo" interrompia a cada pausa | Região viva fixa para os avisos; só o erro de salvar é anunciado |
| Média | Fechar um aviso deixava o foco no vazio | Volta para a nota. Teste |
| Média | Texto da confirmação de restaurar não era lido | Região de status |
| Média | Sem zoom da interface | Ctrl + e Ctrl − ligados |
| Baixa | "Copiado" do bloco de código não era anunciado; nota fixada não era dita na busca; fechar aviso pequeno | Corrigidos |

**Ficam para depois (registrados):** menu `/` sem `aria-activedescendant` (setas não anunciadas pelo leitor); botões que ficam desativados com o foco neles; lista do histórico sem setas; quantidade de resultados da busca não anunciada. Nenhum impede o uso só com teclado.

## O que não foi verificado

- Primeira execução do workflow de release (precisa da tag).
- Atualização real 1.0.0 → 1.0.1 (precisa de uma release publicada).
- Instalar e desinstalar pelo winget (precisa da release; o hash é do `.exe` publicado).
- Leitor de tela de verdade (Narrador/NVDA): as correções seguem o padrão ARIA, mas não foram ouvidas.

## Decisões

D-070 a D-076.

## Precisa do dono

1. **Ok para o merge** (risco Alto).
2. Depois do merge, **ok para criar a tag `v1.0.0`**: o workflow gera a release como rascunho; você confere e publica.
3. ~~Licença~~: Proprietary (D-077). ~~Enviar ao winget~~: enviado (microsoft/winget-pkgs#501875). Se o robô do winget pedir, **assinar o CLA da Microsoft** no próprio PR (é um aceite de termos: só o dono faz).

## Análise do executor

- **Onde discordo do plano original:** o plano não previa que medir com a pasta vazia escondia o custo do editor; a medição com notas reais deveria existir desde o M1.
- **Riscos adiante:** a chave de assinatura é a peça que não pode se perder (cópia em `%USERPROFILE%\.nexnotes-keys\`); sem ela, as instalações existentes não recebem atualizações.
- **Nota de confiança:** 4/5 (falta a primeira release real e a atualização ponta a ponta).
