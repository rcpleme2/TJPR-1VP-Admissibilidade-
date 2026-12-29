# Admissibilidade Recursal – TJPR 1ª Vice-Presidência

Triagem assistida por IA de Recursos Especiais e Extraordinários: extrai dados dos autos, preenche o checklist A–J,
recalcula prazos em código, verifica as súmulas/temas citados e gera uma **minuta-rascunho** (editável, exportável em PDF e Word).

> A saída é rascunho de apoio. Toda minuta, data e citação deve ser conferida por humano antes de qualquer uso.

## Assistente de admissibilidade do recurso especial (fluxo principal)

A IA lê as peças e **sugere**; a pessoa só **valida**. O código decide a precedência, controla o fluxo e redige a minuta (`shared/assistente.ts`). Escopo: admitir, inadmitir, negar seguimento, sobrestar ou retratar (art. 1.030 do CPC); prazo, preparo, representação e relevância ficam fora.

1. **Documentos** — recurso especial, contrarrazões, acórdão recorrido, acórdão dos embargos e outros (o tipo é sugerido pelo nome do arquivo e pode ser trocado); instruções específicas (até 1.500 caracteres) e "Ver e editar os prompts" (alterações ficam no navegador).
2. **Análise** — os **dados do processo** (número, partes, datas, órgão, alíneas, ementa, resultado dos embargos, tópico de relevância) são lidos das peças no navegador, sem IA (`shared/dadosBasicos.ts`); o que não for achado com segurança fica vazio e a pessoa preenche. A IA faz só a triagem das questões, pelo envio direto (`POST /api/assistente/inicio`), e a tela passa ao andamento assim que o botão é acionado. **Temas sem pesquisa na web:** a triagem recebe os temas do STJ parecidos com as peças, tirados da base oficial (dados abertos do STJ, atualizada às sextas), e não pesquisa na web; só pesquisa (até 3 buscas e 4 páginas, no Claude) se a base estiver indisponível. Depois da resposta, o código confere cada tema do STJ na base (`conferirTemasNaBase`): número, situação e coerência com a conclusão (tema pendente marcado como conforme, tema julgado marcado como afetado, tema cancelado); se o tema existe, a tese ou a questão passa a ser o texto oficial. A conferência mostra o resultado em cada tema e, se a pessoa trocar o número, o botão "Conferir na base do STJ" refaz a consulta. Temas do STF não têm base local e ficam marcados para conferência no portal do STF.
3. **Questão prejudicial** — precedência no código: monocrática sem agravo interno (Tema 1.423) → Turma Recursal (Súmula 203/STJ) → tema afetado (sobrestar) → tema contrário (retratação, art. 1.041, § 1º) → todas as questões conforme (negar seguimento). "Concordo" leva à minuta; "Discordo" segue para os demais requisitos.
4. **Conferência** — demais requisitos (`POST /api/assistente/requisitos`) para as questões sem tema conforme; cada conclusão mostra justificativa e trecho, pode ser corrigida e marcada como conferida. **Súmula 83 com a base do STJ:** o exame dos requisitos e a verificação recebem, por questão, até 6 acórdãos do STJ sobre a mesma questão jurídica (base de jurisprudência, abaixo), sem pesquisa na web; a conclusão "Jurisprudência do STJ" mostra os acórdãos enviados, e a IA só cita em "precedentes" os que fundamentam a conclusão. Todos os óbices de cada questão entram na minuta. Enquanto o exame dos requisitos está em curso, a tela fica em espera; o registro guarda que ele foi enviado (`aguardando`, com a hora e se foi em lote), e, se a página for fechada antes da resposta, isso fica visível ao reabrir.
   **Lote retomável**: no envio em lote do Claude, o número do lote é gravado no registro assim que é criado, e o lote não é cancelado se a página fechar ou a conexão cair. Ao reabrir o registro, a tela consulta o lote (`POST /api/assistente/lote`) na hora e a cada minuto, até o resultado chegar; o exame dos requisitos e a verificação aparecem na conferência como se a página nunca tivesse fechado. O lote fica até 24 horas na fila do fornecedor e o resultado, 29 dias. "Cancelar" na tela cancela o lote no fornecedor (`POST /api/assistente/lote/cancelar`). Sem as peças não há correção de formato: se o lote retomado vier fora do formato, é preciso reenviar com os arquivos (guardados no navegador do primeiro processamento); e a verificação depois de um pedido 3 retomado também precisa deles. O servidor guarda só um registro pequeno de cada lote (`sistema/lote-assistente-{id}`: usuário, modelo, etapa, se usou a chave geral), nunca as peças nem a chave. Com a própria chave, a consulta exige a mesma chave do envio. Com a chave geral, a página fechada lança no consumo um valor provisório (a reserva, US$ 0,50), trocado uma única vez pelo custo real quando o lote é retomado.
   **Verificação dos requisitos** (`POST /api/assistente/verificacao`): terminado o exame dos requisitos, o motor escolhido como **verificador** relê as peças e confirma, contesta ou deixa em aberto cada conclusão, com justificativa e trecho próprios. As divergências aparecem destacadas na conferência, com a opção de usar o valor sugerido; a decisão continua com a pessoa. A triagem é feita só pelo analista. Com o verificador em "Nenhum" ou "Copilot", o assistente não faz essa verificação.
   **Situação de cada requisito** (`situacaoRequisitos` e `desfechoNoExame` em `shared/assistente.ts`, sem IA): óbice configurado, óbice afastado ou **não verificado**. A resposta da IA só vale com justificativa, trecho localizado na peça ou fonte, sem contradição entre os campos e sem objeção do verificador; busca sem resultado, base indisponível e peça sem texto geram "não verificado". Requisito determinante não verificado (todos, salvo a divergência quando o recurso também vem pela alínea "a") ou falta do motivo da admissão levam a questão a **"Exige verificação humana"**, com a lista do que falta. O óbice segue a mesma exigência. A conferência ou a correção da pessoa verifica o requisito. A única questão que sustenta a subida das demais pede uma conferência reforçada, e a mudança de tema na conferência recalcula sobrestamento e retratação. Análises já aprovadas não mudam.
   **Revisão contrária** (`POST /api/assistente/revisao`): depois da verificação, uma chamada separada relê as peças para derrubar o resultado proposto. Onde se propõe admitir, procura o óbice mais forte; onde se propõe barrar, procura a razão para afastar cada óbice; e, nos dois casos, compara as justificativas entre si e com o resultado. Quem a faz é o motor do verificador (sem ele, o do analista). As regras são do código (`tarefaDaRevisao`, `semProva`, `contradicoesConfirmadas`): só pesa a objeção com trecho localizado na peça ou precedente localizado na fonte, e só vale a contradição cujas frases constam mesmo das respostas. Objeção que pesa torna o requisito "não verificado", mostra a divergência e impede a admissão automática; o óbice contestado deixa de barrar sozinho. Sem a revisão, ou se o resultado mudou depois dela, nenhuma questão é dada como "admitir": a pessoa pede a revisão ou marca que fez essa busca. A inadmissão não depende da revisão.
   **Pergunta de cada requisito** (`PERGUNTAS` e `CRITERIOS_REQUISITOS` em `shared/assistente.ts`): a mesma pergunta vai ao analista e ao verificador e aparece na tela. A IA pode responder `naoVerificado`, que nunca equivale a óbice afastado. Na Súmula 283/STF, ela lista os fundamentos do acórdão e o trecho do recurso que ataca cada um (`fundamentosTabela`), e a conclusão sai da tabela por código (`concluirFundamentos`): sem trecho, o fundamento não foi impugnado. Na Súmula 83/STJ, compara-se o resultado do acórdão com o do precedente, que precisa constar da base ou do acórdão. Na Súmula 284/STF, pergunta-se se o artigo tem comando que sustente a tese. Prompt personalizado sem esses critérios os recebe ao fim, onde prevalecem. Se a base de jurisprudência não puder ser consultada, a IA é avisada.
   **Precedentes citados** (`shared/precedentesCitados.ts`, sem IA): o código extrai das peças, inclusive das transcrições, todos os temas do STJ e do STF, IRDR, IAC, SIRDR e recursos paradigmas, e informa a situação, a tese, o alcance da suspensão, a fonte e a data. Os do STJ vêm da base oficial; os do STF e dos tribunais locais, sem base, ficam como "situação não verificada". A IA diz a relação de cada um com a questão (`temasExaminados`): resolve o mérito, invocado só para pedir suspensão, reforço ou nenhuma. "Não há tema" só vale depois de examinados todos; peça em imagem, onde não se pode procurar, gera "não verificado".
   **Utilidade atual do pedido** (`objeto`): conclusão própria, que diz se fato posterior esvaziou a pretensão. "Perda de objeto" exige a situação oficial do precedente ou o trecho da peça e leva a "Julgar prejudicado" (art. 932, III, do CPC), sem contar como óbice nem entrar no arrastamento. Se o precedente foi invocado só para suspender e a base mostra que já foi julgado, cancelado ou não tem ordem de suspensão, a resposta "o pedido continua útil" fica como não verificada.
5. **Minuta** — só é gerada depois que **todas** as conclusões estiverem conferidas ou alteradas (a tela lista as que faltam). O código redige no padrão do manual de redação da 1ª Vice-Presidência: frases curtas em ordem direta, relatório no pretérito com verbos variados, voz passiva sintética ("Rejeitaram-se os embargos"), datas DD/MM/AAAA (padrão de todo o sistema, `shared/datas.ts`), "Súmula nº 7 do STJ", artigos agrupados por diploma ("dos arts. 186 e 945 do CC"). Cada óbice vem em parágrafo próprio, com conectores, e cita os trechos que o sustentam ("Confira-se o trecho do acórdão:" e "Veja-se o trecho das razões recursais:"); no óbice de fatos e provas, a IA indica o trecho do recurso que dependeria de nova valoração das provas (`fatosRecursoTrecho`; nos registros antigos, usa-se o trecho do argumento). As premissas devolvidas pela IA são normalizadas para não repetir a frase de ligação ("o acórdão concluiu que…"). **Admissão fundamentada:** para cada questão admitida, a minuta expõe os motivos (questão federal, prequestionamento, impugnação dos fundamentos, ausência de reexame de provas e o campo `motivoAdmissao`, editável em "Por que admitir"). **Divergência jurisprudencial:** a alínea "c" só é atendida com cotejo analítico, isto é, paradigma identificado, identidade fática demonstrada (`similitudeFatica`) e soluções opostas comparadas (`solucaoDivergente`); afirmar que a divergência é evidente ou só transcrever ementas não basta. A falha só na divergência não impede a admissão pela alínea "a". **Arrastamento:** admitida uma questão, as que têm óbice seguem ao STJ sem exame dos óbices na minuta (Súmulas 292 e 528/STF, por analogia); as de tema conforme continuam com seguimento negado. A minuta é editável, copiável e exportável em Word.
   **Peça e página:** toda transcrição da minuta e da tela traz a peça e a página ("acórdão recorrido, p. 4"). O navegador procura o trecho no texto das peças (`origensDosTrechos` em `shared/trechos.ts`) e usa o marcador `[p. N]`; na peça escaneada, vale a página que a IA informou (campo `paginas`). Sem nenhuma das duas, sai "página não identificada". **Ordem:** as questões admissíveis vêm primeiro na conferência e na fundamentação. **Omissão:** a conferência compara, lado a lado, a alegação do recurso (`omissaoRecursoTrecho`) e a análise do acórdão (`omissaoTrecho`). **Relevância:** o tópico é exigido se o último acórdão, o dos embargos se houver, foi publicado a partir de 03/09/2026 (`relevancia` em `shared/assistente.ts`); se faltar no recurso, o sistema sugere a inadmissão como questão prejudicial.
6. **Aprovação** — ao fim da página, "Aprovar análise" (com tudo conferido) conclui o registro com o nome e a data e oferece a inclusão no banco de decisões; qualquer alteração posterior retira a aprovação.

**Espera:** entre o envio e o fim da última etapa (demais requisitos, verificação, se houver, e revisão contrária), a tela mostra só o andamento (`ProcessandoExame.tsx`); o resultado aparece de uma vez.

**Relatório de divergências** (link na lista de análises; `GET /api/relatorios/divergencias?dias=90&situacao=todas|revisados`): compara, nos registros do assistente, o que a IA sugeriu com o valor final conferido ou corrigido pela equipe. Mostra, por conclusão, quantas foram corrigidas entre as examinadas, as trocas mais comuns, exemplos com a justificativa da IA e pontos de atenção para os prompts (20% ou mais de correção, com ao menos 3 conferências). Só conta o que foi conferido ou corrigido; nada é alterado automaticamente (`shared/divergencias.ts`).

**Medir o acerto da IA** (botão no relatório de divergências): refaz exames já conferidos com o motor e os prompts atuais e compara com o gabarito (`shared/avaliacao.ts`). Cada caso é um arquivo JSON no computador da pessoa, com as peças e as conclusões conferidas, criado por "Guardar como caso de avaliação" no fim do exame; nada disso é gravado no servidor. O resultado sai por recurso e por questão, com as admissões e as inadmissões indevidas contadas em separado; "exige verificação humana" conta como acerto quando é a resposta do gabarito. Em `tests/casos/` há 24 casos fictícios prontos para abrir nessa janela.

**Reprocessar com novas orientações** (fim da tela do exame): manda a IA examinar de novo, no mesmo registro, tudo ou só os demais requisitos. Precisa das peças no navegador. A versão anterior fica no histórico. Também serve para os registros feitos em lote.

**Lote por pasta — desativado por enquanto** (`LOTE_POR_PASTA` em `shared/regras.ts`; os lotes já enviados seguem até o fim). Quando ativo (link em "Novo exame"): lê no navegador uma pasta com as peças de vários processos, reúne-as por processo (pasta com o número, subpasta, nome do arquivo ou texto). O número do registro é sempre o da pasta (ou o do nome do arquivo); sem ele, a pessoa informa na lista. O número lido pela IA ou citado nas peças costuma ser o do processo principal e nunca é usado. O sistema sugere o tipo de cada peça, aponta o que falta e estima o custo (`shared/lotePasta.ts`, `src/components/LoteView.tsx`). O envio pode ser parcial: os que têm problema não impedem os demais e podem ser excluídos da lista. Os processos marcados entram numa fila (`src/lib/filaLote.ts`): pedidos 1 e 2 num lote do Claude → registro criado (restrito, se marcado) → pedido 3 em outro lote → registro atualizado. Com questão prejudicial, o processo espera a decisão da pessoa. Rotas: `POST /api/assistente/pasta/enviar` (cria o lote e devolve o número) e `/pasta/consultar` (até 20 lotes), com limite próprio de 400 pedidos em 15 minutos por pessoa. Com a chave geral, o custo previsto é lançado no envio e trocado pelo real quando o resultado chega. A fila fica no `localStorage` (números, nomes dos arquivos e andamento); as peças ficam só na memória da página: se ela for recarregada, basta escolher a mesma pasta para os envios que faltam continuarem. O lote não faz a verificação independente nem a revisão contrária: elas são pedidas no registro.

**Peças na conferência** (`src/lib/pecasLocais.ts`, `src/components/PecasPainel.tsx`): "Ver peças" abre o texto dos arquivos ao lado da conferência, com busca, e "Ver na peça" leva ao trecho citado pela IA. As peças ficam no IndexedDB do navegador em que o exame foi processado, separadas por usuário, e são apagadas com o registro, pelo botão "Apagar daqui" ou após 90 dias sem abrir o registro; nunca vão ao servidor. Em outro computador ou navegador, a tela avisa e permite escolher os mesmos arquivos.

**Peças em .md**: aceitas no exame individual, no lote por pasta e nos casos de avaliação; o texto do arquivo vai como está. A leitura copia o arquivo para a memória e tenta de novo se ele estiver ocupado (OneDrive, antivírus, outro programa). Links arrastados de outros sites continuam só em PDF.

**Registro restrito** (botão Acesso, no registro): só o autor, os administradores e as pessoas autorizadas o veem e abrem; a decisão não entra no banco de decisões. As aberturas de todo registro ficam em `casos/{id}/acessos`. Outro recurso do mesmo processo é gravado em registro próprio (2º recurso, 3º recurso…).

**Banco de decisões** (menu "Decisões"; `GET /api/decisoes`, `GET /api/decisoes/indice`, `PUT`/`DELETE /api/decisoes/:id`): ao marcar um registro do assistente como "Concluído", a pessoa escolhe numa caixa de seleção se a decisão entra no banco (ou, se já estiver, se é atualizada; `incluirNoBanco: true` no `PUT /api/casos/:id`). A decisão entra sem o nome das partes (substituídos por [RECORRENTE] e [RECORRIDO]). Os artigos de cada questão são interpretados em lei, artigo, parágrafo, inciso e alínea (`shared/dispositivos.ts`), o que permite pesquisar, por exemplo, "art. 489, § 1º, IV, do CPC" ou só "art. 489" (encontra todos os parágrafos e incisos). Há também filtros por súmula, tema, desfecho, órgão, período e palavras, e um índice por lei e artigo, súmula, tema e desfecho. Quem aprovou edita a própria decisão; o administrador edita todas e é o único que remove. Registros antigos (formatos 1 e 2) não entram. Concluir de novo um registro reaberto gera a decisão outra vez a partir dele.

**Trilha de alterações**: cada gravação de um registro do assistente guarda no histórico, campo a campo, o valor anterior e o novo, com quem alterou e quando (`shared/trilha.ts`), além da situação (em análise, revisado, concluído).

**Nível por etapa**: em Configurações → Motor de IA, cada pedido do assistente (triagem, demais requisitos e revisão contrária) pode usar um nível diferente, por exemplo Sonnet na triagem e Opus nos demais requisitos. No Gemini, o padrão é o Flash em todas as etapas: nos casos de teste, o Flash-Lite apontou óbices inexistentes e errou na revisão contrária. Quem usava o Flash-Lite passa ao Flash uma única vez (`padroes` nas preferências) e pode voltar atrás nas configurações (`modelos` no corpo de `/api/assistente/*`). O registro técnico das etapas mostra o modelo usado em cada pedido.

**Cache das peças**: todos os pedidos (triagem, demais requisitos, verificação, revisão contrária e as correções de formato) enviam primeiro as mesmas instruções comuns e as peças, nesta ordem e byte a byte iguais, com um ponto de cache explícito depois da última peça; a tarefa de cada pedido vem por último, num bloco `<TAREFA_xxxx>` cuja marca é derivada das peças com o segredo do servidor (estável no exame, impossível de prever pelo documento). Assim as peças são lidas a preço de cache a partir do segundo pedido (Gemini e GPT reaproveitam o prefixo em todos; no Claude, como mudar o esforço ou as ferramentas invalida o cache, o reaproveitamento é entre pedido 3, verificação e correções). O cache dura poucos minutos e, no envio em lote, é aproveitado quando possível.

O assistente usa a API (Claude, Gemini ou GPT); o Copilot não é usado neste fluxo. Registros antigos (formatos 1 e 2) continuam abrindo como antes.

## Agente de admissibilidade (especificação v2.0, 30/11/2026)

O exame segue `server/agente/especificacao.md`, que é a fonte única dos prompts do **analista** e do **verificador** e do
**schema JSON** (recortados pelos marcadores `<<<INICIO_…>>>`/`<<<FIM_…>>>`; o servidor recusa subir se o documento estiver
quebrado). Para atualizar o agente (lei nova, emenda regimental, tema julgado), edite esse documento.

Escopo: admissibilidade propriamente dita de REsp e RE cíveis (cabimento, precedentes qualificados do art. 1.030, I a III,
requisitos do recurso como um todo e de cada capítulo). **Tempestividade, preparo, gratuidade e representação ficam fora**
(outra equipe).

Fluxo (`server/agente/orquestrar.ts`, Parte 4 da especificação):

1. **Documentos** numerados (DOC-1 acórdão, DOC-2 embargos, DOC-3 REsp, DOC-4 RE, DOC-5 contrarrazões…), texto por página.
2. **Analista**: preenche o checklist A–H, decide por recurso e por capítulo e redige a minuta com marcadores `[#Axxx]`; toda
   afirmação traz origem (autos, com trecho literal; ou página oficial, com URL e trecho). JSON fora do schema volta para
   correção (até 2 vezes).
3. **Checagens por código** (`shared/agenteChecagens.ts`): domínio oficial de cada fonte da web; temas do STJ conferidos na
   base de dados abertos; marcadores da minuta; regras estruturais (inadmitir exige todos os capítulos refutados; admitir
   exige capítulo admissível; corte da relevância em 3/9/2026). **Diferença em relação à especificação (4.4.2):** os trechos
   dos autos não são conferidos por código (a conferência literal foi retirada por não funcionar bem com o texto extraído dos
   PDFs); a confirmação das afirmações dos autos fica só com o verificador.
4. **Verificador**: requisição nova, sem a minuta, o checklist nem as fundamentações; confirma cada afirmação e classifica
   cada providência.
5. **Consolidação**: só é utilizável a afirmação confirmada pelo verificador (e, se for da web, com fonte oficial); capítulos sem óbice confirmado viram
   pendentes, e a providência, indefinida; a minuta sai com `⚠ [REMOVIDO…]` e `⚠ [NÃO CONFIRMADO…] … [/]`; situação geral
   verde/amarela/vermelha.

**Pesquisa nas fontes oficiais**: com o **Claude** (SDK oficial), pelas ferramentas `web_search` e `web_fetch` restritas aos
domínios da especificação (planalto, STJ, STF, TJPR, CNJ, DOU). Gemini e GPT rodam o mesmo fluxo sem pesquisa: o que depende
de fonte externa fica sem confirmação. Os temas do STJ da base de dados abertos entram como fonte oficial pré-carregada e são
conferidos por código. A etapa 5 (correção opcional) não é feita: o que não se confirma vai como destaque ao assessor.

**Tempo e custo** (`server/providers/claudeAgente.ts`, `server/agente/orquestrar.ts`):
- cada página lida entra com no máximo 6 mil tokens (`max_content_tokens`); a conversa usa cache automático, de modo que as
  continuações da pesquisa releem as peças a ~1/10 do preço;
- analista com até 10 buscas e 15 páginas, esforço médio; verificador dividido em duas chamadas paralelas e de esforço baixo:
  uma confere as afirmações dos autos (sem pesquisa) e a estrutura; a outra reabre só as fontes da web ainda não confirmadas,
  sem os autos;
- fontes da web confirmadas pelo verificador ficam guardadas por 90 dias (`server/fontesConfirmadas.ts`, no armazenamento) e
  entram no prompt das próximas análises; citadas com a mesma URL e o mesmo trecho, são confirmadas por código, sem nova consulta.

**Custo**: antes de analisar, a tela mostra uma estimativa (tamanho das peças × limites de pesquisa × preço do modelo); depois,
o custo efetivo, calculado com o uso que a API devolve em cada resposta (tokens de entrada, cache, saída, buscas e páginas) e a
tabela de `shared/custos.ts`. A API informa uso, não valor: confira o faturado no painel do fornecedor e mantenha a tabela atualizada.

As análises gravadas no formato anterior continuam abrindo com as telas antigas.

## Rodando localmente

```bash
npm install
npm run dev        # http://localhost:8080 (Vite + API no mesmo processo)
npm test           # vitest
npm run lint       # tsc --noEmit
npm run build && npm start   # versão de produção
```

Não é preciso `.env`: cada usuário escolhe o motor e cola a própria chave na tela. Variáveis opcionais em `.env.example`.

## Registros na nuvem (multiusuário)

Cada análise gera um **registro por processo** (chave: número CNJ, com dígito verificador validado) que fica gravado na nuvem. A lista mostra a cada pessoa só as próprias análises (e as restritas em que foi autorizada), separadas por situação: em processamento, em análise, revisadas e concluídas. O administrador vê todas e pode filtrar por usuário (`GET /api/casos?usuario=<id>`). O registro não restrito ainda abre por outro caminho, como o aviso de processo repetido e o banco de decisões.

- **O que é gravado:** só os dados extraídos, calculados e cadastrados: partes e datas, recursos, checklist e anotações, diagnóstico, minuta
  editada, entradas de prazo (intimação, feriados, interposição), verificação e conferência de precedentes. **Nunca** PDFs nem base64: o schema descarta campos desconhecidos e o servidor impõe teto de 900 KB por registro.
- **Peças anonimizadas** (`server/pecas.ts`): o texto enviado à IA, com as marcas no lugar dos nomes, fica no servidor por 20 dias contados do
  processamento (`DIAS_PECAS_SERVIDOR`), inclusive nos registros restritos, e só para quem pode abrir o registro. Serve para reabrir as peças e
  reprocessar em outro computador. PDF nunca é guardado (de peça digitalizada fica só o aviso), nem o nome do arquivo além do que já está no
  registro. Vencido o prazo, o servidor recusa a leitura
  e apaga: ao ligar e a cada hora de uso. O registro do exame não expira.
- **Consistência:** os campos derivados (prazos e verificação de precedentes) são **recalculados no servidor** a cada gravação, com a base de
  súmulas compartilhada; controle de versão otimista (edição concorrente gera aviso de conflito, sem perder dados); um registro por processo;
  salvar sem alteração não cria versão.
- **Histórico:** cada versão guarda autor, data, resumo das mudanças e o conteúdo (últimas 50); qualquer versão pode ser restaurada.
- **Usuários:** login por e-mail e senha (scrypt), sessão persistente em cookie HttpOnly/SameSite=Strict (400 dias, renovado a cada dia de uso; cai ao sair, trocar a senha ou desativar a conta), papéis `admin` e `assessor`, desativação de contas.
  Todos os usuários veem e editam os registros; excluir é do autor ou de um admin. Admin gerencia usuários em "Conta e usuários".
- **Base de súmulas e temas:** compartilhada pela equipe (cadastros ficam com autor e data).
- **Custos e espaço** (Configurações, só administrador): gasto do mês de cada usuário com a chave geral e com a própria
  (`uso-chave-propria-AAAA-MM`) e tamanho dos arquivos guardados.
- **Armazenamento:** `STORE=firestore` (Cloud Run; camada gratuita do Firestore), `STORE=file` (desenvolvimento, `DATA_DIR`) ou `memory` (testes).
  Em desenvolvimento, se não houver usuários, cria-se `admin@local.test` com senha impressa no console.

## Base de temas do STJ (dados abertos)

O servidor baixa o `temas.csv` dos dados abertos do STJ (repetitivos e de relevância: questão submetida, situação, ordem de
suspensão e tese firmada) **uma vez por semana, às sextas-feiras** (horário de Brasília, no primeiro uso do dia), **exceto no
recesso de 20/12 a 06/01**. A cópia fica guardada no armazenamento (Firestore: `arquivos/temas-stj.csv.gz`, compactada e em
partes), e as instâncias que sobem nos outros dias a leem dali sem baixar de novo; só se não houver cópia nenhuma o download é
feito na hora. Se o download de sexta falhar, segue a cópia anterior e há nova tentativa em 10 minutos.
`STJ_TEMAS_URL` troca o endereço; `STJ_TEMAS_ARQUIVO` lê de um arquivo local. O `processos.csv` do mesmo conjunto (`STJ_PROCESSOS_URL`,
`STJ_PROCESSOS_ARQUIVO`) liga os recursos paradigmas aos temas; se faltar, só essa ligação deixa de ser feita.

- **Na análise:** busca na base (BM25 sobre questão, tese, assuntos e legislação) os temas parecidos com o texto do recurso e
  do acórdão, mais os citados nas peças, e envia a lista (até 60) à IA como referência oficial. Cada trecho de 1.500 caracteres das
  razões é buscado sozinho, e vale a melhor nota de cada tema: um capítulo curto não some na matéria predominante.
- **No sobrestamento:** cada tema do STJ indicado pela IA é conferido na base (número, situação, suspensão, questão e tese;
  número inexistente é apontado). Se nenhum tema tem mérito pendente com suspensão possível, a conclusão já vem marcada como
  "Matéria não afetada a tema" (o assessor pode rever). A tela mostra os temas parecidos e permite pesquisar por número ou por
  palavras (`GET /api/temas-stj`).
- PDFs enviados no original (escaneados) não entram na busca por texto; nesse caso valem as observações e a pesquisa manual.

## Base de jurisprudência do STJ (Súmula 83)

Espelhos de acórdãos dos dados abertos do STJ (grupo "jurisprudência": um arquivo por mês para a Corte Especial, as Seções e as
Turmas). Em Configurações → **Bases do STJ**, o administrador clica em "Atualizar jurisprudência": o servidor lista os arquivos
no portal (`STJ_JURIS_URL`), baixa os que faltam ou mudaram, dos mais recentes aos mais antigos, até 6 por chamada (a tela repete
as chamadas até acabar; a primeira carga, de 24 meses × 7 órgãos, leva alguns minutos), e guarda de cada acórdão só o registro
compacto (processo, número de registro, relator, data do julgamento e da publicação, ementa e dispositivos aplicados), sem os acórdãos que citam apenas dispositivos de cabimento
(arts. 489, 932 e 994 a 1.044 do CPC; arts. 102 e 105 da CF). Cada arquivo ocupa cerca de 1 MB compactado no armazenamento
(`arquivos/juris-stj/...`), e o índice "dispositivo → acórdãos" fica na memória (poucos MB); as ementas são lidas só quando uma
questão as pede. **Pesquisa pela questão jurídica:** o índice traz também as palavras da verbetação das ementas e o número de cada
processo. A consulta usa o título, o argumento, os termos de pesquisa e o tipo de processo indicados na triagem, somados aos
artigos, e a tela mostra o que foi pesquisado, o período coberto e quais julgados citados nas peças constam da base. Nas bases
carregadas antes desse índice, basta clicar em "Atualizar jurisprudência": ele é montado com o que já está guardado, e até lá a
pesquisa usa só os artigos. `STJ_JURIS_MESES` define o período mantido (padrão 24 meses; os mais antigos saem do índice). A base nova sai mês
a mês: basta atualizar uma vez por mês. Sem a base, o exame dos requisitos funciona como antes.

## Instruções à IA nos autos (prompt injection)

- **Varredura** (`shared/injecao.ts`): ao anexar, o navegador procura no texto de cada PDF comandos dirigidos à IA (ordens para ignorar
  instruções, redefinir o papel do modelo, forçar a admissão, ocultar óbices, revelar o prompt; marcadores que imitam instruções de sistema;
  texto escondido com caracteres invisíveis). O alerta aparece no próprio arquivo, com página e trecho; o servidor repete a varredura antes
  do envio.
- **Modelo**: o conteúdo segue delimitado como dado não confiável e o prompt manda ignorar qualquer ordem contida nele e registrá-la em
  `alertasManipulacao` (cobre também PDFs escaneados, que a varredura de texto não alcança).
- **Resultado**: um aviso no topo do exame reúne o que a varredura e a IA encontraram; a nota técnica em PDF traz o quadro de alerta.
- É alerta, não barreira: prazos e precedentes continuam recalculados em código e a minuta sempre passa por revisão humana.

## Motores de IA (Gemini, Claude, GPT)

Na caixa "Motor de IA" escolha o provedor, informe a chave e o **nível do modelo**:

| Nível | Gemini | Claude | GPT | Uso |
|---|---|---|---|---|
| Básico | Flash-Lite | Haiku | nano | rápido e barato; casos simples |
| Intermediário (padrão) | Flash | Sonnet | mini | equilíbrio; a maioria dos exames |
| Complexo | Pro | Opus | principal | mais capaz; vários capítulos ou teses difíceis |

Na análise, o servidor consulta os modelos que a chave pode usar (cache de 6 horas) e usa o mais recente da família do
nível (`shared/modelos.ts`); se a lista não vier, usa o modelo de reserva (ajustável por `MODELO_<PROVEDOR>_<NÍVEL>`, ex.:
`MODELO_GEMINI_COMPLEXO`). `GEMINI_MODEL`, `ANTHROPIC_MODEL` e `OPENAI_MODEL`, se definidos, fixam um modelo para todos os níveis.
As escolhas (quem faz cada papel, níveis, instruções) ficam na conta do usuário (`/api/preferencias`) e valem igualmente
no site, no painel lateral e na janela da extensão, que o Chrome pode tratar como armazenamentos separados. As chaves
nunca vão para a conta: com "lembrar", ficam no navegador e, com a extensão 1.5.0+, também no armazenamento local dela,
compartilhado entre a aba comum e o painel.
A chave trafega só até o servidor, que a repassa ao provedor naquela análise: **não é gravada nem entra em log**.
Fica em `sessionStorage` (some ao fechar a aba) ou, se marcado "lembrar", em `localStorage`.
As três integrações usam a API REST oficial (`server/providers/`) e o mesmo JSON Schema, derivado de `shared/schema.ts`;
no Claude, por saída estruturada (`output_config.format`), já que os modelos atuais recusam o uso forçado de ferramenta.

### Chave geral, limites e níveis permitidos (administrador)

Em **Configurações → Chave geral** (só administradores), o administrador:

- cadastra uma chave de API por fornecedor, usada por quem marcar "Usar a chave geral do sistema" (marcado por padrão para quem ainda não salvou preferências). A chave é enviada
  uma única vez, guardada **cifrada (AES-256-GCM)** no Firestore (`sistema/chave-geral`) e nunca volta ao navegador
  nem entra em log (o painel mostra só os 4 últimos caracteres). A chave mestra vem de `CHAVE_MESTRA` (segredo
  `chave-mestra` no Secret Manager, criado pelo script de deploy) ou, sem ela, é derivada de `SESSION_SECRET` (criada depois, as chaves passam sozinhas para ela;
  para trocá-la, informe a antiga em `CHAVE_MESTRA_ANTERIOR`);
  trocá-la invalida as chaves cifradas (o painel avisa e pede novo cadastro). As chaves do ambiente
  (`GEMINI_API_KEY` etc.) continuam valendo como chave geral quando não há chave no painel;
- habilita ou desabilita o uso da chave geral para todos;
- define o **limite mensal geral** (todos os usuários) e o **individual** (cada usuário), em US$; em branco, sem limite;
- escolhe os **níveis de modelo liberados para a chave geral** (básico, intermediário, complexo); o servidor recusa
  o pedido com a chave geral em nível desabilitado.

Quem usa a **própria chave** não se submete a nada disso: escolhe qualquer nível e não consome os limites (a tela avisa isso
junto aos níveis). Em Configurações → Motor de IA, o motor de cada papel é escolhido uma vez, em "Quem faz cada papel";
abaixo, a chave e o nível aparecem só para os fornecedores escolhidos (com abas quando analista e verificador são de fornecedores diferentes).

O consumo é medido no servidor, resposta a resposta, a partir do uso (tokens e pesquisas) informado pela API na
resposta, multiplicado pela tabela de preços (`shared/custos.ts`), com o desconto do envio em lote quando houver; é
o mesmo valor que aparece no registro do exame (`server/medidor.ts`; sem preço cadastrado, como no GPT, vale um preço
de referência alto, para não subestimar). Antes de cada pedido com a chave
geral, reserva-se US$ 0,50 (`CHAVE_GERAL_RESERVA_USD`) numa transação; ao fim, a reserva vira o custo medido. Se o
limite já foi atingido, o pedido é recusado (HTTP 429) e o usuário pode seguir com a própria chave, que não consome
os limites. Quem usa a chave geral vê, em Configurações → Motor de IA, o consumo do mês (geral e próprio) e o que resta; o
administrador vê esse quadro sempre (mesmo usando a própria chave) e, na aba Chave geral, o consumo por usuário. Em telas a partir de 1150 px, o cabeçalho mostra o mesmo
consumo de forma compacta ("Você" e "Todos", com barra e limite), ao lado das configurações. Configure ainda um teto de gastos no console do fornecedor, como
segunda barreira.

### Envio em lote (Claude)

No assistente, só a fase complexa (demais requisitos, verificação e revisão contrária) vai em lote; a triagem vai sempre pelo envio direto. Com o Claude, cada chamada dessa fase (e do exame por etapas) vai, por padrão, pela **API de lotes** (Message Batches), que cobra metade do
preço dos tokens. O pedido e a resposta são os mesmos (prompt, ferramentas de pesquisa, saída estruturada); muda só o
tempo: a resposta costuma vir em poucos minutos. Se o lote não terminar em 10 minutos (`CLAUDE_LOTE_ESPERA_MIN`), ele é
cancelado e a chamada segue pelo envio direto (no assistente, o lote é retomável e espera o tempo que for preciso). O usuário pode desligar em Configurações → Motor de IA ("Enviar a fase complexa em lote"); `CLAUDE_LOTE=0` desliga para todos por padrão.

### Um motor por papel e o Copilot

Em "Quem faz cada papel" escolha, separadamente, o **analista** e o **verificador**: Claude, Gemini, GPT ou
**Copilot (pasta do OneDrive)**. O exame segue por etapas (`/api/agente/pacote`, `/validar`, `/analista`, `/verificador`, `/consolidar`): quando o Copilot faz um papel, o
navegador grava o pedido em Markdown na pasta sincronizada, um fluxo do Copilot Studio responde em JSON e o sistema
consolida como na API; com os dois papéis pela API, as mesmas etapas são chamadas direto pelo navegador. Os exames em andamento ficam no IndexedDB do navegador e aparecem na tela inicial. Configuração
do Copilot Studio e do fluxo: [docs/copilot-studio.md](docs/copilot-studio.md). No painel lateral, a pasta é acessada pela
extensão (1.4.0+), que recebe os pedidos por mensagem (`extensao-chrome/pasta.js`).

**Só o analista:** com o verificador em "Nenhum", o exame faz uma única etapa de IA (`semVerificador`). As afirmações
valem como o analista as registrou, salvo as descartadas pelas checagens por código (domínio não oficial, sem URL,
regras estruturais), e o resultado traz um destaque pedindo a conferência das fontes antes da assinatura.

## Verificação de precedentes

**Base de súmulas do STJ:** todas as súmulas do STJ (enunciado, situação, órgão e data; hoje até a 676, com 30 canceladas ou revogadas) acompanham o sistema em `shared/sumulasStjDados.ts`, gerado a partir do PDF oficial de enunciados do STJ por `npm run sumulas:stj` (requer `pdftotext`; aceita o caminho de um PDF já baixado). **Sem console:** em Configurações → Bases do STJ, o administrador clica em "Atualizar súmulas"; o servidor baixa o PDF oficial (`STJ_SUMULAS_URL` troca o endereço), lê com o pdf.js, confere a numeração (só troca a base se a leitura estiver íntegra), mostra as súmulas novas, canceladas e alteradas e guarda a cópia (`arquivos/sumulas-stj.json.gz`). As instâncias leem a cópia ao subir e os navegadores a recebem ao entrar (`GET /api/sumulas-stj?em=`). As súmulas do STF ainda vêm só da base inicial (as mais usadas na admissibilidade) e da base do usuário.

No exame completo, o analista recebe já carregados os enunciados das súmulas do STJ citadas nas peças e das mais usadas na admissibilidade; a afirmação que cita uma página de súmula do STJ com trecho literal de enunciado vigente é confirmada pelo código e não vai ao verificador da web (página de tema nunca é confirmada pelo texto de súmula).

`shared/precedentes.ts` extrai súmulas, súmulas vinculantes, temas e números de acórdãos da minuta, do checklist e do diagnóstico, e classifica:

| Situação | Significado |
|---|---|
| Confirmada na base | consta da base local e está vigente (mostra o enunciado e checa se o contexto da citação é pertinente) |
| Cancelada / superada | consta da base como cancelada |
| Inexistente (provável) | número fora da faixa existente (STF só vai até a Súmula 736) |
| Fora da base / conferir no portal | plausível, mas sem fonte offline: **exige conferência humana** |

Na aba **Precedentes** o assessor marca cada item (conferido, divergente, descartado), anota o enunciado conferido no portal,
cadastra a súmula/tema na **própria base** (exportável/importável em JSON) e reverifica. A base inicial
(`shared/precedentesBase.ts`) é pequena e curada; ela não substitui o portal oficial, cujo link aparece em cada item.
Temas repetitivos/de repercussão geral e acórdãos nunca são "confirmados" automaticamente.

## Pesquisa (súmulas, temas e jurisprudência)

O botão **Pesquisa** (cabeçalho) abre uma tela separada da análise, sem IA e sem custo de API, com três abas:

- **Súmulas** — consulta à base local de súmulas, súmulas vinculantes e temas. Aceita número (`7`), citação (`súmula 7 stj`, `SV 10`,
  `tema 466 stf`) ou palavras do enunciado (`reexame de prova`), com filtros por tribunal e tipo. Para números fora da base indica se
  são plausíveis ou inexistentes e leva ao portal oficial; o usuário cadastra/corrige na própria base (exportável/importável).
- **Temas do STJ** — temas repetitivos e de relevância (dados abertos do STJ) por número ou por palavras da questão, com filtro "só
  mérito pendente"; cada tema mostra situação, suspensão, questão e tese, com botão de copiar e link para o STJ (`GET /api/temas-stj`).
- **Jurisprudência do STJ** — acórdãos da base da Súmula 83 que aplicam os **dispositivos** informados (obrigatório; ex.: "arts. 186
  e 927 do CC"), ordenados pelas palavras opcionais, com filtros de órgão julgador e período do julgamento
  (`GET /api/jurisprudencia-stj?dispositivos=&q=&orgao=&desde=&ate=`). Cada acórdão traz órgão, relator, data, dispositivos e a
  ementa inteira, com os botões "Copiar ementa e referência" (ementa seguida da referência entre parênteses), "Copiar só a
  referência" (padrão do manual: "AREsp 3.192.635, Rel. Min. Nancy Andrighi, Terceira Turma, julgado em 27/10/2026, DJEN de
  3/11/2026") e "Inteiro teor (STJ)", que abre o PDF do acórdão no site do STJ pelo número de registro e pela data de publicação. Dispositivos só de cabimento (arts. 489 e 1.022 do CPC etc.) não são indexados;
  pesquisa só por palavras exigiria um índice de texto, ainda não implementado.

## Prazos e relevância

`shared/prazos.ts` calcula o prazo de 15 dias úteis (CPC 219/224/1.003 §5º) com feriados nacionais, de Curitiba, Carnaval, Semana Santa,
Corpus Christi, recesso de 20/12 a 20/01, prazo em dobro e interrupção por embargos, além do marco de 03/09/2026 da relevância. Entradas:

- **Data da intimação/publicação** do acórdão (e dos embargos, se houver): informada pelo usuário e obrigatória; prevalece sobre a extraída pela IA.
- **Feriados e suspensões**: o sistema pergunta se há feriado local, suspensão ou indisponibilidade; cada data informada deixa de contar como dia útil.
- **Data de interposição**: lida do carimbo de protocolo do PDF do recurso (detecção por regex no texto extraído, com página e trecho; a IA também a extrai e o sistema alerta se divergirem).
  Pode ser corrigida no painel de prazos, que recalcula na hora. Ordem de precedência: usuário, carimbo do PDF, IA.

## Conversão de PDF em texto (menos tokens)

**Dados do processo** (`shared/dadosBasicos.ts`): número, partes e data do julgamento são lidos do texto por regras, sem IA, e aparecem no painel de
juntada com a data de publicação no DJEN, que a pessoa informa: a do acórdão dos embargos, se ele foi juntado; senão, a do acórdão recorrido. A pessoa informa também se **há recurso extraordinário concomitante** (vem com "Não"): a informação vai no corpo de `/api/assistente/*` (`recursoExtraordinario`) e decide, no código, a Súmula 126/STJ. O que estiver preenchido vale sobre a resposta da IA, que é instruída a não procurá-lo;
o que ficar vazio a IA procura.

Ao anexar, cada PDF é convertido no navegador (pdf.js) para Markdown enxuto com marcadores `[p. N]`: sem cabeçalhos/rodapés repetidos, linhas
reunidas e hifenização desfeita. O card mostra páginas, tokens estimados e a economia sobre o PDF (estimativa grosseira; o consumo real varia por provedor).
O texto pode ser revisado/editado antes do envio (corrigir extração, tarjar dados pessoais). Só o texto vai ao servidor; no modo texto o limite de 22 MB
de PDFs não se aplica. O usuário também pode forçar o envio do PDF por arquivo.

**Páginas digitalizadas** (`src/lib/ocr.ts`): a página com pouco texto próprio (sem contar o carimbo) e imagem em boa parte dela é lida por OCR no navegador (Tesseract em português), cerca de 2 a 3 s por página, até 100 leituras por peça, contando as imagens coladas. Nada sai do computador, e não há custo por página.
No texto, ela recebe uma marca logo depois do `[p. N]`: lida por OCR ou sem texto legível. O card (e a lista do lote) diz quais são, e a IA é avisada de que pode haver erro de leitura ou conteúdo não lido.
Se a maior parte do PDF não puder ser lida, ele vai no original, com aviso.
**Prints colados:** em página com texto, cada imagem com tamanho para ter texto (a partir de 2% da página) também passa pelo OCR, só na área dela, e o texto entra entre marcas, depois da linha que está acima. Ficam de fora o fundo de página inteira, o que se repete no mesmo lugar (logotipo, marca-d'água) e as imagens pequenas (brasão, rubrica). Imagem sem texto legível, a partir de 5% da página, só é avisada.
Os arquivos do motor (cerca de 5 MB, baixados só quando há o que ler) são servidos pelo próprio sistema em `/ocr/` (`vite.config.ts`). A CSP libera `wasm-unsafe-eval` por causa deles.

No modo texto a varredura de prompt injection alcança o conteúdo dos autos.

## Anonimização das peças

No exame individual, a IA e o servidor recebem o texto com os dados pessoais trocados por marcas (`[RECORRENTE 1]`, `[ADVOGADO 2]`, `[CPF 1]`…).
A troca é feita no navegador, sem IA (`shared/anonimizacao.ts`). **O lote por pasta, a avaliação da IA e o Copilot ainda usam o texto original.**

- **Troca:** partes, empresas e bancos, advogados, testemunhas, julgadores do caso, CPF, CNPJ, RG, OAB, telefone, e-mail, endereço, CEP, placa, conta, contrato, matrícula, data de nascimento e o número do próprio processo.
- **Mantém:** entes públicos, Caixa Econômica Federal, Banco do Brasil e Banco Central, ministros, autores citados, cidades, órgãos julgadores, datas processuais, valores e números de outros julgados.
- **Como acha os nomes:** rótulos ("Apelante:", "Advogado:"), qualificação, OAB, assinatura, lista de prenomes e sufixos societários; depois troca as outras formas do mesmo nome em todas as peças. Palavra que aparece em minúsculas nas peças ou no vocabulário jurídico (`shared/nomesDados.ts`) não conta como nome.
- **Dúvidas:** o que parece nome e não foi trocado aparece na lista "Pode ser nome". Se houver alguma no envio, a janela de conferência abre e só libera com todas resolvidas. Em **Prévia da anonimização** o texto pode ser visto antes, mas as escolhas feitas ali não passam para o envio.
- **Limite:** nenhuma regra acha todos os nomes. PDF digitalizado é lido por OCR, e um nome lido errado pode não ser reconhecido: confira a prévia. O que o OCR não consegue ler vai como imagem, com os nomes, e só depois de confirmado peça por peça.
- **Travas:** o envio para se restar no texto um nome completo do mapa, CPF, CNPJ, OAB ou e-mail; o servidor confere de novo os identificadores e recusa o pedido (o log guarda só tipo e quantidade).
- **Nomes de arquivo:** vão como "Acórdão recorrido 1", "Recurso especial 1".
- **Registro:** o servidor guarda as marcas; só o número do processo fica real, porque identifica o registro. Os nomes ficam no IndexedDB do navegador que fez o exame (`src/lib/mapaNomes.ts`) e voltam na tela, na minuta e no Word. São apagados com o registro.
- **Outro computador:** aparecem as marcas, também no texto das peças vindo do servidor. Escolher as mesmas peças em "Ver peças" refaz os nomes, se a sequência das marcas conferir; senão, é preciso preencher Recorrente e Recorrido.
- **Registros antigos e do lote:** ficam como estão, até um novo pedido à IA feito neles pela tela do exame.

## Extensão do Chrome (painel lateral)

`extensao-chrome/` abre o sistema no painel lateral do Chrome e recebe PDFs arrastados de outros sites (ex.: Projudi):
a extensão baixa o documento com a sessão do usuário e o entrega ao sistema. O build gera
`dist/extensao-admissibilidade.zip`, baixado pelo link **Extensão** no cabeçalho; instruções em `extensao-chrome/README.md`.
Links arrastados com o sistema aberto numa aba comum também são aceitos: com a extensão instalada, ela baixa o PDF
(script `ponte.js`); sem ela, o servidor baixa o link (`POST /api/baixar-link`, só https público: endereços internos
são recusados na resolução de DNS, inclusive em redirecionamentos; até 30 MB; precisa ser PDF).
O servidor só aceita ser embutido pela extensão listada em `EXTENSAO_CHROME_IDS` (padrão: o ID fixado pela chave do manifest).

## Hospedagem no Google Cloud Run (camada gratuita)

Pré-requisitos: projeto GCP com faturamento ativo (exigido mesmo para a camada gratuita) e `gcloud` autenticado.

```bash
PROJECT_ID=meu-projeto ADMIN_EMAIL=voce@exemplo.gov.br ./scripts/deploy-cloudrun.sh
```

O script habilita as APIs, cria o banco Firestore (modo nativo) e desliga a indexação dos campos de dados extraídos, gera `SESSION_SECRET` e a senha do
primeiro administrador no Secret Manager, concede à conta de serviço o papel `roles/datastore.user` e publica com `gcloud run deploy --source .`
(Dockerfile incluso): região `us-central1`, `--min-instances 0` (escala a zero), `--max-instances 2`, 1 vCPU/1 GiB (com 512 MiB, análises com PDFs grandes somadas à base de temas do STJ estouravam a memória). Ao fim imprime a URL e, no
primeiro deploy, o e-mail e a senha inicial do administrador (troque-a na tela).
Pontos de atenção:

- Confira os limites vigentes da camada gratuita do Cloud Run na página de preços do Google; Cloud Build, Artifact Registry e Secret Manager têm cotas gratuitas próprias e pequenas (apague imagens antigas).
- O Cloud Run aceita requisições de até **32 MiB**: o sistema limita a 22 MB de PDFs por análise.
- O custo das chamadas de IA é do dono da chave informada, não do Cloud Run.
- Escalando a zero, o limitador de requisições é por instância; para controle global use Cloud Armor/API Gateway. O Firestore tem camada gratuita própria (1 GiB, 50 mil leituras e 20 mil gravações por dia); confira a página de preços.
- O adaptador do Firestore (`server/store/firestore.ts`) foi escrito para a API oficial, mas não foi exercitado contra um projeto real neste repositório (os testes usam o armazenamento em memória/arquivo): valide no primeiro deploy.
- Para restringir o acesso à rede do órgão, troque `--allow-unauthenticated` por IAP/VPC ou autenticação do Cloud Run.

## Segurança e privacidade

- Login com sessão, CSRF por cabeçalho, rate limit, `helmet` + CSP, validação de entrada (zod), PDF com assinatura `%PDF` e limites de tamanho.
- Log estruturado sem conteúdo dos autos, chaves ou tokens (apenas provedor, modelo, nº de arquivos, duração, status).
- **Os autos vão ao provedor de IA escolhido**: valide a política do órgão (LGPD, Res. CNJ 615/2025) antes de usar em produção.
- Prompt injection: mitigação parcial (delimitadores, varredura das notas e do texto extraído, instruções de sistema, validação do schema de saída).
  PDFs enviados como arquivo original não são varridos; por isso a revisão humana é obrigatória.
- Os registros ficam no banco da nuvem (só dados extraídos/cadastrados, nunca os arquivos). No navegador ficam apenas preferências e, se você pedir, chaves de API.

## Estrutura

```
shared/   schema (zod), prazos, precedentes, regras (marco da relevância)   ← usado por servidor e interface
server/   Express, regras de segurança do prompt, provedores (gemini|gpt; o Claude vai por claudeAgente), caso de exemplo
src/      interface React (telas secundárias e modais carregados sob demanda com React.lazy)
tests/    vitest (prazos, precedentes, servidor, provedores simulados)
docs/     estudo-admissibilidade-1vp.txt (material de referência)
```
