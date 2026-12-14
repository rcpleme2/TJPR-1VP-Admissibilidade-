/**
 * Pedidos do assistente à IA. A IA só preenche os campos; precedência, fluxo e minuta ficam no código (shared/assistente).
 *   inicio     → pedido 1 (dados do processo) e pedido 2 (triagem), ao mesmo tempo
 *   requisitos → pedido 3 (demais requisitos), só para as questões indicadas
 */
import { z } from 'zod';
import {
  arquivosNaoLidos,
  completarPrompts,
  DadosSchema,
  MAX_INSTRUCOES_ASSISTENTE,
  montarSistema,
  PromptsSchema,
  QuestaoIaSchema,
  RequisitosSchema,
  respostaItens,
  ROTULO_TIPO,
  type Dados,
  type LogEtapa,
  type Pedido,
  type Prompts,
  type Questao,
  type Requisitos,
} from '../shared/assistente';
import { AnalyzeRequestSchema, PROVEDORES } from '../shared/schema';
import type { AlertaInjecao } from '../shared/injecao';
import { USO_ZERO } from '../shared/custos';
import { LOTE_PADRAO } from './config';
import { candidatosStj, textoCandidatosStj, validarArquivos } from './analyze';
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
  /** Só no pedido 3: as questões a examinar. */
  questoes: z.array(QuestaoEntradaSchema).max(60).optional(),
});
export type PedidoAssistente = z.infer<typeof PedidoAssistenteSchema>;

/** Mensagem do usuário: a lista dos arquivos com o tipo indicado pela pessoa e o conteúdo de cada um (dado não confiável). */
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
  return partes;
}

/** Temas do STJ da base oficial parecidos com as peças (ajuda a triagem a não deixar tema de fora). */
async function temasPreCarregados(files: PedidoAssistente['files']): Promise<ParteEntrada[]> {
  const base = await baseStj(6000);
  if (!base) return [];
  const c = candidatosStj({ files, notes: '' } as unknown as Parameters<typeof candidatosStj>[0], base.indice);
  const t = textoCandidatosStj(c, base.atualizadaEm);
  return t
    ? [{ kind: 'text', text: `\nApoio para a triagem (base oficial de temas do STJ, selecionados por semelhança de texto; podem não ter relação com o caso):\n${t}` }]
    : [];
}

const PESQUISA: Record<Pedido, Pesquisa> = {
  dados: { buscas: 0, paginas: 0, esforco: 'low' },
  // no Claude, a triagem pode conferir os temas nos sites oficiais do STJ e do STF
  triagem: { buscas: 5, paginas: 8, esforco: 'medium' },
  requisitos: { buscas: 0, paginas: 0, esforco: 'medium' },
};
const NOME: Record<Pedido, string> = { dados: 'Pedido 1: dados do processo', triagem: 'Pedido 2: triagem', requisitos: 'Pedido 3: demais requisitos' };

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
): Promise<T[]> {
  const pesquisa = motor.provider === 'claude' ? PESQUISA[pedido] : { buscas: 0, paginas: 0, esforco: PESQUISA[pedido].esforco };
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
    let erro: string;
    try {
      const r = respostaItens(extrairJson(texto), schema);
      if (r.success) {
        etapa(`${NOME[pedido]}: concluído.`);
        return r.data;
      }
      erro = r.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join('.') || 'itens'}: ${i.message}`)
        .join('; ');
    } catch (e) {
      erro = (e as Error).message;
    }
    log[log.length - 1]!.detalhe = `Resposta fora do formato: ${erro}`.slice(0, 600);
    if (tentativa >= 2) throw new ProviderError(`${NOME[pedido]}: a resposta não veio no formato pedido depois de 2 correções.`, 502, false);
    etapa(`${NOME[pedido]}: corrigindo o formato da resposta (${tentativa + 1}/2)…`);
    texto = await uma(
      [...partes, { kind: 'text', text: `\n\nSUA RESPOSTA ANTERIOR NÃO SEGUIU O FORMATO PEDIDO. Erros: ${erro}\n\nResposta anterior:\n${texto.slice(0, 100_000)}\n\nDevolva o JSON completo e corrigido, no formato {"itens": [...]}, sem texto fora do JSON.` }],
      { buscas: 0, paginas: 0, esforco: 'low' },
      `${NOME[pedido]} (correção ${tentativa + 1})`,
    );
  }
}

export interface ResultadoInicio {
  dados: Dados;
  questoes: Questao[];
  arquivosNaoLidos: string[];
  log: LogEtapa[];
  motor: { provedor: string; modelo: string };
  avisosSeguranca: AlertaInjecao[];
}

/** Pedidos 1 e 2 ao mesmo tempo. */
export async function iniciarExame(p: PedidoAssistente, apiKey: string, etapa: (m: string) => void, signal?: AbortSignal, chamar: Chamar = chamarModelo): Promise<ResultadoInicio> {
  validarArquivos(p.files);
  const prompts: Prompts = completarPrompts(p.prompts);
  const [motorDados, motorTriagem] = await Promise.all([
    resolverMotor(p.provider, p.modelos?.dados ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO),
    resolverMotor(p.provider, p.modelos?.triagem ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO),
  ]);
  const avisos: AlertaInjecao[] = [];
  const partes = partesDosArquivos(p.files, avisos);
  const apoio = await temasPreCarregados(p.files);
  const log: LogEtapa[] = [];
  etapa('Enviando os dois pedidos ao mesmo tempo: dados do processo e triagem das questões…');
  const [rDados, rTriagem] = await Promise.allSettled([
    pedir('dados', motorDados, montarSistema('dados', prompts, p.instrucoes), partes, DadosSchema, log, etapa, chamar),
    pedir('triagem', motorTriagem, montarSistema('triagem', prompts, p.instrucoes), [...partes, ...apoio], QuestaoIaSchema, log, etapa, chamar),
  ]);
  if (signal?.aborted) throw new ProviderError('Análise cancelada pelo usuário.', 499, false);
  if (rDados.status === 'rejected') throw rDados.reason;
  if (rTriagem.status === 'rejected') throw rTriagem.reason;
  const dados = rDados.value[0]!;
  const questoes = rTriagem.value.map((q, i) => ({ ...q, numero: String(i + 1) }));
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
  };
}

/** Pedido 3, só para as questões indicadas. Devolve um item por questão, na ordem pedida. */
export async function examinarRequisitos(
  p: PedidoAssistente,
  apiKey: string,
  etapa: (m: string) => void,
  signal?: AbortSignal,
  chamar: Chamar = chamarModelo,
): Promise<{ requisitos: Requisitos[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }> {
  validarArquivos(p.files);
  const questoes = p.questoes ?? [];
  if (!questoes.length) throw new ProviderError('Nenhuma questão para examinar.', 400, false);
  const motor = await resolverMotor(p.provider, p.modelos?.requisitos ?? p.model, apiKey, signal, p.lote ?? LOTE_PADRAO);
  const partes = partesDosArquivos(p.files, []);
  const log: LogEtapa[] = [];
  const itens = await pedir('requisitos', motor, montarSistema('requisitos', completarPrompts(p.prompts), p.instrucoes, questoes), partes, RequisitosSchema, log, etapa, chamar);
  // um item por questão, pelo número; a que faltar fica vazia (a pessoa completa na conferência)
  const porNumero = new Map(itens.map((x) => [x.numero.trim().replace(/^quest[ãa]o\s*/i, ''), x]));
  const requisitos = questoes.map((q, i) => ({ ...(porNumero.get(q.numero) ?? itens[i] ?? RequisitosSchema.parse({})), numero: q.numero }));
  return { requisitos, log, motor: { provedor: motor.provider, modelo: motor.model } };
}
