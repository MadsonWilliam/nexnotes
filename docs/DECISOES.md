# NexNotes — Decisões

Formato: `D-NNN | data | decisão | motivo`. Nada se apaga: decisão nova substitui a antiga citando o número.

## Decididas pelo dono

| D | Data | Decisão | Motivo |
|---|---|---|---|
| D-001 | 2026-12-08 | Nome **NexNotes**; atalho padrão **Alt + /** | Pedido do dono |
| D-002 | 2026-12-08 | Prioridades: leveza, sempre por cima, 1ª linha é título, abrir na última nota, organização sem bagunça, muita personalização, transparência opcional, módulos de edição melhores (código, spoiler, marca-texto) | Pedido do dono, a partir do uso do Raycast Notes |
| D-022 | 2026-12-08 | Aprovada a stack proposta (D-004 a D-007): Tauri 2 + React + Tiptap + SQLite | "Aprovado, começar E01" |
| D-023 | 2026-12-08 | **Sem certificado de assinatura.** Distribuição pelo **winget** (manifesto no repositório e envio ao `microsoft/winget-pkgs` no M5), mais um script de instalação; o instalador `.exe` (NSIS) continua sendo gerado e publicado nas releases | Escolha de risco aceita pelo dono: o aviso do SmartScreen fica. Não insistir. O winget aponta para o `.exe` da release, então os dois caminhos usam o mesmo instalador |
| D-024 | 2026-12-08 | Repositório **público** no GitHub do dono (`MadsonWilliam/nexnotes`) | Pedido do dono. Revisa D-013: em repositório público o CI é gratuito e sem cota, então roda em toda PR para `main` e em push na `main` |
| D-025 | 2026-12-08 | **Cor própria e marcante** para o NexNotes (não o azul Nexium), no espírito do Raycast, com cor de destaque **personalizável**. O texto sobre qualquer cor escolhida é calculado automaticamente: claro sobre cor escura, escuro sobre cor clara, sempre com contraste AA | Pedido do dono. Substitui a parte de cor de D-010; as fontes de D-010 continuam. A proposta da cor sai na E03 |
| D-027 | 2026-12-08 | **A identidade visual da Nexium não é pública.** Os PDFs de marca ficam só na máquina (`docs/*.pdf` no `.gitignore`); o histórico do GitHub foi reescrito sem o arquivo | Pedido do dono |
| D-038 | 2026-12-08 | Cor padrão **Iris** (violeta `#A78BFA` no escuro, `#6D28D9` no claro, fundo índigo `#14122B`). Aurora e Ember entram como temas prontos | Escolha do dono entre três prévias (canvas "NexNotes — direções de cor") |
| D-026 | 2026-12-08 | **Sem importação do Raycast** | O dono vai higienizar e trazer as notas por conta própria. Exportar/importar Markdown (M4) continua |

## Propostas do executor (valem até o dono ajustar)

| D | Data | Decisão | Motivo |
|---|---|---|---|
| D-003 | 2026-12-08 | **Sem staging.** Testes locais fortes + teste de ponta a ponta do instalador | App pessoal, uma máquina, sem servidor (PLAYBOOK, ficha da seção 1, opção b) |
| D-004 | 2026-12-08 | **Tauri 2** (núcleo Rust + WebView2 do Windows), não Electron | Electron carrega um navegador inteiro (~150–300 MB de memória, instalador ~80 MB). Tauri usa o WebView2 já presente no Windows 11: instalador de poucos MB e CPU parada. Nativo puro (WinUI) seria mais leve, mas um editor rico com código colorido, spoiler e Markdown custaria meses |
| D-005 | 2026-12-08 | Tela em **React + Vite + TypeScript**, Tailwind com tokens próprios, Radix só onde precisa | O peso real está no WebView2, não no framework. React mantém o padrão da casa e tem o melhor suporte do Tiptap. Sem Next.js (não há servidor) |
| D-006 | 2026-12-08 | Editor **Tiptap (ProseMirror)**, guardando **Markdown** | Edição visual como no Raycast, extensões próprias (spoiler, marca-texto, código com copiar). Markdown evita prender as notas num formato fechado. Conferir na E01 a versão e a extensão de Markdown na documentação oficial |
| D-007 | 2026-12-08 | **SQLite** (WAL + FTS5) como armazenamento, com exportação para `.md` | Gravação atômica (não perde nota se o PC desligar), busca no texto todo muito rápida, histórico e Lixeira simples. Arquivos `.md` soltos seriam mais fáceis de abrir por fora, mas busca, histórico e gravação segura ficam piores |
| D-008 | 2026-12-08 | Sem pastas: **fixadas + recentes + tags `#`** | Pastas viram bagunça; tags no próprio texto organizam sem esforço |
| D-009 | 2026-12-08 | Spoiler `\|\|texto\|\|`, marca-texto `==texto==`, avisos `> [!NOTE]` | Sintaxes já conhecidas (Discord, Obsidian, GitHub): a nota continua legível fora do app |
| D-010 | 2026-12-08 | Identidade **Nexium**: ~~destaque #044965 (no escuro, uma variação mais clara a validar para contraste AA), neutros #3b3937 / #4a5c64 / #f4f4f4~~ (cor substituída por D-025). Glacial Indifference e League Spartan só na marca e nos títulos; texto das notas em fonte de leitura (Inter ou Segoe UI Variable, escolhível) | As fontes da marca são de display e cansam em texto longo. Fontes embutidas no app (nada baixado da internet) |
| D-011 | 2026-12-08 | Janela **escondida, não destruída**; "modo econômico" opcional libera a memória depois de um tempo escondida | Abrir em ≤ 100 ms exige a tela pronta; quem preferir menos memória escolhe o modo econômico |
| D-012 | 2026-12-08 | Sem telemetria; nenhum dado sai da máquina | App pessoal de notas; dados podem conter scripts e informações sensíveis |
| D-013 | 2026-12-08 | ~~CI no GitHub só na PR para `main`~~ (substituída por D-024) | ~~Runner Windows conta em dobro na cota grátis de repositório privado~~ |
| D-014 | 2026-12-08 | Atalho global registrado direto na API do Windows (`RegisterHotKey`), pelo **caractere**: a tecla que digita "/" sem modificador (ou só com Shift), nunca no teclado numérico nem com AltGr. Sem o plugin `global-shortcut` | O plugin mapeia "/" pela posição da tecla do teclado americano (`VK_OEM_2`). No ABNT2 do dono essa tecla digita ";", então "Alt + /" registraria Alt + ;. `VkKeyScanW` também não serve: no ABNT2 responde AltGr + Q (defeito achado na medição, virou teste). Também tira um plugin do app. Limite: trocar o layout do teclado com o app aberto só vale depois de reabrir |
| D-015 | 2026-12-08 | Rust compilado com `opt-level = "s"` (tamanho), LTO e `strip` | Instalador e memória menores; o núcleo quase não roda, então velocidade bruta não importa |
| D-016 | 2026-12-08 | Instalador NSIS por usuário, sem embutir o WebView2 (`webviewInstallMode: skip`) | Windows 11 já traz o WebView2; embutir o instalador dele estouraria o limite de 10 MB |
| D-017 | 2026-12-08 | Fechar a janela só esconde; sair é pela bandeja | É um app residente: o X não pode matar o atalho global |
| D-018 | 2026-12-08 | Identificador `solutions.nexium.nexnotes` | Segue o domínio `nexium.solutions` já usado pelo Nextask. Trocar depois exige migrar a pasta de dados |
| D-019 | 2026-12-08 | WebView2 com `--disable-gpu` (renderização por software) | Medido: memória privada escondida caiu de 165 para 100 MB (-40%), CPU parada igual, atalho igual e visual igual (transparência, cantos, sombra). Uma nota de texto não precisa de GPU. Reavaliar no M1 se a rolagem de notas enormes ficar pesada |
| D-020 | 2026-12-08 | Orçamento de memória revisado (substitui as linhas de memória do BLUEPRINT, seção 6): **escondido ≤ 100 MB e aberto ≤ 130 MB de memória privada**, somando todos os processos. Meta de atalho: **≤ 150 ms medidos** (mediana ≤ 120 ms) | A meta de 60 MB é inatingível com WebView2: só os 6 processos dele, vazios, somam ~94 MB. Referência medida na mesma máquina: Raycast com 635 MB. Próximo corte possível (memória baixa e suspensão do WebView2 quando escondido) entra no "modo econômico" (M3). O tempo medido inclui a sondagem do script |
| D-028 | 2026-12-08 | SQLite embutido no executável (`rusqlite` com `bundled`, SQLite 3.54 com FTS5), sem o plugin SQL do Tauri | Versão do SQLite fixa e conhecida (não depende do Windows), FTS5 garantido, e o banco fica só no Rust: a tela não manda SQL. Custo medido: instalador de 1,23 para 1,77 MB, memória igual |
| D-029 | 2026-12-08 | Banco em WAL com `synchronous = FULL` e `locking_mode = EXCLUSIVE`; o `rowid` das notas é uma coluna própria (`seq`) | FULL: salvar só responde depois de estar no disco. EXCLUSIVE: um segundo processo nunca grava no mesmo arquivo. `seq`: sem ela, um `VACUUM` pode renumerar linhas e desalinhar o índice de busca (inclusive nas cópias de backup) |
| D-030 | 2026-12-08 | Falha ao salvar → rascunho de emergência no `localStorage` do WebView, reaplicado na próxima abertura | Segunda cópia independente do banco: se o banco falhar (disco, permissão, arquivo travado), o texto ainda fica no disco |
| D-031 | 2026-12-08 | Conflito de versão ou nota que sumiu: o texto vira uma **nota nova**, nunca grava por cima | Entre perder a versão guardada ou duplicar texto, duplicar é o erro menos caro |
| D-032 | 2026-12-08 | Nota em branco nunca vira registro; nota que fica em branco continua guardada (só some da lista) | Sem lixo na lista e sem apagar nada por conta própria |
| D-033 | 2026-12-08 | `nexnotes.exe --quit` fecha o app aberto pelo mesmo caminho seguro da bandeja | Permite testar o "Sair" de ponta a ponta e, no M5, o desinstalador fechar o app sem perder texto |
| D-034 | 2026-12-08 | Scripts `.ps1` salvos em UTF-8 **com BOM** | O PowerShell 5.1 lê UTF-8 sem BOM como Windows-1252 e corrompe os acentos (achado no teste de ponta a ponta) |
| D-035 | 2026-12-08 | Coluna `is_blank` calculada no Rust; a migration v1 foi ajustada antes de ser publicada | O `trim()` do SQLite só tira espaços. A v1 ainda não estava na `main` nem instalada; daqui em diante, migration publicada não muda |
| D-036 | 2026-12-08 | Rascunho de emergência gravado **antes** de cada gravação; "Sair" espera até 4 s pela tela e o Rust até 5 s | Achado Alto da revisão independente: uma gravação lenta interrompida não podia perder o texto. Quem protege é o rascunho, não o tempo de espera |
| D-037 | 2026-12-08 | O e2e com teclado simulado digita tecla por tecla e para se o foco sair do NexNotes (resultado "inconclusivo") | Com alguém usando o PC, teclas reais se misturavam e teclas simuladas poderiam ir para outro programa |
| D-039 | 2026-12-08 | Fontes embutidas via `@fontsource` (só latino, pesos usados): League Spartan (títulos), Inter (texto), JetBrains Mono (código). Glacial Indifference fica de fora | As três são OFL. Glacial Indifference não tem licença clara para embutir; o nome "NexNotes" na marca pode usá-la como imagem depois |
| D-040 | 2026-12-08 | CSS com variáveis (`--nn-*`) e sem Tailwind; Radix só nos componentes com acessibilidade difícil (Select, menu, diálogo) | Tela pequena, poucas peças: Tailwind traria uma etapa de build e convenções para pouco ganho. Radix garante teclado e leitor de tela no que é difícil fazer à mão |
| D-041 | 2026-12-08 | Configurações guardadas no banco (`app_state`, chaves `setting.*`), não no `localStorage` | O `localStorage` some se a pasta do WebView for limpa; as configurações devem acompanhar o backup das notas (M4) |
| D-042 | 2026-12-08 | Diálogos (Aparência, vitrine) carregados só quando abertos (`React.lazy`) | Medido: memória escondida 105,3 → 102,4 MB. A janela passa o dia escondida; o que não aparece não deve ocupar memória |
| D-043 | 2026-12-08 | Tudo que mostra a janela em teste automático (prints, medição do atalho, e2e) só roda com o ok do dono; `measure.ps1 -MemoryOnly` mede sem mostrar a janela | O print tomou o foco enquanto o dono jogava |
| D-044 | 2026-12-08 | Editor Tiptap 3.35.2 com a extensão **oficial e Beta** de Markdown, **com rede de proteção**: nota cujo Markdown mudaria tem o original copiado para `note_versions` (migration v2) antes da primeira gravação; abrir nunca grava | Edição visual em Markdown sem escrever um parser; a Beta tem casos não documentados, então nada pode depender só dela |
| D-045 | 2026-12-08 | Proteções próprias sobre a Beta: começo de linha de parágrafo escapado, `||`/`==` soltos escapados, cerca de código variável, `FastTaskList` (corrige parse quadrático), link solto só quando seguro. **Testes de ida e volta nos dois sentidos são obrigatórios a cada atualização do Tiptap** | Achados da revisão independente do M1 (2 Altos) e da medição de desempenho |
| D-046 | 2026-12-08 | Ctrl+clique abre links `https`, `http` (intranet) e `mailto` pelo plugin oficial `opener`; nada mais | Links úteis do dia a dia, sem `file:`, `javascript:` etc. |
| D-047 | 2026-12-08 | Parte do modo econômico adiantada: WebView2 com `MemoryUsageTargetLevel = Low` enquanto a janela está escondida | O editor somou ~10 MB; reduziu 113,4 → 110,6 MB |
| D-048 | 2026-12-08 | Tabelas, imagens e HTML ficam fora do editor no M1; nota que os tem mostra aviso e guarda o original | Extensão de tabela da Beta tem limitação documentada (1 nó por célula); entra no M2 com testes |
| D-049 | 2026-12-08 | Título limpo de Markdown e com spoiler trocado por "•••" (mesmo algoritmo em Rust e TS) | Um `||senha||` na primeira linha não pode aparecer no título nem na lista |
| D-050 | 2026-12-08 | Títulos 1 a 6 no editor | `####` perdia o título; custo zero |
| D-051 | 2026-12-08 | **Decidido pelo dono:** meta de memória privada com a janela escondida passa a **≤ 112 MB** (substitui a linha de memória escondida de D-020; as outras metas de D-020 continuam) | Com o editor rico (M1) e o modo econômico adiantado, o medido é 110,4–111,4 MB; o Raycast usa 635 MB na mesma máquina |
| D-021 | 2026-12-08 | Se o atalho estiver ocupado (ex.: Raycast no Alt + /), o app abre a janela mostrando o motivo, em vez de falhar em silêncio | Sem atalho o app ficaria invisível. O dono usa o Raycast hoje com o mesmo atalho |

## Em aberto (preciso do dono)

Nada em aberto. Respondidos em 2026-12-08: stack (D-022), assinatura e distribuição (D-023), repositório (D-024), cor (D-025), importação do Raycast (D-026).
