import { describe, expect, it } from 'vitest';
import { localizarNoTexto, origensDosTrechos, soLetras, trechoAchado, trechosNaoAchados } from '../shared/trechos';
import { exemploAssistente } from '../server/exemploAssistente';

const PECA = `[p. 3]
A prova pericial demons-
trou que o veículo trafegava em velocidade   incompatível com o local, razão pela
qual se conclui pela culpa exclusiva do preposto da ré, nos termos do laudo de mov. 45.1.`;

describe('trechos citados pela IA', () => {
  const pecas = [soLetras(PECA)];
  it('acha apesar de quebras, hífens, caixa, acentos e cortes', () => {
    expect(trechoAchado('A prova pericial demonstrou que o veículo trafegava em velocidade incompatível com o local', pecas)).toBe(true);
    expect(trechoAchado('a prova pericial demonstrou [...] culpa exclusiva do preposto da ré, nos termos do laudo', pecas)).toBe(true);
  });
  it('não acha paráfrase nem texto inventado; trecho curto não é julgado', () => {
    expect(trechoAchado('O laudo do perito apontou excesso de velocidade do caminhão conduzido pelo empregado', pecas)).toBe(false);
    expect(trechoAchado('culpa exclusiva', pecas)).toBeNull();
  });
  it('localiza a busca no texto original', () => {
    const acha = (b: string) => localizarNoTexto(PECA, b).map(([a, f]) => PECA.slice(a, f));
    expect(acha('CULPA exclusiva')).toEqual(['culpa exclusiva']);
    expect(acha('demonstrou')).toEqual(['demons-\ntrou']);
    expect(acha('orazao')).toEqual([]);
    expect(acha('a')).toEqual([]);
    expect(acha('velocidade incompativel com o local')[0]).toMatch(/^velocidade {3}incompatível/);
    expect(acha('texto que não existe na peça [...] conclui pela culpa exclusiva do preposto da ré')[0]).toMatch(/culpa exclusiva/);
  });
  it('devolve as chaves dos trechos do exame que não estão nas peças', () => {
    const ex = exemploAssistente();
    const todos = [ex.ia.dados.decisaoTrecho, ...ex.ia.questoes.flatMap((q) => [q.argumentoTrecho, q.temaTrecho])].join('\n');
    const faltam = trechosNaoAchados(ex, [todos]);
    expect(faltam.some((k) => /argumento|tema|dados/.test(k))).toBe(false);
    expect(faltam.length).toBeGreaterThan(0);
  });
});

describe('peça e página dos trechos', () => {
  const r = (q: Record<string, string>) => {
    const ex = exemploAssistente();
    return { ia: { dados: { ...ex.ia.dados, decisaoTrecho: '' }, questoes: [], requisitos: [{ ...ex.ia.requisitos![1], fatosTrecho: '', ...q }] } };
  };
  const longo = 'o conjunto das provas revela que o condutor do caminhão não guardou a distância de segurança exigida pelo Código de Trânsito';
  it('procura primeiro na peça esperada e usa o marcador anterior ao trecho', () => {
    const pecas = [
      { doc: 0, tipo: 'recurso_especial', texto: `[p. 7]\nDiz o acórdão: ${longo}.` },
      { doc: 1, tipo: 'acordao', texto: `[p. 1]\nRelatório.\n[p. 5]\nVoto. ${longo}.\n[p. 6]\nFim.` },
    ];
    expect(origensDosTrechos(r({ fatosTrecho: longo }), pecas)['q2.fatos']).toEqual({ doc: 1, pagina: 5 });
    expect(origensDosTrechos(r({ fatosRecursoTrecho: longo }), pecas)['q2.fatosRecurso']).toEqual({ doc: 0, pagina: 7 });
  });
  it('trecho com cortes acha a página; .md sem marcador fica só com a peça; inventado fica de fora', () => {
    const corte = `${longo.slice(0, 60)} [...] ${longo.slice(60)}`;
    expect(origensDosTrechos(r({ fatosTrecho: corte }), [{ doc: 0, tipo: 'acordao', texto: `[p. 2]\nx\n[p. 3]\n${longo}` }])['q2.fatos']).toEqual({ doc: 0, pagina: 3 });
    expect(origensDosTrechos(r({ fatosTrecho: longo }), [{ doc: 0, tipo: 'acordao', texto: longo }])['q2.fatos']).toEqual({ doc: 0 });
    expect(origensDosTrechos(r({ fatosTrecho: longo }), [{ doc: 0, tipo: 'acordao', texto: '[p. 1]\nOutro assunto, sem relação com o caso.' }])).toEqual({});
  });
});
