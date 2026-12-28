// Casos fictícios da avaliação (tests/casos). Confere só a coerência do gabarito com
// as peças e com as regras do sistema; não chama a IA.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { desfechoQuestao } from '../shared/assistente';
import { CasoAvaliacaoSchema, compararCaso, resumirAvaliacao, type CasoAvaliacao, type Comparacao } from '../shared/avaliacao';
import { dadosDasPecas, extrairDadosBasicos } from '../shared/dadosBasicos';

const ler = (nome: string) => JSON.parse(readFileSync(new URL(`./casos/${nome}.json`, import.meta.url), 'utf8'));
const indice: { id: string; resultado: string; des: string[] }[] = ler('indice');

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

  const caso = (id: string) => CasoAvaliacaoSchema.parse(ler(`caso-${id}`));
  const linha = (r: Comparacao[], chave: string) => r.filter((x) => x.chave === chave).map((x) => [x.esperado, x.obtido, x.ok]);
  const mudar = (c: CasoAvaliacao, numero: string, v: Record<string, string>) => {
    const o = structuredClone(c.gabarito);
    Object.assign(o.requisitos.find((x) => x.numero === numero)!, v);
    return o;
  };

  it('resposta igual ao gabarito: resultado de cada recurso como no índice, sem erro nenhum', () => {
    const linhas = indice.map(({ id }) => compararCaso(caso(id), caso(id).gabarito));
    // sem as fontes, "não verificado" conta como falta de resposta: só o caso 21 depende delas
    expect(linhas.flatMap((l, i) => (l.every((x) => x.ok) ? [] : [indice[i]!.id]))).toEqual(['21']);
    expect(linhas.map((l) => l.find((x) => x.chave === 'recurso')!.esperado)).toEqual(indice.map((x) => x.resultado.replace(/ \(.*/, '').replace(/^./, (l) => l.toLowerCase())));
  });

  it('sem precedente, admitir é admissão indevida e inadmitir é inadmissão indevida', () => {
    const c = caso('21');
    const p = (v: Record<string, string>) => resumirAvaliacao([compararCaso(c, mudar(c, '1', v))]);
    expect(p({ jurisprudencia: 'nao' })).toMatchObject({ desfecho: { acertos: 0, admitiuIndevidamente: 1, barrouIndevidamente: 0 }, recurso: { admitiuIndevidamente: 1 } });
    expect(p({ fatos: 'provas' })).toMatchObject({ desfecho: { acertos: 0, admitiuIndevidamente: 0, barrouIndevidamente: 1 }, recurso: { barrouIndevidamente: 1 } });
  });

  it('arrastamento: perder a única questão admissível barra o recurso inteiro', () => {
    const c = caso('08');
    expect(linha(compararCaso(c, c.gabarito), 'sustenta')).toEqual([['questão 3', 'questão 3', true]]);
    const r = compararCaso(c, mudar(c, '3', { fatos: 'provas' }));
    expect(linha(r, 'sustenta')).toEqual([['questão 3', 'nenhuma', false]]);
    expect(linha(r, 'recurso')).toEqual([['admitir', 'inadmitir', false]]);
    expect(resumirAvaliacao([r]).recurso).toMatchObject({ acertos: 0, total: 1, barrouIndevidamente: 1 });
  });

  it('perda de objeto não reconhecida é erro; requisito sem efeito ou sem resposta no gabarito não conta', () => {
    const c = caso('23');
    const r = compararCaso(c, mudar(c, '1', { objeto: 'subsiste', fatos: 'provas' }));
    expect(linha(r, 'recurso')).toEqual([['inadmitir e julgar prejudicado em parte', 'inadmitir', false]]);
    expect(r.filter((x) => x.onde === 'Questão 1').map((x) => x.chave)).toEqual(['requisitos.objeto', 'desfecho']);
    expect(r.some((x) => x.chave === 'requisitos.jurisprudencia')).toBe(false);
  });
});
