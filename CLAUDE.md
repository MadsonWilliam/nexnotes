# NexNotes

Bloco de notas flutuante para Windows, aberto por Alt + /, leve e sempre à mão. Uso pessoal do dono.

Leia antes de agir: docs/PLAYBOOK.md (como trabalhar), docs/BLUEPRINT.md (o que construir), docs/ROADMAP.md (entregas), docs/DECISOES.md.

## Regras que não podem ser esquecidas

- Sem staging (D-003): toda entrega passa por verificação local completa e teste de ponta a ponta do instalador antes de release.
- **Leveza é requisito:** toda entrega mede o orçamento de desempenho (BLUEPRINT, seção 6) e registra os números no relatório. Nada de timers ou polling parados; dependência nova só se justificar o peso.
- **Nota nunca se perde:** salvar automático, gravação em transação, cópia do banco antes de migration. Mexer em armazenamento é Crítico.
- Nenhum dado sai da máquina. Sem telemetria.
- Segredos (chaves de assinatura, tokens do GitHub) só em variáveis de ambiente ou segredos do CI, usados pelo nome. Nunca no Git, nos docs, nos logs ou nas respostas.
- Toda entrega tem nível de risco. Altas e Críticas: revisão independente + ok do dono antes do release.
- Nunca parar ou matar processos que não sejam deste projeto.
- Mudança de rumo vai para docs/DECISOES.md.
- Respostas, interface e docs em pt-BR. Código e commits em inglês (Conventional Commits).
- Nunca `<select>` nativo. Sempre escuro, claro e sistema. Respeitar "reduzir movimento".
- Conferir a documentação oficial de Tauri, Tiptap e WebView2 antes de usar uma API: mudam entre versões.
- O teclado do dono é ABNT2: atalho se testa pelo caractere, nunca pela posição do teclado americano (D-014).
- O Raycast do dono usa Alt + /: para medir ou testar, use `NEXNOTES_HOTKEY` e `scripts/measure.ps1`; nunca feche o Raycast.
