/**
 * Andamento de um exame em que ao menos um papel é do Copilot. Cada chamada de `avancar` faz o que for possível agora
 * (uma etapa pela API, gravar um pedido na pasta, ou ler e validar uma resposta) e devolve o exame atualizado, que o
 * chamador guarda no IndexedDB. A conferência periódica chama `avancar` de novo até o exame ficar pronto.
 */
import type { Analise } from '../../shared/agente';
import type { Provedor } from '../types/admissibility';
import { etapasAgente } from './api';
import type { ExameCopilot, PastaCopilot } from './filaCopilot';

export interface ContextoFila {
  pasta: PastaCopilot | null;
  /** Chave de API do usuário para o motor (undefined = usar a do servidor). */
  chave: (p: Provedor) => string | undefined;
  onStage: (m: string) => void;
}

const MAX_TENTATIVAS = 3;
const MOTOR_COPILOT = { provedor: 'copilot', modelo: 'Copilot Studio' };

const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export class SemAcessoPasta extends Error {}

async function passoCopilot(e: ExameCopilot, papel: 'analista' | 'verificador', ctx: ContextoFila): Promise<ExameCopilot> {
  if (!ctx.pasta) throw new SemAcessoPasta('Escolha a pasta do OneDrive nas configurações.');
  if (!(await ctx.pasta.permitido())) throw new SemAcessoPasta('O Chrome precisa de nova permissão para a pasta do OneDrive.');

  if (!e.aguardando) {
    const pac = await etapasAgente.pacote(papel, e.id, e.pedido, papel === 'verificador' ? e.analise : undefined);
    await ctx.pasta.gravar(`${e.id}-${papel}.md`, pac.markdown);
    return {
      ...e,
      pedidoMd: pac.markdown,
      aguardando: `${e.id}-${papel}.json`,
      tentativa: 1,
      tamanhoVisto: undefined,
      desde: Date.now(),
      avisos: [...(e.avisos ?? []), ...pac.securityWarnings],
      alertas: [...(e.alertas ?? []), ...pac.avisos],
      mensagem: `${papel === 'analista' ? 'Analista' : 'Verificador'} (Copilot): pedido gravado às ${hora(Date.now())}, aguardando a resposta na pasta.`,
    };
  }

  const texto = await ctx.pasta.ler(e.aguardando);
  if (texto === null) return { ...e, mensagem: `${papel === 'analista' ? 'Analista' : 'Verificador'} (Copilot): aguardando a resposta desde ${hora(e.desde ?? Date.now())}.` };
  // o OneDrive pode estar baixando o arquivo: só lê quando o tamanho se repete entre duas conferências
  if (e.tamanhoVisto !== texto.length) return { ...e, tamanhoVisto: texto.length, mensagem: 'Resposta do Copilot chegando na pasta…' };

  // o fluxo pode avisar a falha do agente gravando {"erro": "..."} no lugar da resposta
  const falha = erroDoFluxo(texto);
  if (falha) return { ...e, etapa: 'erro', aguardando: undefined, mensagem: `O fluxo do Copilot informou uma falha (${papel}): ${falha}` };

  const v = await etapasAgente.validar(papel, e.id, texto, e.tentativa, e.pedidoMd);
  if (v.ok) {
    const proxima = papel === 'analista' ? 'verificador' : 'consolidacao';
    return {
      ...e,
      ...(papel === 'analista' ? { analise: v.dados } : { verificacao: v.dados }),
      motores: { ...e.motores, [papel]: MOTOR_COPILOT },
      etapa: proxima,
      aguardando: undefined,
      pedidoMd: undefined,
      tamanhoVisto: undefined,
      mensagem: `Resposta do Copilot recebida (${papel}).`,
    };
  }
  if (e.tentativa < MAX_TENTATIVAS && v.correcao) {
    const nome = `${e.id}-${papel}-correcao${e.tentativa}`;
    await ctx.pasta.gravar(`${nome}.md`, v.correcao);
    return { ...e, aguardando: `${nome}.json`, tentativa: e.tentativa + 1, tamanhoVisto: undefined, desde: Date.now(), mensagem: `Resposta do Copilot fora do formato; pedido de correção gravado (${e.tentativa}/${MAX_TENTATIVAS - 1}).` };
  }
  return { ...e, etapa: 'erro', mensagem: `A resposta do Copilot (${papel}) não seguiu o formato pedido: ${v.erro.slice(0, 300)}` };
}

/** {"erro": "..."} gravado pelo fluxo quando o agente falha. */
export function erroDoFluxo(texto: string): string | null {
  try {
    const j = JSON.parse(texto.trim());
    return j && typeof j === 'object' && typeof j.erro === 'string' && Object.keys(j).length <= 2 ? j.erro.slice(0, 400) || 'sem detalhe' : null;
  } catch {
    return null;
  }
}

const semVerificacao = (a: unknown) => {
  const x = a as Analise;
  return Boolean(x?.escopo_invalido) || !x?.afirmacoes?.length;
};

export async function avancar(e: ExameCopilot, ctx: ContextoFila, signal?: AbortSignal): Promise<ExameCopilot> {
  if (e.etapa === 'analista') {
    if (e.papeis.analista === 'copilot') return passoCopilot(e, 'analista', ctx);
    const prov = e.papeis.analista as Provedor;
    const r = await etapasAgente.analista({ ...e.pedido, provider: prov, model: e.modelos.analista }, ctx.chave(prov), ctx.onStage, signal);
    return {
      ...e,
      analise: r.analise,
      custos: [...e.custos, ...r.custos],
      motores: { ...e.motores, analista: r.motor },
      avisos: [...(e.avisos ?? []), ...(r.securityWarnings ?? [])],
      etapa: 'verificador',
      mensagem: 'Análise concluída.',
    };
  }
  if (e.etapa === 'verificador') {
    if (e.papeis.verificador === 'nenhum') return { ...e, verificacao: null, etapa: 'consolidacao', motores: { ...e.motores, verificador: { provedor: 'nenhum', modelo: '-' } } };
    if (semVerificacao(e.analise)) return { ...e, verificacao: null, etapa: 'consolidacao', motores: { ...e.motores, verificador: e.motores.verificador ?? MOTOR_COPILOT } };
    if (e.papeis.verificador === 'copilot') return passoCopilot(e, 'verificador', ctx);
    const prov = e.papeis.verificador as Provedor;
    const r = await etapasAgente.verificador({ ...e.pedido, provider: prov, model: e.modelos.verificador }, e.analise, ctx.chave(prov), ctx.onStage, signal);
    return { ...e, verificacao: r.verificacao, custos: [...e.custos, ...r.custos], motores: { ...e.motores, verificador: r.motor }, etapa: 'consolidacao', mensagem: 'Verificação concluída.' };
  }
  if (e.etapa === 'consolidacao') {
    const r = await etapasAgente.consolidar({
      pedido: e.pedido,
      analise: e.analise,
      verificacao: e.verificacao ?? null,
      custos: e.custos,
      motores: { analista: e.motores.analista ?? MOTOR_COPILOT, verificador: e.motores.verificador ?? MOTOR_COPILOT },
      inicio: e.inicio,
      semVerificador: e.papeis.verificador === 'nenhum',
    });
    if (ctx.pasta) await ctx.pasta.limpar(e.id).catch(() => {});
    return { ...e, etapa: 'pronto', resultado: r.data, avisos: [...(e.avisos ?? []), ...r.securityWarnings], pedido: null, mensagem: 'Exame concluído.' };
  }
  return e;
}

/** Avança até a etapa ficar parada (esperando o Copilot) ou terminar. */
export async function avancarTudo(e: ExameCopilot, ctx: ContextoFila, aoMudar: (e: ExameCopilot) => Promise<void>, signal?: AbortSignal): Promise<ExameCopilot> {
  for (let i = 0; i < 6; i++) {
    const antes = e.etapa;
    const aguardandoAntes = e.aguardando;
    e = await avancar(e, ctx, signal);
    await aoMudar(e);
    if (e.etapa === 'pronto' || e.etapa === 'erro') break;
    // parado esperando a resposta do Copilot: a próxima conferência continua
    if (e.etapa === antes && e.aguardando && e.aguardando === aguardandoAntes) break;
    if (e.etapa === antes && e.aguardando && !aguardandoAntes) break;
  }
  return e;
}
