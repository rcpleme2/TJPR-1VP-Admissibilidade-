/**
 * Chamada ao Claude para o agente v2, pelo SDK oficial: streaming (respostas longas), pesquisa nas fontes oficiais
 * (web_search e web_fetch restritas aos domínios da especificação, item 4.3) e retomada das pausas da pesquisa
 * (stop_reason "pause_turn"). Devolve o texto final, que deve ser o JSON pedido.
 */
import Anthropic from '@anthropic-ai/sdk';
import { DOMINIOS_PESQUISA } from '../../shared/agente';
import { PROVIDER_TIMEOUT_MS } from '../config';
import { redigirSegredos } from '../sanitize';
import { ProviderError, type ParteEntrada } from './types';
import { custoUsd, somarUso, USO_ZERO, type Uso, custoParaLimite, FATOR_LOTE } from '../../shared/custos';

/** Espera máxima por um lote antes de cancelá-lo e enviar direto (CLAUDE_LOTE_ESPERA_MIN, em minutos) e intervalo das consultas. */
const tempoLote = { esperaMs: (Number(process.env.CLAUDE_LOTE_ESPERA_MIN) || 10) * 60_000, consultaMs: 5_000 };
/** Para os testes. */
export const ajustarTempoLote = (t: Partial<typeof tempoLote>) => Object.assign(tempoLote, t);

/** Teto de texto por página lida: as páginas dos portais (ex.: índices do SCON) passam de 50 mil tokens inteiras. */
export const MAX_TOKENS_POR_PAGINA = 6000;

export interface ChamadaClaude {
  apiKey: string;
  model: string;
  system: string;
  partes: ParteEntrada[];
  /** Pesquisa na web oficial: máximo de buscas e de páginas abertas. 0 = sem pesquisa. */
  buscas: number;
  paginas: number;
  signal?: AbortSignal;
  /** Esforço de raciocínio (menos esforço = menos tokens de saída e respostas mais rápidas). */
  esforco?: 'low' | 'medium' | 'high';
  /** Avisa o progresso da pesquisa (para a tela). */
  aoGastar?: (usd: number) => void;
  aoPesquisar?: (descricao: string) => void;
  /**
   * Envio em lote (Message Batches): metade do preço dos tokens, mesma requisição e mesmo resultado; a resposta pode
   * demorar alguns minutos. Se o lote não terminar em LOTE_ESPERA_MS, é cancelado e o pedido segue pelo envio direto.
   */
  lote?: boolean;
  /**
   * Lote retomável (assistente): avisa o número do lote assim que é criado e, se a conexão cair, NÃO o cancela; o resultado
   * é buscado depois pelo número (resultadoDoLote). Também não há o envio direto após a espera: o lote espera o que for preciso.
   */
  aoCriarLote?: (id: string) => void;
}

/** Resultado da chamada: texto, uso somado e custo (já com o desconto do lote, se usado; null se o modelo não tem preço). */
export interface RespostaClaude {
  texto: string;
  pesquisas: number;
  uso: Uso;
  maiorPrompt: number;
  usd: number | null;
  /** Quantas rodadas foram atendidas em lote. */
  rodadasEmLote: number;
}

/** Haiku usa as versões básicas das ferramentas; os demais modelos atuais, as com filtragem dinâmica. */
function ferramentas(model: string, buscas: number, paginas: number) {
  if (buscas <= 0 && paginas <= 0) return undefined;
  const basico = /haiku/.test(model);
  return [
    { type: basico ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: buscas, allowed_domains: DOMINIOS_PESQUISA },
    { type: basico ? 'web_fetch_20250910' : 'web_fetch_20260209', name: 'web_fetch', max_uses: paginas, allowed_domains: DOMINIOS_PESQUISA, max_content_tokens: MAX_TOKENS_POR_PAGINA },
  ].filter((t) => t.max_uses > 0) as unknown as Anthropic.Messages.ToolUnion[];
}

function conteudo(partes: ParteEntrada[]): Anthropic.Messages.ContentBlockParam[] {
  return partes.map((p) => {
    const cache = p.cache ? { cache_control: { type: 'ephemeral' as const } } : {};
    return p.kind === 'text'
      ? { type: 'text' as const, text: p.text, ...cache }
      : { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: p.base64 }, title: p.name, ...cache };
  });
}

function erroAmigavel(e: unknown): ProviderError {
  if (e instanceof Anthropic.APIUserAbortError) return new ProviderError('Análise cancelada pelo usuário.', 499, false);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ProviderError('Claude: chave de API inválida ou sem acesso ao modelo escolhido.', 401, false);
  if (e instanceof Anthropic.NotFoundError) return new ProviderError('Claude: modelo não encontrado. Escolha outro nível nas configurações.', 404, false);
  if (e instanceof Anthropic.RateLimitError) return new ProviderError('Claude: limite de uso excedido. Aguarde alguns minutos.', 429, false);
  if (e instanceof Anthropic.BadRequestError) return new ProviderError(`Claude: requisição recusada (${redigirSegredos(e.message).slice(0, 240)}).`, 400, false);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError('Claude: tempo limite excedido.', 504, false);
  if (e instanceof Anthropic.APIError) return new ProviderError(`Claude: serviço indisponível (HTTP ${e.status ?? '?'}).`, 502, false);
  return new ProviderError('Claude: falha de rede ao contatar o provedor.', 502, false);
}

const esperar = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, falha) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), falha(new Anthropic.APIUserAbortError())), { once: true });
  });

/**
 * Uma rodada pelo lote. Devolve a mensagem, ou null se o lote não serviu (demorou demais, expirou ou foi cancelado):
 * nesse caso a rodada segue pelo envio direto. Erro de validação ou de chave é repassado.
 */
async function rodadaEmLote(
  client: Anthropic,
  params: Anthropic.Messages.MessageCreateParamsNonStreaming,
  signal: AbortSignal | undefined,
  avisar: (s: string) => void,
  aoCriarLote?: (id: string) => void,
): Promise<Anthropic.Messages.Message | null> {
  const lote = await client.messages.batches.create({ requests: [{ custom_id: 'pedido', params }] }, { signal });
  const retomavel = Boolean(aoCriarLote);
  aoCriarLote?.(lote.id);
  const inicio = Date.now();
  let ultimoAviso = 0;
  let cancelado = false;
  try {
    for (;;) {
      const b = await client.messages.batches.retrieve(lote.id, undefined, { signal });
      if (b.processing_status === 'ended') break;
      const decorrido = Date.now() - inicio;
      if (!retomavel && !cancelado && decorrido > tempoLote.esperaMs) {
        // demorou demais: cancela; se já tiver sido processado, o resultado ainda vem
        await client.messages.batches.cancel(lote.id).catch(() => undefined);
        cancelado = true;
        avisar('o lote demorou; enviando direto');
      } else if (decorrido - ultimoAviso >= 30_000) {
        ultimoAviso = decorrido;
        avisar(`na fila do envio em lote (${Math.round(decorrido / 60_000)} min)`);
      }
      await esperar(tempoLote.consultaMs, signal);
    }
  } catch (e) {
    // retomável: a página fechou, mas o lote segue e o resultado é buscado depois
    if (e instanceof Anthropic.APIUserAbortError && !retomavel) await client.messages.batches.cancel(lote.id).catch(() => undefined);
    throw e;
  }
  for await (const r of await client.messages.batches.results(lote.id)) {
    if (r.result.type === 'succeeded') return r.result.message;
    if (r.result.type === 'errored') {
      const tipo = r.result.error.error.type;
      if (tipo === 'invalid_request_error') throw new ProviderError(`Claude: requisição recusada (${redigirSegredos(r.result.error.error.message).slice(0, 240)}).`, 400, false);
      if (tipo === 'authentication_error' || tipo === 'permission_error') throw new ProviderError('Claude: chave de API inválida ou sem acesso ao modelo escolhido.', 401, false);
    }
  }
  // retomável: o lote só termina sem resposta se foi cancelado pela pessoa (ou expirou); não reenvia direto
  if (retomavel) throw new ProviderError('Claude: o envio em lote foi cancelado ou expirou sem resposta.', 499, false);
  return null;
}

/** Corpo comum das requisições. O sistema é estável entre as análises e fica em cache. */
const parametros = (model: string, system: string, messages: Anthropic.Messages.MessageParam[], esforco?: ChamadaClaude['esforco'], cache = true): Anthropic.Messages.MessageCreateParamsNonStreaming => ({
  model,
  max_tokens: 64000,
  system: [{ type: 'text', text: system, ...(cache ? { cache_control: { type: 'ephemeral' as const } } : {}) }],
  messages,
  // cache automático da conversa: nas continuações da pesquisa, as peças já enviadas saem por ~1/10 do preço
  ...(cache ? { cache_control: { type: 'ephemeral' as const } } : {}),
  ...(esforco ? { output_config: { effort: esforco } } : {}),
});

export async function chamarClaude(c: ChamadaClaude): Promise<RespostaClaude> {
  const client = new Anthropic({ apiKey: c.apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 2 });
  const tools = ferramentas(c.model, c.buscas, c.paginas);
  const messages: Anthropic.Messages.MessageParam[] = [{ role: 'user', content: conteudo(c.partes) }];
  let pesquisas = 0;
  let uso = USO_ZERO;
  let maiorPrompt = 0;
  let usd: number | null = 0;
  let rodadasEmLote = 0;
  let lote = Boolean(c.lote);
  for (let volta = 0; volta < 8; volta++) {
    let msg: Anthropic.Messages.Message | null = null;
    let estaEmLote = false;
    let fluxo: { currentMessage?: Anthropic.Messages.Message } | null = null;
    const params = { ...parametros(c.model, c.system, messages, c.esforco), ...(tools ? { tools } : {}) };
    try {
      if (lote) {
        c.aoPesquisar?.('enviado em lote (metade do preço; pode levar alguns minutos)');
        msg = await rodadaEmLote(client, params, c.signal, (s) => c.aoPesquisar?.(s), c.aoCriarLote);
        estaEmLote = Boolean(msg);
        // se o lote falhou uma vez, as rodadas seguintes vão direto
        if (!msg) lote = false;
      }
      if (!msg) {
        const stream = client.messages.stream(params, { signal: c.signal });
        fluxo = stream;
        stream.on('contentBlock', (b) => {
          if (b.type === 'server_tool_use') {
            pesquisas++;
            const inp = b.input as { query?: string; url?: string };
            c.aoPesquisar?.(inp.query ? `pesquisando "${String(inp.query).slice(0, 80)}"` : inp.url ? `lendo ${String(inp.url).slice(0, 90)}` : 'pesquisando');
          }
        });
        msg = await stream.finalMessage();
      } else {
        pesquisas += msg.content.filter((b) => b.type === 'server_tool_use').length;
      }
    } catch (e) {
      // conexão encerrada no meio da resposta: o que já veio foi cobrado
      const parcial = fluxo?.currentMessage?.usage;
      if (parcial) c.aoGastar?.(custoParaLimite(c.model, { ...USO_ZERO, entrada: parcial.input_tokens ?? 0, saida: parcial.output_tokens ?? 0, cacheGravado: parcial.cache_creation_input_tokens ?? 0, cacheLido: parcial.cache_read_input_tokens ?? 0 }));
      throw e instanceof ProviderError ? e : erroAmigavel(e);
    }
    const u = msg.usage;
    const prompt = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    maiorPrompt = Math.max(maiorPrompt, prompt);
    const desta: Uso = {
      entrada: u.input_tokens ?? 0,
      saida: u.output_tokens ?? 0,
      cacheGravado: u.cache_creation_input_tokens ?? 0,
      cacheLido: u.cache_read_input_tokens ?? 0,
      buscas: u.server_tool_use?.web_search_requests ?? 0,
      paginas: u.server_tool_use?.web_fetch_requests ?? 0,
    };
    uso = somarUso(uso, desta);
    // custo da rodada pelo uso que a API informou (com o desconto, se veio do lote)
    const c1 = custoUsd(c.model, desta, prompt, estaEmLote);
    usd = usd === null || c1 === null ? null : usd + c1;
    c.aoGastar?.(c1 ?? custoParaLimite(c.model, desta, prompt));
    if (estaEmLote) rodadasEmLote++;
    if (msg.stop_reason === 'pause_turn') {
      // a pesquisa pausou: devolve o turno ao servidor para continuar
      messages.push({ role: 'assistant', content: msg.content });
      continue;
    }
    if (msg.stop_reason === 'refusal') throw new ProviderError('Claude: o modelo recusou a solicitação. Tente outro nível.', 502, false);
    if (msg.stop_reason === 'max_tokens') throw new ProviderError('Claude: resposta truncada por limite de tokens. Reduza o volume de peças.', 502, false);
    const texto = msg.content
      .filter((b): b is Anthropic.Messages.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    if (!texto.trim()) throw new ProviderError(`Claude: resposta sem conteúdo (${msg.stop_reason ?? 'desconhecido'}).`, 502, false);
    return { texto, pesquisas, uso, maiorPrompt, usd, rodadasEmLote };
  }
  throw new ProviderError('Claude: a pesquisa não terminou (pausas demais).', 504, false);
}

/** Número de lote da API de lotes (o navegador o devolve para retomar). */
export const ID_LOTE = /^msgbatch_[A-Za-z0-9]{10,80}$/;

/** Situação de um lote retomável: ainda processando, pronto (texto, uso e custo com o desconto) ou sem resultado. */
export type SituacaoLote =
  | { situacao: 'processando' }
  | { situacao: 'pronto'; resposta: RespostaClaude }
  | { situacao: 'falhou'; motivo: string; usd?: number };

/** Resposta de um pedido do lote, com o custo já com o desconto. */
function lerResultado(r: Anthropic.Messages.MessageBatchIndividualResponse['result'], model: string): Exclude<SituacaoLote, { situacao: 'processando' }> {
  if (r.type === 'errored') return { situacao: 'falhou', motivo: `o fornecedor recusou o pedido (${redigirSegredos(r.error.error.message).slice(0, 200)})` };
  if (r.type === 'expired') return { situacao: 'falhou', motivo: 'o lote expirou sem ser processado (24 horas)' };
  if (r.type === 'canceled') return { situacao: 'falhou', motivo: 'o lote foi cancelado' };
  const msg = r.message;
  // respondeu (e foi cobrado), mesmo sem servir
  const cobrado = () => {
    const x = msg.usage;
    return custoParaLimite(model, { ...USO_ZERO, entrada: x.input_tokens ?? 0, saida: x.output_tokens ?? 0, cacheGravado: x.cache_creation_input_tokens ?? 0, cacheLido: x.cache_read_input_tokens ?? 0 }) * FATOR_LOTE;
  };
  if (msg.stop_reason === 'refusal') return { situacao: 'falhou', motivo: 'o modelo recusou a solicitação', usd: cobrado() };
  if (msg.stop_reason === 'max_tokens') return { situacao: 'falhou', motivo: 'a resposta foi truncada por limite de tokens', usd: cobrado() };
  const texto = msg.content
    .filter((x): x is Anthropic.Messages.TextBlock => x.type === 'text')
    .map((x) => x.text)
    .join('');
  if (!texto.trim()) return { situacao: 'falhou', motivo: 'a resposta veio vazia', usd: cobrado() };
  const u = msg.usage;
  const prompt = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const uso: Uso = {
    entrada: u.input_tokens ?? 0,
    saida: u.output_tokens ?? 0,
    cacheGravado: u.cache_creation_input_tokens ?? 0,
    cacheLido: u.cache_read_input_tokens ?? 0,
    buscas: u.server_tool_use?.web_search_requests ?? 0,
    paginas: u.server_tool_use?.web_fetch_requests ?? 0,
  };
  return { situacao: 'pronto', resposta: { texto, pesquisas: 0, uso, maiorPrompt: prompt, usd: custoUsd(model, uso, prompt, true), rodadasEmLote: 1 } };
}

/** Resultados de um lote, por pedido (custom_id); null enquanto processa. `modelos`: o modelo de cada pedido. */
export async function resultadosDoLote(apiKey: string, id: string, modelos: Record<string, string>): Promise<Record<string, Exclude<SituacaoLote, { situacao: 'processando' }>> | null> {
  const client = new Anthropic({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 2 });
  try {
    const b = await client.messages.batches.retrieve(id);
    if (b.processing_status !== 'ended') return null;
    const out: Record<string, Exclude<SituacaoLote, { situacao: 'processando' }>> = {};
    for await (const r of await client.messages.batches.results(id)) if (modelos[r.custom_id]) out[r.custom_id] = lerResultado(r.result, modelos[r.custom_id]!);
    for (const k of Object.keys(modelos)) out[k] ??= { situacao: 'falhou', motivo: 'o lote terminou sem resultado' };
    return out;
  } catch (e) {
    throw erroAmigavel(e);
  }
}

/** Busca o resultado de um lote retomável (pedido sem pesquisa na web: uma só rodada). */
export async function resultadoDoLote(apiKey: string, id: string, model: string): Promise<SituacaoLote> {
  return (await resultadosDoLote(apiKey, id, { pedido: model }))?.pedido ?? { situacao: 'processando' };
}

/** Pedido de um lote criado de uma vez (lote por pasta): sem pesquisa na web e sem espera pelo resultado. */
export interface PedidoDeLote {
  id: string;
  model: string;
  system: string;
  partes: ParteEntrada[];
  esforco?: 'low' | 'medium' | 'high';
}

/**
 * Cria um lote com um ou mais pedidos e devolve o número dele; o resultado é buscado depois (resultadosDoLote).
 * Sem cache: os pedidos correm juntos ou com horas de intervalo, e a gravação (25% a mais) quase nunca seria aproveitada.
 */
export async function criarLote(apiKey: string, pedidos: PedidoDeLote[]): Promise<string> {
  const client = new Anthropic({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 0 });
  try {
    const lote = await client.messages.batches.create({ requests: pedidos.map((p) => ({ custom_id: p.id, params: parametros(p.model, p.system, [{ role: 'user', content: conteudo(p.partes.map(({ cache: _, ...x }) => x)) }], p.esforco, false) })) });
    return lote.id;
  } catch (e) {
    throw erroAmigavel(e);
  }
}

/** Cancela um lote retomável (a pessoa cancelou o pedido na tela). */
export async function cancelarLote(apiKey: string, id: string): Promise<void> {
  const client = new Anthropic({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 2 });
  await client.messages.batches.cancel(id).catch(() => undefined);
}
