/**
 * Custo das análises: tabela de preços (US$ por milhão de tokens), estimativa antes de analisar e custo efetivo a partir
 * do uso que a API devolve em cada resposta (tokens de entrada e saída, cache e pesquisas). A API de mensagens informa o
 * uso, não o valor em dólares: o valor é calculado com esta tabela. Confira os preços vigentes na página de cada
 * fornecedor; os do Claude foram conferidos em 22/12/2026 (platform.claude.com, Pricing), os do Gemini vêm de pesquisa em 17/11/2026, e os do GPT não estão
 * cadastrados (o custo aparece só em tokens).
 */

export interface Preco {
  entrada: number;
  saida: number;
  /** Leitura de cache, em fração do preço de entrada (padrão 0,1). */
  fatorCacheLeitura?: number;
  /** Faixa de preço para prompts longos (ex.: Haiku 5.5 acima de 100 mil tokens). */
  acimaDe?: { tokens: number; entrada: number; saida: number };
}

const PRECOS: Array<[RegExp, Preco]> = [
  [/^claude-haiku-5-5/, { entrada: 0.1, saida: 0.5, acimaDe: { tokens: 100_000, entrada: 0.5, saida: 2.5 } }],
  [/^claude-sonnet-5-[56]\b/, { entrada: 2, saida: 10, fatorCacheLeitura: 0.05 }],
  [/^claude-opus-5-[56]\b/, { entrada: 4, saida: 20, fatorCacheLeitura: 0.05 }],
  [/^claude-sonnet-5\b/, { entrada: 2, saida: 10 }],
  [/^claude-opus-5\b/, { entrada: 5, saida: 25 }],
  [/^claude-haiku-4-5/, { entrada: 1, saida: 5 }],
  [/^gemini-[\d.]+-flash-lite/, { entrada: 0.3, saida: 2.5 }],
  [/^gemini-[\d.]+-flash/, { entrada: 0.75, saida: 3.75 }],
  [/^gemini-[\d.]+-pro/, { entrada: 2, saida: 10 }],
];

/** O nome é exatamente o de um modelo com preço (com data, versão ou "preview"), e não só começa como um. */
export function precoExato(modelo: string): boolean {
  return PRECOS.some(([re]) => new RegExp(`${re.source.replace(/\\b$/, '')}(?:-(?:\\d{8}|\\d{3}|latest|preview(?:-\\d{2}-\\d{2,4})?))?$`).test(modelo));
}

/** Uma busca na web (web_search da Anthropic). Ajuste se o preço mudar. */
export const PRECO_BUSCA_USD = 0.01;
/** Leitura de cache: 0,1 × entrada, salvo indicação na tabela; gravação de cache (5 min): 1,25 × entrada. */
const FATOR_CACHE_LEITURA = 0.1;
const FATOR_CACHE_GRAVACAO = 1.25;

export function precoDe(modelo: string): Preco | null {
  return PRECOS.find(([re]) => re.test(modelo))?.[1] ?? null;
}

/** Uso de uma chamada ao modelo, como a API informa (somado entre as continuações da pesquisa). */
export interface Uso {
  entrada: number;
  saida: number;
  cacheGravado: number;
  cacheLido: number;
  buscas: number;
  paginas: number;
}

export const USO_ZERO: Uso = { entrada: 0, saida: 0, cacheGravado: 0, cacheLido: 0, buscas: 0, paginas: 0 };
export const somarUso = (a: Uso, b: Partial<Uso>): Uso => ({
  entrada: a.entrada + (b.entrada ?? 0),
  saida: a.saida + (b.saida ?? 0),
  cacheGravado: a.cacheGravado + (b.cacheGravado ?? 0),
  cacheLido: a.cacheLido + (b.cacheLido ?? 0),
  buscas: a.buscas + (b.buscas ?? 0),
  paginas: a.paginas + (b.paginas ?? 0),
});

/** Desconto do envio em lote (Message Batches da Anthropic): metade do preço dos tokens; as buscas na web não mudam. */
export const FATOR_LOTE = 0.5;

/** Custo em US$ de um uso; null se o modelo não tem preço cadastrado. `lote`: tokens com o desconto do envio em lote. */
export function custoUsd(modelo: string, u: Uso, maiorPrompt = 0, lote = false): number | null {
  const p = precoDe(modelo);
  if (!p) return null;
  const faixa = p.acimaDe && maiorPrompt > p.acimaDe.tokens ? p.acimaDe : p;
  const m = 1_000_000;
  const tokens =
    (u.entrada * faixa.entrada) / m +
    (u.cacheGravado * faixa.entrada * FATOR_CACHE_GRAVACAO) / m +
    (u.cacheLido * faixa.entrada * (p.fatorCacheLeitura ?? FATOR_CACHE_LEITURA)) / m +
    (u.saida * faixa.saida) / m;
  return tokens * (lote ? FATOR_LOTE : 1) + u.buscas * PRECO_BUSCA_USD;
}

/**
 * Custo para controle de limites: o preço cadastrado ou, sem ele (ex.: GPT), um preço de referência alto
 * (US$ 5 / 25 por milhão de tokens), para que o consumo nunca seja subestimado.
 */
export function custoParaLimite(modelo: string, u: Uso, maiorPrompt = 0): number {
  const c = custoUsd(modelo, u, maiorPrompt);
  if (c !== null) return c;
  const m = 1_000_000;
  return ((u.entrada + u.cacheGravado * FATOR_CACHE_GRAVACAO + u.cacheLido * FATOR_CACHE_LEITURA) * 5) / m + (u.saida * 25) / m + u.buscas * PRECO_BUSCA_USD;
}

/** Tokens aproximados de um texto em português (cerca de 3,5 caracteres por token) e de uma página de PDF enviada como imagem. */
export const tokensDeTexto = (caracteres: number) => Math.ceil(caracteres / 3.5);
export const TOKENS_POR_PAGINA_PDF = 1600;

export interface Estimativa {
  minimo: number;
  maximo: number;
  tokensDocumentos: number;
}

/**
 * Estimativa de um exame (analista + verificador dos autos + verificador da web), antes de analisar.
 * Parte do tamanho das peças e dos limites de pesquisa do sistema; o custo real depende de quanto o modelo pesquisa.
 */
/** Estimativa do exame; `partes` limita ao papel feito por este modelo (quando analista e verificador são motores diferentes). */
export function estimarCusto(modelo: string, tokensDocumentos: number, pesquisa: boolean, partes: { analista?: boolean; verificador?: boolean } = { analista: true, verificador: true }): Estimativa | null {
  const p = precoDe(modelo);
  if (!p) return null;
  const sistema = 9_000; // prompt do agente + schema (em cache a partir da 2ª chamada do dia)
  const cenario = (paginasLidas: number, buscas: number, continuacoes: number, saidaAnalista: number): number => {
    const pesquisaTokens = pesquisa ? paginasLidas * 4_000 + buscas * 1_500 : 0;
    const analista: Uso = {
      ...USO_ZERO,
      entrada: tokensDocumentos + pesquisaTokens,
      cacheGravado: sistema,
      cacheLido: continuacoes * (tokensDocumentos + sistema),
      saida: saidaAnalista,
      buscas: pesquisa ? buscas : 0,
    };
    const verifAutos: Uso = { ...USO_ZERO, entrada: tokensDocumentos + 6_000, cacheLido: sistema, saida: 4_000 };
    const verifWeb: Uso = pesquisa ? { ...USO_ZERO, entrada: 6_000 + paginasLidas * 0.6 * 4_000, cacheLido: sistema, saida: 3_000, buscas: 2 } : USO_ZERO;
    return [...(partes.analista ? [analista] : []), ...(partes.verificador ? [verifAutos, verifWeb] : [])].reduce((t, u) => t + (custoUsd(modelo, u, tokensDocumentos + pesquisaTokens) ?? 0), 0);
  };
  return { minimo: cenario(4, 3, 0, 10_000), maximo: cenario(15, 10, 2, 24_000), tokensDocumentos };
}

/**
 * Custo previsto de um processo no lote por pasta: os dois pedidos (triagem e requisitos), em lote, sem contar
 * o cache nem a verificação. null se faltar o preço de algum modelo.
 */
export function custoPrevistoLote(tokensPecas: number, modelos: Record<'triagem' | 'requisitos', string | undefined>): number | null {
  const entrada = tokensPecas + 8_000;
  let total = 0;
  for (const m of [modelos.triagem, modelos.requisitos]) {
    const c = m ? custoUsd(m, { ...USO_ZERO, entrada, saida: 5_000 }, entrada, true) : null;
    if (c === null) return null;
    total += c;
  }
  return total;
}

export const formatarUsd = (v: number) => `US$ ${v < 0.1 ? v.toFixed(3).replace('.', ',') : v.toFixed(2).replace('.', ',')}`;
