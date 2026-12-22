import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { verificarPrazos } from '../shared/prazos';
import { chaveBase } from '../shared/precedentes';
import { verificarResultado } from '../shared/precedentes';
import type { EntradaBase } from '../shared/precedentesBase';
import {
  MAX_BYTES_REGISTRO,
  RegistroAtualizacaoSchema,
  RegistroNovoSchema,
  resumirAlteracoes,
  validarCNJ,
  type Autor,
  type Caso,
  type RegistroDados,
  ehAgente,
  ehAssistente,
  numeroDe,
  materiaDe,
} from '../shared/registro';
import { consolidar, regrasEstruturais } from '../shared/agenteChecagens';
import { EntradasPrazoSchema } from '../shared/schema';
import { relatorioDivergencias, type RegistroParaRelatorio } from '../shared/divergencias';
import { aplicarEdicao, EdicaoDecisaoSchema, exameCompleto, filtrarDecisoes, FiltroDecisoesSchema, indiceDecisoes, montarDecisao, type Decisao } from '../shared/decisoes';
import { alteracoesDetalhadas } from '../shared/trilha';
import type { Store } from './store/types';

/**
 * Forma canônica de um registro: os campos DERIVADOS (prazos e verificação de precedentes) são sempre
 * recalculados no servidor a partir dos dados extraídos/cadastrados e da base compartilhada, de modo que
 * todos os usuários vejam o mesmo resultado, qualquer que seja o cliente que gravou.
 */
export function canonizar(dados: RegistroDados, baseCompartilhada: EntradaBase[]): RegistroDados {
  // formato do agente: a consolidação é recalculada a partir da análise, da verificação e das checagens gravadas
  // (as regras estruturais são refeitas)
  if (ehAssistente(dados)) return dados;
  if (ehAgente(dados)) {
    // a conferência literal foi retirada: resultados dela gravados em registros antigos são descartados
    const afirmacoes = Object.fromEntries(Object.entries(dados.checagens.afirmacoes).map(([id, { literal: _l, localizacaoEncontrada: _e, ...resto }]) => [id, resto]));
    const checagens = { ...dados.checagens, afirmacoes, incoerenciasEstruturais: regrasEstruturais(dados.analise) };
    return { ...dados, checagens, consolidacao: consolidar(dados.analise, checagens, dados.verificacao, dados.resolucoes, { semVerificador: dados.semVerificador }) };
  }
  const entradasPrazo = EntradasPrazoSchema.parse(dados.entradasPrazo ?? {});
  const base: RegistroDados = { ...dados, entradasPrazo };
  return {
    ...base,
    verificacoes: verificarPrazos(base, entradasPrazo),
    precedentes: verificarResultado(base, { baseCustom: baseCompartilhada, anteriores: dados.precedentes }),
  };
}

const autorDe = (req: Request): Autor => ({ id: req.usuario!.id, nome: req.usuario!.nome });
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const ROTULO_STATUS: Record<string, string> = { em_analise: 'Em análise', revisado: 'Revisado', concluido: 'Concluído' };

export function criarRotasCasos(store: Store) {
  let cacheBase: { itens: EntradaBase[]; ate: number } | null = null;
  const baseCompartilhada = async () => {
    if (cacheBase && cacheBase.ate > Date.now()) return cacheBase.itens;
    const itens = await store.base.listar();
    cacheBase = { itens, ate: Date.now() + 15_000 };
    return itens;
  };
  const invalidarBase = () => (cacheBase = null);

  // banco de decisões: lido inteiro e filtrado em memória (cache curto; invalidado a cada gravação)
  let cacheDecisoes: { itens: Decisao[]; ate: number } | null = null;
  const decisoes = async () => {
    if (cacheDecisoes && cacheDecisoes.ate > Date.now()) return cacheDecisoes.itens;
    const itens = await store.decisoes.listar();
    cacheDecisoes = { itens, ate: Date.now() + 15_000 };
    return itens;
  };
  /** Ao concluir um registro do assistente, se a pessoa escolher, a decisão entra (ou é regerada) no banco, sem o nome das partes. */
  const incluirNoBanco = async (caso: Caso, autor: Autor) => {
    if (caso.status !== 'concluido' || !ehAssistente(caso.dados) || !exameCompleto(caso.dados)) return;
    await store.decisoes.salvar(montarDecisao(caso.id, caso.numeroProcesso, caso.dados, autor, new Date().toISOString()));
    cacheDecisoes = null;
  };

  const validar = <S extends typeof RegistroNovoSchema | typeof RegistroAtualizacaoSchema>(corpo: unknown, esquema: S, res: Response): z.infer<S> | null => {
    if (JSON.stringify(corpo ?? {}).length > MAX_BYTES_REGISTRO * 1.2) {
      res.status(413).json({ error: 'Registro grande demais.' });
      return null;
    }
    // campos derivados enviados pelo cliente são ignorados: o servidor os recalcula
    const bruto = structuredClone(corpo ?? {}) as { dados?: { verificacoes?: unknown } };
    if (bruto.dados && typeof bruto.dados === 'object') delete bruto.dados.verificacoes;
    const p = esquema.safeParse(bruto);
    if (!p.success) {
      res.status(400).json({ error: `Dados inválidos: ${p.error.issues[0]?.path.join('.') || 'raiz'}: ${p.error.issues[0]?.message}` });
      return null;
    }
    const cnj = validarCNJ(numeroDe((p.data as { dados: RegistroDados }).dados));
    if (!cnj.valido) {
      res.status(400).json({ error: cnj.motivo, codigo: 'numero_invalido' });
      return null;
    }
    return p.data as z.infer<S>;
  };

  const casos = Router();

  casos.get('/', async (req, res) => {
    const busca = String(req.query.busca ?? '').trim().toLowerCase();
    const todos = await store.casos.listar(500);
    const dig = busca.replace(/\D/g, '');
    const lista = busca
      ? todos.filter((c) => (dig.length >= 4 && c.numeroProcesso.replace(/\D/g, '').includes(dig)) || c.materia.toLowerCase().includes(busca) || c.atualizadoPor.nome.toLowerCase().includes(busca))
      : todos;
    res.json({ casos: lista.slice(0, 200) });
  });

  casos.post('/', async (req, res) => {
    const corpo = validar(req.body, RegistroNovoSchema, res);
    if (!corpo) return;
    const dados = canonizar(corpo.dados, await baseCompartilhada());
    if (JSON.stringify(dados).length > MAX_BYTES_REGISTRO) return res.status(413).json({ error: 'Registro grande demais.' });
    const agora = new Date().toISOString();
    const autor = autorDe(req);
    const caso: Caso = {
      id: crypto.randomUUID(),
      numeroProcesso: numeroDe(dados),
      materia: materiaDe(dados),
      status: corpo.status ?? 'em_analise',
      versao: 1,
      criadoPor: autor,
      criadoEm: agora,
      atualizadoPor: autor,
      atualizadoEm: agora,
      dados,
    };
    const r = await store.casos.criar(caso);
    if (!r.ok) {
      return res.status(409).json({ error: 'Já existe um registro para este número de processo.', codigo: 'numero_duplicado', existente: r.existente });
    }
    if (corpo.incluirNoBanco) await incluirNoBanco(r.caso, autor);
    res.status(201).json({ caso: r.caso });
  });

  casos.get('/:id', async (req, res) => {
    const c = await store.casos.obter(req.params.id);
    if (!c) return res.status(404).json({ error: 'Registro não encontrado.' });
    res.json({ caso: c });
  });

  casos.put('/:id', async (req, res) => {
    const corpo = validar(req.body, RegistroAtualizacaoSchema, res);
    if (!corpo) return;
    const base = await baseCompartilhada();
    const dados = canonizar(corpo.dados, base);
    if (JSON.stringify(dados).length > MAX_BYTES_REGISTRO) return res.status(413).json({ error: 'Registro grande demais.' });
    const autor = autorDe(req);

    let concluiu = false;
    const r = await store.casos.atualizar(req.params.id, corpo.baseVersao, (atual) => {
      const status = corpo.status ?? atual.status;
      concluiu = false;
      if (igual(dados, atual.dados) && status === atual.status) return null; // nada mudou: não gera versão
      const resumo = resumirAlteracoes(atual.dados, dados);
      if (status !== atual.status) resumo.push(`Status: ${atual.status} → ${status}`);
      concluiu = status === 'concluido' && atual.status !== 'concluido';
      const alteracoes = ehAssistente(atual.dados) && ehAssistente(dados) ? alteracoesDetalhadas(atual.dados, dados) : [];
      if (status !== atual.status) alteracoes.push({ campo: 'Situação', de: ROTULO_STATUS[atual.status], para: ROTULO_STATUS[status] });
      return {
        resumo: resumo.length ? resumo : ['Dados recalculados'],
        alteracoes,
        caso: { ...atual, numeroProcesso: numeroDe(dados), materia: materiaDe(dados), status, versao: atual.versao + 1, atualizadoPor: autor, atualizadoEm: new Date().toISOString(), dados },
      };
    });
    if (r.ok) {
      if (concluiu && corpo.incluirNoBanco) await incluirNoBanco(r.caso, autor);
      return res.json({ caso: r.caso });
    }
    if (r.motivo === 'nao_encontrado') return res.status(404).json({ error: 'Registro não encontrado.' });
    if (r.motivo === 'numero_duplicado') return res.status(409).json({ error: 'Já existe outro registro com este número de processo.', codigo: 'numero_duplicado', existente: r.existente });
    return res.status(409).json({ error: 'Outro usuário alterou este registro.', codigo: 'conflito', atual: r.atual });
  });

  casos.delete('/:id', async (req, res) => {
    const c = await store.casos.obter(req.params.id);
    if (!c) return res.status(404).json({ error: 'Registro não encontrado.' });
    if (req.usuario!.papel !== 'admin' && c.criadoPor.id !== req.usuario!.id) {
      return res.status(403).json({ error: 'Apenas o autor do registro ou um administrador pode excluí-lo.' });
    }
    await store.casos.excluir(req.params.id);
    res.json({ ok: true });
  });

  casos.get('/:id/historico', async (req, res) => res.json({ historico: await store.casos.historico(req.params.id) }));

  casos.get('/:id/historico/:versao', async (req, res) => {
    const d = await store.casos.versao(req.params.id, Number(req.params.versao));
    if (!d) return res.status(404).json({ error: 'Versão não encontrada.' });
    res.json({ dados: d });
  });

  // --- base compartilhada de súmulas/temas -------------------------------------------------------------
  const base = Router();
  const EntradaSchema = z.object({
    tipo: z.enum(['sumula', 'sumula_vinculante', 'tema']),
    tribunal: z.enum(['STJ', 'STF']),
    numero: z.string().regex(/^\d{1,4}$/),
    enunciado: z.string().trim().min(5).max(4000),
    situacao: z.enum(['vigente', 'cancelada', 'superada']),
    palavrasChave: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  });

  base.get('/', async (_req, res) => res.json({ entradas: await store.base.listar() }));

  base.post('/', async (req, res) => {
    const p = z.object({ entradas: z.array(EntradaSchema).min(1).max(500) }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Entrada inválida: ' + (p.error.issues[0]?.message ?? '') });
    const autor = autorDe(req);
    const agora = new Date().toISOString();
    for (const e of p.data.entradas) {
      await store.base.salvar({ ...e, tribunal: e.tipo === 'sumula_vinculante' ? 'STF' : e.tribunal, fonte: 'usuario', atualizadoPor: autor, atualizadoEm: agora });
    }
    invalidarBase();
    res.json({ entradas: await store.base.listar() });
  });

  base.delete('/', async (req, res) => {
    if (req.usuario!.papel !== 'admin') return res.status(403).json({ error: 'Apenas administradores removem entradas da base.' });
    const p = z.object({ tipo: z.enum(['sumula', 'sumula_vinculante', 'tema']), tribunal: z.enum(['STJ', 'STF']), numero: z.string() }).safeParse(req.query);
    if (!p.success) return res.status(400).json({ error: 'Parâmetros inválidos.' });
    await store.base.excluir(chaveBase(p.data));
    invalidarBase();
    res.json({ entradas: await store.base.listar() });
  });

  // --- relatório de divergências (IA × conferência da equipe) ------------------------------------------
  const relatorios = Router();
  relatorios.get('/divergencias', async (req, res) => {
    const p = z
      .object({ dias: z.coerce.number().int().min(0).max(3650).default(0), situacao: z.enum(['todas', 'revisados']).default('todas') })
      .safeParse(req.query);
    if (!p.success) return res.status(400).json({ error: 'Parâmetros inválidos.' });
    const desde = p.data.dias ? Date.now() - p.data.dias * 86_400_000 : 0;
    const resumos = (await store.casos.listar(500)).filter(
      (c) => Date.parse(c.criadoEm) >= desde && (p.data.situacao === 'todas' || c.status !== 'em_analise'),
    );
    const registros: RegistroParaRelatorio[] = [];
    for (let i = 0; i < resumos.length; i += 10) {
      const lote = await Promise.all(resumos.slice(i, i + 10).map((c) => store.casos.obter(c.id)));
      for (const c of lote) if (c && ehAssistente(c.dados)) registros.push({ casoId: c.id, processo: c.numeroProcesso, dados: c.dados });
    }
    res.json({ relatorio: relatorioDivergencias(registros), geradoEm: new Date().toISOString() });
  });

  // --- banco de decisões aprovadas -----------------------------------------------------------------------
  const banco = Router();
  banco.get('/', async (req, res) => {
    const f = FiltroDecisoesSchema.safeParse(req.query);
    if (!f.success) return res.status(400).json({ error: 'Filtro inválido.' });
    const achadas = filtrarDecisoes(await decisoes(), f.data);
    res.json({ total: achadas.length, decisoes: achadas.slice(0, 100) });
  });
  banco.get('/indice', async (_req, res) => res.json({ indice: indiceDecisoes(await decisoes()) }));
  banco.get('/:id', async (req, res) => {
    const d = await store.decisoes.obter(req.params.id);
    if (!d) return res.status(404).json({ error: 'Decisão não encontrada.' });
    res.json({ decisao: d });
  });
  /** Quem aprovou edita a própria decisão; o administrador edita todas. */
  banco.put('/:id', async (req, res) => {
    const e = EdicaoDecisaoSchema.safeParse(req.body);
    if (!e.success) return res.status(400).json({ error: `Dados inválidos: ${e.error.issues[0]?.path.join('.')}: ${e.error.issues[0]?.message}` });
    const d = await store.decisoes.obter(req.params.id);
    if (!d) return res.status(404).json({ error: 'Decisão não encontrada.' });
    if (req.usuario!.papel !== 'admin' && d.aprovadoPor.id !== req.usuario!.id) return res.status(403).json({ error: 'Só quem aprovou a decisão ou um administrador pode editá-la.' });
    const nova = aplicarEdicao(d, e.data, autorDe(req), new Date().toISOString());
    await store.decisoes.salvar(nova);
    cacheDecisoes = null;
    res.json({ decisao: nova });
  });
  banco.delete('/:id', async (req, res) => {
    if (req.usuario!.papel !== 'admin') return res.status(403).json({ error: 'Apenas administradores removem decisões do banco.' });
    if (!(await store.decisoes.excluir(req.params.id))) return res.status(404).json({ error: 'Decisão não encontrada.' });
    cacheDecisoes = null;
    res.json({ ok: true });
  });

  return { casos, base, relatorios, banco };
}
