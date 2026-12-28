/**
 * O que o servidor não aceita do navegador: o nome de quem assina (conferência, aprovação, decisão manual) e o
 * resultado das conferências feitas por código em fonte oficial.
 */
import { dominioOficial } from '../shared/agente';
import { checarPorCodigo } from '../shared/agenteChecagens';
import { temaPorNumero } from '../shared/temasStj';
import { ehAgente, ehAssistente, type Autor, type RegistroDados } from '../shared/registro';
import { confirmadorBaseStj } from './agente/orquestrar';
import { confirmadaAntes, fontesConfirmadas } from './fontesConfirmadas';
import { baseStj } from './temasStj';

type Assinatura = { por: string; em: string };
const JANELA_MS = 10 * 60_000;

/** Data informada pelo navegador, se for de agora; senão, a do servidor. */
const dataDe = (em: unknown, agora: number) => (typeof em === 'string' && Math.abs(Date.parse(em) - agora) < JANELA_MS ? em : new Date(agora).toISOString());

/** A assinatura que já estava gravada continua como está; a nova (ou com outro nome) é de quem está gravando. */
function carimbar<T extends Assinatura>(nova: T, anterior: Assinatura | undefined, autor: Autor, agora: number): T {
  if (anterior && anterior.por === nova.por) return { ...nova, por: anterior.por, em: anterior.em };
  return { ...nova, por: autor.nome, em: dataDe(nova.em, agora) };
}

const carimbarMapa = <T extends Assinatura>(novo: Record<string, T>, anterior: Record<string, Assinatura> | undefined, autor: Autor, agora: number): Record<string, T> =>
  Object.fromEntries(Object.entries(novo).map(([k, v]) => [k, carimbar(v, anterior && Object.hasOwn(anterior, k) ? anterior[k] : undefined, autor, agora)]));

export function carimbarAssinaturas(dados: RegistroDados, anterior: RegistroDados | undefined, autor: Autor, agora = Date.now()): RegistroDados {
  if (ehAssistente(dados)) {
    const antes = anterior && ehAssistente(anterior) ? anterior : undefined;
    return {
      ...dados,
      conferidos: carimbarMapa(dados.conferidos ?? {}, antes?.conferidos, autor, agora),
      ...(dados.aprovacao ? { aprovacao: carimbar(dados.aprovacao, antes?.aprovacao, autor, agora) } : {}),
    };
  }
  if (ehAgente(dados)) {
    const antes = anterior && ehAgente(anterior) ? anterior.resolucoes : undefined;
    const r = dados.resolucoes;
    if (!r) return dados;
    return {
      ...dados,
      resolucoes: {
        afirmacoes: carimbarMapa(r.afirmacoes, antes?.afirmacoes, autor, agora),
        inconsistencias: carimbarMapa(r.inconsistencias, antes?.inconsistencias, autor, agora),
        providencias: carimbarMapa(r.providencias, antes?.providencias, autor, agora),
      },
    };
  }
  const s = dados.sobrestamento;
  const antes = anterior && !ehAssistente(anterior) && !ehAgente(anterior) ? anterior.sobrestamento : undefined;
  if (!s?.verificadoPor) return dados;
  const assinatura = carimbar({ por: s.verificadoPor, em: s.verificadoEm ?? '' }, antes?.verificadoPor ? { por: antes.verificadoPor, em: antes.verificadoEm ?? '' } : undefined, autor, agora);
  return { ...dados, sobrestamento: { ...s, verificadoPor: assinatura.por, verificadoEm: assinatura.em } };
}

/** Refaz no servidor o que só o código pode afirmar: domínio da fonte, confirmação na base oficial e dados do tema. */
export async function conferirFontesOficiais(dados: RegistroDados): Promise<RegistroDados> {
  if (ehAgente(dados)) {
    const base = await baseStj(3000);
    const confirmadas = await fontesConfirmadas();
    const refeitas = checarPorCodigo(dados.analise, confirmadorBaseStj(base?.indice), (url, trecho) => (dominioOficial(url) ? confirmadaAntes(confirmadas, url, trecho)?.confirmadaEm : undefined));
    return { ...dados, checagens: { ...dados.checagens, afirmacoes: refeitas.afirmacoes } };
  }
  if (ehAssistente(dados) || !dados.sobrestamento?.temas.some((t) => t.oficial)) return dados;
  const base = await baseStj(3000);
  const temas = dados.sobrestamento.temas.map(({ oficial, ...t }) => {
    if (!oficial || t.tribunal !== 'STJ' || !base) return t;
    const x = temaPorNumero(base.indice, t.numero, t.especie === 'relevancia' ? 'relevancia' : 'repetitivo');
    if (!x) return t;
    return { ...t, oficial: { situacao: x.situacao.slice(0, 120), suspensao: x.suspensao, ...(x.textoSuspensao ? { textoSuspensao: x.textoSuspensao.slice(0, 600) } : {}), ...(x.tese ? { tese: x.tese.slice(0, 3000) } : {}), consultadoEm: oficial.consultadoEm } };
  });
  return { ...dados, sobrestamento: { ...dados.sobrestamento, temas } };
}
