/**
 * Precedentes qualificados citados nas peças (temas, IRDR, IAC, SIRDR e recursos paradigmas), inclusive nas transcrições.
 * A extração e a situação de cada um são do código: a IA só diz que relação cada precedente tem com cada questão. O que
 * não consta de base oficial fica como "situação não verificada" e nunca é presumido.
 */
import { z } from 'zod';
import { dataBr } from './datas';
import type { IncidenteStj, PrecedenteStj, TemaStj } from './temasStj';

export type EspecieCitada = 'tema' | 'irdr' | 'iac' | 'sirdr' | 'recurso';

export const TemaCitadoSchema = z.object({
  /** "Tema 1.150/STJ", "IRDR 9/TJPR", "RE 1.234.567". */
  rotulo: z.string().max(80),
  especie: z.enum(['tema', 'irdr', 'iac', 'sirdr', 'recurso']),
  /** Vazio: a peça não diz de que tribunal é. */
  tribunal: z.string().max(10),
  numero: z.string().max(30),
  /** Recursos paradigmas pelos quais as peças também o citam. */
  paradigmas: z.array(z.string().max(40)).max(10).default([]),
  citadoEm: z.array(z.object({ tipo: z.string().max(40), pagina: z.number().int().min(1).max(100_000).optional() })).max(20),
  /** true: consta da base oficial; false: não consta; null: não há base local desse tribunal. */
  encontrado: z.boolean().nullable(),
  situacao: z.string().max(200).default(''),
  fase: z.enum(['pendente', 'julgado', 'cancelado', 'outro', '']).default(''),
  julgamento: z.string().max(20).default(''),
  questao: z.string().max(800).default(''),
  tese: z.string().max(1500).default(''),
  suspensao: z.enum(['determinada', 'nao_determinada', 'nao_informada', '']).default(''),
  /** Texto oficial sobre a suspensão: o alcance e as exceções. */
  textoSuspensao: z.string().max(600).default(''),
  /** Delimitação do julgado e observações da base (o que ficou de fora, modulação). */
  observacoes: z.string().max(500).default(''),
  fonte: z.string().max(120).default(''),
  /** Versão (data) da fonte. */
  em: z.string().max(40).default(''),
});
export type TemaCitado = z.infer<typeof TemaCitadoSchema>;

export interface PecaTexto {
  tipo: string;
  texto: string;
}

/** Número de tema de um processo afetado, pelo número do recurso no STJ. */
export type Paradigmas = Map<string, Array<{ especie: PrecedenteStj['especie']; numero: string }>>;

export interface FontesCitados {
  temas: TemaStj[];
  /** IAC e SIRDR do STJ. */
  outros?: IncidenteStj[];
  paradigmas?: Paradigmas;
  em: string;
}

const NUM = String.raw`\d{1,3}(?:\.\d{3})+|\d{1,4}`;
const LISTA = String.raw`(?:${NUM})(?![\d.]{0,30}\d)(?:\s{0,20}(?:,|;|e|\/STJ,|\/STJ e|\/STF,|\/STF e)\s{0,20}(?:${NUM})(?![\d.]{0,30}\d)(?!\s{0,20}(?:do|da)\s+(?:CPC|CC|CF|C[óo]digo|Lei)))*`;
const SEP = String.raw`[\s"“”'()–-]{0,20}`;
const RE_TEMA = new RegExp(String.raw`\btemas?\b((?:${SEP}(?:repetitivos?|de|da|do|em|repercuss[ãa]o|geral|relev[âa]ncia|controv[ée]rsia|RG|STJ|STF|vinculantes?|n[úu]meros?|n[º°o.s]{0,5}))*)${SEP}(${LISTA})`, 'gi');
const RE_INCIDENTE = new RegExp(
  String.raw`\b(SIRDR|IRDR|IAC|incidentes?\s+de\s+resolu[çc][ãa]o\s+de\s+demandas\s+repetitivas|incidentes?\s+de\s+assun[çc][ãa]o\s+de\s+compet[êe]ncia)\b(?:\s{0,20}\((?:IRDR|IAC)\))?(?:\s{0,20}(?:Tema|n[úu]mero|n[º°o.]*))*\s{0,20}(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}|${NUM})(?![\d.]{0,30}\d)`,
  'gi',
);
const RE_RECURSO = /\b(EREsp|EAREsp|AREsp|REsp|ARE|RE|recursos?\s+especia(?:l|is)|recursos?\s+extraordin[áa]rios?)(?:\s+(?:n[º°o.s]*|repetitivos?|representativos?))*\s{0,20}(\d{1,3}(?:\.\d{3})+|\d{5,7})(?![\d.]{0,30}\d)/gi;
/** Recurso citado como paradigma de julgamento qualificado (e não como simples precedente). */
const DE_PARADIGMA = /representativ|repetitiv|afetad|afeta[çc][ãa]o|repercuss[ãa]o geral|sobrest|suspens[ãa]o (?:nacional|dos processos|do processo|do feito|da tramita)|leading case/i;

const semPontos = (n: string) => n.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
const comMilhar = (n: string) => (n.length > 7 ? n : n.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
const TRIBUNAIS: Array<[RegExp, string]> = [
  [/\bSTF\b|supremo|repercuss[ãa]o\s+geral|\bRG\b/i, 'STF'],
  [/\bSTJ\b|superior\s+tribunal\s+de\s+justi|repetitiv/i, 'STJ'],
  [/\bTJ\/?PR\b|tribunal\s+de\s+justi[çc]a\s+do\s+(?:estado\s+do\s+)?paran[áa]|deste\s+(?:e\.?\s+)?tribunal/i, 'TJPR'],
];
/** Tribunal logo depois do número ("1.150/STJ", "1.046 do STF", "9 do TJPR") ou nas palavras que o antecedem. */
function tribunalPerto(antes: string, qualificadores: string, depois: string): string {
  const q = TRIBUNAIS.find(([re]) => re.test(qualificadores));
  if (q) return q[1];
  const d = depois.match(/^\s*[/(,–-]?\s*(?:(?:d[aeo]s?|pel[oa]|em|sob|tese|no|n[ao]s)\s+)*((?:e\.|egr[ée]gio|col(?:endo)?\.?)\s+)?(STF|STJ|TJ\/?PR|RG|supremo|superior\s+tribunal|repercuss[ãa]o\s+geral|(?:recursos?\s+)?repetitivos?|tribunal\s+de\s+justi[çc]a\s+do\s+(?:estado\s+do\s+)?paran[áa]|deste\s+tribunal)/i);
  const achado = d && TRIBUNAIS.find(([re]) => re.test(d[2]!));
  if (achado) return achado[1];
  const a = [...antes.matchAll(/\b(STF|STJ|Supremo Tribunal Federal|Superior Tribunal de Justi[çc]a)\b[^.;]{0,40}$/gi)].pop();
  return a ? (/STF|Supremo/i.test(a[1]!) ? 'STF' : 'STJ') : '';
}

interface Citacao {
  especie: EspecieCitada;
  tribunal: string;
  numero: string;
  classe?: string;
  citadoEm: TemaCitado['citadoEm'];
}

const MAX_DISTINTAS = 600;

/** Todas as citações das peças, sem consultar base nenhuma. */
export function extrairCitacoes(pecas: PecaTexto[]): Citacao[] {
  const out = new Map<string, Citacao>();
  for (const p of pecas) {
    const texto = p.texto;
    const marcas = [...texto.matchAll(/\[p\. (\d+)\]/g)].map((m) => ({ em: m.index, n: Number(m[1]) }));
    const paginaEm = (i: number) => {
      let baixo = 0;
      let alto = marcas.length;
      while (baixo < alto) {
        const meio = (baixo + alto) >> 1;
        if (marcas[meio]!.em <= i) baixo = meio + 1;
        else alto = meio;
      }
      return marcas[baixo - 1]?.n;
    };
    // o marcador de página e a quebra de linha não separam a citação ("Tema [p. 4] 1.150"); as posições são mantidas
    const t = texto.replace(/\[p\. \d+\]/g, (m) => ' '.repeat(m.length)).replace(/[\n\r\t\u00a0]/g, ' ');
    const add = (especie: EspecieCitada, tribunal: string, numero: string, i: number, classe?: string) => {
      const k = `${especie}:${tribunal}:${numero}`;
      // nenhum processo real cita tantos precedentes: o excedente é ignorado
      const c = out.get(k) ?? { especie, tribunal, numero, classe, citadoEm: [] };
      if (!out.has(k) && out.size >= MAX_DISTINTAS) return;
      out.set(k, c);
      if (!c.citadoEm.some((x) => x.tipo === p.tipo)) c.citadoEm.push({ tipo: p.tipo, ...(paginaEm(i) ? { pagina: paginaEm(i) } : {}) });
    };
    for (const m of t.matchAll(RE_TEMA)) {
      const [i, fim] = [m.index, m.index + m[0].length];
      const tribunal = tribunalPerto(t.slice(Math.max(0, i - 90), i), `${m[1]} ${m[2]!.replace(/[^STFJ/]/g, '')}`, t.slice(fim, fim + 70));
      const numeros = m[2]!.match(new RegExp(NUM, 'g')) ?? [];
      for (const n of numeros) {
        const numero = semPontos(n);
        // "sobre o tema 2 ..." sem nada que indique precedente: não é citação
        if (!Number(numero) || (!tribunal && numero.length < 2 && !/n[º°o.úu]/i.test(m[1]!))) continue;
        add('tema', tribunal, numero, i);
      }
    }
    for (const m of t.matchAll(RE_INCIDENTE)) {
      const nome = m[1]!.toUpperCase();
      const especie = nome === 'SIRDR' ? 'sirdr' : /IAC|ASSUN/.test(nome) ? 'iac' : 'irdr';
      const fim = m.index + m[0].length;
      const tribunal = especie === 'sirdr' ? 'STJ' : tribunalPerto('', '', t.slice(fim, fim + 70));
      add(especie, tribunal, m[2]!.includes('-') ? m[2]! : semPontos(m[2]!), m.index);
    }
    for (const m of t.matchAll(RE_RECURSO)) {
      const extraordinario = /^(?:ARE|RE)$/.test(m[1]!) || /extraordin/i.test(m[1]!);
      // "RE" e "ARE" só em maiúsculas: em minúsculas são sílabas soltas do texto
      if (/^(?:are|re)$/i.test(m[1]!) && !extraordinario) continue;
      const classe = extraordinario ? (m[1]!.toUpperCase() === 'ARE' ? 'ARE' : 'RE') : /^recurso/i.test(m[1]!) ? 'REsp' : m[1]!;
      const volta = t.slice(Math.max(0, m.index - 110), m.index + m[0].length + 110);
      add('recurso', extraordinario ? 'STF' : 'STJ', semPontos(m[2]!), m.index, DE_PARADIGMA.test(volta) ? `${classe}*` : classe);
      // citado várias vezes: basta uma como paradigma
      const c = out.get(`recurso:${extraordinario ? 'STF' : 'STJ'}:${semPontos(m[2]!)}`);
      if (c && DE_PARADIGMA.test(volta) && !c.classe?.endsWith('*')) c.classe = `${classe}*`;
    }
  }
  // o mesmo número, ora com o tribunal, ora sem: é a mesma citação
  const comTribunal = new Map<string, Citacao[]>();
  for (const c of out.values()) {
    if (!c.tribunal) continue;
    const k = `${c.especie}:${c.numero}`;
    comTribunal.set(k, [...(comTribunal.get(k) ?? []), c]);
  }
  for (const [k, c] of [...out]) {
    if (c.tribunal || c.especie === 'recurso') continue;
    const iguais = comTribunal.get(`${c.especie}:${c.numero}`) ?? [];
    if (iguais.length !== 1) continue;
    for (const x of c.citadoEm) if (!iguais[0]!.citadoEm.some((y) => y.tipo === x.tipo)) iguais[0]!.citadoEm.push(x);
    out.delete(k);
  }
  return [...out.values()];
}

const NOME: Record<Exclude<EspecieCitada, 'recurso'>, string> = { tema: 'Tema', irdr: 'IRDR', iac: 'IAC', sirdr: 'SIRDR' };
const FONTE_STJ = 'base de temas do STJ (dados abertos)';
const MAX_CITADOS = 60;

/**
 * Precedentes citados com a situação da base oficial. Os recursos do STJ que são paradigmas de tema viram o próprio tema;
 * os demais só entram se a peça os cita como paradigma. Sem base (null), nada é dado como verificado.
 */
export function precedentesCitados(pecas: PecaTexto[], base: FontesCitados | null): TemaCitado[] {
  const out = new Map<string, TemaCitado>();
  const juntar = (t: TemaCitado) => {
    const k = `${t.especie}:${t.tribunal}:${t.numero}`;
    const x = out.get(k);
    if (!x) return void out.set(k, t);
    for (const c of t.citadoEm) if (!x.citadoEm.some((y) => y.tipo === c.tipo)) x.citadoEm.push(c);
    for (const p of t.paradigmas) if (!x.paradigmas.includes(p) && x.paradigmas.length < 10) x.paradigmas.push(p);
  };
  const daBase = (t: PrecedenteStj): Partial<TemaCitado> => ({
    encontrado: true,
    situacao: t.situacao.slice(0, 200),
    fase: t.fase,
    julgamento: t.julgamento.slice(0, 20),
    questao: t.questao.slice(0, 800),
    tese: t.tese.slice(0, 1500),
    suspensao: t.suspensao,
    textoSuspensao: t.textoSuspensao.slice(0, 600),
    observacoes: (t.observacoes ?? '').slice(0, 500),
    fonte: FONTE_STJ,
    em: base!.em,
  });
  const novo = (especie: EspecieCitada, tribunal: string, numero: string, citadoEm: TemaCitado['citadoEm'], x: Partial<TemaCitado> = {}, rotulo = ''): TemaCitado =>
    TemaCitadoSchema.parse({
      rotulo: rotulo || `${NOME[especie as keyof typeof NOME]} ${comMilhar(numero)}${tribunal ? `/${tribunal}` : ''}`,
      especie, tribunal, numero, citadoEm: citadoEm.slice(0, 20), encontrado: null, ...x,
    });
  const noTema = (especie: PrecedenteStj['especie'], numero: string): PrecedenteStj | undefined => (especie === 'iac' || especie === 'sirdr' ? base?.outros : base?.temas)?.find((t) => t.numero === numero && t.especie === especie);

  const citacoes = extrairCitacoes(pecas);
  for (const c of citacoes.filter((x) => x.especie !== 'recurso')) {
    const doStj = c.tribunal === 'STJ' || (!c.tribunal && c.especie === 'tema');
    if (!doStj || !base) {
      juntar(novo(c.especie, c.tribunal, c.numero, c.citadoEm));
      continue;
    }
    const t = c.especie === 'tema' ? (noTema('repetitivo', c.numero) ?? noTema('relevancia', c.numero)) : noTema(c.especie as 'iac' | 'sirdr', c.numero);
    // sem o tribunal na peça, o número pode ser do STF: a base do STJ informa, mas não confirma
    juntar(novo(c.especie, c.tribunal, c.numero, c.citadoEm, t ? { ...daBase(t), ...(c.tribunal ? {} : { encontrado: null, situacao: `${t.situacao} no STJ (a peça não diz o tribunal)`.slice(0, 200) }) } : { encontrado: c.tribunal ? false : null }));
  }
  for (const c of citacoes.filter((x) => x.especie === 'recurso')) {
    const rotulo = `${(c.classe ?? '').replace('*', '')} ${comMilhar(c.numero)}`;
    const temas = c.tribunal === 'STJ' ? (base?.paradigmas?.get(c.numero) ?? []) : [];
    if (temas.length) {
      for (const x of temas) {
        const t = noTema(x.especie, x.numero);
        const especie: EspecieCitada = x.especie === 'iac' || x.especie === 'sirdr' ? x.especie : 'tema';
        if (t) juntar(novo(especie, 'STJ', x.numero, c.citadoEm, { ...daBase(t), paradigmas: [rotulo] }));
      }
    } else if (c.classe?.endsWith('*')) juntar(novo('recurso', c.tribunal, c.numero, c.citadoEm, c.tribunal === 'STJ' && base?.paradigmas ? { encontrado: false } : {}, rotulo));
  }
  // o número citado sem tribunal e, noutro ponto, pelo tema ou paradigma do STJ: é a mesma citação
  for (const [k, t] of [...out]) {
    const certo = t.tribunal || t.especie === 'recurso' ? undefined : out.get(`${t.especie}:STJ:${t.numero}`);
    if (!certo) continue;
    out.delete(k);
    juntar({ ...certo, citadoEm: t.citadoEm, paradigmas: [] });
  }
  return [...out.values()].slice(0, MAX_CITADOS);
}

/** Números dos recursos do STJ citados nas peças (para procurar os acórdãos na base de jurisprudência). */
export const recursosDoStjCitados = (pecas: PecaTexto[]) =>
  extrairCitacoes(pecas)
    .filter((c) => c.especie === 'recurso' && c.tribunal === 'STJ')
    .map((c) => ({ rotulo: `${(c.classe ?? '').replace('*', '')} ${comMilhar(c.numero)}`, numero: c.numero, citadoEm: c.citadoEm }));

/** A situação não está confirmada em fonte oficial. */
export const semFonteOficial = (t: TemaCitado) => t.encontrado !== true;
/** Não há mais julgamento a aguardar. */
export const jaDecidido = (t: TemaCitado) => t.encontrado === true && (t.fase === 'julgado' || t.fase === 'cancelado');

const SUSPENSAO = { determinada: 'há ordem de suspensão', nao_determinada: 'sem ordem de suspensão', nao_informada: 'a base não informa se há suspensão', '': '' } as const;
/** Situação em uma frase, para a tela e para a IA. */
export function situacaoCitado(t: TemaCitado): string {
  if (t.encontrado === false) return 'não consta da base oficial do STJ: confira o número';
  if (!t.situacao) return t.tribunal === 'STJ' ? 'situação não verificada: a base do STJ não foi consultada' : 'situação não verificada: o sistema não tem base oficial desse precedente';
  const fim = t.fase === 'julgado' ? `${t.situacao}${t.julgamento ? `, julgado em ${dataBr(t.julgamento)}` : ''}; não há mais julgamento a aguardar` : t.fase === 'cancelado' ? t.situacao : `${t.situacao}; ${SUSPENSAO[t.suspensao]}`;
  return t.encontrado === null ? `não confirmada: ${fim}` : fim;
}

const PECA: Record<string, string> = { acordao: 'acórdão recorrido', acordao_embargos: 'acórdão dos embargos', recurso_especial: 'recurso especial', contrarrazoes: 'contrarrazões' };
export const ondeCitado = (t: Pick<TemaCitado, 'citadoEm'>) => t.citadoEm.map((c) => `${PECA[c.tipo] ?? 'outro documento'}${c.pagina ? `, p. ${c.pagina}` : ''}`).join('; ');

/** Bloco para a IA: os precedentes citados e o que consta de cada um na fonte oficial. */
export function textoCitados(citados: TemaCitado[], semTexto: string[]): string {
  const linhas = citados.map((t) =>
    [
      `- ${t.rotulo}${t.paradigmas.length ? ` (também citado pelo paradigma ${t.paradigmas.join(', ')})` : ''}. Citado em: ${ondeCitado(t)}. Situação: ${situacaoCitado(t)}.`,
      t.questao && `Questão: ${t.questao.slice(0, 600)}`,
      t.tese && `Tese: ${t.tese.slice(0, 900)}`,
      t.textoSuspensao && `${t.fase === 'julgado' ? 'Suspensão que vigorou até o julgamento' : 'Alcance da suspensão'}: ${t.textoSuspensao}`,
      t.observacoes && `Delimitação e observações: ${t.observacoes.slice(0, 400)}`,
    ]
      .filter(Boolean)
      .join(' '),
  );
  return [
    '\nPRECEDENTES QUALIFICADOS CITADOS NAS PEÇAS (extraídos pelo sistema, inclusive das transcrições). A situação informada aqui é a oficial e atual, e prevalece sobre o que as peças afirmam. Se estiver "não verificada", não a presuma.',
    ...(linhas.length ? linhas : ['(O sistema não localizou citação de tema, incidente ou recurso paradigma.)']),
    ...(semTexto.length ? [`Atenção: ${semTexto.length > 1 ? 'há documentos enviados' : 'há documento enviado'} como imagem, em que o sistema não pôde procurar. Se encontrar neles outro precedente citado, inclua-o na sua resposta.`] : []),
  ].join('\n');
}

/** Chave para comparar o nome que a IA copiou com o precedente extraído: espécie, número e, se houver, tribunal. */
export function chaveCitado(rotulo: string): { especie: string; numero: string; tribunal: string } {
  const s = rotulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const cnj = s.match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/)?.[0];
  return {
    especie: /SIRDR/.test(s) ? 'sirdr' : /IRDR/.test(s) ? 'irdr' : /\bIAC\b/.test(s) ? 'iac' : /TEMA/.test(s) ? 'tema' : 'recurso',
    numero: cnj ?? semPontos(s.match(/\d[\d.]*/)?.[0] ?? ''),
    tribunal: /STF/.test(s) ? 'STF' : /STJ/.test(s) ? 'STJ' : /TJ\/?PR/.test(s) ? 'TJPR' : '',
  };
}
export function mesmoCitado(t: TemaCitado, rotulo: string): boolean {
  const c = chaveCitado(rotulo);
  return c.especie === t.especie && c.numero === t.numero && (!c.tribunal || !t.tribunal || c.tribunal === t.tribunal);
}
