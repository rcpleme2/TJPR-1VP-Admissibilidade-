import { afterEach, describe, expect, it, vi } from 'vitest';
import { chamarClaude } from '../server/providers/claudeAgente';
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
});
