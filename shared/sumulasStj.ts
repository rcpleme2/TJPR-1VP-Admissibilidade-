/**
 * Súmulas do STJ: leitura do PDF oficial de enunciados (convertido em texto pelo pdftotext) e consulta por número.
 * Os dados ficam em `sumulasStjDados.ts`, gerado por `npm run sumulas:stj` (scripts/atualizar-sumulas-stj.ts).
 * Fonte: https://www.stj.jus.br/docs_internet/jurisprudencia/tematica/download/SU/Verbetes/VerbetesSTJ_asc.pdf
 */

export interface SumulaStj {
  numero: number;
  situacao: 'vigente' | 'cancelada';
  enunciado: string;
  /** Órgão que a editou (ex.: "CORTE ESPECIAL", "SEGUNDA SEÇÃO"). */
  orgao: string;
  /** Data do julgamento (d/m/aaaa, como publicada). */
  julgamento: string;
  /** Texto oficial do cancelamento, se houver. */
  cancelamento?: string;
}

const RE_META = /\(\s*(?:S[ÚU]MULA\s+\d+\s*,\s*)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ ]+?)\s*,\s*(?:julgad[ao]\s+em\s+(\d{1,2}\/\d{1,2}\/\d{4})|DJe?\b)[^)]*\)/;

/** Lê o texto do PDF "Enunciados das Súmulas do STJ" (ordem crescente). */
export function lerSumulasStj(texto: string): SumulaStj[] {
  // rodapé de cada página ("scon.stj.jus.br/SCON/sumstj/   20") e quebras de página
  const limpo = texto.replace(/\f/g, '\n').replace(/^\s*scon\.stj\.jus\.br\S*\s+\d+\s*$/gm, '');
  const blocos = limpo.split(/^\s*●\s*S[ÚU]MULA\s+/m).slice(1);
  const out: SumulaStj[] = [];
  for (const b of blocos) {
    const m = b.match(/^(\d+)([^\n]*)\n([\s\S]*)$/);
    if (!m) continue;
    const numero = Number(m[1]);
    const cabecalho = m[2];
    const corpo = m[3].replace(/\s+/g, ' ').trim();
    const meta = corpo.match(RE_META);
    const enunciado = (meta ? corpo.slice(0, meta.index) : corpo).trim();
    const depois = meta ? corpo.slice(meta.index! + meta[0].length).trim() : '';
    const cancelada = /CANCELAD/i.test(cabecalho) || /S[ÚU]MULA CANCELADA/i.test(depois);
    if (!numero || !enunciado) continue;
    out.push({
      numero,
      situacao: cancelada ? 'cancelada' : 'vigente',
      enunciado,
      orgao: meta?.[1].trim() ?? '',
      julgamento: meta?.[2] ?? '',
      ...(cancelada && depois ? { cancelamento: depois.replace(/^S[ÚU]MULA CANCELADA:\s*/i, '').slice(0, 600) } : {}),
    });
  }
  return out;
}
