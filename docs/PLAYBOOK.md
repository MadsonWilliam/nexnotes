# Playbook de projeto com Claude Code

O padrão de qualidade e o jeito de trabalhar tirados do Nexium RMM (set–nov/2026) e do Nextask (nov–dez/2026), para reaproveitar em qualquer sistema novo.
Refine a cada projeto. Onde houver `<…>`, preencha no início.

> **Cada projeto é um projeto.** Este playbook é o **como trabalhar** (processo, segurança, qualidade, gosto de UI/UX). Ele não é **o que construir**. Identidade, telas, fluxos e soluções nascem novos em cada app, a partir do cliente e do problema. Reaproveitar uma solução só quando ela for a melhor para *este* caso, nunca por inércia: senão tudo fica igual.

## Como usar em um sistema novo

1. Copie este arquivo para `docs/PLAYBOOK.md` do sistema novo.
2. Responda a ficha da seção 1 e registre cada resposta como decisão.
3. Escreva o `CLAUDE.md` do projeto a partir do modelo do Anexo A.
4. Ao fim do projeto, volte aqui e acrescente o que aprendeu (seções 12, 13 e 15).

As seções separam duas coisas:

- **Regra:** vale em qualquer sistema. Só muda com decisão registrada do dono.
- **Adaptar:** depende do sistema. Decide-se no início e registra-se. O que aparece como "o que funcionou" é referência, não obrigação.

## Os princípios que não mudam

1. **O cuidado é proporcional ao risco.** O que é crítico recebe testes, revisão e aprovação; o que é simples não é travado por cerimônia (seção 3).
2. **Toda mudança de rumo fica registrada,** com data e motivo, num lugar só (seção 11).
3. **Pronto é verificado, não presumido.** Nada é dado como pronto sem ter sido executado e conferido.
4. **Status honesto.** O que falhou, o que foi pulado e o que não deu para conferir são ditos com clareza.
5. **Uma entrega por vez.** A próxima só começa com a anterior fechada.
6. **Pediu A, entrega-se A muito bem feito.** Ideias extras viram sugestão, nunca código escondido.
7. **Perguntar só o que muda direção.** O resto o executor decide, registra e segue.
8. **Segredos nunca aparecem.** Nem no Git, nem nos documentos, nem nos logs, nem nas respostas.
9. **Em produção, nada de dado falso e nada de apagar dado real.**
10. **Não tocar no que não é deste sistema.** Servidor, banco e processos de outros projetos ficam como estão.
11. **Defeito achado vira teste.** E o mesmo padrão é procurado no resto do código.
12. **Não confiar na memória para o que é dos outros.** API, biblioteca e framework se conferem na documentação oficial antes de usar.

---

## 1. Início do projeto (decidir antes da primeira linha de código)

**Regra:** cada resposta vira uma decisão numerada em `docs/DECISOES.md` (D-001, D-002…). Escolha de risco aceita pelo dono é registrada e não se insiste depois.

| Pergunta | Opções | Padrão sugerido |
|---|---|---|
| Quem usa? | uma pessoa · uma equipe · clientes de fora | define permissões, isolamento e o peso da segurança |
| Que dados guarda? | pessoais · financeiros · de clientes | define o que é Crítico (seção 3) e as obrigações da LGPD |
| **Staging?** | (a) staging + produção · (b) só produção, com testes locais fortes | (a) se há usuários reais, dados de cliente ou algo instalado em máquinas; (b) para app interno ou pessoal |
| Tamanho das entregas | etapas pequenas · grandes módulos com testes integrados | etapas com staging; módulos sem staging (seção 3) |
| Produção em lote ou por entrega? | lote (acumula no staging e sobe junto) · por entrega | lote, quando há staging |
| Multi-tenant? | sim (isolamento desde o dia 1) · não | decidir agora: migrar depois é caro |
| Backup do banco? | sim · não (escolha consciente do dono) | registrar a escolha |
| Servidor compartilhado? | sim · não | se sim, vale "só acrescentar" (seção 5) |
| O que gera custo novo? | serviços pagos, IA, CI | custo novo sempre passa pelo dono |
| CI pago? | sim · não (GitHub Free: 2.000 min/mês em repo privado) | não: CI só na PR para `main` |
| Algo instalado em máquinas de terceiros? | sim · não | se sim, atualização e reversão ganham regras próprias (seção 8) |
| Integrações externas | quais | cada uma com contrato escrito antes (seção 6) |
| Domínios | `<app>.<dominio>` e, se houver, `staging.<app>.<dominio>` | |
| Marca | nome provisório em `APP_NAME`, trocável | |
| **Identidade visual do cliente** | logo, cores, fontes, site atual | coletar já (seção 9) |
| Idiomas | interface, docs, código | interface e docs em pt-BR; código e commits em inglês |

**Primeiras entregas, nesta ordem:**
1. Ambiente, repositório, servidor e DNS, com um "hello world" no ar e um endereço de saúde mostrando versão e commit.
2. Banco, migrations e papéis de menor privilégio.
3. **Design system proposto**: a identidade do cliente aplicada, com tema escuro, claro e sistema e os componentes base. O executor sugere tudo e segue com a proposta até o dono dar o ok.
4. Login.
5. O resto.

---

## 2. Documentos do projeto

**Regra:** os documentos são atualizados na mesma entrega que muda o código, nunca "depois".

| Arquivo | Para quê |
|---|---|
| `CLAUDE.md` | Regras curtas lidas sempre: este playbook resumido + o específico do app (Anexo A) |
| `docs/BLUEPRINT.md` | Escopo completo: módulos, hierarquia de dados, permissões, telas |
| `docs/ROADMAP.md` | Entregas (etapas EXX ou módulos MX) com risco, dependência e status |
| `docs/etapas/<código>.md` | Plano da entrega (Anexo B) |
| `docs/etapas/<código>_RELATORIO.md` | Relatório da entrega (seção 11) |
| `docs/DECISOES.md` | `D-NNN \| data \| decisão \| motivo`. **Toda mudança de rumo vai para cá** (seção 11) |
| `docs/AMBIENTE.md` | Tudo criado fora do código (servidor, GitHub, automações): serviços, bancos, **nomes** de variáveis (nunca valores) |
| `docs/apis/<nome>.md` | Contrato de cada integração externa. Sem esse arquivo, não se integra: pare e peça |
| `CHANGELOG.md` | Keep a Changelog, com a seção "Não publicado" sempre atualizada |

Escrita: português simples, frases curtas, sem jargão; listas em vez de parágrafos longos.

---

## 3. Risco e fluxo de cada entrega

### Classificar por risco (o coração do padrão)

**Regra:** toda entrega recebe um nível de risco **antes** de começar, escrito no roteiro. O nível define o mínimo exigido. Na dúvida entre dois níveis, vale o mais alto.

| Nível | O que é | Exemplos |
|---|---|---|
| **Baixa** | Reversível, sem tocar em dado nem em acesso | Texto, ajuste visual, ordem de menu |
| **Média** | Função nova, sem dado sensível nem dinheiro | Uma tela nova, um filtro, um relatório |
| **Alta** | Mexe em dado existente, permissões ou integração | Migração de dados, link público, integração externa, importação |
| **Crítica** | Um erro causa perda, vazamento ou parada | Login, isolamento entre clientes, dinheiro, exclusão de dados, segredos, programa em máquina de terceiro |

O que cada nível exige:

| Exigência | Baixa | Média | Alta | Crítica |
|---|:-:|:-:|:-:|:-:|
| Lint, tipos e build | ✅ | ✅ | ✅ | ✅ |
| Testes das regras novas | se houver regra | ✅ | ✅ | ✅ |
| Estados vazio e de erro testados | | ✅ | ✅ | ✅ |
| Testes com banco real | | se toca no banco | ✅ | ✅ |
| Teste de ponta a ponta do fluxo | | | ✅ | ✅ |
| Casos de abuso (acesso de outro, entrada maliciosa, repetição, limite) | | | os principais | ✅ lista completa |
| Revisão independente | | | ✅ uma | ✅ duas: segurança e regressão |
| Aprovação explícita do dono antes de produção | | | ✅ | ✅ |
| Plano de volta conferido | | | ✅ | ✅ |

**Adaptar:** os exemplos de cada nível. Em um sistema financeiro, quase tudo que toca em valor é Crítico; em uma ferramenta interna, pouca coisa passa de Média.

### O fluxo

1. **Planejar.** O executor escreve o plano (Anexo B) a partir do BLUEPRINT, do ROADMAP e do código real.
2. **Revisão do que será feito (com o dono, em poucas linhas):**
   - o que a entrega traz;
   - **sugestões que expandem o pedido:** pediu A, entrega-se A muito bem feito e, à parte, ideias que o dono não pensou ou deixou de lado ("também daria para…"). Sugestões não entram sem o ok;
   - **skills que servem para a tarefa** (seção 12), quando houver uma que encaixe bem.
3. **Perguntar só quando muda direção:** arquitetura ou stack, custo novo, afrouxar segurança, ação irreversível em produção, escopo maior que o BLUEPRINT ou ambiguidade. Sempre com uma recomendação. Fora disso, avisar e seguir.
4. **Uma entrega por vez**, com gate: a próxima só começa com a anterior concluída.
5. **Verificar localmente**, conforme o nível de risco (seção 10).
6. **Staging** (se adotado): merge, deploy, health com o commit novo e conferência real.
7. **Revisão independente** (Altas e Críticas): um agente com contexto limpo revisa o diff (seção 12). Corrigir o que for real, cada correção com o seu teste, e registrar.
8. **Relatório** + DECISOES + ROADMAP + CHANGELOG + AMBIENTE.
9. **Produção:** nas Altas e Críticas, só com aprovação explícita do dono (seção 7).
10. **Conferir depois do deploy** e avisar o dono, dizendo o que ele precisa fazer.

**Fora do escopo vira "Sugestões"** no relatório, nunca código escondido.

**Autonomia do executor:** pode decidir sozinho, registrando em DECISOES, melhorias dentro do escopo, de baixo risco e reversíveis: biblioteca melhor, testes extras, segurança, acessibilidade, desempenho, UX. Quando o dono disser "tome as melhores escolhas", decida, registre e ajuste depois.

### Tamanho da entrega

**Adaptar**, e registrar a escolha:

- **Etapas pequenas e fechadas** (EXX): funcionam bem com staging. Pedido novo do dono vira etapa própria (EXXa, EXXb), sem inflar a etapa em curso.
- **Grandes módulos** (MX): tudo o que se amarra entra junto, com testes integrados sobre a funcionalidade inteira, um plano, um relatório, uma revisão independente e um deploy por módulo. Funcionam bem sem staging e evitam testes que se sobrepõem. A fundação (ambiente, banco, design system, login) continua em etapas pequenas.
- Depois da versão 1.0, melhorias pontuais viram uma PR cada, com versão, CHANGELOG e decisão própria.

---

## 4. GitHub

**Regra:**

- **Nunca push direto em `main`**, só por PR com o CI verde. Sem proteção de branch no plano gratuito em repo privado: a regra é de processo.
- **Commits** pequenos, em inglês, no padrão Conventional Commits. Interface, docs e relatórios em pt-BR.
- **O CI cobre o mesmo que a verificação local:**
  - lint, typecheck, testes (inclusive com banco real) e build;
  - o teste de ponta a ponta do build (seção 10);
  - imagens Docker com migration e healthcheck;
  - o que for específico da plataforma (ex.: instalador num runner Windows).
- **CI que falha é lido, não repetido:** reproduzir localmente e corrigir a causa.
- **Versão e CHANGELOG** atualizados em toda entrega que vai para produção.

**Adaptar:**

- **Branches:** com staging, `etapa/EXX` → `staging` → PR para `main`. Sem staging, `feat/<nome>` ou `fix/<nome>` → PR para `main`.
- **CI economizado** (há cota em repo privado):
  - roda só na PR para `main` (nunca para mudança só de docs) ou manualmente;
  - um push durante o CI cancela o run: esperar ele terminar;
  - sem cota, a PR segue com as verificações locais registradas no relatório.
- **`gh` CLI** para PRs, checks e merge.

---

## 5. Banco, servidor e produção

**Regra:**

- **Mudança de banco em três tempos:** expandir → migrar → contrair. Remoções só numa entrega posterior, para a versão anterior continuar funcionando se for preciso voltar.
- **Toda mudança de banco é uma migration versionada.** Nada feito à mão em produção.
- **Servidor compartilhado: só acrescentar.** Nunca apagar, substituir ou reiniciar o que não é deste sistema. Ler é permitido. Serviço de outro projeto só com ok do dono.
- **Na máquina de desenvolvimento:** nunca parar ou matar processos que não são deste projeto.
- **Antes de apagar ou sobrescrever qualquer coisa, olhar o que é.**
- **Banco com menor privilégio:** database e usuário dedicados, nunca o admin no app. Instância nova só com registro em DECISOES.
- **Versão e commit visíveis** no endereço de saúde. É assim que se confirma o que está no ar.
- **Depois de todo deploy:** conferir a versão nova, o banco e cada serviço. O worker costuma ser esquecido e pode não ter auto-deploy.
- **Plano de volta:** saber, antes de subir, como se volta à versão anterior (normalmente, redeploy da anterior; migrations aditivas não atrapalham).
- **Imagens de banco e de cache fixadas** na versão validada; atualização só em entrega própria.
- **Investigação de produção:** só por consulta somente leitura, auditada e sem segredos.

**Adaptar: Easypanel (quando for a hospedagem)**

- **Ambientes:** um projeto por ambiente, ou um serviço dentro de um projeto existente quando o dono preferir. Um serviço por app (web, API ou gateway, worker).
- **Deploy:**
  - staging, se houver, é automático no push;
  - **produção é acionada pela API** depois do merge e do checklist; web primeiro, depois o worker;
  - deploys em paralelo são ok.
- **Utilitário versionado `scripts/ep.mjs`** para a API:
  - lê o token do ambiente e **mascara segredos pela estrutura do JSON** (variáveis só com nomes; texto não-JSON nunca é exibido);
  - a API às vezes trava ou dá timeout: tentar de novo.
- **Reiniciar sem rebuild:** `restartService`, só nos serviços deste app.
- **Logs:** os logs centralizados do Easypanel são pagos. O app registra os próprios erros (seção 8) e o health mostra versão e commit.
- **Drizzle:** nunca escrever à mão a data do journal no futuro: as migrations seguintes deixam de rodar.

---

## 6. Integrações externas, IA e automações

### Integrações

**Regra:**

- **Sem contrato escrito (`docs/apis/<nome>.md`), não se integra.** Parar e pedir.
- **Conferir a documentação oficial** antes de escrever: nomes de campos, versões e comportamento mudam.
- **O serviço de fora vai falhar.** Tempo limite, nova tentativa e mensagem clara para quem usa.
- **Webhooks** com assinatura validada e idempotência.
- **Integração que depende de chave do dono** entra pronta e desligada, com o que falta ligar anotado nas pendências.

### IA

**Regra:**

- **A IA sugere, a pessoa decide.** Nada que a IA produz vira dado definitivo sem passar por uma tela de revisão.
- **A resposta da IA é tratada como entrada de fora:** validada, limpa e cortada nos limites antes de ser guardada.
- **Custo sob controle:** limite diário de uso e modelo escolhível nas configurações.
- **Nos testes, a IA é simulada.** O que só dá para avaliar com o serviço real (a qualidade de um resumo, por exemplo) é dito como não verificado.

### n8n (só quando realmente ajuda)

- **Use para:**
  - automações não críticas e periféricas: avisos, integrações de baixo risco com ferramentas do dono, rotinas de conveniência;
  - protótipos de integração antes de virarem código.
- **Não use para regra de negócio**, nada de que o app dependa para funcionar, nem nada com dados sensíveis sem necessidade. Isso fica no código, testado e versionado.
- **Registrar** cada fluxo criado em `docs/AMBIENTE.md`: nome, gatilho, o que faz. Credenciais só no n8n.

---

## 7. Checklist antes de produção (Altas e Críticas)

- [ ] Verificação local completa, conforme o nível de risco
- [ ] CI verde na PR (ou, sem cota, verificações locais registradas)
- [ ] Staging validado (se adotado)
- [ ] Critérios de aceite ✅, um a um
- [ ] Revisão independente feita, achados reais corrigidos
- [ ] Decisões, roteiro, ambiente, versão e CHANGELOG atualizados e datados
- [ ] Rollback conferido
- [ ] Aprovação explícita do dono
- [ ] Depois do deploy: health com o commit novo, banco ok, worker rodando e uma conferência real (consulta somente leitura)
- [ ] Dono avisado, com o que não foi possível verificar

**Nunca em produção:** dados de demonstração, seeds de teste, apagar ou substituir dados reais.

**Aprovação vale para aquilo que foi aprovado.** Um "pode subir" não cobre a entrega seguinte.

---

## 8. Segurança (obrigatório)

**Regra:**

- **Entrada:** validação no servidor em tudo, com mensagens em português. A tela ajuda; quem decide é o servidor.
- **Autorização** por uma regra única e compartilhada (uma matriz `can()`), conferida no servidor.
- **Recurso de outro dono responde 404** ("não existe"), não "proibido".
- **Rate limit** nas rotas sensíveis (login, MFA, links).
- **Proteções:** injeção, XSS, CSRF e IDOR. Headers de segurança e CSP, com as violações registradas.
- **Papéis de banco com menor privilégio:** app, migrator e somente leitura para investigação. Exceção só registrada em DECISOES.
- **Auditoria** das ações sensíveis em tabela só de inserção, com retenção definida.
- **Segredos:**
  - o dono coloca direto nas variáveis de ambiente (da máquina dele ou do servidor), e eles são usados pelo nome;
  - nunca no Git, nos docs, nos logs, nem repetidos nas respostas;
  - segredo que apareceu onde não devia (conversa, log, commit) não é usado: é trocado;
  - `.env*` fora do Git, exceto `.env.example`.
- **Links e tokens:** aleatórios (32 bytes), só o hash no banco, mostrados uma vez, com validade e revogação.
- **Recurso que abre brecha** (ex.: aprovação automática) entra desligado e pouco visível ("Avançado").
- **LGPD:** coletar o mínimo, retenção definida e exclusão real.
- **O executor não digita senha do dono** em host não local e não manipula credenciais coladas na conversa.
- **Registro de erros no próprio app:** o erro do servidor é gravado numa tabela agrupada por rota. Erro 500 se investiga **por ali, pela causa real**, nunca por suposição.
- **Segurança sem atrito:** começar com o que protege sem atrapalhar o dia a dia e apertar quando houver motivo real. Regra que incomoda sem necessidade acaba contornada.

**Adaptar** (decidido na ficha da seção 1):

- **Senhas e sessão (o que funcionou):** Argon2id, mínimo de 8 caracteres e bloqueio de senhas comuns; MFA (TOTP + códigos de recuperação) com dispositivo confiável por 7 dias.
- **Multi-tenant (se houver):**
  - toda tabela com `organization_id` nasce com RLS habilitado e **forçado**;
  - o acesso passa por um `withTenant()` que informa só a organização;
  - teste de isolamento no banco e uma suíte anti-IDOR com a lista de casos.
- **Quem entra sem login** (links de pedido, acompanhamento): token no link ou bilhete assinado pelo sistema de origem, vendo só o que é seu.
- **Criptografia de campos sensíveis:** AES-256-GCM, com chave derivada por HKDF por finalidade e AAD amarrando o dado ao dono.
- **Software instalado em máquinas (se houver):**
  - conexão só de saída;
  - credencial por dispositivo;
  - comandos assinados com expiração;
  - atualização com manifesto assinado e rollback, que nunca deixa a máquina sem o programa;
  - um vigia que religa o serviço.

---

## 9. Identidade visual, UI e UX

### Identidade do cliente
- No início, coletar logo, cores, fontes e o site atual do cliente.
- **Cores fortes ou marcantes entram com discrição, mas presentes:**
  - a cor da marca vira destaque (botões principais, links, estados ativos, detalhes de gráfico);
  - nunca vira fundo inteiro nem cansa a vista;
  - a paleta é ajustada para contraste AA nos dois temas (a cor da marca pode precisar de uma variação mais clara no escuro).
- Sempre dentro do que é software moderno: limpo, com respiro, tipografia boa, nada datado.
- **Cores sempre agradáveis, que não cansam:** fundos neutros, saturação controlada, status (ok, atenção, crítico) distintos da cor da marca.

### Design system (primeiras entregas)
- **Proposto pelo executor**, já aplicado: tokens de cor, tipografia, componentes, tema **escuro, claro e sistema** (sempre os três).
- Segue com a proposta até o dono aprovar ou pedir ajuste.
- Uma página "vitrine" do design system ajuda o dono a avaliar.
- Em escolhas de gosto (login, símbolo, nome), mostrar duas ou três opções em prévia e deixar o dono escolher ou misturar.

### Tecnologia de front
- **Princípios:** atual, muito difundida, bonita, estável e leve na medida do possível.
- **Opções:** Tailwind + shadcn/ui (Radix), Chakra UI ou equivalente moderno. Escolher na entrega do design system e registrar.
- **Versões:** estáveis, fixadas e registradas na primeira entrega.

### Tela de login
- **Impactante e temática:** conta a história do produto com uma animação de fundo viva e sutil, ligada ao tema. Exemplos:
  - no Nexium RMM, a "órbita de controle" animada;
  - na Gestão de Expediente, um relógio que mostra a hora real ao fundo;
  - no Nextask, um horizonte com constelação cujo céu acompanha a hora real.
- Sistema fechado de empresa (sem cadastro público) pode usar **login em modal centralizado** sobre esse fundo.
- Leve: a animação nunca atrasa o login, e respeita "reduzir movimento".

### UX (não pecar)
- **Navegação:**
  - sempre um **botão de voltar** claro nas telas internas, além do breadcrumb quando houver profundidade;
  - funções importantes ficam no **menu lateral** (submenu por assunto), nunca escondidas como botão numa página;
  - nomes claros para o dono (ex.: "Dashboard gerencial", não "Crescimento").
- **Carregamento:**
  - skeleton em todo carregamento;
  - em trocas de tela muito rápidas, o skeleton fica visível por **até ~1 s** (mínimo agradável), para a tela não "piscar";
  - nunca atrasar além do necessário.
- **Estados:**
  - toda tela tem estado vazio, estado de erro e feedback em toda ação;
  - erros em linguagem humana, nunca a mensagem técnica;
  - tela de erro nunca aparece por motivo falso.
- **Confirmações:** em ações destrutivas, com o nome digitado em ações em massa e exclusões grandes.
- **Listas e filtros:**
  - paginação em toda lista;
  - filtros aplicam na hora (texto com pausa curta), sem botão "Filtrar";
  - **nunca `<select>` nativo**: fica apagado no escuro do Windows; usar o Select do design system.
- **Ações:**
  - **automático > botões:** nada de fileira de botões de "atualizar"; configuração salva ao escolher;
  - ações destrutivas num menu "Mais ações";
  - sem barra de rolagem horizontal visível em abas.
- **Acessibilidade:** mobile-first, contraste AA, teclado, labels e números tabulares.
- **Módulo inacabado:** componente "Em construção" (ícone, descrição, previsão).

### Dados e gráficos
- **Dashboards:** vivos, estilo Power BI, com KPIs, cores, filtros, interação e drill-down. Nada de painel só de texto.
- **Dados financeiros sempre em gráficos o mais interativos e bonitos possível:** tooltip, filtros de período, comparação e exportação.
- Paleta de gráfico validada nos dois temas, com tabela alternativa para quem não enxerga o gráfico.
- Relatórios prontos para entregar: impressão A4 ou PDF e CSV.

### Conferência visual
- Antes de entregar UI: escuro, claro e celular, conferidos de verdade (capturas no navegador local ou Playwright).
- O que não deu para ver é dito ao dono, e a aparência fica como pendência dele.
- **Prints do dono podem estar recortados:** não deduzir que algo está escondido pelo que ficou fora do print. Perguntar antes de mudar o layout.

---

## 10. Testes e validação

**Regra:**

- **Quanto testar segue o risco** (seção 3). Teste não é enfeite: cada um existe para barrar um erro que custaria caro.
- **Antes de dar como pronto:** build, lint, typecheck, testes, critérios um a um, deploy e health.
- **Testar os estados vazios e de erro**, não só o caminho com dados: lista vazia, erro, limite, entrada inválida, permissão negada.
  - Lição real: um aviso de "nenhuma política" derrubava a página (componente do servidor passando função para componente do navegador). O teste só tinha passado pelo caminho com dados.
- **Banco de verdade nos testes de banco.** Simulação de banco esconde erro de consulta, de migration e de regra.
- **Um teste de ponta a ponta do build real** a cada entrega grande: sobe o sistema como vai para produção, com os serviços externos simulados falando o protocolo de verdade. Sem staging, é o que mais se parece com produção.
- **Defeito achado:** primeiro o teste que o reproduz, depois a correção, depois a busca pelo mesmo padrão no resto do código.
- **Datas e fusos:** o teste usa o mesmo "hoje" que o sistema usa.
  - Lição real: um teste inseria o dia pelo relógio do banco (UTC) e falhava só entre 21h e meia-noite.
- **O executor testa sozinho primeiro.**
- **Login real** em staging ou produção (senha + MFA) é do dono: o executor não digita senha em host não local e diz o que não conseguiu conferir.
- **Testes temporários** ficam numa pasta própria (`__e2e_tmp__/`), e a limpeza apaga só ela. Conferir `git status` antes do commit; nunca apagar uma pasta `__tests__` existente.
- **Quando precisar do dono para testar:**
  - passo a passo para leigo, com comando pronto e os valores reais dele (nada de exemplo);
  - no PowerShell, `curl.exe`;
  - resposta esperada, o que significam os erros comuns e o que colar de volta;
  - comandos em máquinas de cliente são executados por ele.
- **Pendências de teste do dono** ficam anotadas e são lembradas antes do release.

**Adaptar:** as ferramentas. O que funcionou: Postgres embutido na máquina e um contêiner da mesma versão no CI, sem abrir porta em banco compartilhado; um `scripts/smoke.mjs` para o teste de ponta a ponta. A regra é só uma: o que é do próprio sistema roda de verdade; o que é de fora é simulado com fidelidade.

---

## 11. Registrar decisões e relatar

### Decisões

**Regra** (vale igual em qualquer sistema):

- Um arquivo só: `docs/DECISOES.md`, no formato `D-NNN | data | decisão | motivo`.
- **Entra ali:** toda mudança de rumo, toda escolha entre alternativas reais, toda exceção a uma regra e toda escolha de risco aceita pelo dono.
- **O motivo é obrigatório.** Decisão sem motivo não ajuda quem chega depois.
- **Não se apaga nem se reescreve.** Uma decisão nova substitui a antiga citando o número dela; a antiga fica riscada.
- Separar o que foi **decidido pelo dono** do que é **proposta do executor**, que vale até ele ajustar.
- Manter uma lista **"Em aberto (preciso do dono)"**.
- Escolha de risco aceita (por exemplo, ficar sem backup) é registrada e **não se insiste depois**. Reabre-se só se o dono pedir.

### Relatório de entrega (modelo)

```
# Relatório — <código> <nome>
**Status:** Concluída | Parcial | Bloqueada
**Critérios de aceite:** cada um com ✅/❌ e observação
**O que foi feito / Arquivos principais / Recursos criados (servidor, GitHub, automações; sem segredos)**
**Testes executados e resultado**
**Revisão independente:** achados por gravidade, o que foi corrigido e o que foi aceito
**O que não foi verificado**
**Pendências e riscos / Decisões tomadas (D-NNN) / Sugestões fora do escopo / Skills usadas / Precisa do usuário**
## Análise do executor
Melhorias por conta própria · Onde discordo · Riscos adiante · Nota de confiança (1–5)
```

---

## 12. Skills, agentes e revisão independente

### Revisão independente

**Regra:**

- **Quem revisa não é quem escreveu.** A revisão das Altas e Críticas é feita por um agente com contexto limpo, que recebe o código, não a conclusão.
- **O revisor confirma cada achado no código** antes de relatar. Achado sem prova não conta.
- **Nas Críticas, duas revisões:** uma de segurança (isolamento, acesso, entrada) e uma de regressão.
- **Achado real é corrigido com teste.** Achado aceito sem correção é registrado com o motivo.
- **O relato de um agente não é prova.** O resultado é conferido antes de ser dado como pronto.

### Frentes paralelas

- **Só com fronteira clara:** o banco e os contratos entre as frentes são escritos antes, e cada frente recebe a lista do que não pode tocar.
- **Correções numa frente só,** para não haver conflito.
- **Adaptar:** quantas frentes. Em sistema pequeno, uma só costuma bastar.

### Skills

- **Na revisão de cada entrega,** sugerir skills que sejam perfeitas para a tarefa (gráficos, documentos, revisão de código, segurança, design…). Dizer em uma linha por que ajudam. O dono decide.
- **No fim do projeto,** catalogar abaixo as skills e práticas usadas e aprovadas, com a tarefa em que serviram.
- **Cuidado:** a lista é ponto de partida, não receita. Cada projeto avalia de novo se existe algo melhor ou mais adequado.

### Já usadas e aprovadas

| Skill ou prática | Onde serviu | Observação |
|---|---|---|
| `dataviz` | Gráficos, KPIs e dashboards (RMM: dashboard gerencial e capacidade; Nextask: dashboard de evolução) | Paleta validada nos dois temas, forma de cada gráfico, tabela alternativa. Evitou a rosca e as cores sem validação |
| `docx` | Documento Word entregue ao dono | |
| `claude-api` | Integração com a API do Claude: formato da chamada, saída estruturada, erros, modelos | Consultar antes de escrever; a API muda |
| Agente revisor independente | Antes de cada produção Alta ou Crítica | Achou algo relevante em todos os módulos |
| Agente de correções único | Depois de cada revisão | Cada correção com teste |
| Frentes paralelas com arquivos próprios | Regras em duas ou três frentes, telas em duas | Funciona com banco e contratos escritos antes |
| Teste de ponta a ponta do build | A cada módulo | Indispensável sem staging |
| Conferência da documentação oficial antes de integrar | Resend, GitHub, Web Push, Next (CSP), API do Claude | Não confiar na memória para nome de cabeçalho, versão de API ou comportamento do framework |

**O que não funcionou tão bem:** a conferência visual pelo navegador embutido, quando o painel é estreito (as capturas saem pequenas demais para julgar acabamento). O que é aparência ficou para o dono conferir.

### Opcionais para front-end, SEO e velocidade (ainda não usadas por nós)

Lista conferida em dez/2026. Nenhuma é obrigatória: sugerir na revisão da entrega quando encaixar, e o dono decide.

| Skill | De onde vem | Para quê | Quando vale |
|---|---|---|---|
| `frontend-design` | Anthropic (`anthropics/skills`) | Interface com direção visual própria, fora do "padrão de IA": tipografia, cor, composição, movimento | Design system, tela de login, páginas públicas, qualquer tela que precise de personalidade |
| `theme-factory` | Anthropic | Temas prontos de cor e fonte para aplicar e comparar | Propor duas ou três direções visuais para o dono escolher |
| `brand-guidelines` | Anthropic | Aplicar uma identidade de marca de forma consistente | Cliente que já tem manual de marca |
| `webapp-testing` | Anthropic | Testar a aplicação local no navegador com Playwright | Conferência visual e de fluxo antes de entregar |
| `web-design-guidelines` | Vercel (`vercel-labs/agent-skills`) | Revisar o código da interface contra boas práticas de acessibilidade, desempenho e UX | Revisão de telas antes de produção |
| `react-best-practices` | Vercel | Regras de desempenho para React e Next.js, por ordem de impacto | Todo projeto em React ou Next.js |
| `react-view-transitions` | Vercel | Transições animadas entre páginas e elementos | Quando a navegação pede movimento, sem pesar |
| `composition-patterns` | Vercel | Padrões de composição de componentes | Componentes que acumulam propriedades demais |
| `core-web-vitals` | Addy Osmani (`addyosmani/web-quality-skills`) | Diagnóstico e correção medidos de LCP, INP e CLS | Página lenta, ou antes de publicar página pública |
| `performance` | Addy Osmani | Medição em campo e em laboratório, carregamento e execução | Qualquer queixa de lentidão |
| `seo` | Addy Osmani | Rastreamento, dados estruturados, metadados | Só em páginas públicas |
| `accessibility` | Addy Osmani | Conformidade WCAG, leitor de tela, teclado | Revisão final de acessibilidade |
| `web-quality-audit` | Addy Osmani | Auditoria geral nas categorias do Lighthouse | Fechamento de um módulo com telas públicas |
| `claude-seo` | Comunidade (`AgriciDaniel/claude-seo`) | Auditoria completa de SEO de um site | Site institucional ou de conteúdo, em que busca é o objetivo |

**Regras para usar estas skills:**

- **Sair da caixa sem quebrar o padrão.** A ousadia visual vale para identidade, login e páginas públicas. As regras da seção 9 continuam valendo: três temas, contraste AA, estados de tela, "reduzir movimento".
- **SEO só onde há página pública.** Sistema fechado atrás de login não precisa de SEO; precisa de velocidade.
- **Velocidade se mede, não se supõe.** Medir antes e depois (Lighthouse ou equivalente) e registrar os números no relatório.
- **Skill de terceiro é código de fora.** Antes de instalar: ler o que ela contém, preferir fonte conhecida, instalar só no projeto e com o ok do dono. As da Anthropic vêm de `anthropics/skills`; as outras se instalam com `npx skills add <dono>/<repositório>`.
- **Depois de usar,** a skill que se provou boa sobe para a tabela "Já usadas e aprovadas"; a que não ajudou é anotada em "O que não funcionou".

---

## 13. Decisões do dono que valem como ponto de partida (reabrir só se ele pedir)

**Processo:**
- O executor planeja e executa; não há "arquiteto" separado. Pergunta só o que muda direção.
- Antes de cada entrega, um resumo curto com sugestões para o dono comentar.
- Com staging: acumulado e produção em lote quando o dono pedir ("quero o resumo e pode subir para produção" = resumo de tudo desde o último release + release).
- Sem staging: cada entrega sobe sozinha, depois do "aprovado, subir" do dono.
- Correção de erro em produção sobe como versão de correção, pelo mesmo caminho das outras. Avisar quando estiver no ar.

**Escolhas de risco que o dono pode aceitar conscientemente** (perguntar no início, registrar e não insistir depois):
- ficar sem staging;
- reautenticação em ações sensíveis;
- proteção técnica de branch;
- backup de banco;
- rotação de chaves;
- assinatura de código.

**Ajustes que o dono fez no caminho (evitar de saída):**
- **Segurança sem atrito:**
  - senha mínima de 12 foi achada exagerada: 8 + MFA + bloqueio de senhas comuns;
  - dispositivo confiável de 1 dia incomodava: 7 dias.
- **Permissões:** restrições finas que atrapalham a operação do dia a dia (escopo por cliente para o técnico) foram removidas. Começar simples e restringir quando houver motivo real.
- **Modelagem de dados:**
  - entidades diferentes ganham tabela própria, em vez de um "tipo" dentro de outra;
  - configurações ficam no lugar de onde fazem parte, não presas a um módulo.
- **Alertas:** devem considerar o contexto real, para não gerar falso positivo. Melhor um aviso a menos do que ruído.
- **Menus:** reorganizados por assunto, com submenus; itens raros viram cartões em Configurações.
- **Recursos que abrem brechas** entram desligados e pouco visíveis ("Avançado").
- **Etapas grandes do roteiro** (go-live, documentação extensa) foram reduzidas ou canceladas quando não agregavam: preferir entregas úteis.
- **Etapas pequenas demais** geravam testes sobrepostos: no Nextask viraram grandes módulos.
- **Menos peças no servidor** em app pequeno: fila no próprio banco em vez de mais um serviço.

**Stack que funcionou bem** (referência, não obrigação; avaliar de novo a cada projeto):
- pnpm (+ Turborepo em monorepo);
- Next.js (App Router) + TypeScript, Tailwind + shadcn/ui, TanStack Query/Table, Recharts, Zod, Better Auth, Drizzle;
- worker Node com BullMQ + Redis, ou pg-boss no próprio Postgres em app pequeno (Playwright para PDF);
- Go para serviços de conexão e programas instalados;
- PostgreSQL (+ TimescaleDB para séries temporais);
- Resend para e-mail; API do Claude para IA.

---

## 14. Comunicação

- **Idioma:** respostas em pt-BR; código e commits em inglês.
- **Avisos:** avisar quando um deploy terminar e dizer exatamente o que o dono precisa fazer.
- **Status honesto:**
  - teste que falhou é dito com a saída;
  - passo pulado é dito;
  - o que não foi possível conferir é dito.
- **Pendências do dono** (testar, trocar uma chave, decidir algo) ficam numa lista e são lembradas, sem insistir no que ele já recusou.

---

## 15. Lições que já pagamos para aprender

- **Teste só no caminho com dados deixa passar tela que quebra vazia.**
- **Teste que depende do relógio do banco falha em certas horas.** Usar o "hoje" do sistema.
- **O worker nem sempre sobe junto com o web.** Conferir sempre.
- **A revisão independente achou algo relevante em todos os módulos** (isolamento, alertas repetidos, atualização que deixava máquinas sem o programa). Ela se paga.
- **Produção em lote**, quando há staging, reduziu o risco e o trabalho de conferência.
- **Segurança exagerada foi desfeita pelo dono.** Começar no ponto razoável.
- **Permissão fina demais atrapalhou a operação.** Começar simples e restringir com motivo.
- **Alerta com falso positivo vira ruído.**
- **Formalidade que não agrega é cortada.** Preferir entregas úteis.
- **Conferência visual em painel estreito engana.** O que é aparência fica para o dono conferir.
- **Abrir porta em serviço compartilhado para facilitar teste não vale o risco.** Trazer o banco de teste para a máquina.

Acrescente aqui as lições do próximo sistema.

---

## Anexo A — Modelo de `CLAUDE.md` para o sistema novo

```
# <Nome do sistema>

<Uma linha: o que é e para quem.>

Leia antes de agir: docs/PLAYBOOK.md (como trabalhar), docs/BLUEPRINT.md (o que construir), docs/ROADMAP.md (entregas), docs/DECISOES.md.

## Regras que não podem ser esquecidas

- <Staging ou só produção, e o que isso exige antes de todo deploy.>
- <Servidor: o que pode e o que não pode ser tocado.>
- Segredos só em variáveis de ambiente, usados pelo nome. Nunca no Git, nos docs, nos logs ou nas respostas.
- Toda entrega tem nível de risco. Altas e Críticas: revisão independente + ok do dono antes de produção.
- Nunca parar ou matar processos que não sejam deste projeto.
- Mudança de rumo vai para docs/DECISOES.md.
- Respostas, interface e docs em pt-BR. Código e commits em inglês (Conventional Commits).
- Nunca <select> nativo. Sempre escuro, claro e sistema.
- <Outras regras que não podem falhar neste sistema.>
```

## Anexo B — Modelo de plano de entrega

```
# <Código> <Nome>
Risco: Baixa | Média | Alta | Crítica
Objetivo:
Escopo:
Fora do escopo:
Testes previstos:
Critérios de aceite:
Rollback:
```

## Anexo C — Como dois projetos foram fatiados (referência)

### Nexium RMM: ~60 etapas pequenas, com staging, do zero à produção em cerca de 7 semanas

| Fase | Etapas | O que entregou |
|---|---|---|
| **Fundação** | E01–E03 | Monorepo, servidor, DNS, banco com migrations, design system com escuro e claro, casca com navegação e "Em construção" |
| **Acesso** | E04–E07 | Login + MFA + dispositivo confiável, e-mails (Resend), multi-tenant com RLS e papéis, auditoria com filtros e CSV |
| **Estrutura** | E08 | Empresas, sites e políticas herdáveis |
| **Agent** | E09–E13 | Protocolo seguro, instalador MSI, auto-update, inventário, métricas (gráficos e ao vivo), saúde do disco e da segurança |
| **Operação** | E14–E20 | Alertas e perfis configuráveis, alertas por e-mail, campos customizados, biblioteca, execução e agendamento de scripts, acesso remoto |
| **Gestão** | E21–E23.4 | Dashboard, editor de relatórios, PDF, link para o cliente, relatórios agendados, relatórios com a identidade do MSP |
| **Rede** | E24–E25.1, E36, E42–E43b, E46–E46b, E49 | Descoberta, ativos sem agent, topologia lógica e física (SNMP), conflito de IP, latência e Wi-Fi, diagnóstico de lentidão e de rede |
| **Controle do PC** | E25.2–E25.4, E35, E37–E40, E44 | Horário de uso, Windows Update, aplicativos (winget), usuários locais, limpeza de disco manual e automática, antivírus exigido |
| **Robustez** | E26–E27, E29, E50–E51, E54 | Horário dos técnicos, hardening e observabilidade, central de ajuda, saúde dos agents, consulta somente leitura em produção, atualização com rollback, vigia do serviço |
| **Atendimento** | E33–E34, E45–E47 | Ícone na bandeja, chat com o suporte, integração com o helpdesk |
| **Patrimônio** | E31–E32 | Bens e estoque |
| **Relatórios** | E41, E48 | Setores, usuário mostrado |
| **Portal do cliente (RH)** | E52–E53, E55–E57 | Acesso próprio, pedido de mais tempo, avisos por e-mail, calendário com feriados |
| **Dono da plataforma** | E58 | Dashboard gerencial de crescimento, relatório para precificação, alertas de capacidade |

### Nextask: 4 etapas de fundação e 6 grandes módulos, sem staging

| Entrega | Risco | O que entregou |
|---|---|---|
| **Fundação** (E01–E04) | — | Repositório, servidor, domínio e health; banco com papéis de menor privilégio; design system e tela de login; login com MFA |
| **M1 — Trabalho** | Alta | Casca do app, clientes, projetos e pessoas, cards com kanban, to-do diário, captura rápida e busca |
| **M2 — Reuniões e semana** | Alta | Reuniões com transcrição e resumo por IA, fechamento da semana, lançamento de horas, calendário |
| **M3 — Solicitações** | Crítica | Links de pedido, fila de análise, página de acompanhamento, e-mail e lembretes |
| **M4 — Resultados e cofre** | Média | Metas, dashboard de evolução, cofre por cliente e projeto, GitHub |
| **M5 — Pessoal e acabamento** | Média | Área pessoal, app instalável, revisão final de segurança e de acessibilidade |
| **M6 — Link identificado** | Alta | Entrada identificada por bilhete assinado a partir dos sistemas do dono |
