import type { Alteracao } from './trilha';
import { z } from 'zod';
import { AdmissibilityAnalysisResultSchema, type AdmissibilityAnalysisResult } from './schema';
import { ResultadoAgenteSchema, ROTULO_PROVIDENCIA, ROTULO_TIPO_RECURSO, type ResultadoAgente } from './agente';
import { ROTULO_CONCLUSAO } from './sobrestamento';
import { ehAssistente, ResultadoAssistenteSchema, resultadoProposto, type ResultadoAssistente } from './assistente';

/**
 * Registro (caso) gravado na nuvem: SOMENTE dados extraídos, calculados e cadastrados.
 * Nunca contém PDFs, texto integral das peças nem base64: o schema descarta qualquer campo
 * desconhecido, e os campos de texto têm teto de tamanho.
 */

export const STATUS_CASO = ['em_analise', 'revisado', 'concluido'] as const;
export const StatusCasoSchema = z.enum(STATUS_CASO);
export type StatusCaso = (typeof STATUS_CASO)[number];

/** Teto do JSON de um registro (o Firestore limita cada documento a 1 MiB). */
export const MAX_BYTES_REGISTRO = 900_000;

/** Dois formatos: o do agente v2 (especificação de 30/11/2026) e o anterior, mantido para os registros antigos. */
export const RegistroDadosSchema = z.union([ResultadoAssistenteSchema, ResultadoAgenteSchema, AdmissibilityAnalysisResultSchema]);
export type RegistroDados = ResultadoAssistente | ResultadoAgente | AdmissibilityAnalysisResult;
export { ehAssistente };

export const ehAgente = (d: RegistroDados | null | undefined): d is ResultadoAgente => (d as ResultadoAgente | null)?.versao === 2;

/** Número do processo e matéria (para a lista de registros), nos dois formatos. */
export function numeroDe(d: RegistroDados): string {
  if (ehAssistente(d)) return d.dados.autos;
  return ehAgente(d) ? (d.analise.ficha?.numero_processo ?? '') : d.processo.numero;
}

export function comNumero(d: RegistroDados, numero: string): RegistroDados {
  if (ehAssistente(d)) return { ...d, dados: { ...d.dados, autos: numero } };
  if (ehAgente(d)) return { ...d, analise: { ...d.analise, ficha: { ...(d.analise.ficha ?? {}), numero_processo: numero } } };
  return { ...d, processo: { ...d.processo, numero } };
}

export function materiaDe(d: RegistroDados): string {
  if (ehAssistente(d)) return `Recurso especial: ${resultadoProposto(d).toLowerCase()}${d.questoes.length ? ` (${d.questoes.map((q) => q.titulo).slice(0, 3).join('; ')})` : ''}`.slice(0, 300);
  if (!ehAgente(d)) return d.processo.materia;
  const prov = d.consolidacao.recursos.map((r) => {
    const rec = d.analise.recursos.find((x) => x.id === r.recurso_id);
    return `${rec ? ROTULO_TIPO_RECURSO[rec.tipo] : r.recurso_id}: ${ROTULO_PROVIDENCIA[r.providencia].toLowerCase()}`;
  });
  return prov.join('; ') || 'Sem recurso identificado';
}

export const RegistroNovoSchema = z.object({
  dados: RegistroDadosSchema,
  status: StatusCasoSchema.optional(),
  /** Ao concluir: a pessoa escolheu incluir (ou atualizar) a decisão no banco de decisões. */
  incluirNoBanco: z.boolean().optional(),
  /** Já existe registro deste processo: grava como outro recurso do mesmo processo (2º, 3º…). */
  outroRecurso: z.boolean().optional(),
  /** Só na criação: o registro já nasce restrito a quem o criou e aos administradores. */
  restrito: z.boolean().optional(),
});
export const RegistroAtualizacaoSchema = RegistroNovoSchema.extend({
  baseVersao: z.number().int().min(1),
});

export interface Autor {
  id: string;
  nome: string;
}

/** Quem pode abrir o registro. Sem este campo (ou com `restrito` falso), toda a equipe. */
export interface AcessoCaso {
  restrito: boolean;
  /** Ids dos usuários autorizados, além do autor do registro e dos administradores. */
  autorizados: string[];
}
export const AcessoCasoSchema = z.object({ restrito: z.boolean(), autorizados: z.array(z.string().max(80)).max(200) });

/** Consulta a um registro (quem abriu e quando) ou mudança de quem pode abri-lo. */
export interface AcessoRegistrado {
  por: Autor;
  em: string;
  acao: 'abriu' | 'restringiu' | 'liberou';
}

export const podeVerCaso = (c: Pick<CasoResumo, 'acesso' | 'criadoPor'>, u: { id: string; papel: string }) =>
  !c.acesso?.restrito || u.papel === 'admin' || c.criadoPor.id === u.id || c.acesso.autorizados.includes(u.id);

/** O registro é da própria pessoa, ou o autor a autorizou expressamente (registro restrito)? É o que ela vê na lista. */
export const casoDaPessoa = (c: Pick<CasoResumo, 'acesso' | 'criadoPor'>, id: string) => c.criadoPor.id === id || Boolean(c.acesso?.restrito && c.acesso.autorizados.includes(id));

/** Grupos da lista de análises, na ordem da tela. */
export const GRUPOS_CASO = ['processando', 'em_analise', 'revisado', 'concluido'] as const;
export type GrupoCaso = (typeof GRUPOS_CASO)[number];
export const grupoDoCaso = (c: Pick<CasoResumo, 'status' | 'processando'>): GrupoCaso => (c.status === 'em_analise' && c.processando ? 'processando' : c.status);

/** Trava de unicidade: um registro por recurso. O 1º recurso usa só o número, como nos registros anteriores. */
export const chaveUnica = (c: Pick<CasoResumo, 'numeroProcesso' | 'recurso'>) => `${soDigitos(c.numeroProcesso)}${c.recurso && c.recurso > 1 ? `-r${c.recurso}` : ''}`;
export const rotuloRecurso = (c: Pick<CasoResumo, 'recurso'>) => (c.recurso && c.recurso > 1 ? `${c.recurso}º recurso` : '');

export interface CasoResumo {
  id: string;
  numeroProcesso: string;
  materia: string;
  status: StatusCaso;
  versao: number;
  criadoPor: Autor;
  criadoEm: string;
  atualizadoPor: Autor;
  atualizadoEm: string;
  /** 2, 3… quando há mais de um recurso no mesmo processo (ausente = 1º). */
  recurso?: number;
  acesso?: AcessoCaso;
  /** A IA ainda não terminou: pedido em curso ou interrompido. Calculado pelo servidor ao gravar (ausente = registro antigo). */
  processando?: boolean;
}

export interface Caso extends CasoResumo {
  dados: RegistroDados;
}

export interface EntradaHistorico {
  versao: number;
  por: Autor;
  em: string;
  resumo: string[];
  /** Trilha campo a campo (registros do assistente). */
  alteracoes?: Alteracao[];
}

// --- Número único do processo (CNJ, Res. 65/2008) -----------------------------------------------------

export const soDigitos = (s: string) => s.replace(/\D/g, '');

/** Valida NNNNNNN-DD.AAAA.J.TR.OOOO e o dígito verificador (módulo 97). */
export function validarCNJ(numero: string): { valido: boolean; motivo?: string } {
  const d = soDigitos(numero);
  if (d.length !== 20) return { valido: false, motivo: 'O número do processo deve ter 20 dígitos (NNNNNNN-DD.AAAA.J.TR.OOOO).' };
  const [nnnnnnn, dv, aaaa, j, tr, oooo] = [d.slice(0, 7), d.slice(7, 9), d.slice(9, 13), d.slice(13, 14), d.slice(14, 16), d.slice(16, 20)];
  const resto = BigInt(`${nnnnnnn}${aaaa}${j}${tr}${oooo}00`) % 97n;
  const esperado = String(98n - resto).padStart(2, '0');
  return esperado === dv ? { valido: true } : { valido: false, motivo: `Dígito verificador inválido (esperado ${esperado}). Confira o número do processo.` };
}

// --- Resumo das alterações entre duas versões ----------------------------------------------------------

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function resumirAlteracoes(antigo: RegistroDados | null, novo: RegistroDados): string[] {
  if (!antigo) return ['Registro criado'];
  if (ehAssistente(novo) || ehAssistente(antigo)) {
    if (!ehAssistente(novo) || !ehAssistente(antigo)) return ['Nova análise (assistente)'];
    const r: string[] = [];
    if (!igual(novo.dados, antigo.dados)) r.push('Dados do processo');
    if (!igual(novo.questoes, antigo.questoes)) r.push('Questões (triagem)');
    if (!igual(novo.requisitos ?? null, antigo.requisitos ?? null)) r.push(antigo.requisitos ? 'Requisitos corrigidos' : 'Demais requisitos examinados');
    if (novo.decisaoPrejudicial !== antigo.decisaoPrejudicial) r.push(novo.decisaoPrejudicial === 'concordo' ? 'Concordou com a questão prejudicial' : 'Discordou da questão prejudicial');
    const n = Object.keys(novo.conferidos).length;
    if (n !== Object.keys(antigo.conferidos).length) r.push(`Conferência: ${n} conclusão(ões) conferida(s)`);
    if ((novo.minutaEditada ?? '') !== (antigo.minutaEditada ?? '')) r.push('Minuta editada');
    return r;
  }
  if (ehAgente(novo) || ehAgente(antigo)) {
    if (!ehAgente(novo) || !ehAgente(antigo)) return ['Nova análise (formato do agente)'];
    const r: string[] = [];
    if (!igual(novo.analise, antigo.analise) || !igual(novo.verificacao, antigo.verificacao)) r.push('Nova análise do agente');
    if ((novo.minutaEditada ?? '') !== (antigo.minutaEditada ?? '')) r.push('Minuta editada');
    if (!igual(novo.resolucoes ?? null, antigo.resolucoes ?? null)) {
      const n = (x?: typeof novo.resolucoes) => (x ? Object.keys(x.afirmacoes).length + Object.keys(x.inconsistencias).length + Object.keys(x.providencias).length : 0);
      r.push(`Resoluções manuais: ${n(novo.resolucoes)} registrada(s)`);
    }
    if (numeroDe(novo) !== numeroDe(antigo)) r.push('Número do processo');
    return r;
  }
  const r: string[] = [];

  const campos = (Object.keys(novo.processo) as Array<keyof typeof novo.processo>).filter((k) => !igual(novo.processo[k], antigo.processo[k]));
  if (campos.length) r.push(`Dados do processo: ${campos.join(', ')}`);
  if (!igual(novo.recursosAnalisados, antigo.recursosAnalisados)) r.push('Recursos analisados');

  let status = 0;
  let notas = 0;
  let outros = 0;
  const velhos = new Map(antigo.checklistSecoes.flatMap((s) => s.itens.map((i) => [`${s.secaoCodigo}/${i.id}`, i] as const)));
  for (const s of novo.checklistSecoes) {
    for (const it of s.itens) {
      const o = velhos.get(`${s.secaoCodigo}/${it.id}`);
      if (!o) outros++;
      else {
        if (o.status !== it.status) status++;
        if ((o.observacaoAssessor ?? '') !== (it.observacaoAssessor ?? '')) notas++;
        if (o.analiseTecnica !== it.analiseTecnica || o.fundamentoLegal !== it.fundamentoLegal) outros++;
      }
    }
  }
  if (status) r.push(`Checklist: ${status} status alterado(s)`);
  if (notas) r.push(`Checklist: ${notas} anotação(ões) do assessor`);
  if (outros) r.push(`Checklist: ${outros} item(ns) com análise alterada`);

  if (!igual(novo.diagnosticoGeral, antigo.diagnosticoGeral)) r.push('Diagnóstico geral');

  const a = antigo.minutaDecisao1VP;
  const n = novo.minutaDecisao1VP;
  const m: string[] = [];
  if (a.cabecalho !== n.cabecalho) m.push('cabeçalho');
  if (a.relatorio !== n.relatorio) m.push('relatório');
  n.capitulosFundamentacao.forEach((c, i) => {
    if (!igual(c, a.capitulosFundamentacao[i])) m.push(`capítulo ${i + 1}`);
  });
  if (n.capitulosFundamentacao.length !== a.capitulosFundamentacao.length) m.push('nº de capítulos');
  if (a.dispositivoFinal !== n.dispositivoFinal) m.push('dispositivo');
  if (m.length) r.push(`Minuta: ${m.join(', ')}`);

  if (!igual(novo.entradasPrazo, antigo.entradasPrazo)) r.push('Prazos: datas, feriados ou interposição');

  const pa = new Map((antigo.precedentes ?? []).map((c) => [c.id, c]));
  const pn = novo.precedentes ?? [];
  const conferidos = pn.filter((c) => !igual(c.conferencia, pa.get(c.id)?.conferencia ?? { situacao: 'pendente' })).length;
  const novos = pn.filter((c) => !pa.has(c.id)).length;
  if (conferidos) r.push(`Precedentes: ${conferidos} conferência(s)`);
  if (novos) r.push(`Precedentes: ${novos} nova(s) citação(ões)`);

  if (!igual(novo.sobrestamento, antigo.sobrestamento)) {
    const c = novo.sobrestamento?.conclusao;
    r.push(c && c !== antigo.sobrestamento?.conclusao ? `Sobrestamento: ${ROTULO_CONCLUSAO[c].toLowerCase()}` : 'Sobrestamento: temas');
  }

  if (!igual(novo.preparo, antigo.preparo)) r.push('Preparo');

  return r.slice(0, 10);
}
