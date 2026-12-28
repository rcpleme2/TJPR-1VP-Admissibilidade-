import { describe, expect, it } from 'vitest';
import {
  CAMPOS_DADOS,
  CAMPOS_REQUISITOS,
  CAMPOS_TRIAGEM,
  chavesPendentes,
  desfechoNoExame,
  faltasDaQuestao,
  lerTemasExaminados,
  MAX_PROMPT,
  montarTarefa,
  prejudicialNova,
  PROMPTS_PADRAO,
  QuestaoIaSchema,
  questaoQueSustenta,
  redigirMinuta,
  resultadoProposto,
  situacaoRequisitos,
  sugestao,
  type Conclusao,
  type Questao,
  type Requisitos,
  type ResultadoAssistente,
} from '../shared/assistente';
import { impedimentoAprovacao } from '../shared/decisoes';
import { compararCaso, fontesMedidas, resumirAvaliacao, type CasoAvaliacao } from '../shared/avaliacao';
import { soLetras, trechoAchado } from '../shared/trechos';

// matérias e textos fictícios
const vazio = (c: readonly string[]) => Object.fromEntries(c.map((k) => [k, '']));
const questao = (numero = '1', x: Partial<Questao> = {}) =>
  ({ ...vazio(CAMPOS_TRIAGEM), numero, titulo: `Questão ${numero}`, argumento: 'a multa é indevida', argumentoTrecho: 'trecho do recurso', dispositivos: 'art. 413 do Código Civil', tema: 'nao', temaJustificativa: 'nenhum tema da base trata da matéria', ...x }) as Questao;
const tabela = (...l: string[][]) => l.map((x) => x.join(' | ')).join('\n');
/** Todos os requisitos demonstrados. */
const demonstrado = (numero = '1', x: Partial<Requisitos> = {}) =>
  ({
    ...vazio(CAMPOS_REQUISITOS),
    numero,
    objeto: 'subsiste', objetoJustificativa: 'j',
    norma: 'federal',
    fundamentacaoComando: 'o art. 413 manda reduzir a multa excessiva',
    fundamentacao: 'sim', fundamentacaoJustificativa: 'j', fundamentacaoTrecho: 't',
    prequestionamento: 'sim', prequestionamentoJustificativa: 'j', prequestionamentoTrecho: 't',
    fundamentos: 'sim', fundamentosJustificativa: 'j', fundamentosTrecho: 't', fundamentosTabela: tabela(['a multa é válida', 'legal', 'sim', 'trecho a', 'ataque a']),
    fatos: 'nao', fatosJustificativa: 'j', fatosTrecho: 't',
    jurisprudencia: 'nao', jurisprudenciaJustificativa: 'j', precedentes: 'REsp 1.234.567/SP',
    divergencia: 'nao',
    motivoAdmissao: 'o acórdão negou a redução da multa sem examinar o critério legal',
    ...x,
  }) as Requisitos;
const acordao = (processo: string) => ({ processo, orgao: 'Terceira Turma', relator: 'Fulano', data: '2026-01-01', ementa: 'e', dispositivos: [] });
const exame = (questoes: Questao[], requisitos: Requisitos[], x: Partial<ResultadoAssistente> = {}) =>
  ({
    versao: 3, documentos: [], arquivosNaoLidos: [], log: [], conferidos: {}, prejudicial: null, meta: { provedor: 'x', modelo: 'x', geradoEm: '' },
    dados: { ...vazio(CAMPOS_DADOS), decisao: 'acordao', alineas: '"a"' },
    questoes, requisitos, ia: { dados: {}, questoes, requisitos },
    // revisão contrária feita nos dois sentidos, sem objeção (tests/revisaoContraria trata dela)
    revisao: { motor: { provedor: 'x', modelo: 'x' }, em: '', questoes: questoes.flatMap((q) => [{ numero: q.numero, tarefa: 'obice' }, { numero: q.numero, tarefa: 'controle' }]), itens: [], contradicoes: [] },
    trechosNaoAchados: [], baseTemasEm: '2026-12-01', citados: { itens: [], semTexto: 0 },
    acordaosStj: Object.fromEntries(questoes.map((q) => [q.numero, [acordao('REsp 1.234.567/SP')]])),
    ...x,
  }) as unknown as ResultadoAssistente;
const um = (req: Partial<Requisitos> = {}, x: Partial<ResultadoAssistente> = {}, q: Partial<Questao> = {}) => exame([questao('1', q)], [demonstrado('1', req)], x);
const des = (r: ResultadoAssistente, n = 0) => desfechoNoExame(r, r.questoes[n]!);
const estado = (r: ResultadoAssistente, c: Conclusao) => situacaoRequisitos(r, r.questoes[0]!).find((s) => s.conclusao === c)!;
const verificador = (conclusao: string, avaliacao: string) => ({ verificacao: { motor: { provedor: 'x', modelo: 'x' }, em: '', itens: [{ numero: '1', conclusao, avaliacao, valorSugerido: '', justificativa: '', trecho: '' }] } }) as unknown as Partial<ResultadoAssistente>;

describe('admitir é conclusão demonstrada', () => {
  it('com tudo demonstrado, admite e diz o motivo do caso', () => {
    expect(des(um())).toBe('ADMITIR');
    expect(sugestao(um())!.motivos[0]!.texto).toContain('redução da multa');
  });
  it.each<[string, Partial<Requisitos>, Partial<ResultadoAssistente>, Partial<Questao>, RegExp]>([
    ['sem justificativa', { fatosJustificativa: '' }, {}, {}, /Fatos.*falta a justificativa/],
    ['sem trecho', { fatosTrecho: '' }, {}, {}, /Fatos.*falta o trecho/],
    ['trecho que não está na peça', {}, { trechosNaoAchados: ['q1.fatos'] }, {}, /não foi localizado/],
    ['trechos não conferidos (peça escaneada)', {}, { trechosNaoAchados: undefined }, {}, /não foi conferido no texto/],
    ['pesquisa de jurisprudência sem resultado', {}, { acordaosStj: {}, baseJurisEm: '2026-12-01' }, {}, /não localizou acórdãos/],
    ['base de jurisprudência indisponível', {}, { acordaosStj: undefined }, {}, /base de jurisprudência do STJ não foi consultada/],
    ['base de temas indisponível', {}, { baseTemasEm: undefined }, {}, /base de temas do STJ não foi consultada/],
    ['ressalva sobre o alcance do tema', {}, {}, { temaRessalva: 'tese restrita' }, /alcance do tema: tese restrita/],
    ['sem o motivo da admissão', { motivoAdmissao: ' ' }, {}, {}, /motivo específico/],
    ['verificador diverge', {}, verificador('fatos', 'diverge'), {}, /verificador diverge/],
    ['verificador em dúvida', {}, verificador('fundamentos', 'incerto'), {}, /não conseguiu confirmar/],
    ['norma não corresponde aos artigos', {}, {}, { dispositivos: 'art. 5º da Constituição Federal' }, /não corresponde aos artigos/],
    ['contradição: artigos não debatidos', { naoPrequestionados: 'art. 413 do CC' }, {}, {}, /contradição/],
    ['contradição: fundamento não impugnado', { fundamentoNaoAtacado: 'a preclusão' }, {}, {}, /contradição/],
    ['contradição: depende de provas', { fatosRecursoTrecho: 'a perícia mostra' }, {}, {}, /contradição/],
  ])('%s: exige verificação humana', (_n, req, x, q, falta) => {
    const r = um(req, x, q);
    expect(des(r)).toBe('VERIFICAR');
    expect(faltasDaQuestao(r, r.questoes[0]!).join(' | ')).toMatch(falta);
    expect(resultadoProposto(r)).toBe('Exige verificação humana');
    expect(sugestao(r)).toMatchObject({ titulo: 'Exige verificação humana', fundamento: '' });
  });
  it('a conferência da pessoa verifica o requisito; o motivo só se resolve escrevendo', () => {
    const conferidos = { 'q1.jurisprudencia': { por: 'x', em: '' } };
    expect(des(um({}, { acordaosStj: {}, conferidos }))).toBe('ADMITIR');
    expect(des(um({ motivoAdmissao: '' }, { conferidos: { ...conferidos, 'q1.motivo': { por: 'x', em: '' } } }))).toBe('VERIFICAR');
    expect(chavesPendentes(um({ motivoAdmissao: '' }))).toContain('q1.motivo');
  });
  it('análise já aprovada não muda', () => {
    const r = um({ motivoAdmissao: '', fatosTrecho: '' }, { aprovacao: { por: 'x', em: '' } });
    expect(des(r)).toBe('ADMITIR');
    expect(chavesPendentes(r).some((k) => /motivo|sustenta/.test(k))).toBe(false);
  });
});

describe('óbice só com trecho ou fonte (controle inverso)', () => {
  it('óbice demonstrado inadmite, ainda que outro requisito não esteja verificado', () => {
    expect(des(um({ fatos: 'provas', jurisprudenciaJustificativa: '' }))).toBe('INADMITIR');
  });
  it.each<[string, Partial<Requisitos>, Partial<ResultadoAssistente>]>([
    ['Súmula 7 sem trecho', { fatos: 'provas', fatosTrecho: '' }, {}],
    ['Súmula 7 contestada pelo verificador', { fatos: 'provas' }, verificador('fatos', 'diverge')],
    ['Súmula 283 sem dizer o fundamento', { fundamentos: 'naoAtacou' }, {}],
    ['Súmula 126 sem a informação sobre o recurso extraordinário (exame antigo)', { fundamentos: 'constitucional' }, {}],
    ['Súmula 83 sem precedente', { jurisprudencia: 'sim', precedentes: '' }, {}],
    ['Súmula 83 com precedente fora das fontes', { jurisprudencia: 'sim', precedentes: 'REsp 9.999.999/RJ' }, {}],
    ['embargos em contradição com os dados', { prequestionamento: 'edSem1022', naoPrequestionados: 'art. 413 do CC' }, {}],
  ])('%s: não inadmite', (_n, req, x) => expect(des(um(req, x))).toBe('VERIFICAR'));
  it('Súmula 126: decide o recurso extraordinário informado pela pessoa', () => {
    const com = (recursoExtraordinario: string, x: Partial<Requisitos> = {}) => {
      const r = um({ fundamentos: 'constitucional', ...x });
      return { ...r, dados: { ...r.dados, recursoExtraordinario } };
    };
    expect(des(com('nao'))).toBe('INADMITIR');
    expect(resultadoProposto(com('nao'))).not.toBe(resultadoProposto(com('sim')));
    expect(estado(com('sim'), 'fundamentos').estado).toBe('afastado');
    expect(des(com('sim'))).toBe('ADMITIR');
    // o fundamento legal não impugnado continua a ser óbice, com ou sem recurso extraordinário
    expect(des(com('sim', { fundamentos: 'naoAtacou', fundamentoNaoAtacado: 'a preclusão' }))).toBe('INADMITIR');
    // óbice sem trecho não se afirma, ainda que se saiba que não houve recurso extraordinário
    expect(des(com('nao', { fundamentosTabela: '' }))).toBe('VERIFICAR');
  });
  it('a IA recebe a informação nos pedidos que examinam os fundamentos; sem ela, nada se diz', () => {
    const t = (p: 'triagem' | 'requisitos' | 'verificacao' | 'revisao', re?: 'sim' | 'nao') => montarTarefa(p, PROMPTS_PADRAO, [questao()], [demonstrado()], [{ numero: '1', tarefa: 'obice' }], re);
    for (const p of ['requisitos', 'verificacao', 'revisao'] as const) {
      expect(t(p, 'sim')).toMatch(/RECURSO EXTRAORDINÁRIO CONCOMITANTE.*: sim\./);
      expect(t(p, 'nao')).toMatch(/RECURSO EXTRAORDINÁRIO CONCOMITANTE.*: não\./);
      expect(t(p)).not.toContain('RECURSO EXTRAORDINÁRIO CONCOMITANTE');
    }
    expect(t('triagem', 'sim')).not.toContain('RECURSO EXTRAORDINÁRIO CONCOMITANTE');
  });
  it('Súmula 83 com precedente da base ou do trecho do acórdão: óbice configurado', () => {
    expect(des(um({ jurisprudencia: 'sim', precedentes: 'REsp 1.234.567/SP' }))).toBe('INADMITIR');
    expect(des(um({ jurisprudencia: 'sim', precedentes: 'AgInt no AREsp 7.654.321/MG', jurisprudenciaTrecho: 'nesse sentido: AREsp 7654321' }, { acordaosStj: {} }))).toBe('INADMITIR');
  });
  it('divergência não verificada só impede se o recurso vier apenas pela alínea "c"', () => {
    const div = { divergencia: 'semCotejo' };
    const com = (alineas: string) => { const r = um(div); return { ...r, dados: { ...r.dados, alineas } }; };
    expect(des(com('"a" e "c"'))).toBe('ADMITIR');
    expect(des(com('"c"'))).toBe('VERIFICAR');
  });
  it('tema conforme sem conferência na fonte oficial não nega seguimento', () => {
    const q = { tema: 'conforme', temaNum: '1', temaTribunal: 'STJ', temaTrecho: 't' };
    const base = (x: object) => ({ temasBase: [{ questao: '1', tribunal: 'STJ', numero: '1', encontrado: true, situacao: 'julgado', aviso: '', ...x }] }) as Partial<ResultadoAssistente>;
    expect(des(um({}, base({}), q))).toBe('NEGAR_SEGUIMENTO');
    expect(des(um({}, base({ aviso: 'O tema foi cancelado.' }), q))).toBe('VERIFICAR');
    expect(des(um({}, {}, q))).toBe('VERIFICAR');
    expect(estado(um({}, {}, q), 'tema').faltas.join()).toContain('fonte oficial');
  });
});

describe('tabela de fundamentos', () => {
  const t = (...l: string[][]) => um({ fundamentosTabela: tabela(...l) });
  const doc = (tipo: string) => ({ documentos: [{ tipo }], origens: { 'q1.ataque1': { doc: 0 } } }) as unknown as Partial<ResultadoAssistente>;
  it.each<[string, ResultadoAssistente, RegExp]>([
    ['sem a tabela', um({ fundamentosTabela: '' }), /falta a lista dos fundamentos/],
    ['só fundamento insuficiente', t(['x', 'legal', 'não', 'a', 'b']), /falta a lista dos fundamentos/],
    ['sem trecho do acórdão', t(['x', 'legal', 'sim', '', 'b']), /fundamento 1: falta o trecho do acórdão/],
    ['ataque não localizado', um({}, { trechosNaoAchados: ['q1.ataque1'] }), /trecho do recurso não foi localizado/],
    ['ataque copiado do acórdão', um({}, doc('acordao')), /não está no recurso/],
  ])('%s: não verificado', (_n, r, falta) => {
    expect(estado(r, 'fundamentos')).toMatchObject({ estado: 'nao_verificado' });
    expect(estado(r, 'fundamentos').faltas.join()).toMatch(falta);
  });
  it('ataque achado no próprio recurso: óbice afastado; sem ataque: Súmula 283 configurada', () => {
    expect(estado(um({}, doc('recurso_especial')), 'fundamentos').estado).toBe('afastado');
    expect(des(um({ fundamentos: 'naoAtacou', fundamentoNaoAtacado: 'preclusão', fundamentosTabela: tabela(['preclusão', 'legal', 'sim', 'a', '']) }))).toBe('INADMITIR');
  });
  it('precedente que afasta a Súmula 83 também precisa constar das fontes', () => {
    expect(des(um({ precedentes: '' }))).toBe('VERIFICAR');
    expect(des(um({ precedentes: 'REsp 9.999.999/RJ' }))).toBe('VERIFICAR');
  });
});

describe('efeito no conjunto', () => {
  const duas = (x: Partial<ResultadoAssistente> = {}) => exame([questao('1'), questao('2')], [demonstrado('1'), demonstrado('2', { fatos: 'provas' })], x);
  it('destaca a única questão que sustenta as demais e exige conferência própria', () => {
    expect(questaoQueSustenta(duas())).toBe('1');
    expect(sugestao(duas())!.motivos[0]!.texto).toMatch(/única questão que sustenta/);
    const chaves = [...chavesPendentes(duas())];
    expect(chaves).toContain('q1.sustenta');
    const conferidos = Object.fromEntries(chaves.filter((k) => k !== 'q1.sustenta').map((k) => [k, { por: 'x', em: '' }]));
    expect(impedimentoAprovacao(duas({ conferidos }))).toMatch(/Falta conferir 1/);
    expect(impedimentoAprovacao(duas({ conferidos: { ...conferidos, 'q1.sustenta': { por: 'x', em: '' } } }))).toBe('');
  });
  it('a que sustenta passa a ter óbice: o conjunto inteiro muda', () => {
    const r = duas();
    expect(resultadoProposto(r)).toBe('Admitir');
    expect(resultadoProposto({ ...r, requisitos: [{ ...r.requisitos![0]!, fatos: 'provas' }, r.requisitos![1]!] })).toBe('Inadmitir');
  });
  it('a pessoa muda o tema: o sobrestamento é recalculado e trava a aprovação até ser aplicado', () => {
    const r = um();
    const mudou = { ...r, questoes: [{ ...r.questoes[0]!, tema: 'afetado', temaNum: '1' }] };
    expect(prejudicialNova(r)).toBeNull();
    expect(prejudicialNova(mudou)).toMatchObject({ regra: 3, destino: 'SOBRESTAR' });
    expect(resultadoProposto(mudou)).toMatch(/^Sobrestar/);
    expect(impedimentoAprovacao(mudou)).toMatch(/mudança de tema/);
    // discordou dessa mesma prejudicial: não volta a perguntar, mas o tema não pode ficar como está
    const discordou = { ...mudou, prejudicial: prejudicialNova(mudou), decisaoPrejudicial: 'discordo' as const };
    expect(prejudicialNova(discordou)).toBeNull();
    expect(resultadoProposto(discordou)).toBe('Exige verificação humana');
  });
});

describe('medição e trechos', () => {
  it('conta a verificação humana à parte das admissões e inadmissões indevidas', () => {
    const c = { arquivos: [{ textPreview: 'peça sem os trechos' }], gabarito: { dados: um().dados, questoes: [questao()], requisitos: [demonstrado('1', { fatos: 'provas' })] } } as unknown as CasoAvaliacao;
    const o = { dados: um().dados, questoes: [questao()], requisitos: [demonstrado()] };
    expect(resumirAvaliacao([compararCaso(c, o)]).desfecho).toMatchObject({ admitiuIndevidamente: 1, exigiuVerificacao: 0 });
    expect(resumirAvaliacao([compararCaso(c, o, fontesMedidas(c, { questoes: o.questoes, baseTemasEm: 'x' }, { requisitos: o.requisitos }))]).desfecho).toMatchObject({ admitiuIndevidamente: 0, exigiuVerificacao: 1 });
  });
  it('trecho que junta metade verdadeira e metade inventada não passa', () => {
    const peca = [soLetras('O contrato previa multa de dez por cento sobre o saldo devedor em aberto na data da rescisão.')];
    expect(trechoAchado('O contrato previa multa de dez por cento sobre o saldo devedor', peca)).toBe(true);
    expect(trechoAchado('O contrato previa multa de dez por cento sobre o saldo, mas o juiz a reduziu de ofício para três', peca)).toBe(false);
    expect(trechoAchado('O contrato previa multa de dez por cento [...] conforme reconheceu a própria recorrente em juízo', peca)).toBe(false);
  });
});

const citado = (x: Record<string, unknown> = {}) => ({
  rotulo: 'Tema 8.001/STJ', especie: 'tema', tribunal: 'STJ', numero: '8001', paradigmas: [], citadoEm: [{ tipo: 'recurso_especial' }], encontrado: true, situacao: 'Afetado', fase: 'pendente',
  julgamento: '', questao: '', tese: '', suspensao: 'determinada', textoSuspensao: '', observacoes: '', fonte: 'base', em: '2026-12-01', ...x,
});
const comCitados = (...itens: unknown[]) => ({ citados: { itens, semTexto: 0 } }) as unknown as Partial<ResultadoAssistente>;
const JULGADO = { situacao: 'Acórdão Publicado', fase: 'julgado', julgamento: '2026-05-20' };

describe('"não há tema" exige o exame de cada precedente citado', () => {
  const faltas = (x: Partial<ResultadoAssistente>, q: Partial<Questao> = {}) => estado(um({}, x, q), 'tema').faltas.join('; ');
  it('precedente citado e não examinado: não verificado', () => {
    expect(faltas(comCitados(citado()))).toMatch(/falta dizer se têm relação.*Tema 8\.001\/STJ/);
    expect(des(um({}, comCitados(citado())))).toBe('VERIFICAR');
    expect(des(um({}, comCitados(citado()), { temasExaminados: 'Tema 8001/STJ | nenhuma | outra matéria' }))).toBe('ADMITIR');
  });
  it('basta ter sido examinado em alguma questão', () => {
    const r = exame([questao('1', { temasExaminados: 'Tema 8.001 | argumento | reforço' }), questao('2')], [demonstrado('1'), demonstrado('2')], comCitados(citado()));
    expect([des(r, 0), des(r, 1)]).toEqual(['ADMITIR', 'ADMITIR']);
  });
  it('peça em imagem, exame antigo e contradição: não verificado', () => {
    expect(faltas({ citados: { itens: [], semTexto: 1 } })).toMatch(/enviada como imagem/);
    expect(faltas({ citados: undefined })).toMatch(/não foram examinados um a um/);
    expect(faltas(comCitados(citado()), { temasExaminados: 'Tema 8.001/STJ | mérito | mesma questão' })).toMatch(/contradição: consta que não há tema/);
  });
  it('tema indicado diverge do que a IA diz resolver a questão', () => {
    const r = um({}, { ...comCitados(citado()), temasBase: [{ questao: '1', tribunal: 'STJ', numero: '8002', encontrado: true, situacao: '', aviso: '' }] }, { tema: 'conforme', temaNum: '8002', temaTrecho: 't', temasExaminados: 'Tema 8.001/STJ | merito | j' });
    expect(estado(r, 'tema').faltas.join()).toMatch(/contradição: a questão indica o Tema 8002/);
  });
});

describe('perda de objeto como conclusão própria', () => {
  const PARA_SUSPENDER = { temasExaminados: 'Tema 8.001/STJ | suspensao | pede o sobrestamento' };
  const PERDEU = { objeto: 'perdeu', objetoFato: 'O tema invocado já foi julgado', objetoJustificativa: 'Não há mais suspensão a aguardar' };
  it('tema invocado para suspender e já julgado contradiz "subsiste", mesmo havendo óbice', () => {
    const r = um({}, comCitados(citado(JULGADO)), PARA_SUSPENDER);
    expect(estado(r, 'objeto').faltas.join()).toMatch(/já foi julgado em 20\/05\/2026.*perdeu o objeto/);
    expect(des(r)).toBe('VERIFICAR');
    expect(des(um({ fatos: 'provas' }, comCitados(citado(JULGADO)), PARA_SUSPENDER))).toBe('VERIFICAR');
  });
  it('tema pendente com ordem de suspensão: o pedido subsiste (controle inverso)', () => {
    expect(des(um({}, comCitados(citado()), PARA_SUSPENDER))).toBe('ADMITIR');
    expect(des(um({}, comCitados(citado({ suspensao: 'nao_determinada' })), PARA_SUSPENDER))).toBe('VERIFICAR');
  });
  it('tema julgado que não foi invocado para suspender não indica perda de objeto', () => {
    expect(des(um({}, comCitados(citado(JULGADO)), { temasExaminados: 'Tema 8.001/STJ | argumento | reforço' }))).toBe('ADMITIR');
  });
  it('precedente sem fonte oficial: não verificado', () => {
    const r = um({}, comCitados(citado({ rotulo: 'IRDR 99/TJPR', especie: 'irdr', tribunal: 'TJPR', numero: '99', encontrado: null, situacao: '', fase: '' })), { temasExaminados: 'IRDR 99/TJPR | suspensao | j' });
    expect(estado(r, 'objeto').faltas.join()).toMatch(/IRDR 99\/TJPR.*não foi verificada/);
  });
  it('"perdeu" só vale com a situação oficial ou o trecho da peça', () => {
    const oficial = um(PERDEU, comCitados(citado(JULGADO)), PARA_SUSPENDER);
    expect(des(oficial)).toBe('PREJUDICADA');
    expect(resultadoProposto(oficial)).toBe('Julgar prejudicado');
    expect(sugestao(oficial)!.motivos[0]!.texto).toMatch(/perda de objeto: O tema invocado/);
    expect(des(um(PERDEU))).toBe('VERIFICAR');
    expect(des(um({ ...PERDEU, objetoTrecho: 't' }))).toBe('PREJUDICADA');
    expect(des(um({ ...PERDEU, objetoFato: '' }, comCitados(citado(JULGADO)), PARA_SUSPENDER))).toBe('VERIFICAR');
  });
  it('sem resposta sobre o objeto: não verificado, salvo análise já aprovada', () => {
    expect(des(um({ objeto: '' }))).toBe('VERIFICAR');
    expect(chavesPendentes(um({ objeto: '' }))).toContain('q1.objeto');
    const antiga = um({}, { aprovacao: { por: 'x', em: '2026-01-01' }, citados: undefined });
    delete (antiga.requisitos![0] as Record<string, unknown>).objeto;
    expect(des(antiga)).toBe('ADMITIR');
    expect(chavesPendentes({ ...antiga, conferidos: {} })).not.toContain('q1.objeto');
  });
  it('a questão prejudicada não arrasta nem é arrastada, e tem dispositivo próprio', () => {
    const misto = (outra: Partial<Requisitos>) => exame([questao('1'), questao('2')], [demonstrado('1', { ...PERDEU, objetoTrecho: 't' }), demonstrado('2', outra)]);
    const adm = redigirMinuta(misto({}));
    expect(adm).toContain('admito o recurso especial quanto a "Questão 2"');
    expect(adm).toContain('Julgo-o prejudicado quanto a "Questão 1", pela perda superveniente do objeto (art. 932, III, do CPC).');
    expect(adm).not.toContain('arrastamento');
    expect(resultadoProposto(misto({}))).toBe('Admitir e julgar prejudicado em parte');
    expect(redigirMinuta(misto({ fatos: 'provas' }))).toContain('inadmito o recurso especial quanto a "Questão 2"');
    expect(redigirMinuta(um({ ...PERDEU, objetoTrecho: 't' }))).toContain('julgo prejudicado o recurso especial');
  });
});

describe('campos novos no pedido à IA', () => {
  it('vão também para quem usa prompt personalizado antigo', () => {
    expect(montarTarefa('triagem', { ...PROMPTS_PADRAO, triagem: 'Divida o recurso em questões.' })).toContain('temasExaminados: LISTA');
    expect(montarTarefa('requisitos', { ...PROMPTS_PADRAO, requisitos: 'Examine. fundamentosTabela' }, [questao()])).toContain('objetoFato');
    expect(montarTarefa('triagem', PROMPTS_PADRAO).match(/temasExaminados: LISTA/g)).toHaveLength(1);
    for (const p of Object.values(PROMPTS_PADRAO)) expect(p.length).toBeLessThanOrEqual(MAX_PROMPT);
  });
  it('a lista de precedentes vira tabela do registro e volta igual', () => {
    const q = QuestaoIaSchema.parse({ temasExaminados: [{ precedente: 'Tema 8.001/STJ', relacao: 'Suspensão', justificativa: 'a | b' }] });
    expect(lerTemasExaminados(q.temasExaminados)).toEqual([{ precedente: 'Tema 8.001/STJ', relacao: 'suspensao', justificativa: 'a / b' }]);
    expect(lerTemasExaminados(undefined)).toEqual([]);
  });
});
