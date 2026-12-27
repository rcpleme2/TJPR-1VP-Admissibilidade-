import { describe, expect, it, vi } from 'vitest';
import {
  CAMPOS_DADOS,
  CAMPOS_REQUISITOS,
  CAMPOS_TRIAGEM,
  chavesPendentes,
  comRequisitos,
  completarPrompts,
  contradicoesConfirmadas,
  custoDoExame,
  desfechoNoExame,
  faltasDaQuestao,
  montarTarefa,
  normalizarRevisao,
  PROMPTS_PADRAO,
  resultadoProposto,
  ResultadoAssistenteSchema,
  semProva,
  situacaoRequisitos,
  sugestao,
  tarefasDaRevisao,
  type Conclusao,
  type ItemRevisaoIa,
  type Questao,
  type Requisitos,
  type ResultadoAssistente,
} from '../shared/assistente';
import { compararCaso, fontesMedidas, resumirAvaliacao, type CasoAvaliacao } from '../shared/avaliacao';
import { trechosNaoAchados } from '../shared/trechos';
import { exemploAssistente } from '../server/exemploAssistente';
import { PedidoAssistenteSchema, resultadoRetomado, revisarExame } from '../server/assistente';

// matérias e textos fictícios
const vazio = (c: readonly string[]) => Object.fromEntries(c.map((k) => [k, '']));
const questao = (numero = '1', x: Partial<Questao> = {}) =>
  ({ ...vazio(CAMPOS_TRIAGEM), numero, titulo: `Questão ${numero}`, argumento: 'a servidão é inválida', argumentoTrecho: 't', dispositivos: 'art. 1.378 do Código Civil', tema: 'nao', temaJustificativa: 'nenhum tema trata da matéria', ...x }) as Questao;
const requisitos = (numero = '1', x: Partial<Requisitos> = {}) =>
  ({
    ...vazio(CAMPOS_REQUISITOS), numero, objeto: 'subsiste', objetoJustificativa: 'j', norma: 'federal',
    fundamentacaoComando: 'c', fundamentacao: 'sim', fundamentacaoJustificativa: 'j', fundamentacaoTrecho: 't',
    prequestionamento: 'sim', prequestionamentoJustificativa: 'j', prequestionamentoTrecho: 't',
    fundamentos: 'sim', fundamentosJustificativa: 'o recurso ataca o único fundamento do acórdão', fundamentosTrecho: 't', fundamentosTabela: 'falta de registro | legal | sim | trecho a | ataque a',
    fatos: 'nao', fatosJustificativa: 'os fatos são incontroversos', fatosTrecho: 't',
    jurisprudencia: 'nao', jurisprudenciaJustificativa: 'j', precedentes: 'REsp 1.234.567/SP', divergencia: 'nao',
    motivoAdmissao: 'o acórdão exigiu forma que a lei não prevê', ...x,
  }) as Requisitos;
const acordao = (processo: string) => ({ processo, orgao: 'Terceira Turma', relator: 'Fulano', data: '2026-01-01', ementa: 'e', dispositivos: [] });
const exame = (reqs: Partial<Requisitos> | Requisitos[] = {}, x: Partial<ResultadoAssistente> = {}) => {
  const lista = Array.isArray(reqs) ? reqs : [requisitos('1', reqs)];
  const questoes = lista.map((r) => questao(r.numero));
  return {
    versao: 3, documentos: [], arquivosNaoLidos: [], log: [], conferidos: {}, prejudicial: null, meta: { provedor: 'x', modelo: 'x', geradoEm: '' },
    dados: { ...vazio(CAMPOS_DADOS), decisao: 'acordao', alineas: '"a"' },
    questoes, requisitos: lista, ia: { dados: {}, questoes, requisitos: lista },
    trechosNaoAchados: [], baseTemasEm: '2026-12-01', citados: { itens: [], semTexto: 0 },
    acordaosStj: Object.fromEntries(questoes.map((q) => [q.numero, [acordao('REsp 1.234.567/SP')]])),
    ...x,
  } as unknown as ResultadoAssistente;
};
const item = (x: Partial<ItemRevisaoIa>) => ({ numero: '1', tipo: 'obice', conclusao: 'fatos', plausivel: 'sim', valorSugerido: 'provas', justificativa: 'a tese contraria a premissa do acórdão', trecho: 'a perícia mostrou que não havia passagem', ...x });
/** O exame com a resposta da revisão, como a tela a grava. */
const rever = (r: ResultadoAssistente, ...itens: Array<Partial<ItemRevisaoIa>>): ResultadoAssistente => ({ ...r, revisao: { motor: { provedor: 'x', modelo: 'x' }, em: '2026-12-20T10:00:00Z', ...normalizarRevisao(itens, tarefasDaRevisao(r)) } });
const nenhum = item({ plausivel: 'nao', valorSugerido: '' });
const des = (r: ResultadoAssistente, n = 0) => desfechoNoExame(r, r.questoes[n]!);
const faltas = (r: ResultadoAssistente) => faltasDaQuestao(r, r.questoes[0]!).join(' | ');
const estado = (r: ResultadoAssistente, c: Conclusao) => situacaoRequisitos(r, r.questoes[0]!).find((s) => s.conclusao === c)!.estado;
const conferir = (...k: string[]) => ({ conferidos: Object.fromEntries(k.map((x) => [x, { por: 'x', em: '' }])) });

describe('não se admite sem procurar o óbice mais forte', () => {
  it('sem a revisão, a questão exige verificação humana e fica pendente', () => {
    const r = exame();
    expect(des(r)).toBe('VERIFICAR');
    expect(faltas(r)).toMatch(/Revisão contrária: ainda não se procurou/);
    expect(chavesPendentes(r)).toContain('q1.revisao');
    // a pessoa pode assumir essa busca
    const c = exame({}, conferir('q1.revisao'));
    expect(des(c)).toBe('ADMITIR');
    expect(chavesPendentes(c)).not.toContain('q1.revisao');
  });
  it('óbice mais forte examinado e afastado: admite', () => {
    const r = rever(exame(), nenhum);
    expect(des(r)).toBe('ADMITIR');
    expect(chavesPendentes(r)).not.toContain('q1.revisao');
  });
  it('óbice plausível com trecho: não admite e mostra a divergência; a pessoa resolve no próprio requisito', () => {
    const r = rever(exame(), item({}));
    expect(des(r)).toBe('VERIFICAR');
    expect(faltas(r)).toMatch(/Fatos.*revisão contrária aponta óbice plausível: a tese contraria a premissa/);
    expect(resultadoProposto(r)).toBe('Exige verificação humana');
    expect(sugestao(r)!.fundamento).toBe('');
    expect(des({ ...r, ...conferir('q1.fatos') })).toBe('ADMITIR');
  });
  it('objeção sem trecho, com trecho inexistente ou com precedente sem fonte não pesa', () => {
    for (const i of [item({ trecho: '' }), item({ conclusao: 'jurisprudencia', valorSugerido: 'sim', precedente: 'REsp 9.999.999/SP' }), item({ conclusao: 'tema', valorSugerido: 'afetado', precedente: 'Tema 9.001/STJ' })]) {
      const r = rever(exame(), i);
      expect(semProva(r, r.revisao!.itens[0]!)).not.toBe('');
      expect(des(r)).toBe('ADMITIR');
    }
    const inventado = { ...rever(exame(), item({})), trechosNaoAchados: ['r1.fatos'] };
    expect(semProva(inventado, inventado.revisao!.itens[0]!)).toMatch(/não foi localizado/);
    expect(des(inventado)).toBe('ADMITIR');
    // peça sem texto: não há como conferir o trecho, e a dúvida impede a admissão automática
    expect(des({ ...rever(exame(), item({})), trechosNaoAchados: undefined })).toBe('VERIFICAR');
  });
  it('Súmula 83 e tema: a fonte é o precedente localizado', () => {
    expect(des(rever(exame(), item({ conclusao: 'jurisprudencia', valorSugerido: 'sim', precedente: 'REsp 1.234.567/SP', trecho: '' })))).toBe('VERIFICAR');
    const tema = { rotulo: 'Tema 9.001/STJ', especie: 'tema', tribunal: 'STJ', numero: '9001', paradigmas: [], citadoEm: [], encontrado: true, situacao: 'Afetado', fase: 'pendente' };
    const q = questao('1', { temasExaminados: 'Tema 9.001/STJ | argumento | reforço' });
    const r = { ...exame({}, { citados: { itens: [tema], semTexto: 0 } as never }), questoes: [q] };
    expect(des(rever(r, nenhum))).toBe('ADMITIR');
    const com = rever(r, item({ conclusao: 'tema', valorSugerido: 'afetado', precedente: 'Tema 9.001/STJ', trecho: '' }));
    expect(des(com)).toBe('VERIFICAR');
    expect(estado(com, 'tema')).toBe('nao_verificado');
  });
  it('objeção à divergência não impede a admissão pela alínea "a"', () => {
    expect(des(rever(exame({ divergencia: 'ok', divergenciaJustificativa: 'j', divergenciaTrecho: 't', paradigma: 'p', similitudeFatica: 's', solucaoDivergente: 's' }), item({ conclusao: 'divergencia', valorSugerido: 'semCotejo' })))).toBe('ADMITIR');
  });
});

describe('controle inverso: o óbice também é posto à prova', () => {
  const comObice = (x: Partial<Requisitos> = {}) => exame({ fatos: 'provas', ...x });
  const contra = (x: Partial<ItemRevisaoIa> = {}) => item({ tipo: 'controle', valorSugerido: 'nao', justificativa: 'o recorrente aceita os fatos', ...x });
  it('óbice contestado com trecho deixa de barrar; sem prova, continua', () => {
    expect(des(comObice())).toBe('INADMITIR');
    expect(des(rever(comObice(), contra({ plausivel: 'nao' })))).toBe('INADMITIR');
    expect(des(rever(comObice(), contra()))).toBe('VERIFICAR');
    expect(faltas(rever(comObice(), contra()))).toMatch(/afastar o óbice: o recorrente aceita os fatos/);
    expect(des(rever(comObice(), contra({ trecho: '' })))).toBe('INADMITIR');
  });
  it('restando outro óbice não contestado, a questão continua barrada', () => {
    const dois = comObice({ fundamentacao: 'nao' });
    expect(des(rever(dois, contra()))).toBe('INADMITIR');
    expect(des(rever(dois, contra(), contra({ conclusao: 'fundamentacao', valorSugerido: 'sim' })))).toBe('VERIFICAR');
  });
  it('perda de objeto também passa pelo controle', () => {
    const r = exame({ objeto: 'perdeu', objetoFato: 'a obra terminou', objetoTrecho: 't' });
    expect(tarefasDaRevisao(r)).toEqual([{ numero: '1', tarefa: 'controle' }]);
    expect(des(r)).toBe('PREJUDICADA');
    expect(des(rever(r, contra({ conclusao: 'objeto', valorSugerido: 'subsiste' })))).toBe('VERIFICAR');
  });
  it('mudou o resultado depois da revisão: ela não vale para o novo', () => {
    const r = rever(comObice(), contra({ plausivel: 'nao' }));
    const mudou = { ...r, requisitos: [requisitos('1', { fatos: 'nao' })] };
    expect(tarefasDaRevisao(mudou)[0]!.tarefa).toBe('obice');
    expect(des(mudou)).toBe('VERIFICAR');
    expect(chavesPendentes(mudou)).toContain('q1.revisao');
  });
});

describe('coerência entre as justificativas', () => {
  const contradicao = (x: Partial<ItemRevisaoIa> = {}) =>
    item({ tipo: 'Contradição', conclusao: 'fatos', outraConclusao: 'fundamentos', frase: 'os fatos são incontroversos', outraFrase: 'o recurso ataca o único fundamento', justificativa: 'não podem ser verdadeiras juntas', plausivel: '', ...x });
  it('contradição confirmada no texto bloqueia a sugestão nos dois requisitos', () => {
    const r = rever(exame(), nenhum, contradicao());
    expect(des(r)).toBe('VERIFICAR');
    expect([estado(r, 'fatos'), estado(r, 'fundamentos')]).toEqual(['nao_verificado', 'nao_verificado']);
    expect(des({ ...r, ...conferir('q1.fatos', 'q1.fundamentos') })).toBe('ADMITIR');
  });
  it('frase que não consta das respostas é descartada', () => {
    const r = rever(exame(), nenhum, contradicao({ frase: 'a prova é frágil e contraditória' }), contradicao({ outraFrase: 'texto que ninguém escreveu' }));
    expect(contradicoesConfirmadas(r, r.questoes[0]!)).toEqual([]);
    expect(des(r)).toBe('ADMITIR');
  });
  it('contradição com o resultado bloqueia também a inadmissão; o motivo pode vir como primeira frase', () => {
    const barrada = exame({ fatos: 'provas' });
    const r = rever(barrada, item({ tipo: 'controle', plausivel: 'nao' }), contradicao({ outraConclusao: 'resultado', outraFrase: '' }));
    expect(des(r)).toBe('VERIFICAR');
    const semPeso = exame({ divergenciaJustificativa: 'o paradigma decide o mesmo caso' });
    const m = rever(semPeso, nenhum, contradicao({ conclusao: 'motivo', frase: 'exigiu forma que a lei não prevê', outraConclusao: 'divergencia', outraFrase: 'o paradigma decide o mesmo caso' }));
    expect(m.revisao!.contradicoes[0]).toMatchObject({ conclusao: 'divergencia', outra: 'motivo' });
    expect(des(m)).toBe('VERIFICAR');
    expect(faltas(m)).toMatch(/Divergência.*contradição com o motivo da admissão/);
    // corrigido o texto, a contradição deixa de existir
    expect(des({ ...m, requisitos: [{ ...m.requisitos![0]!, motivoAdmissao: 'outro motivo, já corrigido' }] })).toBe('ADMITIR');
  });
});

describe('resposta da revisão', () => {
  it('descarta questão, requisito ou resposta que não existe e não conta como revista a questão sem item válido', () => {
    const n = normalizarRevisao(
      [item({ numero: 'Questão 1', conclusao: 'Fatos', plausivel: 'SIM', tipo: 'Óbice' }), item({ conclusao: 'norma', tipo: 'controle' }), item({}), item({ numero: '9' }), item({ conclusao: 'preparo' }), item({ numero: '2', plausivel: 'talvez' }), item({ numero: '2', conclusao: 'resultado' })],
      [{ numero: '1', tarefa: 'obice' }, { numero: '2', tarefa: 'obice' }],
    );
    // resposta feita para a outra tarefa não vale
    expect(n.itens).toEqual([expect.objectContaining({ numero: '1', tarefa: 'obice', conclusao: 'fatos', plausivel: true, valorSugerido: 'provas' })]);
    expect(n.questoes).toEqual([{ numero: '1', tarefa: 'obice' }]);
  });
  it('novo exame dos requisitos apaga a revisão; análise aprovada não muda; o registro aceita e preserva os campos', () => {
    const r = rever(exame(), item({}));
    expect(comRequisitos(r, { requisitos: r.requisitos!, log: [] }).revisao).toBeUndefined();
    expect(des({ ...r, aprovacao: { por: 'x', em: '' } })).toBe('ADMITIR');
    expect(chavesPendentes({ ...exame(), aprovacao: { por: 'x', em: '' } })).not.toContain('q1.revisao');
    const ex = { ...exemploAssistente(), revisao: r.revisao };
    expect(ResultadoAssistenteSchema.parse(ex).revisao).toEqual(r.revisao);
  });
  it('o trecho da revisão é procurado nas peças', () => {
    const r = rever(exame(), item({ trecho: 'a perícia mostrou que nunca houve passagem pelo imóvel serviente' }));
    const ia = { dados: vazio(CAMPOS_DADOS), questoes: [], requisitos: [] } as never;
    expect(trechosNaoAchados({ ia, revisao: r.revisao }, ['texto de outra matéria, sem relação alguma com a servidão'])).toEqual(['r1.fatos']);
    expect(trechosNaoAchados({ ia, revisao: r.revisao }, ['Consta que a perícia mostrou que nunca houve passagem pelo imóvel serviente.'])).toEqual([]);
  });
  it('o custo da revisão aparece à parte', () => {
    const l = (etapa: string) => ({ etapa, inicio: '', segundos: 1, modelo: 'm', ok: true, detalhe: '', entrada: 1, saida: 1, usd: 0.5 });
    expect(custoDoExame([l('Revisão contrária'), l('Verificação dos requisitos'), l('Revisão contrária (correção 1)')]).partes).toEqual([{ nome: 'revisão contrária', usd: 1 }, { nome: 'verificação', usd: 0.5 }]);
  });
});

describe('pedido da revisão', () => {
  const duas = exame([requisitos('1'), requisitos('2', { fatos: 'provas' })]);
  it('a tarefa traz a proposta, os óbices a testar, as respostas e as perguntas, sem marcador por preencher', () => {
    const t = montarTarefa('revisao', PROMPTS_PADRAO, duas.questoes, duas.requisitos, tarefasDaRevisao(duas));
    const dados = JSON.parse(t.match(/RESULTADO PROPOSTO E RESPOSTAS[^\n]*\n(.*)\n/)![1]!);
    expect(dados.map((x: Record<string, unknown>) => [x.tarefa, x.resultadoProposto, x.obicesATestar])).toEqual([['obice', 'admitir a questão', undefined], ['controle', 'barrar a questão', ['fatos']]]);
    expect(dados[0].respostasDoExame).toMatchObject({ tema: { valor: 'nao' }, fatos: { valor: 'nao' }, motivo: 'o acórdão exigiu forma que a lei não prevê' });
    expect(t).not.toMatch(/\{[A-Z]+\}/);
    expect(t).toContain('PERGUNTA DE CADA REQUISITO');
  });
  it('prompts gravados antes desta etapa recebem o da revisão', () => {
    const { revisao: _r, ...antigos } = PROMPTS_PADRAO;
    expect(completarPrompts(antigos).revisao).toBe(PROMPTS_PADRAO.revisao);
  });
  it('o servidor envia as peças e as respostas, sem a opinião do verificador, com o modelo próprio da etapa', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 }))); // lista de modelos indisponível: usa a reserva
    let enviado = '';
    let modelo = '';
    const chamar = async (m: { model: string }, _s: string, partes: Array<{ text?: string }>) => {
      enviado = partes.map((p) => p.text ?? '').join('');
      modelo = m.model;
      return JSON.stringify({ itens: [item({}), item({ numero: '2', tipo: 'controle', plausivel: 'nao' })] });
    };
    const p = PedidoAssistenteSchema.parse({
      provider: 'claude', model: 'claude-haiku-5-5', modelos: { revisao: 'claude-sonnet-5-5' }, lote: false,
      files: [{ name: 'r', role: 'recurso_especial', mimeType: 'text/plain', textPreview: 'A servidão de passagem dispensa registro. '.repeat(10) }],
      questoes: duas.questoes, requisitos: duas.requisitos, tarefas: tarefasDaRevisao(duas),
    });
    const r = await revisarExame(p, 'sk-ant-teste', () => {}, undefined, chamar as never);
    expect(r.itens).toHaveLength(2);
    expect(r.log[0]!.etapa).toBe('Revisão contrária');
    expect(modelo).toBe('claude-sonnet-5-5');
    expect(enviado).toContain('servidão de passagem dispensa registro');
    expect(enviado).toContain('revisão contrária');
    expect(enviado).not.toContain('RESPOSTAS DO ANALISTA');
    await expect(revisarExame({ ...p, tarefas: [] }, 'sk-ant-teste', () => {}, undefined, chamar as never)).rejects.toThrow(/Nada a revisar/);
    vi.unstubAllGlobals();
  });
  it('lote retomado devolve os itens para o código validar', () => {
    const r = resultadoRetomado('revisao', ['1'], JSON.stringify({ itens: [item({})] }), { modelo: 'm', inicio: new Date().toISOString(), uso: { entrada: 1, saida: 1, cacheGravado: 0, cacheLido: 0 } as never, usd: 0.1 });
    expect(r).toMatchObject({ itens: [{ numero: '1', conclusao: 'fatos', plausivel: 'sim' }], log: [{ etapa: 'Revisão contrária (lote retomado)' }] });
    expect(() => resultadoRetomado('revisao', ['1'], 'nada', { modelo: 'm', inicio: '', uso: {} as never, usd: 0 })).toThrow(/revisão de novo/);
  });
});

describe('medição do acerto', () => {
  it('o resultado medido é o da tela, com a revisão', () => {
    const r = exame();
    const caso = { arquivos: [{ name: 'a', role: 'acordao', mimeType: 'text/plain', textPreview: '' }], gabarito: { dados: r.dados, questoes: r.questoes, requisitos: [requisitos('1', { fatos: 'provas' })] } } as unknown as CasoAvaliacao;
    const medir = (...i: Array<Partial<ItemRevisaoIa>>) => {
      const f = { ...fontesMedidas(caso, { ...r, questoes: r.questoes }, { ...r, requisitos: r.requisitos! }, rever(r, ...i).revisao), trechosNaoAchados: [] };
      return resumirAvaliacao([compararCaso(caso, { dados: r.dados, questoes: r.questoes, requisitos: r.requisitos! }, f)]).desfecho;
    };
    // a IA admitiria o que a equipe barrou; a revisão que acha o óbice evita a admissão indevida
    expect(medir(nenhum)).toMatchObject({ admitiuIndevidamente: 1, exigiuVerificacao: 0 });
    expect(medir(item({}))).toMatchObject({ admitiuIndevidamente: 0, exigiuVerificacao: 1 });
  });
});
