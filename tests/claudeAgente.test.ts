import { afterEach, describe, expect, it, vi } from 'vitest';
import { ajustarTempoLote, chamarClaude, resultadoDoLote } from '../server/providers/claudeAgente';
import { DOMINIOS_PESQUISA } from '../shared/agente';

/** Resposta SSE mínima da API de mensagens com um bloco de texto. */
function sse(texto: string, stop: string, content: Array<Record<string, unknown>> = []) {
  const ev = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  const blocos = content.map((b, i) => ev('content_block_start', { type: 'content_block_start', index: i, content_block: b }) + ev('content_block_stop', { type: 'content_block_stop', index: i })).join('');
  const k = content.length;
  const corpo =
    ev('message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }) +
    blocos +
    ev('content_block_start', { type: 'content_block_start', index: k, content_block: { type: 'text', text: '' } }) +
    ev('content_block_delta', { type: 'content_block_delta', index: k, delta: { type: 'text_delta', text: texto } }) +
    ev('content_block_stop', { type: 'content_block_stop', index: k }) +
    ev('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }) +
    ev('message_stop', { type: 'message_stop' });
  return new Response(corpo, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('Claude no agente (SDK)', () => {
  it('pesquisa só nos domínios oficiais, retoma a pausa e devolve o texto final', async () => {
    const corpos: any[] = [];
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        corpos.push(JSON.parse(String(init.body)));
        n++;
        return n === 1
          ? sse('', 'pause_turn', [{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'Tema 466 STJ' } }])
          : sse('{"ok":true}', 'end_turn');
      }),
    );
    const pesquisas: string[] = [];
    const r = await chamarClaude({ apiKey: 'sk-teste', model: 'claude-opus-5-5', system: 'S', partes: [{ kind: 'text', text: 'autos' }], buscas: 5, paginas: 7, aoPesquisar: (d) => pesquisas.push(d) });
    expect(r.texto).toBe('{"ok":true}');
    expect(corpos).toHaveLength(2);
    const tools = corpos[0].tools;
    expect(tools.map((t: { type: string }) => t.type)).toEqual(['web_search_20260209', 'web_fetch_20260209']);
    expect(tools[0].allowed_domains).toEqual(DOMINIOS_PESQUISA);
    expect(tools[1].max_uses).toBe(7);
    expect(corpos[0].system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(corpos[1].messages.at(-1).role).toBe('assistant'); // o turno pausado volta para continuar
    expect(pesquisas[0]).toMatch(/Tema 466/);
  });

  it('Haiku usa as versões básicas das ferramentas; sem pesquisa, não manda ferramentas', async () => {
    const corpos: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => (corpos.push(JSON.parse(String(init.body))), sse('{}', 'end_turn'))));
    await chamarClaude({ apiKey: 'sk-teste', model: 'claude-haiku-5-5', system: 'S', partes: [{ kind: 'text', text: 'x' }], buscas: 2, paginas: 2 });
    await chamarClaude({ apiKey: 'sk-teste', model: 'claude-opus-5-5', system: 'S', partes: [{ kind: 'text', text: 'x' }], buscas: 0, paginas: 0 });
    expect(corpos[0].tools.map((t: { type: string }) => t.type)).toEqual(['web_search_20250305', 'web_fetch_20250910']);
    expect(corpos[1].tools).toBeUndefined();
  });

  it('ponto de cache explícito no fim das peças (parte marcada) e cache automático da conversa', async () => {
    const corpos: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => (corpos.push(JSON.parse(String(init.body))), sse('{}', 'end_turn'))));
    await chamarClaude({
      apiKey: 'sk-teste',
      model: 'claude-opus-5-5',
      system: 'S',
      partes: [{ kind: 'text', text: 'peças' }, { kind: 'text', text: '</fim>', cache: true }, { kind: 'text', text: 'tarefa' }],
      buscas: 0,
      paginas: 0,
    });
    const blocos = corpos[0].messages[0].content;
    expect(blocos.map((b: { cache_control?: unknown }) => Boolean(b.cache_control))).toEqual([false, true, false]);
    expect(corpos[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(blocos[1].cache).toBeUndefined(); // o marcador interno não vai para a API
  });

  describe('envio em lote', () => {
    const lote = (status: string) => ({
      id: 'msgbatch_1', type: 'message_batch', processing_status: status, created_at: '', expires_at: '', ended_at: null, archived_at: null, cancel_initiated_at: null,
      request_counts: { processing: 1, succeeded: 0, errored: 0, canceled: 0, expired: 0 },
      results_url: status === 'ended' ? 'https://api.anthropic.com/v1/messages/batches/msgbatch_1/results' : null,
    });
    const mensagem = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: '{"ok":true}' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1_000_000, output_tokens: 0 } };
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });

    it('envia em lote, espera terminar e cobra metade do preço dos tokens', async () => {
      ajustarTempoLote({ consultaMs: 1 });
      const chamadas: string[] = [];
      let consultas = 0;
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const u = String(url);
        chamadas.push(`${init.method ?? 'GET'} ${u.replace('https://api.anthropic.com', '')}`);
        if (u.endsWith('/v1/messages/batches') && init.method === 'POST') {
          const corpo = JSON.parse(String(init.body));
          expect(corpo.requests[0].params.stream).toBeUndefined();
          expect(corpo.requests[0].params.model).toBe('claude-sonnet-5-5');
          return json(lote('in_progress'));
        }
        if (u.endsWith('/results')) return new Response(JSON.stringify({ custom_id: 'pedido', result: { type: 'succeeded', message: mensagem } }) + '\n', { status: 200 });
        if (u.includes('/v1/messages/batches/msgbatch_1')) return json(lote(++consultas >= 2 ? 'ended' : 'in_progress'));
        throw new Error(`inesperado: ${u}`);
      }));
      const r = await chamarClaude({ apiKey: 'sk-teste', model: 'claude-sonnet-5-5', system: 'S', partes: [{ kind: 'text', text: 'x' }], buscas: 0, paginas: 0, lote: true });
      expect(r.texto).toBe('{"ok":true}');
      expect(r.rodadasEmLote).toBe(1);
      expect(r.usd).toBeCloseTo(1); // Sonnet 5.5: US$ 2 por milhão de tokens de entrada, pela metade
      expect(chamadas.some((c) => c.startsWith('POST /v1/messages?') || c === 'POST /v1/messages')).toBe(false);
    });

    it('se o lote demora, cancela e envia direto, com o preço cheio', async () => {
      ajustarTempoLote({ consultaMs: 1, esperaMs: 0 });
      const chamadas: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const u = String(url).replace('https://api.anthropic.com', '');
        chamadas.push(`${init.method ?? 'GET'} ${u.split('?')[0]}`);
        if (u === '/v1/messages/batches' && init.method === 'POST') return json(lote('in_progress'));
        if (u.endsWith('/cancel')) return json(lote('canceling'));
        if (u.endsWith('/results')) return new Response(JSON.stringify({ custom_id: 'pedido', result: { type: 'canceled' } }) + '\n', { status: 200 });
        if (u.startsWith('/v1/messages/batches/msgbatch_1')) return json(lote(chamadas.some((c) => c.endsWith('/cancel')) ? 'ended' : 'in_progress'));
        return sse('{"direto":true}', 'end_turn');
      }));
      const avisos: string[] = [];
      const r = await chamarClaude({ apiKey: 'sk-teste', model: 'claude-opus-5-5', system: 'S', partes: [{ kind: 'text', text: 'x' }], buscas: 0, paginas: 0, lote: true, aoPesquisar: (a) => avisos.push(a) });
      expect(r.texto).toBe('{"direto":true}');
      expect(r.rodadasEmLote).toBe(0);
      expect(chamadas).toContain('POST /v1/messages/batches/msgbatch_1/cancel');
      expect(chamadas.at(-1)).toBe('POST /v1/messages');
      expect(avisos.some((a) => /enviando direto/.test(a))).toBe(true);
      ajustarTempoLote({ esperaMs: 600_000 });
    });

    it('lote retomável: avisa o número, não envia direto após a espera e não cancela se a conexão cai', async () => {
      ajustarTempoLote({ consultaMs: 1, esperaMs: 0 });
      const chamadas: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const u = String(url).replace('https://api.anthropic.com', '');
        chamadas.push(`${init.method ?? 'GET'} ${u.split('?')[0]}`);
        if (u === '/v1/messages/batches' && init.method === 'POST') return json(lote('in_progress'));
        if (u.startsWith('/v1/messages/batches/msgbatch_1')) return json(lote('in_progress'));
        throw new Error(`inesperado: ${u}`);
      }));
      const ids: string[] = [];
      const ctrl = new AbortController();
      const p = chamarClaude({ apiKey: 'sk-teste', model: 'claude-opus-5-5', system: 'S', partes: [{ kind: 'text', text: 'x' }], buscas: 0, paginas: 0, lote: true, signal: ctrl.signal, aoCriarLote: (id) => ids.push(id) });
      await new Promise((ok) => setTimeout(ok, 30));
      ctrl.abort();
      await expect(p).rejects.toThrow(/cancelada/);
      expect(ids).toEqual(['msgbatch_1']);
      expect(chamadas.some((c) => c.endsWith('/cancel'))).toBe(false);
      expect(chamadas.some((c) => c === 'POST /v1/messages')).toBe(false);
      ajustarTempoLote({ esperaMs: 600_000 });
    });

    it('consulta de lote retomado: processando, depois pronto com o custo do lote', async () => {
      let pronto = false;
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const u = String(url);
        if (u.endsWith('/results')) return new Response(JSON.stringify({ custom_id: 'pedido', result: { type: 'succeeded', message: mensagem } }) + '\n', { status: 200 });
        if (u.includes('/v1/messages/batches/msgbatch_1')) return json(lote(pronto ? 'ended' : 'in_progress'));
        throw new Error(`inesperado: ${u}`);
      }));
      expect(await resultadoDoLote('sk-teste', 'msgbatch_1', 'claude-sonnet-5-5')).toEqual({ situacao: 'processando' });
      pronto = true;
      const r = await resultadoDoLote('sk-teste', 'msgbatch_1', 'claude-sonnet-5-5');
      expect(r.situacao).toBe('pronto');
      if (r.situacao === 'pronto') {
        expect(r.resposta.texto).toBe('{"ok":true}');
        expect(r.resposta.usd).toBeCloseTo(1);
      }
    });
  });
});
