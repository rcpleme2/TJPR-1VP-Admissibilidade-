import { z } from 'zod';
import { normalizar } from './agenteChecagens';
import type { ResultadoAgente } from './agente';

/**
 * Enunciados internos da 1ª Vice-Presidência, extraídos de decisões já proferidas e organizados em grupos (matérias).
 * Relações: cada enunciado pertence a um grupo; cada decisão pertence a um grupo e pode aplicar um ou mais enunciados
 * (de preferência do mesmo grupo). O arquivo de importação usa este mesmo formato (docs/enunciados.md).
 */

export const FORMATO_ENUNCIADOS = 'tjpr-1vp-enunciados';

export const TIPOS_RECURSO_ENUNCIADO = ['RESP', 'RE', 'AMBOS'] as const;
export const EFEITOS_ENUNCIADO = ['INADMITIR', 'NEGAR_SEGUIMENTO', 'SOBRESTAR', 'RETRATACAO', 'ADMITIR', 'OUTRO'] as const;
export const ROTULO_EFEITO: Record<(typeof EFEITOS_ENUNCIADO)[number], string> = {
  INADMITIR: 'Inadmitir',
  NEGAR_SEGUIMENTO: 'Negar seguimento',
  SOBRESTAR: 'Sobrestar',
  RETRATACAO: 'Encaminhar para retratação',
  ADMITIR: 'Admitir',
  OUTRO: 'Outro',
};

const id = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][\w.-]{0,39}$/, 'Identificador inválido: use letras, números, ponto, hífen ou sublinhado (até 40 caracteres).');
const texto = (max: number) => z.string().trim().max(max);
const lista = (max: number, tam: number) => z.array(z.string().trim().min(1).max(tam)).max(max).default([]);
const vazioNulo = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' ? null : v), s.nullish());

export const GrupoSchema = z.object({
  id,
  nome: texto(200).min(2, 'Grupo sem nome.'),
  descricao: vazioNulo(texto(3000)),
  materia: vazioNulo(texto(200)),
});

export const EnunciadoSchema = z.object({
  id,
  grupo_id: id,
  numero: vazioNulo(texto(20)),
  texto: texto(4000).min(10, 'Enunciado sem texto.'),
  tipo_recurso: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(TIPOS_RECURSO_ENUNCIADO)).default('AMBOS'),
  efeito: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase().replace(/\s+/g, '_') : v), z.enum(EFEITOS_ENUNCIADO)).default('OUTRO'),
  fundamentos: lista(30, 200),
  palavras_chave: lista(30, 80),
  situacao: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(['ATIVO', 'SUPERADO'])).default('ATIVO'),
  observacoes: vazioNulo(texto(3000)),
});

export const DecisaoSchema = z.object({
  id,
  processo: vazioNulo(texto(40)),
  data: vazioNulo(z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato AAAA-MM-DD.')),
  tipo_recurso: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(['RESP', 'RE'])).nullish(),
  resultado: vazioNulo(texto(200)),
  grupo_id: id,
  enunciados_ids: z.array(id).max(30).default([]),
  resumo: vazioNulo(texto(3000)),
  trecho: vazioNulo(texto(6000)),
  arquivo: vazioNulo(texto(300)),
  /** "sistema" = decisão vinculada a um enunciado num exame feito aqui. */
  origem: z.enum(['importada', 'manual', 'sistema']).default('importada'),
});

export type Grupo = z.infer<typeof GrupoSchema>;
export type Enunciado = z.infer<typeof EnunciadoSchema>;
export type Decisao = z.infer<typeof DecisaoSchema>;

export const ArquivoEnunciadosSchema = z.object({
  formato: z.literal(FORMATO_ENUNCIADOS).optional(),
  versao: z.literal(1).optional(),
  grupos: z.array(z.unknown()).max(5000).default([]),
  enunciados: z.array(z.unknown()).max(10000).default([]),
  decisoes: z.array(z.unknown()).max(50000).default([]),
});

export interface BaseEnunciados {
  grupos: Grupo[];
  enunciados: Enunciado[];
  decisoes: Decisao[];
  versao: number;
  atualizadoEm?: string;
  atualizadoPor?: { id: string; nome: string };
}

export const BASE_VAZIA: BaseEnunciados = { grupos: [], enunciados: [], decisoes: [], versao: 0 };

export interface RelatorioImportacao {
  ok: boolean;
  grupos: Grupo[];
  enunciados: Enunciado[];
  decisoes: Decisao[];
  /** Impedem a importação. */
  erros: string[];
  /** Não impedem (ex.: grupo sem enunciados, decisão que aplica enunciado de outro grupo). */
  avisos: string[];
}

/** Tira o JSON de dentro de uma resposta com cercas de código ou texto em volta. */
export function extrairJsonEnunciados(bruto: string): unknown {
  const t = bruto.replace(/^﻿/, '').trim();
  const cerca = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const corpo = cerca ? cerca[1] : t;
  const ini = corpo.indexOf('{');
  const fim = corpo.lastIndexOf('}');
  if (ini < 0 || fim < ini) throw new Error('O arquivo não contém um objeto JSON.');
  return JSON.parse(corpo.slice(ini, fim + 1));
}

const caminho = (issue: z.ZodIssue) => issue.path.join('.') || 'item';

/**
 * Valida o arquivo item a item e confere as relações (contra o próprio arquivo e, ao mesclar, contra a base atual).
 * Itens com erro de formato entram na lista de erros com o identificador, para o usuário corrigir na origem.
 */
export function validarImportacao(bruto: unknown, atual: BaseEnunciados | null = null): RelatorioImportacao {
  const erros: string[] = [];
  const avisos: string[] = [];
  const arq = ArquivoEnunciadosSchema.safeParse(bruto);
  if (!arq.success) return { ok: false, grupos: [], enunciados: [], decisoes: [], erros: [`Estrutura do arquivo: ${arq.error.issues[0]?.message ?? 'inválida'}. Esperado um objeto com "grupos", "enunciados" e "decisoes".`], avisos };

  const ler = <T>(itens: unknown[], schema: z.ZodType<T>, nome: string): T[] => {
    const out: T[] = [];
    itens.forEach((it, i) => {
      const r = schema.safeParse(it);
      const rotulo = `${nome} ${(it as { id?: unknown })?.id ?? `nº ${i + 1}`}`;
      if (r.success) out.push(r.data);
      else erros.push(`${rotulo}: ${r.error.issues.slice(0, 3).map((x) => `${caminho(x)} — ${x.message}`).join('; ')}`);
    });
    return out;
  };
  const grupos = ler(arq.data.grupos, GrupoSchema, 'Grupo');
  const enunciados = ler(arq.data.enunciados, EnunciadoSchema, 'Enunciado');
  const decisoes = ler(arq.data.decisoes, DecisaoSchema, 'Decisão');

  const repetidos = (xs: { id: string }[], nome: string) => {
    const vistos = new Set<string>();
    for (const x of xs) {
      if (vistos.has(x.id)) erros.push(`${nome} ${x.id} aparece mais de uma vez no arquivo.`);
      vistos.add(x.id);
    }
  };
  repetidos(grupos, 'Grupo');
  repetidos(enunciados, 'Enunciado');
  repetidos(decisoes, 'Decisão');

  const idsGrupo = new Set([...(atual?.grupos ?? []).map((g) => g.id), ...grupos.map((g) => g.id)]);
  const grupoDoEnunciado = new Map([...(atual?.enunciados ?? []), ...enunciados].map((e) => [e.id, e.grupo_id]));
  for (const e of enunciados) if (!idsGrupo.has(e.grupo_id)) erros.push(`Enunciado ${e.id}: o grupo ${e.grupo_id} não existe no arquivo nem na base.`);
  for (const d of decisoes) {
    if (!idsGrupo.has(d.grupo_id)) erros.push(`Decisão ${d.id}: o grupo ${d.grupo_id} não existe no arquivo nem na base.`);
    for (const en of d.enunciados_ids) {
      const g = grupoDoEnunciado.get(en);
      if (!g) erros.push(`Decisão ${d.id}: o enunciado ${en} não existe no arquivo nem na base.`);
      else if (g !== d.grupo_id) avisos.push(`Decisão ${d.id} (grupo ${d.grupo_id}) aplica o enunciado ${en}, que é do grupo ${g}.`);
    }
  }
  const comEnunciado = new Set([...(atual?.enunciados ?? []), ...enunciados].map((e) => e.grupo_id));
  for (const g of grupos) if (!comEnunciado.has(g.id)) avisos.push(`Grupo ${g.id} (${g.nome}) não tem enunciado.`);
  const usados = new Set(decisoes.flatMap((d) => d.enunciados_ids));
  const semDecisao = enunciados.filter((e) => !usados.has(e.id) && !(atual?.decisoes ?? []).some((d) => d.enunciados_ids.includes(e.id)));
  if (semDecisao.length) avisos.push(`${semDecisao.length} enunciado(s) sem decisão que os aplique: ${semDecisao.slice(0, 10).map((e) => e.id).join(', ')}${semDecisao.length > 10 ? '…' : ''}.`);
  if (!grupos.length && !enunciados.length && !decisoes.length) erros.push('O arquivo não tem grupos, enunciados nem decisões.');

  return { ok: erros.length === 0, grupos, enunciados, decisoes, erros: erros.slice(0, 200), avisos: avisos.slice(0, 200) };
}

/** Junta a importação à base: "mesclar" substitui os itens de mesmo id e mantém os demais; "substituir" troca tudo. */
export function aplicarImportacao(base: BaseEnunciados, r: Pick<RelatorioImportacao, 'grupos' | 'enunciados' | 'decisoes'>, modo: 'mesclar' | 'substituir'): Omit<BaseEnunciados, 'versao'> {
  if (modo === 'substituir') return { grupos: r.grupos, enunciados: r.enunciados, decisoes: r.decisoes };
  const juntar = <T extends { id: string }>(a: T[], b: T[]) => {
    const m = new Map(a.map((x) => [x.id, x]));
    for (const x of b) m.set(x.id, x);
    return [...m.values()];
  };
  return { grupos: juntar(base.grupos, r.grupos), enunciados: juntar(base.enunciados, r.enunciados), decisoes: juntar(base.decisoes, r.decisoes) };
}

/** Arquivo de exportação: o mesmo formato da importação (ida e volta sem perder as relações). */
export const paraArquivo = (b: BaseEnunciados) => ({
  formato: FORMATO_ENUNCIADOS,
  versao: 1 as const,
  grupos: b.grupos,
  enunciados: b.enunciados,
  decisoes: b.decisoes,
});

// --- Sugestão de enunciados para um exame novo ----------------------------------------------------

/** Súmulas, temas e artigos citados ("sumula 7", "tema 466", "art 1030"). */
export function referencias(t: string): Set<string> {
  // sem acentos: "Súmula" e "sumula" valem o mesmo
  const n = normalizar(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const out = new Set<string>();
  for (const m of n.matchAll(/sumula\s+(?:vinculante\s+)?(?:n[º°o.]?\s*)?(\d+)/g)) out.add(`sumula ${m[1]}`);
  for (const m of n.matchAll(/tema\s+(?:repetitivo\s+)?(?:n[º°o.]?\s*)?(\d[\d.]*)/g)) out.add(`tema ${m[1].replace(/\./g, '')}`);
  for (const m of n.matchAll(/\bart(?:igo)?s?\.?\s*(\d[\d.]*)/g)) out.add(`art ${m[1].replace(/\./g, '')}`);
  return out;
}

// artigos que aparecem em toda decisão de admissibilidade e não distinguem matéria
const GENERICAS = new Set(['art 1029', 'art 1030', 'art 1035', 'art 1036', 'art 1037', 'art 1040', 'art 1041', 'art 1042', 'art 1021', 'art 102', 'art 105', 'art 489', 'art 927']);

const PARADAS = new Set(
  'acordao recurso especial extraordinario recorrente recorrido parte partes tribunal justica estado parana decisao julgado artigo artigos sumula codigo processo civil federal lei leis sobre entre quando assim ainda mesmo pois porque como para pelo pela pelos pelas qual quais seus suas esse essa este esta isso aquele aquela foram sendo seria pode deve havia caso casos materia questao questoes forma termos razao razoes ponto pontos sentido'.split(
    ' ',
  ),
);
const semAcento = (s: string) => normalizar(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const palavras = (s: string) => new Set(semAcento(s).match(/[a-z]{5,}/g)?.filter((w) => !PARADAS.has(w)) ?? []);

const EFEITO_DO_RESULTADO: Record<string, (typeof EFEITOS_ENUNCIADO)[number] | undefined> = {
  INADMISSIVEL: 'INADMITIR',
  NEGATIVA_SEGUIMENTO: 'NEGAR_SEGUIMENTO',
  SOBRESTAMENTO: 'SOBRESTAR',
  RETRATACAO: 'RETRATACAO',
  ADMISSIVEL: 'ADMITIR',
};

export interface Sugestao {
  enunciado_id: string;
  recurso_id: string;
  capitulo_id: string;
  pontos: number;
  /** Por que o enunciado foi sugerido (referências e termos em comum). */
  motivos: string[];
}

/**
 * Enunciados que se aplicam a cada capítulo do exame, por código: referências normativas em comum (súmulas, temas,
 * artigos específicos), palavras-chave do enunciado presentes no capítulo, termos em comum e coerência do efeito com o
 * resultado do capítulo. Só sugere com pelo menos uma referência ou palavra-chave em comum; até 3 por capítulo.
 */
export function sugerirEnunciados(dados: Pick<ResultadoAgente, 'analise'>, base: Pick<BaseEnunciados, 'enunciados'>, limite = 3): Sugestao[] {
  const ativos = base.enunciados.filter((e) => e.situacao === 'ATIVO');
  if (!ativos.length) return [];
  const prep = ativos.map((e) => {
    const t = `${e.texto} ${e.fundamentos.join(' ')}`;
    return { e, refs: [...referencias(t)].filter((r) => !GENERICAS.has(r)), chaves: e.palavras_chave.map((k) => [k, semAcento(k)] as const).filter(([, k]) => k.length >= 3), termos: palavras(e.texto) };
  });
  const out: Sugestao[] = [];
  for (const r of dados.analise.recursos) {
    const tipo = r.tipo.startsWith('RESP') ? 'RESP' : 'RE';
    for (const c of r.capitulos) {
      const textoCap = [c.questao, ...(c.dispositivos_indicados ?? []), ...(c.obices ?? []).flatMap((o) => [o.descricao, o.fundamento_legal ?? '']), c.tese_aplicada ?? ''].join(' ');
      const refsCap = referencias(textoCap);
      const plano = semAcento(textoCap);
      const termosCap = palavras(textoCap);
      const candidatos: Sugestao[] = [];
      for (const p of prep) {
        if (p.e.tipo_recurso !== 'AMBOS' && p.e.tipo_recurso !== tipo) continue;
        const refs = p.refs.filter((x) => refsCap.has(x));
        const chaves = p.chaves.filter(([, k]) => plano.includes(k)).map(([k]) => k);
        if (!refs.length && !chaves.length) continue;
        const comuns = [...p.termos].filter((w) => termosCap.has(w));
        const jaccard = comuns.length / Math.max(1, Math.min(p.termos.size, termosCap.size));
        let pontos = refs.reduce((t, x) => t + (x.startsWith('art') ? 2 : 4), 0) + chaves.length * 2 + Math.round(jaccard * 6);
        const efeito = EFEITO_DO_RESULTADO[c.resultado];
        if (efeito && efeito === p.e.efeito) pontos += 1;
        if (pontos < 4) continue;
        const motivos = [
          ...refs.map((x) => x.replace(/^sumula/, 'Súmula').replace(/^tema/, 'Tema').replace(/^art/, 'art.')),
          ...chaves.map((k) => `“${k}”`),
          ...(comuns.length >= 3 ? [`${comuns.length} termos em comum`] : []),
        ];
        candidatos.push({ enunciado_id: p.e.id, recurso_id: r.id, capitulo_id: c.id, pontos, motivos });
      }
      out.push(...candidatos.sort((a, b) => b.pontos - a.pontos).slice(0, limite));
    }
  }
  return out;
}

/** Texto do pedido a fazer à IA que processou as decisões, para gerar o arquivo de importação. */
export const PROMPT_EXPORTACAO = `Gere um único arquivo JSON, sem nenhum texto antes ou depois, com os grupos, enunciados e decisões que você processou, exatamente neste formato:

{
  "formato": "tjpr-1vp-enunciados",
  "versao": 1,
  "grupos": [
    { "id": "G01", "nome": "Nome curto do grupo (matéria)", "descricao": "O que reúne as decisões deste grupo", "materia": "Ex.: Direito do consumidor" }
  ],
  "enunciados": [
    {
      "id": "E01",
      "grupo_id": "G01",
      "numero": "1",
      "texto": "Texto integral do enunciado",
      "tipo_recurso": "RESP",
      "efeito": "INADMITIR",
      "fundamentos": ["Súmula 7/STJ", "art. 1.030, V, do CPC"],
      "palavras_chave": ["reexame de provas", "dano moral"],
      "situacao": "ATIVO",
      "observacoes": null
    }
  ],
  "decisoes": [
    {
      "id": "D001",
      "processo": "0001234-56.2024.8.16.0001",
      "data": "2026-05-10",
      "tipo_recurso": "RESP",
      "resultado": "Inadmitido",
      "grupo_id": "G01",
      "enunciados_ids": ["E01"],
      "resumo": "Resumo de 1 a 3 frases do que a decisão resolveu",
      "trecho": "Trecho literal da decisão que aplica o enunciado",
      "arquivo": "Nome do arquivo de origem da decisão"
    }
  ]
}

Regras obrigatórias:
1. Identificadores: grupos G01, G02…; enunciados E01, E02…; decisões D001, D002… Cada id é único e nunca muda; use os mesmos ids em todas as partes do trabalho.
2. Cada enunciado tem exatamente um grupo_id, que precisa existir em "grupos".
3. Cada decisão tem exatamente um grupo_id (existente) e, em enunciados_ids, os ids de todos os enunciados que ela aplica (pode ser lista vazia). Não invente relações: só ligue uma decisão a um enunciado se ela de fato o aplica.
4. tipo_recurso do enunciado: "RESP", "RE" ou "AMBOS"; da decisão: "RESP" ou "RE" (ou null se não souber).
5. efeito: "INADMITIR", "NEGAR_SEGUIMENTO", "SOBRESTAR", "RETRATACAO", "ADMITIR" ou "OUTRO".
6. situacao: "ATIVO" ou "SUPERADO".
7. data no formato AAAA-MM-DD, ou null. Campos sem informação: null (não omita os campos obrigatórios id, nome, grupo_id e texto).
8. fundamentos: dispositivos, súmulas e temas como aparecem nas decisões (ex.: "Súmula 7/STJ", "Tema 1.076/STJ", "art. 489, § 1º, do CPC").
9. palavras_chave: 3 a 10 expressões curtas que identificam a matéria do enunciado; elas são usadas para sugerir o enunciado em casos novos.
10. Não abrevie nem resuma o texto dos enunciados; o trecho da decisão deve ser literal.

Se o conteúdo não couber numa resposta, divida em partes, cada uma um JSON completo e válido no mesmo formato: a parte 1 com todos os grupos e enunciados (e decisões até onde couber); as demais só com "decisoes", continuando a numeração. Diga apenas "PARTE n DE m" fora do JSON, na linha anterior.`;
