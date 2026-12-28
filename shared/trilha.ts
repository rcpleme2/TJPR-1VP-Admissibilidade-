/**
 * Trilha de alterações campo a campo dos registros do assistente: a cada gravação, o servidor compara a
 * versão anterior com a nova e guarda no histórico "campo: de → para", com quem alterou e quando.
 */
import { CONCLUSOES, type ResultadoAssistente } from './assistente';

export interface Alteracao {
  campo: string;
  de: string;
  para: string;
}

export const MAX_ALTERACOES = 120;
const MAX_VALOR = 300;

const ROTULO_DADOS: Record<string, string> = {
  autos: 'Número do processo',
  orgao: 'Órgão julgador',
  recorrente: 'Recorrente',
  recorrido: 'Recorrido',
  alineas: 'Alíneas',
  dataAcordao: 'Data do acórdão',
  publicacaoAcordao: 'Publicação do acórdão',
  publicacaoEmbargos: 'Publicação do acórdão dos embargos',
  topicoRelevancia: 'Tópico de relevância',
  topicoRelevanciaTrecho: 'Tópico de relevância (trecho)',
  paginas: 'Páginas dos trechos',
  ementa: 'Ementa',
  embargos: 'Embargos de declaração',
  contrarrazoes: 'Contrarrazões',
  recursoExtraordinario: 'Recurso extraordinário concomitante',
  decisao: 'Decisão recorrida',
  decisaoJustificativa: 'Decisão recorrida (justificativa)',
  decisaoTrecho: 'Decisão recorrida (trecho)',
};
const VALORES_DADOS: Record<string, Record<string, string>> = {
  decisao: { acordao: 'Acórdão de Câmara do TJPR', monocratica: 'Monocrática, sem agravo interno', juizado: 'Turma Recursal' },
  contrarrazoes: { '': 'Não informado', sim: 'Apresentadas', nao: 'Não apresentadas' },
  recursoExtraordinario: { '': 'Não informado', sim: 'Sim', nao: 'Não' },
  embargos: { '': 'Não houve' },
  topicoRelevancia: { '': 'Não informado', sim: 'Consta do recurso', nao: 'Não consta do recurso' },
};
const ROTULO_QUESTAO: Record<string, string> = {
  titulo: 'título',
  argumento: 'argumento',
  argumentoTrecho: 'trecho do argumento',
  dispositivos: 'artigos tidos por violados',
  temaNum: 'número do tema',
  temaTribunal: 'tribunal do tema',
  temaTese: 'tese do tema',
  temaSintese: 'síntese do acórdão',
  naoPrequestionados: 'artigos não debatidos',
  fundamentoNaoAtacado: 'fundamento não impugnado',
  fundamentosTabela: 'fundamentos do acórdão e impugnação',
  fundamentacaoComando: 'comando dos artigos indicados',
  omissaoRecursoTrecho: 'omissão (trecho do recurso)',
  fatosRecursoTrecho: 'fatos e provas (trecho do recurso)',
  paginas: 'páginas dos trechos',
  premissaFatica: 'premissa fática',
  precedentes: 'precedentes do STJ',
  paradigma: 'acórdão paradigma',
  similitudeFatica: 'semelhança de fatos com o paradigma',
  solucaoDivergente: 'soluções opostas',
  motivoAdmissao: 'fundamentos da admissão',
  objetoFato: 'fato posterior (perda de objeto)',
  temasExaminados: 'relação com os precedentes citados',
  termosBusca: 'termos da pesquisa de jurisprudência',
  tipoProcesso: 'tipo de processo',
};

/** Rótulo e valores de um campo de questão/requisitos ("prequestionamento", "fatosJustificativa"…). */
function descreverCampo(k: string): { rotulo: string; valores?: Record<string, string> } {
  const c = CONCLUSOES[k as keyof typeof CONCLUSOES];
  if (c) return { rotulo: c.rotulo, valores: c.valores as Record<string, string> };
  const m = k.match(/^(.*)(Justificativa|Trecho)$/);
  const base = m && CONCLUSOES[m[1] as keyof typeof CONCLUSOES];
  if (base) return { rotulo: `${base.rotulo} (${m![2] === 'Trecho' ? 'trecho' : 'justificativa'})` };
  return { rotulo: ROTULO_QUESTAO[k] ?? k };
}

const curto = (s: string) => {
  const t = (s ?? '').trim().replace(/\s+/g, ' ');
  return t.length > MAX_VALOR ? t.slice(0, MAX_VALOR - 1) + '…' : t;
};
const valor = (v: string, valores?: Record<string, string>) => (valores ? (valores[(v ?? '').trim()] ?? curto(v)) : curto(v)) || 'vazio';

function rotuloConferido(chave: string): string {
  if (chave === 'dados') return 'Dados do processo';
  const m = chave.match(/^q([^.]+)\.(.+)$/);
  return m ? `Questão ${m[1]}: ${descreverCampo(m[2]).rotulo}` : chave;
}

export function alteracoesDetalhadas(antigo: ResultadoAssistente, novo: ResultadoAssistente): Alteracao[] {
  const out: Alteracao[] = [];
  let omitidas = 0;
  const add = (campo: string, de: string, para: string) => (out.length < MAX_ALTERACOES - 1 ? void out.push({ campo, de, para }) : void omitidas++);
  // aprovação e minuta primeiro: são o que mais importa e não podem cair no limite
  if (!antigo.aprovacao && novo.aprovacao) add('Análise', '', 'aprovada');
  if (antigo.aprovacao && !novo.aprovacao) add('Análise', 'aprovada', 'reaberta');
  const ma = (antigo.minutaEditada ?? '').trim();
  const mb = (novo.minutaEditada ?? '').trim();
  if (ma !== mb) add('Minuta', ma ? 'editada' : 'gerada pelo sistema', mb ? 'editada à mão' : 'gerada de novo pelo sistema');
  const comparar = (prefixo: string, a: Record<string, string> | undefined, b: Record<string, string> | undefined, rotulos: (k: string) => { rotulo: string; valores?: Record<string, string> }, ignorar: RegExp) => {
    const chaves = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
    for (const k of chaves) {
      if (ignorar.test(k)) continue;
      const va = (a?.[k] ?? '').trim();
      const vb = (b?.[k] ?? '').trim();
      if (va === vb) continue;
      const d = rotulos(k);
      add(`${prefixo}${d.rotulo}`, valor(va, d.valores), valor(vb, d.valores));
    }
  };

  comparar('', antigo.dados, novo.dados, (k) => ({ rotulo: ROTULO_DADOS[k] ?? k, valores: VALORES_DADOS[k] }), /^(documentosLidos|alerta)/);

  const qa = new Map(antigo.questoes.map((q) => [q.numero, q]));
  const qb = new Map(novo.questoes.map((q) => [q.numero, q]));
  const ra = new Map((antigo.requisitos ?? []).map((x) => [x.numero, x]));
  const rb = new Map((novo.requisitos ?? []).map((x) => [x.numero, x]));
  for (const n of new Set([...qa.keys(), ...qb.keys()])) {
    const a = qa.get(n);
    const b = qb.get(n);
    if (!a || !b) {
      add(`Questão ${n}`, a ? curto(a.titulo) : 'não existia', b ? curto(b.titulo) : 'removida');
      continue;
    }
    comparar(`Questão ${n}: `, a, b, descreverCampo, /^numero$/);
    // requisitos que chegaram pela primeira vez vêm da IA (pedido 3), não de uma correção
    if (ra.has(n) && rb.has(n)) comparar(`Questão ${n}: `, ra.get(n), rb.get(n), descreverCampo, /^numero$/);
  }

  if (antigo.decisaoPrejudicial !== novo.decisaoPrejudicial)
    add('Questão prejudicial', antigo.decisaoPrejudicial ? (antigo.decisaoPrejudicial === 'concordo' ? 'Concordou' : 'Discordou') : 'sem resposta', novo.decisaoPrejudicial ? (novo.decisaoPrejudicial === 'concordo' ? 'Concordou' : 'Discordou') : 'sem resposta');

  const ca = antigo.conferidos ?? {};
  const cb = novo.conferidos ?? {};
  for (const k of Object.keys(cb)) if (!ca[k]) add('Conferido', '', rotuloConferido(k));
  for (const k of Object.keys(ca)) if (!cb[k]) add('Conferência desmarcada', rotuloConferido(k), '');

  if (omitidas) out.push({ campo: 'Outras alterações', de: '', para: `${omitidas} não listadas` });
  return out;
}
