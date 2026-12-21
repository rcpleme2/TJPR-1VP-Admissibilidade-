/**
 * Súmulas do STJ: leitura do PDF oficial de enunciados (convertido em texto pelo pdftotext) e consulta por número.
 * A base que acompanha o sistema fica em `sumulasStjDados.ts` (gerado por `npm run sumulas:stj`). O administrador pode
 * atualizá-la pelas configurações: o servidor baixa o PDF de novo, guarda a cópia e a envia aos navegadores
 * (definirSumulasStj), sem nova publicação do sistema.
 * Fonte: https://www.stj.jus.br/docs_internet/jurisprudencia/tematica/download/SU/Verbetes/VerbetesSTJ_asc.pdf
 */

import { SUMULAS_STJ, SUMULAS_STJ_EM } from './sumulasStjDados';

export interface SumulaStj {
  numero: number;
  situacao: 'vigente' | 'cancelada';
  enunciado: string;
  /** Órgão que a editou (ex.: "CORTE ESPECIAL", "SEGUNDA SEÇÃO"). */
  orgao: string;
  /** Data do julgamento (d/m/aaaa, como publicada). */
  julgamento: string;
  /** Texto oficial do cancelamento ou da revogação, se houver. */
  cancelamento?: string;
}

const RE_META = /\(\s*(?:S[ÚU]MULA\s+\d+\s*,\s*)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ ]+?)\s*,\s*(?:julgad[ao]\s+em\s+(\d{1,2}\/\d{1,2}\/\d{4})|DJe?\b)[^)]*\)/;

/** Linha que abre uma súmula: "● SÚMULA 61 (SÚMULA CANCELADA)    VEJA MAIS" (o marcador sai como "●" ou "l"). */
const RE_CABECALHO = /^\s*(?:[●•l]\s*)?S[ÚU]MULA\s+(\d+)\s*(?:\(S[ÚU]MULA\s+([A-ZÁÉÍÓÚÇÃÕ]+)\))?\s*(?:VEJA MAIS)?\s*$/i;

/** Lê o texto do PDF "Enunciados das Súmulas do STJ" (ordem crescente), extraído pelo pdftotext ou pelo pdf.js. */
export function lerSumulasStj(texto: string): SumulaStj[] {
  // rodapé de cada página ("scon.stj.jus.br/SCON/sumstj/   20") e quebras de página
  const linhas = texto
    .replace(/\f/g, '\n')
    .split('\n')
    .filter((l) => !/^\s*scon\.stj\.jus\.br\S*\s+\d+\s*$/.test(l));
  const blocos: Array<{ numero: number; cancelada: boolean; corpo: string[] }> = [];
  for (const l of linhas) {
    const m = l.match(RE_CABECALHO);
    if (m) blocos.push({ numero: Number(m[1]), cancelada: /cancelada|revogada/i.test(m[2] ?? ''), corpo: [] });
    else blocos[blocos.length - 1]?.corpo.push(l);
  }
  const out: SumulaStj[] = [];
  for (const b of blocos) {
    const corpo = b.corpo.join(' ').replace(/\s+/g, ' ').trim();
    const meta = corpo.match(RE_META);
    const enunciado = (meta ? corpo.slice(0, meta.index) : corpo).trim();
    const depois = meta ? corpo.slice(meta.index! + meta[0].length).trim() : '';
    const cancelada = b.cancelada || /S[ÚU]MULA (CANCELADA|REVOGADA)/i.test(depois);
    if (!b.numero || !enunciado) continue;
    out.push({
      numero: b.numero,
      situacao: cancelada ? 'cancelada' : 'vigente',
      enunciado,
      orgao: meta?.[1].trim() ?? '',
      julgamento: meta?.[2] ?? '',
      ...(cancelada && depois ? { cancelamento: depois.replace(/^S[ÚU]MULA (CANCELADA|REVOGADA):\s*/i, '').slice(0, 600) } : {}),
    });
  }
  return out;
}

// --- Base em uso ---------------------------------------------------------------------------------

let atual: { em: string; lista: SumulaStj[] } = { em: SUMULAS_STJ_EM, lista: SUMULAS_STJ };
let versao = 0;

/** A base em uso: a que acompanha o sistema ou uma atualização mais recente (do servidor). */
export const sumulasStj = () => atual;
/** Muda a cada troca de base (para quem guarda cópias derivadas). */
export const versaoSumulasStj = () => versao;

/** Troca a base em uso por uma mais recente (data no formato aaaa-mm-dd). Devolve se trocou. */
export function definirSumulasStj(lista: SumulaStj[], em: string): boolean {
  if (!lista.length || em <= atual.em) return false;
  atual = { em, lista };
  versao++;
  return true;
}

/** Validação mínima de uma base lida do PDF: numeração contínua e sem perder súmulas em relação à base atual. */
export function validarSumulasStj(lista: SumulaStj[], base: SumulaStj[] = atual.lista): string | null {
  if (lista.length < 600) return `só ${lista.length} súmulas lidas; o formato do PDF pode ter mudado`;
  const ultima = lista[lista.length - 1].numero;
  if (lista.length !== ultima) {
    const faltam = Array.from({ length: ultima }, (_, i) => i + 1).filter((n) => !lista.some((x) => x.numero === n));
    return `faltam enunciados no PDF (${faltam.slice(0, 10).join(', ')})`;
  }
  if (ultima < base.length) return `o PDF vai só até a Súmula ${ultima}, mas a base atual tem ${base.length}`;
  return null;
}

/** O que mudou entre duas bases: súmulas novas, canceladas e com texto alterado. */
export function diferencasSumulas(antes: SumulaStj[], depois: SumulaStj[]) {
  const porNumero = new Map(antes.map((x) => [x.numero, x]));
  const novas: number[] = [];
  const canceladas: number[] = [];
  const alteradas: number[] = [];
  for (const x of depois) {
    const a = porNumero.get(x.numero);
    if (!a) novas.push(x.numero);
    else if (a.situacao !== x.situacao && x.situacao === 'cancelada') canceladas.push(x.numero);
    else if (a.enunciado !== x.enunciado) alteradas.push(x.numero);
  }
  return { novas, canceladas, alteradas };
}
