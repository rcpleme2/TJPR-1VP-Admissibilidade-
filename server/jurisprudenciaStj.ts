/**
 * Base de jurisprudência do STJ (espelhos de acórdãos dos dados abertos), para a conclusão sobre a Súmula 83/STJ.
 *
 * Atualização pelo administrador (Configurações): o servidor lista os arquivos mensais de cada órgão no portal de dados
 * abertos, baixa os que faltam (mais recentes primeiro), guarda de cada um só os acórdãos que citam dispositivos de
 * mérito (registro compacto) e um índice "dispositivo → acórdãos". Fica tudo no armazenamento do sistema (Firestore em
 * produção): o índice (poucos MB) vai para a memória; as ementas são lidas só quando uma questão as pede.
 *
 * STJ_JURIS_MESES: quantos meses manter (padrão 24). STJ_JURIS_URL: endereço do portal (testes).
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  candidatosPorDispositivos,
  chaveGenerica,
  chavesDoTexto,
  desempacotar,
  entradaDoArquivo,
  escolherAcordaos,
  FORMATO_REGISTRO,
  montarIndice,
  ORGAOS_JURIS,
  registroDoEspelho,
  type AcordaoEncontrado,
  type ArquivoJurisprudencia,
  type EntradaIndice,
  type IndiceJuris,
  type RegistroAcordao,
} from '../shared/jurisprudenciaStj';
import type { Store } from './store/types';

const PORTAL = process.env.STJ_JURIS_URL || 'https://dadosabertos.web.stj.jus.br';
const MESES = Number(process.env.STJ_JURIS_MESES) || 24;
const ARQ_INDICE = 'juris-stj/indice.json.gz';
const arqBlob = (orgao: string, nome: string) => `juris-stj/${orgao}/${nome}.json.gz`;
/** Outras instâncias podem ter atualizado a base: o índice em memória é relido depois deste tempo. */
const VALIDADE_MS = 6 * 3_600_000;

let store: Store | null = null;
let atual: { indice: IndiceJuris; em: string; lidoEm: number } | null = null;
let carregando: Promise<void> | null = null;
let atualizando = false;
const cacheArquivos = new Map<string, RegistroAcordao[]>();
const MAX_CACHE = 8;

export function configurarJurisprudenciaStj(s: Store) {
  store = s;
  atual = null;
  cacheArquivos.clear();
}

interface IndiceGravado {
  em: string;
  entradas: EntradaIndice[];
}

async function lerIndiceGravado(): Promise<IndiceGravado | null> {
  const g = await store?.arquivos.ler(ARQ_INDICE);
  return g ? (JSON.parse(gunzipSync(g.dados).toString('utf8')) as IndiceGravado) : null;
}

/** O índice em memória (lido do armazenamento na primeira vez e depois de VALIDADE_MS); null se ainda não há base. */
export async function indiceJuris(): Promise<{ indice: IndiceJuris; em: string } | null> {
  if (atual && Date.now() - atual.lidoEm < VALIDADE_MS) return atual;
  carregando ??= (async () => {
    try {
      const g = await lerIndiceGravado();
      if (g?.entradas.length) {
        if (atual?.em !== g.em) cacheArquivos.clear();
        atual = { indice: montarIndice(g.entradas), em: g.em, lidoEm: Date.now() };
      } else if (atual) atual.lidoEm = Date.now();
    } catch (e) {
      console.log(JSON.stringify({ severity: 'WARNING', evento: 'juris_stj_indice_invalido', erro: (e as Error).message }));
    }
  })().finally(() => (carregando = null));
  await carregando;
  return atual;
}

async function registrosDoArquivo(orgao: string, nome: string): Promise<RegistroAcordao[]> {
  const k = `${orgao}/${nome}`;
  const c = cacheArquivos.get(k);
  if (c) {
    cacheArquivos.delete(k);
    cacheArquivos.set(k, c);
    return c;
  }
  const g = await store?.arquivos.ler(arqBlob(orgao, nome));
  const regs = g ? (JSON.parse(gunzipSync(g.dados).toString('utf8')) as ArquivoJurisprudencia).registros : [];
  cacheArquivos.set(k, regs);
  while (cacheArquivos.size > MAX_CACHE) cacheArquivos.delete(cacheArquivos.keys().next().value!);
  return regs;
}

export interface QuestaoJuris {
  numero: string;
  dispositivos: string;
  texto: string;
}

/** Para cada questão, até `limite` acórdãos do STJ que aplicam os mesmos dispositivos, os mais parecidos com a questão. */
export async function buscarJurisprudencia(
  questoes: QuestaoJuris[],
  limite = 4,
): Promise<{ em: string; porQuestao: Record<string, AcordaoEncontrado[]> } | null> {
  const base = await indiceJuris();
  if (!base) return null;
  const { indice } = base;
  const porQuestao: Record<string, AcordaoEncontrado[]> = {};
  for (const q of questoes) {
    const chaves = chavesDoTexto(q.dispositivos).filter((k) => !chaveGenerica(k));
    if (!chaves.length) continue;
    const refs = candidatosPorDispositivos(indice, chaves, 150);
    // no máximo 6 arquivos lidos por questão (os dos candidatos mais bem colocados)
    const arquivos = [...new Set(refs.map((r) => desempacotar(r)[0]))].slice(0, 6);
    const candidatos = [];
    for (const r of refs) {
      const [a, i] = desempacotar(r);
      if (!arquivos.includes(a)) continue;
      const e = indice.entradas[a];
      const regs = await registrosDoArquivo(e.orgao, e.nome);
      const reg = regs[i];
      if (!reg) continue;
      const comuns = reg[5].filter((k) => chaves.includes(k)).length;
      candidatos.push({ registro: reg, orgao: e.orgao, pontosChave: comuns });
    }
    const achados = escolherAcordaos(candidatos, q.texto, chaves, limite);
    if (achados.length) porQuestao[q.numero] = achados;
  }
  return { em: base.em, porQuestao };
}

export interface FiltroPesquisaJuris {
  dispositivos: string;
  q?: string;
  orgao?: string;
  /** aaaa-mm-dd */
  desde?: string;
  ate?: string;
  limite?: number;
}

/** Arquivos lidos por pesquisa, no máximo, e acórdãos dentro do filtro que bastam para parar antes. */
const MAX_ARQUIVOS = 30;
const MIN_CANDIDATOS = 100;

export class PesquisaInvalida extends Error {}

/**
 * Pesquisa da tela "Pesquisa": acórdãos que aplicam os dispositivos informados (obrigatório), com palavras opcionais
 * para ordenar, filtro por órgão e período. Lê os arquivos mensais dos candidatos mais bem colocados, ao menos 8 e, se ainda
 * houver poucos acórdãos dentro do filtro, até 30; `parcial` diz quando sobraram arquivos por ler.
 */
export async function pesquisarJurisprudencia(
  f: FiltroPesquisaJuris,
): Promise<{ em: string; chaves: string[]; acordaos: AcordaoEncontrado[]; parcial?: { lidos: number; total: number } } | null> {
  const base = await indiceJuris();
  if (!base) return null;
  const todas = chavesDoTexto(f.dispositivos);
  const chaves = todas.filter((k) => !chaveGenerica(k));
  if (!chaves.length)
    throw new PesquisaInvalida(
      todas.length
        ? 'Os dispositivos informados tratam só do cabimento do recurso (ex.: arts. 489 e 1.022 do CPC) e não são indexados. Informe um dispositivo de mérito.'
        : 'Informe ao menos um dispositivo, por exemplo "art. 51 da Lei 8.245/91" ou "arts. 186 e 927 do CC".',
    );
  const { indice } = base;
  const desdeMes = f.desde?.replace(/-/g, '').slice(0, 6);
  // o arquivo é mensal (aaaammdd = fim do mês de publicação); o filtro fino é pela data do julgamento, depois
  // publicação costuma vir semanas depois do julgamento: até 3 meses além da data final ainda pode ter julgados do período
  const ateMes = f.ate ? limiteMeses(new Date(`${f.ate.slice(0, 7)}-01T00:00:00Z`), -4).slice(0, 6) : undefined;
  const aceita = (e: EntradaIndice) =>
    (!f.orgao || e.orgao === f.orgao) && (!desdeMes || e.nome.slice(0, 6) >= desdeMes) && (!ateMes || e.nome.slice(0, 6) < ateMes);
  const porArquivo = new Map<number, number[]>();
  for (const r of candidatosPorDispositivos(indice, chaves, Infinity, aceita)) {
    const [a, i] = desempacotar(r);
    const l = porArquivo.get(a);
    if (l) l.push(i);
    else porArquivo.set(a, [i]);
  }
  const candidatos = [];
  let lidos = 0;
  for (const [a, regs] of porArquivo) {
    if (lidos >= MAX_ARQUIVOS || (lidos >= 8 && candidatos.length >= MIN_CANDIDATOS)) break;
    lidos++;
    const e = indice.entradas[a];
    const registros = await registrosDoArquivo(e.orgao, e.nome);
    for (const i of regs) {
      const reg = registros[i];
      if (!reg) continue;
      if (f.desde && reg[3] && reg[3] < f.desde) continue;
      if (f.ate && reg[3] && reg[3] > f.ate) continue;
      candidatos.push({ registro: reg, orgao: e.orgao, pontosChave: reg[5].filter((k) => chaves.includes(k)).length });
    }
  }
  const limite = Math.min(Math.max(f.limite ?? 20, 1), 50);
  return {
    em: base.em,
    chaves,
    acordaos: escolherAcordaos(candidatos, [f.q ?? '', f.dispositivos].join(' '), chaves, limite),
    ...(lidos < porArquivo.size ? { parcial: { lidos, total: porArquivo.size } } : {}),
  };
}

// --- Atualização ---------------------------------------------------------------------------------

interface RecursoPortal {
  orgao: string;
  nome: string;
  versao: string;
  url: string;
}

/** Primeiro mês mantido (aaaammdd), contado de hoje. */
export function limiteMeses(hoje = new Date(), meses = MESES): string {
  const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - meses, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}01`;
}

async function obterJson<T>(url: string, ms: number): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`O portal de dados abertos do STJ respondeu HTTP ${r.status}.`);
  return (await r.json()) as T;
}

/** Arquivos mensais de cada órgão no portal, dentro do período mantido. */
export async function listarRecursos(): Promise<RecursoPortal[]> {
  const limite = limiteMeses();
  const out: RecursoPortal[] = [];
  for (const orgao of ORGAOS_JURIS) {
    const p = await obterJson<{
      result: { resources: Array<{ name: string; url: string; id: string; last_modified?: string | null; metadata_modified?: string }> };
    }>(`${PORTAL}/api/3/action/package_show?id=espelhos-de-acordaos-${orgao}`, 30_000);
    for (const r of p.result.resources) {
      const m = r.name.match(/^(\d{8})\.json$/);
      if (!m || m[1] < limite) continue;
      out.push({ orgao, nome: m[1], versao: `${r.id}@${r.last_modified ?? r.metadata_modified ?? ''}#${FORMATO_REGISTRO}`, url: r.url });
    }
  }
  return out;
}

/** Idade (dias) a partir da qual as bases atualizadas à mão merecem aviso. */
export const DIAS_AVISO = { sumulas: 90, jurisprudencia: 45 } as const;

/** Avisos sobre as bases do STJ que dependem do administrador (súmulas e jurisprudência). */
export function avisosDasBases(em: { sumulas: string; jurisprudencia?: string }, agora = Date.now()): string[] {
  const dias = (iso: string) => Math.floor((agora - Date.parse(iso)) / 86_400_000);
  const out: string[] = [];
  if (!em.jurisprudencia) out.push('A base de jurisprudência do STJ ainda não foi carregada.');
  else if (dias(em.jurisprudencia) > DIAS_AVISO.jurisprudencia) out.push(`A base de jurisprudência do STJ foi atualizada há ${dias(em.jurisprudencia)} dias.`);
  if (dias(em.sumulas) > DIAS_AVISO.sumulas) out.push(`A base de súmulas do STJ é de ${dias(em.sumulas)} dias atrás.`);
  return out;
}

export interface SituacaoJuris {
  disponivel: boolean;
  em?: string;
  arquivos: number;
  acordaos: number;
  meses: number;
  maisRecente?: string;
  atualizando: boolean;
}

export async function situacaoJurisprudencia(): Promise<SituacaoJuris> {
  const b = await indiceJuris();
  const nomes = b?.indice.entradas.map((e) => e.nome).sort() ?? [];
  return {
    disponivel: Boolean(b),
    em: b?.em,
    arquivos: nomes.length,
    acordaos: b?.indice.total ?? 0,
    meses: new Set(nomes.map((n) => n.slice(0, 6))).size,
    maisRecente: nomes[nomes.length - 1],
    atualizando,
  };
}

export interface ResultadoAtualizacaoJuris {
  processados: number;
  pendentes: number;
  falhas: string[];
  situacao: SituacaoJuris;
}

/**
 * Baixa e processa os arquivos que faltam (os mais recentes primeiro), até `maxArquivos` ou `tempoMs`; o restante fica
 * para a próxima chamada. Grava o índice ao fim (uma escrita só).
 */
export async function atualizarJurisprudencia(
  o: { maxArquivos?: number; tempoMs?: number; aviso?: (m: string) => void } = {},
): Promise<ResultadoAtualizacaoJuris> {
  if (!store) throw new Error('Armazenamento não configurado.');
  if (atualizando) throw new Error('Já há uma atualização da base de jurisprudência em andamento.');
  atualizando = true;
  const inicio = Date.now();
  const { maxArquivos = 6, tempoMs = 150_000, aviso = () => {} } = o;
  const falhas: string[] = [];
  let processados = 0;
  let restantes = 0;
  try {
    aviso('Consultando a lista de arquivos no portal de dados abertos do STJ…');
    const recursos = await listarRecursos();
    const gravado = (await lerIndiceGravado()) ?? { em: '', entradas: [] };
    const versoes = new Map(gravado.entradas.map((e) => [`${e.orgao}/${e.nome}`, e.versao]));
    const pendentes = recursos.filter((r) => versoes.get(`${r.orgao}/${r.nome}`) !== r.versao).sort((a, b) => (a.nome < b.nome ? 1 : a.nome > b.nome ? -1 : 0));
    const entradas = new Map(gravado.entradas.map((e) => [`${e.orgao}/${e.nome}`, e]));
    for (const r of pendentes) {
      if (processados >= maxArquivos || Date.now() - inicio > tempoMs) break;
      aviso(`Processando ${r.orgao} ${r.nome.slice(4, 6)}/${r.nome.slice(0, 4)} (${processados + 1} de ${Math.min(maxArquivos, pendentes.length)})…`);
      try {
        const espelhos = await obterJson<Array<Record<string, unknown>>>(r.url, 180_000);
        const registros = (Array.isArray(espelhos) ? espelhos : []).map(registroDoEspelho).filter((x): x is RegistroAcordao => x !== null);
        const arquivo: ArquivoJurisprudencia = { orgao: r.orgao, nome: r.nome, registros };
        await store.arquivos.gravar(arqBlob(r.orgao, r.nome), gzipSync(JSON.stringify(arquivo)), new Date().toISOString());
        entradas.set(`${r.orgao}/${r.nome}`, entradaDoArquivo(arquivo, r.versao));
        cacheArquivos.delete(`${r.orgao}/${r.nome}`);
        processados++;
      } catch (e) {
        falhas.push(`${r.orgao} ${r.nome}: ${(e as Error).message.slice(0, 200)}`);
      }
    }
    // fora do período mantido: sai do índice
    const limite = limiteMeses();
    const novas = [...entradas.values()].filter((e) => e.nome >= limite);
    if (processados || novas.length !== gravado.entradas.length) {
      const em = new Date().toISOString();
      await store.arquivos.gravar(ARQ_INDICE, gzipSync(JSON.stringify({ em, entradas: novas } satisfies IndiceGravado)), em);
      atual = { indice: montarIndice(novas), em, lidoEm: Date.now() };
    }
    console.log(JSON.stringify({ severity: 'INFO', evento: 'juris_stj_atualizada', processados, falhas: falhas.length }));
    restantes = Math.max(0, pendentes.length - processados);
  } finally {
    atualizando = false;
  }
  return { processados, pendentes: restantes, falhas, situacao: await situacaoJurisprudencia() };
}
