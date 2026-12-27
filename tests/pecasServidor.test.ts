import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CAMPOS_DADOS, CAMPOS_TRIAGEM, ResultadoAssistenteSchema } from '../shared/assistente';
import { gravarPecas, guardaPecas, lerPecas } from '../server/pecas';
import { criarStoreMemoria } from '../server/store/memory';

process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
const vazio = (cs: readonly string[]) => Object.fromEntries(cs.map((c) => [c, '']));
const registro = (anonimizado: boolean) => {
  const dados = { ...vazio(CAMPOS_DADOS), autos: '0008645-47.2026.8.16.0045', recorrente: '[RECORRENTE 1]', recorrido: '[RECORRIDO 1]' };
  const questoes = [{ ...vazio(CAMPOS_TRIAGEM), numero: '1', titulo: 'Juros' }];
  return ResultadoAssistenteSchema.parse({
    versao: 3, prejudicial: null, documentos: [{ nome: 'acordao.md', tipo: 'acordao' }, { nome: 'resp.pdf', tipo: 'recurso_especial' }], dados, questoes, ia: { dados, questoes }, conferidos: {}, log: [],
    meta: { provedor: 'claude', modelo: 'm', geradoEm: '2026-12-27T00:00:00.000Z' }, ...(anonimizado ? { anonimizacao: { resumo: 'abc' } } : {}),
  });
};

describe('prazo e local das peças no servidor', () => {
  afterEach(() => {
    delete process.env.STORE;
    delete process.env.FIRESTORE_LOCAL;
  });
  it('guarda por 20 dias, recusa o vencido e apaga', async () => {
    const s = criarStoreMemoria();
    const em = new Date('2026-12-01T00:00:00Z');
    const { expiraEm } = await gravarPecas(s, 'x', [{ texto: 'texto [RECORRENTE 1]' }], em);
    expect(expiraEm).toBe('2026-12-21T00:00:00.000Z');
    expect((await lerPecas(s, 'x', new Date('2026-12-20T23:59:00Z')))?.pecas[0].texto).toBe('texto [RECORRENTE 1]');
    expect(await lerPecas(s, 'x', new Date('2026-12-21T00:00:00Z'))).toBeNull();
    expect((await s.espaco()).pecas.itens).toBe(1);
    expect(await s.pecas.limpar(new Date('2026-12-21T00:00:00Z'))).toBe(1);
    expect((await s.espaco()).pecas).toEqual({ itens: 0, bytes: 0 });
  });
  it('com o Firestore, só guarda com o banco no Brasil', () => {
    process.env.STORE = 'firestore';
    expect(guardaPecas()).toBe(false);
    process.env.FIRESTORE_LOCAL = 'us-central1';
    expect(guardaPecas()).toBe(false);
    process.env.FIRESTORE_LOCAL = 'southamerica-east1';
    expect(guardaPecas()).toBe(true);
  });
});

describe('rotas das peças, do custo e da manutenção', () => {
  let base = '';
  let admin = '';
  let assessor = '';
  let store: Awaited<ReturnType<typeof criarStoreMemoria>>;
  let idAssessor = '';
  const entrar = async (email: string, senha: string) => (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email, senha }) })).headers.get('set-cookie')!.split(';')[0];
  const pedir = (metodo: string, rota: string, cookie: string, corpo?: unknown) => fetch(base + rota, { method: metodo, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: cookie }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
  beforeAll(async () => {
    const { createApp } = await import('../server/index');
    const { hashSenha } = await import('../server/auth');
    store = criarStoreMemoria();
    for (const [email, papel] of [['a@t.test', 'admin'], ['b@t.test', 'assessor']] as const) await store.usuarios.criar({ id: papel, email, nome: email, papel, ativo: true, senhaHash: await hashSenha('senha-longa-1234'), criadoEm: '', atualizadoEm: '' });
    idAssessor = (await store.usuarios.listar()).find((u) => u.email === 'b@t.test')!.id;
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    admin = await entrar('a@t.test', 'senha-longa-1234');
    assessor = await entrar('b@t.test', 'senha-longa-1234');
  });
  const criar = async (r: unknown) => (await (await pedir('POST', '/api/casos', admin, { dados: r })).json()).caso?.id;

  it('guarda o texto com marcas, também de registro restrito, só para quem tem acesso, e apaga com o registro', async () => {
    const id = await criar(registro(true));
    expect(id).toBeTruthy();
    const corpo = { pecas: [{ texto: 'O [RECORRENTE 1] recorre.', paginas: 3 }, { texto: '' }] };
    expect((await pedir('PUT', `/api/casos/${id}/pecas`, admin, corpo)).status).toBe(200);
    expect((await (await pedir('GET', `/api/casos/${id}/pecas`, assessor)).json()).pecas).toEqual(corpo.pecas);
    expect((await pedir('PUT', `/api/casos/${id}/acesso`, admin, { restrito: true, autorizados: [] })).status).toBe(200);
    expect((await pedir('PUT', `/api/casos/${id}/pecas`, admin, corpo)).status).toBe(200);
    expect((await pedir('GET', `/api/casos/${id}/pecas`, assessor)).status).toBe(403);
    // CPF no texto e número errado de peças: recusados
    const comCpf = await pedir('PUT', `/api/casos/${id}/pecas`, admin, { pecas: [{ texto: 'CPF 529.982.247-25' }, { texto: '' }] });
    expect(comCpf.status).toBe(400);
    expect(await comCpf.text()).not.toContain('529.982');
    expect((await pedir('PUT', `/api/casos/${id}/pecas`, admin, { pecas: [{ texto: 'x' }] })).status).toBe(400);
    expect((await pedir('DELETE', `/api/casos/${id}`, admin)).status).toBe(200);
    expect(await store.pecas.ler(id)).toBeNull();
  });
  it('não guarda peças de exame sem anonimização', async () => {
    const id = await criar(registro(false));
    expect((await pedir('PUT', `/api/casos/${id}/pecas`, admin, { pecas: [{ texto: 'a' }, { texto: 'b' }] })).status).toBe(400);
  });
  it('custo de todos os usuários, geral e próprio, só para o administrador', async () => {
    const { criarChaveGeral, mesAtual } = await import('../server/chaveGeral');
    const g = criarChaveGeral(store);
    await g.somarProprio(idAssessor, 0.5);
    await g.somarProprio(idAssessor, 0.25);
    await g.somarProprio(idAssessor, 0);
    await g.ajustar(idAssessor, mesAtual(), 1);
    expect((await pedir('GET', '/api/admin/uso', assessor)).status).toBe(403);
    const r = await (await pedir('GET', '/api/admin/uso', admin)).json();
    expect(r.gasto.usuarios).toHaveLength(2);
    expect(r.gasto.usuarios[0]).toMatchObject({ nome: 'b@t.test', propriaUsd: 0.75, geralUsd: 1 });
    expect(r.gasto).toMatchObject({ propriaUsd: 0.75, geralUsd: 1, ilegivel: false });
    expect(r.espaco).toMatchObject({ dias: 20, guardaPecas: true });
  });
  it('em manutenção, lê e não grava', async () => {
    process.env.MANUTENCAO = '1';
    try {
      expect((await pedir('POST', '/api/casos', admin, { dados: registro(true) })).status).toBe(503);
      expect((await pedir('GET', '/api/casos', admin)).status).toBe(200);
    } finally {
      delete process.env.MANUTENCAO;
    }
  });
});
