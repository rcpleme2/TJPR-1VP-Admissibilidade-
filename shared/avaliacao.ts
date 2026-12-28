/**
 * Avaliação da IA com exames reais já conferidos: antes de trocar um prompt ou um modelo, refaz os mesmos exames e compara
 * com o gabarito (o que a equipe conferiu). Cálculo puro: quem chama a IA é a tela.
 *
 * O caso é um arquivo no computador da pessoa, com as peças e o gabarito: nada disso é gravado no servidor.
 * O pedido 3 é feito com as questões do gabarito, para que uma divisão diferente na triagem não confunda a comparação.
 */
import { z } from 'zod';
import { exameCompleto } from './decisoes';
import { trechosNaoAchados } from './trechos';
import {
  chavesPendentes,
  conclusoesSemResposta,
  CONCLUSOES,
  CONCLUSOES_REQUISITOS,
  DadosSchema,
  desfechoNoExame,
  NAO_VERIFICADO,
  desfechoQuestao,
  type ExameParaSituacao,
  normalizarValor,
  numeroDoTema,
  prejudicial,
  QuestaoIaSchema,
  RequisitosSchema,
  resultadoDosDesfechos,
  ROTULO_DESTINO,
  unicaQueSustenta,
  type Dados,
  type DesfechoQuestao,
  type LogEtapa,
  type Questao,
  type Requisitos,
  type ResultadoAssistente,
  type Revisao,
} from './assistente';
import { FILE_ROLES } from './schema';

const ArquivoAvaliacaoSchema = z.object({
  name: z.string().min(1).max(300),
  role: z.enum(FILE_ROLES),
  mimeType: z.enum(['application/pdf', 'text/plain']),
  textPreview: z.string().optional(),
  dataBase64: z.string().optional(),
  paginas: z.number().int().min(0).optional(),
});
export type ArquivoAvaliacao = z.infer<typeof ArquivoAvaliacaoSchema>;

export const CasoAvaliacaoSchema = z.object({
  formato: z.literal('avaliacao-admissibilidade-1'),
  processo: z.string().max(80),
  criadoEm: z.string().max(40),
  instrucoes: z.string().max(1500).default(''),
  arquivos: z.array(ArquivoAvaliacaoSchema).min(1).max(40),
  gabarito: z.object({
    dados: DadosSchema,
    questoes: z.array(QuestaoIaSchema.extend({ numero: z.string().max(10) })).min(1).max(60),
    requisitos: z.array(RequisitosSchema).max(60),
  }),
});
export type CasoAvaliacao = z.infer<typeof CasoAvaliacaoSchema>;

/** Por que o exame ainda não serve de gabarito; null se serve. */
export function impedimentoGabarito(r: ResultadoAssistente): string | null {
  // a equipe concordou com a prejudicial: o gabarito vale para os dados e a triagem
  if (r.prejudicial && r.decisaoPrejudicial === 'concordo') return null;
  if (!r.requisitos?.length || !exameCompleto(r)) return 'O exame precisa ter os demais requisitos respondidos.';
  const n = chavesPendentes(r).length;
  return n ? `Falta conferir ${n} ${n === 1 ? 'conclusão' : 'conclusões'}: só exame inteiramente conferido serve de gabarito.` : null;
}

export function montarCasoAvaliacao(r: ResultadoAssistente, arquivos: ArquivoAvaliacao[], agora = new Date()): CasoAvaliacao {
  const erro = impedimentoGabarito(r);
  if (erro) throw new Error(erro);
  return {
    formato: 'avaliacao-admissibilidade-1',
    processo: r.dados.autos,
    criadoEm: agora.toISOString(),
    instrucoes: r.instrucoes ?? '',
    arquivos,
    gabarito: { dados: r.dados, questoes: r.questoes, requisitos: r.decisaoPrejudicial === 'concordo' ? [] : r.requisitos ?? [] },
  };
}

export interface Comparacao {
  chave: string;
  rotulo: string;
  onde: string;
  esperado: string;
  obtido: string;
  ok: boolean;
}

const livre = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

const DADOS: Array<[keyof Dados, string]> = [
  ['decisao', 'Decisão recorrida'],
  ['embargos', 'Embargos de declaração'],
  ['contrarrazoes', 'Contrarrazões'],
];
const ROTULO_DESFECHO = { NEGAR_SEGUIMENTO: 'negar seguimento', INADMITIR: 'inadmitir', ADMITIR: 'admitir', PREJUDICADA: 'perda de objeto', NAO_EXAMINADA: 'sem resposta válida', VERIFICAR: 'exige verificação humana' } as const;

/** Tema de cada questão, sem depender da ordem nem da divisão: "1076/conforme". */
const temas = (qs: Array<Pick<Questao, 'tema' | 'temaNum'>>) =>
  [...new Set(qs.map((q) => ({ v: normalizarValor('tema', q.tema), n: numeroDoTema(q.temaNum).replace(/\D/g, '') })).filter((x) => x.v && x.v !== 'nao').map((x) => `${x.n || '?'}/${x.v}`))].sort().join('; ') || 'nenhum';

/** Questões do gabarito que vão ao pedido 3 (as que a equipe conferiu com requisitos). */
export const questoesDoPedido3 = (c: CasoAvaliacao): Questao[] => {
  const com = new Set(c.gabarito.requisitos.map((x) => x.numero));
  return c.gabarito.questoes.filter((q) => com.has(q.numero));
};

/** Fontes do exame medido: com elas, o resultado segue a regra da tela (requisito não demonstrado exige verificação humana). */
export type FontesMedicao = Pick<ExameParaSituacao, 'trechosNaoAchados' | 'temasBase' | 'baseTemasEm' | 'acordaosStj' | 'baseJurisEm' | 'citados' | 'revisao'>;

/** Fontes de uma medição; os trechos só são conferidos se todas as peças do caso tiverem texto. */
export function fontesMedidas(
  c: CasoAvaliacao,
  ini: Pick<FontesMedicao, 'temasBase' | 'baseTemasEm' | 'citados'> & { questoes: Questao[] },
  req: (Pick<FontesMedicao, 'acordaosStj' | 'baseJurisEm'> & { requisitos: Requisitos[] }) | null,
  revisao?: Revisao,
): FontesMedicao {
  const textos = c.arquivos.map((a) => a.textPreview ?? '');
  const ia = { dados: c.gabarito.dados, questoes: c.gabarito.questoes, requisitos: req?.requisitos ?? [] };
  return {
    temasBase: ini.temasBase,
    baseTemasEm: ini.baseTemasEm,
    citados: ini.citados,
    acordaosStj: req?.acordaosStj,
    baseJurisEm: req?.baseJurisEm,
    ...(revisao ? { revisao } : {}),
    ...(textos.every((t) => t.trim()) ? { trechosNaoAchados: trechosNaoAchados({ ia, revisao }, textos) } : {}),
  };
}

/** Resultado que o gabarito espera. Sem óbice, mas com requisito que a equipe deu por não verificado, o certo é a verificação humana. */
function desfechoEsperado(q: Questao, e: Requisitos | undefined, alineas: string): DesfechoQuestao {
  const d = desfechoQuestao(q, e, alineas);
  return d === 'NAO_EXAMINADA' && e && conclusoesSemResposta(q, e).every((k) => (e as unknown as Record<string, string>)[k]?.trim() === NAO_VERIFICADO) ? 'VERIFICAR' : d;
}
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function compararCaso(c: CasoAvaliacao, o: { dados: Dados; questoes: Questao[]; requisitos: Requisitos[] }, fontes?: FontesMedicao): Comparacao[] {
  const g = c.gabarito;
  const out: Comparacao[] = DADOS.map(([k, rotulo]) => ({ chave: `dados.${k}`, rotulo, onde: '', esperado: g.dados[k] || 'vazio', obtido: o.dados[k] || 'vazio', ok: livre(g.dados[k]) === livre(o.dados[k]) }));
  out.push({ chave: 'triagem.quantidade', rotulo: 'Quantidade de questões', onde: '', esperado: String(g.questoes.length), obtido: String(o.questoes.length), ok: g.questoes.length === o.questoes.length });
  const [te, to] = [temas(g.questoes), temas(o.questoes)];
  out.push({ chave: 'triagem.temas', rotulo: 'Temas repetitivos', onde: '', esperado: te, obtido: to, ok: te === to });
  const obtidos = new Map(o.requisitos.map((x) => [x.numero, x]));
  const esperados = new Map(g.requisitos.map((x) => [x.numero, x]));
  const des = new Map<string, [DesfechoQuestao, DesfechoQuestao]>();
  for (const q of questoesDoPedido3(c)) {
    const e = esperados.get(q.numero)!;
    const r = obtidos.get(q.numero);
    const onde = `Questão ${q.numero}`;
    const de = desfechoEsperado(q, e, g.dados.alineas);
    for (const k of CONCLUSOES_REQUISITOS) {
      const ve = normalizarValor(k, e[k]);
      if ((k === 'norma' || k === 'objeto') && !ve) continue; // exames anteriores a este requisito
      if (ve === NAO_VERIFICADO && de !== 'VERIFICAR') continue; // a equipe não fixou resposta, e ela não muda o resultado
      if (de === 'PREJUDICADA' && k !== 'objeto') continue; // com a perda de objeto, os demais requisitos ficam sem efeito
      const vo = normalizarValor(k, r?.[k] ?? '');
      const nome = (v: string) => (CONCLUSOES[k].valores as Record<string, string>)[v] ?? (v === NAO_VERIFICADO ? 'não verificado' : v || 'sem resposta');
      out.push({ chave: `requisitos.${k}`, rotulo: CONCLUSOES[k].rotulo, onde, esperado: nome(ve), obtido: nome(vo), ok: ve === vo });
    }
    const dob = fontes
        ? // o pedido 3 parte das questões e dos temas do gabarito, já conferidos pela equipe
          desfechoNoExame({ ...fontes, dados: o.dados, questoes: [q], requisitos: o.requisitos, ia: { dados: o.dados, questoes: [q], requisitos: o.requisitos }, conferidos: { [`q${q.numero}.tema`]: { por: 'gabarito', em: '' } } }, q)
        : desfechoQuestao(q, r, o.dados.alineas);
    des.set(q.numero, [de, dob]);
    out.push({ chave: 'desfecho', rotulo: 'Resultado da questão', onde, esperado: ROTULO_DESFECHO[de], obtido: ROTULO_DESFECHO[dob], ok: de === dob });
  }
  // o recurso como um todo: a prejudicial encerra o exame; sem ela, vale o conjunto das questões
  const daQuestao = (q: Questao, lado: 0 | 1) => des.get(q.numero)?.[lado] ?? desfechoQuestao(q, undefined);
  const doRecurso = (lado: 0 | 1) => {
    const p = lado ? prejudicial(o.dados, o.questoes) : prejudicial(g.dados, g.questoes);
    return minuscula(p ? ROTULO_DESTINO[p.destino] : resultadoDosDesfechos(g.questoes.map((q) => daQuestao(q, lado))));
  };
  const [re, ro] = [doRecurso(0), doRecurso(1)];
  out.push({ chave: 'recurso', rotulo: 'Resultado do recurso', onde: '', esperado: re, obtido: ro, ok: re === ro });
  const [se, so] = ([0, 1] as const).map((l) => unicaQueSustenta(g.questoes.map((q) => ({ n: q.numero, d: daQuestao(q, l) }))));
  if (se || so) out.push({ chave: 'sustenta', rotulo: 'Questão que sustenta a subida das demais', onde: '', esperado: se ? `questão ${se}` : 'nenhuma', obtido: so ? `questão ${so}` : 'nenhuma', ok: se === so });
  return out;
}

export interface LinhaAvaliacao {
  chave: string;
  rotulo: string;
  acertos: number;
  total: number;
}
/** Erros separados pelo sentido: admitir o que não devia e barrar o que não devia têm pesos diferentes. */
export interface PlacarResultado {
  acertos: number;
  total: number;
  admitiuIndevidamente: number;
  barrouIndevidamente: number;
  /** Pediu verificação humana quando o gabarito já dava a resposta. */
  exigiuVerificacao?: number;
}
export interface ResumoAvaliacao {
  casos: number;
  linhas: LinhaAvaliacao[];
  acertos: number;
  total: number;
  /** Só o resultado das questões (admitir, inadmitir, negar seguimento): o que mais importa. */
  desfecho: PlacarResultado;
  /** O mesmo, por recurso. Ausente nas rodadas antigas. */
  recurso?: PlacarResultado;
}

const admite = (s: string) => /(^| e )admitir/.test(s);
const barra = (s: string) => /inadmitir|negar seguimento|prejudicado|perda de objeto/.test(s) && !admite(s);
function contar(p: PlacarResultado, x: Comparacao) {
  p.total++;
  if (x.ok) p.acertos++;
  // não é admissão nem inadmissão indevida: fica para a pessoa
  else if (x.obtido === ROTULO_DESFECHO.VERIFICAR) p.exigiuVerificacao = (p.exigiuVerificacao ?? 0) + 1;
  else if (admite(x.obtido) && !admite(x.esperado)) p.admitiuIndevidamente++;
  // barrar o que exigia verificação humana também é barrar indevidamente
  else if (barra(x.obtido) && !barra(x.esperado)) p.barrouIndevidamente++;
}

export function resumirAvaliacao(casos: Comparacao[][]): ResumoAvaliacao {
  const linhas = new Map<string, LinhaAvaliacao>();
  const zero = (): PlacarResultado => ({ acertos: 0, total: 0, admitiuIndevidamente: 0, barrouIndevidamente: 0, exigiuVerificacao: 0 });
  const [desfecho, recurso] = [zero(), zero()];
  for (const x of casos.flat()) {
    if (x.chave === 'desfecho' || x.chave === 'recurso') {
      contar(x.chave === 'recurso' ? recurso : desfecho, x);
      continue;
    }
    const l = linhas.get(x.chave) ?? { chave: x.chave, rotulo: x.rotulo, acertos: 0, total: 0 };
    l.total++;
    if (x.ok) l.acertos++;
    linhas.set(x.chave, l);
  }
  const lista = [...linhas.values()].sort((a, b) => a.acertos / a.total - b.acertos / b.total);
  return { casos: casos.length, linhas: lista, acertos: lista.reduce((t, l) => t + l.acertos, 0), total: lista.reduce((t, l) => t + l.total, 0), desfecho, recurso };
}

/** Custo medido (US$) das etapas; null se alguma não tem preço cadastrado. */
export const custoDoLog = (log: LogEtapa[]): number | null => (log.some((l) => l.usd === null) ? null : log.reduce((t, l) => t + (l.usd ?? 0), 0));
export const porcento = (a: number, t: number) => (t ? `${Math.round((100 * a) / t)}%` : '–');
