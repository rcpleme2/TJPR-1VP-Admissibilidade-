/**
 * Conferência dos trechos que a IA diz ter copiado das peças. É só um aviso: nada é descartado nem muda de valor.
 *
 * O texto extraído de PDF tem quebras, hífens e espaços fora do lugar. Por isso a comparação ignora tudo o que não é letra
 * ou número e mede quanto do trecho aparece nas peças, em pedaços curtos, em vez de exigir a cópia exata.
 */
import { lerFundamentos, type PecaCitada, type ResultadoAssistente } from './assistente';

const TAMANHO = 14;
const PASSO = 5;
/** Parcela mínima dos pedaços encontrados em cada parte do trecho. A folga cobre só falhas pontuais de leitura do PDF. */
const MINIMO = 0.85;

export const soLetras = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** O trecho está nas peças? null = curto demais para dizer. `pecas` já normalizadas por soLetras. */
export function trechoAchado(trecho: string, pecas: string[]): boolean | null {
  const curto = soLetras(trecho);
  // curto demais para conferir por pedaços: se nem existe igual em alguma peça, não está comprovado
  if (curto.length < 30) return curto && !pecas.some((p) => p.includes(curto)) ? false : null;
  // cortes indicados pela IA ("[...]"): cada parte tem de estar na peça
  const partes = trecho.split(/[[(]\s*(?:\.{3}|…)\s*[\])]|\.{3}|…/).map(soLetras).filter((x) => x.length >= TAMANHO);
  return (partes.length ? partes : [soLetras(trecho)]).every((t) => parteAchada(t, pecas));
}

function parteAchada(t: string, pecas: string[]): boolean {
  let total = 0;
  let achados = 0;
  for (let i = 0; i + TAMANHO <= t.length; i += PASSO) {
    total++;
    const p = t.slice(i, i + TAMANHO);
    if (pecas.some((x) => x.includes(p))) achados++;
  }
  return achados / total >= MINIMO;
}

/** Todos os trechos do exame, por chave: "dados.decisao", "q1.argumento", "q1.fatos", "q1.fatosRecurso", "v1.fatos" (verificador), "r1.fatos" (revisão contrária). */
export function trechosDoExame(r: Pick<ResultadoAssistente, 'ia' | 'verificacao' | 'revisao' | 'informados'>): Array<[string, string]> {
  // nos exames novos, os dados saem do próprio texto das peças: não há trecho da IA a conferir
  const out: Array<[string, string]> = r.informados?.includes('decisao') ? [] : [['dados.decisao', r.ia.dados.decisaoTrecho]];
  const campos = (numero: string, x: Record<string, string>) => {
    for (const [k, v] of Object.entries(x)) if (k.endsWith('Trecho')) out.push([`q${numero}.${k.slice(0, -'Trecho'.length)}`, v]);
  };
  for (const q of r.ia.questoes) campos(q.numero, q);
  for (const x of r.ia.requisitos ?? []) {
    campos(x.numero, x);
    lerFundamentos(x.fundamentosTabela ?? '').forEach((f, i) => out.push([`q${x.numero}.fundamento${i + 1}`, f.acordaoTrecho], [`q${x.numero}.ataque${i + 1}`, f.recursoTrecho]));
  }
  for (const i of r.verificacao?.itens ?? []) out.push([`v${i.numero}.${i.conclusao}`, i.trecho]);
  for (const i of r.revisao?.itens ?? []) out.push([`r${i.numero}.${i.conclusao}`, i.trecho]);
  return out.filter(([, v]) => v?.trim());
}

/** Chaves dos trechos que não aparecem nas peças. */
export function trechosNaoAchados(r: Pick<ResultadoAssistente, 'ia' | 'verificacao' | 'revisao' | 'informados'>, textos: string[]): string[] {
  const pecas = textos.map(soLetras);
  return trechosDoExame(r)
    .filter(([, v]) => trechoAchado(v, pecas) === false)
    .map(([k]) => k);
}

/**
 * Onde a busca aparece no texto, como [início, fim). Ignora acentos, caixa, pontuação e quebras de linha. Se um trecho
 * longo não estiver inteiro (cortes, falha de leitura), devolve o primeiro pedaço dele que estiver.
 */
export function localizarNoTexto(texto: string, busca: string): Array<[number, number]> {
  return localizar(indexar(texto), busca);
}

interface TextoIndexado {
  texto: string;
  limpo: string;
  posicao: number[];
}
function indexar(texto: string): TextoIndexado {
  let limpo = '';
  const posicao: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const c = soLetras(texto[i]);
    for (const x of c) {
      limpo += x;
      posicao.push(i);
    }
  }
  return { texto, limpo, posicao };
}

function localizar({ texto, limpo, posicao }: TextoIndexado, busca: string): Array<[number, number]> {
  const alvo = soLetras(busca);
  if (alvo.length < 2) return [];
  const palavra = !/\s/.test(busca.trim());
  const achar = (t: string, todos: boolean) => {
    const out: Array<[number, number]> = [];
    for (let i = limpo.indexOf(t); i >= 0; i = limpo.indexOf(t, i + t.length)) {
      const par: [number, number] = [posicao[i], posicao[i + t.length - 1] + 1];
      // uma palavra só não junta pedaços de palavras vizinhas (a quebrada com hífen no fim da linha vale)
      if (palavra && /\s/.test(texto.slice(...par).replace(/-\s*\n\s*/g, ''))) continue;
      out.push(par);
      if (!todos || out.length >= 500) break;
    }
    return out;
  };
  const inteiro = achar(alvo, true);
  if (inteiro.length || alvo.length < 40) return inteiro;
  for (let i = 0; i + 30 <= alvo.length; i += 10) {
    const p = achar(alvo.slice(i, i + 30), false);
    if (p.length) return p;
  }
  return [];
}

// --- Peça e página de cada trecho ---------------------------------------------------------------------------

/** Peças em que cada trecho deve estar, na ordem de procura; as demais vêm depois. */
const DO_RECURSO = /\.(?:argumento|objeto|omissaoRecurso|fundamentacao|fatosRecurso|divergencia|topicoRelevancia|ataque\d+)$/;
export const pecaDoTrecho = (chave: string): PecaCitada => (DO_RECURSO.test(chave) ? 'recurso_especial' : 'acordao');

/**
 * Onde está cada trecho citado: índice do documento e página (pelo marcador "[p. N]" anterior). O trecho com cortes é
 * procurado em pedaços e fica com a página que reunir mais deles. O que não for achado fica de fora.
 */
export function origensDosTrechos(r: Pick<ResultadoAssistente, 'ia' | 'verificacao' | 'revisao' | 'informados'>, pecas: Array<{ doc: number; tipo: string; texto: string }>): NonNullable<ResultadoAssistente['origens']> {
  const idx = pecas.map((p) => {
    const t = indexar(p.texto);
    const paginas = [...p.texto.matchAll(/\[p\. (\d+)\]/g)].map((m) => ({ em: m.index, n: Number(m[1]) }));
    return { ...p, limpo: t.limpo, paginaEm: (i: number) => paginas.filter((x) => x.em <= t.posicao[i]).pop()?.n };
  });
  const out: NonNullable<ResultadoAssistente['origens']> = {};
  const d = r.ia.dados;
  const todos = [...trechosDoExame(r), ['dados.decisao', d.decisaoTrecho] as [string, string], ['dados.ementa', d.ementa] as [string, string], ['dados.topicoRelevancia', d.topicoRelevanciaTrecho] as [string, string]];
  for (const [chave, trecho] of todos) {
    const alvo = soLetras(trecho ?? '');
    if (alvo.length < 20) continue;
    const principal = pecaDoTrecho(chave);
    const peso = (t: string) => (t === principal ? 0 : principal === 'acordao' && t === 'acordao_embargos' ? 1 : 2);
    const ordem = [...idx].sort((a, b) => peso(a.tipo) - peso(b.tipo));
    const inteiro = ordem.map((p) => ({ p, i: p.limpo.indexOf(alvo) })).find((x) => x.i >= 0);
    if (inteiro) {
      out[chave] = { doc: inteiro.p.doc, ...pagina(inteiro.p.paginaEm(inteiro.i)) };
      continue;
    }
    // pedaços: cada um vota na peça e na página em que aparece
    let melhor: { doc: number; pagina?: number; votos: number } | null = null;
    let total = 0;
    for (let i = 0; i + TAMANHO * 2 <= alvo.length; i += TAMANHO) total++;
    for (const p of ordem) {
      const votos = new Map<number | undefined, number>();
      let soma = 0;
      for (let i = 0; i + TAMANHO * 2 <= alvo.length; i += TAMANHO) {
        const k = p.limpo.indexOf(alvo.slice(i, i + TAMANHO * 2));
        if (k < 0) continue;
        const n = p.paginaEm(k);
        votos.set(n, (votos.get(n) ?? 0) + 1);
        soma++;
      }
      const [n] = [...votos].sort((a, b) => b[1] - a[1])[0] ?? [undefined];
      if (soma && soma / total >= MINIMO && (!melhor || soma > melhor.votos)) melhor = { doc: p.doc, votos: soma, ...pagina(n) };
    }
    if (melhor) out[chave] = { doc: melhor.doc, ...pagina(melhor.pagina) };
  }
  return out;
}
const pagina = (n?: number) => (n ? { pagina: n } : {});
