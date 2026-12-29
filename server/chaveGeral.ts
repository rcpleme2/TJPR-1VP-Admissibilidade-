/**
 * Chave geral do sistema: chaves de API cadastradas pelo administrador no painel, usadas por quem não informa a própria.
 *
 * Segurança:
 *  - a chave chega ao servidor uma única vez (HTTPS, rota só de administrador) e é guardada cifrada (AES-256-GCM),
 *    com a chave mestra CHAVE_MESTRA (Secret Manager; sem ela, derivada de SESSION_SECRET). Para trocar a mestra sem
 *    perder as chaves, informe a antiga em CHAVE_MESTRA_ANTERIOR: ao serem lidas, elas são cifradas de novo com a atual;
 *  - nunca volta ao navegador nem vai para os logs: o painel mostra só os 4 últimos caracteres;
 *  - as chaves do ambiente (GEMINI_API_KEY etc.) continuam valendo como chave geral quando não há chave no painel.
 *
 * Limites (em US$, por mês civil, UTC): geral (soma de todos) e individual (cada usuário). Antes de cada pedido feito
 * com a chave geral, reserva-se um valor; ao fim, a reserva é trocada pelo custo medido das respostas (server/medidor).
 * O limite é conferido antes de começar: um pedido em curso pode ultrapassá-lo pelo próprio custo.
 * Quem usa a própria chave não consome os limites.
 */
import crypto from 'node:crypto';
import { z } from 'zod';
import { PROVEDORES, type Provedor } from '../shared/schema';
import { NIVEIS, type Nivel } from '../shared/modelos';
import { chaveDoServidor, IS_PROD } from './config';
import type { Store } from './store';

const DOC_CONFIG = 'chave-geral';
const docUso = (mes: string) => `uso-chave-geral-${mes}`;
/** Gasto com as chaves dos próprios usuários: só informa o administrador, sem limites. */
const docUsoProprio = (mes: string) => `uso-chave-propria-${mes}`;
export const mesAtual = (d = new Date()) => d.toISOString().slice(0, 7);
/** Reserva por pedido (US$): o que se presume que um pedido pode custar, até a medição real. */
export const RESERVA_USD = Number(process.env.CHAVE_GERAL_RESERVA_USD) || 0.5;
/** Pedidos simultâneos de uma pessoa com a chave geral. */
const MAX_EM_CURSO = 6;
/** Reservas mais antigas que isto são descartadas (ex.: o servidor caiu no meio de um exame). */
const RESERVA_VALIDADE_MS = 2 * 3600_000;
const CACHE_MS = 15_000;

// --- cifragem ----------------------------------------------------------------------------------------------------

let mestraEfemera: string | undefined;
const longa = (v: string | undefined) => (v && v.length >= 32 ? v : undefined);
/** Há chave mestra própria? Sem ela, trocar o SESSION_SECRET inutiliza as chaves gerais. */
export const temMestraPropria = () => Boolean(longa(process.env.CHAVE_MESTRA));
const derivar = (base: string) => Buffer.from(crypto.hkdfSync('sha256', base, 'admissibilidade-1vp', 'chave-geral-v1', 32));
/** A mestra atual (que cifra) e, depois dela, as que ainda servem para abrir chaves antigas. */
function mestras(): Buffer[] {
  const atual = longa(process.env.CHAVE_MESTRA) ?? longa(process.env.SESSION_SECRET);
  if (!atual && IS_PROD) throw new Error('CHAVE_MESTRA (ou SESSION_SECRET), com ao menos 32 caracteres, é obrigatória em produção.');
  const antigas = [longa(process.env.CHAVE_MESTRA_ANTERIOR), longa(process.env.SESSION_SECRET)];
  return [...new Set([atual ?? (mestraEfemera ??= crypto.randomBytes(32).toString('hex')), ...antigas])].filter((x): x is string => Boolean(x)).map(derivar);
}

/** Cifra a chave de API; o fornecedor entra como dado autenticado (a cifra de uma não serve para outro). */
export function cifrar(texto: string, provedor: Provedor): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', mestras()[0], iv);
  c.setAAD(Buffer.from(provedor));
  const ct = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

function abrir(cifra: string, provedor: Provedor, mestra: Buffer): string | null {
  try {
    const [v, iv, tag, ct] = cifra.split('.');
    if (v !== 'v1' || !iv || !tag || !ct) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', mestra, Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(provedor));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A chave em claro e se foi preciso usar uma mestra antiga (a cifra deve ser refeita). */
function decifrarComOrigem(cifra: string, provedor: Provedor): { texto: string; antiga: boolean } | null {
  const todas = mestras();
  for (let i = 0; i < todas.length; i++) {
    const texto = abrir(cifra, provedor, todas[i]);
    if (texto !== null) return { texto, antiga: i > 0 };
  }
  return null;
}
export const decifrar = (cifra: string, provedor: Provedor): string | null => decifrarComOrigem(cifra, provedor)?.texto ?? null;

// --- configuração ------------------------------------------------------------------------------------------------

const ChaveCifradaSchema = z.object({ cifra: z.string(), final: z.string(), em: z.string(), por: z.string() });
const ConfigSchema = z.object({
  habilitada: z.boolean().default(true),
  limiteGeralUsd: z.number().nonnegative().nullable().default(null),
  limiteIndividualUsd: z.number().nonnegative().nullable().default(null),
  niveisPermitidos: z.array(z.enum(NIVEIS)).default([...NIVEIS]),
  chaves: z.partialRecord(z.enum(PROVEDORES), ChaveCifradaSchema).default({}),
  atualizadoEm: z.string().optional(),
  atualizadoPor: z.string().optional(),
});
export type ConfigChaveGeral = z.infer<typeof ConfigSchema>;

/** Alteração feita pelo administrador. Chave: texto = cadastrar/trocar; null = remover. */
export const AlteracaoChaveGeralSchema = z.object({
  habilitada: z.boolean().optional(),
  limiteGeralUsd: z.number().nonnegative().max(1_000_000).nullable().optional(),
  limiteIndividualUsd: z.number().nonnegative().max(1_000_000).nullable().optional(),
  niveisPermitidos: z.array(z.enum(NIVEIS)).min(1, 'Mantenha ao menos um nível de modelo permitido.').optional(),
  /** Zera o consumo do mês, só quando o registro não pode ser lido. */
  zerarConsumoIlegivel: z.boolean().optional(),
  chaves: z
    .partialRecord(
      z.enum(PROVEDORES),
      z
        .string()
        .trim()
        .min(8, 'Chave de API em formato inválido.')
        .max(400, 'Chave de API em formato inválido.')
        .regex(/^\S+$/, 'Chave de API em formato inválido.')
        .nullable(),
    )
    .optional(),
});
export type AlteracaoChaveGeral = z.infer<typeof AlteracaoChaveGeralSchema>;

// --- consumo ----------------------------------------------------------------------------------------------------

const UsoSchema = z.object({
  total: z.number().default(0),
  porUsuario: z.record(z.string(), z.object({ usd: z.number(), pedidos: z.number() })).default({}),
  reservas: z.record(z.string(), z.object({ usuario: z.string(), usd: z.number(), em: z.string() })).default({}),
});
type UsoMes = z.infer<typeof UsoSchema>;

/** null = o registro existe e não pôde ser lido: nunca presumir consumo zero (os limites deixariam de valer). */
const lerUso = (v: unknown): UsoMes | null => {
  const r = UsoSchema.safeParse(v ?? {});
  if (!r.success) avisar('chave_geral_consumo_ilegivel');
  return r.success ? r.data : null;
};
const avisar = (evento: string) => console.log(JSON.stringify({ severity: 'ERROR', evento }));
const USO_VAZIO: UsoMes = { total: 0, porUsuario: {}, reservas: {} };
const semVencidas = (u: UsoMes, agora: number): UsoMes => ({
  ...u,
  reservas: Object.fromEntries(Object.entries(u.reservas).filter(([, r]) => agora - Date.parse(r.em) < RESERVA_VALIDADE_MS)),
});
const reservado = (u: UsoMes, usuario?: string) => Object.values(u.reservas).reduce((s, r) => s + (!usuario || r.usuario === usuario ? r.usd : 0), 0);
const arred = (n: number) => Math.round(n * 1e6) / 1e6;

export interface Reserva {
  id: string;
  mes: string;
  usuario: string;
}

export interface SituacaoChaveGeral {
  habilitada: boolean;
  provedores: Provedor[];
  niveisPermitidos: Nivel[];
  mes: string;
  limiteGeralUsd: number | null;
  limiteIndividualUsd: number | null;
  usadoGeralUsd: number;
  usadoMeuUsd: number;
  /** Em curso (pedidos ainda não concluídos). */
  reservadoGeralUsd: number;
  restanteGeralUsd: number | null;
  restanteMeuUsd: number | null;
  /** O registro de consumo não pôde ser lido: a chave geral fica parada até o administrador zerar o mês. */
  consumoIlegivel?: boolean;
}

export function criarChaveGeral(store: Store) {
  let cache: { cfg: ConfigChaveGeral; ate: number } | null = null;

  const lerConfig = (v: unknown): ConfigChaveGeral => {
    const r = ConfigSchema.safeParse(v ?? {});
    if (r.success) return r.data;
    // aproveita o que está legível, mas desligada: sem os limites, a chave geral não pode ser usada
    avisar('chave_geral_config_ilegivel');
    const bruto = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
    const legiveis = Object.entries(ConfigSchema.shape).flatMap(([k, s]) => (s.safeParse(bruto[k]).success ? [[k, bruto[k]]] : []));
    return { ...ConfigSchema.parse(Object.fromEntries(legiveis)), habilitada: false };
  };

  async function config(): Promise<ConfigChaveGeral> {
    if (cache && cache.ate > Date.now()) return cache.cfg;
    const cfg = lerConfig(await store.sistema.ler(DOC_CONFIG));
    cache = { cfg, ate: Date.now() + CACHE_MS };
    if (PROVEDORES.some((p) => cfg.chaves[p] && decifrarComOrigem(cfg.chaves[p]!.cifra, p)?.antiga)) await recifrar();
    return cfg;
  }

  /** Chaves ainda cifradas com a mestra antiga passam para a atual. Se falhar, continuam abrindo com a antiga. */
  async function recifrar(): Promise<void> {
    await store.sistema
      .alterar(DOC_CONFIG, (atual) => {
        const cfg = lerConfig(atual);
        for (const p of PROVEDORES) {
          const c = cfg.chaves[p];
          const d = c && decifrarComOrigem(c.cifra, p);
          if (c && d?.antiga) cfg.chaves[p] = { ...c, cifra: cifrar(d.texto, p) };
        }
        return { valor: cfg, resultado: undefined };
      })
      .catch(() => avisar('chave_geral_recifragem_falhou'));
  }

  /** A chave geral do fornecedor (painel, ou ambiente), se habilitada. */
  async function chave(p: Provedor): Promise<string | undefined> {
    const cfg = await config();
    if (!cfg.habilitada) return undefined;
    const c = cfg.chaves[p];
    return (c ? decifrar(c.cifra, p) : null) ?? chaveDoServidor(p);
  }

  async function provedores(): Promise<Provedor[]> {
    const out: Provedor[] = [];
    for (const p of PROVEDORES) if (await chave(p)) out.push(p);
    return out;
  }

  async function niveisPermitidos(): Promise<Nivel[]> {
    return (await config()).niveisPermitidos;
  }

  /** Reserva o valor de um pedido; recusa se o limite geral ou o do usuário já foi atingido. */
  async function reservar(usuario: string, agora = Date.now(), previstoUsd = RESERVA_USD): Promise<{ ok: true; reserva: Reserva } | { ok: false; erro: string }> {
    const cfg = await config();
    const mes = mesAtual(new Date(agora));
    const id = crypto.randomUUID();
    type R = { ok: true; reserva: Reserva } | { ok: false; erro: string };
    return store.sistema.alterar<R>(docUso(mes), (atual) => {
      const lido = lerUso(atual);
      if (!lido) return { resultado: { ok: false as const, erro: 'O consumo da chave geral deste mês não pôde ser lido, e por isso ela está parada. Avise o administrador ou use a sua própria chave de API.' } };
      const u = semVencidas(lido, agora);
      const geral = u.total + reservado(u);
      const meu = (u.porUsuario[usuario]?.usd ?? 0) + reservado(u, usuario);
      if (cfg.limiteGeralUsd !== null && geral >= cfg.limiteGeralUsd) {
        return { resultado: { ok: false as const, erro: `O limite mensal da chave geral (US$ ${cfg.limiteGeralUsd.toFixed(2)}) foi atingido. Use a sua própria chave de API nas configurações ou fale com o administrador.` } };
      }
      if (cfg.limiteIndividualUsd !== null && meu >= cfg.limiteIndividualUsd) {
        return { resultado: { ok: false as const, erro: `Você atingiu o seu limite mensal de uso da chave geral (US$ ${cfg.limiteIndividualUsd.toFixed(2)}). Use a sua própria chave de API nas configurações ou fale com o administrador.` } };
      }
      // um pedido sozinho pode passar do limite pelo próprio custo; vários ao mesmo tempo, não
      const emCurso = Object.values(u.reservas).filter((x) => x.usuario === usuario).length;
      const estouraGeral = cfg.limiteGeralUsd !== null && reservado(u) > 0 && geral + previstoUsd > cfg.limiteGeralUsd;
      const estouraMeu = cfg.limiteIndividualUsd !== null && emCurso > 0 && meu + previstoUsd > cfg.limiteIndividualUsd;
      if (emCurso >= MAX_EM_CURSO || estouraGeral || estouraMeu) {
        return { resultado: { ok: false as const, erro: 'Há pedidos demais em andamento para o limite da chave geral. Aguarde a conclusão de algum e tente de novo.' } };
      }
      u.reservas[id] = { usuario, usd: previstoUsd, em: new Date(agora).toISOString() };
      return { valor: u, resultado: { ok: true as const, reserva: { id, mes, usuario } } };
    });
  }

  /**
   * Acerta o consumo de um mês por uma diferença (positiva ou negativa), sem contar novo pedido: usado quando um lote
   * retomado traz o custo real no lugar do valor provisório lançado quando a página fechou.
   */
  async function ajustar(usuario: string, mes: string, delta: number): Promise<void> {
    if (!Number.isFinite(delta) || delta === 0) return;
    await store.sistema.alterar(docUso(mes), (atual) => {
      const u = lerUso(atual);
      if (!u) return { resultado: undefined };
      u.total = arred(Math.max(0, u.total + delta));
      const p = u.porUsuario[usuario] ?? { usd: 0, pedidos: 0 };
      u.porUsuario[usuario] = { usd: arred(Math.max(0, p.usd + delta)), pedidos: p.pedidos };
      return { valor: u, resultado: undefined };
    });
  }

  /** Soma ao mês o gasto feito com a chave do próprio usuário. */
  async function somarProprio(usuario: string, usd: number, mes = mesAtual()): Promise<void> {
    if (!Number.isFinite(usd) || usd <= 0) return;
    await store.sistema.alterar(docUsoProprio(mes), (atual) => {
      const u = lerUso(atual);
      if (!u) return { resultado: undefined };
      const p = u.porUsuario[usuario] ?? { usd: 0, pedidos: 0 };
      u.total = arred(u.total + usd);
      u.porUsuario[usuario] = { usd: arred(p.usd + usd), pedidos: p.pedidos + 1 };
      return { valor: u, resultado: undefined };
    });
  }

  /** Gasto do mês de todos os usuários (o administrador incluído), com a chave geral e com a própria. */
  async function gastoDeTodos(usuarios: Array<{ id: string; nome: string }>, mes: string) {
    const [geral, propria] = (await Promise.all([docUso(mes), docUsoProprio(mes)].map((d) => store.sistema.ler(d)))).map(lerUso);
    const nomes = new Map(usuarios.map((u) => [u.id, u.nome]));
    const ids = new Set([...nomes.keys(), ...Object.keys(geral?.porUsuario ?? {}), ...Object.keys(propria?.porUsuario ?? {})]);
    const linhas = [...ids].map((id) => {
      const g = geral?.porUsuario[id];
      const p = propria?.porUsuario[id];
      return { id, nome: nomes.get(id) ?? '(usuário removido)', geralUsd: g?.usd ?? 0, propriaUsd: p?.usd ?? 0, pedidos: (g?.pedidos ?? 0) + (p?.pedidos ?? 0) };
    });
    return {
      mes,
      ilegivel: !geral || !propria,
      geralUsd: arred(geral?.total ?? 0),
      propriaUsd: arred(propria?.total ?? 0),
      usuarios: linhas.sort((a, b) => b.geralUsd + b.propriaUsd - (a.geralUsd + a.propriaUsd) || a.nome.localeCompare(b.nome, 'pt-BR')),
    };
  }

  /** Troca a reserva pelo custo medido. */
  async function liquidar(r: Reserva, usd: number): Promise<void> {
    await store.sistema.alterar(docUso(r.mes), (atual) => {
      const u = lerUso(atual);
      if (!u) return { resultado: undefined };
      delete u.reservas[r.id];
      const v = Math.max(0, usd);
      u.total = arred(u.total + v);
      const p = u.porUsuario[r.usuario] ?? { usd: 0, pedidos: 0 };
      u.porUsuario[r.usuario] = { usd: arred(p.usd + v), pedidos: p.pedidos + 1 };
      return { valor: u, resultado: undefined };
    });
  }

  async function situacao(usuario: string, agora = Date.now()): Promise<SituacaoChaveGeral> {
    const cfg = await config();
    const mes = mesAtual(new Date(agora));
    const lido = lerUso(await store.sistema.ler(docUso(mes)));
    const u = semVencidas(lido ?? USO_VAZIO, agora);
    const usadoGeral = arred(u.total);
    const usadoMeu = arred(u.porUsuario[usuario]?.usd ?? 0);
    const resGeral = arred(reservado(u));
    return {
      habilitada: cfg.habilitada,
      provedores: await provedores(),
      niveisPermitidos: cfg.niveisPermitidos,
      mes,
      limiteGeralUsd: cfg.limiteGeralUsd,
      limiteIndividualUsd: cfg.limiteIndividualUsd,
      usadoGeralUsd: usadoGeral,
      usadoMeuUsd: usadoMeu,
      reservadoGeralUsd: resGeral,
      restanteGeralUsd: cfg.limiteGeralUsd === null ? null : Math.max(0, arred(cfg.limiteGeralUsd - usadoGeral - resGeral)),
      restanteMeuUsd: cfg.limiteIndividualUsd === null ? null : Math.max(0, arred(cfg.limiteIndividualUsd - usadoMeu - reservado(u, usuario))),
      ...(lido ? {} : { consumoIlegivel: true }),
    };
  }

  /** Visão do administrador: nunca inclui a chave, só os 4 últimos caracteres e a origem. */
  async function paraAdmin(nomes: Map<string, string>, agora = Date.now()) {
    const cfg = await config();
    const mes = mesAtual(new Date(agora));
    const lido = lerUso(await store.sistema.ler(docUso(mes)));
    const u = semVencidas(lido ?? USO_VAZIO, agora);
    const chaves = Object.fromEntries(
      PROVEDORES.map((p) => {
        const c = cfg.chaves[p];
        if (c) return [p, { origem: 'painel' as const, final: c.final, em: c.em, por: c.por, valida: decifrar(c.cifra, p) !== null }];
        const env = chaveDoServidor(p);
        return [p, env ? { origem: 'ambiente' as const, final: env.slice(-4), valida: true } : null];
      }),
    );
    return {
      habilitada: cfg.habilitada,
      limiteGeralUsd: cfg.limiteGeralUsd,
      limiteIndividualUsd: cfg.limiteIndividualUsd,
      niveisPermitidos: cfg.niveisPermitidos,
      reservaUsd: RESERVA_USD,
      mestraPropria: temMestraPropria(),
      ...(lido ? {} : { consumoIlegivel: true }),
      atualizadoEm: cfg.atualizadoEm,
      atualizadoPor: cfg.atualizadoPor,
      chaves,
      uso: {
        mes,
        totalUsd: arred(u.total),
        reservadoUsd: arred(reservado(u)),
        porUsuario: Object.entries(u.porUsuario)
          .map(([id, v]) => ({ id, nome: nomes.get(id) ?? '(usuário removido)', usd: v.usd, pedidos: v.pedidos }))
          .sort((a, b) => b.usd - a.usd),
      },
    };
  }

  async function alterar(a: AlteracaoChaveGeral, autor: string, agora = new Date()): Promise<void> {
    if (a.zerarConsumoIlegivel) {
      await store.sistema.alterar(docUso(mesAtual(agora)), (atual) => (lerUso(atual) ? { resultado: undefined } : { valor: structuredClone(USO_VAZIO), resultado: undefined }));
    }
    await store.sistema.alterar(DOC_CONFIG, (atual) => {
      const cfg = lerConfig(atual);
      if (a.habilitada !== undefined) cfg.habilitada = a.habilitada;
      if (a.limiteGeralUsd !== undefined) cfg.limiteGeralUsd = a.limiteGeralUsd;
      if (a.limiteIndividualUsd !== undefined) cfg.limiteIndividualUsd = a.limiteIndividualUsd;
      if (a.niveisPermitidos) cfg.niveisPermitidos = NIVEIS.filter((n) => a.niveisPermitidos!.includes(n));
      for (const p of PROVEDORES) {
        const k = a.chaves?.[p];
        if (k === null) delete cfg.chaves[p];
        else if (k) cfg.chaves[p] = { cifra: cifrar(k, p), final: k.slice(-4), em: agora.toISOString(), por: autor };
      }
      cfg.atualizadoEm = agora.toISOString();
      cfg.atualizadoPor = autor;
      return { valor: cfg, resultado: undefined };
    });
    cache = null;
  }

  return { config, chave, provedores, niveisPermitidos, reservar, liquidar, ajustar, somarProprio, gastoDeTodos, situacao, paraAdmin, alterar };
}

export type ChaveGeral = ReturnType<typeof criarChaveGeral>;
