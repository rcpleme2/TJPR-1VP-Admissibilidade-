/**
 * Relatório de divergências: compara, em cada exame do assistente (registro versão 3), o que a IA sugeriu
 * (`ia`) com o valor final conferido ou corrigido pela equipe. Serve para ajustar os prompts com revisão
 * humana, a partir das correções mais frequentes. Cálculo puro: não chama a IA nem altera registros.
 */
import { CONCLUSOES, CONCLUSOES_REQUISITOS, type Conclusao, type Dados, type Questao, type Requisitos, type ResultadoAssistente } from './assistente';

export type Grupo = 'dados' | 'triagem' | 'requisitos';
export const PEDIDO_DO_GRUPO: Record<Grupo, string> = { dados: 'Pedido 1 (dados do processo)', triagem: 'Pedido 2 (triagem)', requisitos: 'Pedido 3 (demais requisitos)' };

interface Campo {
  chave: string;
  grupo: Grupo;
  rotulo: string;
  valores?: Record<string, string>;
}

/** Campos dos dados do processo comparados (a ementa fica de fora: é texto longo, corrigido por formatação). */
const CAMPOS_DADOS: Array<Campo & { k: keyof Dados }> = [
  { k: 'decisao', chave: 'dados.decisao', grupo: 'dados', rotulo: 'Decisão recorrida', valores: { acordao: 'Acórdão de Câmara do TJPR', monocratica: 'Monocrática, sem agravo interno', juizado: 'Turma Recursal' } },
  { k: 'embargos', chave: 'dados.embargos', grupo: 'dados', rotulo: 'Embargos de declaração', valores: { '': 'Não houve' } },
  { k: 'contrarrazoes', chave: 'dados.contrarrazoes', grupo: 'dados', rotulo: 'Contrarrazões', valores: { '': 'Não informado', sim: 'Apresentadas', nao: 'Não apresentadas' } },
  { k: 'alineas', chave: 'dados.alineas', grupo: 'dados', rotulo: 'Alíneas (art. 105, III, da CF)' },
  { k: 'dataAcordao', chave: 'dados.dataAcordao', grupo: 'dados', rotulo: 'Data do acórdão' },
  { k: 'orgao', chave: 'dados.orgao', grupo: 'dados', rotulo: 'Órgão julgador' },
  { k: 'autos', chave: 'dados.autos', grupo: 'dados', rotulo: 'Número do processo' },
  { k: 'recorrente', chave: 'dados.recorrente', grupo: 'dados', rotulo: 'Recorrente' },
  { k: 'recorrido', chave: 'dados.recorrido', grupo: 'dados', rotulo: 'Recorrido' },
];

const CAMPOS_TRIAGEM: Array<Campo & { k: keyof Questao }> = [
  { k: 'tema', chave: 'triagem.tema', grupo: 'triagem', rotulo: CONCLUSOES.tema.rotulo, valores: CONCLUSOES.tema.valores },
  { k: 'temaNum', chave: 'triagem.temaNum', grupo: 'triagem', rotulo: 'Número do tema' },
  { k: 'dispositivos', chave: 'triagem.dispositivos', grupo: 'triagem', rotulo: 'Artigos tidos por violados' },
];

const CAMPOS_REQ: Array<Campo & { k: keyof Requisitos; conclusao: Conclusao }> = CONCLUSOES_REQUISITOS.map((c) => ({
  k: c,
  conclusao: c,
  chave: `requisitos.${c}`,
  grupo: 'requisitos' as const,
  rotulo: CONCLUSOES[c].rotulo,
  valores: CONCLUSOES[c].valores as Record<string, string>,
}));

export interface Troca {
  de: string;
  para: string;
  n: number;
}
export interface ExemploDivergencia {
  casoId: string;
  processo: string;
  questao?: string;
  de: string;
  para: string;
  /** Justificativa que a IA deu para o valor que a equipe corrigiu. */
  justificativaIa?: string;
}
export interface LinhaDivergencia {
  chave: string;
  grupo: Grupo;
  rotulo: string;
  /** Conclusões conferidas ou corrigidas pela equipe (as não examinadas não contam). */
  examinadas: number;
  corrigidas: number;
  trocas: Troca[];
  exemplos: ExemploDivergencia[];
}
export interface RelatorioDivergencias {
  registros: number;
  questoes: number;
  prejudiciais: number;
  discordouDaPrejudicial: number;
  minutasEditadas: number;
  linhas: LinhaDivergencia[];
  sugestoes: string[];
}

export interface RegistroParaRelatorio {
  casoId: string;
  processo: string;
  dados: ResultadoAssistente;
}

const MAX_EXEMPLOS = 6;
const norm = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');
/** Comparação tolerante a caixa, pontuação e espaços nos campos de texto livre. */
const normLivre = (s: string | undefined) =>
  norm(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
const curto = (s: string, max = 160) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

export function rotuloValor(c: Pick<Campo, 'valores'>, v: string): string {
  const t = norm(v);
  if (c.valores) return c.valores[t] ?? (t || 'vazio');
  return t ? curto(t) : 'vazio';
}

export function relatorioDivergencias(registros: RegistroParaRelatorio[]): RelatorioDivergencias {
  const linhas = new Map<string, LinhaDivergencia & { _trocas: Map<string, Troca> }>();
  const linha = (c: Campo) => {
    let l = linhas.get(c.chave);
    if (!l) linhas.set(c.chave, (l = { chave: c.chave, grupo: c.grupo, rotulo: c.rotulo, examinadas: 0, corrigidas: 0, trocas: [], exemplos: [], _trocas: new Map() }));
    return l;
  };
  const contar = (c: Campo, ia: string, atual: string, conferido: boolean, ex: Omit<ExemploDivergencia, 'de' | 'para'>) => {
    const mudou = c.valores ? norm(ia) !== norm(atual) : normLivre(ia) !== normLivre(atual);
    if (!mudou && !conferido) return;
    const l = linha(c);
    l.examinadas++;
    if (!mudou) return;
    l.corrigidas++;
    const de = rotuloValor(c, ia);
    const para = rotuloValor(c, atual);
    const k = `${de}\u0000${para}`;
    const t = l._trocas.get(k) ?? { de, para, n: 0 };
    t.n++;
    l._trocas.set(k, t);
    if (l.exemplos.length < MAX_EXEMPLOS) l.exemplos.push({ ...ex, de, para });
  };

  let questoes = 0;
  let prejudiciais = 0;
  let discordou = 0;
  let minutas = 0;
  for (const { casoId, processo, dados: r } of registros) {
    const conf = r.conferidos ?? {};
    if (r.prejudicial) prejudiciais++;
    if (r.decisaoPrejudicial === 'discordo') discordou++;
    if (norm(r.minutaEditada)) minutas++;

    for (const c of CAMPOS_DADOS) {
      // preenchido antes do envio, sem IA: não mede o acerto dela
      if ((r.informados as string[] | undefined)?.includes(c.k)) continue;
      const just = c.k === 'decisao' ? r.ia.dados.decisaoJustificativa : undefined;
      contar(c, r.ia.dados[c.k], r.dados[c.k], Boolean(conf.dados), { casoId, processo, ...(just ? { justificativaIa: curto(norm(just), 400) } : {}) });
    }

    const iaQ = new Map(r.ia.questoes.map((q) => [q.numero, q]));
    const iaR = new Map((r.ia.requisitos ?? []).map((x) => [x.numero, x]));
    const atualR = new Map((r.requisitos ?? []).map((x) => [x.numero, x]));
    for (const q of r.questoes) {
      const qIa = iaQ.get(q.numero);
      if (!qIa) continue; // questão criada pela pessoa: não há sugestão da IA para comparar
      questoes++;
      const base = { casoId, processo, questao: `${q.numero}. ${curto(norm(q.titulo), 80)}` };
      for (const c of CAMPOS_TRIAGEM) {
        const just = c.k === 'tema' ? qIa.temaJustificativa : undefined;
        contar(c, qIa[c.k], q[c.k], Boolean(conf[`q${q.numero}.tema`]), { ...base, ...(just ? { justificativaIa: curto(norm(just), 400) } : {}) });
      }
      const ia = iaR.get(q.numero);
      const atual = atualR.get(q.numero);
      if (!ia || !atual) continue;
      for (const c of CAMPOS_REQ) {
        const just = ia[`${c.k}Justificativa` as keyof Requisitos];
        contar(c, ia[c.k], atual[c.k], Boolean(conf[`q${q.numero}.${c.conclusao}`]), { ...base, ...(just ? { justificativaIa: curto(norm(just), 400) } : {}) });
      }
    }
  }

  const lista = [...linhas.values()]
    .map(({ _trocas, ...l }) => ({ ...l, trocas: [..._trocas.values()].sort((a, b) => b.n - a.n) }))
    .sort((a, b) => taxa(b) - taxa(a) || b.corrigidas - a.corrigidas || a.chave.localeCompare(b.chave));

  return { registros: registros.length, questoes, prejudiciais, discordouDaPrejudicial: discordou, minutasEditadas: minutas, linhas: lista, sugestoes: sugestoes(lista, prejudiciais, discordou) };
}

export const taxa = (l: Pick<LinhaDivergencia, 'examinadas' | 'corrigidas'>) => (l.examinadas ? l.corrigidas / l.examinadas : 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Pontos de atenção para a revisão dos prompts: só com amostra mínima e correção relevante. */
export function sugestoes(linhas: LinhaDivergencia[], prejudiciais = 0, discordou = 0, minimo = 3, limiar = 0.2): string[] {
  const out = linhas
    .filter((l) => l.examinadas >= minimo && taxa(l) >= limiar)
    .map((l) => {
      const t = l.trocas[0];
      const principal = t ? ` A correção mais comum foi de "${t.de}" para "${t.para}" (${t.n} ${t.n === 1 ? 'vez' : 'vezes'}).` : '';
      return `${PEDIDO_DO_GRUPO[l.grupo]}, "${l.rotulo}": a equipe corrigiu ${l.corrigidas} de ${l.examinadas} (${pct(taxa(l))}).${principal} Vale rever o trecho do prompt sobre este ponto.`;
    });
  if (prejudiciais >= minimo && discordou / prejudiciais >= limiar)
    out.push(`Questão prejudicial: a equipe discordou em ${discordou} de ${prejudiciais} (${pct(discordou / prejudiciais)}). Vale rever os critérios de tema e de decisão recorrida nos pedidos 1 e 2.`);
  return out;
}

/** Texto simples do relatório, para copiar e colar. */
export function relatorioEmTexto(r: RelatorioDivergencias, titulo = 'Relatório de divergências (IA × conferência da equipe)'): string {
  const l: string[] = [titulo, '', `Exames: ${r.registros}; questões: ${r.questoes}; prejudiciais sugeridas: ${r.prejudiciais} (discordância em ${r.discordouDaPrejudicial}); minutas editadas: ${r.minutasEditadas}.`, ''];
  if (r.sugestoes.length) l.push('Pontos de atenção para os prompts:', ...r.sugestoes.map((s) => `- ${s}`), '');
  l.push('Conclusões (corrigidas / examinadas):');
  for (const x of r.linhas) {
    l.push(`- ${PEDIDO_DO_GRUPO[x.grupo]} — ${x.rotulo}: ${x.corrigidas}/${x.examinadas} (${pct(taxa(x))})`);
    for (const t of x.trocas.slice(0, 3)) l.push(`    "${t.de}" → "${t.para}": ${t.n}`);
  }
  return l.join('\n');
}
