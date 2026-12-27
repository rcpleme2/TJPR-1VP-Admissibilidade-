import { describe, expect, it } from 'vitest';
import {
  CAMPOS_REQUISITOS,
  CAMPOS_TRIAGEM,
  completarPrompts,
  concluirFundamentos,
  CONCLUSOES_REQUISITOS,
  desfechoNoExame,
  lerFundamentos,
  montarTarefa,
  NAO_VERIFICADO,
  normalizarValor,
  obicesDaQuestao,
  PERGUNTAS,
  PROMPTS_PADRAO,
  redigirMinuta,
  RequisitosSchema,
  situacaoRequisitos,
  chavesSemResposta,
  type Questao,
  type Requisitos,
  type ResultadoAssistente,
  MAX_PROMPT,
} from '../shared/assistente';
import { porQuestao, textoJurisprudencia } from '../server/assistente';
import { exemploAssistente } from '../server/exemploAssistente';
import { trechosNaoAchados } from '../shared/trechos';

const vazio = (c: readonly string[]) => Object.fromEntries(c.map((k) => [k, '']));
const q = (x: Partial<Questao> = {}) => ({ ...vazio(CAMPOS_TRIAGEM), numero: '1', titulo: 'Aluguel', dispositivos: 'art. 5º da Lei 8.245/1991', tema: 'nao', ...x }) as Questao;
const linha = (fundamento: string, recursoTrecho: string, x: object = {}) => ({ fundamento, natureza: 'legal', suficiente: 'sim', acordaoTrecho: `acórdão: ${fundamento}`, recursoTrecho, ...x });
const ler = (x: object) => RequisitosSchema.parse({ numero: '1', ...x }) as Requisitos;

describe('fundamentos do acórdão: a conclusão sai da tabela', () => {
  it('fundamento suficiente sem trecho do recurso não foi impugnado, ainda que a IA diga que sim', () => {
    const r = concluirFundamentos(ler({ fundamentos: 'sim', fundamentosJustificativa: 'todos atacados', fundamentosTabela: [linha('houve notificação válida', 'a notificação é nula'), linha('a matéria está preclusa', '')] }));
    expect(r).toMatchObject({ fundamentos: 'naoAtacou', fundamentoNaoAtacado: 'a matéria está preclusa', fundamentosTrecho: 'acórdão: a matéria está preclusa' });
    expect(r.fundamentosJustificativa).not.toContain('todos atacados');
    expect(obicesDaQuestao(q(), r).find((o) => o.conclusao === 'fundamentos')!.fundamento).toBe('Súmula 283/STF');
  });
  it('a IA diz que não atacou, mas há trecho para todos: não afirma o óbice', () => {
    expect(concluirFundamentos(ler({ fundamentos: 'naoAtacou', fundamentoNaoAtacado: 'x', fundamentosTabela: [linha('a', 'ataque')] }))).toMatchObject({ fundamentos: 'sim', fundamentoNaoAtacado: '' });
  });
  it('fundamento insuficiente não conta; o constitucional leva à Súmula 126', () => {
    expect(concluirFundamentos(ler({ fundamentos: 'naoAtacou', fundamentosTabela: [linha('a', 'ataque'), linha('de passagem', '', { suficiente: 'não' })] })).fundamentos).toBe('sim');
    expect(concluirFundamentos(ler({ fundamentos: 'sim', fundamentosTabela: [linha('a', 'ataque'), linha('direito à moradia', '', { natureza: 'Constitucional' })] })).fundamentos).toBe('constitucional');
  });
  it('sem tabela ou não verificado, nada é concluído', () => {
    expect(concluirFundamentos(ler({ fundamentos: 'sim' })).fundamentos).toBe('sim');
    expect(concluirFundamentos(ler({ fundamentos: NAO_VERIFICADO, fundamentosTabela: [linha('a', '')] })).fundamentos).toBe(NAO_VERIFICADO);
  });
  it('a tabela aceita lista, JSON em texto e o texto do registro, e resiste a barras e quebras', () => {
    const l = [linha('cláusula a|b\nválida', 'ataque')];
    const t = ler({ fundamentosTabela: l }).fundamentosTabela;
    expect(lerFundamentos(t)).toHaveLength(1);
    expect(ler({ fundamentosTabela: JSON.stringify(l) }).fundamentosTabela).toBe(t);
    expect(ler({ fundamentosTabela: t }).fundamentosTabela).toBe(t);
    expect(ler({ fundamentosTabela: '[RECORRENTE 1] venceu | legal | sim | x | ' }).fundamentosTabela).toContain('[RECORRENTE 1]');
    expect(ler({ fundamentosTabela: 'sem formato' }) && lerFundamentos('sem formato')).toEqual([]);
    expect(ler({ fundamentosTabela: null }).fundamentosTabela).toBe('');
  });
  it('os trechos da tabela são conferidos nas peças', () => {
    const r = { ia: { dados: {}, questoes: [], requisitos: [ler({ fundamentosTabela: [linha('a posse era precária e sem qualquer título', 'o recorrente apresentou o contrato de locação registrado')] })] } } as unknown as ResultadoAssistente;
    expect(trechosNaoAchados(r, ['acórdão: a posse era precária e sem qualquer título'])).toEqual(['q1.ataque1']);
  });
});

describe('exame salvo antes dos campos novos', () => {
  const antigo = () => {
    const e = exemploAssistente();
    const semNovos = (l: Requisitos[]) => l.map(({ fundamentosTabela: _t, fundamentacaoComando: _c, ...r }) => r as Requisitos);
    return { ...e, requisitos: semNovos(e.requisitos!), ia: { ...e.ia, requisitos: semNovos(e.ia.requisitos!) } } as ResultadoAssistente;
  };
  it('abre e pede verificação, sem erro; o já aprovado conserva o resultado', () => {
    const e = antigo();
    expect(lerFundamentos(undefined)).toEqual([]);
    expect(situacaoRequisitos(e, e.questoes[2]!).find((s) => s.conclusao === 'fundamentos')!.estado).toBe('nao_verificado');
    expect(redigirMinuta(e)).toContain('RECURSO ESPECIAL');
    expect(trechosNaoAchados(e, ['texto'])).toBeInstanceOf(Array);
    expect(desfechoNoExame({ ...e, aprovacao: { por: 'x', em: '' } }, e.questoes[2]!)).toBe('ADMITIR');
  });
});

describe('não verificado', () => {
  it('é reconhecido em qualquer grafia e nunca vira admissão; a pessoa tem de escolher um valor', () => {
    expect(normalizarValor('fatos', 'Não verificado')).toBe(NAO_VERIFICADO);
    const e = exemploAssistente();
    e.requisitos = e.requisitos!.map((r) => (r.numero === '3' ? { ...r, jurisprudencia: NAO_VERIFICADO, jurisprudenciaJustificativa: 'Falta localizar precedente sobre a questão.' } : r));
    expect(desfechoNoExame(e, e.questoes[2]!)).toBe('VERIFICAR');
    expect(situacaoRequisitos(e, e.questoes[2]!).find((s) => s.conclusao === 'jurisprudencia')).toMatchObject({ estado: 'nao_verificado', faltas: [expect.stringContaining('Falta localizar precedente')] });
    expect(chavesSemResposta({ ...e, conferidos: { 'q3.jurisprudencia': { por: 'x', em: '' } } }).has('q3.jurisprudencia')).toBe(true);
  });
  it('pesquisa sem resultado é dita à IA, questão por questão', () => {
    const t = textoJurisprudencia({ '1': [] , '2': [{ processo: 'REsp 1', orgao: 'T', relator: 'F', data: '2026-01-01', ementa: 'e', dispositivos: [] }] } as never, '2026-12-01', ['1', '2']);
    expect(t).toContain('Questão 1: a pesquisa não localizou acórdãos. Isso não quer dizer');
    expect(t).toContain(NAO_VERIFICADO);
  });
});

describe('perguntas e critérios', () => {
  it('toda conclusão tem pergunta própria, no pedido e na verificação', () => {
    const [a, v] = [montarTarefa('requisitos', PROMPTS_PADRAO, [q()]), montarTarefa('verificacao', PROMPTS_PADRAO, [q()], [ler({})])];
    for (const c of CONCLUSOES_REQUISITOS) {
      expect(a).toContain(PERGUNTAS[c]);
      expect(v).toContain(PERGUNTAS[c]);
    }
    for (const c of CAMPOS_REQUISITOS) expect(a).toContain(c);
    expect(PROMPTS_PADRAO.requisitos.length).toBeLessThan(MAX_PROMPT);
  });
  it('prompt personalizado antigo recebe os critérios novos ao fim', () => {
    const t = montarTarefa('requisitos', completarPrompts({ requisitos: 'Meu prompt: {QUESTOES}' }), [q()]);
    expect(t.indexOf('CRITÉRIOS QUE PREVALECEM')).toBeGreaterThan(t.indexOf('Meu prompt'));
    expect(t).toContain(PERGUNTAS.jurisprudencia);
  });
  it('artigo sem comando para a tese é óbice próprio', () => {
    expect(obicesDaQuestao(q(), ler({ fundamentacao: 'semComando' }))[0]).toMatchObject({ fundamento: 'Súmula 284/STF' });
  });
  it('a resposta recebida já passa pela tabela', () => {
    expect(porQuestao([ler({ fundamentos: 'sim', fundamentosTabela: [linha('a', '')] })], [q()])[0]!.fundamentos).toBe('naoAtacou');
  });
});
