import { describe, expect, it } from 'vitest';
import { camposBasicosDe, custoDoExame, montarTarefa, PROMPTS_PADRAO, resultadoInicial, sugestao, type LogEtapa, type ResultadoAssistente } from '../shared/assistente';
import { dadosDasPecas, extrairDadosBasicos } from '../shared/dadosBasicos';
import { medir, registrarConsumo } from '../server/medidor';
import { problemasDosBasicos } from '../src/components/DadosBasicosForm';

const N = '0008645-47.2026.8.16.0045';
const OUTRO = '0010045-96.2026.8.16.0045';
const acordao = (extra = '') => `[p. 1]
PROJUDI - Recurso: ${N} - Ref. mov. 25.1 - Assinado digitalmente por Fulano
10/03/2026: JUNTADA DE ACÓRDÃO. Arq: Acórdão
APELAÇÃO CÍVEL Nº ${N}
APELANTE: BANCO ALFA S.A.
APELADO: JOÃO DA SILVA
RELATOR: DES. BELTRANO
A sentença foi proferida em 02/02/2025, no processo ${OUTRO}.
${extra}
ACORDAM os Desembargadores em negar provimento.
Curitiba, 27 de fevereiro de 2026.`;
const ler = (a: string, r = '') => extrairDadosBasicos([{ papel: 'acordao', texto: a }, ...(r ? [{ papel: 'recurso_especial', texto: r }] : [])]);

describe('dados básicos lidos das peças, sem IA', () => {
  it('número, julgamento e partes', () => {
    expect(ler(acordao(), 'RECORRENTE: João da Silva\nRECORRIDO: Banco Alfa S.A.\nJOÃO DA SILVA vem interpor')).toEqual({ autos: N, dataAcordao: '2026-02-27', recorrente: 'João da Silva', recorrido: 'Banco Alfa S.A.' });
  });
  it('sem rótulos no recurso, o recorrente é quem abre a petição', () => {
    const r = ler(acordao(), 'JOÃO DA SILVA, já qualificado nos autos em que contende com BANCO ALFA S.A., vem interpor RECURSO ESPECIAL');
    expect([r.recorrente, r.recorrido]).toEqual(['JOÃO DA SILVA', 'BANCO ALFA S.A.']);
    const nada = ler(acordao(), 'O recorrente vem interpor RECURSO ESPECIAL');
    expect(nada.recorrente).toBeUndefined();
  });
  it('dois apelantes no mesmo rótulo e quadro do recurso sem dois-pontos', () => {
    const ac = 'Apelação Cível n° ' + N + ' Ap\nApelante(s): BANCO ALFA S/A e Beta Construtora e Incorporadora Ltda\n\nApelado(s): MARIA DE SOUZA\n\nRelator: Fulano\nAnte o exposto, acordam os Desembargadores\n19 de junho de 2026';
    const inicial = 'AO EXCELENTÍSSIMO PRESIDENTE DO\n\nTRIBUNAL DE JUSTIÇA DO ESTADO DO PARANÁ\n\nBETA CONSTRUTORA E INCORPORADORA LTDA., já\n\nqualificada nos autos, vem interpor\n\nRECURSO ESPECIAL';
    // só a abertura da petição: o recorrente é um dos apelantes; o recorrido, o outro polo
    expect(ler(ac, inicial)).toEqual({ autos: N, dataAcordao: '2026-06-19', recorrente: 'Beta Construtora e Incorporadora Ltda', recorrido: 'MARIA DE SOUZA' });
    // com o quadro das razões, valem os nomes dele, mesmo sem o acórdão
    expect(extrairDadosBasicos([{ papel: 'recurso_especial', texto: inicial + '\n\nRecorrente BETA CONSTRUTORA E INCORPORADORA LTDA.\n\nRecorrida MARIA DE SOUZA' }])).toEqual({ recorrente: 'BETA CONSTRUTORA E INCORPORADORA LTDA.', recorrido: 'MARIA DE SOUZA' });
    // sem acórdão nem quadro, só o recorrente
    expect(extrairDadosBasicos([{ papel: 'recurso_especial', texto: inicial }])).toEqual({ recorrente: 'BETA CONSTRUTORA E INCORPORADORA LTDA.' });
    expect(extrairDadosBasicos([{ papel: 'recurso_especial', texto: inicial.replace('CONSTRUTORA E ', 'CONSTRUTORA E\n\n') }])).toEqual({ recorrente: 'BETA CONSTRUTORA E INCORPORADORA LTDA.' });
    // nome na linha de baixo e nome quebrado em duas linhas
    expect(extrairDadosBasicos([{ papel: 'recurso_especial', texto: 'RECORRENTE:\nJosé Lima\nRECORRIDO: Beta Construtora e\nIncorporadora Ltda.' }])).toEqual({ recorrente: 'José Lima', recorrido: 'Beta Construtora e Incorporadora Ltda.' });
    // frase ou título não é nome
    expect(extrairDadosBasicos([{ papel: 'recurso_especial', texto: 'Recorrente foi intimada em 1º de maio\nRECORRENTE NÃO TEM LEGITIMIDADE\nRecorrida apresentou defesa' }])).toEqual({});
  });
  it('a publicação pedida depende das peças juntadas', () => {
    const fixos = ['autos', 'recorrente', 'recorrido', 'recursoExtraordinario'];
    expect(camposBasicosDe([])).toEqual(fixos);
    expect(camposBasicosDe(['recurso_especial'])).toEqual(fixos);
    expect(camposBasicosDe(['acordao', 'recurso_especial'])).toEqual([...fixos, 'dataAcordao', 'publicacaoAcordao']);
    expect(camposBasicosDe(['acordao', 'acordao_embargos'])).toEqual([...fixos, 'dataAcordao', 'publicacaoEmbargos']);
  });
  it('na dúvida, não preenche', () => {
    // carimbo e cabeçalho divergentes
    expect(ler(acordao().replace(`CÍVEL Nº ${N}`, `CÍVEL Nº ${OUTRO}`)).autos).toBeUndefined();
    // dígito verificador errado
    expect(ler(`APELAÇÃO CÍVEL Nº 0008645-48.2026.8.16.0045`).autos).toBeUndefined();
    // duas datas no fecho
    expect(ler(acordao() + '\nCuritiba, 3 de março de 2026.').dataAcordao).toBeUndefined();
    // dois acórdãos recorridos
    expect(extrairDadosBasicos([{ papel: 'acordao', texto: acordao() }, { papel: 'acordao', texto: acordao() }])).toEqual({});
    expect(extrairDadosBasicos([])).toEqual({});
  });
  it('a sessão de julgamento vale sobre a data da assinatura; na sessão virtual, o último dia', () => {
    expect(ler(acordao('O julgamento foi presidido em sessão virtual de 16/02/2026 a 20/02/2026.')).dataAcordao).toBe('2026-02-20');
  });
  it('confere as datas e o número antes do envio', () => {
    expect(problemasDosBasicos({})).toEqual([]);
    expect(problemasDosBasicos({ dataAcordao: '2026-02-20', publicacaoAcordao: '2026-02-25', autos: N })).toEqual([]);
    expect(problemasDosBasicos({ dataAcordao: '2026-02-20', publicacaoAcordao: '2026-02-10' })).toHaveLength(1);
    expect(problemasDosBasicos({ publicacaoAcordao: '99/99/2026' })).toHaveLength(1);
    expect(problemasDosBasicos({ autos: '123' })).toHaveLength(1);
  });
});

const dados = { documentosLidos: '', autos: '', recorrente: '', recorrido: '', orgao: '', alineas: 'a', dataAcordao: '', publicacaoAcordao: '2020-01-01', publicacaoEmbargos: '', topicoRelevancia: 'nao', topicoRelevanciaTrecho: '', ementa: '', embargos: '', contrarrazoes: '', decisao: 'acordao', decisaoJustificativa: '', decisaoTrecho: '', alertaDescricao: '', alertaArquivo: '', alertaPagina: '', alertaTrecho: '', paginas: '' };
const resp = (tema: string, temaNum = '') => ({
  dados,
  questoes: [{ numero: '1', titulo: 'Juros', argumento: '', dispositivos: '', tema, temaNum, temaTribunal: 'STJ', temaTese: '', temaSintese: '', temaJustificativa: '', temaRessalva: '', temaTrecho: '' }],
  motor: { provedor: 'claude', modelo: 'm' },
  log: [],
});
describe('todos os dados do processo, sem IA', () => {
  const longo = 'As razões tratam da matéria de fundo, com exposição dos fatos e do direito aplicável ao caso concreto. '.repeat(20);
  const ACORDAO = `APELAÇÃO CÍVEL Nº ${N}\nAPELANTE: BANCO ALFA S.A.\nAPELADO: JOSÉ LIMA\n\nAPELAÇÃO CÍVEL. AÇÃO DE COBRANÇA.\nCONTRATO DE MÚTUO. JUROS DE MORA.\nRECURSO CONHECIDO E DESPROVIDO.\n\nVISTOS, relatados e discutidos.\n\nI – RELATÓRIO\n${longo}\nAnte o exposto, acordam os Desembargadores da Décima Quinta Câmara Cível do TRIBUNAL DE JUSTIÇA DO PARANÁ, por unanimidade, em negar provimento.`;
  const recurso = (abre: string, meio = '') => `BANCO ALFA S.A. vem interpor RECURSO ESPECIAL, com fundamento no ${abre}, pelas razões seguintes.\n${meio}\n${longo}`;
  const lidos = (rec: string, ac = ACORDAO, mais: Array<{ papel: string; nome: string; texto: string }> = []) =>
    dadosDasPecas([{ papel: 'acordao', nome: 'a.pdf', texto: ac }, { papel: 'recurso_especial', nome: 'r.pdf', texto: rec }, ...mais], { autos: N });
  it('órgão, natureza da decisão, ementa e alínea', () => {
    const d = lidos(recurso('artigo\n105, inciso III, alínea "a" da Constituição Federal'));
    expect(d).toMatchObject({ autos: N, orgao: '15ª Câmara Cível', decisao: 'acordao', alineas: 'a', topicoRelevancia: 'nao', embargos: '', contrarrazoes: '', documentosLidos: 'a.pdf; r.pdf' });
    expect(d.ementa).toMatch(/^APELAÇÃO CÍVEL\. AÇÃO DE COBRANÇA\. CONTRATO DE MÚTUO\..*DESPROVIDO\.$/s);
    expect(d.decisaoTrecho).toContain('Décima Quinta Câmara Cível');
  });
  it.each([
    ['art. 105, III, "a" e "c", da Constituição', 'a; c'],
    ['art. 105, III, a, da CF', 'a'],
    ['alíneas "a" e "c" do inciso III do art. 105 da CF', 'a; c'],
    ['permissivo constitucional', ''],
  ])('alíneas: %s', (abre, esperado) => expect(lidos(recurso(abre)).alineas).toBe(esperado));
  it('decisão monocrática só com o nome no alto e sem fecho colegiado', () => {
    expect(lidos(recurso('art. 105, III, a'), `DECISÃO MONOCRÁTICA\nTrata-se de apelação.\n${longo}`).decisao).toBe('monocratica');
    expect(lidos(recurso('art. 105, III, a'), `${longo}\nMenciona-se decisão monocrática anterior.`).decisao).toBe('');
  });
  it('tópico de relevância: título, menção sem título e silêncio', () => {
    expect(lidos(recurso('art. 105, III, a', 'II – DA RELEVÂNCIA DA QUESTÃO FEDERAL')).topicoRelevancia).toBe('sim');
    expect(lidos(recurso('art. 105, III, a', 'O recurso demonstra a relevância da questão federal, como se verá.')).topicoRelevancia).toBe('');
    expect(lidos('curto').topicoRelevancia).toBe('');
  });
  it('resultado dos embargos e contrarrazões, pelas peças juntadas', () => {
    const ed = (fim: string) => ({ papel: 'acordao_embargos', nome: 'ed.pdf', texto: `${longo}\nacordam os Desembargadores da 15ª Câmara Cível, por unanimidade, em ${fim}.` });
    const r = (fim: string) => lidos(recurso('art. 105, III, a'), ACORDAO, [ed(fim)]).embargos;
    expect(['rejeitar os embargos', 'julgar pelo Não-Acolhimento de Embargos de Declaração', 'acolher em parte os embargos', 'acolher os embargos', 'não conhecer dos embargos', 'decidir assim'].map(r)).toEqual(['rejeitados', 'rejeitados', 'acolhidos em parte', 'acolhidos', 'não conhecidos', '']);
    expect(lidos(recurso('art. 105, III, a'), ACORDAO, [{ papel: 'contrarrazoes', nome: 'c.pdf', texto: 'x' }]).contrarrazoes).toBe('sim');
  });
});

describe('valores informados e sugestão', () => {
  it('a data preenchida muda a exigência do tópico de relevância', () => {
    const semInformar = resultadoInicial(resp('nao') as never, []);
    const r = resultadoInicial({ ...resp('nao'), dados: { ...dados, publicacaoAcordao: '2030-01-01', autos: N } } as never, []);
    expect(semInformar.prejudicial).toBeFalsy();
    expect(r.dados.publicacaoAcordao).toBe('2030-01-01');
    expect(r.ia.dados.autos).toBe(N);
    // nenhum dado do processo vem da IA
    expect(r.informados).toEqual(expect.arrayContaining(['autos', 'ementa', 'orgao', 'embargos']));
    expect(r.prejudicial?.destino).toBeTruthy();
    expect(sugestao(r)).toMatchObject({ titulo: 'Inadmitir', fundamento: r.prejudicial!.fundamento });
  });
  it('acórdão conforme o tema: negar seguimento com o tema', () => {
    const s = sugestao(resultadoInicial(resp('conforme', '1.076') as never, []) as ResultadoAssistente)!;
    expect(s.titulo).toBe('Negar seguimento');
    expect(JSON.stringify(s)).toContain('1.030, I');
    expect(JSON.stringify(s)).toContain('1.076/STJ');
  });
  it('exame incompleto não sugere nada', () => expect(sugestao(resultadoInicial(resp('nao') as never, []) as ResultadoAssistente)).toBeNull());
  it('custo por etapa, com aviso do que não tem preço', () => {
    const l = (etapa: string, usd: number | null) => ({ etapa, usd, ok: true, inicio: '', segundos: 1, modelo: 'm', detalhe: '', entrada: 1, saida: 1 }) as unknown as LogEtapa;
    const c = custoDoExame([l('Pedido 1: dados', 0.1), l('Pedido 2: triagem', 0.2), l('Pedido 3: demais requisitos', 0.3), l('Verificação do pedido 3', null)]);
    expect(c.usd).toBeCloseTo(0.6);
    expect(c.semPreco).toBe(true);
    expect(c.partes.map((p) => p.nome)).toEqual(['triagem', 'demais requisitos']);
  });
  it('o medidor separa a chave geral da própria', async () => {
    const m = await medir(['geral'], async () => {
      registrarConsumo('geral', 1);
      registrarConsumo('minha', 2);
    });
    expect([m.usd, m.usdProprio]).toEqual([1, 2]);
  });
});
