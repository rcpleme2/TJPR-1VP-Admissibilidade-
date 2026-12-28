/**
 * Fontes oficiais confirmadas recentemente pelo verificador (súmulas, temas, dispositivos legais), reaproveitadas nas
 * análises seguintes: entram no prompt do analista como fonte pré-carregada e, se ele as citar com a mesma URL e o mesmo
 * trecho, o código as confirma sem nova consulta à web. Valem por 90 dias (depois disso, voltam a ser pesquisadas, para
 * pegar súmula cancelada ou tese revisada). Ficam no armazenamento do sistema (Firestore em produção).
 */
import { dominioOficial, type Afirmacao } from '../shared/agente';
import { normalizar } from '../shared/agenteChecagens';
import { sanitizeUntrustedInput } from './sanitize';
import type { Store } from './store/types';

export interface FonteConfirmada {
  url: string;
  trecho: string;
  texto: string;
  categoria?: string;
  confirmadaEm: string;
}

const ARQUIVO = 'fontes-confirmadas-v2.json';
const VALIDADE_DIAS = 90;
const MAXIMO = 600;

let store: Store | null = null;
let cache: FonteConfirmada[] | null = null;

export function configurarFontesConfirmadas(s: Store) {
  store = s;
  cache = null;
}

const valida = (f: FonteConfirmada, agora = Date.now()) => agora - Date.parse(f.confirmadaEm) < VALIDADE_DIAS * 86_400_000;
const chave = (url: string, trecho: string) => `${url.trim()}|${normalizar(trecho)}`;

export async function fontesConfirmadas(): Promise<FonteConfirmada[]> {
  if (cache) return cache.filter((f) => valida(f));
  try {
    const g = await store?.arquivos.ler(ARQUIVO);
    cache = g ? (JSON.parse(g.dados.toString('utf8')) as FonteConfirmada[]) : [];
  } catch {
    cache = [];
  }
  return cache.filter((f) => valida(f));
}

/** Guarda as afirmações web que o verificador confirmou nesta análise. */
export async function registrarFontesConfirmadas(afs: Afirmacao[]): Promise<void> {
  const novas = afs.filter((a) => a.tipo_origem === 'WEB_OFICIAL' && a.web?.url && dominioOficial(a.web.url) && a.web.trecho_literal);
  if (!novas.length) return;
  const atuais = await fontesConfirmadas();
  const mapa = new Map(atuais.map((f) => [chave(f.url, f.trecho), f]));
  const agora = new Date().toISOString();
  const limpo = (s: string) => sanitizeUntrustedInput(s).sanitized.replace(/\s+/g, ' ').trim();
  for (const a of novas) {
    mapa.set(chave(a.web!.url!, a.web!.trecho_literal!), { url: a.web!.url!.replace(/\s/g, ''), trecho: limpo(a.web!.trecho_literal!), texto: limpo(a.texto).slice(0, 500), categoria: a.categoria ?? undefined, confirmadaEm: agora });
  }
  cache = [...mapa.values()].sort((x, y) => y.confirmadaEm.localeCompare(x.confirmadaEm)).slice(0, MAXIMO);
  await store?.arquivos.gravar(ARQUIVO, Buffer.from(JSON.stringify(cache)), agora).catch(() => {});
}

/** Súmulas, temas e artigos citados num texto ("sumula 7", "tema 466", "art. 1.030"), para escolher as fontes relevantes. */
export function referencias(texto: string): Set<string> {
  const t = normalizar(texto).normalize('NFD').replace(/\p{M}/gu, '');
  const out = new Set<string>();
  for (const m of t.matchAll(/sumula\s+(?:vinculante\s+)?(?:n[º°o.]?\s*)?(\d+)/g)) out.add(`sumula ${m[1]}`);
  for (const m of t.matchAll(/tema\s+(?:repetitivo\s+)?(?:n[º°o.]?\s*)?(\d[\d.]*)/g)) out.add(`tema ${m[1].replace(/\./g, '')}`);
  for (const m of t.matchAll(/\bart(?:igo)?s?\.?\s*(\d[\d.]*)/g)) out.add(`art ${m[1].replace(/\./g, '')}`);
  return out;
}

/** Fontes confirmadas que tratam do que aparece nos autos (e as do art. 1.030 do CPC, presentes em toda decisão). */
export function fontesRelevantes(todas: FonteConfirmada[], textoAutos: string, limite = 40): FonteConfirmada[] {
  const refs = referencias(textoAutos);
  refs.add('art 1030');
  return todas.filter((f) => [...referencias(`${f.texto} ${f.trecho}`)].some((r) => refs.has(r))).slice(0, limite);
}

/** A afirmação cita uma fonte confirmada (mesma URL e mesmo trecho)? */
export function confirmadaAntes(todas: FonteConfirmada[], url: string, trecho: string): FonteConfirmada | undefined {
  const k = chave(url, trecho);
  return todas.find((f) => chave(f.url, f.trecho) === k);
}
