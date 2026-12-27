/**
 * Base de temas do STJ (dados abertos: temas.csv). Repetitivos ("Tema") e de relevância (linhas sem tipo).
 * Serve para: conferir número, situação e ordem de suspensão dos temas indicados pela IA; achar temas cuja questão
 * se parece com a do recurso; e mostrar a questão submetida e a tese firmada.
 */

export type FaseTemaStj = 'pendente' | 'julgado' | 'cancelado' | 'outro';
export type SuspensaoTemaStj = 'determinada' | 'nao_determinada' | 'nao_informada';

export interface TemaStj {
  especie: 'repetitivo' | 'relevancia';
  numero: string;
  /** Situação como publicada pelo STJ (ex.: "Afetado", "Trânsito em Julgado"). */
  situacao: string;
  fase: FaseTemaStj;
  suspensao: SuspensaoTemaStj;
  /** Texto oficial sobre a suspensão (informações complementares). */
  textoSuspensao: string;
  questao: string;
  tese: string;
  orgao: string;
  afetacao: string;
  julgamento: string;
  assuntos: string;
  legislacao: string;
  /** Delimitação do julgado e anotações do NUGEPNAC. */
  observacoes?: string;
}
/** IAC e SIRDR: só servem para informar a situação do que as peças citam. */
export type IncidenteStj = Omit<TemaStj, 'especie'> & { especie: 'iac' | 'sirdr' };
export type PrecedenteStj = TemaStj | IncidenteStj;

// --- CSV (RFC 4180: aspas, vírgulas e quebras de linha dentro do campo) -------------------------------

export function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let aspas = false;
  const t = texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') {
      linha.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.filter((l) => l.some((c) => c.trim()));
}

const limpo = (s: string | undefined) => (s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

export function faseDaSituacao(situacao: string): FaseTemaStj {
  const s = situacao.toLowerCase();
  if (/cancel/.test(s)) return 'cancelado';
  if (/afetad|em julgamento|pendente$|^pendente|relev[âa]ncia reconhecida$|em afeta|sobrestad|admitido/.test(s) && !/re pendente/.test(s)) return 'pendente';
  if (/tr[âa]nsito|ac[óo]rd[ãa]o publicado|m[ée]rito julgado|revisad|reafirma|tese negativa/.test(s)) return 'julgado';
  return 'outro';
}

export function suspensaoDoTexto(info: string): SuspensaoTemaStj {
  const s = limpo(info).toLowerCase();
  // "há determinação de não suspender" vem antes: contém as mesmas palavras da ordem de suspensão
  if (/n[ãa]o (?:suspender|suspens[ãa]o)|n[ãa]o h[áa] determina[çc][ãa]o/.test(s)) return 'nao_determinada';
  if (/determina[çc][ãa]o (?:de|para) suspender|h[áa] determina[çc][ãa]o de\s+suspens|suspens[ãa]o deferida|determinou a suspens/.test(s)) return 'determinada';
  if (/sem a?\s*determina[çc][ãa]o de\s*suspens|n[ãa]o aplica[çc][ãa]o do disposto na parte final do § ?1|suspens[ãa]o indeferida|n[ãa]o houve determina[çc][ãa]o de suspens|finalizada determina[çc][ãa]o de suspens/.test(s))
    return 'nao_determinada';
  return 'nao_informada';
}

/** Converte o temas.csv do STJ na lista de temas (repetitivos e de relevância), sem repetições. */
export const lerTemasStj = (csv: string): TemaStj[] => lerPrecedentes(csv, (tipo) => (tipo === 'Tema' ? 'repetitivo' : tipo === '' ? 'relevancia' : null)); // controvérsias e PUIL não vinculam aqui
/** IAC e SIRDR do STJ, do mesmo arquivo: não entram na busca por semelhança, só na conferência do que as peças citam. */
export const lerIncidentesStj = (csv: string): IncidenteStj[] =>
  lerPrecedentes(csv, (tipo) => (tipo === 'IAC' ? 'iac' : tipo === 'SIRDR' ? 'sirdr' : null)).map((t) =>
    t.especie !== 'sirdr' ? t : { ...t, fase: /^suspens[ãa]o deferida/i.test(t.situacao) ? 'pendente' : 'outro', suspensao: /^suspens[ãa]o deferida/i.test(t.situacao) ? 'determinada' : 'nao_determinada' },
  );

/** Recursos paradigmas (processos.csv do STJ): número do recurso → temas, IAC ou SIRDR a que se vincula. */
export function lerParadigmasStj(csv: string): Map<string, Array<{ especie: PrecedenteStj['especie']; numero: string }>> {
  const [cab, ...linhas] = lerCsv(csv);
  const col = (nome: string) => (cab ?? []).findIndex((c) => c.trim() === nome);
  const [tipo, numero, processo] = [col('tipoPrecedente'), col('numeroPrecedente'), col('Processo')];
  if (processo < 0 || numero < 0) throw new Error('Formato inesperado do processos.csv do STJ.');
  const especies: Record<string, PrecedenteStj['especie']> = { Tema: 'repetitivo', '': 'relevancia', IAC: 'iac', SIRDR: 'sirdr' };
  const out = new Map<string, Array<{ especie: PrecedenteStj['especie']; numero: string }>>();
  for (const l of linhas) {
    const especie = especies[limpo(l[tipo])];
    const p = limpo(l[processo]).replace(/\D/g, '');
    const n = limpo(l[numero]).replace(/\D/g, '');
    if (!especie || !p || !n) continue;
    const lista = out.get(p) ?? [];
    if (!lista.some((x) => x.especie === especie && x.numero === n)) lista.push({ especie, numero: n });
    out.set(p, lista);
  }
  return out;
}

function lerPrecedentes<E extends PrecedenteStj['especie']>(csv: string, especieDe: (tipo: string) => E | null): Array<Omit<TemaStj, 'especie'> & { especie: E }> {
  const [cab, ...linhas] = lerCsv(csv);
  if (!cab) return [];
  const col = (nome: string) => cab.findIndex((c) => c.trim() === nome);
  const ix = {
    tipo: col('tipoPrecedente'),
    numero: col('numeroPrecedente'),
    afetacao: col('dataPrimeiraAfetacao'),
    julgamento: col('dataJulgamento'),
    situacao: col('situacao'),
    info: col('informacoesComplementares'),
    questao: col('questaoSubmetidaAJulgamento'),
    tese: col('teseFirmada'),
    legislacao: col('referenciaLegislativa'),
    orgao: col('orgaoJulgador'),
    assuntos: col('Assuntos'),
    delimitacao: col('delimitacaoJulgado'),
    anotacoes: col('anotacoesNUGEPNAC'),
  };
  if (ix.numero < 0 || ix.situacao < 0) throw new Error('Formato inesperado do temas.csv do STJ.');
  const vistos = new Set<string>();
  const out: Array<Omit<TemaStj, 'especie'> & { especie: E }> = [];
  for (const l of linhas) {
    const especie = especieDe(limpo(l[ix.tipo]));
    if (!especie) continue;
    const numero = limpo(l[ix.numero]).replace(/\D/g, '');
    if (!numero || vistos.has(`${especie}-${numero}`)) continue;
    vistos.add(`${especie}-${numero}`);
    const situacao = limpo(l[ix.situacao]);
    const info = limpo(l[ix.info]);
    out.push({
      especie,
      numero,
      situacao,
      fase: faseDaSituacao(situacao),
      suspensao: suspensaoDoTexto(info),
      textoSuspensao: info.slice(0, 600),
      questao: limpo(l[ix.questao]),
      tese: limpo(l[ix.tese]),
      orgao: limpo(l[ix.orgao]),
      afetacao: limpo(l[ix.afetacao]),
      julgamento: limpo(l[ix.julgamento]),
      assuntos: limpo(l[ix.assuntos]),
      legislacao: limpo(l[ix.legislacao]).slice(0, 600),
      observacoes: [limpo(l[ix.delimitacao]).slice(0, 500), limpo(l[ix.anotacoes]).slice(0, 400)].filter(Boolean).join(' '),
    });
  }
  return out;
}

// --- Busca textual (BM25) ------------------------------------------------------------------------

const PARADAS = new Set(
  (
    'a o e as os de da do das dos em no na nos nas um uma uns umas por para pelo pela pelos pelas com sem sob sobre que se ao aos à às ' +
    'ou como mais menos já não nao sua seu suas seus sua ser são sao foi é e ter tem há ha entre quando onde qual quais este esta esse essa isso isto ' +
    'art arts lei leis inciso alinea paragrafo caput codigo civil processo processual recurso recursos especial acordao tribunal stj stf ' +
    'parte partes autos fls fl pag p mov seq possibilidade definir discute discutese questao saber se acerca respeito hipotese termos forma caso casos'
  ).split(/\s+/),
);

const dobrar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Palavras significativas, reduzidas a um radical simples (plural e gênero). */
export function termos(texto: string): string[] {
  return dobrar(texto)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !PARADAS.has(w) && !/^\d{1,2}$/.test(w))
    .map((w) => (w.length > 5 ? w.replace(/(oes|aes|ais|eis|is|es|s|a|o)$/, '') : w));
}

/** Termos e pares de termos vizinhos ("tarifa cadastr"): expressões iguais pesam mais que palavras soltas. */
export function termosComPares(texto: string): string[] {
  const ts = termos(texto);
  const pares = ts.slice(1).map((w, i) => `${ts[i]}_${w}`);
  return [...ts, ...pares];
}

/**
 * Índice invertido compacto: para cada termo, os temas em que aparece e quantas vezes (arrays numéricos).
 * Ocupa uma fração da memória de um mapa por tema, o que importa no Cloud Run (512 MB por instância, divididos com os
 * PDFs da análise em andamento).
 */
export interface IndiceTemas {
  temas: TemaStj[];
  termos: Map<string, number>;
  docs: Int32Array[];
  freq: Uint16Array[];
  len: Float32Array;
  media: number;
}

export function indexar(temas: TemaStj[]): IndiceTemas {
  const termosIx = new Map<string, number>();
  const docs: number[][] = [];
  const freq: number[][] = [];
  const len = new Float32Array(temas.length);
  temas.forEach((t, i) => {
    // a questão pesa mais que a tese; assuntos e legislação ajudam a desempatar
    const tf = new Map<string, number>();
    const somar = (ws: string[], peso: number) => {
      for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + peso);
      len[i] += ws.length * peso;
    };
    somar(termosComPares(t.questao), 2);
    somar(termosComPares(t.tese), 1);
    somar(termos(`${t.assuntos} ${t.legislacao}`), 1);
    for (const [w, f] of tf) {
      let k = termosIx.get(w);
      if (k === undefined) {
        k = docs.length;
        termosIx.set(w, k);
        docs.push([]);
        freq.push([]);
      }
      docs[k].push(i);
      freq[k].push(Math.min(f, 65535));
    }
  });
  const media = len.reduce((n, x) => n + x, 0) / Math.max(1, temas.length);
  return { temas, termos: termosIx, docs: docs.map((d) => Int32Array.from(d)), freq: freq.map((f) => Uint16Array.from(f)), len, media };
}

export interface TemaEncontrado extends TemaStj {
  pontuacao: number;
}

/**
 * Temas cuja questão mais se parece com o texto (BM25). O texto pode ser longo (as razões do recurso): cada termo
 * conta pelo log da frequência, para que palavras repetidas à exaustão não dominem.
 */
/** Termos do texto que existem no índice, com a frequência (preparar uma vez e buscar várias). */
export function prepararConsulta(indice: IndiceTemas, texto: string): Map<number, number> {
  const consulta = new Map<number, number>();
  for (const w of termosComPares(texto.slice(0, 300_000))) {
    const k = indice.termos.get(w);
    if (k !== undefined) consulta.set(k, (consulta.get(k) ?? 0) + 1);
  }
  return consulta;
}

export function buscarTemas(
  indice: IndiceTemas,
  texto: string | Map<number, number>,
  o: { limite?: number; fases?: FaseTemaStj[]; minimo?: number } = {},
): TemaEncontrado[] {
  const { limite = 10, fases, minimo = 0 } = o;
  const consulta = typeof texto === 'string' ? prepararConsulta(indice, texto) : texto;
  const N = indice.temas.length;
  const k1 = 1.2;
  const b = 0.75;
  const pont = new Float64Array(N);
  for (const [k, qtf] of consulta) {
    const ds = indice.docs[k];
    const fs = indice.freq[k];
    const idf = Math.log(1 + (N - ds.length + 0.5) / (ds.length + 0.5));
    const pesoConsulta = 1 + Math.log(qtf);
    for (let j = 0; j < ds.length; j++) {
      const i = ds[j];
      const f = fs[j];
      pont[i] += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * indice.len[i]) / indice.media))) * pesoConsulta;
    }
  }
  const out: Array<{ p: number; i: number }> = [];
  for (let i = 0; i < N; i++) {
    if (pont[i] <= minimo) continue;
    if (fases && !fases.includes(indice.temas[i].fase)) continue;
    out.push({ p: pont[i], i });
  }
  return out
    .sort((a, b) => b.p - a.p)
    .slice(0, limite)
    .map(({ p, i }) => ({ ...indice.temas[i], pontuacao: Math.round(p * 10) / 10 }));
}

export function temaPorNumero(indice: IndiceTemas, numero: string, especie?: TemaStj['especie']): TemaStj | undefined {
  const n = numero.replace(/\D/g, '');
  if (!n) return undefined;
  // sem espécie indicada, o repetitivo tem preferência (é o caso comum; os de relevância têm numeração própria)
  return indice.temas.find((t) => t.numero === n && t.especie === (especie ?? 'repetitivo')) ?? indice.temas.find((t) => t.numero === n);
}

/** Números de temas do STJ citados no texto ("Tema 466/STJ", "Tema Repetitivo n. 1.076"). */
export function temasCitados(texto: string): string[] {
  const out = new Set<string>();
  for (const m of texto.matchAll(/\btema\s+(?:repetitivo\s+)?(?:de\s+relev[âa]ncia\s+)?(?:n\.?[º°o]?\s*|n[úu]mero\s+)?(\d{1,2}\.?\d{3}|\d{1,4})\b(?!\s*(?:\/|do|da)\s*(?:stf|supremo|rg|repercuss))/gi)) {
    out.add(m[1].replace(/\D/g, ''));
  }
  return [...out];
}

export const ROTULO_FASE_STJ: Record<FaseTemaStj, string> = {
  pendente: 'Afetado, mérito pendente',
  julgado: 'Mérito julgado',
  cancelado: 'Cancelado',
  outro: 'Situação a conferir',
};
