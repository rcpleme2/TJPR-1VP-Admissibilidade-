import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { aplicarImportacao, BASE_VAZIA, extrairJsonEnunciados, PROMPT_EXPORTACAO, sugerirEnunciados, validarImportacao } from '../shared/enunciados';

const arquivo = {
  formato: 'tjpr-1vp-enunciados',
  versao: 1,
  grupos: [
    { id: 'G01', nome: 'Reexame de provas', descricao: null, materia: 'Processo civil' },
    { id: 'G02', nome: 'Honorários', descricao: '', materia: null },
  ],
  enunciados: [
    { id: 'E01', grupo_id: 'G01', numero: '1', texto: 'Inadmite-se o recurso especial que exige reexame do conjunto fático-probatório para rever a conclusão sobre o dano moral.', tipo_recurso: 'resp', efeito: 'INADMITIR', fundamentos: ['Súmula 7/STJ'], palavras_chave: ['reexame de provas', 'dano moral'], situacao: 'ATIVO', observacoes: null },
    { id: 'E02', grupo_id: 'G02', numero: '2', texto: 'Nega-se seguimento quando o acórdão segue o Tema 1.076/STJ sobre honorários por equidade.', tipo_recurso: 'RESP', efeito: 'NEGAR_SEGUIMENTO', fundamentos: ['Tema 1.076/STJ'], palavras_chave: ['honorários'], situacao: 'ATIVO', observacoes: null },
  ],
  decisoes: [
    { id: 'D001', processo: '0001234-56.2024.8.16.0001', data: '2026-05-10', tipo_recurso: 'RESP', resultado: 'Inadmitido', grupo_id: 'G01', enunciados_ids: ['E01'], resumo: 'x', trecho: 'y', arquivo: 'a.pdf' },
    { id: 'D002', processo: null, data: null, tipo_recurso: null, resultado: null, grupo_id: 'G02', enunciados_ids: ['E01'], resumo: null, trecho: null, arquivo: null },
  ],
};

describe('importação de enunciados', () => {
  it('aceita o arquivo, normaliza valores e avisa relação entre grupos diferentes', () => {
    const r = validarImportacao(arquivo);
    expect(r.ok).toBe(true);
    expect(r.enunciados[0].tipo_recurso).toBe('RESP');
    expect(r.grupos[1].descricao).toBeNull();
    expect(r.avisos.join(' ')).toMatch(/D002 \(grupo G02\) aplica o enunciado E01, que é do grupo G01/);
    expect(r.avisos.join(' ')).toMatch(/E02/); // sem decisão
  });

  it('recusa relações quebradas, ids repetidos e datas fora do formato', () => {
    const ruim = {
      ...arquivo,
      enunciados: [...arquivo.enunciados, { ...arquivo.enunciados[0], id: 'E03', grupo_id: 'G99' }],
      decisoes: [...arquivo.decisoes, { ...arquivo.decisoes[0] }, { ...arquivo.decisoes[0], id: 'D003', enunciados_ids: ['E77'], data: '10/05/2026' }],
    };
    const r = validarImportacao(ruim);
    expect(r.ok).toBe(false);
    const t = r.erros.join('\n');
    expect(t).toMatch(/Enunciado E03: o grupo G99 não existe/);
    expect(t).toMatch(/Decisão D001 aparece mais de uma vez/);
    expect(t).toMatch(/Decisão D003: data/);
  });

  it('ao mesclar, aceita referências a itens que já estão na base e atualiza os de mesmo id', () => {
    const base = { ...BASE_VAZIA, ...aplicarImportacao(BASE_VAZIA, validarImportacao(arquivo), 'substituir') };
    const parte2 = { decisoes: [{ id: 'D010', grupo_id: 'G02', enunciados_ids: ['E02'] }, { id: 'D001', grupo_id: 'G01', enunciados_ids: [], resumo: 'novo' }] };
    expect(validarImportacao(parte2).ok).toBe(false); // sozinho, os grupos não existem
    const r = validarImportacao(parte2, base);
    expect(r.ok).toBe(true);
    const nova = aplicarImportacao(base, r, 'mesclar');
    expect(nova.decisoes).toHaveLength(3);
    expect(nova.decisoes.find((d) => d.id === 'D001')?.resumo).toBe('novo');
    expect(nova.grupos).toHaveLength(2);
  });

  it('lê o JSON dentro de cerca de código ou com texto em volta', () => {
    expect(extrairJsonEnunciados('PARTE 1 DE 2\n```json\n{"grupos": []}\n```')).toEqual({ grupos: [] });
    expect(() => extrairJsonEnunciados('sem json')).toThrow();
  });

  it('o modelo do pedido é um arquivo válido', () => {
    const modelo = PROMPT_EXPORTACAO.slice(PROMPT_EXPORTACAO.indexOf('{'), PROMPT_EXPORTACAO.indexOf('\n\nRegras'));
    expect(validarImportacao(JSON.parse(modelo)).ok).toBe(true);
  });
});

describe('sugestão de enunciados no exame', () => {
  const caso = JSON.parse(readFileSync('server/fixtures/caso-exemplo-v2.json', 'utf8'));
  it('sugere pelo capítulo (referência ou palavra-chave em comum) e respeita o tipo de recurso', () => {
    const base = validarImportacao(arquivo);
    const analise = {
      recursos: [
        { id: 'R1', tipo: 'RESP', providencia: 'INADMITIR', capitulos: [{ id: 'C1', recurso_id: 'R1', questao: 'Revisão do valor do dano moral fixado pelo acórdão', resultado: 'INADMISSIVEL', obices: [{ descricao: 'Exige reexame de provas', fundamento_legal: 'Súmula 7/STJ', afirmacoes_ids: [] }] }] },
        { id: 'R2', tipo: 'RE', providencia: 'INADMITIR', capitulos: [{ id: 'C1', recurso_id: 'R2', questao: 'Honorários fixados por equidade', resultado: 'INADMISSIVEL', obices: [] }] },
      ],
    };
    const s = sugerirEnunciados({ analise } as never, base);
    expect(s.map((x) => `${x.recurso_id}:${x.enunciado_id}`)).toEqual(['R1:E01']); // E02 é só de REsp
    expect(s[0].motivos.join(' ')).toMatch(/Súmula 7/);
    expect(sugerirEnunciados(caso, { enunciados: [] })).toEqual([]);
  });
  it('não sugere enunciado superado', () => {
    const base = validarImportacao({ ...arquivo, enunciados: arquivo.enunciados.map((e) => ({ ...e, situacao: 'SUPERADO' })) });
    const analise = { recursos: [{ id: 'R1', tipo: 'RESP', capitulos: [{ id: 'C1', questao: 'dano moral, Súmula 7', resultado: 'INADMISSIVEL', obices: [] }] }] };
    expect(sugerirEnunciados({ analise } as never, base)).toEqual([]);
  });
});

describe('rotas de enunciados', () => {
  let base = '';
  const cookies: Record<string, string> = {};
  beforeAll(async () => {
    process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
    vi.resetModules();
    const { createApp } = await import('../server/index');
    const { criarStoreMemoria } = await import('../server/store/memory');
    const { hashSenha } = await import('../server/auth');
    const store = criarStoreMemoria();
    const h = await hashSenha('senha-longa-123');
    await store.usuarios.criar({ id: 'u1', email: 'adm@tjpr.test', nome: 'Adm', papel: 'admin', ativo: true, senhaHash: h, criadoEm: '', atualizadoEm: '' });
    await store.usuarios.criar({ id: 'u2', email: 'ass@tjpr.test', nome: 'Ass', papel: 'assessor', ativo: true, senhaHash: h, criadoEm: '', atualizadoEm: '' });
    const srv = createApp(store).listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    for (const [k, email] of [['adm', 'adm@tjpr.test'], ['ass', 'ass@tjpr.test']]) {
      const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ email, senha: 'senha-longa-123' }) });
      cookies[k] = (r.headers.get('set-cookie') ?? '').split(';')[0];
    }
  });
  const chamar = (quem: string, metodo: string, url: string, corpo?: unknown) =>
    fetch(`${base}/api/enunciados${url}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', cookie: cookies[quem] }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });

  it('importa, edita, renomeia mantendo as relações e exclui com as regras', async () => {
    expect((await chamar('ass', 'POST', '/importar', { dados: arquivo, modo: 'substituir' })).status).toBe(403);
    const ruim = await chamar('adm', 'POST', '/importar', { dados: { ...arquivo, decisoes: [{ id: 'D9', grupo_id: 'G77' }] }, modo: 'substituir' });
    expect(ruim.status).toBe(422);
    expect((await ruim.json()).relatorio.erros.join(' ')).toMatch(/G77/);
    expect((await (await chamar('adm', 'GET', '')).json()).base.versao).toBe(0); // nada gravado

    const ok = await (await chamar('adm', 'POST', '/importar', { dados: arquivo, modo: 'substituir' })).json();
    expect(ok.base.enunciados).toHaveLength(2);
    expect(ok.base.versao).toBe(1);

    // renomear o enunciado E01 para E10 atualiza as decisões que o aplicam
    const ren = await (await chamar('ass', 'PUT', '/enunciados', { item: { ...arquivo.enunciados[0], id: 'E10' }, idAnterior: 'E01' })).json();
    expect(ren.base.decisoes.find((d: { id: string }) => d.id === 'D001').enunciados_ids).toEqual(['E10']);
    expect((await chamar('ass', 'PUT', '/enunciados', { item: { ...arquivo.enunciados[1], id: 'E10' }, idAnterior: 'E02' })).status).toBe(409);
    expect((await chamar('ass', 'PUT', '/decisoes', { item: { id: 'D050', grupo_id: 'G01', enunciados_ids: ['E99'] } })).status).toBe(400);

    expect((await chamar('ass', 'DELETE', '/enunciados/E10')).status).toBe(403);
    expect((await chamar('adm', 'DELETE', '/grupos/G01')).status).toBe(409);
    const exc = await (await chamar('adm', 'DELETE', '/enunciados/E10')).json();
    expect(exc.base.decisoes.find((d: { id: string }) => d.id === 'D001').enunciados_ids).toEqual([]);
    expect((await chamar('ass', 'DELETE', '/decisoes/D002')).status).toBe(200);
  });
});
