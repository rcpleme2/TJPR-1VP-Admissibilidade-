import { describe, expect, it } from 'vitest';
import { custoUsd, estimarCusto, precoDe, USO_ZERO } from '../shared/custos';

describe('custo das análises', () => {
  it('calcula pelo uso informado pela API, com cache e buscas', () => {
    // Opus 5.5: US$ 4 entrada, 20 saída; cache lido a 0,05×; 2 buscas a US$ 0,01
    const u = { ...USO_ZERO, entrada: 100_000, saida: 10_000, cacheLido: 200_000, buscas: 2 };
    expect(custoUsd('claude-opus-5-5', u)).toBeCloseTo(0.4 + 0.2 + 0.04 + 0.02, 5);
    expect(custoUsd('claude-opus-5-6', u)).toBe(custoUsd('claude-opus-5-5', u));
    expect(custoUsd('claude-sonnet-5-6', u)).toBeCloseTo(0.2 + 0.1 + 0.02 + 0.02, 5);
    expect(custoUsd('claude-opus-5', u)).toBeCloseTo(0.5 + 0.25 + 0.1 + 0.02, 5);
    expect(custoUsd('gpt-5.5', u)).toBeNull(); // sem preço cadastrado
  });

  it('Haiku 5.5 muda de faixa acima de 100 mil tokens de prompt', () => {
    const u = { ...USO_ZERO, entrada: 150_000, saida: 1_000 };
    expect(custoUsd('claude-haiku-5-5', u, 50_000)).toBeCloseTo(0.015 + 0.0005, 6);
    expect(custoUsd('claude-haiku-5-5', u, 150_000)).toBeCloseTo(0.075 + 0.0025, 6);
  });

  it('estima uma faixa antes de analisar, maior com pesquisa', () => {
    const com = estimarCusto('claude-sonnet-5-5', 60_000, true)!;
    const sem = estimarCusto('claude-sonnet-5-5', 60_000, false)!;
    expect(com.minimo).toBeLessThan(com.maximo);
    expect(com.maximo).toBeGreaterThan(sem.maximo);
    expect(precoDe('gemini-3.8-flash')).toMatchObject({ entrada: 0.75 });
  });
});

describe('envio em lote', () => {
  it('cobra metade dos tokens; as buscas não mudam', async () => {
    const { custoUsd, USO_ZERO } = await import('../shared/custos');
    const u = { ...USO_ZERO, entrada: 1_000_000, saida: 100_000, buscas: 2 };
    expect(custoUsd('claude-opus-5-5', u, 0, true)).toBeCloseTo((4 + 2) / 2 + 0.02, 6);
  });
});
