import { z } from 'zod';

/**
 * Formato do agente de admissibilidade v2 (server/agente/especificacao.md): saída do analista ("analise"), do
 * verificador ("verificacao"), as checagens feitas por código e a consolidação. O JSON Schema anexado aos prompts é o
 * do próprio documento; este arquivo valida as respostas e dá os tipos ao restante do sistema.
 */

// textos longos são aparados (os registros na nuvem têm teto de tamanho)
const txt = (max: number) => z.string().transform((s) => s.slice(0, max));
const opt = (max: number) => txt(max).nullish();
const ids = z.array(z.string().max(12)).max(60).nullish();

export const CATEGORIAS_AFIRMACAO = ['CONTEUDO_ACORDAO', 'CONTEUDO_RECURSO', 'CONTEUDO_CONTRARRAZOES', 'FATO_PROCESSUAL', 'NORMA', 'SUMULA', 'TEMA', 'PRECEDENTE', 'OUTRO'] as const;

export const AfirmacaoSchema = z.object({
  id: z.string().regex(/^A\d{3}$/, 'id de afirmação deve ser A seguido de 3 dígitos (ex.: A001)'),
  texto: txt(2000),
  categoria: z.enum(CATEGORIAS_AFIRMACAO).nullish(),
  tipo_origem: z.enum(['AUTOS', 'WEB_OFICIAL']),
  autos: z.object({ documento: opt(200), localizacao: opt(200), trecho_literal: opt(400) }).nullish(),
  web: z.object({ url: opt(1000), data_consulta: opt(40), trecho_literal: opt(600) }).nullish(),
});

export const STATUS_CHECKLIST = ['ATENDIDO', 'NAO_ATENDIDO', 'NAO_SE_APLICA', 'NAO_ANALISADO_ARRASTO', 'PENDENTE'] as const;
export const ItemChecklistSchema = z.object({
  codigo: z.string().max(12),
  recurso_id: z.string().max(40).nullish(),
  capitulo_id: z.string().max(40).nullish(),
  status: z.enum(STATUS_CHECKLIST),
  fundamentacao: txt(3000),
  afirmacoes_ids: ids,
});

export const RESULTADOS_CAPITULO = ['ADMISSIVEL', 'INADMISSIVEL', 'NEGATIVA_SEGUIMENTO', 'SOBRESTAMENTO', 'RETRATACAO', 'NAO_ANALISADO_ARRASTO', 'PENDENTE'] as const;
export type ResultadoCapitulo = (typeof RESULTADOS_CAPITULO)[number];

export const ObiceSchema = z.object({ descricao: txt(1500), fundamento_legal: opt(300), afirmacoes_ids: z.array(z.string().max(12)).max(40) });

export const CapituloSchema = z.object({
  id: z.string().max(40),
  recurso_id: z.string().max(40),
  questao: txt(1500),
  dispositivos_indicados: z.array(txt(200)).max(40).nullish(),
  alineas: z.array(txt(40)).max(6).nullish(),
  localizacao_no_recurso: opt(200),
  resultado: z.enum(RESULTADOS_CAPITULO),
  obices: z.array(ObiceSchema).max(20).nullish(),
  tese_aplicada: opt(2000),
  afirmacoes_ids_essenciais: ids,
});

export const PROVIDENCIAS = ['ADMITIR', 'ADMITIR_COM_NEGATIVA_PARCIAL', 'INADMITIR', 'INADMITIR_E_NEGAR_SEGUIMENTO', 'NEGAR_SEGUIMENTO', 'SOBRESTAR', 'RETRATACAO', 'INDEFINIDO'] as const;
export type Providencia = (typeof PROVIDENCIAS)[number];

export const RecursoSchema = z.object({
  id: z.string().max(40),
  tipo: z.enum(['RESP', 'RE', 'RESP_ADESIVO', 'RE_ADESIVO']),
  recorrente: opt(300),
  requisitos_globais: z
    .object({
      cabimento: opt(1500),
      topico_relevancia: z.enum(['PRESENTE', 'AUSENTE', 'MANIFESTAMENTE_VAZIO', 'NAO_EXIGIVEL', 'NAO_SE_APLICA', 'PENDENTE']).nullish(),
      preliminar_rg: z.enum(['PRESENTE', 'AUSENTE', 'NAO_SE_APLICA', 'PENDENTE']).nullish(),
      afirmacoes_ids: ids,
    })
    .nullish(),
  providencia: z.enum(PROVIDENCIAS),
  capitulo_que_justifica_admissao: z.string().max(40).nullish(),
  capitulos: z.array(CapituloSchema).max(40),
  confianca: z.enum(['ALTO', 'MEDIO', 'BAIXO']).nullish(),
  justificativa_confianca: opt(1500),
});

export const AnaliseSchema = z.object({
  escopo_invalido: z.boolean(),
  motivo_escopo_invalido: opt(1000),
  ficha: z
    .object({
      numero_processo: opt(40),
      orgao_julgador: opt(300),
      data_publicacao_acordao: opt(20),
      data_publicacao_acordao_embargos: opt(20),
      afirmacoes_ids: ids,
    })
    .nullish(),
  recursos: z.array(RecursoSchema).max(10),
  contrarrazoes_preliminares: z.array(z.object({ preliminar: opt(1000), resposta: opt(2000), afirmacoes_ids: ids })).max(20).nullish(),
  afirmacoes: z.array(AfirmacaoSchema).max(250),
  checklist: z.array(ItemChecklistSchema).max(200),
  minuta: z.object({ ementa: opt(3000), texto: txt(60_000) }),
  autoavaliacao: z
    .object({
      pendencias: z.array(txt(600)).max(40).nullish(),
      fontes_problematicas: z.array(txt(600)).max(40).nullish(),
      riscos: z.array(txt(600)).max(40).nullish(),
      alertas: z.array(txt(600)).max(40).nullish(),
    })
    .nullish(),
});
export type Analise = z.infer<typeof AnaliseSchema>;
export type Afirmacao = z.infer<typeof AfirmacaoSchema>;
export type Capitulo = z.infer<typeof CapituloSchema>;
export type RecursoAgente = z.infer<typeof RecursoSchema>;

export const STATUS_VERIFICACAO = ['CONFIRMADO', 'CONFIRMADO_COM_AJUSTE', 'DIVERGENTE', 'DESATUALIZADO', 'NAO_LOCALIZADO', 'FONTE_NAO_OFICIAL', 'NAO_CONFIRMADO'] as const;
export type StatusVerificacao = (typeof STATUS_VERIFICACAO)[number];

export const VerificacaoSchema = z.object({
  afirmacoes: z
    .array(
      z.object({
        id: z.string().max(12),
        status: z.enum(STATUS_VERIFICACAO),
        observacao: txt(1500),
        correcao: opt(1500),
        url_confirmacao_independente: opt(1000),
      }),
    )
    .max(250),
  providencias: z
    .array(z.object({ recurso_id: z.string().max(40), classificacao: z.enum(['SUSTENTADA', 'PARCIALMENTE_SUSTENTADA', 'NAO_SUSTENTADA']), motivo: txt(1500) }))
    .max(10),
  incoerencias: z.array(txt(1000)).max(60),
  alertas: z.array(txt(600)).max(40).nullish(),
});
export type Verificacao = z.infer<typeof VerificacaoSchema>;

// --- Etapa 2: checagens por código --------------------------------------------------------------

export const CHECAGEM_LITERAL = ['literal_ok', 'literal_ok_outra_localizacao', 'literal_falhou', 'literal_nao_verificavel'] as const;
export type ChecagemLiteral = (typeof CHECAGEM_LITERAL)[number];

export const ChecagensCodigoSchema = z.object({
  /** Por afirmação web: domínio e conferência na base do STJ. ("literal" só existe em registros antigos: não é mais produzido nem usado.) */
  afirmacoes: z.record(
    z.string(),
    z.object({
      literal: z.enum(CHECAGEM_LITERAL).optional(),
      localizacaoEncontrada: z.string().max(200).optional(),
      dominio: z.enum(['oficial', 'fonte_nao_oficial', 'sem_url']).optional(),
      /** Confirmada por código na base oficial de temas do STJ (dados abertos). */
      baseStj: z.boolean().optional(),
      /** Mesma URL e trecho de uma fonte que o verificador confirmou nos últimos 90 dias (data da confirmação). */
      fonteConfirmada: z.string().max(40).optional(),
    }),
  ),
  marcadoresInexistentes: z.array(z.string().max(12)).max(100),
  citacoesSemMarcador: z.array(z.string().max(200)).max(100),
  /** Violações das regras estruturais (4.4.5), por recurso. */
  incoerenciasEstruturais: z.array(z.object({ recurso_id: z.string().max(40), regra: z.string().max(500) })).max(60),
});
export type ChecagensCodigo = z.infer<typeof ChecagensCodigoSchema>;

// --- Etapa 4: consolidação ----------------------------------------------------------------------

export const SituacaoGeralSchema = z.enum(['BLOQUEADO', 'REVISAO_COM_DESTAQUES', 'PRONTO_PARA_REVISAO']);
export type SituacaoGeral = z.infer<typeof SituacaoGeralSchema>;

/** Hash curto e estável de um texto (chave de inconsistências que só têm texto). */
export function hashTexto(t: string): string {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const TIPOS_DESTAQUE = ['afirmacao', 'capitulo', 'admissao', 'classificacao', 'estrutural', 'verificador', 'marcador', 'citacao', 'sem_verificacao', 'outro'] as const;
export type TipoDestaque = (typeof TIPOS_DESTAQUE)[number];

/** Inconsistência a resolver (ou já resolvida) pelo assessor. */
export const DestaqueSchema = z.object({
  chave: z.string().max(300),
  tipo: z.enum(TIPOS_DESTAQUE),
  texto: z.string().max(1000),
  recurso_id: z.string().max(40).optional(),
  afirmacao_id: z.string().max(12).optional(),
  resolvido: z.boolean(),
  /** Pode ser marcada como resolvida diretamente (as de capítulo se resolvem pelas afirmações ou pela providência). */
  resolvivel: z.boolean(),
});
export type Destaque = z.infer<typeof DestaqueSchema>;

const destaqueAntigo = z.string().transform((t): Destaque => ({ chave: `outro:${hashTexto(t)}`, tipo: 'outro', texto: t.slice(0, 1000), resolvido: false, resolvivel: true }));

export const ConsolidacaoSchema = z.object({
  situacao: SituacaoGeralSchema,
  /** Afirmação utilizável na minuta? E o motivo, quando não for. */
  afirmacoes: z.record(
    z.string(),
    z.object({ utilizavel: z.boolean(), destaque: z.enum(['removida', 'nao_confirmada']).optional(), motivo: z.string().max(600).optional(), manual: z.boolean().optional() }),
  ),
  recursos: z.array(
    z.object({
      recurso_id: z.string().max(40),
      providenciaOriginal: z.enum(PROVIDENCIAS),
      /** Antes de uma eventual decisão manual. */
      providenciaConsolidada: z.enum(PROVIDENCIAS).optional(),
      providencia: z.enum(PROVIDENCIAS),
      manual: z.boolean().optional(),
      capituloQueJustifica: z.string().max(40).nullish(),
      capitulos: z.array(z.object({ id: z.string().max(40), resultado: z.enum(RESULTADOS_CAPITULO), obicesUtilizaveis: z.number().int(), obicesDescartados: z.number().int() })),
      classificacaoVerificador: z.enum(['SUSTENTADA', 'PARCIALMENTE_SUSTENTADA', 'NAO_SUSTENTADA']).optional(),
    }),
  ),
  /** Registros gravados antes das resoluções manuais tinham só o texto. */
  destaques: z.array(z.union([DestaqueSchema, destaqueAntigo])).max(300),
  /** Minuta com os trechos não utilizáveis removidos ou marcados (⚠). */
  minuta: z.string().max(80_000),
});
export type Consolidacao = z.infer<typeof ConsolidacaoSchema>;

// --- Resoluções manuais ------------------------------------------------------------------------

const ResolucaoBase = z.object({ nota: z.string().max(1000).default(''), por: z.string().max(120), em: z.string().max(40) });
export const ResolucoesSchema = z.object({
  /** Afirmação conferida pelo assessor: vale como confirmada ou descartada. */
  afirmacoes: z.record(z.string().max(12), ResolucaoBase.extend({ decisao: z.enum(['confirmar', 'descartar']) })).default({}),
  /** Inconsistência marcada como resolvida (pela chave do destaque). */
  inconsistencias: z.record(z.string().max(300), ResolucaoBase).default({}),
  /** Providência definida pelo assessor para o recurso. */
  providencias: z.record(z.string().max(40), ResolucaoBase.extend({ providencia: z.enum(PROVIDENCIAS) })).default({}),
});
export type Resolucoes = z.infer<typeof ResolucoesSchema>;
export const RESOLUCOES_VAZIAS: Resolucoes = { afirmacoes: {}, inconsistencias: {}, providencias: {} };

// --- Resultado completo (registro v2) -----------------------------------------------------------

export const DocumentoAgenteSchema = z.object({ id: z.string().max(10), nome: z.string().max(300), papel: z.string().max(40), paginas: z.number().int().optional() });

export const ResultadoAgenteSchema = z.object({
  versao: z.literal(2),
  documentos: z.array(DocumentoAgenteSchema).max(30),
  analise: AnaliseSchema,
  verificacao: VerificacaoSchema.nullish(),
  checagens: ChecagensCodigoSchema,
  consolidacao: ConsolidacaoSchema,
  /** Inconsistências resolvidas manualmente pelo assessor. */
  resolucoes: z.lazy(() => ResolucoesSchema).optional(),
  /** Minuta editada pelo assessor (substitui a consolidada na tela, no PDF e no Word). */
  minutaEditada: z.string().max(80_000).optional(),
  /** Enunciados da 1ª VP que o assessor vinculou a capítulos deste exame (shared/enunciados.ts). */
  enunciadosVinculados: z
    .array(z.object({ enunciado_id: z.string().max(40), recurso_id: z.string().max(40), capitulo_id: z.string().max(40), por: z.string().max(120), em: z.string().max(40) }))
    .max(100)
    .optional(),
  /** Exame só com o analista, por escolha do usuário (sem verificador independente). */
  semVerificador: z.boolean().optional(),
  /** O motor pesquisou nas fontes oficiais (web) nesta análise? */
  pesquisaWeb: z.boolean().default(false),
  meta: z.object({
    provedor: z.string().max(20),
    modelo: z.string().max(80),
    /** Quem fez cada papel (podem ser fornecedores diferentes, inclusive o Copilot pela pasta do OneDrive). */
    motores: z
      .object({
        analista: z.object({ provedor: z.string().max(20), modelo: z.string().max(80) }),
        verificador: z.object({ provedor: z.string().max(20), modelo: z.string().max(80) }),
      })
      .optional(),
    geradoEm: z.string().max(40),
    baseStjEm: z.string().max(40).optional(),
    /** Uso informado pela API em cada chamada e o custo calculado com a tabela de preços (shared/custos.ts). */
    custo: z
      .object({
        chamadas: z
          .array(
            z.object({
              etapa: z.string().max(40),
              modelo: z.string().max(80),
              entrada: z.number(),
              saida: z.number(),
              cacheGravado: z.number(),
              cacheLido: z.number(),
              buscas: z.number(),
              paginas: z.number(),
              usd: z.number().nullable(),
            }),
          )
          .max(20),
        totalUsd: z.number().nullable(),
        estimativa: z.object({ minimo: z.number(), maximo: z.number() }).optional(),
        segundos: z.number().optional(),
      })
      .optional(),
  }),
});
export type ResultadoAgente = z.infer<typeof ResultadoAgenteSchema>;

// --- Rótulos ------------------------------------------------------------------------------------

export const ROTULO_PROVIDENCIA: Record<Providencia, string> = {
  ADMITIR: 'Admitir',
  ADMITIR_COM_NEGATIVA_PARCIAL: 'Admitir, com negativa de seguimento parcial',
  INADMITIR: 'Inadmitir',
  INADMITIR_E_NEGAR_SEGUIMENTO: 'Inadmitir e negar seguimento',
  NEGAR_SEGUIMENTO: 'Negar seguimento',
  SOBRESTAR: 'Sobrestar',
  RETRATACAO: 'Encaminhar para retratação',
  INDEFINIDO: 'Indefinido',
};

export const ROTULO_RESULTADO_CAPITULO: Record<ResultadoCapitulo, string> = {
  ADMISSIVEL: 'Admissível',
  INADMISSIVEL: 'Inadmissível',
  NEGATIVA_SEGUIMENTO: 'Negativa de seguimento',
  SOBRESTAMENTO: 'Sobrestamento',
  RETRATACAO: 'Retratação',
  NAO_ANALISADO_ARRASTO: 'Sobe por arrasto',
  PENDENTE: 'Pendente',
};

export const ROTULO_STATUS_VERIFICACAO: Record<StatusVerificacao, string> = {
  CONFIRMADO: 'Confirmada',
  CONFIRMADO_COM_AJUSTE: 'Confirmada com ajuste',
  DIVERGENTE: 'Divergente',
  DESATUALIZADO: 'Desatualizada',
  NAO_LOCALIZADO: 'Não localizada',
  FONTE_NAO_OFICIAL: 'Fonte não oficial',
  NAO_CONFIRMADO: 'Não confirmada',
};

export const ROTULO_SITUACAO: Record<SituacaoGeral, string> = {
  BLOQUEADO: 'Bloqueado: há recurso sem providência sustentada',
  REVISAO_COM_DESTAQUES: 'Resolver as inconsistências',
  PRONTO_PARA_REVISAO: 'Pronto para revisão',
};

export const ROTULO_TIPO_RECURSO: Record<RecursoAgente['tipo'], string> = {
  RESP: 'Recurso especial',
  RE: 'Recurso extraordinário',
  RESP_ADESIVO: 'Recurso especial adesivo',
  RE_ADESIVO: 'Recurso extraordinário adesivo',
};

/** Títulos dos blocos do checklist (seção 6 da especificação). */
export const BLOCOS_CHECKLIST: Record<string, string> = {
  A: 'Identificação',
  B: 'Requisitos do recurso como um todo',
  C: 'Precedentes qualificados',
  D: 'Recurso especial',
  E: 'Recurso extraordinário',
  F: 'Contrarrazões',
  G: 'Decisão sugerida',
  H: 'Autoavaliação',
};

/** Domínios oficiais (E3), com subdomínios. */
export const DOMINIOS_OFICIAIS = ['planalto.gov.br', 'stj.jus.br', 'stf.jus.br', 'tjpr.jus.br', 'cnj.jus.br', 'in.gov.br'];
/** Lista explícita para allowed_domains das ferramentas de pesquisa (4.3). */
export const DOMINIOS_PESQUISA = [
  'planalto.gov.br',
  'www.planalto.gov.br',
  'stj.jus.br',
  'www.stj.jus.br',
  'scon.stj.jus.br',
  'processo.stj.jus.br',
  'stf.jus.br',
  'portal.stf.jus.br',
  'tjpr.jus.br',
  'www.tjpr.jus.br',
  'portal.tjpr.jus.br',
  'cnj.jus.br',
  'atos.cnj.jus.br',
  'in.gov.br',
  'www.in.gov.br',
];

export function dominioOficial(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    return /^https?:$/.test(u.protocol) && DOMINIOS_OFICIAIS.some((d) => h === d || h.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

/** Texto da minuta sem os marcadores [#Axxx] (para copiar, Word e PDF). */
export const semMarcadores = (t: string) => t.replace(/\s?\[#A\d{3}(?:\s*,\s*#?A\d{3})*\]/g, '');
