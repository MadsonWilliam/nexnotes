# Changelog

Formato [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), versões [SemVer](https://semver.org/lang/pt-BR/).

## [Não publicado]

## [0.1.0] - 2026-12-08

### Adicionado
- E01 Fundação: app Tauri 2 + React com janela flutuante sem moldura, sempre por cima e fora da barra de tarefas.
- Atalho global Alt + / (pelo caractere "/", funciona no teclado ABNT2) para mostrar e esconder; Esc esconde.
- Aviso na janela quando o atalho está ocupado por outro programa.
- WebView2 sem GPU: ~100 MB de memória com a janela escondida.
- Ícone na bandeja com "Abrir NexNotes" e "Sair"; fechar a janela só esconde.
- Instância única: abrir de novo mostra a janela existente.
- Tela provisória com a primeira linha como título e contador de caracteres (ainda sem salvar).
- Instalador NSIS por usuário e CI no GitHub (lint, tipos, testes, clippy, build e limite de tamanho do instalador).
