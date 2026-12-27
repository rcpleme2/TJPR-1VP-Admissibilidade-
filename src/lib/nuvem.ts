import type { TemaEncontrado } from '../../shared/temasStj';
import type { SumulaStj } from '../../shared/sumulasStj';
import type { AcordaoEncontrado } from '../../shared/jurisprudenciaStj';
import type { EntradaBase } from '../../shared/precedentesBase';
import type { RelatorioDivergencias } from '../../shared/divergencias';
import type { Decisao, EdicaoDecisao, FiltroDecisoes, IndiceDecisoes } from '../../shared/decisoes';
import { casoDaNuvem, daNuvem, historicoDaNuvem, paraServidor } from './mapaNomes';
import type { AcessoCaso, AcessoRegistrado, Caso, CasoResumo, EntradaHistorico, RegistroDados, StatusCaso } from '../../shared/registro';

export interface UsuarioNuvem {
  id: string;
  email: string;
  nome: string;
  papel: 'admin' | 'assessor';
  ativo: boolean;
}

export type EntradaBaseNuvem = EntradaBase & { atualizadoPor?: { id: string; nome: string }; atualizadoEm?: string };

export interface SituacaoChaveGeral {
  habilitada: boolean;
  provedores: Array<'gemini' | 'claude' | 'gpt'>;
  niveisPermitidos: Array<'basico' | 'intermediario' | 'complexo'>;
  mes: string;
  limiteGeralUsd: number | null;
  limiteIndividualUsd: number | null;
  usadoGeralUsd: number;
  usadoMeuUsd: number;
  reservadoGeralUsd: number;
  restanteGeralUsd: number | null;
  restanteMeuUsd: number | null;
  consumoIlegivel?: boolean;
}

export interface ChaveGeralAdmin {
  habilitada: boolean;
  limiteGeralUsd: number | null;
  limiteIndividualUsd: number | null;
  niveisPermitidos: Array<'basico' | 'intermediario' | 'complexo'>;
  reservaUsd: number;
  mestraPropria: boolean;
  consumoIlegivel?: boolean;
  atualizadoEm?: string;
  atualizadoPor?: string;
  chaves: Record<'gemini' | 'claude' | 'gpt', { origem: 'painel' | 'ambiente'; final: string; em?: string; por?: string; valida: boolean } | null>;
  uso: { mes: string; totalUsd: number; reservadoUsd: number; porUsuario: Array<{ id: string; nome: string; usd: number; pedidos: number }> };
}

export interface UsoAdmin {
  gasto: { mes: string; ilegivel: boolean; geralUsd: number; propriaUsd: number; usuarios: Array<{ id: string; nome: string; geralUsd: number; propriaUsd: number; pedidos: number }> };
  espaco: { pecas: { itens: number; bytes: number }; bases: { itens: number; bytes: number }; dias: number };
}
/** Texto anonimizado de uma peça, na ordem dos documentos do registro. */
export type PecaNoServidor = { texto: string; paginas?: number };

export type AlteracaoChaveGeral = Partial<{
  habilitada: boolean;
  limiteGeralUsd: number | null;
  limiteIndividualUsd: number | null;
  niveisPermitidos: Array<'basico' | 'intermediario' | 'complexo'>;
  zerarConsumoIlegivel: boolean;
  /** Texto = cadastrar ou trocar; null = remover. */
  chaves: Partial<Record<'gemini' | 'claude' | 'gpt', string | null>>;
}>;

export class ErroApi extends Error {
  constructor(
    message: string,
    public status: number,
    public codigo?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function req<T>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: metodo,
    headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  let json: Record<string, unknown> = {};
  try {
    json = await res.json();
  } catch {
    /* corpo vazio */
  }
  if (!res.ok) {
    throw new ErroApi(String(json.error ?? `Falha na comunicação com o servidor (HTTP ${res.status}).`), res.status, json.codigo as string | undefined, json);
  }
  return json as T;
}

export interface SituacaoBasesStj {
  temas: { disponivel: boolean; atualizadaEm?: string; temas: number; erro?: string };
  sumulas: { em: string; total: number; canceladas: number; ultima: number };
  jurisprudencia: { disponivel: boolean; em?: string; arquivos: number; acordaos: number; meses: number; maisRecente?: string; semTexto: number; atualizando: boolean };
}
export interface ResultadoSumulas {
  em: string;
  total: number;
  canceladas: number;
  ultima: number;
  novas: number[];
  canceladasAgora: number[];
  alteradas: number[];
}

export const nuvem = {
  uso: (mes: string) => req<UsoAdmin>('GET', `/api/admin/uso?mes=${mes}`),
  temasStj: (p: { q?: string; numero?: string; pendentes?: boolean }) =>
    req<{ atualizadaEm: string; temas: TemaEncontrado[] }>(
      'GET',
      `/api/temas-stj?${new URLSearchParams({ ...(p.q ? { q: p.q } : {}), ...(p.numero ? { numero: p.numero } : {}), ...(p.pendentes ? { pendentes: '1' } : {}) })}`,
    ),
  preferencias: {
    ler: () => req<{ preferencias: Record<string, unknown> | null }>('GET', '/api/preferencias').then((r) => r.preferencias),
    gravar: (p: Record<string, unknown>) => req<{ ok: true }>('PUT', '/api/preferencias', p),
  },
  me: () => req<{ usuario: UsuarioNuvem }>('GET', '/api/auth/me').then((r) => r.usuario),
  login: (email: string, senha: string) => req<{ usuario: UsuarioNuvem }>('POST', '/api/auth/login', { email, senha }).then((r) => r.usuario),
  logout: () => req<{ ok: true }>('POST', '/api/auth/logout'),
  trocarSenha: (atual: string, nova: string) => req<{ ok: true }>('POST', '/api/auth/senha', { atual, nova }),

  usuarios: {
    listar: () => req<{ usuarios: UsuarioNuvem[] }>('GET', '/api/usuarios').then((r) => r.usuarios),
    criar: (u: { email: string; nome: string; senha: string; papel: 'admin' | 'assessor' }) => req<{ usuario: UsuarioNuvem }>('POST', '/api/usuarios', u),
    atualizar: (id: string, p: Partial<{ nome: string; papel: 'admin' | 'assessor'; ativo: boolean; senha: string }>) => req<{ usuario: UsuarioNuvem }>('PATCH', `/api/usuarios/${id}`, p),
  },

  casos: {
    listar: (busca = '', limite = 200, usuario = '') => req<{ casos: CasoResumo[]; temMais: boolean }>('GET', `/api/casos?busca=${encodeURIComponent(busca)}&limite=${limite}${usuario ? `&usuario=${encodeURIComponent(usuario)}` : ''}`),
    obter: (id: string) => req<{ caso: Caso }>('GET', `/api/casos/${id}`).then((r) => casoDaNuvem(r.caso)),
    // exame anonimizado: o servidor recebe e guarda as marcas; os nomes voltam só neste navegador
    criar: async (dados: RegistroDados, outroRecurso?: boolean, restrito?: boolean) =>
      req<{ caso: Caso }>('POST', '/api/casos', { dados: await paraServidor(dados), ...(outroRecurso ? { outroRecurso } : {}), ...(restrito ? { restrito } : {}) }).then((r) => casoDaNuvem(r.caso)),
    definirAcesso: (id: string, a: AcessoCaso) => req<{ acesso: AcessoCaso }>('PUT', `/api/casos/${id}/acesso`, a).then((r) => r.acesso),
    acessos: (id: string) => req<{ acessos: AcessoRegistrado[] }>('GET', `/api/casos/${id}/acessos`).then((r) => r.acessos),
    equipe: () => req<{ equipe: Array<{ id: string; nome: string; papel: 'admin' | 'assessor' }> }>('GET', '/api/equipe').then((r) => r.equipe),
    atualizar: async (id: string, baseVersao: number, dados: RegistroDados, status?: StatusCaso, incluirNoBanco?: boolean) =>
      req<{ caso: Caso }>('PUT', `/api/casos/${id}`, { baseVersao, dados: await paraServidor(dados, id), status, ...(incluirNoBanco ? { incluirNoBanco } : {}) }).then((r) => casoDaNuvem(r.caso)),
    excluir: (id: string) => req<{ ok: true }>('DELETE', `/api/casos/${id}`),
    pecas: (id: string) => req<{ pecas: PecaNoServidor[] | null; expiraEm?: string }>('GET', `/api/casos/${id}/pecas`),
    guardarPecas: (id: string, pecas: PecaNoServidor[]) => req<{ expiraEm: string }>('PUT', `/api/casos/${id}/pecas`, { pecas }),
    historico: (id: string) => req<{ historico: EntradaHistorico[] }>('GET', `/api/casos/${id}/historico`).then((r) => historicoDaNuvem(id, r.historico)),
    versao: (id: string, v: number) => req<{ dados: RegistroDados }>('GET', `/api/casos/${id}/historico/${v}`).then((r) => daNuvem(r.dados)),
  },

  decisoes: {
    buscar: (f: Partial<FiltroDecisoes>) => {
      const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as Array<[string, string]>);
      return req<{ total: number; decisoes: Decisao[] }>('GET', `/api/decisoes?${q}`);
    },
    indice: () => req<{ indice: IndiceDecisoes }>('GET', '/api/decisoes/indice').then((r) => r.indice),
    atualizar: (id: string, e: EdicaoDecisao) => req<{ decisao: Decisao }>('PUT', `/api/decisoes/${id}`, e).then((r) => r.decisao),
    excluir: (id: string) => req<{ ok: true }>('DELETE', `/api/decisoes/${id}`),
    existe: (id: string) => req<{ decisao: Decisao }>('GET', `/api/decisoes/${id}`).then(() => true, (e: ErroApi) => (e.status === 404 ? false : Promise.reject(e))),
  },

  /** Súmulas do STJ atualizadas pelo administrador (só vem a lista se a do servidor for mais nova que `em`). */
  sumulasStj: (em: string) => req<{ em: string; sumulas?: SumulaStj[] }>('GET', `/api/sumulas-stj?em=${encodeURIComponent(em)}`),

  jurisprudenciaStj: (p: { dispositivos: string; q?: string; orgao?: string; desde?: string; ate?: string }) =>
    req<{ em: string; chaves: string[]; acordaos: AcordaoEncontrado[]; parcial?: { lidos: number; total: number } }>(
      'GET',
      `/api/jurisprudencia-stj?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as Array<[string, string]>)}`,
    ),

  basesStj: {
    avisos: () => req<{ avisos: string[] }>('GET', '/api/bases-stj/avisos').then((r) => r.avisos),
    situacao: () => req<SituacaoBasesStj>('GET', '/api/admin/bases-stj'),
    atualizarSumulas: () => req<{ resultado: ResultadoSumulas; sumulas: SituacaoBasesStj['sumulas'] }>('POST', '/api/admin/sumulas-stj'),
    atualizarJurisprudencia: () =>
      req<{ processados: number; pendentes: number; falhas: string[]; situacao: SituacaoBasesStj['jurisprudencia'] }>('POST', '/api/admin/jurisprudencia-stj'),
  },

  chaveGeral: {
    situacao: () => req<{ situacao: SituacaoChaveGeral }>('GET', '/api/chave-geral').then((r) => r.situacao),
    admin: () => req<{ chaveGeral: ChaveGeralAdmin }>('GET', '/api/admin/chave-geral').then((r) => r.chaveGeral),
    alterar: (a: AlteracaoChaveGeral) => req<{ chaveGeral: ChaveGeralAdmin }>('PUT', '/api/admin/chave-geral', a).then((r) => r.chaveGeral),
  },

  relatorios: {
    divergencias: (p: { dias: number; situacao: 'todas' | 'revisados' }) =>
      req<{ relatorio: RelatorioDivergencias; geradoEm: string; limitadoA?: number; noPeriodo?: number }>('GET', `/api/relatorios/divergencias?dias=${p.dias}&situacao=${p.situacao}`),
  },

  base: {
    listar: () => req<{ entradas: EntradaBaseNuvem[] }>('GET', '/api/base-precedentes').then((r) => r.entradas),
    salvar: (entradas: EntradaBase[]) =>
      req<{ entradas: EntradaBaseNuvem[] }>('POST', '/api/base-precedentes', {
        entradas: entradas.map(({ tipo, tribunal, numero, enunciado, situacao, palavrasChave }) => ({ tipo, tribunal, numero, enunciado, situacao, palavrasChave })),
      }).then((r) => r.entradas),
  },
};
