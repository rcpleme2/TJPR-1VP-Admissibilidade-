import type { Prompts } from '../../shared/assistente';
import type { Provedor } from '../types/admissibility';
import { PROVEDORES } from '../../shared/schema';
import { ETAPAS_ASSISTENTE, NIVEIS, nivelDoValor, valorNivel, type EtapaAssistente, type Nivel } from '../../shared/modelos';

/**
 * Armazenamento local (só preferências e chaves de API). Os registros dos casos ficam na nuvem. Chaves de API ficam em sessionStorage (somem ao fechar a aba)
 * a menos que o usuário peça para lembrar; nesse caso vão para localStorage.
 */

function seguro<T>(fn: () => T, padrao: T): T {
  try {
    return fn();
  } catch {
    return padrao;
  }
}

/** Quem executa um papel do agente: um motor pela API ou o Copilot (pela pasta sincronizada do OneDrive). */
export type MotorPapel = Provedor | 'copilot';

export interface ConfigMotor {
  /** Motor cuja chave e nível estão sendo configurados na tela (e o padrão dos papéis em configurações antigas). */
  provider: Provedor;
  /** Quem faz cada papel do agente: podem ser diferentes (ex.: Copilot como analista e Claude como verificador). */
  papeis: { analista: MotorPapel; verificador: MotorPapel | 'nenhum' };
  model: Record<Provedor, string>;
  /** Nível por etapa do assistente; vazio = o nível geral do motor. */
  etapas: Record<EtapaAssistente, Nivel | ''>;
  lembrarChaves: boolean;
  usarChaveDoServidor: boolean;
  /** Claude: envio em lote (metade do preço dos tokens; a resposta pode demorar alguns minutos). */
  loteClaude: boolean;
  /** Versão dos padrões já aplicada a esta configuração (ver `comPadraoNovo`). */
  padroes: number;
  /** Última lista de modelos consultada em cada provedor. */
  modelosDisponiveis: Record<Provedor, Array<{ id: string; nome: string }>>;
  /** Modelo de cada nível para a chave, na última consulta. */
  niveis?: Partial<Record<Provedor, Record<Nivel, { id: string; origem: 'lista' | 'reserva' }>>>;
}

export const CONFIG_PADRAO: ConfigMotor = {
  // o agente pesquisa nas fontes oficiais só com o Claude, e a especificação pede o modelo mais capaz
  provider: 'claude',
  papeis: { analista: 'claude', verificador: 'claude' },
  model: { gemini: valorNivel('intermediario'), claude: valorNivel('complexo'), gpt: valorNivel('intermediario') },
  etapas: { triagem: '', requisitos: '', revisao: '' },
  lembrarChaves: false,
  // havendo chave geral, ela é usada por padrão (a própria chave é opcional)
  usarChaveDoServidor: true,
  loteClaude: true,
  padroes: 2,
  modelosDisponiveis: { gemini: [], claude: [], gpt: [] },
};

const K_CONFIG = 'tjpr1vp:motor';
const K_KEYS = 'tjpr1vp:chaves';

const ehMotor = (x: unknown): x is MotorPapel => x === 'copilot' || (PROVEDORES as readonly unknown[]).includes(x);
function papeisValidos(p: any, padrao: Provedor): ConfigMotor['papeis'] {
  return { analista: ehMotor(p?.analista) ? p.analista : padrao, verificador: ehMotor(p?.verificador) || p?.verificador === 'nenhum' ? p.verificador : padrao };
}

function etapasValidas(e: any, padrao: ConfigMotor['etapas']): ConfigMotor['etapas'] {
  return Object.fromEntries(ETAPAS_ASSISTENTE.map((k) => [k, e?.[k] === '' || (NIVEIS as readonly unknown[]).includes(e?.[k]) ? e[k] : padrao[k]])) as ConfigMotor['etapas'];
}

/**
 * Padrão 2: no Gemini, o nível mínimo sugerido passou a ser o intermediário (Flash) em todas as etapas. O básico (Flash-Lite)
 * errou demais na revisão contrária. Troca uma única vez quem estava no básico; depois disso, vale o que a pessoa escolher.
 */
export function comPadraoNovo(c: ConfigMotor, padroes: unknown): ConfigMotor {
  if (typeof padroes === 'number' && padroes >= 2) return { ...c, padroes };
  const usaGemini = c.papeis.analista === 'gemini' || c.papeis.verificador === 'gemini';
  return {
    ...c,
    padroes: 2,
    model: { ...c.model, gemini: nivelDoValor(c.model.gemini) === 'basico' ? valorNivel('intermediario') : c.model.gemini },
    etapas: usaGemini ? (Object.fromEntries(ETAPAS_ASSISTENTE.map((e) => [e, c.etapas[e] === 'basico' ? '' : c.etapas[e]])) as ConfigMotor['etapas']) : c.etapas,
  };
}

/** Aplica as preferências guardadas na conta (as mesmas no site e na extensão) sobre a configuração local. */
export function comPreferencias(c: ConfigMotor, p: Record<string, any>): ConfigMotor {
  const prov = (PROVEDORES as readonly string[]).includes(p.provider) ? (p.provider as Provedor) : c.provider;
  return comPadraoNovo({
    ...c,
    provider: prov,
    papeis: p.papeis ? papeisValidos(p.papeis, prov) : c.papeis,
    model: Object.fromEntries(PROVEDORES.map((x) => [x, nivelDoValor(p.model?.[x]) ? p.model[x] : c.model[x]])) as Record<Provedor, string>,
    etapas: etapasValidas(p.etapas, c.etapas),
    usarChaveDoServidor: typeof p.usarChaveDoServidor === 'boolean' ? p.usarChaveDoServidor : c.usarChaveDoServidor,
    lembrarChaves: typeof p.lembrarChaves === 'boolean' ? p.lembrarChaves : c.lembrarChaves,
    loteClaude: typeof p.loteClaude === 'boolean' ? p.loteClaude : c.loteClaude,
  }, p.padroes);
}

/** O que vai para a conta: nada de chaves nem listas de modelos. */
export const preferenciasDe = (c: ConfigMotor, instrucoes: string) => ({
  provider: c.provider,
  papeis: c.papeis,
  model: c.model,
  etapas: c.etapas,
  usarChaveDoServidor: c.usarChaveDoServidor,
  lembrarChaves: c.lembrarChaves,
  loteClaude: c.loteClaude,
  padroes: c.padroes,
  instrucoes,
});

export const lerConfig = (): ConfigMotor =>
  seguro(() => {
    const salvo = JSON.parse(localStorage.getItem(K_CONFIG) ?? '{}');
    return comPadraoNovo({
      ...CONFIG_PADRAO,
      ...salvo,
      papeis: papeisValidos(salvo.papeis, salvo.provider ?? CONFIG_PADRAO.provider),
      // escolhas antigas (nome de modelo solto) passam para o nível intermediário
      model: Object.fromEntries(
        PROVEDORES.map((p) => [p, nivelDoValor(salvo.model?.[p]) ? salvo.model[p] : CONFIG_PADRAO.model[p]]),
      ) as Record<Provedor, string>,
      modelosDisponiveis: { ...CONFIG_PADRAO.modelosDisponiveis, ...salvo.modelosDisponiveis },
      etapas: etapasValidas(salvo.etapas, CONFIG_PADRAO.etapas),
    }, salvo.padroes);
  }, CONFIG_PADRAO);

const K_INSTRUCOES = 'tjpr1vp:instrucoes';

/** Instruções personalizadas da análise (vazio = usar as do sistema). */
export const lerInstrucoes = (): string => seguro(() => localStorage.getItem(K_INSTRUCOES) ?? '', '');
export const salvarInstrucoes = (t: string) =>
  seguro(() => (t.trim() ? localStorage.setItem(K_INSTRUCOES, t) : localStorage.removeItem(K_INSTRUCOES)), undefined);
export const salvarConfig = (c: ConfigMotor) => seguro(() => localStorage.setItem(K_CONFIG, JSON.stringify(c)), undefined);

type Chaves = Partial<Record<Provedor, string>>;

export function lerChaves(): Chaves {
  const doStore = (s: Storage) => seguro(() => JSON.parse(s.getItem(K_KEYS) ?? '{}') as Chaves, {});
  return { ...doStore(localStorage), ...doStore(sessionStorage) };
}

export function salvarChaves(chaves: Chaves, lembrar: boolean) {
  seguro(() => {
    localStorage.removeItem(K_KEYS);
    sessionStorage.removeItem(K_KEYS);
    (lembrar ? localStorage : sessionStorage).setItem(K_KEYS, JSON.stringify(chaves));
  }, undefined);
}

/** Esquece configurações e chaves de API guardadas neste navegador. */
export function apagarDadosLocais() {
  seguro(() => {
    [K_KEYS, K_CONFIG].forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem(K_KEYS);
  }, undefined);
}

/** Ao entrar outra conta neste navegador: apaga chaves, preferências, instruções e prompts da anterior. */
export function apagarDadosDaConta() {
  apagarDadosLocais();
  seguro(() => [K_INSTRUCOES, K_PROMPTS].forEach((k) => localStorage.removeItem(k)), undefined);
}

export const PROVEDORES_UI = PROVEDORES;

// Prompts do assistente: só o que a pessoa alterou (o resto vem do padrão do sistema).
const K_PROMPTS = 'tjpr1vp-prompts-assistente';
export const lerPrompts = (): Partial<Prompts> =>
  seguro(() => {
    const p = JSON.parse(localStorage.getItem(K_PROMPTS) ?? '{}');
    if (!p || typeof p !== 'object') return {};
    // o prompt dos dados do processo não existe mais (são lidos das peças, sem IA)
    const { dados: _d, ...resto } = p as Partial<Prompts> & { dados?: string };
    return resto;
  }, {});
export const salvarPrompts = (p: Partial<Prompts>) => seguro(() => localStorage.setItem(K_PROMPTS, JSON.stringify(p)), undefined);
