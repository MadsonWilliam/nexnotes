# NexNotes — Blueprint

Bloco de notas flutuante para Windows, aberto por atalho global (padrão **Alt + /**), sempre à mão e quase sem consumo de máquina.
Inspiração de uso: o módulo de notas do Raycast. A meta é fazer **só notas, e melhor**, sem carregar dezenas de módulos que não são usados.

Usuário: uma pessoa (o dono), no próprio computador. Sem servidor, sem conta, sem nuvem na versão 1.0.

---

## 1. O que torna o NexNotes melhor

| O que o Raycast Notes faz bem | O que o NexNotes mantém | O que o NexNotes faz a mais |
|---|---|---|
| Janela flutuante, sempre por cima | ✅ | Escolher entre "fixa por cima" e "some ao perder o foco"; lembra posição e tamanho por monitor |
| Atalho global | ✅ Alt + / | Atalho configurável e um segundo atalho de **captura rápida** (opcional) |
| Primeira linha é o título | ✅ | Título nunca vazio: nota sem texto não é salva (sem lixo na lista) |
| Abre na última nota | ✅ | Voltar/avançar entre notas (Ctrl + [ e Ctrl + ]) |
| Busca de notas (Ctrl + P) | ✅ | Busca **no texto inteiro**, tolerante a erro de digitação, com o trecho encontrado destacado |
| Fixar nota | ✅ | Fixadas + recentes + **tags** (`#tag` no texto), sem pastas para não virar bagunça |
| Formatação básica | ✅ | **Menu `/`** com blocos ricos (seção 3), destaque de texto em cores, **spoiler**, bloco de código com cores e **botão copiar** |
| Contador de caracteres | ✅ | Palavras, caracteres e tempo de leitura, no rodapé discreto |
| — | — | **Transparência opcional** (Mica/Acrylic do Windows 11 e opacidade ajustável) |
| — | — | **Lixeira** (30 dias) e **histórico de versões** por nota |
| — | — | **Backup automático** numa pasta escolhida (pode ser dentro do OneDrive) e exportar/importar Markdown |
| Muitos módulos juntos | — | **Só notas.** Orçamento de desempenho medido a cada entrega (seção 6) |

---

## 2. A janela

- **Abrir/fechar:** Alt + / alterna. Esc esconde. A janela é **escondida, não destruída**, para abrir na hora.
- **Sempre por cima** (padrão ligado). Opção "esconder ao perder o foco".
- **Onde abre:** na última posição usada naquele monitor; se o monitor sumiu, centraliza no monitor do mouse.
- **Barra superior mínima** (como nos prints): ações à esquerda (comandos, duplicar, nova nota), título da nota no centro, fechar à direita. Arrastável.
- **Rodapé:** contador e botão de formatação (abre a barra de formatação).
- **Ícone na bandeja:** abrir, nova nota, configurações, sair.
- **Iniciar com o Windows** (padrão ligado, desligável).
- **Modo econômico** (opcional): libera a memória da tela depois de X minutos escondida. Abre um pouco mais devagar na próxima vez.

## 3. O editor

Editor visual (o texto aparece formatado enquanto se escreve), guardado em **Markdown** por baixo, para nunca prender as notas a um formato fechado.

**Regras de título**
- A primeira linha é o título. Ao começar uma nota, a primeira linha já vem com estilo de título.
- Título mostrado na barra superior, na busca e na lista.

**Atalhos de Markdown enquanto digita**: `#`, `##`, `-`, `1.`, `[ ]`, `>`, `` ` ``, `` ``` ``, `**`, `*`, `~~`, `==`, `||`, `---`.

**Menu `/` (comandos de inserção)**, filtrado enquanto se digita:

| Comando | O que insere | Sintaxe em Markdown |
|---|---|---|
| `/codigo` | Bloco de código com linguagem, cores e **botão copiar** | ```` ```powershell ```` |
| `/inline` | Código na linha | `` `x` `` |
| `/spoiler` | Texto oculto até passar o mouse ou clicar | `\|\|texto\|\|` |
| `/marcar` | Marca-texto (amarelo, verde, azul, rosa, vermelho) | `==texto==` (cor padrão) e `<mark data-color>` nas outras |
| `/tarefa` | Lista de tarefas | `- [ ]` |
| `/lista`, `/numerada` | Listas | `-`, `1.` |
| `/titulo1..3` | Títulos | `#`, `##`, `###` |
| `/citacao` | Citação | `>` |
| `/aviso` | Caixa de destaque (info, atenção, perigo) | `> [!NOTE]` (padrão do GitHub) |
| `/recolher` | Bloco recolhível | `<details>` |
| `/tabela` | Tabela simples | tabela GFM |
| `/divisor` | Linha | `---` |
| `/link` | Link | `[texto](url)` |
| `/data`, `/hora` | Data ou hora de agora | texto |

**Bloco de código** (prioridade, porque o dono guarda scripts):
- Cores por linguagem (PowerShell, Bash, SQL, JSON, JS/TS, Python, YAML, C#, Go…), carregadas só quando usadas.
- **Botão copiar** no canto; Ctrl + Shift + C copia o bloco onde está o cursor.
- Número de linhas opcional, quebra de linha opcional.

**Barra de formatação** (ao selecionar texto ou pelo botão do rodapé): negrito, itálico, riscado, código, marca-texto, spoiler, link.

**Colar:** colar de páginas da web limpa a formatação estranha; Ctrl + Shift + V cola como texto puro. Colar link sobre texto selecionado vira link.

**Links:** Ctrl + clique abre no navegador.

## 4. Organização e navegação

- **Paleta de comandos (Ctrl + K)**, no estilo dos prints: nova nota, duplicar, fixar, buscar, exportar, lixeira, configurações. Cada item mostra o atalho.
- **Buscar notas (Ctrl + P):** fixadas no topo, depois as recentes. Digitar busca título e texto, com destaque do trecho. Ações rápidas na linha: fixar e excluir.
- **Tags:** escrever `#cliente` no texto cria a tag. A busca aceita `#cliente`. Sem pastas.
- **Voltar/avançar** (Ctrl + [ e Ctrl + ]).
- **Nova nota** (Ctrl + N), **duplicar**, **fixar** (Ctrl + Shift + P).
- **Excluir** manda para a **Lixeira**, com restauração por 30 dias.
- **Histórico:** versões automáticas da nota (no máximo uma a cada 10 min de edição, guardadas por 30 dias), com restaurar.

## 5. Personalização (Configurações)

| Grupo | Opções |
|---|---|
| Aparência | Tema escuro, claro ou sistema; cor de destaque (padrão: a cor própria do NexNotes, D-025), com o texto sobre ela ajustado sozinho para contraste; fonte do texto e tamanho; largura do texto; densidade |
| Janela | Transparência: nenhuma, Mica ou Acrylic; opacidade do fundo (60–100 %); cantos; sempre por cima; esconder ao perder foco |
| Atalhos | Atalho global; atalho de captura rápida; atalhos internos editáveis |
| Editor | Primeira linha como título (sempre ligado), verificação ortográfica (pt-BR), números de linha no código, quebra de linha no código |
| Sistema | Iniciar com o Windows, modo econômico, pasta de backup, frequência do backup |
| Dados | Exportar tudo (Markdown em .zip), importar Markdown, abrir pasta dos dados, Lixeira |

Configuração **salva ao escolher**, sem botão "Salvar".

## 6. Orçamento de desempenho (é requisito, não desejo)

Medido no computador do dono a cada entrega e registrado no relatório.

| Medida | Meta |
|---|---|
| Instalador | ≤ 10 MB |
| Memória privada com a janela escondida | ≤ 125 MB com uma nota aberta e 1 000 notas (somando os processos do app e do WebView2; D-073, que substitui D-051 e D-020) |
| Memória privada com a janela aberta e 1 000 notas | ≤ 130 MB (D-020) |
| CPU parado (aberto ou escondido) | ~0 %, sem timers rodando à toa |
| Do atalho até a janela visível e com foco | mediana ≤ 120 ms, pior ≤ 150 ms (D-020) |
| Busca em 5 000 notas | ≤ 50 ms |
| Início frio (Windows ligando) | ≤ 1 s, sem atrasar o login no Windows |

Se uma meta não for atingível na prática, a meta muda por decisão registrada, com o número medido.
Como medir: `powershell -ExecutionPolicy Bypass -File scripts/measure.ps1` (usa um atalho de teste e encerra só o processo que abriu).

## 7. Arquitetura (proposta)

```
┌───────────────────────── NexNotes.exe (Tauri 2) ─────────────────────────┐
│  Rust (núcleo)                                                          │
│   • janela, bandeja, atalho global, iniciar com o Windows               │
│   • SQLite (WAL + FTS5): notas, versões, configurações                  │
│   • backup, exportar/importar, atualização                              │
│                       ▲ comandos tipados (invoke)                       │
│  WebView2 (tela)      │                                                 │
│   • React + Vite + TypeScript                                           │
│   • Editor Tiptap (ProseMirror) com extensões próprias                  │
│   • Tailwind com os tokens Nexium; Radix só onde precisa (Select, menus)│
└─────────────────────────────────────────────────────────────────────────┘
Dados: %APPDATA%\solutions.nexium.nexnotes\nexnotes.db   Backups: pasta escolhida pelo dono
```

Por que Tauri: usa o WebView2 que já vem no Windows 11, então o app não carrega um navegador inteiro (como o Electron). O núcleo em Rust fica parado sem gastar CPU.

## 8. Dados

| Tabela | Campos principais |
|---|---|
| `notes` | `id` (UUID), `title` (derivado da 1ª linha), `body_md`, `pinned`, `created_at`, `updated_at`, `last_opened_at`, `deleted_at` (Lixeira), `char_count` |
| `notes_fts` | Índice de busca (FTS5) de título e texto |
| `note_versions` | `note_id`, `body_md`, `created_at` |
| `tags`, `note_tags` | Derivadas do texto (`#tag`) |
| `settings` | Chave e valor (JSON) |
| `app_state` | Última nota aberta, histórico de navegação, posição da janela por monitor |

- **Salvar automático:** 300 ms depois de parar de digitar e sempre ao esconder ou fechar. Escrita em transação; o arquivo nunca fica pela metade (WAL).
- **Nenhum dado sai da máquina.** Sem telemetria.
- **Migrations versionadas** no próprio app, aplicadas na abertura, com cópia do banco antes de cada migration.

## 9. Fora da versão 1.0 (sugestões para depois)

- Sincronizar entre computadores.
- Notas protegidas por senha ou Windows Hello (criptografia local).
- Imagens coladas dentro da nota.
- IA (resumir, reescrever) com a API do Claude: gera custo, só com ok do dono.
- Variáveis em scripts (`{{computador}}` perguntado ao copiar).
- Versão para macOS.

**Não entra:** importação do Raycast (D-026). Instalação: winget e instalador `.exe` (D-023).
