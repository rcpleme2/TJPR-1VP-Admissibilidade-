import { conferirCorpo, mascararValor, restaurarResposta, type EnvioAnonimo, type MapaExame } from './envioAnonimo';
import type { Nivel } from '../../shared/modelos';
import type { AlertaInjecao } from '../../shared/injecao';
import type { EntradasPrazo, Provedor, UploadedFileItem } from '../types/admissibility';
import type { RegistroDados } from '../../shared/registro';
import type { EtapaAssistente } from '../../shared/modelos';
import type { RecursoExtraordinario, ItemRevisaoIa, ItemVerificacao, TarefaDaRevisao, LogEtapa, Prompts, Questao, Requisitos, TemaBase, AcordaoStj, Citados, PesquisaStj } from '../../shared/assistente';

function arquivoParaBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export interface ConfigServidor {
  autenticacao: boolean;
  /** Fornecedores com chave geral habilitada (cadastrada pelo administrador ou no ambiente do servidor). */
  serverKeys: Provedor[];
  /** Níveis de modelo permitidos pelo administrador (valem para todos os usuários). */
  niveisPermitidos?: Nivel[];
  /** Modelo de reserva de cada nível (o servidor prefere o mais recente da família que a chave pode usar). */
  modelosReserva: Record<Provedor, Record<Nivel, string>>;
  limites: { maxArquivos: number; maxBytesTotal: number };
}

export async function buscarInstrucoesPadrao(): Promise<string> {
  const r = await fetch('/api/instrucoes-padrao', { headers: { 'x-requested-with': 'fetch' } });
  if (!r.ok) throw new Error(await erroDaResposta(r));
  return (await r.json()).instrucoes ?? '';
}

export interface ModeloDisponivel {
  id: string;
  nome: string;
}

/** Consulta, com a chave informada (ou a do servidor), os modelos disponíveis no provedor. */
export interface NivelResolvido {
  id: string;
  origem: 'lista' | 'reserva';
}

/** Modelos que a chave pode usar e o modelo de cada nível. */
export async function listarModelos(provider: Provedor, apiKey?: string): Promise<{ modelos: ModeloDisponivel[]; niveis: Record<Nivel, NivelResolvido> }> {
  const res = await fetch('/api/modelos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-requested-with': 'fetch', ...(apiKey ? { 'x-llm-api-key': apiKey } : {}) },
    body: JSON.stringify({ provider }),
  });
  if (!res.ok) throw new Error(await erroDaResposta(res));
  const j = await res.json();
  return { modelos: j.modelos ?? [], niveis: j.niveis };
}

export async function buscarConfig(): Promise<ConfigServidor | null> {
  try {
    const r = await fetch('/api/config');
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function erroDaResposta(res: Response): Promise<string> {
  try {
    const j = await res.json();
    if (j?.error) return j.error;
  } catch {
    /* corpo não JSON */
  }
  if (res.status === 401) return 'Sessão expirada. Entre novamente.';
  if (res.status === 413) return 'Arquivos grandes demais para enviar.';
  if (res.status === 429) return 'Muitas análises em pouco tempo. Aguarde alguns minutos.';
  return `Falha na comunicação com o servidor (HTTP ${res.status}).`;
}

export async function carregarExemplo(): Promise<RegistroDados> {
  const res = await fetch('/api/sample-case');
  if (!res.ok) throw new Error(await erroDaResposta(res));
  const json = await res.json();
  if (!json.data) throw new Error('Falha ao carregar o caso simulado.');
  return json.data;
}

export interface ParametrosAnalise {
  provider: Provedor;
  model?: string;
  apiKey?: string;
  /** Claude: envio em lote (metade do preço; a resposta pode demorar). */
  lote?: boolean;
  files: UploadedFileItem[];
  appealType: string;
  notes: string;
  instrucoes?: string;
  prazo: EntradasPrazo;
  signal: AbortSignal;
  onStage: (mensagem: string) => void;
}

/** Corpo da requisição de análise: PDFs só são lidos e codificados agora, e apenas os enviados no modo "PDF original". */
export async function montarPedido(p: Omit<ParametrosAnalise, 'signal' | 'onStage' | 'apiKey'>) {
  const arquivos = await Promise.all(
    p.files.map(async (f) =>
      f.modo === 'pdf' && f.arquivo
        ? { name: f.name, role: f.role, mimeType: 'application/pdf' as const, dataBase64: await arquivoParaBase64(f.arquivo), paginas: f.paginas }
        : { name: f.name, role: f.role, mimeType: 'text/plain' as const, textPreview: f.textPreview ?? '', paginas: f.paginas },
    ),
  );
  return {
    provider: p.provider,
    model: p.model || undefined,
    appealType: p.appealType,
    notes: p.notes,
    instrucoes: p.instrucoes || undefined,
    ...(p.lote !== undefined ? { lote: p.lote } : {}),
    prazo: p.prazo,
    files: arquivos,
  };
}

const cabecalhos = (chaves: Record<string, string | undefined> = {}) => ({
  'Content-Type': 'application/json',
  'x-requested-with': 'fetch',
  ...Object.fromEntries(Object.entries(chaves).filter(([, v]) => v)),
});

/** POST com resposta NDJSON: repassa as etapas e devolve a mensagem final ("result"). */
async function fluxo(url: string, corpo: unknown, chaves: Record<string, string | undefined>, signal: AbortSignal | undefined, onStage: (m: string) => void, onLote?: (id: string) => void): Promise<any> {
  const res = await fetch(url, { method: 'POST', headers: cabecalhos(chaves), body: JSON.stringify(corpo), signal });
  if (!res.ok || !res.body) throw Object.assign(new Error(await erroDaResposta(res)), { status: res.status });
  const leitor = res.body.getReader();
  const dec = new TextDecoder();
  let buffer = '';
  let final: any = null;
  const processar = (linha: string) => {
    if (!linha.trim()) return;
    const msg = JSON.parse(linha);
    if (msg.type === 'stage') onStage(msg.mensagem);
    else if (msg.type === 'lote') onLote?.(String(msg.id));
    else if (msg.type === 'error') throw Object.assign(new Error(msg.error), { name: 'ErroServidor' });
    else if (msg.type === 'result') final = msg;
  };
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    buffer += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buffer.indexOf('\n')) >= 0) {
      processar(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
    }
  }
  processar(buffer);
  if (!final) throw new Error('A conexão com o servidor caiu antes do resultado (o servidor pode ter reiniciado). Tente novamente em instantes.');
  return final;
}

async function postJson<T>(url: string, corpo: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: cabecalhos(), body: JSON.stringify(corpo) });
  if (!res.ok) throw new Error(await erroDaResposta(res));
  return res.json();
}

// --- etapas avulsas (exames com o Copilot em um dos papéis) ----------------------------------------

export const etapasAgente = {
  pacote: (etapa: 'analista' | 'verificador', id: string, pedido: unknown, analise?: unknown) =>
    postJson<{ markdown: string; avisos: string[]; securityWarnings: AlertaInjecao[] }>('/api/agente/pacote', { etapa, id, pedido, analise }),
  validar: (etapa: 'analista' | 'verificador', id: string, texto: string, tentativa: number, pedidoOriginal?: string) =>
    postJson<{ ok: true; dados: unknown } | { ok: false; erro: string; correcao?: string }>('/api/agente/validar', { etapa, id, texto, tentativa, pedidoOriginal }),
  analista: (pedido: unknown, apiKey: string | undefined, onStage: (m: string) => void, signal?: AbortSignal) =>
    fluxo('/api/agente/analista', pedido, { 'x-llm-api-key': apiKey }, signal, onStage) as Promise<{ analise: unknown; custos: unknown[]; motor: { provedor: string; modelo: string }; securityWarnings?: AlertaInjecao[] }>,
  verificador: (pedido: unknown, analise: unknown, apiKey: string | undefined, onStage: (m: string) => void, signal?: AbortSignal) =>
    fluxo('/api/agente/verificador', { pedido, analise }, { 'x-llm-api-key': apiKey }, signal, onStage) as Promise<{ verificacao: unknown; custos: unknown[]; motor: { provedor: string; modelo: string } }>,
  consolidar: (corpo: { pedido: unknown; analise: unknown; verificacao: unknown; custos: unknown[]; motores: unknown; inicio: number; semVerificador?: boolean }) =>
    postJson<{ data: RegistroDados; securityWarnings: AlertaInjecao[] }>('/api/agente/consolidar', corpo),
};

// --- assistente (fluxo atual) ----------------------------------------------------------------------

export interface ParametrosAssistente {
  provider: Provedor;
  model?: string;
  /** Nível por etapa; o que faltar usa `model`. */
  modelos?: Partial<Record<EtapaAssistente, string>>;
  apiKey?: string;
  files: UploadedFileItem[];
  instrucoes: string;
  /** Há recurso extraordinário concomitante, informado pela pessoa. */
  recursoExtraordinario?: RecursoExtraordinario;
  prompts?: Partial<Prompts>;
  questoes?: Questao[];
  /** Na verificação e na revisão contrária: as respostas a conferir. */
  requisitos?: Requisitos[];
  /** Só na revisão contrária: o que testar em cada questão. */
  tarefas?: TarefaDaRevisao[];
  /** Claude: envio em lote (metade do preço; a resposta pode demorar). */
  lote?: boolean;
  /** Envio anonimizado: usa estas peças e instruções (com marcas) no lugar de `files` e `instrucoes`. */
  anonimo?: EnvioAnonimo;
  signal?: AbortSignal;
  onStage: (m: string) => void;
  /** Claude em lote: número do lote, assim que criado (para retomar se a página fechar). */
  onLote?: (id: string) => void;
}

/** Erro na consulta de um lote; `definitivo` = o lote não vai trazer resposta (não adianta consultar de novo). */
export class ErroLote extends Error {
  constructor(
    message: string,
    readonly definitivo: boolean,
  ) {
    super(message);
  }
}

export type ResultadoLote =
  | { pronto: false; etapa: 'requisitos' | 'verificacao' | 'revisao'; desde: string }
  | { pronto: true; etapa: 'requisitos'; requisitos: Requisitos[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }
  | { pronto: true; etapa: 'verificacao'; itens: ItemVerificacao[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }
  | { pronto: true; etapa: 'revisao'; itens: ItemRevisaoIa[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } };

async function corpoAssistente(p: ParametrosAssistente) {
  const an = p.anonimo;
  const base = await montarPedido({ provider: p.provider, model: p.model, files: an?.files ?? p.files, appealType: 'resp', notes: '', prazo: undefined as never });
  const corpo = { provider: base.provider, model: base.model, ...(p.modelos && Object.keys(p.modelos).length ? { modelos: p.modelos } : {}), files: base.files, instrucoes: an ? an.instrucoes : p.instrucoes, prompts: p.prompts, ...(p.recursoExtraordinario ? { recursoExtraordinario: p.recursoExtraordinario } : {}), ...(p.questoes ? { questoes: an ? mascararValor(p.questoes, an.mapa) : p.questoes } : {}), ...(p.requisitos ? { requisitos: an ? mascararValor(p.requisitos, an.mapa) : p.requisitos } : {}), ...(p.tarefas ? { tarefas: p.tarefas } : {}), ...(p.lote !== undefined ? { lote: p.lote } : {}), ...(an ? { anonimizado: true } : {}) };
  if (an) conferirCorpo(corpo, an.mapa);
  return corpo;
}

/** Resposta da IA na tela: com os dados reais, se o envio foi anonimizado. */
const voltar = <T>(resp: T, p: ParametrosAssistente): T => (p.anonimo ? restaurarResposta(resp, p.anonimo) : resp);

export const assistente = {
  /** Triagem das questões e dos temas. */
  inicio: async (p: ParametrosAssistente) =>
    voltar(await fluxo('/api/assistente/inicio', await corpoAssistente(p), { 'x-llm-api-key': p.apiKey }, p.signal, p.onStage), p) as {
      questoes: Questao[];
      log: LogEtapa[];
      motor: { provedor: string; modelo: string };
      avisosSeguranca?: AlertaInjecao[];
      temasBase?: TemaBase[];
      baseTemasEm?: string;
      citados?: Citados;
    },
  /** Pedido 3, só para as questões indicadas. */
  requisitos: async (p: ParametrosAssistente) =>
    voltar(await fluxo('/api/assistente/requisitos', await corpoAssistente(p), { 'x-llm-api-key': p.apiKey }, p.signal, p.onStage, p.onLote), p) as {
      requisitos: Requisitos[];
      log: LogEtapa[];
      motor: { provedor: string; modelo: string };
      acordaosStj?: Record<string, AcordaoStj[]>;
      baseJurisEm?: string;
      pesquisaStj?: PesquisaStj;
    },
  /** Verificação do pedido 3 pelo motor do verificador. */
  verificacao: async (p: ParametrosAssistente) =>
    voltar(await fluxo('/api/assistente/verificacao', await corpoAssistente(p), { 'x-llm-api-key': p.apiKey }, p.signal, p.onStage, p.onLote), p) as {
      itens: ItemVerificacao[];
      log: LogEtapa[];
      motor: { provedor: string; modelo: string };
    },
  /** Revisão contrária do resultado proposto. */
  revisao: async (p: ParametrosAssistente) =>
    voltar(await fluxo('/api/assistente/revisao', await corpoAssistente(p), { 'x-llm-api-key': p.apiKey }, p.signal, p.onStage, p.onLote), p) as {
      itens: ItemRevisaoIa[];
      log: LogEtapa[];
      motor: { provedor: string; modelo: string };
    },
  /** Consulta um lote do pedido 3 ou da verificação (mesmo depois de a página ter sido fechada). */
  lote: async (lote: string, numeros: string[], apiKey?: string, mapa?: MapaExame): Promise<ResultadoLote> => {
    const res = await fetch('/api/assistente/lote', { method: 'POST', headers: cabecalhos({ 'x-llm-api-key': apiKey }), body: JSON.stringify({ lote, numeros }) });
    if (res.ok) return mapa ? restaurarResposta(await res.json(), { mapa }) : res.json();
    let definitivo = res.status === 404;
    let msg = '';
    try {
      const j = await res.clone().json();
      definitivo = definitivo || Boolean(j?.definitivo);
      msg = j?.error ?? '';
    } catch {
      /* corpo não JSON */
    }
    throw new ErroLote(msg || (await erroDaResposta(res)), definitivo);
  },
  /** Cancela o lote no fornecedor (a pessoa cancelou o pedido na tela). */
  cancelarLote: async (lote: string, apiKey?: string) => {
    await fetch('/api/assistente/lote/cancelar', { method: 'POST', headers: cabecalhos({ 'x-llm-api-key': apiKey }), body: JSON.stringify({ lote }) }).catch(() => undefined);
  },
  /** Lote por pasta: cria o lote de uma etapa de um processo e devolve o número (não espera o resultado). */
  enviarPasta: async (etapa: 'inicio' | 'requisitos', p: Omit<ParametrosAssistente, 'signal' | 'onStage' | 'onLote' | 'lote'>): Promise<RespostaPasta> => {
    const { apiKey, ...resto } = p;
    const res = await fetch('/api/assistente/pasta/enviar', { method: 'POST', headers: cabecalhos({ 'x-llm-api-key': apiKey }), body: JSON.stringify({ etapa, pedido: await corpoAssistente({ ...resto, onStage: () => {} }) }) });
    if (res.ok) return res.json();
    const codigo = await res.clone().json().then((j) => j?.codigo, () => undefined);
    throw Object.assign(new Error(await erroDaResposta(res)), { status: res.status, codigo });
  },
  /** Lote por pasta: situação de até 20 lotes. */
  consultarPasta: async (lotes: Array<{ lote: string; numeros: string[] }>, apiKey?: string): Promise<SituacaoPasta[]> => {
    const res = await fetch('/api/assistente/pasta/consultar', { method: 'POST', headers: cabecalhos({ 'x-llm-api-key': apiKey }), body: JSON.stringify({ lotes }) });
    if (!res.ok) throw new Error(await erroDaResposta(res));
    return (await res.json()).resultados;
  },
};

export interface RespostaPasta {
  id: string;
  acordaosStj?: Record<string, AcordaoStj[]>;
  baseJurisEm?: string;
  pesquisaStj?: PesquisaStj;
}
/** falhou: não adianta consultar de novo; erro: tentar depois. O formato do resultado depende da etapa do lote. */
export type SituacaoPasta =
  | { lote: string; situacao: 'processando' }
  | { lote: string; situacao: 'falhou'; error: string }
  | { lote: string; situacao: 'erro'; error: string }
  | { lote: string; situacao: 'pronto'; resultado: unknown };
