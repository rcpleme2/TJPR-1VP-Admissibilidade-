import type { Provedor } from '../../shared/schema';

/**
 * Parte da mensagem ao modelo. `cache`: fim do trecho comum a todos os pedidos do exame (as peças); no Claude vira
 * um ponto de cache explícito. Nos demais provedores o cache é automático pelo início idêntico da mensagem.
 */
export type ParteEntrada =
  | { kind: 'text'; text: string; cache?: boolean }
  | { kind: 'pdf'; name: string; base64: string; cache?: boolean };

export interface EntradaProvedor {
  apiKey: string;
  model: string;
  system: string;
  partes: ParteEntrada[];
  /** Sem schema: o modelo devolve JSON livre, validado depois no servidor (agente v2). */
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
  /** Recebe o uso informado pelo provedor (tokens), para o cálculo do custo. */
  aoUsar?: (u: { entrada: number; saida: number; cacheLido: number }) => void;
}

export interface Provedorlike {
  id: Provedor;
  /** Retorna o JSON (texto) devolvido pelo modelo. */
  executar(entrada: EntradaProvedor): Promise<string>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
