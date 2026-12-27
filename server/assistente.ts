/**
 * Pedidos do assistente à IA. A IA só preenche os campos; precedência, fluxo e minuta ficam no código (shared/assistente).
 *   inicio      → pedido 1 (dados do processo) e pedido 2 (triagem), ao mesmo tempo, sempre por envio direto
 *   requisitos  → pedido 3 (demais requisitos), só para as questões indicadas (no Claude, em lote por padrão)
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
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  arquivosNaoLidos,
  CAMPOS_BASICOS,
  classificarNorma,
  completarPrompts,
  CONCLUSOES_REQUISITOS,
  conferirTemasNaBase,
  DadosSchema,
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
  type Dados,
  type ItemVerificacao,
  type LogEtapa,
  type Pedido,
  type Prompts,
  type Questao,
  type Requisitos,
  type TemaBase,
} from '../shared/assistente';
import { dataBr } from '../shared/datas';
import { AnalyzeRequestSchema, PROVEDORES } from '../shared/schema';
import { rotuloChave, type AcordaoEncontrado } from '../shared/jurisprudenciaStj';
import { buscarJurisprudencia } from './jurisprudenciaStj';
import type { AlertaInjecao } from '../shared/injecao';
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
  /** Só no início: campos dos dados do processo que o sistema já tem (a IA não precisa procurá-los). */
  conhecidos: z.array(z.enum(CAMPOS_BASICOS)).max(10).optional(),
  /** Só no pedido 3 e na verificação: as questões a examinar. */
  questoes: z.array(QuestaoEntradaSchema).max(60).optional(),
  /** Só na verificação: as respostas do analista no pedido 3. */
  requisitos: z.array(RequisitosSchema).max(60).optional(),
});
export type PedidoAssistente = z.infer<typeof PedidoAssistenteSchema>;

/** Segunda barreira: pedido que se diz anonimizado e ainda traz identificadores. Devolve só tipo e quantidade. */
export function identificadoresNoPedido(p: PedidoAssistente): Record<string, number> | null {
  if (!p.anonimizado) return null;
  const texto = [p.instrucoes, ...p.files.flatMap((f) => [f.name, f.textPreview ?? '']), JSON.stringify([p.questoes ?? '', p.requisitos ?? ''], null, 1)].join('\n');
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

/**
 * Mensagem do usuário: a lista dos arquivos com o tipo indicado pela pessoa e o conteúdo de cada um (dado não confiável).
 * A última parte marca o fim do trecho comum a todos os pedidos (ponto de cache).
 */
export function partesDosArquivos(files: PedidoAssistente['files'], avisos: AlertaInjecao[]): ParteEntrada[] {
  const partes: ParteEntrada[] = [
    {
      kind: 'text',
      text: `Arquivos do processo, com o tipo indicado pelo usuário:\n${files.map((f) => `- "${f.name}": ${ROTULO_TIPO[f.role] ?? f.role}${f.paginas ? ` (${f.paginas} páginas)` : ''}`).join('\n')}`,
    },
  ];
  for (const f of files) {
    const nome = f.name.replace(/[<>"\n\r]/g, '_');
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
async function temasPreCarregados(files: PedidoAssistente['files']): Promise<{ partes: ParteEntrada[]; base: Awaited<ReturnType<typeof baseStj>> }> {
  const base = await baseStj(6000);
  if (!base) return { partes: [], base: null };
  const c = candidatosStj({ files, notes: '' } as unknown as Parameters<typeof candidatosStj>[0], base.indice);
  return { partes: [{ kind: 'text', text: textoTemasTriagem(c, base.atualizadaEm) }], base };
}

/** Bloco dos candidatos para a triagem do assistente (campos tema, temaNum, temaTribunal e temaTese). */
export function textoTemasTriagem(c: TemaEncontrado[], atualizadaEm: string): string {
  const data = atualizadaEm.slice(0, 10);
  const regras = [
    `\nBASE OFICIAL DE TEMAS DO STJ (dados abertos do STJ, versão de ${data}). Não há pesquisa na web neste pedido: use esta base.`,
    'Os temas listados foram selecionados por semelhança de texto com as peças e podem não ter relação com o caso. Indique um deles só se a questão submetida a julgamento coincidir com a questão do recurso; copie o número e, em temaTese, o texto literal da tese (tema julgado) ou da questão (tema pendente).',
    'A situação informada aqui é a oficial: tema com mérito pendente é "afetado"; tema com tese firmada é "conforme" ou "contrario".',
    'Tema do STJ fora da lista ou tema de repercussão geral do STF: indique só se tiver certeza do número e da tese. O sistema confere os números do STJ na base depois da resposta.',
  ];
  if (!c.length) return [...regras, '(Nenhum tema da base pareceu próximo das peças.)'].join('\n');
  const linhas = c.map(
    (t) =>
      `- ${t.especie === 'relevancia' ? 'Tema de relevância' : 'Tema repetitivo'} ${t.numero}/STJ (${t.situacao}). Questão: ${t.questao.slice(0, 600)}${t.tese ? ` Tese: ${t.tese.slice(0, 600)}` : ''}`,
  );
  return [...regras, ...linhas].join('\n');
}

/** Acórdãos do STJ por questão (base de jurisprudência); sem a base ou se demorar, segue sem eles. */
export async function jurisprudenciaDasQuestoes(
  questoes: Array<Pick<Questao, 'numero' | 'titulo' | 'argumento' | 'dispositivos' | 'temaSintese'>>,
  esperaMs = 10_000,
): Promise<{ partes: ParteEntrada[]; acordaosStj: Record<string, AcordaoEncontrado[]>; em?: string }> {
  const vazio = { partes: [], acordaosStj: {} };
  try {
    const busca = buscarJurisprudencia(
      questoes.map((q) => ({ numero: q.numero, dispositivos: q.dispositivos ?? '', texto: [q.titulo, q.argumento, q.temaSintese].filter(Boolean).join(' ') })),
    );
    const r = await Promise.race([busca, new Promise<null>((ok) => setTimeout(() => ok(null), esperaMs).unref?.())]);
    if (!r) return vazio;
    // no registro do exame, a ementa fica resumida (a íntegra está na Pesquisa e no inteiro teor)
    const acordaosStj = Object.fromEntries(Object.entries(r.porQuestao).map(([n, l]) => [n, l.map((a) => ({ ...a, ementa: a.ementa.slice(0, 1500) }))]));
    return { partes: [{ kind: 'text', text: textoJurisprudencia(r.porQuestao, r.em) }], acordaosStj, em: r.em };
  } catch (e) {
    console.log(JSON.stringify({ severity: 'WARNING', evento: 'juris_stj_busca_falhou', erro: (e as Error).message?.slice(0, 200) }));
    return vazio;
  }
}

/** Bloco dos acórdãos para o pedido 3 e a verificação (campos jurisprudencia e precedentes). */
export function textoJurisprudencia(porQuestao: Record<string, AcordaoEncontrado[]>, em: string): string {
  const regras = [
    `\nJURISPRUDÊNCIA DO STJ (espelhos de acórdãos dos dados abertos do STJ, base de ${em.slice(0, 10)}). Não há pesquisa na web neste pedido.`,
    'Para cada questão, acórdãos recentes do STJ que aplicam os mesmos dispositivos legais indicados no recurso, escolhidos pelo sistema por coincidência de dispositivos e semelhança de texto: podem tratar de outra tese.',
    'Use-os no campo "jurisprudencia" (Súmula 83/STJ): responda "sim" só se o acórdão recorrido decidiu a mesma questão jurídica no mesmo sentido de um desses acórdãos (ou de precedentes do STJ citados no próprio acórdão recorrido). Em "precedentes", cite só os que fundamentam a conclusão, com classe, número, órgão, relator e data, copiados daqui ou do acórdão recorrido; não invente precedentes.',
    'Acórdão com "Atenção" não conheceu do recurso ou aplicou óbice de conhecimento: só vale para a Súmula 83/STJ se a ementa mostrar que a tese foi decidida mesmo assim.',
  ];
  const blocos = Object.entries(porQuestao).map(([n, lista]) =>
    [
      `Questão ${n}:`,
      ...lista.map(
        (a) =>
          `- ${a.processo}, ${a.orgao}, Rel. ${a.relator}, julgado em ${dataBr(a.data)}${a.dispositivos.length ? ` (aplica ${a.dispositivos.map(rotuloChave).join('; ')})` : ''}.${a.ressalva ? ` Atenção: ${a.ressalva}.` : ''} Ementa: ${a.ementa.slice(0, 700)}`,
      ),
    ].join('\n'),
  );
  if (!blocos.length) return [...regras, '(Nenhum acórdão da base aplica os dispositivos indicados nas questões.)'].join('\n');
  return [...regras, ...blocos].join('\n');
}

const PESQUISA: Record<Pedido, Pesquisa> = {
  dados: { buscas: 0, paginas: 0, esforco: 'low' },
  // sem a base de temas do STJ (falha no download), a triagem no Claude confere os temas nos sites oficiais
  triagem: { buscas: 3, paginas: 4, esforco: 'medium' },
  requisitos: { buscas: 0, paginas: 0, esforco: 'medium' },
  verificacao: { buscas: 0, paginas: 0, esforco: 'medium' },
};
const NOME: Record<Pedido, string> = {
  dados: 'Pedido 1: dados do processo',
  triagem: 'Pedido 2: triagem',
  requisitos: 'Pedido 3: demais requisitos',
  verificacao: 'Verificação do pedido 3',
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
  dados: Dados;
  questoes: Questao[];
  arquivosNaoLidos: string[];
  log: LogEtapa[];
  motor: { provedor: string; modelo: string };
  avisosSeguranca: AlertaInjecao[];
  temasBase: TemaBase[];
  baseTemasEm?: string;
}

/** Pedidos 1 e 2 ao mesmo tempo, sempre por envio direto (são rápidos; o lote fica para a fase 3). */
export async function iniciarExame(p: PedidoAssistente, apiKey: string, etapa: (m: string) => void, signal?: AbortSignal, chamar: Chamar = chamarModelo): Promise<ResultadoInicio> {
  validarArquivos(p.files);
  const prompts: Prompts = completarPrompts(p.prompts);
  const [motorDados, motorTriagem] = await Promise.all([
    resolverMotor(p.provider, p.modelos?.dados ?? p.model, apiKey, signal, false),
    resolverMotor(p.provider, p.modelos?.triagem ?? p.model, apiKey, signal, false),
  ]);
  const avisos: AlertaInjecao[] = [];
  const partes = partesDosArquivos(p.files, avisos);
  const marca = marcaDoExame(p.files);
  const sistema = montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado);
  const apoio = await temasPreCarregados(p.files);
  const comBase = Boolean(apoio.base);
  const log: LogEtapa[] = [];
  etapa('Enviando os dois pedidos ao mesmo tempo: dados do processo e triagem das questões…');
  const [rDados, rTriagem] = await Promise.allSettled([
    pedir('dados', motorDados, sistema, [...partes, blocoTarefa(marca, montarTarefa('dados', prompts, undefined, undefined, p.conhecidos))], DadosSchema, log, etapa, chamar),
    pedir('triagem', motorTriagem, sistema, [...partes, ...apoio.partes, blocoTarefa(marca, montarTarefa('triagem', prompts))], QuestaoIaSchema, log, etapa, chamar, comBase),
  ]);
  if (signal?.aborted) throw new ProviderError('Análise cancelada pelo usuário.', 499, false);
  if (rDados.status === 'rejected') throw rDados.reason;
  if (rTriagem.status === 'rejected') throw rTriagem.reason;
  const dados = rDados.value[0]!;
  const conferidos = questoesDaTriagem(rTriagem.value, apoio.base);
  const questoes = conferidos.questoes;
  return {
    dados,
    questoes,
    arquivosNaoLidos: arquivosNaoLidos(
      p.files.map((f) => f.name),
      dados.documentosLidos,
    ),
    log,
    motor: { provedor: p.provider, modelo: [...new Set([motorDados.model, motorTriagem.model])].join(' + ') },
    avisosSeguranca: avisos,
    temasBase: conferidos.temasBase,
    ...(apoio.base ? { baseTemasEm: apoio.base.atualizadaEm } : {}),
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
    return r;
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
): Promise<{ requisitos: Requisitos[]; log: LogEtapa[]; motor: { provedor: string; modelo: string }; acordaosStj?: Record<string, AcordaoEncontrado[]>; baseJurisEm?: string }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  if (!questoes.length) throw new ProviderError('Nenhuma questão para examinar.', 400, false);
  const juris = await jurisprudenciaDasQuestoes(questoes);
  const motor = retomavel(await resolverMotor(p.provider, p.modelos?.requisitos ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO), aoCriarLote);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const partes = [...partesDosArquivos(p.files, []), ...juris.partes, blocoTarefa(marca, montarTarefa('requisitos', prompts, questoes))];
  const log: LogEtapa[] = [];
  const itens = await pedir('requisitos', motor, montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, RequisitosSchema, log, etapa, chamar);
  return {
    requisitos: porQuestao(itens, questoes, log),
    log,
    motor: { provedor: motor.provider, modelo: motor.model },
    ...(juris.em ? { acordaosStj: juris.acordaosStj, baseJurisEm: juris.em } : {}),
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
  if (!questoes.length || !respostas.length) throw new ProviderError('Nada a verificar: faltam as questões ou as respostas do pedido 3.', 400, false);
  const motor = retomavel(await resolverMotor(p.provider, p.modelos?.requisitos ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO), aoCriarLote);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const juris = await jurisprudenciaDasQuestoes(questoes);
  const partes = [...partesDosArquivos(p.files, []), ...juris.partes, blocoTarefa(marca, montarTarefa('verificacao', prompts, questoes, respostas))];
  const log: LogEtapa[] = [];
  const brutos = await pedir('verificacao', motor, montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, ItemVerificacaoIaSchema, log, etapa, chamar);
  const itens = normalizarVerificacao(brutos as Array<Record<string, string>>, questoes.map((q) => q.numero));
  return { itens, log, motor: { provedor: motor.provider, modelo: motor.model } };
}

/**
 * Resultado de um lote retomado (a página foi fechada enquanto o pedido 3 ou a verificação esperava): valida e devolve
 * no mesmo formato da rota original. Sem as peças não há correção de formato; se vier fora do formato, é preciso reenviar.
 */
export function resultadoRetomado(
  etapa: 'requisitos' | 'verificacao',
  numeros: string[],
  texto: string,
  registro: { modelo: string; inicio: string; uso: RespostaModelo['uso']; usd: number | null },
): { requisitos: Requisitos[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } } | { itens: ItemVerificacao[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } } {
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
  const entrada = 8_000 + files.reduce((t, f) => t + (f.dataBase64 ? (f.paginas ?? 20) * TOKENS_POR_PAGINA_PDF : tokensDeTexto(f.textPreview?.length ?? 0)), 0);
  return modelos.reduce<number | null>((t, m) => {
    const c = custoUsd(m, { ...USO_ZERO, entrada, saida: 5_000 }, entrada, true);
    return t === null || c === null ? null : t + c;
  }, 0);
}

/** Pedidos 1 e 2 de um processo, num lote só. */
export async function loteInicio(p: PedidoAssistente, apiKey: string): Promise<LoteCriado> {
  validarArquivos(p.files);
  const prompts = completarPrompts(p.prompts);
  const [dados, triagem] = await Promise.all([
    resolverMotor('claude', p.modelos?.dados ?? p.model, apiKey, undefined, true),
    resolverMotor('claude', p.modelos?.triagem ?? p.model, apiKey, undefined, true),
  ]);
  const partes = partesDosArquivos(p.files, []);
  const marca = marcaDoExame(p.files);
  const system = montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado);
  const apoio = await temasPreCarregados(p.files);
  const id = await criarLote(apiKey, [
    { id: 'dados', model: dados.model, system, partes: [...partes, blocoTarefa(marca, montarTarefa('dados', prompts))], esforco: PESQUISA.dados.esforco },
    { id: 'triagem', model: triagem.model, system, partes: [...partes, ...apoio.partes, blocoTarefa(marca, montarTarefa('triagem', prompts))], esforco: PESQUISA.triagem.esforco },
  ]);
  return { id, modelos: { dados: dados.model, triagem: triagem.model }, previstoUsd: preverCusto(p.files, [dados.model, triagem.model]) };
}

/** Pedido 3 de um processo, em lote. */
export async function loteRequisitos(p: PedidoAssistente, apiKey: string): Promise<LoteCriado & { acordaosStj?: Record<string, AcordaoEncontrado[]>; baseJurisEm?: string }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  if (!questoes.length) throw new ProviderError('Nenhuma questão para examinar.', 400, false);
  const motor = await resolverMotor('claude', p.modelos?.requisitos ?? p.model, apiKey, undefined, true);
  const juris = await jurisprudenciaDasQuestoes(questoes);
  const prompts = completarPrompts(p.prompts);
  const marca = marcaDoExame(p.files);
  const partes = [...partesDosArquivos(p.files, []), ...juris.partes, blocoTarefa(marca, montarTarefa('requisitos', prompts, questoes))];
  const id = await criarLote(apiKey, [{ id: 'pedido', model: motor.model, system: montarSistemaComum(prompts, p.instrucoes, marca, p.anonimizado), partes, esforco: PESQUISA.requisitos.esforco }]);
  return { id, modelos: { pedido: motor.model }, previstoUsd: preverCusto(p.files, [motor.model]), ...(juris.em ? { acordaosStj: juris.acordaosStj, baseJurisEm: juris.em } : {}) };
}

/** Interpreta o lote dos pedidos 1 e 2 (os arquivos não lidos são conferidos no navegador, que tem os nomes). */
export async function inicioDoLote(respostas: Record<'dados' | 'triagem', RespostaClaude>, modelos: Record<string, string>, inicio: string): Promise<Omit<ResultadoInicio, 'arquivosNaoLidos' | 'avisosSeguranca'>> {
  const ler = <T>(k: 'dados' | 'triagem', schema: z.ZodType<T>) => {
    const v = validarItens(respostas[k].texto, schema);
    if (!v.ok) throw new ProviderError(`${NOME[k]}: a resposta do lote veio fora do formato (${v.erro.slice(0, 200)}).`, 502, false);
    return v.itens;
  };
  const dados = ler('dados', DadosSchema)[0]!;
  const base = await baseStj(6000);
  const conferidos = questoesDaTriagem(ler('triagem', QuestaoIaSchema), base);
  return {
    dados,
    questoes: conferidos.questoes,
    temasBase: conferidos.temasBase,
    ...(base ? { baseTemasEm: base.atualizadaEm } : {}),
    motor: { provedor: 'claude', modelo: [...new Set(Object.values(modelos))].join(' + ') },
    log: (['dados', 'triagem'] as const).map((k) => ({
      etapa: `${NOME[k]} (lote por pasta)`,
      inicio,
      segundos: Math.max(0, Math.round((Date.now() - Date.parse(inicio)) / 1000)),
      modelo: modelos[k] ?? '',
      ok: true,
      detalhe: '',
      entrada: respostas[k].uso.entrada + respostas[k].uso.cacheGravado + respostas[k].uso.cacheLido,
      saida: respostas[k].uso.saida,
      usd: respostas[k].usd,
    })),
  };
}
