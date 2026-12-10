# NexNotes

Bloco de notas flutuante para Windows, aberto por **Alt + /**, leve e sempre à mão.

- Sempre por cima, abre na última nota, a primeira linha é o título.
- Editor visual em Markdown: código com cores e botão copiar, spoiler, marca-texto, tarefas, avisos.
- Busca no texto todo (Ctrl + P), paleta de comandos (Ctrl + K), tags `#`, fixar, Lixeira e histórico de versões.
- Temas escuro, claro e sistema, cor de destaque, transparência, atalhos editáveis.
- Backup automático diário, exportar e importar Markdown.
- Leve: ~110 MB com a janela escondida (ou ~6 MB no modo econômico) e ~0 % de CPU.
- Nenhum dado das notas sai do computador.

## Instalar

```powershell
winget install nexnotes
```

Ou baixe o `NexNotes_<versão>_x64-setup.exe` na [última release](https://github.com/MadsonWilliam/nexnotes/releases/latest).

O instalador não tem certificado de assinatura do Windows. Por isso o SmartScreen pode avisar na primeira vez: clique em **Mais informações** e depois em **Executar assim mesmo**. A instalação é só para o seu usuário e não pede administrador.

Requisitos: Windows 10 ou 11 (64 bits) com o WebView2, que já vem no Windows 11.

## Atualizar

O NexNotes procura uma versão nova uma vez por dia e avisa na janela. Ele só instala quando você clica em **Atualizar agora**. A nota aberta é salva antes. A consulta não envia nenhum dado das notas e pode ser desligada em Configurações > Sistema. Também dá para atualizar pelo `winget upgrade nexnotes`.

## Onde ficam as notas

- Notas: `%APPDATA%\solutions.nexium.nexnotes\nexnotes.db`
- Backups diários: `%APPDATA%\solutions.nexium.nexnotes\backups\`

Desinstalar (Configurações do Windows > Aplicativos, ou `winget uninstall nexnotes`) remove o app e a entrada de "Iniciar com o Windows", mas **mantém as notas e os backups** nessa pasta.

## Atalhos

| Atalho | Ação |
|---|---|
| Alt + / | Mostra ou esconde (editável) |
| Esc | Esconde |
| Ctrl + N | Nova nota |
| Ctrl + P | Buscar notas |
| Ctrl + K | Comandos |
| Ctrl + Shift + P | Fixar nota |
| Ctrl + D | Duplicar nota |
| Ctrl + [ e Ctrl + ] | Voltar e avançar entre notas |
| Ctrl + , | Configurações |
| Ctrl + = e Ctrl + − | Aumenta e diminui o texto (Ctrl + 0 volta ao padrão; Ctrl + roda do mouse também) |
| Ctrl + Shift + 1, 2, 3 | Título grande, médio, pequeno (de novo: volta para texto) |
| `/` no texto | Menu de blocos (código, spoiler, tarefa…) |

Os atalhos internos de notas (Ctrl + N até Ctrl + ,) são editáveis em Configurações > Atalhos; os de texto e título são fixos.

## Desenvolver

Pré-requisitos: Node 24, pnpm, Rust estável (MSVC), WebView2.

```bash
pnpm install
pnpm tauri dev      # app em modo desenvolvimento
pnpm check          # lint + tipos + testes da tela
cd src-tauri && cargo test && cargo clippy --all-targets
pnpm tauri build    # instalador em src-tauri/target/release/bundle/nsis
```

Documentação: [docs/BLUEPRINT.md](docs/BLUEPRINT.md) (o que é), [docs/ROADMAP.md](docs/ROADMAP.md) (entregas), [docs/DECISOES.md](docs/DECISOES.md), [docs/PLAYBOOK.md](docs/PLAYBOOK.md) (como trabalhamos).

### Publicar uma versão

1. Versão nova em `package.json`, `src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml`, e a seção dela no `CHANGELOG.md`.
2. Criar e enviar a tag `v<versão>`. O workflow `release.yml` confere tudo, gera o instalador, assina o pacote de atualização (segredo `TAURI_SIGNING_PRIVATE_KEY`) e cria a release como **rascunho**.
3. Conferir e publicar a release. Só a release publicada é vista pela atualização automática.
4. winget: baixar o `.exe` da release e rodar `scripts/winget-manifest.ps1 -Version <versão> -Installer <caminho>`, que gera e valida o manifesto. Depois enviar ao `microsoft/winget-pkgs`.
