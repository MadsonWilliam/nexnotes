# NexNotes — Roteiro

Sem staging (app pessoal, instalado só na máquina do dono, D-003). Fundação em etapas pequenas; depois, grandes módulos com testes integrados (PLAYBOOK, seção 3).
Cada entrega só começa com a anterior fechada. Cada uma mede o orçamento de desempenho (BLUEPRINT, seção 6).

| Código | Entrega | Risco | Depende de | Status |
|---|---|---|---|---|
| **E01** | Fundação: repositório, Tauri 2 + React, janela flutuante, Alt + /, bandeja, instalador, primeira medição de desempenho | Média | — | ✅ Entregue (0.1.0, PR #2, 2026-12-08) |
| **E02** | Dados: SQLite (WAL + FTS5), migrations, salvar automático, abrir na última nota, testes de perda de dados | **Crítica** | E01 | ✅ Entregue (0.2.0, PR #3, 2026-12-08, com ok do dono) |
| **E03** | Design system: cor própria (Iris), escuro/claro/sistema, transparência, componentes base, vitrine | Média | E01 | ✅ Entregue (0.3.0, PR #5) |
| **M1** | Editor: primeira linha título, atalhos Markdown, menu `/`, código com cores e copiar, spoiler, marca-texto, tarefas, avisos, barra de formatação, colar limpo | Alta | E02, E03 | Entregue (0.4.0) |
| **M2** | Organização: Ctrl + K, Ctrl + P com busca no texto todo, fixar, tags, voltar/avançar, duplicar, Lixeira, histórico de versões | Alta | M1 | Entregue (0.5.0) |
| **M3** | Personalização: tela de Configurações completa, atalhos editáveis, posição por monitor, iniciar com o Windows, modo econômico | Alta (D-057) | M2 | Entregue (0.6.0) |
| **M4** | Segurança dos dados: backup automático, exportar/importar Markdown, recuperação do banco | **Crítica** | M2 | Entregue (0.7.0) |
| **M5** | Versão 1.0: releases no GitHub, winget, atualização automática, revisão final de desempenho, acessibilidade e segurança | Alta | M3, M4 | Entregue (1.0.0); winget em envio |
| **1.1** | Ícone próprio e boas-vindas no primeiro início (atalho, leveza, opções) | Média | M5 | Concluído (1.1.0), aguardando ok do dono |

## Detalhe por entrega

### E01 Fundação (Média)
- Repositório Git + GitHub privado, CI só na PR para `main` (runner Windows).
- Tauri 2 + React + Vite + TypeScript, versões fixadas.
- Janela sem moldura, sempre por cima, escondida/mostrada pelo Alt + /; Esc esconde.
- Ícone na bandeja com Sair.
- Instalador (NSIS) gerado no CI.
- **Medição base:** tamanho do instalador, memória escondida e aberta, tempo do atalho. Se a medição mostrar que Tauri não atinge o orçamento, parar e decidir com o dono antes de seguir.

### E02 Dados (Crítica)
- Banco em `%APPDATA%\NexNotes`, modo WAL, FTS5.
- Comandos: criar, ler, salvar, listar, excluir (Lixeira), última nota.
- Salvar automático (300 ms) e ao esconder/fechar.
- **Casos de abuso:** fechar o app no meio da gravação, matar o processo, disco cheio, banco corrompido, duas instâncias abertas (só uma pode rodar), nota gigante (5 MB), 10 000 notas.
- Duas revisões independentes (perda de dados e regressão).

### E03 Design system (Média)
- Cor própria e marcante do NexNotes (D-025), com duas ou três propostas em prévia. Fontes da Nexium nos títulos.
- Cor de destaque personalizável: o texto sobre ela (branco ou preto) é calculado pelo contraste AA, e cores que sumiriam no tema (preto no escuro, branco no claro) são ajustadas ou avisadas.
- Transparência (nenhuma, Mica, Acrylic) e opacidade.
- Componentes: botão, campo, Select, menu, paleta de comandos, diálogo, aviso (toast), atalho (kbd).
- Página "vitrine" interna para o dono avaliar. Duas ou três direções de cor em prévia.

### M1 Editor (Alta)
- Tiptap com extensões próprias: spoiler, marca-texto colorido, aviso, recolher, bloco de código com cores e copiar.
- Ida e volta Markdown sem perda (teste com um conjunto de notas reais de exemplo).
- Desempenho: digitar numa nota de 5 000 linhas sem travar.

### M2 Organização (Alta)
- Paleta de comandos e busca, tags, navegação, Lixeira e histórico.
- Teste de busca com 5 000 notas.

### M3 Personalização (Alta, D-057)
- Todas as opções do BLUEPRINT, seção 5, salvas ao escolher.

### M4 Segurança dos dados (Crítica)
- Backup automático com rotação (ex.: 7 diários + 4 semanais), restaurar backup, exportar e importar Markdown.
- Teste: restaurar de um backup numa máquina limpa.

### M5 Versão 1.0 (Alta)
- Release no GitHub com o instalador `.exe` (NSIS), sem certificado de assinatura (D-023).
- Manifesto do winget no repositório (`winget/`), envio ao `microsoft/winget-pkgs` e script de instalação (`winget install …`) no README.
- Atualização automática pelo GitHub Releases (assinatura própria do Tauri no pacote de atualização, que não é o certificado do Windows).
- Lighthouse/medição de memória e CPU final, revisão de acessibilidade (teclado, leitor de tela) e de segurança (CSP, comandos expostos).
