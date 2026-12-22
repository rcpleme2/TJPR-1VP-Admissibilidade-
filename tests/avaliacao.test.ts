import { describe, expect, it } from 'vitest';
import { CasoAvaliacaoSchema, compararCaso, impedimentoGabarito, montarCasoAvaliacao, questoesDoPedido3, resumirAvaliacao } from '../shared/avaliacao';
import { chavesConferencia } from '../shared/assistente';
import { exemploAssistente } from '../server/exemploAssistente';

const conferido = () => {
  const ex = exemploAssistente();
  ex.decisaoPrejudicial = ex.prejudicial ? 'discordo' : undefined;
  ex.conferidos = Object.fromEntries(chavesConferencia(ex).map((k) => [k, { por: 'Ana', em: '2026-12-22' }]));
  return ex;
};
const arquivos = [{ name: 'acordao.pdf', role: 'acordao' as const, mimeType: 'text/plain' as const, textPreview: 'Acórdão.' }];

describe('avaliação com casos conferidos', () => {
  it('só exame inteiramente conferido vira gabarito', () => {
    const ex = conferido();
    expect(impedimentoGabarito(ex)).toBeNull();
    delete ex.conferidos[Object.keys(ex.conferidos).at(-1)!];
    expect(impedimentoGabarito(ex)).toMatch(/Falta conferir 1 conclusão/);
    expect(() => montarCasoAvaliacao(ex, arquivos)).toThrow(/Falta conferir/);
  });

  it('o arquivo vai e volta; resposta igual ao gabarito acerta tudo', () => {
    const c = CasoAvaliacaoSchema.parse(JSON.parse(JSON.stringify(montarCasoAvaliacao(conferido(), arquivos))));
    const r = compararCaso(c, c.gabarito);
    expect(r.filter((x) => !x.ok)).toEqual([]);
    const s = resumirAvaliacao([r]);
    expect(s.acertos).toBe(s.total);
    expect(s.desfecho.total).toBe(questoesDoPedido3(c).length);
  });

  it('conta erros por conclusão e as admissões indevidas; falta de resposta é erro', () => {
    const c = montarCasoAvaliacao(conferido(), arquivos);
    const obtido = structuredClone(c.gabarito);
    const n = obtido.requisitos.findIndex((x) => x.fatos !== 'nao');
    const alvo = obtido.requisitos[n];
    Object.assign(alvo, { fatos: 'nao', norma: 'federal', omissao: alvo.omissao ? 'omisso' : '', fundamentacao: 'sim', prequestionamento: 'sim', fundamentos: 'sim', jurisprudencia: 'nao', divergencia: 'nao' });
    const s = resumirAvaliacao([compararCaso(c, obtido)]);
    expect(s.linhas[0].acertos).toBeLessThan(s.linhas[0].total);
    expect(s.desfecho.admitiuIndevidamente).toBe(1);
    const vazio = compararCaso(c, { ...c.gabarito, requisitos: [] });
    expect(vazio.filter((x) => x.chave === 'desfecho').every((x) => !x.ok && x.obtido === 'sem resposta válida')).toBe(true);
  });
});
