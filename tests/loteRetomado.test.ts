import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Lote retomável do assistente: a página fecha com o pedido 3 em lote; o lote não é cancelado, fica registrado e o
 * resultado é buscado depois pelo número. Com a chave geral, lança um valor provisório e troca pelo custo real uma vez.
 */
describe('lote retomado (pedido 3)', () => {
  const ID = 'msgbatch_abcdefghijkl123';
  let base = '';
  let admin = '';
  let pronto = false;
  const chamadas: string[] = [];

  beforeAll(async () => {
    process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
    vi.resetModules();
    const { createApp } = await import('../server/index');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const { hashSenha } = await import('../server/auth');
    const store = criarStoreMemoria();
    await store.usuarios.criar({ id: 'a1', email: 'adm@tjpr.test', nome: 'Adm', papel: 'admin', ativo: true, senhaHash: await hashSenha('senha-longa-123'), criadoEm: '', atualizadoEm: '' });
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    admin = ((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ email: 'adm@tjpr.test', senha: 'senha-longa-123' }) })).headers.get('set-cookie') ?? '').split(';')[0]!;

    const real = globalThis.fetch;
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
    const lote = (status: string) => ({
      id: ID, type: 'message_batch', processing_status: status, created_at: '', expires_at: '', ended_at: null, archived_at: null, cancel_initiated_at: null,
      request_counts: { processing: 1, succeeded: 0, errored: 0, canceled: 0, expired: 0 },
      results_url: status === 'ended' ? `https://api.anthropic.com/v1/messages/batches/${ID}/results` : null,
    });
    const itens = [{ numero: 'Questão 1', fatos: 'provas', fatosJustificativa: 'reexame' }];
    const mensagem = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: JSON.stringify({ itens }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1_000_000, output_tokens: 0 } };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('http://127.0.0.1')) return real(url, init);
      const curto = `${init?.method ?? 'GET'} ${u.replace('https://api.anthropic.com', '').split('?')[0]}`;
      chamadas.push(curto);
      if (curto === 'GET /v1/models') return json({ data: [{ type: 'model', id: 'claude-sonnet-5-5', display_name: 'Sonnet', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: null, last_id: null });
      if (curto === 'POST /v1/messages/batches') return json(lote('in_progress'));
      if (u.endsWith('/results')) return new Response(JSON.stringify({ custom_id: 'pedido', result: { type: 'succeeded', message: mensagem } }) + '\n', { status: 200 });
      if (u.endsWith('/cancel')) return json(lote('canceling'));
      if (u.includes(`/v1/messages/batches/${ID}`)) return json(lote(pronto ? 'ended' : 'in_progress'));
      throw new Error(`inesperado: ${curto}`);
    }));
  });
  afterAll(() => vi.unstubAllGlobals());

  const pedir = (url: string, corpo?: unknown, metodo = 'POST', signal?: AbortSignal) =>
    fetch(`${base}${url}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', cookie: admin }, body: corpo === undefined ? undefined : JSON.stringify(corpo), signal });
  const usado = async () => (await (await pedir('/api/chave-geral', undefined, 'GET')).json()).situacao.usadoMeuUsd as number;

  it('a página fecha com o lote em curso; a consulta traz o resultado e acerta o custo uma vez', async () => {
    await pedir('/api/admin/chave-geral', { chaves: { claude: 'sk-ant-chave-geral-0000000000' }, limiteIndividualUsd: null, limiteGeralUsd: null, niveisPermitidos: ['basico', 'intermediario', 'complexo'] }, 'PUT');
    const files = [{ name: 'a.txt', role: 'acordao', mimeType: 'text/plain', textPreview: 'Acórdão.' }];
    const questoes = [{ numero: '1', titulo: 'Danos morais', argumento: 'valor excessivo', dispositivos: 'art. 944 do CC', tema: 'nao' }];

    // envia o pedido 3 em lote e "fecha a página" assim que o número do lote chega
    const ctrl = new AbortController();
    const r = await pedir('/api/assistente/requisitos', { provider: 'claude', model: 'claude-sonnet-5-5', lote: true, files, questoes }, 'POST', ctrl.signal);
    const leitor = r.body!.getReader();
    let texto = '';
    while (!/"type":"lote"/.test(texto)) texto += new TextDecoder().decode((await leitor.read()).value);
    expect(texto).toContain(`"id":"${ID}"`);
    ctrl.abort();
    await new Promise((ok) => setTimeout(ok, 100));
    expect(chamadas.some((c) => c.endsWith('/cancel'))).toBe(false); // o lote continua no fornecedor
    expect(await usado()).toBeCloseTo(0.5); // valor provisório, enquanto o lote não é retomado

    // ainda processando
    expect(await (await pedir('/api/assistente/lote', { lote: ID, numeros: ['1'] })).json()).toMatchObject({ pronto: false, etapa: 'requisitos' });

    // pronto: o resultado vem no formato da rota original e o custo real (US$ 1, com o desconto do lote) substitui o provisório
    pronto = true;
    const fim = await (await pedir('/api/assistente/lote', { lote: ID, numeros: ['1'] })).json();
    expect(fim.pronto).toBe(true);
    expect(fim.requisitos[0]).toMatchObject({ numero: '1', fatos: 'provas' });
    expect(fim.log[0].etapa).toMatch(/lote retomado/);
    expect(await usado()).toBeCloseTo(1);
    // consultar de novo não cobra outra vez
    expect((await (await pedir('/api/assistente/lote', { lote: ID, numeros: ['1'] })).json()).pronto).toBe(true);
    expect(await usado()).toBeCloseTo(1);
  });

  it('número inválido ou desconhecido; cancelar pela tela cancela no fornecedor', async () => {
    expect((await pedir('/api/assistente/lote', { lote: 'qualquer-coisa' })).status).toBe(400);
    expect((await pedir('/api/assistente/lote', { lote: 'msgbatch_naoexiste0000' })).status).toBe(404);
    expect((await pedir('/api/assistente/lote/cancelar', { lote: ID })).status).toBe(200);
    expect(chamadas).toContain(`POST /v1/messages/batches/${ID}/cancel`);
  });
});
