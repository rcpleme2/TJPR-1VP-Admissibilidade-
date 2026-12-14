/**
 * Dispositivos legais em forma estruturada: "art. 489, § 1º, IV, do CPC" → { diploma: 'CPC', artigo: '489',
 * paragrafo: '1', inciso: 'IV' }. Usado pelo banco de decisões para pesquisar por lei, artigo, parágrafo,
 * inciso e alínea. Interpretação tolerante: o que não for reconhecido simplesmente não entra.
 */

export interface Dispositivo {
  /** Sigla do diploma ("CPC", "CC", "Lei 8.245/1991"…); "?" quando o texto não indica a lei. */
  diploma: string;
  artigo: string;
  /** Número do parágrafo ou "unico". */
  paragrafo?: string;
  inciso?: string;
  alinea?: string;
}

interface Diploma {
  sigla: string;
  nome: string;
  padrao: RegExp;
}

const LEI_NUM = String.raw`(?:n[º°o.]*\s*)?`;
/** Diplomas conhecidos, do mais específico ao mais genérico. */
export const DIPLOMAS: Diploma[] = [
  { sigla: 'CPC/1973', nome: 'Código de Processo Civil de 1973', padrao: new RegExp(String.raw`\bCPC\s*\/\s*(?:19)?73\b|c[oó]digo de processo civil de 1973|\blei\s+${LEI_NUM}5\.?869`, 'i') },
  { sigla: 'CPC', nome: 'Código de Processo Civil', padrao: new RegExp(String.raw`c[oó]digo de processo civil|\bCPC(?:\s*\/\s*(?:20)?15)?\b|\blei\s+${LEI_NUM}13\.?105`, 'i') },
  { sigla: 'CPP', nome: 'Código de Processo Penal', padrao: /c[oó]digo de processo penal|\bCPP\b/i },
  { sigla: 'CDC', nome: 'Código de Defesa do Consumidor', padrao: new RegExp(String.raw`c[oó]digo de defesa do consumidor|\bCDC\b|\blei\s+${LEI_NUM}8\.?078`, 'i') },
  { sigla: 'CTN', nome: 'Código Tributário Nacional', padrao: new RegExp(String.raw`c[oó]digo tribut[aá]rio nacional|\bCTN\b|\blei\s+${LEI_NUM}5\.?172`, 'i') },
  { sigla: 'CC', nome: 'Código Civil', padrao: new RegExp(String.raw`c[oó]digo civil|\bCC(?:\s*\/\s*(?:20)?02)?\b|\blei\s+${LEI_NUM}10\.?406`, 'i') },
  { sigla: 'CP', nome: 'Código Penal', padrao: /c[oó]digo penal|\bCP\b/i },
  { sigla: 'CLT', nome: 'Consolidação das Leis do Trabalho', padrao: /consolida[cç][aã]o das leis do trabalho|\bCLT\b/i },
  { sigla: 'ECA', nome: 'Estatuto da Criança e do Adolescente', padrao: new RegExp(String.raw`estatuto da crian[cç]a|\bECA\b|\blei\s+${LEI_NUM}8\.?069`, 'i') },
  { sigla: 'LINDB', nome: 'Lei de Introdução às Normas do Direito Brasileiro', padrao: /\bLINDB\b|lei de introdu[cç][aã]o/i },
  { sigla: 'CF', nome: 'Constituição Federal', padrao: /constitui[cç][aã]o(?: federal| da rep[uú]blica)?|\bCF(?:\s*\/\s*(?:19)?88)?\b|\bCRFB\b/i },
];
const LEI_GENERICA = new RegExp(String.raw`\b(lei complementar|lei|decreto-lei|LC)\s+${LEI_NUM}(\d{1,2}\.?\d{3}|\d{1,3})\s*\/\s*(\d{2}|\d{4})\b`, 'gi');

export const NOME_DIPLOMA: Record<string, string> = Object.fromEntries(DIPLOMAS.map((d) => [d.sigla, d.nome]));

const milhar = (n: string) => {
  const d = n.replace(/\D/g, '');
  return d.length > 3 ? `${d.slice(0, -3)}.${d.slice(-3)}` : d;
};
const ano = (a: string) => (a.length === 4 ? a : Number(a) <= 30 ? `20${a}` : `19${a}`);
function siglaLei(tipo: string, num: string, a: string): string {
  const t = tipo.toLowerCase();
  const prefixo = t === 'decreto-lei' ? 'Decreto-Lei' : t === 'lei complementar' || t === 'lc' ? 'LC' : 'Lei';
  return `${prefixo} ${milhar(num)}/${ano(a)}`;
}

/** Ocorrências de diplomas no texto, em ordem e sem sobreposição. */
function diplomasNoTexto(texto: string): Array<{ inicio: number; fim: number; sigla: string }> {
  const achados: Array<{ inicio: number; fim: number; sigla: string; ordem: number }> = [];
  DIPLOMAS.forEach((d, ordem) => {
    const g = new RegExp(d.padrao.source, 'gi');
    for (const m of texto.matchAll(g)) achados.push({ inicio: m.index!, fim: m.index! + m[0].length, sigla: d.sigla, ordem });
  });
  for (const m of texto.matchAll(LEI_GENERICA)) {
    const sigla = siglaLei(m[1], m[2], m[3]);
    // leis com sigla própria (ex.: Lei 8.078/90 = CDC) já foram reconhecidas acima
    achados.push({ inicio: m.index!, fim: m.index! + m[0].length, sigla, ordem: 100 });
  }
  achados.sort((a, b) => a.inicio - b.inicio || a.ordem - b.ordem || b.fim - a.fim);
  const out: Array<{ inicio: number; fim: number; sigla: string }> = [];
  for (const a of achados) if (!out.length || a.inicio >= out[out.length - 1].fim) out.push(a);
  return out;
}

const TOKEN =
  /(\barts?\b\.?|\bartigos?\b)|(§+\s*(\d+)\s*[º°o]?|par[áa]grafo\s+[úu]nico|§\s*[úu]nico)|(\binciso\s+([IVXL]{1,6})\b)|(\b\d{1,3}(?:\.\d{3})*(?:-[A-Z])?\b)|(\b[IVXL]{1,6}\b)|(?:al[íi]nea\s+["“']?([a-z])["”']?)|(["“']([a-z])["”'])|(\b[a-df-z]\b)/g;

/** Artigos de um trecho sem diploma (o diploma vem de fora). */
function artigosDoTrecho(trecho: string, diploma: string, continuacao = false): Dispositivo[] {
  const out: Dispositivo[] = [];
  let cur: Dispositivo | null = null;
  let pendente = false;
  let emArtigo = continuacao;
  let antes: Partial<Dispositivo> = {}; // "§ 1º do art. 489": parágrafo/inciso antes do artigo
  const emitir = () => {
    if (cur && pendente) out.push({ ...cur });
    pendente = false;
  };
  for (const m of trecho.matchAll(TOKEN)) {
    const [, art, par, parN, incPal, incPalN, num, inc, aliPal, , aliAsp, letra] = m;
    if (art) {
      emArtigo = true;
      continue;
    }
    if (num) {
      if (!emArtigo) continue; // números fora de "art." (súmulas, anos…) não são artigos
      emitir();
      cur = { diploma, artigo: num.replace(/\./g, ''), ...antes };
      antes = {};
      pendente = true;
      continue;
    }
    if (par) {
      const p = parN ?? 'unico';
      if (!cur) {
        antes = { paragrafo: p };
        continue;
      }
      if (cur.paragrafo || cur.inciso) emitir();
      cur = { diploma, artigo: cur.artigo, paragrafo: p };
      pendente = true;
      continue;
    }
    const i = incPalN ?? inc;
    if (i) {
      if (!cur) {
        antes = { ...antes, inciso: i };
        continue;
      }
      if (cur.inciso) emitir();
      cur = { diploma, artigo: cur.artigo, ...(cur.paragrafo ? { paragrafo: cur.paragrafo } : {}), inciso: i };
      pendente = true;
      continue;
    }
    const a: string | undefined = aliPal ?? aliAsp ?? (letra && cur?.inciso ? letra : undefined);
    if (a && cur?.inciso) {
      if (cur.alinea) emitir();
      cur = { ...cur, alinea: a.toLowerCase() };
      pendente = true;
    }
  }
  emitir();
  return out;
}

/** Interpreta um texto com um ou mais dispositivos ("arts. 186 e 927 do CC e 14 do CDC"). */
export function interpretarDispositivos(texto: string): Dispositivo[] {
  const t = (texto ?? '').replace(/\s+/g, ' ');
  if (!t.trim()) return [];
  const dips = diplomasNoTexto(t);
  const grupos: Array<{ trecho: string; diploma: string }> = [];
  let ini = 0;
  for (const d of dips) {
    grupos.push({ trecho: t.slice(ini, d.inicio), diploma: d.sigla });
    ini = d.fim;
  }
  grupos.push({ trecho: t.slice(ini), diploma: '?' });
  const lista: Dispositivo[] = [];
  let anterior = 0;
  for (const g of grupos) {
    // "arts. 186 e 927 do CC e 14 do CDC": o "e 14" continua a lista de artigos do trecho anterior
    const achados = artigosDoTrecho(g.trecho, g.diploma, anterior > 0 && /^\s*(?:,|e\b)/.test(g.trecho));
    lista.push(...achados);
    anterior = achados.length;
  }
  // sem lei indicada: herda a do dispositivo seguinte (ou anterior) do mesmo texto
  lista.forEach((d, i) => {
    if (d.diploma !== '?') return;
    d.diploma = lista.slice(i + 1).find((x) => x.diploma !== '?')?.diploma ?? lista.slice(0, i).reverse().find((x) => x.diploma !== '?')?.diploma ?? '?';
  });
  const vistos = new Set<string>();
  return lista.filter((d) => {
    const k = chaveDispositivo(d);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

export const chaveDispositivo = (d: Dispositivo) => [d.diploma, d.artigo, d.paragrafo ?? '', d.inciso ?? '', d.alinea ?? ''].join('|');

/** "art. 489, § 1º, IV, do CPC". */
export function rotuloDispositivo(d: Dispositivo, comDiploma = true): string {
  const base = d.artigo.replace(/-.*/, '');
  const ord = (n: string) => (Number(n) < 10 ? `${n}º` : milhar(n));
  const art = `art. ${ord(base)}${d.artigo.slice(base.length)}`;
  const partes = [art];
  if (d.paragrafo) partes.push(d.paragrafo === 'unico' ? 'parágrafo único' : `§ ${ord(d.paragrafo)}`);
  if (d.inciso) partes.push(d.inciso);
  if (d.alinea) partes.push(`"${d.alinea}"`);
  const feminino = /^(CF|CLT|LINDB|Lei|LC)\b/.test(d.diploma);
  const dip = d.diploma === '?' ? '' : `${feminino ? 'da' : 'do'} ${d.diploma}`;
  if (!comDiploma || !dip) return partes.join(', ');
  return partes.length > 1 ? `${partes.join(', ')}, ${dip}` : `${art} ${dip}`;
}

/**
 * O dispositivo `d` atende à consulta `q`? Cada parte indicada na consulta deve coincidir; o que a consulta
 * não indica vale qualquer valor (ex.: "art. 489" encontra o "art. 489, § 1º, IV").
 */
export function atende(d: Dispositivo, q: Partial<Dispositivo>): boolean {
  const igual = (a: string | undefined, b: string | undefined) => !b || (a ?? '').toLowerCase() === b.toLowerCase();
  return (
    (!q.diploma || q.diploma === '?' || d.diploma === q.diploma) &&
    igual(d.artigo, q.artigo?.replace(/\./g, '')) &&
    igual(d.paragrafo, q.paragrafo?.replace(/[º°o]$/, '').replace(/^[úu]nico$/i, 'unico')) &&
    igual(d.inciso, q.inciso?.toUpperCase()) &&
    igual(d.alinea, q.alinea?.toLowerCase())
  );
}

/** Ordena artigos numericamente ("2" < "10" < "1.022"). */
export const compararArtigos = (a: string, b: string) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b);
