import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { cifrar, decifrar } from '../server/chaveGeral';
import { nivelDoModelo } from '../shared/modelos';
import { custoParaLimite, USO_ZERO } from '../shared/custos';

describe('chave geral: cifragem e níveis', () => {
  it('cifra com AES-GCM, ligada ao fornecedor, e não guarda o texto da chave', () => {
    const c = cifrar('AIzaChaveSecreta123456', 'gemini');
    expect(c).not.toContain('ChaveSecreta');
    expect(decifrar(c, 'gemini')).toBe('AIzaChaveSecreta123456');
    expect(decifrar(c, 'claude')).toBeNull(); // a cifra de um fornecedor não abre para outro
    const adulterada = c.slice(0, -2) + (c.endsWith('A') ? 'BB' : 'AA');
    expect(decifrar(adulterada, 'gemini')).toBeNull();
  });
  it('classifica modelos por nível e mede GPT com preço de referência', () => {
    expect(nivelDoModelo('claude', 'claude-opus-5-5')).toBe('complexo');
    expect(nivelDoModelo('gemini', 'gemini-3.5-flash-lite')).toBe('basico');
    expect(nivelDoModelo('gemini', 'gemini-3.1-pro-preview')).toBe('complexo');
    expect(nivelDoModelo('gpt', 'modelo-desconhecido')).toBeNull();
    expect(custoParaLimite('gpt-5.4-mini', { ...USO_ZERO, entrada: 1_000_000 })).toBe(5);
  });
});

describe('chave geral: troca da mestra e registros ilegíveis', () => {
  const A = 'a'.repeat(40);
  const B = 'b'.repeat(40);
  it('criar a CHAVE_MESTRA ou trocá-la (com a anterior informada) não perde as chaves', async () => {
    const { criarChaveGeral } = await import('../server/chaveGeral');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const store = criarStoreMemoria();
    try {
      vi.stubEnv('CHAVE_MESTRA', '');
      vi.stubEnv('SESSION_SECRET', A);
      await criarChaveGeral(store).alterar({ chaves: { claude: 'sk-chave-do-tribunal' } }, 'Adm');
      // cria a mestra própria: a chave abre com a antiga e é cifrada de novo
      vi.stubEnv('CHAVE_MESTRA', B);
      expect(await criarChaveGeral(store).chave('claude')).toBe('sk-chave-do-tribunal');
      // agora o segredo de sessão pode mudar
      vi.stubEnv('SESSION_SECRET', 'c'.repeat(40));
      expect(await criarChaveGeral(store).chave('claude')).toBe('sk-chave-do-tribunal');
      // troca da mestra, com e sem a anterior
      vi.stubEnv('CHAVE_MESTRA', 'd'.repeat(40));
      expect(await criarChaveGeral(store).chave('claude')).toBeUndefined();
      vi.stubEnv('CHAVE_MESTRA_ANTERIOR', B);
      expect(await criarChaveGeral(store).chave('claude')).toBe('sk-chave-do-tribunal');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('consumo ou limites ilegíveis param a chave geral, em vez de valer como zero', async () => {
    const { criarChaveGeral, mesAtual } = await import('../server/chaveGeral');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const store = criarStoreMemoria();
    const cg = criarChaveGeral(store);
    await cg.alterar({ limiteGeralUsd: 10 }, 'Adm');
    const doc = `uso-chave-geral-${mesAtual()}`;
    await store.sistema.alterar(doc, () => ({ valor: { total: 'x' }, resultado: undefined }));
    const r = await cg.reservar('u1');
    expect(r.ok).toBe(false);
    expect((await cg.situacao('u1')).consumoIlegivel).toBe(true);
    await cg.liquidar({ id: 'z', mes: mesAtual(), usuario: 'u1' }, 1);
    expect(await store.sistema.ler(doc)).toEqual({ total: 'x' }); // não sobrescreve o que não entendeu
    await cg.alterar({ zerarConsumoIlegivel: true }, 'Adm');
    expect((await cg.reservar('u1')).ok).toBe(true);
    // limite corrompido: desligada, sem perder o resto
    await store.sistema.alterar('chave-geral', (v) => ({ valor: { ...(v as object), limiteGeralUsd: 'dez' }, resultado: undefined }));
    const cfg = await criarChaveGeral(store).config();
    expect(cfg).toMatchObject({ habilitada: false, limiteGeralUsd: null, atualizadoPor: 'Adm' });
  });
});

describe('chave geral: API', () => {
  let base = '';
  let admin = '';
  let assessor = '';
  const chavesRecebidas: string[] = [];

  beforeAll(async () => {
    process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
    vi.resetModules();
    const { createApp } = await import('../server/index');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const { hashSenha } = await import('../server/auth');
    const store = criarStoreMemoria();
    const h = await hashSenha('senha-longa-123');
    await store.usuarios.criar({ id: 'a1', email: 'adm@tjpr.test', nome: 'Adm', papel: 'admin', ativo: true, senhaHash: h, criadoEm: '', atualizadoEm: '' });
    await store.usuarios.criar({ id: 's1', email: 'bia@tjpr.test', nome: 'Bia', papel: 'assessor', ativo: true, senhaHash: h, criadoEm: '', atualizadoEm: '' });
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const login = async (email: string) =>
      ((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ email, senha: 'senha-longa-123' }) })).headers.get('set-cookie') ?? '').split(';')[0];
    admin = await login('adm@tjpr.test');
    assessor = await login('bia@tjpr.test');

    // provedor simulado: 1 milhão de tokens de entrada por resposta (Gemini Flash: US$ 0,75)
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith('http://127.0.0.1')) return real(url, init);
      if (/\/models\?/.test(String(url))) return new Response(JSON.stringify({ models: [] }), { status: 200 });
      chavesRecebidas.push(String((init?.headers as Record<string, string>)?.['x-goog-api-key']));
      const corpo = String(init?.body ?? '');
      const itens = /Campos do formato: documentosLidos/.test(corpo)
        ? [{ documentosLidos: 'a.txt', autos: '0000001-00.2024.8.16.0001' }]
        : [{ titulo: 'Danos morais', argumento: 'valor excessivo', dispositivos: 'art. 944 do CC', tema: 'nao' }];
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ itens }) }] } }], usageMetadata: { promptTokenCount: 1_000_000, candidatesTokenCount: 0 } }), { status: 200 });
    }));
  });

  const pedir = (metodo: string, url: string, cookie: string, corpo?: unknown, extra: Record<string, string> = {}) =>
    fetch(`${base}${url}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', cookie, ...extra }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const exame = { provider: 'gemini', model: 'nivel:intermediario', files: [{ name: 'a.txt', role: 'acordao', mimeType: 'text/plain', textPreview: 'Acórdão.' }] };
  const ultima = async (r: Response) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l)).at(-1);

  it('só o administrador configura; a chave nunca volta ao navegador', async () => {
    expect((await pedir('PUT', '/api/admin/chave-geral', assessor, { habilitada: false })).status).toBe(403);
    expect((await pedir('GET', '/api/admin/chave-geral', assessor)).status).toBe(403);
    expect((await pedir('GET', '/api/admin/bases-stj', assessor)).status).toBe(403);
    expect((await pedir('POST', '/api/admin/sumulas-stj', assessor)).status).toBe(403);
    expect((await pedir('POST', '/api/admin/jurisprudencia-stj', assessor)).status).toBe(403);
    const r = await pedir('PUT', '/api/admin/chave-geral', admin, { chaves: { gemini: 'AIzaChaveGeralDoTribunal9876' }, limiteIndividualUsd: 1, limiteGeralUsd: 10 });
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).not.toContain('ChaveGeralDoTribunal');
    expect(JSON.parse(texto).chaveGeral.chaves.gemini).toMatchObject({ origem: 'painel', final: '9876', valida: true });
    expect((await (await fetch(`${base}/api/config`)).json()).serverKeys).toEqual(['gemini']);
    expect((await pedir('PUT', '/api/admin/chave-geral', admin, { niveisPermitidos: [] })).status).toBe(400);
  });

  it('mede o consumo da chave geral, mostra a todos e bloqueia ao atingir o limite individual', async () => {
    const ini = await ultima(await pedir('POST', '/api/assistente/inicio', assessor, exame));
    expect(ini.type).toBe('result');
    expect(chavesRecebidas.at(-1)).toBe('AIzaChaveGeralDoTribunal9876');
    const s = (await (await pedir('GET', '/api/chave-geral', assessor)).json()).situacao;
    expect(s.usadoMeuUsd).toBeCloseTo(1.5); // dois pedidos (dados e triagem), US$ 0,75 cada
    expect(s.usadoGeralUsd).toBeCloseTo(1.5);
    expect(s.restanteMeuUsd).toBe(0);
    expect(s.restanteGeralUsd).toBeCloseTo(8.5);
    const bloqueado = await pedir('POST', '/api/assistente/inicio', assessor, exame);
    expect(bloqueado.status).toBe(429);
    expect((await bloqueado.json()).error).toMatch(/seu limite mensal/);
    // com a própria chave, o limite não se aplica nem é consumido
    const proprio = await ultima(await pedir('POST', '/api/assistente/inicio', assessor, exame, { 'x-llm-api-key': 'AIzaChaveDaBia0000000' }));
    expect(proprio.type).toBe('result');
    expect((await (await pedir('GET', '/api/chave-geral', assessor)).json()).situacao.usadoMeuUsd).toBeCloseTo(1.5);
    // o administrador vê o consumo por usuário
    const adm = (await (await pedir('GET', '/api/admin/chave-geral', admin)).json()).chaveGeral;
    expect(adm.uso.porUsuario[0]).toMatchObject({ nome: 'Bia', pedidos: 1 });
  });

  it('desabilitada pelo administrador, a chave geral deixa de ser usada', async () => {
    await pedir('PUT', '/api/admin/chave-geral', admin, { habilitada: false });
    expect((await (await fetch(`${base}/api/config`)).json()).serverKeys).toEqual([]);
    const r = await pedir('POST', '/api/assistente/inicio', admin, exame);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/chave de API/);
  });

  it('nível não liberado vale só para a chave geral; com a própria chave, o usuário escolhe à vontade', async () => {
    await pedir('PUT', '/api/admin/chave-geral', admin, { habilitada: true, niveisPermitidos: ['basico', 'intermediario'], limiteIndividualUsd: null });
    expect((await (await fetch(`${base}/api/config`)).json()).niveisPermitidos).toEqual(['basico', 'intermediario']);
    const geral = await ultima(await pedir('POST', '/api/assistente/inicio', admin, { ...exame, model: 'nivel:complexo' }));
    expect(geral.type).toBe('error');
    expect(geral.error).toMatch(/Complexo foi desabilitado/);
    const proprio = await ultima(await pedir('POST', '/api/assistente/inicio', admin, { ...exame, model: 'nivel:complexo' }, { 'x-llm-api-key': 'AIzaChaveDoAdm0000000' }));
    expect(proprio.type).toBe('result');
    const ok = await ultima(await pedir('POST', '/api/assistente/inicio', admin, { ...exame, model: 'nivel:basico' }));
    expect(ok.type).toBe('result');
  });
});
