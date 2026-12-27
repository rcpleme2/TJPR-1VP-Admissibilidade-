import { describe, expect, it } from 'vitest';
import { relatorioDivergencias, relatorioEmTexto, sugestoes, taxa } from '../shared/divergencias';
import { exemploAssistente } from '../server/exemploAssistente';
import type { ResultadoAssistente } from '../shared/assistente';

/** Exame do exemplo com correções: `fatos` da questão 2 corrigido, `fatos` da 1 só conferido. */
function corrigido(mudarFatos: boolean): ResultadoAssistente {
  const r = structuredClone(exemploAssistente());
  r.requisitos = r.requisitos!.map((x) => (x.numero === '2' && mudarFatos ? { ...x, fatos: 'nao' } : x));
  r.conferidos = { 'q1.fatos': { por: 'A', em: '2026-12-01' }, dados: { por: 'A', em: '2026-12-01' } };
  return r;
}

describe('relatório de divergências', () => {
  it('conta só conclusões conferidas ou corrigidas e agrupa as trocas', () => {
    const regs = [1, 2, 3].map((i) => ({ casoId: `c${i}`, processo: `000${i}`, dados: corrigido(i !== 3) }));
    const r = relatorioDivergencias(regs);
    expect(r.registros).toBe(3);
    const fatos = r.linhas.find((l) => l.chave === 'requisitos.fatos')!;
    // por exame: q1 conferida (sem mudança) + q2 corrigida nos dois primeiros; no terceiro só a q1 conferida
    expect(fatos.examinadas).toBe(5);
    expect(fatos.corrigidas).toBe(2);
    expect(fatos.trocas[0]).toMatchObject({ de: 'Reexame de provas (Súmula 7/STJ)', para: 'Só de direito', n: 2 });
    expect(fatos.exemplos[0]).toMatchObject({ casoId: 'c1', questao: expect.stringMatching(/^2\. /) });
    expect(fatos.exemplos[0].justificativaIa).toBeTruthy();
    // conclusão nunca conferida nem corrigida não aparece
    expect(r.linhas.find((l) => l.chave === 'requisitos.divergencia')).toBeUndefined();
    // dados conferidos sem mudança: examinados, 0 corrigidos
    expect(r.linhas.find((l) => l.chave === 'dados.decisao')).toMatchObject({ examinadas: 3, corrigidas: 0 });
    expect(r.linhas[0].chave).toBe('requisitos.fatos'); // ordenado pela taxa de correção
    expect(r.sugestoes.join(' ')).toMatch(/Demais requisitos.*Fatos, provas e contrato.*2 de 5 \(40%\)/);
    expect(relatorioEmTexto(r)).toMatch(/"Reexame de provas \(Súmula 7\/STJ\)" → "Só de direito": 2/);
  });

  it('ignora diferenças de caixa e pontuação em texto livre', () => {
    const r = structuredClone(exemploAssistente());
    r.dados.orgao = r.ia.dados.orgao.toUpperCase() + '.';
    r.dados.alineas = 'a e c';
    const rel = relatorioDivergencias([{ casoId: 'x', processo: '1', dados: r }]);
    expect(rel.linhas.find((l) => l.chave === 'dados.orgao')).toBeUndefined();
    expect(rel.linhas.find((l) => l.chave === 'dados.alineas')).toMatchObject({ examinadas: 1, corrigidas: 1 });
  });

  it('só sugere revisão com amostra mínima; considera discordância da prejudicial', () => {
    expect(taxa({ examinadas: 0, corrigidas: 0 })).toBe(0);
    const l = { chave: 'k', grupo: 'dados' as const, rotulo: 'X', examinadas: 2, corrigidas: 2, trocas: [], exemplos: [] };
    expect(sugestoes([l])).toEqual([]);
    expect(sugestoes([], 4, 2)[0]).toMatch(/discordou em 2 de 4/);
  });
});
