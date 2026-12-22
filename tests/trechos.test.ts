import { describe, expect, it } from 'vitest';
import { localizarNoTexto, soLetras, trechoAchado, trechosNaoAchados } from '../shared/trechos';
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
