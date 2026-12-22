/** Caso simulado do assistente, para demonstração (nomes, número e textos fictícios). */
import { DadosSchema, QuestaoIaSchema, RequisitosSchema, ResultadoAssistenteSchema, type ResultadoAssistente } from '../shared/assistente';

export function exemploAssistente(): ResultadoAssistente {
  const dados = DadosSchema.parse({
    documentosLidos: 'acordao-apelacao.pdf; acordao-embargos.pdf; recurso-especial.pdf; contrarrazoes.pdf',
    autos: '0004521-37.2022.8.16.0014',
    recorrente: 'Transportadora Horizonte Ltda.',
    recorrido: 'Marina Albuquerque Teixeira',
    orgao: '9ª Câmara Cível',
    alineas: '"a"',
    dataAcordao: '2026-08-14',
    ementa:
      'APELAÇÃO CÍVEL. RESPONSABILIDADE CIVIL. ACIDENTE DE TRÂNSITO. COLISÃO TRASEIRA. PRESUNÇÃO DE CULPA DO CONDUTOR QUE SEGUE ATRÁS NÃO AFASTADA. DANOS MATERIAIS E MORAIS DEVIDOS. JUROS DE MORA A PARTIR DA CITAÇÃO. SENTENÇA PARCIALMENTE REFORMADA. RECURSO PARCIALMENTE PROVIDO.',
    embargos: 'rejeitados',
    contrarrazoes: 'sim',
    decisao: 'acordao',
    decisaoJustificativa: 'O acórdão foi proferido pela 9ª Câmara Cível, em julgamento colegiado da apelação.',
    decisaoTrecho: 'ACORDAM os Desembargadores integrantes da 9ª Câmara Cível do Tribunal de Justiça do Estado do Paraná, por unanimidade de votos, em dar parcial provimento ao recurso',
  });
  const questoes = [
    {
      titulo: 'Negativa de prestação jurisdicional',
      argumento: 'o acórdão dos embargos deixou de examinar a alegação de culpa exclusiva da vítima',
      argumentoTrecho: 'o v. acórdão, mesmo provocado por embargos de declaração, silenciou sobre a culpa exclusiva da vítima',
      dispositivos: 'art. 489, § 1º, IV, do Código de Processo Civil; art. 1.022, II, do Código de Processo Civil',
      tema: 'nao',
      temaJustificativa: 'Não há tema repetitivo sobre a alegada omissão no caso concreto.',
    },
    {
      titulo: 'Responsabilidade pelo acidente',
      argumento: 'a culpa pelo acidente foi exclusiva da recorrida, que freou de forma brusca e sem motivo',
      argumentoTrecho: 'a prova testemunhal demonstra que a recorrida freou bruscamente, sem qualquer motivo aparente',
      dispositivos: 'art. 186 do Código Civil; art. 945 do Código Civil',
      tema: 'nao',
      temaJustificativa: 'A controvérsia é sobre a culpa no caso concreto, sem tema que a resolva.',
    },
    {
      titulo: 'Termo inicial dos juros de mora',
      argumento: 'em responsabilidade extracontratual os juros de mora correm do evento danoso, e não da citação',
      argumentoTrecho: 'tratando-se de responsabilidade extracontratual, os juros moratórios fluem a partir do evento danoso',
      dispositivos: 'art. 398 do Código Civil; art. 405 do Código Civil',
      tema: 'nao',
      temaJustificativa: 'Não foi localizado tema repetitivo pendente ou julgado que resolva a questão nos termos postos.',
    },
  ].map((q, i) => ({ ...QuestaoIaSchema.parse(q), numero: String(i + 1) }));
  const requisitos = [
    {
      numero: '1',
      norma: 'federal',
      omissao: 'enfrentou',
      omissaoJustificativa: 'O acórdão dos embargos examinou a alegação de culpa exclusiva e a afastou com base na prova dos autos.',
      omissaoTrecho: 'a tese de culpa exclusiva da vítima foi expressamente analisada e afastada, à míngua de prova da frenagem injustificada',
      fundamentacao: 'sim',
      prequestionamento: 'sim',
      fundamentos: 'sim',
      fatos: 'nao',
      jurisprudencia: 'nao',
      divergencia: 'nao',
    },
    {
      numero: '2',
      norma: 'federal',
      omissao: '',
      fundamentacao: 'sim',
      prequestionamento: 'sim',
      prequestionamentoJustificativa: 'A culpa pelo acidente foi o ponto central do acórdão.',
      fundamentos: 'sim',
      fatos: 'provas',
      premissaFatica: 'a recorrente não comprovou a frenagem brusca e injustificada da recorrida',
      fatosJustificativa: 'Rever a culpa exigiria reavaliar os depoimentos e o boletim de ocorrência.',
      fatosTrecho: 'a prova oral não confirmou a versão de frenagem brusca, prevalecendo a presunção de culpa de quem colide na traseira',
      jurisprudencia: 'nao',
      divergencia: 'nao',
    },
    {
      numero: '3',
      norma: 'federal',
      omissao: '',
      fundamentacao: 'sim',
      fundamentacaoJustificativa: 'O recurso indica com clareza o dispositivo e por que o termo inicial estaria errado.',
      prequestionamento: 'sim',
      prequestionamentoTrecho: 'os juros de mora incidem a partir da citação, nos termos do art. 405 do Código Civil',
      fundamentos: 'sim',
      fatos: 'nao',
      fatosJustificativa: 'Questão só de direito: o termo inicial dos juros em responsabilidade extracontratual.',
      jurisprudencia: 'nao',
      jurisprudenciaJustificativa: 'O acórdão adotou a citação como termo inicial, em desacordo com a orientação do STJ para a responsabilidade extracontratual.',
      divergencia: 'nao',
    },
  ].map((r) => RequisitosSchema.parse(r));
  return ResultadoAssistenteSchema.parse({
    versao: 3,
    documentos: [
      { nome: 'acordao-apelacao.pdf', tipo: 'acordao', paginas: 14 },
      { nome: 'acordao-embargos.pdf', tipo: 'acordao_embargos', paginas: 5 },
      { nome: 'recurso-especial.pdf', tipo: 'recurso_especial', paginas: 22 },
      { nome: 'contrarrazoes.pdf', tipo: 'contrarrazoes', paginas: 9 },
    ],
    dados,
    questoes,
    requisitos,
    ia: { dados, questoes, requisitos },
    prejudicial: null,
    conferidos: {},
    arquivosNaoLidos: [],
    log: [
      { etapa: 'Pedido 1: dados do processo', inicio: '2026-12-10T13:02:11.000Z', segundos: 38, modelo: 'exemplo', ok: true, detalhe: '', entrada: 41200, saida: 900, usd: null },
      { etapa: 'Pedido 2: triagem', inicio: '2026-12-10T13:02:11.000Z', segundos: 64, modelo: 'exemplo', ok: true, detalhe: '', entrada: 43800, saida: 1700, usd: null },
      { etapa: 'Pedido 3: demais requisitos', inicio: '2026-12-10T13:03:20.000Z', segundos: 71, modelo: 'exemplo', ok: true, detalhe: '', entrada: 42500, saida: 2600, usd: null },
    ],
    meta: { provedor: 'exemplo', modelo: 'caso simulado', geradoEm: '2026-12-10T13:04:31.000Z' },
  });
}
