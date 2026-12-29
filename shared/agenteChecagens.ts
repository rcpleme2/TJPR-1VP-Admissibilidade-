/**
 * Etapa 2 (checagens por código) e etapa 4 (consolidação) do agente de admissibilidade
 * (especificação, Parte 4, itens 4.4 e 4.6). Funções puras: recebem a análise e a verificação.
 * A conferência literal dos trechos dos autos por código (4.4.2) foi retirada a pedido da assessoria: a confirmação das
 * afirmações dos autos fica com o verificador independente.
 */
import { dataBr } from './datas';
import {
  dominioOficial,
  ROTULO_STATUS_VERIFICACAO,
  hashTexto,
  RESOLUCOES_VAZIAS,
  type Analise,
  type ChecagensCodigo,
  type Destaque,
  type Resolucoes,
  type Consolidacao,
  type Providencia,
  type ResultadoCapitulo,
  type StatusVerificacao,
  type Verificacao,
} from './agente';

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
  // conta o último acórdão: o dos embargos de declaração, se houver
  const pub = [a.ficha?.data_publicacao_acordao, a.ficha?.data_publicacao_acordao_embargos].map(dataIso).filter((x): x is string => Boolean(x)).sort().pop();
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
      add(`Último acórdão publicado em ${pub}, a partir de 3/9/2026: o tópico de relevância é exigível.`);
    }
  }
  return out;
}

/** Etapa 2: domínio oficial, base de temas do STJ, marcadores e regras estruturais (as afirmações dos autos ficam com o verificador). */
export function checarPorCodigo(a: Analise, baseStj?: ConfirmarBaseStj, fonteAntes?: (url: string, trecho: string) => string | undefined): ChecagensCodigo {
  const afirmacoes: ChecagensCodigo['afirmacoes'] = {};
  for (const af of a.afirmacoes) {
    if (af.tipo_origem === 'AUTOS') afirmacoes[af.id] = {};
    else {
      const url = af.web?.url;
      afirmacoes[af.id] = {
        dominio: !url ? 'sem_url' : dominioOficial(url) ? 'oficial' : 'fonte_nao_oficial',
        ...(url && baseStj && af.web?.trecho_literal && baseStj(url, af.web.trecho_literal) ? { baseStj: true } : {}),
        ...(() => {
          const em = url && fonteAntes && af.web?.trecho_literal ? fonteAntes(url, af.web.trecho_literal) : undefined;
          return em ? { fonteConfirmada: em } : {};
        })(),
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
      if (citacoesSemMarcador.length >= 100) break;
      const apos = m.index! + m[0].length;
      const fimFrase = texto.slice(apos, apos + 1000).search(/[.;\n](\s|$)/);
      const ate = fimFrase < 0 ? Math.min(texto.length, apos + 1000) : apos + fimFrase + 1;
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

/**
 * Utilizável = foi confirmada pelo verificador (ou, para temas do STJ, pela base oficial) e, se for da web, tem fonte
 * oficial. A decisão manual do assessor (confirmar ou descartar) prevalece sobre tudo.
 */
export function estadoAfirmacoes(a: Analise, ch: ChecagensCodigo, v: Verificacao | null | undefined, res: Resolucoes = RESOLUCOES_VAZIAS, semVerificador = false): Consolidacao['afirmacoes'] {
  const out: Consolidacao['afirmacoes'] = {};
  const porId = new Map((v?.afirmacoes ?? []).map((x) => [x.id, x]));
  for (const af of a.afirmacoes) {
    const c = ch.afirmacoes[af.id] ?? {};
    const vv = porId.get(af.id);
    const manual = res.afirmacoes[af.id];
    if (manual) {
      const quem = `${manual.decisao === 'confirmar' ? 'confirmada' : 'descartada'} manualmente por ${manual.por}${manual.nota ? `: ${manual.nota}` : ''}`.slice(0, 600);
      out[af.id] = manual.decisao === 'confirmar' ? { utilizavel: true, motivo: quem, manual: true } : { utilizavel: false, destaque: 'removida', motivo: quem, manual: true };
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
      out[af.id] = { utilizavel: true, motivo: 'confirmada na base oficial do STJ (temas dos dados abertos ou enunciados de súmulas)' };
      continue;
    }
    if (c.fonteConfirmada) {
      out[af.id] = { utilizavel: true, motivo: `mesma fonte e trecho confirmados pelo verificador em ${dataBr(c.fonteConfirmada.slice(0, 10))}` };
      continue;
    }
    // exame só com o analista: a afirmação vale como o analista a registrou (as checagens por código continuam valendo)
    if (semVerificador && !v) {
      out[af.id] = { utilizavel: true, motivo: 'não verificada (exame só com o analista)' };
      continue;
    }
    out[af.id] = { utilizavel: false, destaque: 'nao_confirmada', motivo: vv ? `não confirmada: ${vv.observacao}`.slice(0, 600) : 'o verificador não examinou esta afirmação' };
  }
  return out;
}

const MAX_MARCAS = 500;
/** Ponto que não encerra a frase: abreviaturas usuais nas decisões. */
const ABREVIATURA = /(?:^|[\s(])(?:arts?|n|nº|min|rel|des|fls?|p|pp|inc|dr|dra|sr|sra|exmo|proc|[A-Z])\.$/i;

/** Início da frase que termina em `ate`, procurado numa janela limitada do texto original. */
function inicioDaFrase(texto: string, ate: number): number {
  const base = Math.max(0, ate - 2000);
  const janela = texto.slice(base, ate);
  for (let i = janela.length - 2; i >= 0; i--) {
    const c = janela[i];
    if (c === '\n') return base + i + 1;
    if ((c === '.' || c === ':') && /\s/.test(janela[i + 1]!) && !ABREVIATURA.test(janela.slice(Math.max(0, i - 8), i + 1))) return base + i + 1;
  }
  return base;
}

/** Minuta consolidada: trecho com afirmação descartada sai; com afirmação não confirmada fica marcado. */
export function minutaConsolidada(texto: string, est: Consolidacao['afirmacoes']): string {
  const trechos: Array<{ ini: number; fim: number; removidas: string[]; naoConf: string[] }> = [];
  for (const m of marcadoresDaMinuta(texto).slice(0, MAX_MARCAS)) {
    const removidas = m.ids.filter((i) => est[i]?.destaque === 'removida');
    const naoConf = m.ids.filter((i) => est[i]?.destaque === 'nao_confirmada' || !est[i]);
    if (!removidas.length && !naoConf.length) continue;
    // a frase que contém o marcador; marcador depois do ponto pertence à frase anterior
    let ate = m.ini;
    while (ate > 0 && /[ \t]/.test(texto[ate - 1]!)) ate--;
    const ini = inicioDaFrase(texto, /[.;]/.test(texto[ate - 1] ?? '') ? ate - 1 : m.ini);
    const fim = /[.;]/.test(texto[m.fim] ?? '') ? m.fim + 1 : m.fim;
    const anterior = trechos[trechos.length - 1];
    if (anterior && ini < anterior.fim) {
      anterior.fim = Math.max(anterior.fim, fim);
      anterior.removidas.push(...removidas);
      anterior.naoConf.push(...naoConf);
    } else trechos.push({ ini, fim, removidas, naoConf });
  }
  const saida: string[] = [];
  let pos = 0;
  for (const t of trechos) {
    const ids = [...new Set(t.removidas)];
    const novo = ids.length
      ? `⚠ [REMOVIDO: ${est[ids[0]!]?.motivo ?? 'afirmação descartada'} — ${ids.join(', ')}]`
      : `⚠ [NÃO CONFIRMADO: ${est[t.naoConf[0]!]?.motivo ?? 'sem confirmação'}] ${texto.slice(t.ini, t.fim).trim()} [/]`;
    saida.push(texto.slice(pos, t.ini), t.ini > 0 ? ' ' : '', novo);
    pos = t.fim;
  }
  saida.push(texto.slice(pos));
  return saida.join('');
}

/** Etapa 4 (4.6), com as resoluções manuais do assessor. */
export function consolidar(a: Analise, ch: ChecagensCodigo, v: Verificacao | null | undefined, resolucoes?: Resolucoes | null, opcoes: { semVerificador?: boolean } = {}): Consolidacao {
  const res = resolucoes ?? RESOLUCOES_VAZIAS;
  const semVerificador = Boolean(opcoes.semVerificador) && !v;
  const est = estadoAfirmacoes(a, ch, v, res, semVerificador);
  const ok = (i: string) => est[i]?.utilizavel === true;
  const destaques: Destaque[] = [];
  /** Registra a inconsistência; se o assessor a marcou como resolvida, ela não pesa mais. */
  const registrar = (d: Omit<Destaque, 'resolvido' | 'resolvivel'> & { resolvivel?: boolean }): boolean => {
    const resolvido = Boolean(res.inconsistencias[d.chave]) || Boolean(d.recurso_id && Object.hasOwn(res.providencias, d.recurso_id) && ['capitulo', 'admissao', 'classificacao', 'estrutural'].includes(d.tipo));
    destaques.push({ ...d, texto: d.texto.slice(0, 1000), resolvido, resolvivel: d.resolvivel ?? true });
    return resolvido;
  };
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
        registrar({
          chave: `capitulo:${r.id}:${c.id}`,
          tipo: 'capitulo',
          recurso_id: r.id,
          resolvivel: false,
          texto:
            c.resultado === 'INADMISSIVEL'
              ? `${r.id}, capítulo ${c.id}: sem óbice confirmado. Confirme a fonte de um óbice ou avalie a admissão.`
              : `${r.id}, capítulo ${c.id}: a tese ou o tema que sustenta "${c.resultado.toLowerCase().replace(/_/g, ' ')}" não foi confirmado.`,
        });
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
          registrar({ chave: `admissao:${r.id}:troca`, tipo: 'admissao', recurso_id: r.id, texto: `${r.id}: o capítulo ${capituloQueJustifica} perdeu afirmação essencial; a admissão passa a se apoiar no capítulo ${outro.id}.` });
          capituloQueJustifica = outro.id;
        } else {
          registrar({ chave: `admissao:${r.id}`, tipo: 'admissao', recurso_id: r.id, resolvivel: false, texto: `${r.id}: o capítulo que justifica a admissão (${capituloQueJustifica ?? 'não indicado'}) perdeu afirmação essencial.` });
          providencia = 'INDEFINIDO';
        }
      }
    }
    if (classif?.classificacao === 'NAO_SUSTENTADA') {
      const resolvida = registrar({ chave: `classificacao:${r.id}`, tipo: 'classificacao', recurso_id: r.id, texto: `${r.id}: o verificador classificou a providência como não sustentada (${classif.motivo}).` });
      if (!resolvida) providencia = 'INDEFINIDO';
    }
    for (const x of ch.incoerenciasEstruturais.filter((e) => e.recurso_id === r.id)) {
      const resolvida = registrar({ chave: `estrutural:${r.id}:${hashTexto(x.regra)}`, tipo: 'estrutural', recurso_id: r.id, texto: `${r.id}: ${x.regra}` });
      if (!resolvida) providencia = 'INDEFINIDO';
    }
    const manual = Object.hasOwn(res.providencias, r.id) ? res.providencias[r.id] : undefined;
    recursos.push({
      recurso_id: r.id,
      providenciaOriginal: r.providencia,
      providenciaConsolidada: providencia,
      providencia: manual ? manual.providencia : providencia,
      ...(manual ? { manual: true } : {}),
      capituloQueJustifica,
      capitulos,
      ...(classif ? { classificacaoVerificador: classif.classificacao } : {}),
    });
  }

  for (const [id, e] of Object.entries(est)) {
    if (e.destaque || e.manual) {
      destaques.push({
        chave: `afirmacao:${id}`,
        tipo: 'afirmacao',
        afirmacao_id: id,
        texto: `${id}: ${e.manual ? e.motivo ?? '' : `${e.destaque === 'removida' ? 'descartada' : 'não confirmada'} — ${(e.motivo ?? '').replace(/^não confirmada:\s*/i, '')}`}`.slice(0, 1000),
        resolvido: Boolean(e.manual),
        resolvivel: false,
      });
    }
  }
  (v?.incoerencias ?? []).forEach((x) => registrar({ chave: `verificador:${hashTexto(x)}`, tipo: 'verificador', texto: `Verificador: ${x}` }));
  if (semVerificador)
    registrar({
      chave: 'sem_verificacao',
      tipo: 'sem_verificacao',
      texto: 'Exame só com o analista: nenhuma afirmação foi conferida por verificador independente. Confira as fontes antes de assinar e marque como resolvido.',
    });
  else if (!v) registrar({ chave: 'sem_verificacao', tipo: 'sem_verificacao', texto: 'A verificação independente não foi concluída: nenhuma afirmação está confirmada.' });
  ch.marcadoresInexistentes.forEach((x) => registrar({ chave: `marcador:${x}`, tipo: 'marcador', texto: `A minuta cita ${x}, que não existe na lista de afirmações.` }));
  if (ch.citacoesSemMarcador.length) registrar({ chave: `citacao:${hashTexto(ch.citacoesSemMarcador.join('|'))}`, tipo: 'citacao', texto: `Citações sem marcador de fonte na minuta: ${ch.citacoesSemMarcador.slice(0, 12).join('; ')}.` });

  const abertos = destaques.filter((d) => !d.resolvido).length;
  const situacao: Consolidacao['situacao'] =
    a.escopo_invalido || recursos.some((r) => r.providencia === 'INDEFINIDO') || !a.recursos.length ? 'BLOQUEADO' : abertos ? 'REVISAO_COM_DESTAQUES' : 'PRONTO_PARA_REVISAO';

  return { situacao, afirmacoes: est, recursos, destaques: destaques.slice(0, 300), minuta: minutaConsolidada(a.minuta.texto, est).slice(0, 80_000) };
}
