import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Medição do consumo feito com a chave geral numa requisição. As chamadas ao modelo (chamarModelo) informam o custo
 * de cada resposta; separa o que foi feito com uma das chaves gerais da requisição do que usou a chave do próprio usuário.
 */
interface Medicao {
  chaves: Set<string>;
  usd: number;
  /** Gasto com chaves dos próprios usuários (só para o painel do administrador; não conta nos limites). */
  usdProprio: number;
}
const medicao = new AsyncLocalStorage<Medicao>();

export function registrarConsumo(apiKey: string, usd: number) {
  const m = medicao.getStore();
  if (!m || !Number.isFinite(usd) || usd <= 0) return;
  if (m.chaves.has(apiKey)) m.usd += usd;
  else m.usdProprio += usd;
}

/** Se a chave é uma das chaves gerais da requisição em curso. */
export const usaChaveGeral = (apiKey: string) => Boolean(medicao.getStore()?.chaves.has(apiKey));

/** Executa `fn` medindo o consumo das `chaves`; devolve o resultado e o total medido (também se `fn` falhar). */
export async function medir<T>(chaves: string[], fn: () => Promise<T>): Promise<{ resultado?: T; erro?: unknown; usd: number; usdProprio: number }> {
  const m: Medicao = { chaves: new Set(chaves), usd: 0, usdProprio: 0 };
  try {
    const resultado = await medicao.run(m, fn);
    return { resultado, usd: m.usd, usdProprio: m.usdProprio };
  } catch (erro) {
    return { erro, usd: m.usd, usdProprio: m.usdProprio };
  }
}
