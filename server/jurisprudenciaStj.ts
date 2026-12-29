/**
 * Base de jurisprudência do STJ (espelhos de acórdãos dos dados abertos), para a conclusão sobre a Súmula 83/STJ.
 *
 * Atualização pelo administrador (Configurações): o servidor lista os arquivos mensais de cada órgão no portal de dados
 * abertos, baixa os que faltam (mais recentes primeiro), guarda de cada um só os acórdãos que citam dispositivos de
 * mérito (registro compacto) e um índice "dispositivo → acórdãos" e "palavra da verbetação → acórdãos". Fica tudo no armazenamento do sistema (Firestore em
 * produção): o índice (poucos MB) vai para a memória; as ementas são lidas só quando uma questão as pede.
 *
 * STJ_JURIS_MESES: quantos meses manter (padrão 24). STJ_JURIS_URL: endereço do portal (testes).
 */
import { baixarOficial } from './baixarOficial';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  acordaoDoRegistro,
  candidatosPorDispositivos,
  candidatosPorQuestao,
  chaveGenerica,
  chavesDoTexto,
  desempacotar,
  entradaDoArquivo,
  escolherAcordaos,
  FORMATO_REGISTRO,
  montarIndice,
  notaPelaEmenta,
  ORGAOS_JURIS,
  pesosDaConsulta,
  registroDoEspelho,
  ressalvaDaEmenta,
  semRepetidas,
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
const MAX_CACHE = 16;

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
  /** Questão jurídica em palavras: título, argumento, termos de pesquisa da triagem, tipo de processo. */
  texto: string;
}

/** Parte mínima da questão que a ementa precisa cobrir, se não houver artigo em comum. */
const COBERTURA_MINIMA = 0.2;

/** Registros de várias referências, lendo ao mesmo tempo os arquivos de que se precisa. */
async function lerRegistros(indice: IndiceJuris, refs: number[]): Promise<Map<number, { registro: RegistroAcordao; orgao: string }>> {
  const arquivos = [...new Set(refs.map((r) => desempacotar(r)[0]))];
  const lidos = new Map(await Promise.all(arquivos.map(async (a) => [a, await registrosDoArquivo(indice.entradas[a].orgao, indice.entradas[a].nome)] as const)));
  const out = new Map<number, { registro: RegistroAcordao; orgao: string }>();
  for (const r of refs) {
    const [a, i] = desempacotar(r);
    const registro = lidos.get(a)?.[i];
    if (registro) out.set(r, { registro, orgao: indice.entradas[a].orgao });
  }
  return out;
}

/** Acórdãos da base com os números de processo indicados (os citados nas peças). */
export async function acordaosPorProcesso(numeros: string[], limite = 8): Promise<{ porTexto: boolean; achados: Map<string, AcordaoEncontrado> }> {
  const base = await indiceJuris();
  const achados = new Map<string, AcordaoEncontrado>();
  if (!base) return { porTexto: false, achados };
  const refs = [...new Set(numeros)].flatMap((n) => (base.indice.porProcesso.has(n) ? [[n, base.indice.porProcesso.get(n)!] as const] : [])).slice(0, limite);
  const regs = await lerRegistros(base.indice, refs.map((x) => x[1]));
  for (const [n, r] of refs) if (regs.has(r)) achados.set(n, acordaoDoRegistro(regs.get(r)!.registro, regs.get(r)!.orgao, []));
  return { porTexto: base.indice.semTexto === 0, achados };
}

export interface BuscaJuris {
  em: string;
  porQuestao: Record<string, AcordaoEncontrado[]>;
  /** Artigos usados em cada questão (chaves). */
  artigos: Record<string, string[]>;
  /** Todos os arquivos têm o índice por palavras. */
  porTexto: boolean;
  /** Período dos arquivos (aaaa-mm). */
  desde: string;
  ate: string;
  acordaos: number;
}

/**
 * Para cada questão, até `limite` acórdãos do STJ sobre a mesma questão jurídica: pelas palavras da verbetação somadas aos
 * artigos em comum, e reordenados pela ementa inteira. Questão sem artigo de mérito (arts. 489 e 1.022) busca-se pelo texto.
 */
export async function buscarJurisprudencia(questoes: QuestaoJuris[], limite = 6): Promise<BuscaJuris | null> {
  const base = await indiceJuris();
  if (!base) return null;
  const { indice } = base;
  const porQuestao: Record<string, AcordaoEncontrado[]> = {};
  const artigos: Record<string, string[]> = {};
  for (const q of questoes) {
    const chaves = chavesDoTexto(q.dispositivos).filter((k) => !chaveGenerica(k));
    artigos[q.numero] = chaves;
    const pesos = pesosDaConsulta(indice, q.texto);
    if (!chaves.length && !pesos.size) continue;
    const candidatos = candidatosPorQuestao(indice, chaves, pesos);
    const regs = await lerRegistros(indice, candidatos.map((c) => c.ref));
    const pontuados = candidatos
      .flatMap(({ ref, nota }) => {
        const x = regs.get(ref);
        if (!x) return [];
        const n = notaPelaEmenta(x.registro[4], pesos, nota, candidatos[0]!.nota);
        const artigoComum = x.registro[5].some((k) => chaves.includes(k));
        if (!artigoComum && n.cobertura < COBERTURA_MINIMA) return [];
        // com ressalva (não decidiu o mérito), só vem antes dos demais se for mais parecido
        const ressalva = ressalvaDaEmenta(x.registro[4]);
        return [{ ...x, ressalva, nota: n.nota - (ressalva ? 0.1 : 0) }];
      })
      .sort((a, b) => b.nota - a.nota || (a.registro[3] < b.registro[3] ? 1 : -1));
    const achados = semRepetidas(pontuados, (x) => x.registro[4])
      .slice(0, limite)
      .map((x) => acordaoDoRegistro(x.registro, x.orgao, chaves, x.ressalva));
    if (achados.length) porQuestao[q.numero] = achados;
  }
  const nomes = indice.entradas.map((e) => e.nome).sort();
  const mes = (n = '') => `${n.slice(0, 4)}-${n.slice(4, 6)}`;
  return { em: base.em, porQuestao, artigos, porTexto: indice.semTexto === 0, desde: mes(nomes[0]), ate: mes(nomes.at(-1)), acordaos: indice.total };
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
  const r = await baixarOficial(url, ms, 'application/json', 150 * 1024 * 1024);
  if (!r.ok) throw new Error(`O portal de dados abertos do STJ respondeu HTTP ${r.status}.`);
  return JSON.parse(r.dados.toString('utf8')) as T;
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
  /** Arquivos ainda sem o índice por palavras: até a próxima atualização, a pesquisa da questão usa só os artigos neles. */
  semTexto: number;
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
    semTexto: b?.indice.semTexto ?? 0,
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
    // arquivos guardados antes da pesquisa por palavras: o índice sai do que já está guardado, sem baixar de novo
    const antigos = [...entradas.values()].filter((e) => !e.termos && e.nome >= limite);
    let indexados = 0;
    if (antigos.length) aviso(`Montando o índice por palavras (${antigos.length} arquivos)…`);
    for (let i = 0; i < antigos.length && (!indexados || Date.now() - inicio < tempoMs); i += 8) {
      await Promise.all(
        antigos.slice(i, i + 8).map(async (e) => {
          const g = await store!.arquivos.ler(arqBlob(e.orgao, e.nome));
          if (!g) return;
          entradas.set(`${e.orgao}/${e.nome}`, entradaDoArquivo(JSON.parse(gunzipSync(g.dados).toString('utf8')) as ArquivoJurisprudencia, e.versao));
          indexados++;
        }),
      );
    }
    const novas = [...entradas.values()].filter((e) => e.nome >= limite);
    if (processados || indexados || novas.length !== gravado.entradas.length) {
      const em = new Date().toISOString();
      await store.arquivos.gravar(ARQ_INDICE, gzipSync(JSON.stringify({ em, entradas: novas } satisfies IndiceGravado)), em);
      atual = { indice: montarIndice(novas), em, lidoEm: Date.now() };
    }
    console.log(JSON.stringify({ severity: 'INFO', evento: 'juris_stj_atualizada', processados, falhas: falhas.length }));
    restantes = Math.max(0, pendentes.length - processados) + antigos.length - indexados;
    processados += indexados;
  } finally {
    atualizando = false;
  }
  return { processados, pendentes: restantes, falhas, situacao: await situacaoJurisprudencia() };
}
