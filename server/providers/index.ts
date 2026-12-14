import type { Provedor } from '../../shared/schema';
import { gemini } from './gemini';
import { gpt } from './gpt';
import type { Provedorlike } from './types';

/** Gemini e GPT pela API REST. O Claude usa o SDK oficial, com pesquisa e envio em lote (claudeAgente.ts). */
export const PROVEDORES_IMPL: Record<Exclude<Provedor, 'claude'>, Provedorlike> = { gemini, gpt };
