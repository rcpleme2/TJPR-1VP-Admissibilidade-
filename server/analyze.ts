/**
 * Entrada comum aos fluxos (validação dos arquivos e temas do STJ parecidos com as peças) e o enriquecimento dos
 * registros no formato anterior (v1), que ainda são abertos e exibidos.
 */
import { verificarPrazos } from '../shared/prazos';
import { verificarResultado } from '../shared/precedentes';
import { sobrestamentoInicial, type OpcoesBaseStj } from '../shared/sobrestamento';
import { buscarTemas, prepararConsulta, temaPorNumero, temasCitados, type IndiceTemas, type TemaEncontrado, type TemaStj } from '../shared/temasStj';
import { preparoInicial } from '../shared/preparo';
import {
  LIMITES,
  EntradasPrazoSchema,
  type AdmissibilityAnalysisResult,
  type AnalyzeRequest,
  type EntradasPrazo,
  type ModelOutput,
} from '../shared/schema';

export class RequisicaoInvalida extends Error {}

export function bytesDeBase64(b64: string): number {
  const limpo = b64.replace(/\s/g, '');
  const pad = limpo.endsWith('==') ? 2 : limpo.endsWith('=') ? 1 : 0;
  return Math.floor((limpo.length * 3) / 4) - pad;
}

/** Valida arquivos além do schema: assinatura %PDF, tamanho total, conteúdo presente. */
export function validarArquivos(files: AnalyzeRequest['files']): number {
  let total = 0;
  let chars = 0;
  for (const f of files) {
    if (f.mimeType === 'application/pdf') {
      if (!f.dataBase64) throw new RequisicaoInvalida(`O arquivo "${f.name}" não possui conteúdo.`);
      if (!/^[A-Za-z0-9+/=\s]+$/.test(f.dataBase64)) throw new RequisicaoInvalida(`O arquivo "${f.name}" não está em base64 válido.`);
      const cabecalho = Buffer.from(f.dataBase64.slice(0, 16), 'base64').toString('latin1');
      if (!cabecalho.startsWith('%PDF-')) throw new RequisicaoInvalida(`O arquivo "${f.name}" não é um PDF válido.`);
      total += bytesDeBase64(f.dataBase64);
      chars += f.textPreview?.length ?? 0;
    } else if (!f.textPreview) {
      throw new RequisicaoInvalida(`O arquivo "${f.name}" não possui texto.`);
    } else {
      chars += f.textPreview.length;
    }
  }
  if (chars > LIMITES.maxTextoTotal) {
    throw new RequisicaoInvalida(`O texto enviado soma ${(chars / 1000).toFixed(0)} mil caracteres; o limite é ${(LIMITES.maxTextoTotal / 1000).toFixed(0)} mil por análise.`);
  }
  if (total > LIMITES.maxBytesTotal) {
    throw new RequisicaoInvalida(
      `Os PDFs somam ${(total / 1048576).toFixed(1)} MB; o limite é ${(LIMITES.maxBytesTotal / 1048576).toFixed(0)} MB por análise (limite de requisição do Cloud Run).`,
    );
  }
  return total;
}

export const ROTULO_PAPEL: Record<string, string> = {
  contrarrazoes: 'contrarrazões',
  acordao: 'acórdão recorrido',
  acordao_embargos: 'acórdão dos embargos de declaração',
  recurso_especial: 'recurso especial',
  recurso_extraordinario: 'recurso extraordinário',
  guia_preparo: 'guia ou comprovante de preparo (custas e porte)',
  outro: 'outro documento dos autos',
};

/** Acrescenta cálculos determinísticos e a verificação automática de precedentes. */
export function enriquecer(out: ModelOutput, meta: AdmissibilityAnalysisResult['meta'], entradas?: Partial<EntradasPrazo>, stj?: OpcoesBaseStj): AdmissibilityAnalysisResult {
  const entradasPrazo = EntradasPrazoSchema.parse(entradas ?? {});
  return {
    ...out,
    entradasPrazo,
    verificacoes: verificarPrazos(out, entradasPrazo),
    precedentes: verificarResultado(out),
    sobrestamento: sobrestamentoInicial(out, stj),
    preparo: preparoInicial(out),
    meta,
  };
}

/** Tamanho (caracteres) de cada trecho do recurso buscado sozinho e total de temas enviados à IA. */
const TRECHO = 1500;
const MAX_CANDIDATOS = 60;

/**
 * Temas do STJ parecidos com a matéria: busca na base oficial pelo texto do recurso e do acórdão (e pelos temas citados
 * nas peças). Devolve a lista para o prompt e para as sugestões da tela de sobrestamento.
 */
export function candidatosStj(req: AnalyzeRequest, indice: IndiceTemas): TemaEncontrado[] {
  const textos = req.files.filter((f) => f.role !== 'guia_preparo' && f.textPreview).map((f) => f.textPreview!);
  const consulta = [req.notes ?? '', ...textos].join('\n').slice(0, 400_000);
  if (consulta.trim().length < 40) return [];
  const out = new Map<string, TemaEncontrado>();
  const add = (t: TemaEncontrado) => out.has(`${t.especie}${t.numero}`) || out.set(`${t.especie}${t.numero}`, t);
  for (const n of temasCitados(consulta)) {
    const t = temaPorNumero(indice, n);
    if (t) add({ ...t, pontuacao: 0 });
  }
  const termosConsulta = prepararConsulta(indice, consulta);
  buscarTemas(indice, termosConsulta, { limite: 12, fases: ['pendente', 'julgado'] }).forEach(add);
  buscarTemas(indice, termosConsulta, { limite: 5, fases: ['pendente'] }).forEach(add);
  // um capítulo curto some na soma das peças: cada trecho das razões é buscado sozinho, e vale a melhor nota de cada tema.
  // Somar as posições premiava o assunto que se repete na peça inteira e escondia o capítulo que trata de outra matéria.
  const recurso = req.files.filter((f) => f.role === 'recurso_especial' && f.textPreview).map((f) => f.textPreview!).join('\n').slice(0, 400_000);
  const melhores = new Map<string, TemaEncontrado>();
  for (let i = 0; i < recurso.length; i += TRECHO / 2)
    for (const t of buscarTemas(indice, recurso.slice(i, i + TRECHO), { limite: 8, fases: ['pendente', 'julgado'] })) {
      const k = `${t.especie}${t.numero}`;
      if (t.pontuacao > (melhores.get(k)?.pontuacao ?? 0)) melhores.set(k, t);
    }
  [...melhores.values()].sort((a, b) => b.pontuacao - a.pontuacao).forEach((t) => out.size < MAX_CANDIDATOS && add(t));
  return [...out.values()].slice(0, MAX_CANDIDATOS);
}

const ROTULO_SUSP: Record<TemaStj['suspensao'], string> = { determinada: 'há ordem de suspensão', nao_determinada: 'sem ordem de suspensão', nao_informada: 'suspensão não informada' };

export function textoCandidatosStj(c: TemaEncontrado[], atualizadaEm: string): string {
  if (!c.length) return '';
  const linhas = c.map(
    (t) =>
      `- ${t.especie === 'relevancia' ? 'Tema de relevância' : 'Tema repetitivo'} ${t.numero}/STJ (${t.situacao}; ${ROTULO_SUSP[t.suspensao]}). Questão: ${t.questao.slice(0, 420)}${
        t.tese ? ` Tese: ${t.tese.slice(0, 260)}` : ''
      }`,
  );
  return [
    `\nTEMAS DO STJ NA BASE OFICIAL (dados abertos do STJ, consultados em ${atualizadaEm.slice(0, 10)}): selecionados por semelhança de texto com as peças; podem não ter relação com o caso.`,
    'Use esta lista como referência confiável de número, situação, questão e ordem de suspensão. Em "temasRepetitivos", inclua apenas os temas cuja questão de direito coincida com a do recurso (explique a pertinência) e copie número, situação e suspensão desta lista. Para temas do STJ fora da lista, só cite o número se tiver certeza.',
    ...linhas,
  ].join('\n');
}
