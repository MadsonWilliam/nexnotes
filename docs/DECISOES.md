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
| D-021 | 2026-12-08 | Se o atalho estiver ocupado (ex.: Raycast no Alt + /), o app abre a janela mostrando o motivo, em vez de falhar em silêncio | Sem atalho o app ficaria invisível. O dono usa o Raycast hoje com o mesmo atalho |

## Em aberto (preciso do dono)

Nada em aberto. Respondidos em 2026-12-08: stack (D-022), assinatura e distribuição (D-023), repositório (D-024), cor (D-025), importação do Raycast (D-026).
