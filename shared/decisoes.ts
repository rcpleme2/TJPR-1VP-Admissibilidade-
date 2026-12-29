/**
 * Banco de decisões aprovadas: cópia sistematizada de cada exame do assistente concluído, sem o nome das
 * partes, pesquisável por lei, artigo, parágrafo, inciso, alínea, súmula, tema, desfecho, órgão e texto.
 * Só entram registros do assistente (versão 3); registros antigos ficam de fora.
 */
import { z } from 'zod';
import { chavesPendentes, desfechoQuestao, obicesDaQuestao, obicesQueImpedem, passoAtual, prejudicialNova, redigirMinuta, resultadoProposto, ROTULO_DESTINO, tribunalTema, type Destino, type ResultadoAssistente } from './assistente';
import { atende, compararArtigos, interpretarDispositivos, NOME_DIPLOMA, type Dispositivo } from './dispositivos';
import type { Autor } from './registro';

const AutorSchema = z.object({ id: z.string().max(80), nome: z.string().max(120) });
const DispositivoSchema = z.object({
  diploma: z.string().max(40),
  artigo: z.string().max(12),
  paragrafo: z.string().max(8).optional(),
  inciso: z.string().max(8).optional(),
  alinea: z.string().max(2).optional(),
});
const DESTINOS = ['ADMITIR', 'INADMITIR', 'NEGAR_SEGUIMENTO', 'SOBRESTAR', 'RETRATACAO', 'PREJUDICADO'] as const;

export const QuestaoDecisaoSchema = z.object({
  numero: z.string().max(10),
  titulo: z.string().max(300),
  argumento: z.string().max(2000),
  /** Texto dos artigos tidos por violados, como conferido. */
  dispositivos: z.string().max(2000),
  normas: z.array(DispositivoSchema).max(60),
  tema: z.string().max(20),
  temaNum: z.string().max(20),
  /** Tribunal do tema (ausente nos registros anteriores: STJ). */
  temaTribunal: z.enum(['STJ', 'STF']).optional(),
  desfecho: z.enum(DESTINOS),
  /** Óbices aplicados (ex.: "Súmula 7/STJ"). */
  fundamentos: z.array(z.string().max(200)).max(20),
});

export const DecisaoSchema = z.object({
  /** Igual ao id do registro de origem (um registro gera no máximo uma decisão no banco). */
  id: z.string().max(80),
  numeroProcesso: z.string().max(40),
  orgao: z.string().max(200),
  dataAcordao: z.string().max(20),
  alineas: z.string().max(40),
  decisaoRecorrida: z.string().max(40),
  resultado: z.string().max(200),
  desfechos: z.array(z.enum(DESTINOS)).max(6),
  prejudicial: z.object({ titulo: z.string().max(200), destino: z.enum(DESTINOS), fundamento: z.string().max(200) }).nullable(),
  questoes: z.array(QuestaoDecisaoSchema).max(60),
  sumulas: z.array(z.string().max(40)).max(60),
  temas: z.array(z.string().max(20)).max(60),
  ementa: z.string().max(12_000),
  minuta: z.string().max(200_000),
  palavrasChave: z.array(z.string().max(60)).max(20),
  observacao: z.string().max(2000),
  aprovadoPor: AutorSchema,
  aprovadoEm: z.string().max(40),
  editadoPor: AutorSchema.optional(),
  editadoEm: z.string().max(40).optional(),
});
export type Decisao = z.infer<typeof DecisaoSchema>;
export type QuestaoDecisao = z.infer<typeof QuestaoDecisaoSchema>;

// --- Sem o nome das partes ------------------------------------------------------------------------------

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ACENTOS: Record<string, string> = { a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç', n: 'nñ' };
/** Padrão do nome que ignora acentos e aceita qualquer espaçamento entre as palavras. */
const padraoDoNome = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .map((p) => [...p].map((c) => (ACENTOS[c.toLowerCase()] ? `[${ACENTOS[c.toLowerCase()]}]` : escapar(c))).join(''))
    .join('\\s+');
const SUFIXOS = /[\s,]+(?:ltda\.?|s\.?\s?\/?a\.?|me|epp|eireli|s\.?\s?c\.?|e outros?|e outras?)\s*$/i;

/** Variações do nome a ocultar: completo, sem o sufixo societário e cada parte separada por ";". */
function variacoes(nomes: string): string[] {
  const out = new Set<string>();
  for (const n of nomes.split(/;|\n/).map((x) => x.trim()).filter(Boolean)) {
    out.add(n);
    // nomes unidos por "e": cada um também sozinho, se tiver ao menos duas palavras
    const juntos = n.split(/\s+e\s+/i).filter((x) => x.trim().split(/\s+/).length >= 2);
    if (juntos.length > 1) juntos.forEach((x) => out.add(x.trim()));
    let semSufixo = n;
    while (SUFIXOS.test(semSufixo)) semSufixo = semSufixo.replace(SUFIXOS, '').trim();
    out.add(semSufixo);
  }
  return [...out].filter((n) => n.replace(/\W/g, '').length >= 4).sort((a, b) => b.length - a.length).slice(0, 50);
}

/** Substitui os nomes do recorrente e do recorrido por [RECORRENTE] e [RECORRIDO]. */
export function anonimizar(texto: string, partes: { recorrente: string; recorrido: string }): string {
  let t = texto ?? '';
  const pares: Array<[string, string]> = [
    ...variacoes(partes.recorrente).map((n) => [n, '[RECORRENTE]'] as [string, string]),
    ...variacoes(partes.recorrido).map((n) => [n, '[RECORRIDO]'] as [string, string]),
  ].sort((a, b) => b[0].length - a[0].length);
  for (const [nome, marca] of pares) t = t.replace(new RegExp(`(?<![\\p{L}\\d])${padraoDoNome(nome)}(?![\\p{L}\\d])`, 'giu'), marca);
  return t;
}

/** O exame está completo (toda questão tem desfecho): só assim entra no banco. */
export function exameCompleto(r: ResultadoAssistente): boolean {
  if (r.prejudicial && r.decisaoPrejudicial !== 'discordo') return true;
  const reqs = new Map((r.requisitos ?? []).map((x) => [x.numero.trim(), x]));
  return r.questoes.length > 0 && r.questoes.every((q) => desfechoQuestao(q, reqs.get(q.numero), r.dados) !== 'NAO_EXAMINADA');
}

/** Por que a análise ainda não pode ser aprovada; vazio se pode. */
export function impedimentoAprovacao(r: ResultadoAssistente): string {
  const passo = passoAtual(r);
  if (passo === 'prejudicial') return 'Responda antes à questão prejudicial.';
  if (!exameCompleto(r)) return 'Há questão sem exame completo.';
  if (prejudicialNova(r)) return 'A mudança de tema altera o resultado do recurso: aplique-a antes.';
  const n = passo === 'conferencia' ? chavesPendentes(r).length : 0;
  if (n) return `Falta conferir ${n === 1 ? '1 conclusão' : `${n} conclusões`}.`;
  return passo === 'conferencia' && resultadoProposto(r) === 'Exige verificação humana' ? 'Há questão que ainda exige verificação humana.' : '';
}

// --- Montagem a partir do registro concluído ------------------------------------------------------------------

/** "Súmulas 282 e 356/STF" → ["Súmula 282/STF", "Súmula 356/STF"]. */
export function sumulasDe(texto: string): string[] {
  const out: string[] = [];
  for (const m of texto.matchAll(/s[úu]mulas?\s+((?:n[º°.]*\s*)?\d+(?:\s*(?:,|e)\s*\d+)*)\s*(?:\/|do |da )\s*(STF|STJ)/gi)) {
    for (const n of m[1].match(/\d+/g) ?? []) out.push(`Súmula ${n}/${m[2].toUpperCase()}`);
  }
  return out;
}
const numeroTema = (s: string) => s.replace(/^tema\s*/i, '').replace(/[^\d]/g, '');
const unicos = <T>(xs: T[]) => [...new Set(xs)];

export function montarDecisao(casoId: string, numeroProcesso: string, r: ResultadoAssistente, autor: Autor, agora: string): Decisao {
  const partes = { recorrente: r.dados.recorrente, recorrido: r.dados.recorrido };
  const anon = (s: string) => anonimizar(s, partes);
  const reqs = new Map((r.requisitos ?? []).map((x) => [x.numero.trim(), x]));
  const pre = r.prejudicial && r.decisaoPrejudicial !== 'discordo' ? r.prejudicial : null;
  const admitido = !pre && r.questoes.some((q) => desfechoQuestao(q, reqs.get(q.numero), r.dados) === 'ADMITIR');
  const questoes: QuestaoDecisao[] = r.questoes.map((q) => {
    const req = reqs.get(q.numero);
    const proprio = pre ? pre.destino : desfechoQuestao(q, req, r.dados);
    // com outra questão admitida, a que tem óbice segue por arrastamento: a decisão não aplica o óbice
    const arrastada = admitido && proprio === 'INADMITIR';
    const desfecho = arrastada ? 'ADMITIR' : proprio === 'PREJUDICADA' ? 'PREJUDICADO' : proprio;
    if (desfecho === 'NAO_EXAMINADA' || desfecho === 'VERIFICAR') throw new Error('Exame incompleto: a decisão não pode entrar no banco.');
    const trib = tribunalTema(q);
    const fundamentos = pre
      ? [pre.fundamento]
      : q.tema.trim() === 'conforme'
        ? [numeroTema(q.temaNum) ? `Tema ${numeroTema(q.temaNum)}/${trib}` : trib === 'STF' ? 'Tema de repercussão geral' : 'Tema repetitivo']
        : arrastada
          ? ['Súmulas 292 e 528/STF (arrastamento)']
          : obicesQueImpedem(obicesDaQuestao(q, req, r.dados), r.dados.alineas).map((o) => o.fundamento);
    return {
      numero: q.numero,
      titulo: anon(q.titulo).slice(0, 300),
      argumento: anon(q.argumento).slice(0, 2000),
      dispositivos: q.dispositivos.slice(0, 2000),
      normas: interpretarDispositivos(q.dispositivos).slice(0, 60),
      tema: q.tema.trim(),
      temaNum: numeroTema(q.temaNum),
      ...(numeroTema(q.temaNum) ? { temaTribunal: trib } : {}),
      desfecho,
      fundamentos: unicos(fundamentos).slice(0, 20),
    };
  });
  const textosFundamento = [...questoes.flatMap((q) => q.fundamentos), pre?.fundamento ?? ''].join('; ');
  const temas = unicos([
    // STJ fica só com o número (como nos registros anteriores); STF leva o sufixo, para não confundir os dois
    ...questoes.filter((q) => q.temaNum && q.tema !== 'nao').map((q) => (q.temaTribunal === 'STF' ? `${q.temaNum}/STF` : q.temaNum)),
    ...(pre?.fundamento.match(/tema\s+([\d.]+)/i) ? [numeroTema(pre.fundamento.match(/tema\s+([\d.]+)/i)![1])] : []),
  ]);
  return {
    id: casoId,
    numeroProcesso,
    orgao: r.dados.orgao.trim().slice(0, 200),
    dataAcordao: r.dados.dataAcordao.trim().slice(0, 20),
    alineas: r.dados.alineas.trim().slice(0, 40),
    decisaoRecorrida: r.dados.decisao.trim().slice(0, 40),
    resultado: resultadoProposto(r).slice(0, 200),
    desfechos: unicos(questoes.map((q) => q.desfecho)),
    prejudicial: pre ? { titulo: pre.titulo, destino: pre.destino, fundamento: pre.fundamento } : null,
    questoes,
    sumulas: unicos(sumulasDe(textosFundamento)),
    temas,
    ementa: anon(r.dados.ementa).slice(0, 12_000),
    minuta: anon(r.minutaEditada ?? redigirMinuta(r)).slice(0, 200_000),
    palavrasChave: [],
    observacao: '',
    aprovadoPor: autor,
    aprovadoEm: agora,
  };
}

// --- Edição (autor da aprovação ou administrador) -------------------------------------------------------------

export const EdicaoDecisaoSchema = z.object({
  minuta: z.string().max(200_000).optional(),
  ementa: z.string().max(12_000).optional(),
  palavrasChave: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  observacao: z.string().max(2000).optional(),
  questoes: z.array(z.object({ numero: z.string().max(10), titulo: z.string().max(300), dispositivos: z.string().max(2000) })).max(60).optional(),
});
export type EdicaoDecisao = z.infer<typeof EdicaoDecisaoSchema>;

export function aplicarEdicao(d: Decisao, e: EdicaoDecisao, autor: Autor, agora: string): Decisao {
  const porNumero = new Map((e.questoes ?? []).map((q) => [q.numero, q]));
  return {
    ...d,
    ...(e.minuta !== undefined ? { minuta: e.minuta } : {}),
    ...(e.ementa !== undefined ? { ementa: e.ementa } : {}),
    ...(e.palavrasChave ? { palavrasChave: unicos(e.palavrasChave) } : {}),
    ...(e.observacao !== undefined ? { observacao: e.observacao } : {}),
    questoes: d.questoes.map((q) => {
      const n = porNumero.get(q.numero);
      return n ? { ...q, titulo: n.titulo, dispositivos: n.dispositivos, normas: interpretarDispositivos(n.dispositivos).slice(0, 60) } : q;
    }),
    editadoPor: autor,
    editadoEm: agora,
  };
}

// --- Pesquisa --------------------------------------------------------------------------------------------------

export const FiltroDecisoesSchema = z.object({
  /** Dispositivo em texto livre ("art. 489, § 1º, IV, do CPC"); combinado com os campos estruturados abaixo. */
  dispositivo: z.string().max(300).default(''),
  lei: z.string().max(40).default(''),
  artigo: z.string().max(12).default(''),
  paragrafo: z.string().max(8).default(''),
  inciso: z.string().max(8).default(''),
  alinea: z.string().max(2).default(''),
  q: z.string().max(300).default(''),
  sumula: z.string().max(40).default(''),
  tema: z.string().max(20).default(''),
  desfecho: z.union([z.enum(DESTINOS), z.literal('')]).default(''),
  orgao: z.string().max(200).default(''),
  de: z.string().max(10).default(''),
  ate: z.string().max(10).default(''),
});
export type FiltroDecisoes = z.infer<typeof FiltroDecisoesSchema>;

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Consultas de dispositivo do filtro: as do texto livre e a dos campos estruturados. */
export function consultasDeDispositivo(f: Partial<FiltroDecisoes>): Array<Partial<Dispositivo>> {
  const out: Array<Partial<Dispositivo>> = f.dispositivo?.trim() ? interpretarDispositivos(f.dispositivo) : [];
  if (f.dispositivo?.trim() && !out.length) out.push({ diploma: '__nenhum__' }); // texto não reconhecido: nada atende
  if (f.lei || f.artigo || f.paragrafo || f.inciso || f.alinea)
    out.push({ diploma: f.lei || undefined, artigo: f.artigo || undefined, paragrafo: f.paragrafo || undefined, inciso: f.inciso || undefined, alinea: f.alinea || undefined });
  return out;
}

export function filtrarDecisoes(lista: Decisao[], f: Partial<FiltroDecisoes>): Decisao[] {
  const consultas = consultasDeDispositivo(f);
  const termos = semAcento(f.q ?? '')
    .split(/\s+/)
    .filter((t) => t.length > 1);
  const orgao = semAcento(f.orgao ?? '').trim();
  return lista
    .filter((d) => {
      const normas = d.questoes.flatMap((q) => q.normas);
      if (!consultas.every((c) => normas.some((n) => atende(n, c)))) return false;
      if (f.sumula && !d.sumulas.includes(f.sumula)) return false;
      if (f.tema && !d.temas.some((t) => numeroTema(t) === numeroTema(f.tema ?? ''))) return false;
      if (f.desfecho && !d.desfechos.includes(f.desfecho)) return false;
      if (orgao && !semAcento(d.orgao).includes(orgao)) return false;
      const dia = d.aprovadoEm.slice(0, 10);
      if (f.de && dia < f.de) return false;
      if (f.ate && dia > f.ate) return false;
      if (termos.length) {
        const texto = semAcento([d.numeroProcesso, d.orgao, d.resultado, d.ementa, d.minuta, d.observacao, ...d.palavrasChave, ...d.questoes.flatMap((q) => [q.titulo, q.argumento, q.dispositivos])].join(' '));
        if (!termos.every((t) => texto.includes(t))) return false;
      }
      return true;
    })
    .sort((a, b) => b.aprovadoEm.localeCompare(a.aprovadoEm));
}

// --- Índice sistematizado ------------------------------------------------------------------------------------

export interface IndiceDecisoes {
  total: number;
  leis: Array<{ diploma: string; nome: string; n: number; artigos: Array<{ artigo: string; n: number }> }>;
  sumulas: Array<{ sumula: string; n: number }>;
  temas: Array<{ tema: string; n: number }>;
  desfechos: Array<{ desfecho: Destino; rotulo: string; n: number }>;
  orgaos: Array<{ orgao: string; n: number }>;
}

/** Contagens por decisão (uma decisão conta uma vez em cada entrada, ainda que cite o artigo várias vezes). */
export function indiceDecisoes(lista: Decisao[]): IndiceDecisoes {
  const leis = new Map<string, { n: number; artigos: Map<string, number> }>();
  const conta = (m: Map<string, number>, k: string) => k && m.set(k, (m.get(k) ?? 0) + 1);
  const sumulas = new Map<string, number>();
  const temas = new Map<string, number>();
  const desfechos = new Map<string, number>();
  const orgaos = new Map<string, number>();
  for (const d of lista) {
    const normas = d.questoes.flatMap((q) => q.normas);
    for (const dip of unicos(normas.map((n) => n.diploma))) {
      const l = leis.get(dip) ?? { n: 0, artigos: new Map() };
      l.n++;
      for (const a of unicos(normas.filter((n) => n.diploma === dip).map((n) => n.artigo))) conta(l.artigos, a);
      leis.set(dip, l);
    }
    d.sumulas.forEach((s) => conta(sumulas, s));
    d.temas.forEach((t) => conta(temas, t));
    d.desfechos.forEach((x) => conta(desfechos, x));
    conta(orgaos, d.orgao);
  }
  const ordenar = <T extends { n: number }>(xs: T[]) => xs.sort((a, b) => b.n - a.n);
  return {
    total: lista.length,
    leis: ordenar(
      [...leis].map(([diploma, l]) => ({
        diploma,
        nome: NOME_DIPLOMA[diploma] ?? (diploma === '?' ? 'Lei não indicada' : diploma),
        n: l.n,
        artigos: [...l.artigos].map(([artigo, n]) => ({ artigo, n })).sort((a, b) => compararArtigos(a.artigo, b.artigo)),
      })),
    ),
    sumulas: ordenar([...sumulas].map(([sumula, n]) => ({ sumula, n }))),
    temas: ordenar([...temas].map(([tema, n]) => ({ tema, n }))),
    desfechos: ordenar([...desfechos].map(([desfecho, n]) => ({ desfecho: desfecho as Destino, rotulo: ROTULO_DESTINO[desfecho as Destino], n }))),
    orgaos: ordenar([...orgaos].map(([orgao, n]) => ({ orgao, n }))),
  };
}
