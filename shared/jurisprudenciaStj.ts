/**
 * Base de jurisprudência do STJ (espelhos de acórdãos dos dados abertos): extração dos dispositivos citados, registro
 * compacto de cada acórdão e busca dos acórdãos que aplicam os mesmos artigos da questão do recurso.
 *
 * Chave de dispositivo: "<diploma>:<artigo>", ex.: "CC:186", "CPC:1022", "L8245/1991:51". O diploma vem da sigla
 * ("CPC", "CC", "CDC", "CF", "CTN", "ECA", "CLT", "LINDB", "CPC73") ou da lei ("L<número>/<ano>").
 */
import { dataBr } from './datas';
import { termos } from './temasStj';

// --- Dispositivos ----------------------------------------------------------------------------------

/** Leis com sigla própria (número/ano da lei → sigla). */
const LEIS_SIGLA: Record<string, string> = {
  '10406/2002': 'CC',
  '13105/2015': 'CPC',
  '5869/1973': 'CPC73',
  '8078/1990': 'CDC',
  '5172/1966': 'CTN',
  '8069/1990': 'ECA',
  '5452/1943': 'CLT',
  '4657/1942': 'LINDB',
  '2848/1940': 'CP',
  '3689/1941': 'CPP',
};

const DIPLOMAS: Array<[RegExp, string]> = [
  [/^(?:CPC|C[óo]digo de Processo Civil)(?:\s*(?:\/|de)\s*(?:19)?73)\b/i, 'CPC73'],
  [/^(?:CPC|C[óo]digo de Processo Civil|NCPC)(?:\s*(?:\/|de)\s*(?:20)?15)?\b/i, 'CPC'],
  [/^(?:CC|C[óo]digo Civil)(?:\s*(?:\/|de)\s*(?:20)?02)?\b/i, 'CC'],
  [/^(?:CDC|C[óo]digo de Defesa do Consumidor)\b/i, 'CDC'],
  [/^(?:CF|CRFB|Constitui[çc][ãa]o(?: Federal| da Rep[úu]blica)?)(?:\s*(?:\/|de)\s*(?:19)?88)?\b/i, 'CF'],
  [/^(?:CTN|C[óo]digo Tribut[áa]rio Nacional)\b/i, 'CTN'],
  [/^(?:ECA|Estatuto da Crian[çc]a e do Adolescente)\b/i, 'ECA'],
  [/^(?:CLT|Consolida[çc][ãa]o das Leis do Trabalho)\b/i, 'CLT'],
  [/^(?:LINDB|Lei de Introdu[çc][ãa]o)\b/i, 'LINDB'],
  [/^(?:CPP|C[óo]digo de Processo Penal)\b/i, 'CPP'],
  [/^(?:CP|C[óo]digo Penal)\b/i, 'CP'],
];

const anoCompleto = (a: string) => (a.length === 4 ? a : Number(a) >= 30 ? `19${a}` : `20${a}`);

/** Diploma no início do texto (sigla ou lei), ou null. */
function diplomaNoInicio(t: string): string | null {
  for (const [re, sigla] of DIPLOMAS) if (re.test(t)) return sigla;
  const lei = t.match(
    /^(?:Lei(?:\s+Complementar)?|Decreto-Lei|LC|DL)\s*(?:n[º°o.]*\s*)?(\d{1,2}\.?\d{3}|\d{1,4})\s*(?:\/|,\s*de\s+[^/]{0,30}?)\s*(\d{4}|\d{2})\b/i,
  );
  if (lei) {
    const chave = `${lei[1].replace(/\D/g, '')}/${anoCompleto(lei[2])}`;
    return LEIS_SIGLA[chave] ?? `L${chave}`;
  }
  return null;
}

/**
 * Dispositivos que não identificam a tese (cabimento e processamento dos recursos, negativa de prestação jurisdicional):
 * aparecem em quase todos os acórdãos e não servem para achar a jurisprudência sobre o mérito da questão.
 */
export function chaveGenerica(k: string): boolean {
  const [d, a] = k.split(':');
  const n = Number(a?.replace(/\D/g, ''));
  if (d === 'CF') return n === 102 || n === 105;
  if (d === 'CPC') return n === 489 || n === 932 || (n >= 994 && n <= 1044);
  if (d === 'CPC73') return n === 535 || n === 557 || (n >= 496 && n <= 565);
  return false;
}

const artigo = (n: string) =>
  n
    .replace(/\./g, '')
    .replace(/^0+(?=\d)/, '')
    .toUpperCase();

/**
 * Chaves dos dispositivos citados num texto livre: "arts. 489, § 1º, IV, e 1.022 do CPC" → CPC:489, CPC:1022;
 * "art. 186 do Código Civil" → CC:186; "art. 51 da Lei n. 8.245/1991" → L8245/1991:51.
 */
export function chavesDoTexto(texto: string): string[] {
  const out = new Set<string>();
  const t = texto.replace(/\s+/g, ' ');
  for (const m of t.matchAll(/\barts?\.?\s+(?=\d)/gi)) {
    const ini = m.index! + m[0].length;
    const janela = t.slice(ini, ini + 160);
    // o diploma: depois de "do/da/dos/das" ou logo após a lista de artigos ("art. 186 CC")
    let fim = -1;
    let diploma: string | null = null;
    for (const d of janela.matchAll(/(?:,?\s+(?:d[oa]s?|n[oa]s?)\s+|\s+(?=[A-Z]{2,5}\b))/g)) {
      const resto = janela.slice(d.index! + d[0].length);
      const x = diplomaNoInicio(resto);
      if (x) {
        diploma = x;
        fim = d.index!;
        break;
      }
      // outra citação de artigo antes do diploma: para aqui
      if (/^arts?\.\s/i.test(resto)) break;
    }
    if (!diploma) continue;
    const lista = janela.slice(0, fim);
    // números de artigo: não os de parágrafo (§ 1º)
    for (const n of lista.matchAll(/\b(\d{1,2}\.\d{3}|\d{1,4})(-[A-Z])?\b/g)) {
      if (/§\s*$/.test(lista.slice(Math.max(0, n.index! - 3), n.index!))) continue;
      out.add(`${diploma}:${artigo(n[1] + (n[2] ?? ''))}`);
    }
  }
  // lei antes do artigo: "Lei 8.245/91, art. 51"
  for (const m of t.matchAll(
    /\b(Lei(?:\s+Complementar)?\s*(?:n[º°o.]*\s*)?\d{1,2}\.?\d{3}\s*\/\s*\d{2,4})\s*,\s*arts?\.\s*(\d{1,2}\.\d{3}|\d{1,4})(-[A-Z])?\b/gi,
  )) {
    const d = diplomaNoInicio(m[1]);
    if (d) out.add(`${d}:${artigo(m[2] + (m[3] ?? ''))}`);
  }
  return [...out];
}

/** Chaves das referências legislativas do espelho ("LEG:FED LEI:010406 ANO:2002 … ART:00205 PAR:00003"). */
export function chavesDasReferencias(refs: unknown): string[] {
  const lista = Array.isArray(refs) ? refs : typeof refs === 'string' ? [refs] : [];
  const out = new Set<string>();
  for (const r of lista) {
    const s = String(r);
    let diploma: string | null = null;
    const lei = s.match(/\b(LEI|LCP|DEL|LCP):0*(\d+)\s+ANO:(\d{4})/);
    if (/\bCFB:/.test(s)) diploma = 'CF';
    else if (lei) {
      const chave = `${lei[2]}/${lei[3]}`;
      diploma = LEIS_SIGLA[chave] ?? `L${chave}`;
    }
    if (!diploma) continue;
    for (const a of s.matchAll(/\bART:0*(\d+)(?:-?([A-Z]))?\b/g)) out.add(`${diploma}:${a[1]}${a[2] ? `-${a[2]}` : ''}`);
  }
  return [...out];
}

// --- Registro compacto de um acórdão --------------------------------------------------------------

/**
 * [id, rótulo do processo, relator, data do julgamento (aaaa-mm-dd), ementa, chaves, número de registro, publicação
 * ("DJEN 03/11/2026")]. Os dois últimos faltam nos arquivos do formato 1 (reprocessados na próxima atualização).
 */
export type RegistroAcordao = [string, string, string, string, string, string[], string?, string?];

/** Formato dos registros guardados: muda a versão dos arquivos e força o reprocessamento na atualização. */
export const FORMATO_REGISTRO = 2;

export interface ArquivoJurisprudencia {
  orgao: string;
  nome: string;
  registros: RegistroAcordao[];
}

export const MAX_EMENTA = 8000;

const milhar = (n: string) => n.replace(/^0+/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Converte um espelho (JSON do STJ) em registro compacto; null se não houver dispositivo para indexar. */
export function registroDoEspelho(x: Record<string, unknown>): RegistroAcordao | null {
  const s = (k: string) => (x[k] === null || x[k] === undefined || x[k] === 'None' ? '' : String(x[k]));
  const ementa = s('ementa')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (ementa.length < 40) return null;
  const chaves = [...new Set([...chavesDasReferencias(x.referenciasLegislativas), ...chavesDoTexto(ementa)])].filter((k) => !chaveGenerica(k));
  if (!chaves.length) return null;
  const d = s('dataDecisao');
  const data = /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '';
  const rotulo = `${s('siglaClasse')} ${milhar(s('numeroProcesso'))}`.trim();
  const pub = s('dataPublicacao').match(/^\s*([A-Za-z]+)\s+DATA:\s*(\d{2}\/\d{2}\/\d{4})/);
  return [s('id'), rotulo, s('ministroRelator'), data, ementa.slice(0, MAX_EMENTA), chaves, s('numeroRegistro').replace(/\D/g, ''), pub ? `${pub[1].toUpperCase().replace('DJE', 'DJe').replace('DJeN', 'DJEN')} ${pub[2]}` : ''];
}

// --- Índice e busca --------------------------------------------------------------------------------

export const ORGAOS_JURIS = ['corte-especial', 'primeira-secao', 'segunda-secao', 'primeira-turma', 'segunda-turma', 'terceira-turma', 'quarta-turma'] as const;
export type OrgaoJuris = (typeof ORGAOS_JURIS)[number];
export const ROTULO_ORGAO: Record<string, string> = {
  'corte-especial': 'Corte Especial',
  'primeira-secao': 'Primeira Seção',
  'segunda-secao': 'Segunda Seção',
  'primeira-turma': 'Primeira Turma',
  'segunda-turma': 'Segunda Turma',
  'terceira-turma': 'Terceira Turma',
  'quarta-turma': 'Quarta Turma',
};

/** Resumo de um arquivo no índice: órgão, mês (nome do arquivo), versão no STJ e, por chave, os registros que a citam. */
export interface EntradaIndice {
  orgao: string;
  nome: string;
  versao: string;
  registros: number;
  chaves: Record<string, number[]>;
  /** Palavras da verbetação da ementa → registros. Falta nos índices anteriores à pesquisa por texto. */
  termos?: Record<string, number[]>;
  /** Número do processo de cada registro, na ordem. */
  processos?: string[];
}

/** Verbetação da ementa: as palavras-chave antes do primeiro item numerado, em que o STJ indexa a questão jurídica. */
export function verbetacao(ementa: string): string {
  const m = ementa.search(/\s(?:1\s*[.)–-]|I\s*[.)–-])\s/);
  return ementa.slice(0, m > 80 ? Math.min(m, 900) : 500);
}

export function entradaDoArquivo(a: ArquivoJurisprudencia, versao: string): EntradaIndice {
  const chaves: Record<string, number[]> = {};
  // sem protótipo: "constructor" pode ser palavra de ementa
  const palavras: Record<string, number[]> = Object.create(null);
  a.registros.forEach((r, i) => {
    for (const k of r[5]) (chaves[k] ??= []).push(i);
    for (const t of new Set(termos(verbetacao(r[4])))) (palavras[t] ??= []).push(i);
  });
  return { orgao: a.orgao, nome: a.nome, versao, registros: a.registros.length, chaves, termos: { ...palavras }, processos: a.registros.map((r) => r[1].replace(/\D/g, '')) };
}

/** Por chave, as referências (arquivo, registro) do mais recente ao mais antigo, sem teto: o filtro de órgão e período vem depois. */
export interface IndiceJuris {
  entradas: EntradaIndice[];
  porChave: Map<string, Int32Array>;
  porTermo: Map<string, Int32Array>;
  /** Número do processo → registro mais recente. */
  porProcesso: Map<string, number>;
  /** Arquivos ainda sem o índice por palavras. */
  semTexto: number;
  total: number;
}

export const empacotar = (arq: number, reg: number) => (arq << 16) | reg;
export const desempacotar = (v: number) => [v >>> 16, v & 0xffff] as const;

export function montarIndice(entradas: EntradaIndice[]): IndiceJuris {
  // mais recentes primeiro (nome = aaaammdd)
  const ordem = entradas.map((e, i) => [e.nome, i] as const).sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  const inverter = (campo: (e: EntradaIndice) => Record<string, number[]>) => {
    const acumulado = new Map<string, number[]>();
    for (const [, i] of ordem)
      for (const [k, regs] of Object.entries(campo(entradas[i]))) {
        const l = acumulado.get(k) ?? [];
        for (const r of regs) l.push(empacotar(i, r));
        acumulado.set(k, l);
      }
    const out = new Map<string, Int32Array>();
    for (const [k, l] of acumulado) out.set(k, Int32Array.from(l));
    return out;
  };
  const porProcesso = new Map<string, number>();
  for (const [, i] of ordem) entradas[i].processos?.forEach((n, r) => n && !porProcesso.has(n) && porProcesso.set(n, empacotar(i, r)));
  return {
    // as listas por palavra e por processo já estão nos mapas: não ficam duas vezes na memória
    entradas: entradas.map(({ termos: _t, processos: _p, ...e }) => e),
    porChave: inverter((e) => e.chaves),
    porTermo: inverter((e) => e.termos ?? {}),
    porProcesso,
    semTexto: entradas.filter((e) => !e.termos).length,
    total: entradas.reduce((t, e) => t + e.registros, 0),
  };
}

export interface AcordaoEncontrado {
  processo: string;
  orgao: string;
  relator: string;
  data: string;
  ementa: string;
  dispositivos: string[];
  /** Número de registro no STJ (12 dígitos), para o link do inteiro teor. */
  registro?: string;
  /** Diário e data da publicação: "DJEN 03/11/2026". */
  publicacao?: string;
  /** A ementa sugere que o STJ não chegou ao mérito, ou só em parte. */
  ressalva?: string;
}

const OBICE = /\bs[úu]mulas?\s*(?:n[º°o.s]*\s*)?((?:\d{1,3}\s*(?:(?:,|e|\/|do|da|stj|stf)\s*)*)+)/gi;
const OBICES_CONHECIMENTO = new Set(['5', '7', '115', '126', '182', '187', '211', '280', '281', '282', '283', '284', '356', '518']);
const AFASTADO = /afast|inaplic|n[ãa]o incid|n[ãa]o se aplic|superad|desnecess/i;

/**
 * O acórdão pode não ter decidido a tese: não conheceu do recurso ou aplicou óbice de conhecimento (Súmula 7/STJ etc.).
 * Leitura da ementa por palavras: serve de alerta, não de conclusão. "" se nada indica isso.
 */
export function ressalvaDaEmenta(ementa: string): string {
  if (/(?:recurso especial|agravo(?: interno| em recurso especial)?|recurso)\s+n[ãa]o\s+conhecido/i.test(ementa)) return 'Recurso não conhecido: provavelmente não decidiu o mérito';
  const achadas = new Set<string>();
  for (const m of ementa.matchAll(OBICE)) {
    const volta = ementa.slice(Math.max(0, m.index! - 45), m.index! + m[0].length + 30);
    if (AFASTADO.test(volta)) continue;
    for (const n of m[1].match(/\d{1,3}/g) ?? []) if (OBICES_CONHECIMENTO.has(n)) achadas.add(n);
  }
  if (!achadas.size) return '';
  const l = [...achadas].sort((a, b) => Number(a) - Number(b));
  return `Aplicou ${l.length > 1 ? 'as Súmulas' : 'a Súmula'} ${l.join(', ')}: pode não ter decidido o mérito`;
}

/**
 * Candidatos de uma questão: os acórdãos que citam os mesmos dispositivos (peso maior para os dispositivos raros),
 * do mais recente ao mais antigo. Devolve as referências na ordem de preferência.
 */
export function candidatosPorDispositivos(ind: IndiceJuris, chaves: string[], limite = 40, aceitaArquivo?: (e: EntradaIndice) => boolean): number[] {
  const N = Math.max(1, ind.total);
  const pontos = new Map<number, number>();
  for (const k of chaves.filter((x) => !chaveGenerica(x))) {
    const refs = ind.porChave.get(k);
    if (!refs?.length) continue;
    const peso = Math.log(1 + N / refs.length);
    for (const r of refs) {
      if (aceitaArquivo && !aceitaArquivo(ind.entradas[desempacotar(r)[0]])) continue;
      pontos.set(r, (pontos.get(r) ?? 0) + peso);
    }
  }
  const nome = (r: number) => ind.entradas[desempacotar(r)[0]]?.nome ?? '';
  return [...pontos.entries()]
    .sort((a, b) => b[1] - a[1] || (nome(a[0]) < nome(b[0]) ? 1 : nome(a[0]) > nome(b[0]) ? -1 : 0))
    .slice(0, limite)
    .map(([r]) => r);
}

/** Palavra presente em mais de um quinto dos acórdãos não distingue a questão. */
const COMUM = 0.2;
/** Peso dos artigos em relação às palavras (medido com a base real: melhor que só artigos ou só palavras). */
const PESO_ARTIGOS = 0.3;

/** Palavras da consulta com o peso de cada uma: quanto mais rara na base, maior. */
export function pesosDaConsulta(ind: IndiceJuris, texto: string): Map<string, number> {
  const N = Math.max(1, ind.total);
  const out = new Map<string, number>();
  for (const t of new Set(termos(texto))) {
    const n = ind.porTermo.get(t)?.length ?? 0;
    if (n && n <= Math.max(3, N * COMUM)) out.set(t, Math.log(1 + N / n));
  }
  return out;
}

/** Candidatos pela questão jurídica: palavras da verbetação somadas aos artigos em comum, do mais ao menos próximo. */
export function candidatosPorQuestao(ind: IndiceJuris, chaves: string[], pesos: Map<string, number>, limite = 16): Array<{ ref: number; nota: number }> {
  const N = Math.max(1, ind.total);
  const pontos = new Map<number, number>();
  for (const [t, peso] of pesos) for (const r of ind.porTermo.get(t) ?? []) pontos.set(r, (pontos.get(r) ?? 0) + peso);
  let max = 0;
  for (const v of pontos.values()) max = Math.max(max, v);
  for (const [r, v] of pontos) pontos.set(r, v / max);
  const uteis = chaves.filter((k) => !chaveGenerica(k)).map((k) => ({ k, peso: Math.log(1 + N / Math.max(1, ind.porChave.get(k)?.length ?? 0)) }));
  const total = uteis.reduce((s, x) => s + x.peso, 0) || 1;
  // sem palavras aproveitáveis, os artigos decidem sozinhos
  const pesoArtigos = pontos.size ? PESO_ARTIGOS : 1;
  for (const { k, peso } of uteis) for (const r of ind.porChave.get(k) ?? []) pontos.set(r, (pontos.get(r) ?? 0) + (pesoArtigos * peso) / total);
  const nome = (r: number) => ind.entradas[desempacotar(r)[0]]?.nome ?? '';
  return [...pontos]
    .sort((a, b) => b[1] - a[1] || (nome(a[0]) < nome(b[0]) ? 1 : nome(a[0]) > nome(b[0]) ? -1 : 0))
    .slice(0, limite)
    .map(([ref, nota]) => ({ ref, nota }));
}

/** Nota final do candidato, com a ementa inteira: a parte da questão que ela cobre, mais a nota da busca. */
export function notaPelaEmenta(ementa: string, pesos: Map<string, number>, notaBusca: number, maiorNota: number): { nota: number; cobertura: number } {
  const ts = new Set(termos(ementa));
  let [comum, total] = [0, 0];
  for (const [t, p] of pesos) {
    total += p;
    if (ts.has(t)) comum += p;
  }
  const cobertura = total ? comum / total : 0;
  return { cobertura, nota: cobertura + 0.5 * (notaBusca / (maiorNota || 1)) };
}

export const acordaoDoRegistro = (reg: RegistroAcordao, orgao: string, chavesQuestao: string[], ressalva = ressalvaDaEmenta(reg[4])): AcordaoEncontrado => ({
  processo: reg[1],
  orgao: ROTULO_ORGAO[orgao] ?? orgao,
  relator: reg[2],
  data: reg[3],
  ementa: reg[4],
  dispositivos: reg[5].filter((k) => chavesQuestao.includes(k)),
  ...(reg[6] ? { registro: reg[6] } : {}),
  ...(reg[7] ? { publicacao: reg[7] } : {}),
  ...(ressalva ? { ressalva } : {}),
});

/** Tira as ementas repetidas (casos idênticos), mantendo a primeira. */
export function semRepetidas<T>(xs: T[], ementa: (x: T) => string): T[] {
  const vistos = new Set<string>();
  return xs.filter((x) => {
    const a = ementa(x).slice(0, 160).toLowerCase();
    return !vistos.has(a) && Boolean(vistos.add(a));
  });
}

/** Ordena os candidatos já carregados pela semelhança da ementa com a questão e tira as ementas repetidas. */
export function escolherAcordaos(
  candidatos: Array<{ registro: RegistroAcordao; orgao: string; pontosChave: number }>,
  textoQuestao: string,
  chavesQuestao: string[],
  limite = 4,
): AcordaoEncontrado[] {
  const q = new Set(termos(textoQuestao));
  const pontuados = candidatos.map((c) => {
    const ts = new Set(termos(c.registro[4]));
    let comum = 0;
    for (const t of q) if (ts.has(t)) comum++;
    const texto = q.size ? comum / Math.sqrt(q.size * Math.max(1, ts.size)) : 0;
    // com ressalva, só aparece antes dos demais se for bem mais parecido
    const ressalva = ressalvaDaEmenta(c.registro[4]);
    return { c, ressalva, nota: c.pontosChave + 6 * texto - (ressalva ? 1 : 0) };
  });
  pontuados.sort((a, b) => b.nota - a.nota || (a.c.registro[3] < b.c.registro[3] ? 1 : -1));
  return semRepetidas(pontuados, (x) => x.c.registro[4]).slice(0, limite).map(({ c, ressalva }) => acordaoDoRegistro(c.registro, c.orgao, chavesQuestao, ressalva));
}

/** "CC:186" → "art. 186 do CC"; "L8245/1991:51" → "art. 51 da Lei 8.245/1991". */
export function rotuloChave(k: string): string {
  const [d, a] = k.split(':');
  if (d.startsWith('L')) {
    const [n, ano] = d.slice(1).split('/');
    return `art. ${a} da Lei ${milhar(n)}/${ano}`;
  }
  return `art. ${a} do ${d}`;
}

const MAIUSCULAS_RELATOR = /^(DA|DE|DO|DAS|DOS|E)$/;
/** "DANIELA TEIXEIRA" → "Daniela Teixeira" (preposições em minúsculas). */
export function nomeProprio(n: string): string {
  return n
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => (i > 0 && MAIUSCULAS_RELATOR.test(p.toUpperCase()) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

/** Citação no padrão do manual de redação: "AgInt no AREsp 3.121.492, Rel. Min. Daniela Teixeira, Terceira Turma, julgado em 27/10/2026". */
export function citacaoAcordao(a: Pick<AcordaoEncontrado, 'processo' | 'relator' | 'orgao' | 'data' | 'publicacao'>): string {
  const data = dataBr(a.data);
  const pub = a.publicacao?.match(/^(\S+) (\d{2})\/(\d{2})\/(\d{4})$/);
  return `${a.processo}, Rel. Min. ${nomeProprio(a.relator.replace(/^MIN(ISTR[OA])?\.?\s+/i, ''))}, ${a.orgao}${data ? `, julgado em ${data}` : ''}${pub ? `, ${pub[1]} de ${pub[2]}/${pub[3]}/${pub[4]}` : ''}`;
}

/** Ementa seguida da referência entre parênteses, como se transcreve em decisão. */
export const ementaComReferencia = (a: Parameters<typeof citacaoAcordao>[0] & { ementa: string }) => `${a.ementa}\n(${citacaoAcordao(a)})`;

/** Inteiro teor (PDF) no site do STJ: precisa do número de registro e da data de publicação; senão, null. */
export function linkInteiroTeor(a: Pick<AcordaoEncontrado, 'registro' | 'publicacao'>): string | null {
  const data = a.publicacao?.match(/(\d{2}\/\d{2}\/\d{4})$/)?.[1];
  if (!a.registro || !/^\d{12}$/.test(a.registro) || !data) return null;
  return `https://scon.stj.jus.br/SCON/GetInteiroTeorDoAcordao?num_registro=${a.registro}&dt_publicacao=${data}`;
}
