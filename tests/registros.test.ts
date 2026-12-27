import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it } from 'vitest';
import sample from '../server/fixtures/sample-case.json';
import { resumirAlteracoes, validarCNJ, type RegistroDados } from '../shared/registro';
import { enriquecer } from '../server/analyze';
import crypto from 'node:crypto';
import { criarSessao, hashSenha, lerCookies, lerSessao, sessaoConfere, sessaoParaRenovar, verificarSenha } from '../server/auth';
import { criarStoreMemoria } from '../server/store/memory';
import type { AdmissibilityAnalysisResult, ModelOutput } from '../shared/schema';

process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
const dadosBase = (): AdmissibilityAnalysisResult => enriquecer(sample as unknown as ModelOutput, { provedor: 'gemini', modelo: 'x', geradoEm: '2026-11-12T00:00:00.000Z' });

describe('validação do número do processo (CNJ)', () => {
  it('confere o dígito verificador', () => {
    expect(validarCNJ('0008645-47.2026.8.16.0045').valido).toBe(true);
    expect(validarCNJ('0010045-96.2026.8.16.0045').valido).toBe(true);
    expect(validarCNJ('0008645-48.2026.8.16.0045').valido).toBe(false);
    expect(validarCNJ('123').valido).toBe(false);
    expect(validarCNJ(dadosBase().processo.numero).valido).toBe(true); // exemplo do sistema
  });
});

describe('senhas e sessões', () => {
  it('faz hash com sal e verifica', async () => {
    const h = await hashSenha('uma-senha-bem-longa');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verificarSenha('uma-senha-bem-longa', h)).toBe(true);
    expect(await verificarSenha('outra-senha-qualquer', h)).toBe(false);
  });
  it('assina o token e rejeita adulteração e expiração', () => {
    const t = criarSessao('u1', 'hash-1');
    expect(lerSessao(t)?.uid).toBe('u1');
    expect(lerSessao(t.replace('u1', 'u2'))).toBeNull();
    expect(lerSessao(t.slice(0, -2) + 'xx')).toBeNull();
    expect(lerSessao(t, Date.now() + 401 * 86_400_000)).toBeNull();
    expect(lerSessao(undefined)).toBeNull();
  });
  it('lê todos os cookies de sessão (um antigo não bloqueia o novo) e aceita o formato anterior', () => {
    const novo = criarSessao('u1', 'hash-1');
    expect(lerCookies(`tema=x; sid=velho.123.abc; sid=${novo}`, 'sid')).toEqual(['velho.123.abc', novo]);
    expect(lerCookies(undefined, 'sid')).toEqual([]);
    const corpo = `u1.${Math.floor(Date.now() / 1000) + 3600}`;
    const antigo = `${corpo}.${crypto.createHmac('sha256', process.env.SESSION_SECRET!).update(corpo).digest('base64url')}`;
    const s = lerSessao(antigo)!;
    expect(s.uid).toBe('u1');
    expect(sessaoConfere(s, { senhaHash: 'qualquer' })).toBe(true);
    expect(sessaoParaRenovar(s)).toBe(true);
  });
  it('sessão persistente: vale meses, renova com o uso e cai com a troca de senha', () => {
    const agora = Date.now();
    const s = lerSessao(criarSessao('u1', 'hash-1', agora), agora + 300 * 86_400_000)!;
    expect(s.uid).toBe('u1');
    expect(sessaoConfere(s, { senhaHash: 'hash-1' })).toBe(true);
    expect(sessaoConfere(s, { senhaHash: 'hash-2' })).toBe(false);
    const nova = lerSessao(criarSessao('u1', 'hash-1', agora), agora)!;
    expect(sessaoParaRenovar(nova, agora + 3600_000)).toBe(false);
    expect(sessaoParaRenovar(nova, agora + 2 * 86_400_000)).toBe(true);
  });
});

describe('persistência em arquivo', () => {
  it('mantém os dados após reiniciar', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-'));
    const arq = path.join(dir, 'r.json');
    const a = criarStoreMemoria(arq);
    const d = dadosBase();
    const autor = { id: 'u1', nome: 'Ana' };
    await a.casos.criar({ id: 'c1', numeroProcesso: d.processo.numero, materia: d.processo.materia, status: 'em_analise', versao: 1, criadoPor: autor, criadoEm: 'x', atualizadoPor: autor, atualizadoEm: 'x', dados: d });
    await new Promise((r) => setTimeout(r, 200));
    const b = criarStoreMemoria(arq);
    expect((await b.casos.obter('c1'))?.numeroProcesso).toBe(d.processo.numero);
    expect((await b.casos.historico('c1')).length).toBe(1);
  });
});

describe('API de registros (multiusuário)', () => {
  let base = '';
  const cookies: Record<string, string> = {};
  const h = (u: string, extra: Record<string, string> = {}) => ({ 'content-type': 'application/json', 'x-requested-with': 'fetch', cookie: cookies[u] ?? '', ...extra });
  const api = (u: string, metodo: string, url: string, corpo?: unknown) => fetch(`${base}${url}`, { method: metodo, headers: h(u), body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const json = async (r: Response) => ({ status: r.status, ...(await r.json()) });

  beforeAll(async () => {
    const { createApp } = await import('../server/index');
    const store = criarStoreMemoria();
    const mk = async (id: string, nome: string, papel: 'admin' | 'assessor', ativo = true) =>
      store.usuarios.criar({ id, email: `${id}@tjpr.test`, nome, papel, ativo, senhaHash: await hashSenha('senha-longa-123'), criadoEm: '', atualizadoEm: '' });
    await mk('ana', 'Ana', 'admin');
    await mk('beto', 'Beto', 'assessor');
    await mk('carla', 'Carla', 'assessor', false);
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    for (const u of ['ana', 'beto']) {
      const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: h(''), body: JSON.stringify({ email: `${u}@tjpr.test`, senha: 'senha-longa-123' }) });
      cookies[u] = (r.headers.get('set-cookie') ?? '').split(';')[0];
    }
  });

  it('login: rejeita senha errada e usuário desativado; cookie é HttpOnly/SameSite', async () => {
    const ruim = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: h(''), body: JSON.stringify({ email: 'ana@tjpr.test', senha: 'errada' }) });
    expect(ruim.status).toBe(401);
    const off = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: h(''), body: JSON.stringify({ email: 'carla@tjpr.test', senha: 'senha-longa-123' }) });
    expect(off.status).toBe(401);
    const ok = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: h(''), body: JSON.stringify({ email: 'ana@tjpr.test', senha: 'senha-longa-123' }) });
    const sc = ok.headers.get('set-cookie') ?? '';
    expect(sc).toMatch(/HttpOnly/);
    expect(sc).toMatch(/SameSite=Strict/);
    expect((await (await api('ana', 'GET', '/api/auth/me')).json()).usuario.email).toBe('ana@tjpr.test');
    expect((await api('', 'GET', '/api/auth/me')).status).toBe(401);
  });

  it('cookie de sessão antigo ao lado do novo não derruba o login; cookie inválido é apagado', async () => {
    const me = (cookie: string) => fetch(`${base}/api/auth/me`, { headers: { cookie } });
    expect((await me(`sid=velho.123.abc; ${cookies.ana}`)).status).toBe(200);
    expect((await me(`${cookies.ana}; sid=velho.123.abc`)).status).toBe(200);
    const ruim = await me('sid=velho.123.abc');
    expect(ruim.status).toBe(401);
    expect(ruim.headers.get('set-cookie')).toMatch(/sid=; Max-Age=0/);
  });

  it('exige o cabeçalho anti-CSRF nas escritas', async () => {
    const r = await fetch(`${base}/api/casos`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: cookies.ana }, body: '{}' });
    expect(r.status).toBe(400);
  });

  it('só administradores gerenciam usuários; senha fraca é recusada', async () => {
    expect((await api('beto', 'GET', '/api/usuarios')).status).toBe(403);
    expect((await api('ana', 'POST', '/api/usuarios', { email: 'd@tjpr.test', nome: 'Davi', senha: 'curta', papel: 'assessor' })).status).toBe(400);
    const ok = await json(await api('ana', 'POST', '/api/usuarios', { email: 'D@tjpr.test', nome: 'Davi', senha: 'senha-bem-longa-1', papel: 'assessor' }));
    expect(ok.status).toBe(201);
    expect(ok.usuario.senhaHash).toBeUndefined();
    expect((await api('ana', 'POST', '/api/usuarios', { email: 'd@tjpr.test', nome: 'Davi 2', senha: 'senha-bem-longa-1' })).status).toBe(409);
    const meu = (await (await api('ana', 'GET', '/api/auth/me')).json()).usuario.id;
    expect((await api('ana', 'PATCH', `/api/usuarios/${meu}`, { ativo: false })).status).toBe(400);
  });

  let id = '';
  it('cria o registro só com dados extraídos: descarta campos de arquivo e recalcula os derivados', async () => {
    const d = dadosBase() as Record<string, unknown>;
    d.textoIntegral = 'TEXTO DOS AUTOS';
    d.dataBase64 = 'JVBERi0=';
    d.verificacoes = { prazos: [], relevancia: { forjada: true }, avisos: [] }; // lixo vindo do cliente
    d.precedentes = [];
    const r = await json(await api('ana', 'POST', '/api/casos', { dados: d }));
    expect(r.status).toBe(201);
    id = r.caso.id;
    expect(r.caso.versao).toBe(1);
    const gravado = JSON.stringify(r.caso);
    expect(gravado).not.toContain('TEXTO DOS AUTOS');
    expect(gravado).not.toContain('JVBERi0=');
    expect(r.caso.dados.verificacoes.prazos.length).toBe(2); // recalculado no servidor
    expect(r.caso.dados.precedentes.length).toBeGreaterThan(5);
    expect(r.caso.criadoPor.nome).toBe('Ana');
  });

  it('um registro por processo; número inválido é recusado', async () => {
    const dup = await json(await api('beto', 'POST', '/api/casos', { dados: dadosBase() }));
    expect(dup.status).toBe(409);
    expect(dup.codigo).toBe('numero_duplicado');
    expect(dup.existente.id).toBe(id);
    const d = dadosBase();
    d.processo.numero = '0008645-48.2026.8.16.0045';
    const inv = await json(await api('beto', 'POST', '/api/casos', { dados: d }));
    expect(inv.status).toBe(400);
    expect(inv.codigo).toBe('numero_invalido');
  });

  it('outro usuário vê e edita; histórico registra autor e resumo', async () => {
    const atual = (await json(await api('beto', 'GET', `/api/casos/${id}`))).caso;
    const d = structuredClone(atual.dados) as AdmissibilityAnalysisResult;
    d.checklistSecoes[0].itens[0].observacaoAssessor = 'ressalva do Beto';
    d.minutaDecisao1VP.dispositivoFinal += '\nAjuste.';
    const r = await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 1, dados: d, status: 'revisado' }));
    expect(r.status).toBe(200);
    expect(r.caso.versao).toBe(2);
    expect(r.caso.atualizadoPor.nome).toBe('Beto');
    const hist = (await json(await api('ana', 'GET', `/api/casos/${id}/historico`))).historico;
    expect(hist.map((x: { versao: number }) => x.versao)).toEqual([2, 1]);
    expect(hist[0].resumo.join(' ')).toMatch(/anotação/);
    expect(hist[0].resumo.join(' ')).toMatch(/dispositivo/);
    expect(hist[0].resumo.join(' ')).toMatch(/Status/);
  });

  it('detecta conflito de versão (edição concorrente) e não perde dados', async () => {
    const atual = (await json(await api('ana', 'GET', `/api/casos/${id}`))).caso;
    const d = structuredClone(atual.dados) as AdmissibilityAnalysisResult;
    d.diagnosticoGeral.resumoParecer = 'texto da Ana';
    const velho = await json(await api('ana', 'PUT', `/api/casos/${id}`, { baseVersao: 1, dados: d }));
    expect(velho.status).toBe(409);
    expect(velho.codigo).toBe('conflito');
    expect(velho.atual.versao).toBe(2);
    expect(velho.atual.atualizadoPor.nome).toBe('Beto');
    const ok = await json(await api('ana', 'PUT', `/api/casos/${id}`, { baseVersao: 2, dados: d }));
    expect(ok.caso.versao).toBe(3);
  });

  it('salvar sem mudanças não cria versão', async () => {
    const atual = (await json(await api('ana', 'GET', `/api/casos/${id}`))).caso;
    const r = await json(await api('ana', 'PUT', `/api/casos/${id}`, { baseVersao: atual.versao, dados: atual.dados }));
    expect(r.caso.versao).toBe(atual.versao);
  });

  it('restaura uma versão anterior como nova versão', async () => {
    const v1 = (await json(await api('ana', 'GET', `/api/casos/${id}/historico/1`))).dados;
    const atual = (await json(await api('ana', 'GET', `/api/casos/${id}`))).caso;
    const r = await json(await api('ana', 'PUT', `/api/casos/${id}`, { baseVersao: atual.versao, dados: v1 }));
    expect(r.caso.versao).toBe(atual.versao + 1);
    expect(r.caso.dados.checklistSecoes[0].itens[0].observacaoAssessor).toBeUndefined();
  });

  it('base compartilhada de precedentes vale para todos os registros', async () => {
    const antes = (await json(await api('ana', 'GET', `/api/casos/${id}`))).caso.dados.precedentes.find((c: { rotulo: string }) => c.rotulo === 'Tema 466/STJ');
    expect(antes.verificacao.status).toBe('requer_conferencia');
    const p = await json(await api('beto', 'POST', '/api/base-precedentes', { entradas: [{ tipo: 'tema', tribunal: 'STJ', numero: '466', enunciado: 'Tese cadastrada pelo Beto', situacao: 'vigente' }] }));
    expect(p.entradas[0].atualizadoPor.nome).toBe('Beto');
    await new Promise((r) => setTimeout(r, 0));
    // cache da base expira; força regravação com uma alteração real para recalcular
    const atual = (await json(await api('ana', 'GET', `/api/casos/${id}`))).caso;
    const d = structuredClone(atual.dados) as AdmissibilityAnalysisResult;
    d.diagnosticoGeral.resumoParecer += ' ';
    const r = await json(await api('ana', 'PUT', `/api/casos/${id}`, { baseVersao: atual.versao, dados: d }));
    const dep = r.caso.dados.precedentes.find((c: { rotulo: string }) => c.rotulo === 'Tema 466/STJ');
    expect(dep.verificacao.status).toBe('confirmada');
    expect((await api('beto', 'DELETE', '/api/base-precedentes?tipo=tema&tribunal=STJ&numero=466')).status).toBe(403);
  });

  it('assistente: trilha campo a campo e banco de decisões ao concluir (sem partes; autor ou admin editam)', async () => {
    const { exemploAssistente } = await import('../server/exemploAssistente');
    const ex = exemploAssistente();
    ex.dados.autos = '0004521-56.2022.8.16.0014';
    const criado = await json(await api('beto', 'POST', '/api/casos', { dados: ex }));
    expect(criado.status).toBe(201);
    const id = criado.caso.id;
    // correção de uma conclusão: fica na trilha
    const v2 = structuredClone(ex);
    v2.requisitos![1].fatos = 'nao';
    const a1 = await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 1, dados: v2 }));
    expect(a1.status).toBe(200);
    const hist = (await json(await api('ana', 'GET', `/api/casos/${id}/historico`))).historico;
    expect(hist[0].alteracoes).toEqual([{ campo: 'Questão 2: Fatos, provas e contrato', de: 'Reexame de provas (Súmula 7/STJ)', para: 'Só de direito' }]);
    expect(hist[0].por.nome).toBe('Beto');
    // ainda não concluído: fora do banco
    expect((await json(await api('beto', 'GET', '/api/decisoes'))).total).toBe(0);
    // concluir sem marcar a inclusão: fica fora do banco
    expect((await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 2, dados: v2, status: 'concluido' }))).status).toBe(200);
    expect((await json(await api('beto', 'GET', '/api/decisoes'))).total).toBe(0);
    expect((await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 3, dados: v2, status: 'em_analise' }))).status).toBe(200);
    // concluir marcando a inclusão: entra no banco
    const a2 = await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 4, dados: v2, status: 'concluido', incluirNoBanco: true }));
    expect(a2.status).toBe(200);
    expect((await json(await api('ana', 'GET', `/api/casos/${id}/historico`))).historico[0].alteracoes).toEqual([{ campo: 'Situação', de: 'Em análise', para: 'Concluído' }]);
    const busca = await json(await api('ana', 'GET', `/api/decisoes?${new URLSearchParams({ dispositivo: 'art. 1.022, II, do CPC' })}`));
    expect(busca.total).toBe(1);
    const d = busca.decisoes[0];
    expect(d.id).toBe(id);
    expect(d.aprovadoPor.nome).toBe('Beto');
    expect(JSON.stringify(d)).not.toMatch(/Transportadora Horizonte|Marina Albuquerque/);
    expect((await json(await api('ana', 'GET', `/api/decisoes?${new URLSearchParams({ lei: 'CC', artigo: '186' })}`))).total).toBe(1);
    expect((await json(await api('ana', 'GET', `/api/decisoes?${new URLSearchParams({ lei: 'CDC' })}`))).total).toBe(0);
    expect((await api('ana', 'GET', '/api/decisoes?desfecho=XYZ')).status).toBe(400);
    const ind = (await json(await api('beto', 'GET', '/api/decisoes/indice'))).indice;
    expect(ind.total).toBe(1);
    expect(ind.leis.map((l: { diploma: string }) => l.diploma)).toEqual(expect.arrayContaining(['CPC', 'CC']));
    // edição: autor e administrador podem; terceiro não; exclusão só admin
    expect((await api('beto', 'PUT', `/api/decisoes/${id}`, { palavrasChave: ['acidente de trânsito'] })).status).toBe(200);
    const edAdmin = await json(await api('ana', 'PUT', `/api/decisoes/${id}`, { observacao: 'Paradigma da Câmara' }));
    expect(edAdmin.decisao).toMatchObject({ observacao: 'Paradigma da Câmara', palavrasChave: ['acidente de trânsito'], editadoPor: { nome: 'Ana' } });
    const davi = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: h(''), body: JSON.stringify({ email: 'd@tjpr.test', senha: 'senha-bem-longa-1' }) });
    cookies.davi = (davi.headers.get('set-cookie') ?? '').split(';')[0];
    expect((await api('davi', 'PUT', `/api/decisoes/${id}`, { observacao: 'x' })).status).toBe(403);
    expect((await api('beto', 'DELETE', `/api/decisoes/${id}`)).status).toBe(403);
    expect((await json(await api('ana', 'GET', `/api/decisoes?q=${encodeURIComponent('paradigma')}`))).total).toBe(1);
    expect((await api('ana', 'DELETE', `/api/decisoes/${id}`)).status).toBe(200);
    expect((await json(await api('ana', 'GET', '/api/decisoes'))).total).toBe(0);
    await api('ana', 'DELETE', `/api/casos/${id}`);
  });

  it('mais de um recurso no mesmo processo, com registros separados', async () => {
    const { exemploAssistente } = await import('../server/exemploAssistente');
    const ex = exemploAssistente();
    ex.dados.autos = '0004521-56.2022.8.16.0014';
    const a = await json(await api('beto', 'POST', '/api/casos', { dados: ex }));
    expect((await json(await api('beto', 'POST', '/api/casos', { dados: ex }))).codigo).toBe('numero_duplicado');
    const b = await json(await api('beto', 'POST', '/api/casos', { dados: ex, outroRecurso: true }));
    expect(b.status).toBe(201);
    expect(b.caso.recurso).toBe(2);
    expect((await json(await api('beto', 'POST', '/api/casos', { dados: ex, outroRecurso: true }))).caso.recurso).toBe(3);
    // editar o 2º não esbarra no 1º
    const d = structuredClone(ex);
    d.dados.recorrente = 'Outro Recorrente';
    expect((await api('beto', 'PUT', `/api/casos/${b.caso.id}`, { baseVersao: 1, dados: d })).status).toBe(200);
    const lista = (await json(await api('ana', 'GET', '/api/casos?busca=0004521'))).casos;
    expect(lista).toHaveLength(3);
    for (const c of lista) await api('ana', 'DELETE', `/api/casos/${c.id}`);
    expect(a.caso.recurso).toBeUndefined();
  });

  it('cada um vê só as próprias análises, com a situação; o administrador vê todas e filtra por usuário', async () => {
    const { exemploAssistente } = await import('../server/exemploAssistente');
    const criar = async (quem: string, autos: string, muda: object = {}) => {
      const ex = { ...exemploAssistente(), ...muda };
      ex.dados = { ...ex.dados, autos };
      return (await json(await api(quem, 'POST', '/api/casos', { dados: ex, outroRecurso: true }))).caso;
    };
    const dele = await criar('beto', '0004521-56.2022.8.16.0014', { aguardando: { etapa: 'requisitos', desde: '2026-12-01T10:00:00.000Z' } });
    const dela = await criar('davi', '0004521-56.2022.8.16.0014');
    const ver = async (quem: string, q = '') => (await json(await api(quem, 'GET', `/api/casos?busca=0004521${q}`))).casos as Array<{ id: string; processando?: boolean }>;
    expect((await ver('beto')).map((c) => c.id)).toEqual([dele.id]);
    expect((await ver('davi')).map((c) => c.id)).toEqual([dela.id]);
    expect((await ver('ana')).map((c) => c.id).sort()).toEqual([dele.id, dela.id].sort());
    expect((await ver('ana', `&usuario=${dela.criadoPor.id}`)).map((c) => c.id)).toEqual([dela.id]);
    // o filtro de outro usuário não abre nada para quem não é administrador
    expect((await ver('beto', `&usuario=${dela.criadoPor.id}`)).map((c) => c.id)).toEqual([dele.id]);
    expect((await ver('beto'))[0].processando).toBe(true);
    expect((await ver('davi'))[0].processando).toBe(false);
    for (const c of [dele, dela]) await api('ana', 'DELETE', `/api/casos/${c.id}`);
  });

  it('registro restrito: só autor, administrador e autorizados; consultas ficam registradas', async () => {
    const { exemploAssistente } = await import('../server/exemploAssistente');
    const ex = exemploAssistente();
    ex.dados.autos = '0004521-56.2022.8.16.0014';
    const id = (await json(await api('beto', 'POST', '/api/casos', { dados: ex, status: 'concluido', incluirNoBanco: true }))).caso.id;
    expect((await json(await api('beto', 'GET', '/api/decisoes'))).total).toBe(1);
    // outro assessor abre enquanto é da equipe, mas não muda o acesso nem vê as consultas
    expect((await api('davi', 'GET', `/api/casos/${id}`)).status).toBe(200);
    expect((await api('davi', 'PUT', `/api/casos/${id}/acesso`, { restrito: true, autorizados: [] })).status).toBe(403);
    expect((await api('davi', 'GET', `/api/casos/${id}/acessos`)).status).toBe(403);
    expect((await api('beto', 'PUT', `/api/casos/${id}/acesso`, { restrito: true, autorizados: [] })).status).toBe(200);
    // sai da lista, da busca, do relatório e do banco de decisões
    for (const url of ['', '/historico', '/historico/1']) expect((await api('davi', 'GET', `/api/casos/${id}${url}`)).status).toBe(403);
    expect((await api('davi', 'PUT', `/api/casos/${id}`, { baseVersao: 1, dados: ex })).status).toBe(403);
    expect((await json(await api('davi', 'GET', '/api/casos'))).casos.some((c: { id: string }) => c.id === id)).toBe(false);
    expect((await json(await api('davi', 'GET', '/api/casos?busca=0004521'))).casos).toHaveLength(0);
    expect((await json(await api('davi', 'GET', '/api/relatorios/divergencias'))).relatorio.registros).toBe(0);
    expect((await json(await api('beto', 'GET', '/api/decisoes'))).total).toBe(0);
    // o aviso de número repetido não mostra os dados do registro
    const dup = await json(await api('davi', 'POST', '/api/casos', { dados: ex }));
    expect(dup).toMatchObject({ status: 409, codigo: 'numero_duplicado', restritoDe: 'Beto' });
    expect(dup.existente).toBeUndefined();
    // administrador e pessoa autorizada
    expect((await api('ana', 'GET', `/api/casos/${id}`)).status).toBe(200);
    const davi = (await json(await api('beto', 'GET', '/api/equipe'))).equipe.find((u: { nome: string }) => /davi/i.test(u.nome)).id;
    expect((await api('beto', 'PUT', `/api/casos/${id}/acesso`, { restrito: true, autorizados: [davi] })).status).toBe(200);
    expect((await api('davi', 'GET', `/api/casos/${id}`)).status).toBe(200);
    // gravar não perde a restrição
    const d = structuredClone(ex);
    d.dados.recorrente = 'Outro';
    expect((await json(await api('beto', 'PUT', `/api/casos/${id}`, { baseVersao: 1, dados: d }))).caso.acesso.restrito).toBe(true);
    const ac = (await json(await api('beto', 'GET', `/api/casos/${id}/acessos`))).acessos;
    expect(ac.map((a: { acao: string }) => a.acao).filter((x: string) => x === 'restringiu')).toHaveLength(2);
    expect(ac.filter((a: { acao: string; por: { id: string } }) => a.acao === 'abriu' && a.por.id === davi)).toHaveLength(1); // repetida em 30 min
    await api('ana', 'DELETE', `/api/casos/${id}`);
  });

  it('registros antigos concluídos não entram no banco', async () => {
    const c = await json(await api('ana', 'POST', '/api/casos', { dados: { ...dadosBase(), processo: { ...dadosBase().processo, numero: '0010045-96.2026.8.16.0045' } }, status: 'concluido', incluirNoBanco: true }));
    expect(c.status).toBe(201);
    expect((await json(await api('ana', 'GET', '/api/decisoes'))).total).toBe(0);
    await api('ana', 'DELETE', `/api/casos/${c.caso.id}`);
  });

  it('exclusão: só o autor ou administrador', async () => {
    expect((await api('beto', 'DELETE', `/api/casos/${id}`)).status).toBe(403);
    // o registro é de outra pessoa: não aparece na lista de quem não é administrador
    expect((await json(await api('beto', 'GET', '/api/casos?busca=0014298'))).casos).toHaveLength(0);
    expect((await json(await api('ana', 'GET', '/api/casos?busca=0014298'))).casos).toHaveLength(1);
    expect((await api('ana', 'DELETE', `/api/casos/${id}`)).status).toBe(200);
    expect((await api('ana', 'GET', `/api/casos/${id}`)).status).toBe(404);
  });
});

describe('resumo de alterações', () => {
  it('descreve criação e mudanças', () => {
    const a = dadosBase();
    expect(resumirAlteracoes(null, a)).toEqual(['Registro criado']);
    const b = structuredClone(a);
    b.processo.dataPublicacaoAcordao = '16/09/2026';
    b.minutaDecisao1VP.relatorio += ' x';
    const r = resumirAlteracoes(a, b).join('|');
    expect(r).toMatch(/Dados do processo: dataPublicacaoAcordao/);
    expect(r).toMatch(/Minuta: relatório/);
    expect(resumirAlteracoes(a, structuredClone(a))).toEqual([]);
  });
});
