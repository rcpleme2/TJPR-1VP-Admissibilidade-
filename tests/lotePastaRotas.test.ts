import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/** Rotas do lote por pasta: criação sem espera, consulta de vários lotes, custo provisório e dono do lote. */
describe('lote por pasta (rotas)', () => {
  let base = '';
  const cookies: Record<string, string> = {};
  const criados: Array<{ requests: Array<{ custom_id: string; params: any }> }> = [];
  let pronto = false;
  let recusar = false;

  beforeAll(async () => {
    process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
    vi.resetModules();
    const { createApp } = await import('../server/index');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const { hashSenha } = await import('../server/auth');
    const store = criarStoreMemoria();
    const senhaHash = await hashSenha('senha-longa-123');
    for (const [id, papel] of [['a1', 'admin'], ['b2', 'assessor']] as const) await store.usuarios.criar({ id, email: `${id}@tjpr.test`, nome: id, papel, ativo: true, senhaHash, criadoEm: '', atualizadoEm: '' });
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    for (const id of ['a1', 'b2'])
      cookies[id] = ((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ email: `${id}@tjpr.test`, senha: 'senha-longa-123' }) })).headers.get('set-cookie') ?? '').split(';')[0]!;

    const real = globalThis.fetch;
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    const lote = (id: string, status: string) => ({ id, type: 'message_batch', processing_status: status, created_at: '', expires_at: '', ended_at: null, archived_at: null, cancel_initiated_at: null, request_counts: {}, results_url: `https://api.anthropic.com/v1/messages/batches/${id}/results` });
    const msg = (itens: unknown, tokens: number) => ({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: JSON.stringify({ itens }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: tokens, output_tokens: 0 } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('http://127.0.0.1')) return real(url, init);
      if (!u.startsWith('https://api.anthropic.com')) throw new Error('sem rede');
      if (u.includes('/v1/models')) return json({ data: [{ type: 'model', id: 'claude-sonnet-5-5', display_name: 'Sonnet', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: null, last_id: null });
      if (init?.method === 'POST' && /\/batches(\?|$)/.test(u)) {
        if (recusar) return json({ type: 'error', error: { type: 'rate_limit_error', message: 'x' } }, 429);
        criados.push(JSON.parse(String(init.body)));
        return json(lote(`msgbatch_pasta00000${criados.length}`, 'in_progress'));
      }
      const id = u.match(/msgbatch_\w+/)![0];
      if (u.includes('/results')) {
        const pedidos = criados[Number(id.at(-1)) - 1]!.requests.map((r) => r.custom_id);
        const itens: Record<string, unknown> = { dados: [{ autos: '1', decisao: 'acordao' }], triagem: [{ titulo: 'Juros', dispositivos: 'art. 406 do CC', tema: 'não' }], pedido: [{ numero: '1', fatos: 'provas' }] };
        // a ordem dos resultados não é garantida
        return new Response(pedidos.reverse().map((p) => JSON.stringify({ custom_id: p, result: { type: 'succeeded', message: msg(itens[p], 500_000) } })).join('\n') + '\n');
      }
      return json(lote(id, pronto ? 'ended' : 'in_progress'));
    }));
  });
  afterAll(() => vi.unstubAllGlobals());

  const pedir = (url: string, corpo?: unknown, metodo = 'POST', quem = 'a1') =>
    fetch(`${base}${url}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', cookie: cookies[quem]! }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const usado = async () => (await (await pedir('/api/chave-geral', undefined, 'GET')).json()).situacao.usadoMeuUsd as number;
  const files = [{ name: 'a.md', role: 'acordao', mimeType: 'text/plain', textPreview: 'Acórdão.' }, { name: 'r.md', role: 'recurso_especial', mimeType: 'text/plain', textPreview: 'Recurso.' }];
  const pedido = { provider: 'claude', model: 'claude-sonnet-5-5', files };

  it('envia, consulta e troca o custo previsto pelo real', async () => {
    expect((await pedir('/api/assistente/pasta/enviar', { etapa: 'inicio', pedido })).status).toBe(400); // sem chave
    await pedir('/api/admin/chave-geral', { chaves: { claude: 'sk-ant-chave-geral-0000000000' }, limiteIndividualUsd: null, limiteGeralUsd: null, niveisPermitidos: ['basico', 'intermediario', 'complexo'] }, 'PUT');
    const r = await pedir('/api/assistente/pasta/enviar', { etapa: 'inicio', pedido });
    const { id } = await r.json();
    expect(r.status).toBe(200);
    expect(criados[0]!.requests.map((x) => x.custom_id)).toEqual(['dados', 'triagem']);
    expect(JSON.stringify(criados[0])).not.toContain('cache_control');
    expect(criados[0]!.requests[1]!.params.tools).toBeUndefined();
    const previsto = await usado();
    expect(previsto).toBeGreaterThan(0);
    expect(previsto).toBeLessThan(0.5);

    const consultar = async (quem = 'a1') => (await (await pedir('/api/assistente/pasta/consultar', { lotes: [{ lote: id }] }, 'POST', quem)).json()).resultados[0];
    expect(await consultar()).toMatchObject({ situacao: 'processando' });
    pronto = true;
    expect(await consultar('b2')).toMatchObject({ situacao: 'falhou' }); // lote de outra pessoa
    const fim = await consultar();
    expect(fim).toMatchObject({ situacao: 'pronto', resultado: { dados: { autos: '1' }, questoes: [{ numero: '1', tema: 'nao' }] } });
    expect(fim.resultado.log).toHaveLength(2);
    // 2 × 500 mil tokens de entrada a US$ 2/milhão, com o desconto do lote
    expect(await usado()).toBeCloseTo(1);
    await consultar();
    expect(await usado()).toBeCloseTo(1);

    const req = await (await pedir('/api/assistente/pasta/enviar', { etapa: 'requisitos', pedido: { ...pedido, questoes: fim.resultado.questoes } })).json();
    const fim2 = (await (await pedir('/api/assistente/pasta/consultar', { lotes: [{ lote: req.id, numeros: ['1'] }, { lote: 'msgbatch_naoexiste0000' }] })).json()).resultados;
    expect(fim2[0]).toMatchObject({ situacao: 'pronto', resultado: { requisitos: [{ numero: '1', fatos: 'provas' }] } });
    expect(fim2[1]).toMatchObject({ situacao: 'falhou' });
  });

  it('recusa do fornecedor não gera cobrança nem reserva presa', async () => {
    const antes = await usado();
    recusar = true;
    expect((await pedir('/api/assistente/pasta/enviar', { etapa: 'inicio', pedido })).status).toBe(429);
    recusar = false;
    expect(await usado()).toBeCloseTo(antes);
    expect((await pedir('/api/assistente/pasta/enviar', { etapa: 'inicio', pedido: { ...pedido, provider: 'gemini' } })).status).toBe(400);
  });

  it('registro criado com acesso restrito não aparece para os outros', async () => {
    const { exemploAssistente } = await import('../server/exemploAssistente');
    const dados = exemploAssistente();
    dados.dados.autos = '0004521-56.2022.8.16.0014';
    const r = await pedir('/api/casos', { dados, restrito: true });
    expect(r.status).toBe(201);
    const { caso } = await r.json();
    expect(caso.acesso).toEqual({ restrito: true, autorizados: [] });
    expect((await pedir(`/api/casos/${caso.id}`, undefined, 'GET', 'b2')).status).not.toBe(200);
  });
});
