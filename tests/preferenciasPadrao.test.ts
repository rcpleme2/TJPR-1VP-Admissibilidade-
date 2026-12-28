import { describe, expect, it } from 'vitest';
import { comPreferencias, CONFIG_PADRAO, preferenciasDe } from '../src/lib/storage';

const conta = (x: Record<string, unknown> = {}) => ({
  provider: 'gemini',
  papeis: { analista: 'gemini', verificador: 'nenhum' },
  model: { gemini: 'nivel:basico', claude: 'nivel:basico', gpt: 'nivel:basico' },
  etapas: { triagem: 'basico', requisitos: '', revisao: 'complexo' },
  ...x,
});

describe('padrão do Gemini: Flash em todas as etapas', () => {
  it('troca o básico uma única vez, só no Gemini, e respeita os níveis mais altos', () => {
    const c = comPreferencias(CONFIG_PADRAO, conta());
    expect(c.model).toEqual({ gemini: 'nivel:intermediario', claude: 'nivel:basico', gpt: 'nivel:basico' });
    expect(c.etapas).toEqual({ triagem: '', requisitos: '', revisao: 'complexo' });
    // escolha feita depois da troca: vale a da pessoa
    const escolheu = preferenciasDe({ ...c, model: { ...c.model, gemini: 'nivel:basico' } }, '');
    expect(comPreferencias(CONFIG_PADRAO, escolheu).model.gemini).toBe('nivel:basico');
  });
  it('quem usa outro motor mantém os níveis por etapa', () => {
    expect(comPreferencias(CONFIG_PADRAO, conta({ provider: 'claude', papeis: { analista: 'claude', verificador: 'claude' } })).etapas.triagem).toBe('basico');
  });
  it('configuração nova já usa o Flash', () => {
    expect(CONFIG_PADRAO.model.gemini).toBe('nivel:intermediario');
    expect(Object.values(CONFIG_PADRAO.etapas).every((e) => e === '')).toBe(true);
  });
});
