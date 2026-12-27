import { describe, expect, it } from 'vitest';
import { custoDoExame, montarTarefa, PROMPTS_PADRAO, resultadoInicial, sugestao, type LogEtapa, type ResultadoAssistente } from '../shared/assistente';
import { extrairDadosBasicos } from '../shared/dadosBasicos';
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
  questoes: [{ numero: '1', titulo: 'Juros', argumento: '', dispositivos: '', tema, temaNum, temaTribunal: 'STJ', temaTese: '', temaSintese: '', temaJustificativa: '', temaTrecho: '' }],
  motor: { provedor: 'claude', modelo: 'm' },
  log: [],
});
describe('valores informados e sugestão', () => {
  it('o informado vale sobre a IA e muda a exigência do tópico de relevância', () => {
    const semInformar = resultadoInicial(resp('nao') as never, []);
    const r = resultadoInicial(resp('nao') as never, [], '', { publicacaoAcordao: '2030-01-01', autos: N, recorrente: ' ' });
    expect(semInformar.prejudicial).toBeFalsy();
    expect(r.dados.publicacaoAcordao).toBe('2030-01-01');
    expect(r.ia.dados.autos).toBe(N);
    expect(r.informados).toEqual(['autos', 'publicacaoAcordao']);
    expect(r.prejudicial?.destino).toBeTruthy();
    expect(sugestao(r)).toMatchObject({ titulo: 'Inadmitir', fundamento: r.prejudicial!.fundamento });
  });
  it('avisa a IA do que não precisa procurar, só no pedido 1', () => {
    expect(montarTarefa('dados', PROMPTS_PADRAO, undefined, undefined, ['autos'])).toContain('CAMPOS JÁ PREENCHIDOS PELO SISTEMA: autos');
    expect(montarTarefa('triagem', PROMPTS_PADRAO, undefined, undefined, ['autos'])).not.toContain('JÁ PREENCHIDOS');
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
    expect(c.partes.map((p) => p.nome)).toEqual(['dados e triagem', 'demais requisitos']);
  });
  it('o medidor separa a chave geral da própria', async () => {
    const m = await medir(['geral'], async () => {
      registrarConsumo('geral', 1);
      registrarConsumo('minha', 2);
    });
    expect([m.usd, m.usdProprio]).toEqual([1, 2]);
  });
});
