import type { Provedor } from '../shared/schema';

export const PORT = Number(process.env.PORT) || 8080;
export const IS_PROD = process.env.NODE_ENV === 'production';

/**
 * Extensões do Chrome que podem abrir o sistema no painel lateral (frame-ancestors).
 * O ID padrão é o da extensão em extensao-chrome/ (fixado pela chave do manifest).
 * Publicada na Chrome Web Store, a extensão ganha outro ID: informe-o em EXTENSAO_CHROME_IDS.
 */
export const EXTENSAO_CHROME_IDS = (process.env.EXTENSAO_CHROME_IDS || 'abcgfjjfopdbldinmjmaogemajfifkpf')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => /^[a-p]{32}$/.test(s));

/** Envio em lote no Claude (Message Batches, metade do preço) quando o pedido não diz nada; CLAUDE_LOTE=0 desliga. */
export const LOTE_PADRAO = process.env.CLAUDE_LOTE !== '0';

/** Teto de requisições de análise por IP/janela. */
export const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 15;
export const RATE_LIMIT_WINDOW_MIN = Number(process.env.RATE_LIMIT_WINDOW_MIN) || 15;

/** Timeout de uma chamada ao provedor (ms); o agente faz duas chamadas, com pesquisa. Cloud Run: --timeout bem maior que isto. */
export const PROVIDER_TIMEOUT_MS = Number(process.env.PROVIDER_TIMEOUT_MS) || 900_000;

/** Modelo fixo por fornecedor, se definido no ambiente (GEMINI_MODEL etc.); sem ele, vale o nível escolhido na tela. */
export const MODELO_FIXO: Partial<Record<Provedor, string>> = {
  gemini: process.env.GEMINI_MODEL || undefined,
  claude: process.env.ANTHROPIC_MODEL || undefined,
  gpt: process.env.OPENAI_MODEL || undefined,
};

const ENV_KEYS: Record<Provedor, string | undefined> = {
  gemini: process.env.GEMINI_API_KEY,
  claude: process.env.ANTHROPIC_API_KEY,
  gpt: process.env.OPENAI_API_KEY,
};

/** Chaves de API guardadas no servidor (usadas apenas por usuários autenticados). */
export function chaveDoServidor(p: Provedor): string | undefined {
  return ENV_KEYS[p] || undefined;
}

export function provedoresComChaveNoServidor(): Provedor[] {
  return (['gemini', 'claude', 'gpt'] as const).filter((p) => Boolean(chaveDoServidor(p)));
}
