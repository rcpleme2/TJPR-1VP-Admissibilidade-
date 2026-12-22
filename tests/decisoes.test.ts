import { describe, expect, it } from 'vitest';
import { atende, interpretarDispositivos, rotuloDispositivo } from '../shared/dispositivos';
import { anonimizar, aplicarEdicao, filtrarDecisoes, indiceDecisoes, montarDecisao, sumulasDe } from '../shared/decisoes';
import { alteracoesDetalhadas } from '../shared/trilha';
import { exemploAssistente } from '../server/exemploAssistente';

const rot = (t: string) => interpretarDispositivos(t).map((d) => rotuloDispositivo(d));
const autor = { id: 'u1', nome: 'Ana' };

describe('dispositivos legais', () => {
  it('separa lei, artigo, parágrafo, inciso e alínea', () => {
    expect(interpretarDispositivos('art. 489, § 1º, IV, do Código de Processo Civil')).toEqual([{ diploma: 'CPC', artigo: '489', paragrafo: '1', inciso: 'IV' }]);
    expect(rot('art. 105, III, "a" e "c", da Constituição Federal')).toEqual(['art. 105, III, "a", da CF', 'art. 105, III, "c", da CF']);
    expect(rot('arts. 186 e 927 do CC e 14 do CDC')).toEqual(['art. 186 do CC', 'art. 927 do CC', 'art. 14 do CDC']);
    expect(rot('§ 1º do art. 85 do CPC')).toEqual(['art. 85, § 1º, do CPC']);
    expect(rot('art. 1.022, I e II, do CPC/2015')).toEqual(['art. 1.022, I, do CPC', 'art. 1.022, II, do CPC']);
    expect(rot('art. 3º, parágrafo único, da Lei n. 8.245/91')).toEqual(['art. 3º, parágrafo único, da Lei 8.245/1991']);
    expect(rot('art. 14 da Lei 8.078/90')).toEqual(['art. 14 do CDC']);
    expect(rot('Súmula 7 do STJ; art. 489; art. 1.022 do CPC')).toEqual(['art. 489 do CPC', 'art. 1.022 do CPC']);
    expect(rot('art. 20, § 4º, do CPC/73')).toEqual(['art. 20, § 4º, do CPC/1973']);
  });
  it('consulta hierárquica: o que não é indicado vale qualquer valor', () => {
    const d = { diploma: 'CPC', artigo: '489', paragrafo: '1', inciso: 'IV' };
    expect(atende(d, { diploma: 'CPC', artigo: '489' })).toBe(true);
    expect(atende(d, { artigo: '489', inciso: 'iv' })).toBe(true);
    expect(atende(d, { diploma: 'CPC', artigo: '489', paragrafo: '1º' })).toBe(true);
    expect(atende(d, { diploma: 'CPC', artigo: '489', inciso: 'V' })).toBe(false);
    expect(atende(d, { diploma: 'CC', artigo: '489' })).toBe(false);
  });
});

describe('banco de decisões', () => {
  const r = exemploAssistente();
  const dec = montarDecisao('c1', '0004521-56.2022.8.16.0014', r, autor, '2026-12-10T10:00:00Z');

  it('não guarda o nome das partes', () => {
    const tudo = JSON.stringify(dec);
    expect(tudo).not.toMatch(/Transportadora Horizonte|Marina Albuquerque/i);
    expect(dec.minuta).toContain('[RECORRENTE]');
    expect(anonimizar('A Construtora Alfa S.A. e a Construtora Alfa recorrem contra João da Silva.', { recorrente: 'Construtora Alfa S.A.', recorrido: 'João da Silva' })).toBe(
      'A [RECORRENTE] e a [RECORRENTE] recorrem contra [RECORRIDO].',
    );
  });

  it('sistematiza questões, dispositivos, súmulas e desfechos', () => {
    expect(dec.questoes).toHaveLength(3);
    // há questão admitida: a que tem óbice segue por arrastamento, e o banco não registra a Súmula 7 como aplicada
    expect(dec.questoes[1]).toMatchObject({ desfecho: 'ADMITIR', fundamentos: ['Súmulas 292 e 528/STF (arrastamento)'] });
    const inad = montarDecisao('c3', '0004521-56.2022.8.16.0014', { ...r, questoes: r.questoes.slice(0, 2) }, autor, '2026-12-10T10:00:00Z');
    expect(inad.questoes[1]).toMatchObject({ desfecho: 'INADMITIR', fundamentos: ['Súmula 7/STJ'] });
    expect(dec.questoes[0].normas.some((n) => n.diploma === 'CPC' && n.artigo === '1022')).toBe(true);
    expect(inad.sumulas).toContain('Súmula 7/STJ');
    expect(dec.sumulas).toEqual(['Súmula 292/STF', 'Súmula 528/STF']);
    expect(dec.desfechos).toEqual(['ADMITIR']);
    expect(sumulasDe('Súmulas 282 e 356/STF; Súmula 13/STJ')).toEqual(['Súmula 282/STF', 'Súmula 356/STF', 'Súmula 13/STJ']);
  });

  it('tema do STF sai com /STF (fundamento, índice e pesquisa); sem o campo, vale STJ', () => {
    const base = exemploAssistente();
    const conforme = (temaTribunal: string, temaJustificativa = '') => ({
      ...base,
      prejudicial: null,
      questoes: base.questoes.map((q, i) => (i === 0 ? { ...q, tema: 'conforme', temaNum: '1046', temaTribunal, temaJustificativa } : q)),
    });
    const stf = montarDecisao('s1', '0004521-56.2022.8.16.0014', conforme('STF'), autor, '2026-12-10T10:00:00Z');
    expect(stf.questoes[0]).toMatchObject({ temaTribunal: 'STF', fundamentos: ['Tema 1046/STF'] });
    expect(stf.temas).toContain('1046/STF');
    expect(filtrarDecisoes([stf], { tema: '1046' })).toHaveLength(1);
    const antigo = montarDecisao('s2', '0004521-56.2022.8.16.0014', conforme(''), autor, '2026-12-10T10:00:00Z');
    expect(antigo.questoes[0].fundamentos).toEqual(['Tema 1046/STJ']);
    const deduzido = montarDecisao('s3', '0004521-56.2022.8.16.0014', conforme('', 'tese de repercussão geral do STF'), autor, '2026-12-10T10:00:00Z');
    expect(deduzido.questoes[0].fundamentos).toEqual(['Tema 1046/STF']);
  });

  it('pesquisa por dispositivo, súmula, desfecho, texto e período', () => {
    const outra = { ...dec, id: 'c2', sumulas: [], desfechos: ['NEGAR_SEGUIMENTO' as const], questoes: dec.questoes.map((q) => ({ ...q, normas: interpretarDispositivos('art. 85, § 11, do CPC') })), aprovadoEm: '2026-11-01T00:00:00Z' };
    const lista = [dec, outra];
    expect(filtrarDecisoes(lista, { dispositivo: 'art. 1.022 do CPC' }).map((d) => d.id)).toEqual(['c1']);
    expect(filtrarDecisoes(lista, { lei: 'CPC', artigo: '85', paragrafo: '11' }).map((d) => d.id)).toEqual(['c2']);
    expect(filtrarDecisoes(lista, { lei: 'CPC' })).toHaveLength(2);
    expect(filtrarDecisoes(lista, { dispositivo: 'texto sem artigo' })).toHaveLength(0);
    expect(filtrarDecisoes(lista, { sumula: 'Súmula 528/STF' }).map((d) => d.id)).toEqual(['c1']);
    expect(filtrarDecisoes(lista, { desfecho: 'NEGAR_SEGUIMENTO' }).map((d) => d.id)).toEqual(['c2']);
    expect(filtrarDecisoes(lista, { q: 'juros MORA' }).length).toBe(2);
    expect(filtrarDecisoes(lista, { de: '2026-12-01' }).map((d) => d.id)).toEqual(['c1']);
    const ind = indiceDecisoes(lista);
    expect(ind.total).toBe(2);
    expect(ind.leis.find((l) => l.diploma === 'CPC')?.n).toBe(2);
    expect(ind.sumulas).toEqual([{ sumula: 'Súmula 292/STF', n: 1 }, { sumula: 'Súmula 528/STF', n: 1 }]);
  });

  it('edição reinterpreta os dispositivos e registra quem editou', () => {
    const e = aplicarEdicao(dec, { questoes: [{ numero: '3', titulo: 'Juros', dispositivos: 'art. 398 do CC; art. 240 do CPC' }], palavrasChave: ['juros', 'juros'] }, { id: 'adm', nome: 'Admin' }, '2026-12-11T00:00:00Z');
    expect(e.questoes[2].normas.map((n) => `${n.diploma}:${n.artigo}`)).toEqual(['CC:398', 'CPC:240']);
    expect(e.palavrasChave).toEqual(['juros']);
    expect(e.editadoPor?.nome).toBe('Admin');
    expect(e.aprovadoPor).toEqual(autor);
  });
});

describe('trilha de alterações', () => {
  it('registra campo, valor anterior e novo', () => {
    const a = exemploAssistente();
    const b = structuredClone(a);
    b.dados.orgao = '10ª Câmara Cível';
    b.requisitos![1].fatos = 'nao';
    b.conferidos = { 'q2.fatos': { por: 'Ana', em: 'x' } };
    b.minutaEditada = 'texto';
    const t = alteracoesDetalhadas(a, b);
    expect(t).toEqual(
      expect.arrayContaining([
        { campo: 'Órgão julgador', de: '9ª Câmara Cível', para: '10ª Câmara Cível' },
        { campo: 'Questão 2: Fatos, provas e contrato', de: 'Reexame de provas (Súmula 7/STJ)', para: 'Só de direito' },
        { campo: 'Conferido', de: '', para: 'Questão 2: Fatos, provas e contrato' },
        { campo: 'Minuta', de: 'gerada pelo sistema', para: 'editada à mão' },
      ]),
    );
    expect(alteracoesDetalhadas(a, structuredClone(a))).toEqual([]);
  });
});
