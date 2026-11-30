/**
 * Etapa 2 (checagens por código) e etapa 4 (consolidação) do agente de admissibilidade
 * (especificação, Parte 4, itens 4.4 e 4.6). Funções puras: recebem a análise, a verificação e o texto dos autos.
 */
import {
  dominioOficial,
  ROTULO_STATUS_VERIFICACAO,
  type Afirmacao,
  type Analise,
  type ChecagemLiteral,
  type ChecagensCodigo,
  type Consolidacao,
  type Providencia,
  type ResultadoCapitulo,
  type StatusVerificacao,
  type Verificacao,
} from './agente';

/** Um documento dos autos: texto por página (null quando o PDF foi enviado sem texto, ex.: escaneado). */
export interface DocumentoTexto {
  id: string;
  nome: string;
  papel: string;
  paginas: Map<number, string> | null;
}

/** Normalização da especificação (4.2): minúsculas, espaços e quebras unificados, aspas retas, sem hifenização de fim de linha. */
export function normalizar(t: string): string {
  return t
    .replace(/­/g, '')
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, '$1$2')
    .replace(/[“”„‟«»″]/g, '"')
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[ \s]+/g, ' ')
    .toLowerCase()
    .trim();
}

/** Texto extraído com marcadores "[p. N]" → páginas. */
export function paginasDoTexto(texto: string): Map<number, string> {
  const out = new Map<number, string>();
  const partes = texto.split(/\[p\.\s*(\d+)\]/);
  if (partes.length === 1) {
    out.set(1, texto);
    return out;
  }
  if (partes[0].trim()) out.set(0, partes[0]);
  for (let i = 1; i < partes.length; i += 2) {
    const n = Number(partes[i]);
    out.set(n, `${out.get(n) ?? ''}${partes[i + 1] ?? ''}`);
  }
  return out;
}

const PAPEL_PALAVRAS: Array<[RegExp, string[]]> = [
  [/embarg/i, ['acordao_embargos']],
  [/ac[óo]rd[ãa]o/i, ['acordao', 'acordao_embargos']],
  [/contrarraz/i, ['contrarrazoes']],
  [/extraordin|\bRE\b/i, ['recurso_extraordinario']],
  [/especial|\bREsp\b/i, ['recurso_especial']],
];

/** Documento indicado pela afirmação: "DOC-2", o nome do arquivo ou o tipo da peça. */
export function acharDocumento(ref: string | null | undefined, docs: DocumentoTexto[]): DocumentoTexto | undefined {
  if (!ref) return undefined;
  const m = ref.match(/DOC[-\s]?(\d+)/i);
  if (m) return docs.find((d) => d.id === `DOC-${Number(m[1])}`);
  const r = ref.toLowerCase();
  const porNome = docs.find((d) => r.includes(d.nome.toLowerCase()) || d.nome.toLowerCase().includes(r));
  if (porNome) return porNome;
  for (const [re, papeis] of PAPEL_PALAVRAS) if (re.test(ref)) return docs.find((d) => papeis.includes(d.papel));
  return undefined;
}

export function paginaIndicada(loc: string | null | undefined): number | undefined {
  const m = loc?.match(/(?:p[áa]g(?:ina)?s?\.?|p\.|fls?\.?|folhas?)\s*(\d+)/i) ?? loc?.match(/^\s*(\d+)\s*$/);
  return m ? Number(m[1]) : undefined;
}

const limparTrecho = (t: string) => normalizar(t).replace(/^["'.…\s]+|["'.…\s]+$/g, '').replace(/\s*(\.\.\.|…)\s*/g, ' … ');

/** O trecho (com "…" para partes omitidas) aparece no texto, na ordem? */
function contem(texto: string, trecho: string): boolean {
  const partes = trecho.split(' … ').filter((p) => p.length >= 3);
  if (!partes.length) return false;
  let de = 0;
  for (const p of partes) {
    const i = texto.indexOf(p, de);
    if (i < 0) return false;
    de = i + p.length;
  }
  return true;
}

export function checarLiteral(a: Afirmacao, docs: DocumentoTexto[]): { literal: ChecagemLiteral; localizacaoEncontrada?: string } {
  const bruto = a.autos?.trecho_literal ?? '';
  const trecho = limparTrecho(bruto);
  if (trecho.length < 3) return { literal: 'literal_falhou' };
  const doc = acharDocumento(a.autos?.documento, docs);
  const pag = paginaIndicada(a.autos?.localizacao);
  const norm = new Map<DocumentoTexto, Map<number, string>>();
  const paginasNorm = (d: DocumentoTexto) => {
    if (!d.paginas) return null;
    if (!norm.has(d)) norm.set(d, new Map([...d.paginas].map(([n, t]) => [n, normalizar(t)])));
    return norm.get(d)!;
  };
  const buscar = (d: DocumentoTexto): number | null => {
    const ps = paginasNorm(d);
    if (!ps) return null;
    for (const [n, t] of ps) if (contem(t, trecho)) return n;
    // o trecho pode cruzar a quebra de página
    const tudo = [...ps.values()].join(' ');
    return contem(tudo, trecho) ? -1 : null;
  };
  if (doc?.paginas && pag !== undefined) {
    const t = paginasNorm(doc)!.get(pag);
    if (t && contem(t, trecho)) return { literal: 'literal_ok' };
  }
  if (doc?.paginas) {
    const n = buscar(doc);
    if (n !== null) return pag === undefined && n >= 0 ? { literal: 'literal_ok', localizacaoEncontrada: `${doc.id}, p. ${n}` } : { literal: 'literal_ok_outra_localizacao', localizacaoEncontrada: `${doc.id}${n >= 0 ? `, p. ${n}` : ''}` };
  }
  for (const d of docs) {
    if (d === doc) continue;
    const n = buscar(d);
    if (n !== null) return { literal: 'literal_ok_outra_localizacao', localizacaoEncontrada: `${d.id}${n >= 0 ? `, p. ${n}` : ''}` };
  }
  // sem texto para comparar (PDF escaneado): a etapa 2 não consegue confirmar nem refutar
  if ((doc && !doc.paginas) || (!doc && docs.some((d) => !d.paginas))) return { literal: 'literal_nao_verificavel' };
  return { literal: 'literal_falhou' };
}

/** Confirmação de afirmação web pela base oficial de temas do STJ (dados abertos), quando o servidor a tem. */
export type ConfirmarBaseStj = (url: string, trecho: string) => boolean;

const RE_CITACOES = [/S[úu]mula\s+(?:Vinculante\s+)?n?[º°o.]?\s*\d+/gi, /Tema\s+\d[\d.]*/gi, /\bart(?:igo)?s?\.?\s*\d+[\d.]*(?:[-–][A-Z])?/gi, /\b(?:REsp|AREsp|RE|ARE|AI|EAREsp|Rcl)\s*(?:n[º°.]?\s*)?[\d.]+/g];

/** Marcadores [#A001] ou [#A001, #A002] da minuta. */
export function marcadoresDaMinuta(texto: string): Array<{ ini: number; fim: number; ids: string[] }> {
  const out: Array<{ ini: number; fim: number; ids: string[] }> = [];
  for (const m of texto.matchAll(/\[#A\d{3}(?:\s*[,;]\s*#?A\d{3})*\]/g)) out.push({ ini: m.index!, fim: m.index! + m[0].length, ids: m[0].match(/A\d{3}/g) ?? [] });
  return out;
}

const PROV_INADMISSAO: Providencia[] = ['INADMITIR', 'INADMITIR_E_NEGAR_SEGUIMENTO'];
const PROV_ADMISSAO: Providencia[] = ['ADMITIR', 'ADMITIR_COM_NEGATIVA_PARCIAL'];

/** Data dd/mm/aaaa ou aaaa-mm-dd → aaaa-mm-dd. */
export function dataIso(d: string | null | undefined): string | null {
  if (!d) return null;
  let m = d.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = d.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Corte temporal do tópico de relevância (acórdão publicado a partir de 3/9/2026). */
export const CORTE_RELEVANCIA = '2026-09-03';

/** Regras estruturais (4.4.5), por recurso. */
export function regrasEstruturais(a: Analise): ChecagensCodigo['incoerenciasEstruturais'] {
  const out: ChecagensCodigo['incoerenciasEstruturais'] = [];
  const ids = new Set(a.afirmacoes.map((x) => x.id));
  const pub = dataIso(a.ficha?.data_publicacao_acordao);
  for (const r of a.recursos) {
    const add = (regra: string) => out.push({ recurso_id: r.id, regra });
    const caps = r.capitulos;
    if (!caps.length) add('Recurso sem capítulos.');
    if (PROV_INADMISSAO.includes(r.providencia)) {
      for (const c of caps) {
        if (['ADMISSIVEL', 'NAO_ANALISADO_ARRASTO', 'PENDENTE'].includes(c.resultado)) add(`Inadmissão com o capítulo ${c.id} como ${c.resultado}.`);
        if (c.resultado === 'INADMISSIVEL' && !(c.obices ?? []).some((o) => o.afirmacoes_ids.some((i) => ids.has(i)))) add(`Capítulo ${c.id} inadmissível sem óbice apoiado em afirmação.`);
        if (c.resultado === 'NEGATIVA_SEGUIMENTO' && !c.tese_aplicada?.trim()) add(`Capítulo ${c.id} com negativa de seguimento sem a tese aplicada.`);
      }
    }
    if (r.providencia === 'NEGAR_SEGUIMENTO') {
      for (const c of caps) if (c.resultado !== 'NEGATIVA_SEGUIMENTO' || !c.tese_aplicada?.trim()) add(`Negativa de seguimento com o capítulo ${c.id} sem tese aplicada.`);
    }
    if (PROV_ADMISSAO.includes(r.providencia)) {
      const j = caps.find((c) => c.id === r.capitulo_que_justifica_admissao);
      if (!j) add('Admissão sem o capítulo que a justifica.');
      else if (j.resultado !== 'ADMISSIVEL') add(`O capítulo que justifica a admissão (${j.id}) não está como admissível.`);
      const g = r.requisitos_globais;
      if (g?.topico_relevancia === 'AUSENTE' || g?.preliminar_rg === 'AUSENTE') add('Admissão com requisito do recurso como um todo ausente.');
    }
    if (caps.some((c) => c.resultado === 'NAO_ANALISADO_ARRASTO') && !caps.some((c) => c.resultado === 'ADMISSIVEL')) add('Capítulo "sobe por arrasto" sem capítulo admissível.');
    if ((r.tipo === 'RESP' || r.tipo === 'RESP_ADESIVO') && pub && pub >= CORTE_RELEVANCIA && r.requisitos_globais?.topico_relevancia === 'NAO_EXIGIVEL') {
      add(`Acórdão publicado em ${pub}, a partir de 3/9/2026: o tópico de relevância é exigível.`);
    }
  }
  return out;
}

/** Etapa 2: literal nos autos, domínio oficial, marcadores e regras estruturais. */
export function checarPorCodigo(a: Analise, docs: DocumentoTexto[], baseStj?: ConfirmarBaseStj): ChecagensCodigo {
  const afirmacoes: ChecagensCodigo['afirmacoes'] = {};
  for (const af of a.afirmacoes) {
    if (af.tipo_origem === 'AUTOS') afirmacoes[af.id] = checarLiteral(af, docs);
    else {
      const url = af.web?.url;
      afirmacoes[af.id] = {
        dominio: !url ? 'sem_url' : dominioOficial(url) ? 'oficial' : 'fonte_nao_oficial',
        ...(url && baseStj && af.web?.trecho_literal && baseStj(url, af.web.trecho_literal) ? { baseStj: true } : {}),
      };
    }
  }
  const texto = a.minuta.texto;
  const ids = new Set(a.afirmacoes.map((x) => x.id));
  const marcas = marcadoresDaMinuta(texto);
  const marcadoresInexistentes = [...new Set(marcas.flatMap((m) => m.ids).filter((i) => !ids.has(i)))];
  // citação sem marcador: nenhum [#A…] até o fim da frase
  const citacoesSemMarcador: string[] = [];
  for (const re of RE_CITACOES) {
    for (const m of texto.matchAll(re)) {
      const fimFrase = texto.slice(m.index! + m[0].length).search(/[.;\n](\s|$)/);
      const ate = fimFrase < 0 ? texto.length : m.index! + m[0].length + fimFrase + 1;
      if (!marcas.some((k) => k.ini >= m.index! && k.ini <= ate + 2)) citacoesSemMarcador.push(m[0].trim());
    }
  }
  return {
    afirmacoes,
    marcadoresInexistentes: marcadoresInexistentes.slice(0, 100),
    citacoesSemMarcador: [...new Set(citacoesSemMarcador)].slice(0, 100),
    incoerenciasEstruturais: regrasEstruturais(a),
  };
}

// --- Etapa 4: consolidação ----------------------------------------------------------------------

const DESCARTE: StatusVerificacao[] = ['DIVERGENTE', 'DESATUALIZADO', 'NAO_LOCALIZADO', 'FONTE_NAO_OFICIAL'];

/** Utilizável = passou na etapa 2 e foi confirmada pelo verificador (ou, para temas do STJ, pela base oficial). */
export function estadoAfirmacoes(a: Analise, ch: ChecagensCodigo, v: Verificacao | null | undefined): Consolidacao['afirmacoes'] {
  const out: Consolidacao['afirmacoes'] = {};
  const porId = new Map((v?.afirmacoes ?? []).map((x) => [x.id, x]));
  for (const af of a.afirmacoes) {
    const c = ch.afirmacoes[af.id] ?? {};
    const vv = porId.get(af.id);
    if (c.literal === 'literal_falhou') {
      out[af.id] = { utilizavel: false, destaque: 'removida', motivo: 'trecho não encontrado nos autos' };
      continue;
    }
    if (c.dominio === 'fonte_nao_oficial' || c.dominio === 'sem_url') {
      out[af.id] = { utilizavel: false, destaque: 'removida', motivo: c.dominio === 'sem_url' ? 'sem endereço da fonte' : 'fonte não oficial' };
      continue;
    }
    if (vv && DESCARTE.includes(vv.status)) {
      out[af.id] = { utilizavel: false, destaque: 'removida', motivo: `${ROTULO_STATUS_VERIFICACAO[vv.status].toLowerCase()}${vv.observacao ? `: ${vv.observacao}` : ''}`.slice(0, 600) };
      continue;
    }
    if (vv && (vv.status === 'CONFIRMADO' || vv.status === 'CONFIRMADO_COM_AJUSTE')) {
      out[af.id] = { utilizavel: true, ...(vv.status === 'CONFIRMADO_COM_AJUSTE' && vv.correcao ? { motivo: `ajuste: ${vv.correcao}`.slice(0, 600) } : {}) };
      continue;
    }
    if (c.baseStj) {
      out[af.id] = { utilizavel: true, motivo: 'confirmada na base oficial de temas do STJ (dados abertos)' };
      continue;
    }
    out[af.id] = { utilizavel: false, destaque: 'nao_confirmada', motivo: vv ? `não confirmada: ${vv.observacao}`.slice(0, 600) : 'o verificador não examinou esta afirmação' };
  }
  return out;
}

/** Minuta consolidada: trecho com afirmação descartada sai; com afirmação não confirmada fica marcado. */
export function minutaConsolidada(texto: string, est: Consolidacao['afirmacoes']): string {
  const marcas = marcadoresDaMinuta(texto).reverse();
  let t = texto;
  for (const m of marcas) {
    const removidas = m.ids.filter((i) => est[i]?.destaque === 'removida');
    const naoConf = m.ids.filter((i) => est[i]?.destaque === 'nao_confirmada' || !est[i]);
    if (!removidas.length && !naoConf.length) continue;
    // a frase que contém o marcador: do fim da frase anterior até o marcador (e o ponto que o segue)
    const antes = t.slice(0, m.ini);
    const ini = Math.max(antes.lastIndexOf('. '), antes.lastIndexOf('.\n'), antes.lastIndexOf('\n'), antes.lastIndexOf(': ')) + 1;
    let fim = m.fim;
    if (/[.;]/.test(t[fim] ?? '')) fim += 1;
    const frase = t.slice(ini, fim).trim();
    const novo = removidas.length
      ? `⚠ [REMOVIDO: ${est[removidas[0]]?.motivo ?? 'afirmação descartada'} — ${removidas.join(', ')}]`
      : `⚠ [NÃO CONFIRMADO: ${est[naoConf[0]]?.motivo ?? 'sem confirmação'}] ${frase} [/]`;
    t = `${t.slice(0, ini)}${ini > 0 ? ' ' : ''}${novo}${t.slice(fim)}`;
  }
  return t;
}

/** Etapa 4 (4.6). */
export function consolidar(a: Analise, ch: ChecagensCodigo, v: Verificacao | null | undefined): Consolidacao {
  const est = estadoAfirmacoes(a, ch, v);
  const ok = (i: string) => est[i]?.utilizavel === true;
  const destaques: string[] = [];
  const recursos: Consolidacao['recursos'] = [];

  for (const r of a.recursos) {
    const classif = v?.providencias.find((p) => p.recurso_id === r.id);
    const capitulos = r.capitulos.map((c) => {
      const obices = c.obices ?? [];
      const uteis = obices.filter((o) => o.afirmacoes_ids.length > 0 && o.afirmacoes_ids.every(ok));
      let resultado: ResultadoCapitulo = c.resultado;
      const essenciais = c.afirmacoes_ids_essenciais ?? [];
      if (c.resultado === 'INADMISSIVEL' && uteis.length === 0) resultado = 'PENDENTE';
      if (['NEGATIVA_SEGUIMENTO', 'SOBRESTAMENTO', 'RETRATACAO'].includes(c.resultado) && !(essenciais.length && essenciais.every(ok))) resultado = 'PENDENTE';
      if (resultado === 'PENDENTE' && c.resultado !== 'PENDENTE') {
        destaques.push(
          c.resultado === 'INADMISSIVEL'
            ? `${r.id}, capítulo ${c.id}: sem óbice confirmado. Avaliar a admissão.`
            : `${r.id}, capítulo ${c.id}: a tese ou o tema que sustenta "${c.resultado.toLowerCase().replace(/_/g, ' ')}" não foi confirmado.`,
        );
      }
      return { id: c.id, resultado, obicesUtilizaveis: uteis.length, obicesDescartados: obices.length - uteis.length };
    });

    let providencia: Providencia = r.providencia;
    let capituloQueJustifica = r.capitulo_que_justifica_admissao ?? null;
    const pendente = capitulos.some((c) => c.resultado === 'PENDENTE');
    if ((PROV_INADMISSAO.includes(providencia) || providencia === 'NEGAR_SEGUIMENTO' || providencia === 'SOBRESTAR' || providencia === 'RETRATACAO') && pendente) {
      providencia = 'INDEFINIDO';
    }
    if (PROV_ADMISSAO.includes(providencia)) {
      const essenciaisOk = (id: string | null) => {
        const c = r.capitulos.find((x) => x.id === id);
        return Boolean(c && c.resultado === 'ADMISSIVEL' && (c.afirmacoes_ids_essenciais ?? []).every(ok));
      };
      if (!essenciaisOk(capituloQueJustifica)) {
        const outro = r.capitulos.find((c) => c.id !== capituloQueJustifica && essenciaisOk(c.id));
        if (outro) {
          destaques.push(`${r.id}: o capítulo ${capituloQueJustifica} perdeu afirmação essencial; a admissão passa a se apoiar no capítulo ${outro.id}.`);
          capituloQueJustifica = outro.id;
        } else {
          destaques.push(`${r.id}: o capítulo que justifica a admissão (${capituloQueJustifica ?? 'não indicado'}) perdeu afirmação essencial.`);
          providencia = 'INDEFINIDO';
        }
      }
    }
    if (classif?.classificacao === 'NAO_SUSTENTADA') {
      providencia = 'INDEFINIDO';
      destaques.push(`${r.id}: o verificador classificou a providência como não sustentada (${classif.motivo}).`);
    }
    const estrut = ch.incoerenciasEstruturais.filter((x) => x.recurso_id === r.id);
    if (estrut.length) {
      providencia = 'INDEFINIDO';
      estrut.forEach((x) => destaques.push(`${r.id}: ${x.regra}`));
    }
    recursos.push({ recurso_id: r.id, providenciaOriginal: r.providencia, providencia, capituloQueJustifica, capitulos, ...(classif ? { classificacaoVerificador: classif.classificacao } : {}) });
  }

  for (const [id, e] of Object.entries(est)) {
    if (e.destaque) destaques.push(`${id}: ${e.destaque === 'removida' ? 'descartada' : 'não confirmada'} — ${(e.motivo ?? '').replace(/^não confirmada:\s*/i, '')}`);
  }
  (v?.incoerencias ?? []).forEach((x) => destaques.push(`Verificador: ${x}`));
  if (!v) destaques.push('A verificação independente não foi concluída: nenhuma afirmação está confirmada.');
  ch.marcadoresInexistentes.forEach((x) => destaques.push(`A minuta cita ${x}, que não existe na lista de afirmações.`));
  if (ch.citacoesSemMarcador.length) destaques.push(`Citações sem marcador de fonte na minuta: ${ch.citacoesSemMarcador.slice(0, 12).join('; ')}.`);

  const situacao: Consolidacao['situacao'] =
    a.escopo_invalido || recursos.some((r) => r.providencia === 'INDEFINIDO') || !a.recursos.length ? 'BLOQUEADO' : destaques.length ? 'REVISAO_COM_DESTAQUES' : 'PRONTO_PARA_REVISAO';

  return { situacao, afirmacoes: est, recursos, destaques: destaques.slice(0, 200).map((d) => d.slice(0, 1000)), minuta: minutaConsolidada(a.minuta.texto, est).slice(0, 80_000) };
}
