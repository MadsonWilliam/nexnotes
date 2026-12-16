# Changelog

Formato [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), versões [SemVer](https://semver.org/lang/pt-BR/).

## [Não publicado]

## [1.1.3] - 2026-12-16

### Removido
- A tela "Componentes" (vitrine do design system), o botão "Ver componentes" em Configurações > Aparência e o comando correspondente. Serviam só para avaliar o visual durante o desenvolvimento.

## [1.1.2] - 2026-12-10

### Adicionado
- Tamanho do texto pelo teclado: Ctrl + = aumenta, Ctrl + − diminui, Ctrl + 0 volta ao padrão (15 px). Ctrl + roda do mouse faz o mesmo. O tamanho fica salvo e aparece por um instante ("Texto: 16 px").
- Títulos pelo teclado: Ctrl + Shift + 1, 2 ou 3 transformam a linha (ou as linhas selecionadas) em título grande, médio ou pequeno; o mesmo atalho de novo volta para texto normal.

### Mudado
- Ctrl + = e Ctrl + − não aumentam mais a janela inteira (botões e menus): agora mudam só o texto da nota, e o tamanho fica salvo.

## [1.1.1] - 2026-12-10

### Corrigido
- O menu `/` não fica mais cortado no fim da janela: abre para cima quando não cabe embaixo e encolhe numa janela baixa.
- Transparência: nomes que dizem o que cada uma faz ("Transparente (nítido)", "Vidro fosco (Acrylic)", "Cor do papel de parede (Mica)"), com explicação; a opacidade do fundo desce até 20 % para enxergar nítido o que está atrás (o texto continua sólido).

### Mudado
- Botão "Minhas notas" (ícone de duas notas) ao lado do menu ⋯, no lugar da lupa à direita.

## [1.1.0] - 2026-12-10

### Adicionado
- Ícone próprio do NexNotes (monograma "N") no app, na bandeja e no instalador.
- Boas-vindas no primeiro início: como abrir com Alt + / e como trocar o atalho na hora, quanto o app usa de memória e processador comparado ao Bloco de Notas do Windows, modo econômico, iniciar com o Windows e atualização. Reabre pelo menu ⋯ em "Boas-vindas e dicas".

## [1.0.0] - 2026-12-09

### Adicionado
- Atualização automática: o app procura uma versão nova uma vez por dia (desligável) e só instala com o seu clique; o pacote precisa da assinatura do projeto.
- "Procurar atualização" em Configurações > Sistema.
- Instalação pelo winget (`winget install nexnotes`) e README de instalação.
- Zoom da janela com Ctrl + e Ctrl −.

### Corrigido
- Acessibilidade: foco visível em todos os temas, linha ativa das listas mais clara, avisos anunciados pelo leitor de tela, botões das linhas da busca fora da ordem do Tab, nota fixada anunciada.

## [0.7.0] - 2026-12-09

### Adicionado
- M4 Segurança dos dados: backup automático uma vez por dia, conferido, guardando 7 diárias e 4 semanais.
- Cópia extra opcional numa pasta escolhida (OneDrive, outro disco, pendrive).
- Restaurar backup (também da pasta extra, para um PC novo); o estado atual é guardado antes.
- Exportar todas as notas em Markdown (uma pasta, um `.md` por nota) e importar arquivos `.md`/`.txt`.
- Aba "Dados" nas Configurações.

## [0.6.0] - 2026-12-09

### Adicionado
- M3 Personalização: tela de Configurações (Ctrl+,) com Aparência, Janela, Atalhos, Editor e Sistema, tudo salvo ao escolher.
- Fonte, tamanho e largura do texto, densidade e cantos retos ou arredondados.
- Sempre por cima liga/desliga e "esconder ao perder o foco".
- A janela abre no monitor do mouse, no lugar e tamanho que tinha nele.
- Atalho global editável, que vale na hora, e captura rápida (um segundo atalho que abre numa nota nova).
- Atalhos internos editáveis, com aviso de conflito.
- Verificação ortográfica liga/desliga, números de linha e quebra de linha no código.
- Iniciar com o Windows (ligado por padrão) e modo econômico (libera a memória depois de um tempo escondido).
- Bandeja com "Nova nota" e "Configurações"; botão para abrir a pasta dos dados.

## [0.5.0] - 2026-12-08

### Adicionado
- M2 Organização: várias notas, com nova (Ctrl+N), duplicar (Ctrl+D) e voltar/avançar (Ctrl+[ e Ctrl+]).
- Busca (Ctrl+P) no texto todo, sem acento, com o trecho destacado, aproximação no título e filtro por `#tag`.
- Paleta de comandos (Ctrl+K).
- Fixar nota (Ctrl+Shift+P), também direto na linha da busca.
- Tags `#palavra` escritas no texto.
- Lixeira: restaurar ou excluir para sempre (com confirmação); itens saem sozinhos depois de 30 dias.
- Histórico de versões com prévia e restaurar (o texto atual vira versão antes).

### Corrigido
- Trocar de nota sempre salva a anterior antes, e o editor não aceita texto no meio da troca.

## [0.4.0] - 2026-12-08

### Adicionado
- M1 Editor: edição visual em Markdown, com a primeira linha como título.
- Bloco de código com cores (10 linguagens), escolha de linguagem e botão Copiar (Ctrl+Shift+C).
- Spoiler `||texto||`, marca-texto `==texto==`, avisos `> [!NOTE]`, tarefas, listas, citação, títulos, divisor e links (Ctrl+clique abre).
- Menu `/` de comandos e barra de formatação ao selecionar texto.
- Colar de páginas web sem estilos estranhos.
- Contador de palavras.
- Proteção: antes de o editor mudar o texto guardado de uma nota, o original é guardado como versão anterior, com aviso.

### Corrigido
- Notas grandes abrem rápido (1 MB em ~0,1 s).
- Memória menor enquanto a janela está escondida.

## [0.3.0] - 2026-12-08

### Adicionado
- E03 Design system: cor própria **Iris** (violeta), com Aurora e Ember como alternativas.
- Temas escuro, claro e sistema (acompanha o Windows).
- Cor de destaque personalizável: o texto sobre ela fica branco ou preto sozinho, e cores que sumiriam no fundo são ajustadas com aviso.
- Transparência: Mica ou Acrylic (Windows 11) e opacidade do fundo.
- Fontes embutidas: Inter, League Spartan e JetBrains Mono.
- Menu ⋯ com Aparência e vitrine de componentes.

### Corrigido
- Esc dentro de um diálogo fecha só o diálogo.

## [0.2.0] - 2026-12-08

### Adicionado
- E02 Dados: notas salvas sozinhas em SQLite (300 ms depois de parar de digitar, ao perder o foco, ao esconder e ao sair).
- O app abre na última nota editada; a primeira linha é o título.
- Rascunho de emergência: texto ainda não confirmado no banco fica guardado no disco e volta na próxima abertura.
- Arquivo de notas danificado é guardado à parte e um novo é criado, com aviso.
- Indicador "Salvo / Salvando… / Não salvo".
- `nexnotes.exe --quit` fecha o app com segurança.

### Corrigido
- Sair no meio de uma gravação lenta podia perder o texto (achado da revisão independente).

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
