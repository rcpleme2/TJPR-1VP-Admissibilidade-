/**
 * Mapa dos nomes de cada exame (marca ↔ dado real), guardado só neste navegador (IndexedDB) e à parte das peças: não
 * expira nem sai com "Apagar daqui", senão a minuta perderia os nomes. É apagado com o registro.
 */
import { mascararRegistro, nosTextos, criarVolta, restaurarRegistro } from '../../shared/anonimizacao';
import { ehAssistente, type Caso, type EntradaHistorico, type RegistroDados } from '../../shared/registro';
import { mapaVazio, type MapaExame } from './envioAnonimo';

const BANCO = 'tjpr1vp-nomes';
const LOJA = 'exames';

interface Guardado {
  chave: string;
  usuario: string;
  casoId?: string;
  em: number;
  mapa: MapaExame;
}

let usuario = '';
const memoria = new Map<string, Guardado>();
/** Exames cujo mapa pertence a outro registro que não o aberto: os nomes não são postos de volta. */
const bloqueados = new Set<string>();
let falhou = false;

/** Cada pessoa só usa os mapas dos exames que ela mesma processou neste navegador. */
export function definirUsuarioDosMapas(id: string | undefined) {
  if ((id ?? '') === usuario) return;
  usuario = id ?? '';
  memoria.clear();
  bloqueados.clear();
}
/** O navegador não conseguiu guardar algum mapa: os nomes somem quando a página fechar. */
export const mapasNaoGuardados = () => falhou;

async function comLoja<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => void r.result.createObjectStore(LOJA, { keyPath: 'chave' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(LOJA, modo);
      const r = fn(t.objectStore(LOJA));
      t.oncomplete = () => resolve(r.result as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

const chaveDe = (exame: string) => `${usuario}:${exame}`;
/** Mapa já carregado (sem esperar o banco do navegador). */
export const mapaCarregado = (exame: string): MapaExame | undefined => (bloqueados.has(chaveDe(exame)) ? undefined : memoria.get(chaveDe(exame))?.mapa);

export async function lerMapa(exame: string): Promise<MapaExame | undefined> {
  const k = chaveDe(exame);
  if (!memoria.has(k)) {
    const g = await comLoja<Guardado | undefined>('readonly', (s) => s.get(k)).catch(() => undefined);
    if (g && !memoria.has(k)) memoria.set(k, g);
  }
  return bloqueados.has(k) ? undefined : memoria.get(k)?.mapa;
}

export async function salvarMapa(exame: string, mapa: MapaExame, casoId?: string): Promise<void> {
  const k = chaveDe(exame);
  if (bloqueados.has(k)) return; // não sobrescreve o mapa de outro registro
  const g: Guardado = { chave: k, usuario, casoId: casoId ?? memoria.get(k)?.casoId, em: Date.now(), mapa };
  memoria.set(k, g);
  try {
    await comLoja('readwrite', (s) => s.put(g));
    falhou = false;
    // sem isto, o navegador pode apagar os dados quando faltar espaço
    void navigator.storage?.persist?.().catch(() => false);
  } catch {
    falhou = true;
  }
}

/**
 * Guarda o mapa depois da resposta da IA (que pode ter trazido nomes de peça sem texto), sem perder o que a gravação
 * automática acrescentou enquanto o pedido corria.
 */
export async function juntarMapa(exame: string, mapa: MapaExame): Promise<void> {
  const atual = (await lerMapa(exame))?.entradas ?? [];
  const por = new Map(atual.map((e) => [e.marca, e]));
  const marcas = new Set(mapa.entradas.map((e) => e.marca));
  const entradas = mapa.entradas.map((e) => ({ ...e, variantes: por.get(e.marca)?.variantes ?? e.variantes }));
  await salvarMapa(exame, { ...mapa, entradas: [...entradas, ...atual.filter((e) => !marcas.has(e.marca))] });
}

export async function apagarMapasDoCaso(casoId: string): Promise<void> {
  for (const g of await doCaso(casoId)) {
    memoria.delete(g.chave);
    await comLoja('readwrite', (s) => s.delete(g.chave)).catch(() => undefined);
  }
}
async function doCaso(casoId: string): Promise<Guardado[]> {
  const gravados = await comLoja<Guardado[]>('readonly', (s) => s.getAll()).catch(() => []);
  const todos = new Map([...gravados.map((g) => [g.chave, g] as const), ...memoria]);
  return [...todos.values()].filter((g) => g.casoId === casoId && g.usuario === usuario).sort((a, b) => b.em - a.em);
}

// --- Fronteira com o servidor (usada por src/lib/nuvem) -----------------------------------------------------

/** O que vai ao servidor: com marcas, se o exame foi anonimizado; senão (registros antigos, lote), como está. */
export async function paraServidor(dados: RegistroDados, casoId?: string): Promise<RegistroDados> {
  if (!ehAssistente(dados) || !dados.anonimizacao) return dados;
  const exame = dados.meta.geradoEm;
  const mapa = (await lerMapa(exame)) ?? mapaVazio();
  const { registro, entradas } = mascararRegistro(dados, mapa);
  // sem dado novo não há o que guardar: evita criar um mapa vazio em outro computador
  if (JSON.stringify(entradas) !== JSON.stringify(mapa.entradas) || (casoId && memoria.get(chaveDe(exame))?.casoId !== casoId && entradas.length)) await salvarMapa(exame, { ...mapa, entradas }, casoId);
  return registro;
}

export async function daNuvem<T extends RegistroDados>(dados: T): Promise<T> {
  if (!ehAssistente(dados) || !dados.anonimizacao) return dados;
  const mapa = await lerMapa(dados.meta.geradoEm);
  return mapa ? restaurarRegistro(dados, mapa.entradas) : dados;
}

export async function casoDaNuvem(c: Caso): Promise<Caso> {
  // o exame é identificado por um campo do próprio registro: o mapa só vale para o registro a que foi ligado
  if (ehAssistente(c.dados) && c.dados.anonimizacao) {
    const k = chaveDe(c.dados.meta.geradoEm);
    bloqueados.delete(k);
    await lerMapa(c.dados.meta.geradoEm);
    const ligado = memoria.get(k)?.casoId;
    if (ligado && ligado !== c.id) bloqueados.add(k);
  }
  const dados = await daNuvem(c.dados);
  // o mapa nasce antes do registro: aqui ele passa a saber de qual registro é
  if (ehAssistente(dados) && dados.anonimizacao) {
    const g = memoria.get(chaveDe(dados.meta.geradoEm));
    if (g && g.casoId !== c.id) await salvarMapa(dados.meta.geradoEm, g.mapa, c.id);
  }
  return { ...c, dados };
}

export async function historicoDaNuvem(casoId: string, h: EntradaHistorico[]): Promise<EntradaHistorico[]> {
  const g = (await doCaso(casoId))[0];
  if (!g) return h;
  const volta = criarVolta(g.mapa.entradas);
  return h.map((x) => (x.alteracoes ? { ...x, alteracoes: nosTextos(x.alteracoes, volta) } : x));
}
