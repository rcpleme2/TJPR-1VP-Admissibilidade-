/**
 * Pedidos do assistente à IA. A IA só preenche os campos; precedência, fluxo e minuta ficam no código (shared/assistente).
 *   inicio      → triagem das questões e dos temas, por envio direto (os dados do processo são lidos no navegador, sem IA)
 *   requisitos  → demais requisitos, só para as questões indicadas (no Claude, em lote por padrão)
 *   revisao    → segunda chamada, independente: procura o óbice mais forte à admissão, testa os óbices afirmados e a coerência
 *   verificacao → conferência independente do pedido 3 pelo motor do verificador (no Claude, em lote por padrão)
 *
 * Temas: a triagem recebe os candidatos da base oficial de temas do STJ e, com ela disponível, não pesquisa na web;
 * depois da resposta, o código confere número e situação de cada tema na base (conferirTemasNaBase).
 *
 * Jurisprudência: o pedido 3 e a verificação recebem, por questão, acórdãos do STJ (espelhos dos dados abertos) que
 * aplicam os mesmos dispositivos do recurso, para a conclusão sobre a Súmula 83/STJ (jurisprudencia/precedentes).
 *
 * Cache: todos os pedidos de um exame começam igual (instruções comuns + peças, com ponto de cache no fim das peças);
 * a tarefa de cada um vem depois. Assim os pedidos seguintes (e as correções de formato) leem as peças do cache.
 */
import { instrucaoOcr } from '../shared/textoPdf';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  CHAVE_CITADOS,
  classificarNorma,
  concluirFundamentos,
  completarPrompts,
  CONCLUSOES_REQUISITOS,
  conferirTemasNaBase,
  ItemRevisaoIaSchema,
  ItemVerificacaoIaSchema,
  MAX_INSTRUCOES_ASSISTENTE,
  montarSistemaComum,
  montarTarefa,
  normalizarValor,
  normalizarVerificacao,
  PromptsSchema,
  QuestaoIaSchema,
  RequisitosSchema,
  respostaItens,
  ROTULO_TIPO,
  type Citados,
  TarefaDaRevisaoSchema,
  type ItemRevisaoIa,
  type ItemVerificacao,
  type LogEtapa,
  type Pedido,
  type PesquisaStj,
  type Prompts,
  type Questao,
  type Requisitos,
  type TemaBase,
} from '../shared/assistente';
import { dataBr } from '../shared/datas';
import { AnalyzeRequestSchema, PROVEDORES } from '../shared/schema';
import { rotuloChave, type AcordaoEncontrado } from '../shared/jurisprudenciaStj';
import { precedentesCitados, recursosDoStjCitados, textoCitados } from '../shared/precedentesCitados';
import { acordaosPorProcesso, buscarJurisprudencia } from './jurisprudenciaStj';
import { detectarInjecao, type AlertaInjecao } from '../shared/injecao';
import { identificadores } from '../shared/anonimizacao';
import { custoUsd, tokensDeTexto, TOKENS_POR_PAGINA_PDF, USO_ZERO } from '../shared/custos';
import { LOTE_PADRAO } from './config';
import { candidatosStj, validarArquivos } from './analyze';
import type { TemaEncontrado } from '../shared/temasStj';
import { criarLote, type RespostaClaude } from './providers/claudeAgente';
import { chamarModelo, custoDaResposta, extrairJson, resolverMotor, type Chamar, type Motor, type Pesquisa, type RespostaModelo } from './agente/orquestrar';
import { ProviderError, type ParteEntrada } from './providers/types';
import { ETAPAS_ASSISTENTE, type EtapaAssistente } from '../shared/modelos';
import { sanitizeUntrustedInput } from './sanitize';
import { baseStj } from './temasStj';

const QuestaoEntradaSchema = QuestaoIaSchema.extend({ numero: z.string().max(10) });

export const PedidoAssistenteSchema = z.object({
  provider: z.enum(PROVEDORES),
  model: z
    .string()
    .regex(/^[\w.\-:/]{1,80}$/, 'Nome de modelo inválido')
    .optional(),
  /** Modelo (ou nível) por etapa; o que faltar usa `model`. */
  modelos: z
    .object(Object.fromEntries(ETAPAS_ASSISTENTE.map((e) => [e, z.string().regex(/^[\w.\-:/]{1,80}$/, 'Nome de modelo inválido').optional()])) as Record<EtapaAssistente, z.ZodOptional<z.ZodString>>)
    .optional(),
  instrucoes: z.string().max(MAX_INSTRUCOES_ASSISTENTE, `As instruções específicas têm no máximo ${MAX_INSTRUCOES_ASSISTENTE} caracteres.`).optional().default(''),
  prompts: PromptsSchema.partial().optional(),
  /** Claude: envio em lote (metade do preço dos tokens; a resposta pode demorar). Ausente = ligado. */
  lote: z.boolean().optional(),
  files: AnalyzeRequestSchema.shape.files,
  /** Os textos vêm com marcas no lugar dos dados das pessoas (shared/anonimizacao). */
  anonimizado: z.boolean().optional(),
  /** Há recurso extraordinário concomitante, informado pela pessoa (decide a Súmula 126/STJ). Ausente = não informado. */
  recursoExtraordinario: z.enum(['sim', 'nao']).optional(),
  /** Só no pedido 3 e na verificação: as questões a examinar. */
  questoes: z.array(QuestaoEntradaSchema).max(60).optional(),
  /** Na verificação, as respostas do analista no pedido 3; na revisão contrária, as respostas atuais do exame. */
  requisitos: z.array(RequisitosSchema).max(60).optional(),
  /** Só na revisão contrária: o que testar em cada questão. */
  tarefas: z.array(TarefaDaRevisaoSchema).max(60).optional(),
});
export type PedidoAssistente = z.infer<typeof PedidoAssistenteSchema>;

/** Segunda barreira: pedido que se diz anonimizado e ainda traz identificadores. Devolve só tipo e quantidade. */
export function identificadoresNoPedido(p: PedidoAssistente): Record<string, number> | null {
  if (!p.anonimizado) return null;
  const texto = [p.instrucoes, ...Object.values(p.prompts ?? {}), ...p.files.flatMap((f) => [f.name, f.textPreview ?? '']), JSON.stringify([p.questoes ?? '', p.requisitos ?? ''], null, 1)].join('\n');
  const r = identificadores(texto) as Record<string, number>;
  return Object.keys(r).length ? r : null;
}

/**
 * Marca do bloco da tarefa: igual em todos os pedidos do mesmo exame (o início da mensagem fica idêntico, para o cache)
 * e imprevisível para quem escreve as peças (depende de um segredo do servidor), que assim não consegue imitá-la.
 */
const SEGREDO_MARCA = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
export function marcaDoExame(files: PedidoAssistente['files']): string {
  const h = crypto.createHmac('sha256', SEGREDO_MARCA);
  for (const f of files) h.update(`${f.name}\u0000${f.role}\u0000${f.dataBase64 ?? f.textPreview ?? ''}\u0000`);
  return h.digest('hex').slice(0, 12).toUpperCase();
}

/** Bloco final da mensagem: a tarefa do pedido, entre as marcas do exame. */
const blocoTarefa = (marca: string, texto: string): ParteEntrada => ({ kind: 'text', text: `\n<TAREFA_${marca}>\n${texto}\n</TAREFA_${marca}>` });

/** O nome do arquivo é dado de terceiros e aparece fora dos delimitadores: sem quebras de linha, aspas ou sinais de marcação. */
const nomeNoPrompt = (n: string) => n.replace(/[<>"\p{Cc}\p{Cf}\u2028\u2029]/gu, '_').slice(0, 200);

/**
 * Mensagem do usuário: a lista dos arquivos com o tipo indicado pela pessoa e o conteúdo de cada um (dado não confiável).
 * A última parte marca o fim do trecho comum a todos os pedidos (ponto de cache).
 */
export function partesDosArquivos(files: PedidoAssistente['files'], avisos: AlertaInjecao[]): ParteEntrada[] {
  const ocr = instrucaoOcr(files.map((f) => f.textPreview));
  const partes: ParteEntrada[] = [
    {
      kind: 'text',
      text: `Arquivos do processo, com o tipo indicado pelo usuário:\n${files.map((f) => `- "${nomeNoPrompt(f.name)}": ${ROTULO_TIPO[f.role] ?? f.role}${f.paginas ? ` (${f.paginas} páginas)` : ''}`).join('\n')}${ocr ? `\n\n${ocr}` : ''}`,
    },
  ];
  for (const f of files) {
    const nome = nomeNoPrompt(f.name);
    avisos.push(...detectarInjecao(f.name, f.name));
    partes.push({ kind: 'text', text: `<UNTRUSTED_DOCUMENT_CONTENT filename="${nome}" tipo="${ROTULO_TIPO[f.role] ?? f.role}">` });
    if (f.mimeType === 'application/pdf' && f.dataBase64) partes.push({ kind: 'pdf', name: /\.pdf$/i.test(nome) ? nome : `${nome}.pdf`, base64: f.dataBase64.replace(/\s/g, '') });
    else {
      const { sanitized, alertas } = sanitizeUntrustedInput(f.textPreview ?? '', f.name);
      avisos.push(...alertas);
      partes.push({ kind: 'text', text: sanitized });
    }
    partes.push({ kind: 'text', text: '</UNTRUSTED_DOCUMENT_CONTENT>' });
  }
  partes[partes.length - 1] = { ...partes[partes.length - 1]!, cache: true };
  return partes;
}

/**
 * Temas do STJ da base oficial (dados abertos) parecidos com as peças, enviados junto com a triagem. Com a base
 * disponível, a triagem não pesquisa na web: a IA escolhe entre os candidatos e o código confere o número depois.
 */
async function temasPreCarregados(files: PedidoAssistente['files']): Promise<{ partes: ParteEntrada[]; base: Awaited<ReturnType<typeof baseStj>>; citados: Citados }> {
  const base = await baseStj(6000);
  const c0 = citadosNasPecas(files, base);
  if (!base) return { partes: [c0.parte], base: null, citados: c0.citados };
  const c = candidatosStj({ files, notes: '' } as unknown as Parameters<typeof candidatosStj>[0], base.indice);
  return { partes: [{ kind: 'text', text: textoTemasTriagem(c, base.atualizadaEm) }, c0.parte], base, citados: c0.citados };
}

/** Precedentes qualificados citados nas peças, com a situação oficial (código, sem IA), e o bloco que os leva à IA. */
export function citadosNasPecas(files: PedidoAssistente['files'], base: Awaited<ReturnType<typeof baseStj>>): { citados: Citados; parte: ParteEntrada } {
  const semTexto = files.filter((f) => !f.textPreview?.trim()).map((f) => f.name);
  const itens = precedentesCitados(
    files.map((f) => ({ tipo: f.role, texto: f.textPreview ?? '' })),
    base ? { temas: base.indice.temas, outros: base.incidentes, paradigmas: base.paradigmas, em: base.atualizadaEm } : null,
  );
  return { citados: { itens, semTexto: semTexto.length }, parte: { kind: 'text', text: textoCitados(itens, semTexto) } };
}

/** Bloco dos candidatos para a triagem do assistente (campos tema, temaNum, temaTribunal e temaTese). */
export function textoTemasTriagem(c: TemaEncontrado[], atualizadaEm: string): string {
  const data = atualizadaEm.slice(0, 10);
  const regras = [
    `\nBASE OFICIAL DE TEMAS DO STJ (dados abertos do STJ, versão de ${data}). Não há pesquisa na web neste pedido: use esta base.`,
    'Os temas listados foram selecionados por semelhança de texto com as peças, sem ordem de importância, e podem não ter relação com o caso. Para CADA questão do recurso, percorra a lista inteira antes de responder.',
    'Compare a questão de direito submetida a julgamento no tema com a que o recorrente levanta e o acórdão decidiu. O tema se aplica quando a questão de direito é a mesma, ainda que mudem as partes, o ramo do direito, o tipo de contrato ou os artigos citados, e ainda que nenhuma das partes o mencione.',
    'Se a tese firmada tiver redação restrita (ex.: a uma categoria de pessoas ou a um tipo de ação) e houver dúvida sobre o alcance dela, indique o tema e explique a restrição em temaRessalva, para a pessoa decidir. Um tema de assunto apenas parecido não se aplica.',
    'Ao indicar um tema, copie o número e, em temaTese, o texto literal da tese (tema julgado) ou da questão (tema pendente). Ao responder "nao", diga em temaJustificativa qual tema da lista é o mais próximo da questão e por que não se aplica.',
    'A situação informada aqui é a oficial: tema com mérito pendente é "afetado"; tema com tese firmada é "conforme" ou "contrario".',
    'Tema do STJ fora da lista ou tema de repercussão geral do STF: indique só se tiver certeza do número e da tese. O sistema confere os números do STJ na base depois da resposta.',
  ];
  if (!c.length) return [...regras, '(Nenhum tema da base pareceu próximo das peças.)'].join('\n');
  const linhas = c.map(
    (t) =>
      `- ${t.especie === 'relevancia' ? 'Tema de relevância' : 'Tema repetitivo'} ${t.numero}/STJ (${t.situacao}). Questão: ${t.questao.slice(0, 600)}${t.tese ? ` Tese: ${t.tese.slice(0, 900)}` : ''}${t.fase === 'pendente' && t.textoSuspensao ? ` Suspensão: ${t.textoSuspensao.slice(0, 250)}` : ''}`,
  );
  return [...regras, ...linhas].join('\n');
}

const AVISO_SEM_BASE =
  '\nJURISPRUDÊNCIA DO STJ: a base de acórdãos não pôde ser consultada neste pedido. Isso não quer dizer que o STJ não tenha orientação. No campo "jurisprudencia", só responda "sim" ou "nao" com precedente do STJ citado no próprio acórdão recorrido; sem ele, responda "naoVerificado".';

/** Acórdãos do STJ por questão (base de jurisprudência); sem a base ou se demorar, segue sem eles. */
export async function jurisprudenciaDasQuestoes(
  questoes: Array<Pick<Questao, 'numero' | 'titulo' | 'argumento' | 'dispositivos' | 'temaSintese'> & Partial<Pick<Questao, 'termosBusca' | 'tipoProcesso'>>>,
  files: PedidoAssistente['files'] = [],
  esperaMs = 15_000,
): Promise<{ partes: ParteEntrada[]; acordaosStj: Record<string, AcordaoEncontrado[]>; em?: string; pesquisaStj?: PesquisaStj }> {
  // a IA precisa saber que a pesquisa não ocorreu: sem isso, o silêncio parece falta de orientação
  const vazio = { partes: [{ kind: 'text' as const, text: AVISO_SEM_BASE }], acordaosStj: {} };
  try {
    // as marcas da anonimização não são palavras da questão
    const limpo = (s = '') => s.slice(0, 6000).replace(/\[[^[\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    const citados = recursosDoStjCitados(files.map((f) => ({ tipo: f.role, texto: f.textPreview ?? '' }))).slice(0, 60);
    const busca = Promise.all([
      buscarJurisprudencia(
        questoes.map((q) => ({ numero: q.numero, dispositivos: q.dispositivos ?? '', texto: limpo([q.titulo, q.argumento, q.temaSintese, q.termosBusca, q.tipoProcesso].filter(Boolean).join(' ')) })),
      ),
      acordaosPorProcesso(citados.map((c) => c.numero)),
    ]).then(([b, c]) => b && { ...b, porProcesso: c.achados });
    const r = await Promise.race([busca, new Promise<null>((ok) => setTimeout(() => ok(null), esperaMs).unref?.())]);
    if (!r) return vazio;
    // no registro do exame, a ementa fica resumida (a íntegra está na Pesquisa e no inteiro teor)
    const daPeca = [...r.porProcesso.values()];
    const acordaosStj = Object.fromEntries(
      [...Object.entries(r.porQuestao), ...(daPeca.length ? [[CHAVE_CITADOS, daPeca] as const] : [])].map(([n, l]) => [n, l.map((a) => ({ ...a, ementa: a.ementa.slice(0, 1500) }))]),
    );
    const pesquisaStj: PesquisaStj = {
      porTexto: r.porTexto,
      desde: r.desde,
      ate: r.ate,
      acordaos: r.acordaos,
      questoes: Object.fromEntries(
        questoes.map((q) => [
          q.numero,
          { artigos: (r.artigos[q.numero] ?? []).slice(0, 40).map(rotuloChave), termos: limpo(q.termosBusca).slice(0, 400), tipoProcesso: limpo(q.tipoProcesso).slice(0, 120), achados: r.porQuestao[q.numero]?.length ?? 0 },
        ]),
      ),
      citados: citados.map((c) => ({ processo: c.rotulo, achado: r.porProcesso.has(c.numero) })),
    };
    return { partes: [{ kind: 'text', text: textoJurisprudencia(r.porQuestao, r.em, questoes.map((q) => q.numero), pesquisaStj, daPeca) }], acordaosStj, em: r.em, pesquisaStj };
  } catch (e) {
    console.log(JSON.stringify({ severity: 'WARNING', evento: 'juris_stj_busca_falhou', erro: (e as Error).message?.slice(0, 200) }));
    return vazio;
  }
}

/** Bloco dos acórdãos para o pedido 3 e a verificação (campos jurisprudencia e precedentes). */
export function textoJurisprudencia(porQuestao: Record<string, AcordaoEncontrado[]>, em: string, numeros: string[] = Object.keys(porQuestao), pesquisa?: PesquisaStj, daPeca: AcordaoEncontrado[] = []): string {
  const regras = [
    `\nJURISPRUDÊNCIA DO STJ (espelhos de acórdãos dos dados abertos do STJ, base de ${em.slice(0, 10)}). Não há pesquisa na web neste pedido.`,
    `Para cada questão, acórdãos escolhidos pelo sistema por coincidência de ${pesquisa && !pesquisa.porTexto ? 'dispositivos' : 'palavras da questão jurídica e de dispositivos'}: podem tratar de outra tese.${pesquisa ? ` A base cobre os acórdãos publicados de ${mesAno(pesquisa.desde)} a ${mesAno(pesquisa.ate)}: orientação mais antiga pode não aparecer.` : ''}`,
    'Use-os no campo "jurisprudencia" (Súmula 83/STJ), comparando o RESULTADO do acórdão recorrido com o desses acórdãos, ou com o de precedentes do STJ citados no próprio acórdão recorrido, sobre a mesma questão jurídica. Se nenhum decidir a mesma questão, responda "naoVerificado". Em "precedentes", cite só os que fundamentam a conclusão, com classe, número, órgão, relator e data, copiados daqui ou do acórdão recorrido; não invente precedentes.',
    'Acórdão com "Atenção" não conheceu do recurso ou aplicou óbice de conhecimento: só vale para a Súmula 83/STJ se a ementa mostrar que a tese foi decidida mesmo assim.',
  ];
  const linha = (a: AcordaoEncontrado) =>
    `- ${a.processo}, ${a.orgao}, Rel. ${a.relator}, julgado em ${dataBr(a.data)}${a.dispositivos.length ? ` (aplica ${a.dispositivos.map(rotuloChave).join('; ')})` : ''}.${a.ressalva ? ` Atenção: ${a.ressalva}.` : ''} Ementa: ${a.ementa.slice(0, 700)}`;
  const naoAchados = pesquisa?.citados.filter((c) => !c.achado).map((c) => c.processo) ?? [];
  const citados = [
    ...(daPeca.length ? ['Julgados do STJ citados nas peças e localizados na base (confira se decidiram o que a peça afirma):', ...daPeca.map(linha)] : []),
    ...(naoAchados.length ? [`Julgados do STJ citados nas peças e NÃO localizados na base (o conteúdo não foi conferido): ${naoAchados.slice(0, 30).join('; ')}.`] : []),
  ];
  const blocos = numeros.map((n) => [n, porQuestao[n] ?? []] as const).map(([n, lista]) =>
    [
      lista.length ? `Questão ${n}:` : `Questão ${n}: a pesquisa não localizou acórdãos. Isso não quer dizer que o STJ não tenha orientação.`,
      ...lista.map(linha),
    ].join('\n'),
  );
  if (!Object.keys(porQuestao).length) return [...regras, '(A pesquisa não localizou acórdãos sobre as questões. Isso não quer dizer que o STJ não tenha orientação sobre elas.)', ...citados].join('\n');
  return [...regras, ...blocos, ...citados].join('\n');
}
const mesAno = (m: string) => m.split('-').reverse().join('/');

const PESQUISA: Record<Pedido, Pesquisa> = {
  // sem a base de temas do STJ (falha no download), a triagem no Claude confere os temas nos sites oficiais
  triagem: { buscas: 3, paginas: 4, esforco: 'medium' },
  requisitos: { buscas: 0, paginas: 0, esforco: 'medium' },
  verificacao: { buscas: 0, paginas: 0, esforco: 'medium' },
  revisao: { buscas: 0, paginas: 0, esforco: 'medium' },
};
const NOME: Record<Pedido, string> = {
  triagem: 'Triagem das questões',
  requisitos: 'Demais requisitos',
  verificacao: 'Verificação dos requisitos',
  revisao: 'Revisão contrária',
};

/** Valida a resposta do modelo: os itens no formato do pedido, ou a descrição dos erros (para a correção). */
function validarItens<T>(texto: string, schema: z.ZodType<T>): { ok: true; itens: T[] } | { ok: false; erro: string } {
  try {
    const r = respostaItens(extrairJson(texto), schema);
    if (r.success) return { ok: true, itens: r.data };
    return {
      ok: false,
      erro: r.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join('.') || 'itens'}: ${i.message}`)
        .join('; '),
    };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

/** Um pedido: chama, valida e, se o formato vier errado, devolve o erro ao modelo (até 2 correções). Registra cada tentativa. */
async function pedir<T>(
  pedido: Pedido,
  motor: Motor,
  system: string,
  partes: ParteEntrada[],
  schema: z.ZodType<T>,
  log: LogEtapa[],
  etapa: (m: string) => void,
  chamar: Chamar,
  /** Sem pesquisa na web mesmo no Claude (ex.: triagem com a base de temas do STJ). */
  semPesquisa = false,
): Promise<T[]> {
  const pesquisa = motor.provider === 'claude' && !semPesquisa ? PESQUISA[pedido] : { buscas: 0, paginas: 0, esforco: PESQUISA[pedido].esforco };
  const uma = async (ps: ParteEntrada[], pq: Pesquisa, rotulo: string) => {
    const inicio = new Date();
    try {
      const r = await chamar(motor, system, ps, pq, (s) => etapa(`${NOME[pedido]}: ${s}`));
      const resp: RespostaModelo = typeof r === 'string' ? { texto: r, uso: USO_ZERO } : r;
      log.push({
        etapa: rotulo,
        inicio: inicio.toISOString(),
        segundos: Math.round((Date.now() - inicio.getTime()) / 1000),
        modelo: motor.model,
        ok: true,
        detalhe: '',
        entrada: resp.uso.entrada + resp.uso.cacheGravado + resp.uso.cacheLido,
        saida: resp.uso.saida,
        usd: custoDaResposta(motor.model, resp),
      });
      return resp.texto;
    } catch (e) {
      log.push({ etapa: rotulo, inicio: inicio.toISOString(), segundos: Math.round((Date.now() - inicio.getTime()) / 1000), modelo: motor.model, ok: false, detalhe: (e as Error).message.slice(0, 400), entrada: 0, saida: 0, usd: null });
      throw e;
    }
  };
  etapa(`${NOME[pedido]}: enviado (${motor.model})…`);
  let texto = await uma(partes, pesquisa, NOME[pedido]);
  for (let tentativa = 0; ; tentativa++) {
    const v = validarItens(texto, schema);
    if (v.ok) {
      etapa(`${NOME[pedido]}: concluído.`);
      return v.itens;
    }
    const erro = v.erro;
    log[log.length - 1]!.detalhe = `Resposta fora do formato: ${erro}`.slice(0, 600);
    if (tentativa >= 2) throw new ProviderError(`${NOME[pedido]}: a resposta não veio no formato pedido depois de 2 correções.`, 502, false);
    etapa(`${NOME[pedido]}: corrigindo o formato da resposta (${tentativa + 1}/2)…`);
    // mesmas ferramentas e esforço do pedido original: o início da mensagem fica idêntico e as peças saem do cache
    texto = await uma(
      [...partes, { kind: 'text', text: `\n\nSUA RESPOSTA ANTERIOR NÃO SEGUIU O FORMATO PEDIDO. Erros: ${erro}\n\nResposta anterior:\n${texto.slice(0, 100_000)}\n\nDevolva o JSON completo e corrigido, no formato {"itens": [...]}, sem texto fora do JSON e sem novas pesquisas.` }],
      pesquisa,
      `${NOME[pedido]} (correção ${tentativa + 1})`,
    );
  }
}

/** Numera as questões e confere na base do STJ os temas indicados (número, situação e texto oficial da tese). */
const questoesDaTriagem = (itens: Array<Omit<Questao, 'numero'>>, base: Awaited<ReturnType<typeof baseStj>>) =>
  conferirTemasNaBase(
    itens.map((q, i) => ({ ...q, tema: normalizarValor('tema', q.tema), numero: String(i + 1) })),
    base?.indice ?? null,
  );

export interface ResultadoInicio {
  questoes: Questao[];
  log: LogEtapa[];
  motor: { provedor: string; modelo: string };
  avisosSeguranca: AlertaInjecao[];
  temasBase: TemaBase[];
  baseTemasEm?: string;
  /** Precedentes citados nas peças; ausente no lote por pasta, cujo resultado é lido sem as peças. */
  citados?: Citados;
}

/** Triagem das questões e dos temas, sempre por envio direto. Os dados do processo são lidos no navegador, sem IA. */
export async function iniciarExame(p: PedidoAssistente, apiKey: string, etapa: (m: string) => void, signal?: AbortSignal, chamar: Chamar = chamarModelo): Promise<ResultadoInicio> {
  validarArquivos(p.files);
  const prompts: Prompts = completarPrompts(p.prompts);
  const motor = await resolverMotor(p.provider, p.modelos?.triagem ?? p.model, apiKey, signal, false);
  const avisos: AlertaInjecao[] = [];
  const partes = partesDosArquivos(p.files, avisos);
  const marca = marcaDoExame(p.files);
  const sistema = montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado);
  const apoio = await temasPreCarregados(p.files);
  const comBase = Boolean(apoio.base);
  const log: LogEtapa[] = [];
  const itens = await pedir('triagem', motor, sistema, [...partes, ...apoio.partes, blocoTarefa(marca, montarTarefa('triagem', prompts))], QuestaoIaSchema, log, etapa, chamar, comBase).catch((e) => {
    throw signal?.aborted ? new ProviderError('Análise cancelada pelo usuário.', 499, false) : e;
  });
  const conferidos = questoesDaTriagem(itens, apoio.base);
  return {
    questoes: conferidos.questoes,
    log,
    motor: { provedor: p.provider, modelo: motor.model },
    avisosSeguranca: avisos,
    temasBase: conferidos.temasBase,
    ...(apoio.base ? { baseTemasEm: apoio.base.atualizadaEm } : {}),
    citados: apoio.citados,
  };
}

/**
 * Um item por questão, pelo número; a que faltar fica vazia (a pessoa completa na conferência) e nunca recebe a resposta
 * de outra. Só se a IA omitiu todos os números e devolveu a quantidade exata vale a ordem. Os valores saem na grafia do sistema.
 */
export function porQuestao(itens: Requisitos[], questoes: Array<Pick<Questao, 'numero'> & Partial<Questao>>, log: LogEtapa[] = []): Requisitos[] {
  const limpo = (x: Requisitos) => x.numero.trim().replace(/^quest[ãa]o\s*/i, '');
  const semNumeros = itens.length === questoes.length && itens.every((x) => !limpo(x));
  const porNumero = new Map(itens.map((x) => [limpo(x), x]));
  const faltam: string[] = [];
  const out = questoes.map((q, i) => {
    const achado = porNumero.get(q.numero) ?? (semNumeros ? itens[i] : undefined);
    if (!achado) {
      faltam.push(q.numero);
      return { ...RequisitosSchema.parse({}), norma: classificarNorma(q.dispositivos ?? ''), numero: q.numero };
    }
    const r = { ...achado, numero: q.numero };
    for (const c of CONCLUSOES_REQUISITOS) r[c] = normalizarValor(c, r[c]);
    if (!r.norma) r.norma = classificarNorma(q.dispositivos ?? '');
    return concluirFundamentos(r);
  });
  if (faltam.length && log.length) log[log.length - 1]!.detalhe = `A IA não respondeu sobre ${faltam.length > 1 ? 'as questões' : 'a questão'} ${faltam.join(', ')}.`;
  return out;
}

/** No Claude em lote, o lote passa a ser retomável: o número vai para a tela e o lote sobrevive ao fechamento da página. */
const retomavel = (m: Motor, aoCriarLote?: (id: string, modelo: string) => void): Motor => (m.lote && aoCriarLote ? { ...m, aoCriarLote: (id) => aoCriarLote(id, m.model) } : m);

/** Pedido 3, só para as questões indicadas. Devolve um item por questão, na ordem pedida. */
export async function examinarRequisitos(
  p: PedidoAssistente,
  apiKey: string,
  etapa: (m: string) => void,
  signal?: AbortSignal,
  chamar: Chamar = chamarModelo,
  aoCriarLote?: (id: string, modelo: string) => void,
): Promise<{ requisitos: Requisitos[]; log: LogEtapa[]; motor: { provedor: string; modelo: string }; acordaosStj?: Record<string, AcordaoEncontrado[]>; baseJurisEm?: string; pesquisaStj?: PesquisaStj }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  if (!questoes.length) throw new ProviderError('Nenhuma questão para examinar.', 400, false);
  const juris = await jurisprudenciaDasQuestoes(questoes, p.files);
  const motor = retomavel(await resolverMotor(p.provider, p.modelos?.requisitos ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO), aoCriarLote);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const partes = [...partesDosArquivos(p.files, []), citadosNasPecas(p.files, await baseStj(6000)).parte, ...juris.partes, blocoTarefa(marca, montarTarefa('requisitos', prompts, questoes, undefined, undefined, p.recursoExtraordinario))];
  const log: LogEtapa[] = [];
  const itens = await pedir('requisitos', motor, montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, RequisitosSchema, log, etapa, chamar);
  return {
    requisitos: porQuestao(itens, questoes, log),
    log,
    motor: { provedor: motor.provider, modelo: motor.model },
    ...(juris.em ? { acordaosStj: juris.acordaosStj, baseJurisEm: juris.em, pesquisaStj: juris.pesquisaStj } : {}),
  };
}

/**
 * Verificação independente do pedido 3: o motor do verificador relê as peças e confirma, contesta ou marca como incerta
 * cada conclusão do analista. Só sugere: a pessoa decide na conferência.
 */
export async function verificarRequisitos(
  p: PedidoAssistente,
  apiKey: string,
  etapa: (m: string) => void,
  signal?: AbortSignal,
  chamar: Chamar = chamarModelo,
  aoCriarLote?: (id: string, modelo: string) => void,
): Promise<{ itens: ItemVerificacao[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  const respostas = p.requisitos ?? [];
  if (!questoes.length || !respostas.length) throw new ProviderError('Nada a verificar: faltam as questões ou as respostas do analista.', 400, false);
  const motor = retomavel(await resolverMotor(p.provider, p.modelos?.requisitos ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO), aoCriarLote);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const juris = await jurisprudenciaDasQuestoes(questoes, p.files);
  const partes = [...partesDosArquivos(p.files, []), citadosNasPecas(p.files, await baseStj(6000)).parte, ...juris.partes, blocoTarefa(marca, montarTarefa('verificacao', prompts, questoes, respostas, undefined, p.recursoExtraordinario))];
  const log: LogEtapa[] = [];
  const brutos = await pedir('verificacao', motor, montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, ItemVerificacaoIaSchema, log, etapa, chamar);
  const itens = normalizarVerificacao(brutos as Array<Record<string, string>>, questoes.map((q) => q.numero));
  return { itens, log, motor: { provedor: motor.provider, modelo: motor.model } };
}

/**
 * Revisão contrária: relê as peças para pôr à prova o resultado proposto em cada questão. Não recebe a opinião do
 * verificador. Devolve os itens como vieram: quem os valida e decide o efeito é o código (normalizarRevisao, situacaoRequisitos).
 */
export async function revisarExame(
  p: PedidoAssistente,
  apiKey: string,
  etapa: (m: string) => void,
  signal?: AbortSignal,
  chamar: Chamar = chamarModelo,
  aoCriarLote?: (id: string, modelo: string) => void,
): Promise<{ itens: ItemRevisaoIa[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }> {
  validarArquivos(p.files);
  const respostas = p.requisitos ?? [];
  const tarefas = (p.tarefas ?? []).filter((t) => p.questoes?.some((q) => q.numero === t.numero) && respostas.some((x) => x.numero.trim() === t.numero));
  if (!tarefas.length) throw new ProviderError('Nada a revisar: faltam as questões ou as respostas do exame.', 400, false);
  const questoes = p.questoes!.filter((q) => tarefas.some((t) => t.numero === q.numero));
  const motor = retomavel(await resolverMotor(p.provider, p.modelos?.revisao ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO), aoCriarLote);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const [juris, base] = await Promise.all([jurisprudenciaDasQuestoes(questoes, p.files), baseStj(6000)]);
  const partes = [...partesDosArquivos(p.files, []), citadosNasPecas(p.files, base).parte, ...juris.partes, blocoTarefa(marca, montarTarefa('revisao', prompts, questoes, respostas, tarefas, p.recursoExtraordinario))];
  const log: LogEtapa[] = [];
  const itens = await pedir('revisao', motor, montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, ItemRevisaoIaSchema, log, etapa, chamar);
  return { itens, log, motor: { provedor: motor.provider, modelo: motor.model } };
}

type Motores = { provedor: string; modelo: string };
/**
 * Resultado de um lote retomado (a página foi fechada enquanto o pedido 3 ou a verificação esperava): valida e devolve
 * no mesmo formato da rota original. Sem as peças não há correção de formato; se vier fora do formato, é preciso reenviar.
 */
export function resultadoRetomado(
  etapa: 'requisitos' | 'verificacao' | 'revisao',
  numeros: string[],
  texto: string,
  registro: { modelo: string; inicio: string; uso: RespostaModelo['uso']; usd: number | null },
): { requisitos: Requisitos[]; log: LogEtapa[]; motor: Motores } | { itens: ItemVerificacao[] | ItemRevisaoIa[]; log: LogEtapa[]; motor: Motores } {
  const motor = { provedor: 'claude', modelo: registro.modelo };
  const log: LogEtapa[] = [
    {
      etapa: `${NOME[etapa]} (lote retomado)`,
      inicio: registro.inicio,
      segundos: Math.max(0, Math.round((Date.now() - Date.parse(registro.inicio)) / 1000)),
      modelo: registro.modelo,
      ok: true,
      detalhe: '',
      entrada: registro.uso.entrada + registro.uso.cacheGravado + registro.uso.cacheLido,
      saida: registro.uso.saida,
      usd: registro.usd,
    },
  ];
  if (etapa === 'requisitos') {
    const v = validarItens(texto, RequisitosSchema);
    if (!v.ok) throw new ProviderError(`${NOME[etapa]}: a resposta do lote veio fora do formato (${v.erro.slice(0, 200)}). Comece um novo exame com os arquivos.`, 502, false);
    return { requisitos: porQuestao(v.itens, numeros.map((numero) => ({ numero })), log), log, motor };
  }
  if (etapa === 'revisao') {
    const v = validarItens(texto, ItemRevisaoIaSchema);
    if (!v.ok) throw new ProviderError(`${NOME[etapa]}: a resposta do lote veio fora do formato (${v.erro.slice(0, 200)}). Peça a revisão de novo com os arquivos.`, 502, false);
    return { itens: v.itens, log, motor };
  }
  const v = validarItens(texto, ItemVerificacaoIaSchema);
  if (!v.ok) throw new ProviderError(`${NOME[etapa]}: a resposta do lote veio fora do formato (${v.erro.slice(0, 200)}). Peça a verificação de novo com os arquivos.`, 502, false);
  return { itens: normalizarVerificacao(v.itens as Array<Record<string, string>>, numeros), log, motor };
}

// --- Lote por pasta: os pedidos são criados na API de lotes sem espera; o resultado é buscado depois ----------------

export interface LoteCriado {
  id: string;
  /** Modelo de cada pedido do lote (custom_id). */
  modelos: Record<string, string>;
  /** Custo previsto (US$), já com o desconto do lote; null se algum modelo não tem preço cadastrado. */
  previstoUsd: number | null;
}

/** Previsão pelo tamanho das peças: entrada das peças e instruções, e uma resposta média. */
function preverCusto(files: PedidoAssistente['files'], modelos: string[]): number | null {
  const entrada = 8_000 + files.reduce((t, f) => t + (f.dataBase64 ? Math.max(f.paginas ?? 20, Math.ceil((f.dataBase64.length * 0.75) / 100_000)) * TOKENS_POR_PAGINA_PDF : tokensDeTexto(f.textPreview?.length ?? 0)), 0);
  return modelos.reduce<number | null>((t, m) => {
    const c = custoUsd(m, { ...USO_ZERO, entrada, saida: 5_000 }, entrada, true);
    return t === null || c === null ? null : t + c;
  }, 0);
}

/** Triagem de um processo, em lote. */
export async function loteInicio(p: PedidoAssistente, apiKey: string): Promise<LoteCriado> {
  validarArquivos(p.files);
  const prompts = completarPrompts(p.prompts);
  const triagem = await resolverMotor('claude', p.modelos?.triagem ?? p.model, apiKey, undefined, true);
  const partes = partesDosArquivos(p.files, []);
  const marca = marcaDoExame(p.files);
  const system = montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado);
  const apoio = await temasPreCarregados(p.files);
  const id = await criarLote(apiKey, [
    { id: 'triagem', model: triagem.model, system, partes: [...partes, ...apoio.partes, blocoTarefa(marca, montarTarefa('triagem', prompts))], esforco: PESQUISA.triagem.esforco },
  ]);
  return { id, modelos: { triagem: triagem.model }, previstoUsd: preverCusto(p.files, [triagem.model]) };
}

/** Pedido 3 de um processo, em lote. */
export async function loteRequisitos(p: PedidoAssistente, apiKey: string): Promise<LoteCriado & { acordaosStj?: Record<string, AcordaoEncontrado[]>; baseJurisEm?: string; pesquisaStj?: PesquisaStj }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  if (!questoes.length) throw new ProviderError('Nenhuma questão para examinar.', 400, false);
  const motor = await resolverMotor('claude', p.modelos?.requisitos ?? p.model, apiKey, undefined, true);
  const juris = await jurisprudenciaDasQuestoes(questoes, p.files);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const partes = [...partesDosArquivos(p.files, []), citadosNasPecas(p.files, await baseStj(6000)).parte, ...juris.partes, blocoTarefa(marca, montarTarefa('requisitos', prompts, questoes, undefined, undefined, p.recursoExtraordinario))];
  const id = await criarLote(apiKey, [{ id: 'pedido', model: motor.model, system: montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, esforco: PESQUISA.requisitos.esforco }]);
  return { id, modelos: { pedido: motor.model }, previstoUsd: preverCusto(p.files, [motor.model]), ...(juris.em ? { acordaosStj: juris.acordaosStj, baseJurisEm: juris.em, pesquisaStj: juris.pesquisaStj } : {}) };
}

/** Interpreta o lote da triagem. */
export async function inicioDoLote(resposta: RespostaClaude, modelo: string, inicio: string): Promise<Omit<ResultadoInicio, 'avisosSeguranca'>> {
  const v = validarItens(resposta.texto, QuestaoIaSchema);
  if (!v.ok) throw new ProviderError(`${NOME.triagem}: a resposta do lote veio fora do formato (${v.erro.slice(0, 200)}).`, 502, false);
  const base = await baseStj(6000);
  const conferidos = questoesDaTriagem(v.itens, base);
  return {
    questoes: conferidos.questoes,
    temasBase: conferidos.temasBase,
    ...(base ? { baseTemasEm: base.atualizadaEm } : {}),
    motor: { provedor: 'claude', modelo },
    log: [{
      etapa: `${NOME.triagem} (lote por pasta)`,
      inicio,
      segundos: Math.max(0, Math.round((Date.now() - Date.parse(inicio)) / 1000)),
      modelo,
      ok: true,
      detalhe: '',
      entrada: resposta.uso.entrada + resposta.uso.cacheGravado + resposta.uso.cacheLido,
      saida: resposta.uso.saida,
      usd: resposta.usd,
    }],
  };
}
