import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { executarAgente, extrairJson, numerarDocumentos, type Chamar } from '../server/agente/orquestrar';
import { registrarFontesConfirmadas } from '../server/fontesConfirmadas';
import type { AnalyzeRequest } from '../shared/schema';

process.env.STJ_TEMAS_ARQUIVO = '/nao/existe'; // sem a base do STJ neste teste
const caso = JSON.parse(readFileSync('server/fixtures/caso-exemplo-v2.json', 'utf8'));
const PAPEL: Record<string, AnalyzeRequest['files'][number]['role']> = { acordao: 'acordao', acordao_embargos: 'acordao_embargos', recurso_especial: 'recurso_especial', recurso_extraordinario: 'recurso_extraordinario', contrarrazoes: 'contrarrazoes' };
const req = (): AnalyzeRequest =>
  ({
    provider: 'gemini',
    model: 'modelo-teste',
    appealType: 'auto',
    notes: '',
    // fora de ordem, para conferir a numeração DOC-n
    files: [...caso.documentos].reverse().map((d: { nome: string; papel: string; texto: string }) => ({ name: d.nome, role: PAPEL[d.papel], mimeType: 'text/plain', textPreview: d.texto })),
  }) as AnalyzeRequest;

describe('orquestração do agente', () => {
  it('numera os documentos na ordem da especificação', () => {
    expect(numerarDocumentos(req().files).map((d) => `${d.id}:${d.papel}`)).toEqual(['DOC-1:acordao', 'DOC-2:acordao_embargos', 'DOC-3:recurso_especial', 'DOC-4:recurso_extraordinario', 'DOC-5:contrarrazoes']);
  });

  it('extrai o JSON mesmo com cerca de código ou texto em volta', () => {
    expect(extrairJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extrairJson('Segue: {"a":2} fim')).toEqual({ a: 2 });
  });

  it('analista → checagens → verificador sem a minuta → consolidação; corrige resposta fora do schema', async () => {
    const chamadas: Array<{ system: string; texto: string; buscas: number }> = [];
    let n = 0;
    const chamar: Chamar = async (_m, system, partes, pesquisa) => {
      chamadas.push({ system, texto: partes.map((p) => (p.kind === 'text' ? p.text : '[pdf]')).join('\n'), buscas: pesquisa.buscas });
      n++;
      if (n === 1) return '{"escopo_invalido": false}'; // falta quase tudo: volta para correção
      if (n === 2) return '```json\n' + JSON.stringify(caso.analise) + '\n```';
      return JSON.stringify(caso.verificacao);
    };
    const etapas: string[] = [];
    const r = await executarAgente(req(), 'chave-teste-123', (m) => etapas.push(m), undefined, chamar);
    expect(chamadas).toHaveLength(3);
    expect(chamadas[0].system).toMatch(/AGENTE ANALISTA/);
    expect(chamadas[0].system).toMatch(/NÃO HÁ PESQUISA NA WEB/); // Gemini: sem ferramentas
    expect(chamadas[1].texto).toMatch(/RESPOSTA ANTERIOR FOI REJEITADA/);
    expect(chamadas[2].system).toMatch(/AGENTE VERIFICADOR/);
    expect(chamadas[2].texto).toMatch(/AFIRMAÇÕES E QUADRO DE CAPÍTULOS/);
    expect(chamadas[2].texto).not.toMatch(/Publique-se|fundamentacao|"checklist"/); // nada da minuta, checklist ou fundamentações
    expect(r.data.versao).toBe(2);
    expect(r.data.documentos[0]).toMatchObject({ id: 'DOC-1', papel: 'acordao' });
    expect(r.data.consolidacao.recursos.map((x) => x.providencia)).toEqual(['ADMITIR_COM_NEGATIVA_PARCIAL', 'NEGAR_SEGUIMENTO']);
    expect(etapas.join(' ')).toMatch(/Verificador independente/);
  });

  it('se o verificador falhar, segue sem confirmação e a consolidação bloqueia', async () => {
    let n = 0;
    const chamar: Chamar = async () => {
      n++;
      if (n === 1) return JSON.stringify(caso.analise);
      return 'não é json';
    };
    const r = await executarAgente(req(), 'chave-teste-123', () => {}, undefined, chamar);
    expect(r.data.verificacao).toBeNull();
    expect(r.data.consolidacao.situacao).toBe('BLOQUEADO');
  });
});

describe('motores por papel', () => {
  it('analista e verificador de fornecedores diferentes', async () => {
    const quem: string[] = [];
    const chamar: Chamar = async (m, system) => {
      quem.push(`${/AGENTE ANALISTA/.test(system) ? 'analista' : 'verificador'}:${m.provider}:${m.apiKey}`);
      return JSON.stringify(/AGENTE ANALISTA/.test(system) ? caso.analise : caso.verificacao);
    };
    const r = await executarAgente(req(), 'chave-gemini-123', () => {}, undefined, chamar, { provider: 'gpt', model: 'modelo-gpt', apiKey: 'chave-gpt-456' });
    expect(quem).toEqual(['analista:gemini:chave-gemini-123', 'verificador:gpt:chave-gpt-456']);
    expect(r.data.meta.motores).toEqual({ analista: { provedor: 'gemini', modelo: 'modelo-teste' }, verificador: { provedor: 'gpt', modelo: 'modelo-gpt' } });
    expect(r.data.meta.provedor).toBe('gemini+gpt');
  });
});

describe('só o analista', () => {
  it('pula o verificador, não bloqueia e deixa um destaque para conferir as fontes', async () => {
    const quem: string[] = [];
    const chamar: Chamar = async (_m, system) => {
      quem.push(/AGENTE ANALISTA/.test(system) ? 'analista' : 'verificador');
      return JSON.stringify(caso.analise);
    };
    const r = await executarAgente({ ...req(), semVerificador: true }, 'chave-gemini-123', () => {}, undefined, chamar);
    expect(quem).toEqual(['analista']);
    expect(r.data.semVerificador).toBe(true);
    expect(r.data.verificacao).toBeNull();
    expect(r.data.consolidacao.situacao).not.toBe('BLOQUEADO');
    expect(r.data.consolidacao.destaques.find((d) => d.tipo === 'sem_verificacao')?.texto).toMatch(/só com o analista/);
    expect(r.data.meta.motores?.verificador.provedor).toBe('nenhum');
    expect(r.data.meta.provedor).toBe('gemini');
  });
});

describe('agente no Claude: custo e tempo', () => {
  it('verificador dividido em autos (sem pesquisa) e web (só as fontes da web, sem os autos); uso e custo registrados', async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 }))); // lista de modelos indisponível: usa a reserva
    const chamadas: Array<{ system: string; texto: string; buscas: number; paginas: number; esforco?: string }> = [];
    const chamar: Chamar = async (_m, system, partes, p) => {
      const texto = partes.map((x) => (x.kind === 'text' ? x.text : '[pdf]')).join('\n');
      chamadas.push({ system, texto, buscas: p.buscas, paginas: p.paginas, esforco: p.esforco });
      const uso = { entrada: 10_000, saida: 2_000, cacheGravado: 0, cacheLido: 5_000, buscas: p.buscas ? 1 : 0, paginas: p.paginas ? 2 : 0 };
      if (/AGENTE ANALISTA/.test(system)) return { texto: JSON.stringify(caso.analise), uso };
      return { texto: JSON.stringify(caso.verificacao), uso };
    };
    // fontes confirmadas em análise anterior por um verificador com pesquisa
    const confirmadas = new Set(caso.verificacao.afirmacoes.filter((v: { status: string }) => v.status.startsWith('CONFIRMADO')).map((v: { id: string }) => v.id));
    await registrarFontesConfirmadas(caso.analise.afirmacoes.filter((a: { id: string }) => confirmadas.has(a.id)));
    const r = await executarAgente({ ...req(), provider: 'claude', model: 'nivel:basico' }, 'sk-teste-123456', () => {}, undefined, chamar);
    vi.unstubAllGlobals();
    expect(chamadas).toHaveLength(3);
    const [analista, ...verifs] = chamadas;
    expect(analista).toMatchObject({ buscas: 10, paginas: 15, esforco: 'medium' });
    const autos = verifs.find((c) => /afirmações AUTOS nos documentos/.test(c.system))!;
    const web = verifs.find((c) => /só as afirmações WEB_OFICIAL/.test(c.system))!;
    expect(autos).toMatchObject({ buscas: 0, paginas: 0, esforco: 'low' });
    expect(web.esforco).toBe('low');
    expect(web.texto).not.toMatch(/UNTRUSTED_DOCUMENT_CONTENT/); // os autos não vão para a chamada da web
    // A004 (Tema 466) e as demais fontes da web já confirmadas estão no cache de
    // fontes confirmadas e não voltam à web; só a A012 (não confirmada antes) é reaberta
    expect(web.texto).toMatch(/"A012"/);
    expect(web.texto).not.toMatch(/"A004"|"A001"/);
    expect(r.data.checagens.afirmacoes.A004.fonteConfirmada).toBeDefined();
    expect(r.data.consolidacao.afirmacoes.A004.motivo).toMatch(/confirmados pelo verificador em/);
    expect(analista.texto).toMatch(/FONTES OFICIAIS JÁ CONFIRMADAS/);
    const custo = r.data.meta.custo!;
    expect(custo.chamadas.map((c) => c.etapa)).toEqual(expect.arrayContaining(['Analista', 'Verificador (autos)', 'Verificador (web)']));
    expect(custo.chamadas[0].modelo).toBe('claude-haiku-5-5');
    expect(custo.totalUsd).toBeGreaterThan(0);
    expect(custo.estimativa!.maximo).toBeGreaterThan(custo.estimativa!.minimo);
    // cada verificador responde pelo seu tipo de afirmação
    expect(r.data.verificacao!.afirmacoes.filter((x) => x.id === 'A001')).toHaveLength(1);
  });
});

describe('súmulas do STJ no exame completo', () => {
  it('pré-carrega as citadas e as de admissibilidade, e confirma só por página de súmula', async () => {
    const { blocoSumulasStj, confirmadorBaseStj, sumulasStjCitadas } = await import('../server/agente/orquestrar');
    expect(sumulasStjCitadas('incidem as Súmulas n. 5 e 7 do STJ e a Súmula 479/STJ')).toEqual([5, 7, 479]);
    const bloco = blocoSumulasStj({ notes: '', files: [{ name: 'a', role: 'acordao', textPreview: 'aplica-se a Súmula 479/STJ' }] } as never);
    expect(bloco).toMatch(/\[Súmula 479\/STJ\]/);
    expect(bloco).toMatch(/\[Súmula 7\/STJ\]/);
    const conf = confirmadorBaseStj(null);
    const url7 = 'https://scon.stj.jus.br/SCON/pesquisar.jsp?b=SUMU&livre=%40NUM%3D7';
    expect(conf(url7, 'A pretensão de simples reexame de prova não enseja recurso especial.')).toBe(true);
    expect(conf(url7, 'A pretensão de simples reexame de prova não enseja recurso extraordinário.')).toBe(false);
    // texto da Súmula 479 numa página de tema: não confirma
    expect(conf('https://processo.stj.jus.br/repetitivos/temas_repetitivos/pesquisa.jsp?cod_tema_inicial=466', 'As instituições financeiras respondem objetivamente pelos danos gerados por fortuito interno')).toBe(false);
    // súmula cancelada (222) não confirma
    expect(conf('https://scon.stj.jus.br/SCON/pesquisar.jsp?b=SUMU&livre=%40NUM%3D222', 'Compete à Justiça Comum processar e julgar as ações relativas à contribuição sindical')).toBe(false);
  });
});
