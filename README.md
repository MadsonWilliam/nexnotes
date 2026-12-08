# NexNotes

Bloco de notas flutuante para Windows, aberto por **Alt + /**, leve e sempre à mão.

Documentação: [docs/BLUEPRINT.md](docs/BLUEPRINT.md) (o que é), [docs/ROADMAP.md](docs/ROADMAP.md) (entregas), [docs/DECISOES.md](docs/DECISOES.md), [docs/PLAYBOOK.md](docs/PLAYBOOK.md) (como trabalhamos).

## Desenvolver

Pré-requisitos: Node 24, pnpm, Rust estável (MSVC), WebView2 (já vem no Windows 11).

```bash
pnpm install
pnpm tauri dev      # app em modo desenvolvimento
pnpm check          # lint + tipos + testes da tela
cd src-tauri && cargo test && cargo clippy --all-targets
pnpm tauri build    # instalador em src-tauri/target/release/bundle/nsis
```

## Atalhos (E01)

| Atalho | Ação |
|---|---|
| Alt + / | Mostra ou esconde |
| Esc | Esconde |
| Ícone na bandeja | Clique abre; botão direito tem "Sair" |
