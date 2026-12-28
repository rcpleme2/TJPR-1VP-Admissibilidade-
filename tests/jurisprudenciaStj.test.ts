import { afterEach, describe, expect, it, vi } from 'vitest';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  chavesDasReferencias,
  chavesDoTexto,
  escolherAcordaos,
  entradaDoArquivo,
  montarIndice,
  candidatosPorDispositivos,
  registroDoEspelho,
  ressalvaDaEmenta,
  rotuloChave,
} from '../shared/jurisprudenciaStj';
import { atualizarJurisprudencia, avisosDasBases, buscarJurisprudencia, configurarJurisprudenciaStj, pesquisarJurisprudencia, situacaoJurisprudencia } from '../server/jurisprudenciaStj';
import { citacaoAcordao, ementaComReferencia, linkInteiroTeor, nomeProprio } from '../shared/jurisprudenciaStj';
import { jurisprudenciaDasQuestoes, textoJurisprudencia } from '../server/assistente';
import { criarStoreMemoria } from '../server/store/memory';
import { idArquivo } from '../server/store/firestore';

describe('dispositivos citados', () => {
  it('lê artigos e diplomas do texto livre, sem confundir parágrafos', () => {
    expect(chavesDoTexto('arts. 489, § 1º, IV, e 1.022 do CPC').sort()).toEqual(['CPC:1022', 'CPC:489']);
    expect(chavesDoTexto('violação do art. 186 do Código Civil')).toEqual(['CC:186']);
    expect(chavesDoTexto('art. 51 da Lei n. 8.245/1991')).toEqual(['L8245/1991:51']);
    expect(chavesDoTexto('Lei 8.245/91, art. 51')).toEqual(['L8245/1991:51']);
    expect(chavesDoTexto('arts. 6º e 14 do CDC').sort()).toEqual(['CDC:14', 'CDC:6']);
  });

  it('lê as referências legislativas do espelho', () => {
    const refs = ['LEG:FED LEI:010406 ANO:2002 CC-02 CÓDIGO CIVIL DE 2002 ART:00186 ART:00927', 'LEG:FED CFB:****** ANO:1988 ART:00005'];
    expect(chavesDasReferencias(refs).sort()).toEqual(['CC:186', 'CC:927', 'CF:5']);
  });

  it('rótulo legível', () => {
    expect(rotuloChave('CC:186')).toBe('art. 186 do CC');
    expect(rotuloChave('L8245/1991:51')).toBe('art. 51 da Lei 8.245/1991');
  });
});

const espelho = (id: string, numero: string, ementa: string, refs: string[] = [], data = '20261110') => ({
  id,
  siglaClasse: 'AgInt no AREsp',
  numeroProcesso: numero,
  ministroRelator: 'MINISTRA FULANA',
  dataDecisao: data,
  ementa,
  referenciasLegislativas: refs,
  numeroRegistro: '202600643328',
  dataPublicacao: 'DJEN       DATA:03/11/2026',
});

const EMENTA_DANO =
  'CIVIL. RESPONSABILIDADE CIVIL. DANO MORAL. INSCRIÇÃO INDEVIDA EM CADASTRO DE INADIMPLENTES. Dano moral presumido (in re ipsa), nos termos dos arts. 186 e 927 do Código Civil.';
const EMENTA_LOCACAO = 'LOCAÇÃO COMERCIAL. AÇÃO RENOVATÓRIA. Requisitos do art. 51 da Lei n. 8.245/1991 não preenchidos. Prazo decadencial.';
const EMENTA_GENERICA = 'PROCESSUAL CIVIL. Ausência de violação dos arts. 489 e 1.022 do CPC. Acórdão fundamentado. Agravo interno desprovido.';

describe('registro, índice e escolha', () => {
  it('descarta acórdão só com dispositivos de cabimento e guarda o registro compacto', () => {
    expect(registroDoEspelho(espelho('1', '123', EMENTA_GENERICA))).toBeNull();
    const r = registroDoEspelho(espelho('2', '2345678', EMENTA_DANO, ['LEG:FED LEI:010406 ANO:2002 ART:00186']))!;
    expect(r[1]).toBe('AgInt no AREsp 2.345.678');
    expect(r[3]).toBe('2026-11-10');
    expect(r[5].sort()).toEqual(['CC:186', 'CC:927']);
    expect(r.slice(6)).toEqual(['202600643328', 'DJEN 03/11/2026']);
    // a ementa é guardada inteira (para copiar)
    const longa = registroDoEspelho(espelho('3', '9', `${EMENTA_DANO} ${'x '.repeat(1500)}`))!;
    expect(longa[4].length).toBeGreaterThan(3000);
  });

  it('aponta acórdão que pode não ter decidido o mérito, sem descartá-lo', () => {
    expect(ressalvaDaEmenta('Reexame de provas. Incidência da Súmula 7/STJ. Agravo interno desprovido.')).toMatch(/a Súmula 7:/);
    expect(ressalvaDaEmenta('AUSÊNCIA DE PREQUESTIONAMENTO. SÚMULAS N. 282 E 356 DO STF.')).toMatch(/as Súmulas 282, 356:/);
    expect(ressalvaDaEmenta('Agravo interno não conhecido.')).toMatch(/não conhecido/);
    expect(ressalvaDaEmenta('Questão de direito. Afastada a Súmula 7/STJ. Recurso provido.')).toBe('');
    expect(ressalvaDaEmenta('Consonância com a jurisprudência. Súmula 83/STJ. Dano moral presumido.')).toBe('');
    const reg = (id: string, em: string) => registroDoEspelho(espelho(id, id, em))!;
    const c = [reg('1', `${EMENTA_DANO} Súmula 7/STJ.`), reg('2', `RECURSO. ${EMENTA_DANO}`)].map((registro) => ({ registro, orgao: 'terceira-turma', pontosChave: 1 }));
    const a = escolherAcordaos(c, 'dano moral', ['CC:186']);
    expect(a.map((x) => Boolean(x.ressalva))).toEqual([false, true]);
    expect(textoJurisprudencia({ '1': a }, '2026-12-01')).toContain('Atenção: Aplicou a Súmula 7');
  });

  it('o índice não corta os acórdãos mais antigos de um dispositivo muito citado', () => {
    const arq = (nome: string, orgao: string, n: number) => ({ orgao, nome, registros: Array.from({ length: n }, (_, i) => registroDoEspelho(espelho(`${nome}${i}`, `${i + 1}`, EMENTA_DANO))!) });
    const ind = montarIndice([arq('20261130', 'terceira-turma', 500), arq('20260131', 'quarta-turma', 3)].map((a) => entradaDoArquivo(a, 'v')));
    expect(candidatosPorDispositivos(ind, ['CC:186'], 400, (e) => e.orgao === 'quarta-turma')).toHaveLength(3);
  });

  it('avisa quando as bases atualizadas à mão ficam antigas', () => {
    const agora = Date.parse('2026-12-22T00:00:00Z');
    expect(avisosDasBases({ sumulas: '2026-12-01', jurisprudencia: '2026-12-20T00:00:00Z' }, agora)).toEqual([]);
    expect(avisosDasBases({ sumulas: '2026-06-01', jurisprudencia: '2026-10-01T00:00:00Z' }, agora)).toHaveLength(2);
    expect(avisosDasBases({ sumulas: '2026-12-01' }, agora)[0]).toMatch(/ainda não foi carregada/);
  });

  it('acha pelos dispositivos e ordena pela semelhança com a questão', () => {
    const registros = [espelho('a', '1', EMENTA_DANO), espelho('b', '2', EMENTA_LOCACAO), espelho('c', '3', `${EMENTA_DANO} Valor da indenização.`)]
      .map(registroDoEspelho)
      .filter((x) => x !== null);
    const arquivo = { orgao: 'terceira-turma', nome: '20261130', registros };
    const ind = montarIndice([entradaDoArquivo(arquivo, 'v1')]);
    const refs = candidatosPorDispositivos(ind, ['CC:186']);
    expect(refs).toHaveLength(2);
    const achados = escolherAcordaos(
      refs.map((r) => ({ registro: registros[r & 0xffff], orgao: 'terceira-turma', pontosChave: 1 })),
      'inscrição indevida em cadastro de inadimplentes dano moral',
      ['CC:186'],
    );
    expect(achados[0].orgao).toBe('Terceira Turma');
    expect(achados[0].dispositivos).toEqual(['CC:186']);
  });
});

describe('base no servidor (portal de dados abertos simulado)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const portal = (arquivos: Record<string, unknown[]>) =>
    vi.fn(async (url: string) => {
      const u = String(url);
      const pkg = u.match(/package_show\?id=espelhos-de-acordaos-(.+)$/);
      if (pkg) {
        const resources =
          pkg[1] === 'terceira-turma'
            ? [
                { id: 'r1', name: '20261130.json', url: 'https://portal.stj.jus.br/t3/20261130.json', last_modified: '2026-12-05' },
                { id: 'r0', name: '20200131.json', url: 'https://portal.stj.jus.br/t3/20200131.json', last_modified: '2020-02-05' }, // fora do período
                { id: 'rx', name: 'dicionario.csv', url: 'https://portal.stj.jus.br/t3/dic.csv' },
              ]
            : [];
        return new Response(JSON.stringify({ result: { resources } }), { status: 200 });
      }
      const nome = u.split('/').pop()!;
      if (arquivos[nome]) return new Response(JSON.stringify(arquivos[nome]), { status: 200 });
      return new Response('não', { status: 404 });
    });

  it('atualiza, guarda no armazenamento e acha os acórdãos de uma questão', async () => {
    const store = criarStoreMemoria();
    configurarJurisprudenciaStj(store);
    expect((await situacaoJurisprudencia()).disponivel).toBe(false);
    expect(await buscarJurisprudencia([{ numero: '1', dispositivos: 'art. 186 do CC', texto: 'dano moral' }])).toBeNull();

    const f = portal({
      '20261130.json': [espelho('a', '1', EMENTA_DANO), espelho('b', '2', EMENTA_LOCACAO), espelho('c', '3', EMENTA_GENERICA)],
    });
    vi.stubGlobal('fetch', f);
    const r = await atualizarJurisprudencia();
    expect(r).toMatchObject({ processados: 1, pendentes: 0, falhas: [] });
    expect(r.situacao).toMatchObject({ disponivel: true, arquivos: 1, acordaos: 2, maisRecente: '20261130' });
    expect(f.mock.calls.some(([u]) => String(u).includes('20200131'))).toBe(false);
    const blob = await store.arquivos.ler('juris-stj/terceira-turma/20261130.json.gz');
    expect(JSON.parse(gunzipSync(blob!.dados).toString()).registros).toHaveLength(2);

    // sem mudança no portal: nada a baixar
    expect((await atualizarJurisprudencia()).processados).toBe(0);

    // outra instância lê do armazenamento
    configurarJurisprudenciaStj(store);
    const b = await buscarJurisprudencia([
      { numero: '1', dispositivos: 'arts. 186 e 927 do Código Civil; art. 1.022 do CPC', texto: 'inscrição indevida dano moral' },
      { numero: '2', dispositivos: 'art. 1.022 do CPC', texto: 'omissão' },
    ]);
    expect(b!.porQuestao['1'].map((a) => a.processo)).toEqual(['AgInt no AREsp 1']);
    expect(b!.porQuestao['2']).toBeUndefined();

    const j = await jurisprudenciaDasQuestoes([
      { numero: '1', titulo: 'Dano moral', argumento: 'inscrição indevida', dispositivos: 'art. 186 do CC', temaSintese: '' },
    ]);
    expect(j.acordaosStj['1']).toHaveLength(1);
    expect(j.partes[0].kind).toBe('text');
    const texto = (j.partes[0] as { text: string }).text;
    expect(texto).toContain('JURISPRUDÊNCIA DO STJ');
    expect(texto).toContain('Súmula 83/STJ');
    expect(texto).toContain('AgInt no AREsp 1, Terceira Turma');

    // tela de Pesquisa: dispositivo obrigatório, filtros de órgão e período
    const p = await pesquisarJurisprudencia({ dispositivos: 'art. 186 do CC', q: 'dano moral' });
    expect(p!.chaves).toEqual(['CC:186']);
    expect(p!.acordaos.map((a) => a.processo)).toEqual(['AgInt no AREsp 1']);
    expect((await pesquisarJurisprudencia({ dispositivos: 'art. 186 do CC', orgao: 'quarta-turma' }))!.acordaos).toEqual([]);
    expect((await pesquisarJurisprudencia({ dispositivos: 'art. 186 do CC', desde: '2026-11-11' }))!.acordaos).toEqual([]);
    expect((await pesquisarJurisprudencia({ dispositivos: 'art. 186 do CC', desde: '2026-11-01', ate: '2026-11-30' }))!.acordaos).toHaveLength(1);
    await expect(pesquisarJurisprudencia({ dispositivos: 'arts. 489 e 1.022 do CPC' })).rejects.toThrow(/cabimento/);
    await expect(pesquisarJurisprudencia({ dispositivos: 'dano moral' })).rejects.toThrow(/ao menos um dispositivo/);
  });

  it('pesquisa pela questão jurídica, também sem artigo de mérito, e traz os julgados citados nas peças', async () => {
    const store = criarStoreMemoria();
    configurarJurisprudenciaStj(store);
    const outra = (n: string) => espelho(n, `${n}00000`, `TRIBUTÁRIO. TAXA DE LIXO ${n}. LANÇAMENTO. Art. 150 do CTN. Cobrança regular.`);
    vi.stubGlobal('fetch', portal({ '20261130.json': [espelho('a', '2345678', EMENTA_DANO), espelho('b', '3456789', EMENTA_LOCACAO), ...['4', '5', '6', '7'].map(outra)] }));
    await atualizarJurisprudencia();
    const q = (x: object) => ({ numero: '1', titulo: 'Renovação do contrato', argumento: 'o prazo foi cumprido', temaSintese: '', dispositivos: '', ...x });
    // artigo de outra matéria: a questão jurídica prevalece sobre a coincidência de artigo
    const porTexto = await buscarJurisprudencia([{ numero: '1', dispositivos: 'art. 1.022 do CPC', texto: 'locação comercial ação renovatória prazo decadencial' }]);
    expect(porTexto!.porQuestao['1']!.map((a) => a.processo)).toEqual(['AgInt no AREsp 3.456.789']);
    expect(porTexto!.porTexto).toBe(true);
    // assunto que não está na base: nada, em vez de acórdão sem relação
    expect((await buscarJurisprudencia([{ numero: '1', dispositivos: '', texto: 'usucapião de imóvel rural' }]))!.porQuestao).toEqual({});

    const pecas = [{ name: 'r', role: 'recurso_especial', mimeType: 'text/plain', textPreview: 'cita o AREsp 2.345.678/SP e o REsp 2.999.999/SP' }] as never;
    const j = await jurisprudenciaDasQuestoes([q({ termosBusca: 'locação comercial; ação renovatória; [RECORRENTE 1]', tipoProcesso: 'ação renovatória', dispositivos: 'art. 51 da Lei 8.245/91' })], pecas);
    expect(j.acordaosStj.citados!.map((a) => a.processo)).toEqual(['AgInt no AREsp 2.345.678']);
    expect(j.pesquisaStj).toMatchObject({
      porTexto: true, desde: '2026-11', ate: '2026-11',
      questoes: { '1': { artigos: ['art. 51 da Lei 8.245/1991'], termos: 'locação comercial; ação renovatória;', tipoProcesso: 'ação renovatória', achados: 1 } },
      citados: [{ processo: 'AREsp 2.345.678', achado: true }, { processo: 'REsp 2.999.999', achado: false }],
    });
    const texto = (j.partes[0] as { text: string }).text;
    expect(texto).toMatch(/citados nas peças e localizados na base[\s\S]*2\.345\.678/);
    expect(texto).toMatch(/NÃO localizados na base.*REsp 2\.999\.999/);
    expect(texto).toContain('de 11/2026 a 11/2026');
  });

  it('índice antigo, sem palavras: pesquisa pelos artigos, diz isso, e a atualização o completa sem baixar de novo', async () => {
    const store = criarStoreMemoria();
    configurarJurisprudenciaStj(store);
    const f = portal({ '20261130.json': [espelho('a', '1', EMENTA_DANO), espelho('b', '2', EMENTA_LOCACAO)] });
    vi.stubGlobal('fetch', f);
    await atualizarJurisprudencia();
    const nome = 'juris-stj/indice.json.gz';
    const g = JSON.parse(gunzipSync((await store.arquivos.ler(nome))!.dados).toString());
    for (const e of g.entradas) {
      delete e.termos;
      delete e.processos;
    }
    await store.arquivos.gravar(nome, gzipSync(JSON.stringify(g)), g.em);
    configurarJurisprudenciaStj(store);
    const q = [{ numero: '1', dispositivos: 'art. 186 do CC', texto: 'dano moral' }];
    const b = await buscarJurisprudencia(q);
    expect(b).toMatchObject({ porTexto: false });
    expect(b!.porQuestao['1']).toHaveLength(1);
    f.mockClear();
    const r = await atualizarJurisprudencia();
    expect(r).toMatchObject({ processados: 1, pendentes: 0, situacao: { semTexto: 0 } });
    expect(f.mock.calls.some(([u]) => String(u).endsWith('.json'))).toBe(false);
    expect((await buscarJurisprudencia(q))!.porTexto).toBe(true);
  });

  it('sem acórdão pertinente, o bloco diz isso', () => {
    expect(textoJurisprudencia({}, '2026-12-01T00:00:00Z')).toContain('não localizou acórdãos');
  });
});

describe('nome dos arquivos no Firestore', () => {
  it('a barra não vira separador de coleção; nomes antigos não mudam', () => {
    expect(idArquivo('juris-stj/indice.json.gz')).toBe('juris-stj__indice.json.gz');
    expect(idArquivo('juris-stj/terceira-turma/20261130.json.gz')).toBe('juris-stj__terceira-turma__20261130.json.gz');
    expect(idArquivo('temas-stj.csv.gz')).toBe('temas-stj.csv.gz');
  });
});

describe('citação do acórdão', () => {
  it('segue o manual: relator em nome próprio e data DD/MM/AAAA', () => {
    expect(nomeProprio('JOÃO OTÁVIO DE NORONHA')).toBe('João Otávio de Noronha');
    expect(citacaoAcordao({ processo: 'AgInt no AREsp 3.121.492', relator: 'DANIELA TEIXEIRA', orgao: 'Terceira Turma', data: '2026-10-07' })).toBe(
      'AgInt no AREsp 3.121.492, Rel. Min. Daniela Teixeira, Terceira Turma, julgado em 07/10/2026',
    );
    const a = { processo: 'AREsp 3.192.635', relator: 'NANCY ANDRIGHI', orgao: 'Terceira Turma', data: '2026-10-27', publicacao: 'DJEN 03/11/2026', registro: '202600643328', ementa: 'EMENTA.' };
    expect(citacaoAcordao(a)).toBe('AREsp 3.192.635, Rel. Min. Nancy Andrighi, Terceira Turma, julgado em 27/10/2026, DJEN de 03/11/2026');
    expect(ementaComReferencia(a)).toBe('EMENTA.\n(AREsp 3.192.635, Rel. Min. Nancy Andrighi, Terceira Turma, julgado em 27/10/2026, DJEN de 03/11/2026)');
    expect(linkInteiroTeor(a)).toBe('https://scon.stj.jus.br/SCON/GetInteiroTeorDoAcordao?num_registro=202600643328&dt_publicacao=03/11/2026');
    expect(linkInteiroTeor({ registro: undefined, publicacao: 'DJEN 03/11/2026' })).toBeNull();
  });
});
