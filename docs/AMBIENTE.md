# NexNotes — Ambiente

Tudo o que existe fora do código. Só **nomes** de variáveis, nunca valores.

## Máquina de desenvolvimento (Windows 11, pt-BR, teclado ABNT2)

| Ferramenta | Versão | Observação |
|---|---|---|
| Node | 24.19.0 | |
| pnpm | 12.9.1 | fixado em `packageManager` |
| Rust | 1.100.1 (stable, x86_64-pc-windows-msvc) | instalado em 2026-12-08 via `winget install Rustlang.Rustup` |
| MSVC | Build Tools 2019 (14.29) + Windows SDK 10.0.19041 | já existiam |
| WebView2 | 158 | vem com o Windows |

## Dados do app

- Pasta de dados (a partir da E02): `%APPDATA%\solutions.nexium.nexnotes\` (vem do identificador, D-018).
- Instalação por usuário: `%LOCALAPPDATA%\NexNotes\`.

## Variáveis de ambiente

| Nome | Para quê |
|---|---|
| `NEXNOTES_HOTKEY` | Só para desenvolvimento e medição: troca o atalho global (ex.: `Ctrl+Shift+/`) |
| `NEXNOTES_DATA_DIR` | Só para testes: usa outra pasta de dados, para nunca tocar nas notas do dono |
| `NEXNOTES_ECONOMY_SECONDS` | Só para testes (com `NEXNOTES_DATA_DIR`): modo econômico depois de N segundos (M3) |
| `TAURI_SIGNING_PRIVATE_KEY` | Segredo do GitHub Actions (só no `release.yml`): chave que assina os pacotes de atualização (D-071). Cópia local fora do repositório em `%USERPROFILE%\.nexnotes-keys\` |

## Arquivos de dados (E02)

- `nexnotes.db` (+ `-wal`): as notas. Aberto em modo exclusivo enquanto o app roda.
- `backups\pre-migracao-vN-<ms>.db`: cópia feita antes de cada migration.
- `nexnotes.corrompido-<ms>.db`: arquivo ilegível guardado (nunca apagado pelo app).
- Rascunho de emergência: `localStorage` do WebView2 (pasta `EBWebView` dentro da pasta de dados).

## Testes que precisam do Python

`scripts/e2e-persist.ps1` lê o banco com o `sqlite3` do Python 3 (já instalado na máquina do dono).

## GitHub

- Repositório: https://github.com/MadsonWilliam/nexnotes (público, D-024), criado em 2026-12-08.
- CI: `.github/workflows/ci.yml`, na PR para `main`, em push na `main` e manual. Mudança só de docs não roda o build.
- Release (M5): `.github/workflows/release.yml`, disparado por tag `v*`; cria a release como rascunho com o `.exe`, o `.sig` e o `latest.json` (D-075).
- Atualização: o app lê `https://github.com/MadsonWilliam/nexnotes/releases/latest/download/latest.json` (só releases publicadas).
- winget: `MadsonWilliam.NexNotes`, apelido `nexnotes` (D-072); manifesto gerado por `scripts/winget-manifest.ps1`.
- Distribuição: releases do GitHub com o `.exe` e winget (D-023). Sem certificado de assinatura.
