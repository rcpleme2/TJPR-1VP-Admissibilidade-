// Casos fictícios da avaliação (tests/casos). Confere só a coerência do gabarito com
// as peças e com as regras do sistema; não chama a IA.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { desfechoQuestao } from '../shared/assistente';
import { CasoAvaliacaoSchema } from '../shared/avaliacao';
import { dadosDasPecas, extrairDadosBasicos } from '../shared/dadosBasicos';

const ler = (nome: string) => JSON.parse(readFileSync(new URL(`./casos/${nome}.json`, import.meta.url), 'utf8'));
const indice: { id: string; des: string[] }[] = ler('indice');

describe('casos fictícios da avaliação', () => {
  it('são 24', () => expect(indice).toHaveLength(24));

  it.each(indice)('caso $id: peças e gabarito são coerentes', ({ id, des }) => {
    const { arquivos, gabarito: g } = CasoAvaliacaoSchema.parse(ler(`caso-${id}`));
    const pecas = arquivos.map((a) => ({ papel: a.role, nome: a.name, texto: a.textPreview ?? '' }));
    expect(dadosDasPecas(pecas, extrairDadosBasicos(pecas))).toMatchObject({
      autos: g.dados.autos, recorrente: g.dados.recorrente, recorrido: g.dados.recorrido, alineas: g.dados.alineas,
      decisao: g.dados.decisao, embargos: g.dados.embargos, contrarrazoes: g.dados.contrarrazoes,
    });
    const recurso = pecas.find((p) => p.papel === 'recurso_especial')!.texto;
    for (const q of g.questoes) expect(recurso).toContain(q.argumentoTrecho);
    const obtido = g.questoes.map((q) => {
      const r = g.requisitos.find((x) => x.numero === q.numero);
      const d = desfechoQuestao(q, r, g.dados.alineas);
      // Sem óbice e sem precedente verificado: a conclusão esperada é a verificação humana.
      return d === 'NAO_EXAMINADA' && r?.jurisprudencia === 'naoVerificado' ? 'VERIFICAR' : d;
    });
    expect(obtido).toEqual(des);
  });
});
