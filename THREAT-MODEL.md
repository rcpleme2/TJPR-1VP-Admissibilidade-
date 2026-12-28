# Threat model: Admissibilidade 1ª VP
<!-- threat-model-format: 1 -->

> Rascunho gerado a partir do código. Ainda não foi revisado por um responsável.
> O que está marcado com `(assumed)` precisa ser confirmado ou corrigido.

## System
Aplicação web (React + Express) que apoia o exame de admissibilidade de recursos especial e extraordinário.
Roda no Cloud Run, exposta à internet, com Firestore; o login é próprio (e-mail e senha) e todos os usuários são de uma única equipe (assumed).
Peças processuais (PDF ou texto) vão para Claude, Gemini ou GPT, com a chave do usuário ou a chave geral do sistema.
Acompanha uma extensão do Chrome que baixa PDFs de outros sites com a sessão do usuário. A decisão final é sempre humana.
Não vão para produção: `tests/`, `docs/`, `server/fixtures/sample-case.json`.

## Principals
- P1 Anônimo da internet: qualquer pessoa. Controls: cabeçalhos, corpo e URL de qualquer requisição. Trusted for: nada.
- P2 Autor das peças: parte ou advogado que redige os autos. Controls: o conteúdo dos PDFs e textos enviados à IA. Trusted for: nada.
- P3 Site externo ou link: quem controla uma página, um link arrastado ou um arquivo baixado. Controls: respostas HTTP, redirecionamentos, nomes de arquivo, DNS. Trusted for: nada.
- P4 Assessor: usuário autenticado. Controls: registros, peças, preferências, base de precedentes, pedidos à IA. Trusted for: criar e editar registros; não vê registros restritos de outros, não administra, não passa dos limites de gasto.
- P5 Administrador: Controls: usuários, chaves gerais, limites, bases do STJ. Trusted for: tudo dentro da aplicação; não recebe de volta as chaves de API.
- P6 Operador: quem administra o projeto no Google Cloud e o repositório. Trusted for: tudo.

## Assets
- A1 Autos e dados pessoais das partes: vazamento expõe pessoas e processos, inclusive sigilosos (assumed).
- A2 Integridade da análise e da minuta: conteúdo falso ou forjado pode entrar numa decisão judicial.
- A3 Chaves de API (gerais e dos usuários) e o orçamento gasto com elas.
- A4 Contas e sessões.
- A5 Sessão do usuário em sistemas do Judiciário (ex.: Projudi), alcançável pela extensão.
- A6 Disponibilidade do sistema durante o trabalho da equipe.

## Wanted
- W1 Um principal altera o que outro usuário vê, envia à IA ou recebe como fonte confirmada. Where: S2, S3, S4. Why: a minuta vira ato judicial (assumed).
- W2 Acesso a autos, registros, lotes ou decisões sem autorização. Where: S1, S3, S4. Why: dados pessoais e sigilo (assumed).
- W3 Uso da chave geral sem registro no consumo, além dos limites, ou com modelo não permitido. Where: S4, S5. Why: custo direto (assumed).
- W4 Texto das peças que comanda a IA ou passa por fonte oficial. Where: S3. Why: autor das peças é parte interessada (assumed).
- W5 Identificadores pessoais enviados à IA ou guardados quando o exame foi anonimizado. Where: S3, S4, S8. Why: promessa feita ao usuário (assumed).
- W6 Vazamento de chave de API ou de sessão. Where: S1, S5, S7, S8 (assumed).
- W7 O servidor ou a extensão acessa, a pedido de terceiro, algo que o terceiro não alcançaria. Where: S6, S7 (assumed).

## Not wanted

## Validation
- V1 Um achado nomeia o principal, a requisição ou entrada, o caminho no código até o efeito e o que o usuário afetado observa. (assumed)
- V2 `npm test` e `npm run lint` rodam sem rede externa; testes de rota usam `createApp` com o store em memória. (assumed)
- V3 Nada é testado contra o serviço em produção nem contra as APIs dos fornecedores. (assumed)

## Surfaces
### S1 Autenticação e sessão
- paths: `server/auth.ts`, `server/index.ts`
- reached by: P1, P4, P5
- input: corpo do login, cookie `sid`, cabeçalho `x-requested-with`
- invariants:
  - I1 Toda rota de dados exige sessão de usuário ativo. Enforced: `server/auth.ts` `autenticar`.
  - I2 Rotas de administração exigem papel admin. Enforced: `server/auth.ts` `exigirAdmin`.
  - I3 Escritas exigem cabeçalho que um formulário de outro site não envia; o cookie é HttpOnly e SameSite=Strict. Enforced: `server/auth.ts` `exigirAjax`, `opcoesCookie`.
  - I4 Trocar a senha ou desativar a conta encerra as sessões. Enforced: `server/auth.ts` `sessaoConfere`.
  - I5 Tentativas de login são limitadas. Enforced: `server/auth.ts` `limiteLogin`.
- sinks: emissão de cookie, criação e alteração de usuários

### S2 Registros, peças guardadas, base e banco de decisões
- paths: `server/casos.ts`, `server/pecas.ts`, `server/store/*.ts`
- reached by: P4, P5
- input: registros completos, texto das peças, ids na URL, filtros
- invariants:
  - I6 Registro restrito só abre para autor, autorizados e admin. Enforced: `server/casos.ts` `casoPermitido`, `shared/registro.ts` `podeVerCaso`.
  - I7 Registro não restrito pode ser aberto por qualquer usuário autenticado; a lista mostra só os próprios. (assumed)
  - I8 Registro restrito não fica no banco de decisões. Enforced: `server/casos.ts` `incluirNoBanco`, rota `/:id/acesso`.
  - I9 Só se guarda texto de exame anonimizado, sem identificadores, com validade. Enforced: `server/casos.ts`, `server/pecas.ts` `identificadoresNasPecas`.
  - I10 Excluir e mudar acesso cabem ao autor ou ao admin. Enforced: `server/casos.ts`.
- sinks: Firestore, respostas a outros usuários

### S3 Montagem de prompts e leitura da resposta da IA
- paths: `server/assistente.ts`, `server/agente/*.ts`, `server/sanitize.ts`, `server/fontesConfirmadas.ts`, `shared/agenteChecagens.ts`, `shared/injecao.ts`
- reached by: P2, P4
- input: texto e PDF das peças, instruções, prompts, respostas da IA ou do Copilot devolvidas pelo navegador
- invariants:
  - I11 Peças entram como dado delimitado e não fecham o delimitador. Enforced: `server/sanitize.ts` `sanitizeUntrustedInput`.
  - I12 Resposta da IA é validada por schema antes do uso. Enforced: `shared/agente.ts`, `server/assistente.ts` `validarItens`.
  - I13 Afirmação da web só é utilizável com domínio oficial e confirmação. Enforced: `shared/agenteChecagens.ts` `consolidar`.
- sinks: chamada ao fornecedor, cache compartilhado de fontes, minuta

### S4 Rotas de exame e de lotes
- paths: `server/index.ts`, `server/providers/claudeAgente.ts`
- reached by: P4
- input: arquivos, número de lote, provedor, modelo, chave própria no cabeçalho
- invariants:
  - I14 Pedido marcado como anonimizado e com identificadores é recusado. Enforced: `server/assistente.ts` `identificadoresNoPedido`.
  - I15 Erros devolvidos e logs não trazem chaves nem conteúdo dos autos. Enforced: `server/sanitize.ts` `redigirSegredos`, `server/index.ts` `auditar`.
- sinks: APIs dos fornecedores, `store.sistema`

### S5 Chave geral e consumo
- paths: `server/chaveGeral.ts`, `server/medidor.ts`, `server/modelosNivel.ts`, `shared/custos.ts`
- reached by: P4, P5
- input: chaves cadastradas, limites, modelo pedido, uso informado pelo fornecedor
- invariants:
  - I16 Chaves são guardadas cifradas e nunca voltam ao navegador. Enforced: `server/chaveGeral.ts` `cifrar`, `paraAdmin`.
  - I17 Todo gasto com a chave geral é reservado antes e lançado depois. Enforced: `server/chaveGeral.ts` `reservar`, `liquidar`.
  - I18 Com a chave geral, só os níveis permitidos. Enforced: `server/modelosNivel.ts` `conferirNivelPermitido`.
- sinks: gasto no fornecedor

### S6 Downloads feitos pelo servidor
- paths: `server/baixarLink.ts`, `server/temasStj.ts`, `server/sumulasStj.ts`, `server/jurisprudenciaStj.ts`, `server/pdfTexto.ts`
- reached by: P3, P4, P5
- input: URL do usuário, redirecionamentos, arquivos baixados do STJ
- invariants:
  - I19 O download por link só usa https na porta padrão e não alcança endereços internos. Enforced: `server/baixarLink.ts` `validarUrl`, `lookupSeguro`.
  - I20 O download por link tem limite de tamanho, tempo e redirecionamentos e só entrega PDF. Enforced: `server/baixarLink.ts` `baixarLink`.
- sinks: conexões de saída, leitor de PDF, bases usadas nos prompts

### S7 Extensão do Chrome
- paths: `extensao-chrome/*.js`, `extensao-chrome/*.html`, `extensao-chrome/manifest.json`, `src/lib/extensao.ts`
- reached by: P3, P4, e a própria aplicação web
- input: mensagens `postMessage`, endereço configurado, links arrastados
- invariants:
  - I21 Só a origem configurada pede downloads, chaves ou acesso à pasta. Enforced: `extensao-chrome/painel.js`, `ponte.js`, `servico.js`.
  - I22 A pasta do Copilot só é tocada em `entrada/` e `saida/`, com nomes validados. Enforced: `extensao-chrome/pasta.js` `executar`.
- sinks: `fetch` com credenciais em outros sites, `chrome.storage`, sistema de arquivos

### S8 Navegador: anonimização, armazenamento local e exportação
- paths: `shared/anonimizacao.ts`, `src/lib/*.ts`, `src/components/*.tsx`, `src/utils/*.ts`
- reached by: P2, P4
- input: peças, registros escritos por outros usuários, respostas da IA
- invariants:
  - I23 O mapa de nomes fica só no navegador, separado por usuário. Enforced: `src/lib/mapaNomes.ts`.
  - I24 Texto de registro ou da IA não é interpretado como HTML. Enforced: React; `src/lib/exportWord.ts` `esc`.
  - I25 Chaves de API ficam em `sessionStorage`, salvo pedido para lembrar. Enforced: `src/lib/storage.ts`.
- sinks: DOM, arquivos exportados, armazenamento do navegador

### S9 Build e implantação
- paths: `Dockerfile`, `cloudbuild.yaml`, `scripts/**`, `.github/workflows/*.yml`, `package-lock.json`
- reached by: P6
- input: código do repositório, dependências
- invariants:
  - I26 Tipos e testes passam antes da publicação. Enforced: `cloudbuild.yaml`.
  - I27 Segredos vêm do Secret Manager; o processo não roda como root. Enforced: `scripts/deploy-cloudrun.sh`, `Dockerfile`.
- sinks: imagem publicada

## Global invariants
- G1 Em produção há CSP restritiva e só a extensão autorizada embute o sistema. Enforced: `server/index.ts` `helmet`.
- G2 Em produção o sistema não inicia sessões sem um segredo forte. Enforced: `server/auth.ts` `segredo`.
