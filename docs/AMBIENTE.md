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

## GitHub

- Repositório: https://github.com/MadsonWilliam/nexnotes (público, D-024), criado em 2026-12-08.
- CI: `.github/workflows/ci.yml`, na PR para `main`, em push na `main` e manual. Mudança só de docs não roda o build.
- Distribuição (M5): releases do GitHub com o `.exe` e winget (D-023). Sem certificado de assinatura.
