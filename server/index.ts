import { DIAS_PECAS_SERVIDOR } from '../shared/regras';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import './rotasAsync';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { custoParaLimite, TOKENS_POR_PAGINA_PDF, tokensDeTexto, USO_ZERO } from '../shared/custos';
import helmet from 'helmet';
import { AnalyzeRequestSchema, LIMITES, PROVEDORES, type AnalyzeRequest } from '../shared/schema';
import { RequisicaoInvalida } from './analyze';
import {
  IS_PROD,
  LOTE_PADRAO,
  MODELO_FIXO,
  PORT,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MIN,
  EXTENSAO_CHROME_IDS,
} from './config';
import { criarAuth, semearAdmin } from './auth';
import { criarRotasCasos } from './casos';
import { criarStore, type Store } from './store';
import { ProviderError } from './providers/types';
import { listarModelos } from './providers/modelos';
import { NOME_ZIP_EXTENSAO, ziparPasta } from './zip';
import { baixarLink, ErroLink } from './baixarLink';
import {
  chamarModelo,
  etapaAnalista,
  etapaChecagens,
  etapaConsolidar,
  etapaVerificador,
  pedidoCopilot,
  pedidoCorrecao,
  prepararContexto,
  resolverMotor,
  validarResposta,
  type Registro,
} from './agente/orquestrar';
import { z } from 'zod';
import { AnaliseSchema, VerificacaoSchema } from '../shared/agente';
import { niveisResolvidos, reserva } from './modelosNivel';
import { ETAPAS_ASSISTENTE, NIVEIS } from '../shared/modelos';
import { baseStj, configurarBaseStj, statusBaseStj } from './temasStj';
import { configurarFontesConfirmadas } from './fontesConfirmadas';
import { atualizarSumulasStj, configurarSumulasStj } from './sumulasStj';
import { atualizarJurisprudencia, avisosDasBases, configurarJurisprudenciaStj, PesquisaInvalida, pesquisarJurisprudencia, situacaoJurisprudencia } from './jurisprudenciaStj';
import { ORGAOS_JURIS } from '../shared/jurisprudenciaStj';
import { sumulasStj } from '../shared/sumulasStj';
import { buscarTemas, temaPorNumero } from '../shared/temasStj';
import { especificacao } from './agente/especificacao';
import { redigirSegredos } from './sanitize';
import { examinarRequisitos, iniciarExame, inicioDoLote, revisarExame, loteInicio, loteRequisitos, identificadoresNoPedido, type LoteCriado, type PedidoAssistente, PedidoAssistenteSchema, resultadoRetomado, verificarRequisitos } from './assistente';
import { cancelarLote, ID_LOTE, resultadoDoLote, resultadosDoLote } from './providers/claudeAgente';
import { PROMPTS_PADRAO } from '../shared/assistente';
import { exemploAssistente } from './exemploAssistente';
import { AlteracaoChaveGeralSchema, criarChaveGeral, mesAtual, RESERVA_USD, type Reserva } from './chaveGeral';
import { configurarNiveisPermitidos } from './modelosNivel';
import { medir } from './medidor';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Log estruturado (Cloud Logging). NUNCA registra conteúdo dos autos, chaves ou tokens. */
export function auditar(evento: Record<string, unknown>) {
  console.log(JSON.stringify({ severity: evento.ok === false ? 'WARNING' : 'INFO', ts: new Date().toISOString(), ...evento }));
}

const hashIp = (ip: string | undefined) => crypto.createHash('sha256').update(ip ?? '').digest('hex').slice(0, 12);

export function createApp(store: Store) {
  configurarBaseStj(store);
  configurarFontesConfirmadas(store);
  void configurarSumulasStj(store);
  configurarJurisprudenciaStj(store);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Cloud Run encaminha o IP real via X-Forwarded-For

  app.use(
    helmet({
      contentSecurityPolicy: IS_PROD
        ? {
            directives: {
              defaultSrc: ["'self'"],
              // WebAssembly do OCR e do leitor de PDF, que rodam no navegador
              scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:'],
              connectSrc: ["'self'"],
              objectSrc: ["'none'"],
              // pré-visualização dos PDFs anexados (blob: gerado no próprio navegador)
              frameSrc: ["'self'", 'blob:'],
              // só a extensão do Chrome pode abrir o sistema dentro de outra página (painel lateral)
              frameAncestors: ["'self'", ...EXTENSAO_CHROME_IDS.map((id) => `chrome-extension://${id}`)],
            },
          }
        : false,
      // frame-ancestors (CSP) já controla quem pode embutir; X-Frame-Options bloquearia a extensão
      frameguard: false,
    }),
  );

  const { autenticar, exigirAdmin, exigirAjax, auth, usuarios } = criarAuth(store);
  const chaveGeral = criarChaveGeral(store);
  configurarNiveisPermitidos(() => chaveGeral.niveisPermitidos());
  const rotas = criarRotasCasos(store, auditar);
  app.use('/api', exigirAjax);

  // O corpo só é lido depois de conferida a sessão: sem login, o máximo é o de uma tela de entrada.
  // Cloud Run limita a requisição a 32 MiB; 30 MB cobre os 22 MB de PDF em base64.
  const corpoPequeno = express.json({ limit: '32kb' });
  const corpoGrande = express.json({ limit: '30mb' });
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (/^\/auth\//i.test(req.path)) return corpoPequeno(req, res, next);
    return autenticar(req, res, (e?: unknown) => (e ? next(e) : corpoGrande(req, res, next)));
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/config', async (_req, res) => {
    res.json({
      autenticacao: true,
      serverKeys: await chaveGeral.provedores(),
      niveisPermitidos: await chaveGeral.niveisPermitidos(),
      provedores: PROVEDORES,
      modelosReserva: Object.fromEntries(PROVEDORES.map((p) => [p, Object.fromEntries(NIVEIS.map((n) => [n, MODELO_FIXO[p] ?? reserva(p, n)]))])),
      limites: LIMITES,
    });
  });

  app.use('/api/auth', auth);
  app.use('/api/usuarios', usuarios);
  // nomes da equipe, para escolher quem pode abrir um registro restrito
  app.get('/api/equipe', autenticar, async (_req, res) => res.json({ equipe: (await store.usuarios.listar()).filter((u) => u.ativo).map((u) => ({ id: u.id, nome: u.nome, papel: u.papel })) }));
  app.use('/api/casos', autenticar, rotas.casos);
  app.use('/api/relatorios', autenticar, rotas.relatorios);
  app.use('/api/decisoes', autenticar, rotas.banco);
  app.use('/api/base-precedentes', autenticar, rotas.base);

  // Preferências do usuário (motor de cada papel, níveis, instruções): ficam na conta, para valerem igualmente no site,
  // no painel lateral e na janela da extensão. Chaves de API nunca vêm para cá.
  const MotorPapelSchema = z.enum([...PROVEDORES, 'copilot']);
  const PreferenciasSchema = z.object({
    provider: z.enum(PROVEDORES).optional(),
    papeis: z.object({ analista: MotorPapelSchema, verificador: z.union([MotorPapelSchema, z.literal('nenhum')]) }).optional(),
    model: z.record(z.enum(PROVEDORES), z.string().regex(/^[\w.\-:/]{1,80}$/)).optional(),
    etapas: z.partialRecord(z.enum(['dados', ...ETAPAS_ASSISTENTE]), z.enum(['', ...NIVEIS])).optional(), // "dados": etapa que deixou de existir, ainda em contas antigas
    padroes: z.number().int().min(0).max(1000).optional(),
    usarChaveDoServidor: z.boolean().optional(),
    loteClaude: z.boolean().optional(),
    lembrarChaves: z.boolean().optional(),
    instrucoes: z.string().max(LIMITES.maxInstrucoes).optional(),
  });
  const arquivoPreferencias = (id: string) => `preferencias-${id.replace(/[^\w-]/g, '_')}.json`;
  app.get('/api/preferencias', autenticar, async (req: Request, res: Response) => {
    const g = await store.arquivos.ler(arquivoPreferencias(req.usuario!.id)).catch(() => null);
    if (!g) return res.json({ preferencias: null });
    try {
      const p = PreferenciasSchema.safeParse(JSON.parse(g.dados.toString('utf8')));
      res.json({ preferencias: p.success ? p.data : null, em: g.em });
    } catch {
      res.json({ preferencias: null });
    }
  });
  app.put('/api/preferencias', autenticar, async (req: Request, res: Response) => {
    const p = PreferenciasSchema.strip().safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const em = new Date().toISOString();
    await store.arquivos.gravar(arquivoPreferencias(req.usuario!.id), Buffer.from(JSON.stringify(p.data)), em);
    res.json({ ok: true, em });
  });

  // Caso de exemplo do assistente (formato atual).
  app.get('/api/sample-case', autenticar, (_req, res) => res.json({ data: exemploAssistente() }));

  const limiteModelos = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas consultas seguidas. Aguarde um minuto.' } });

  app.get('/api/instrucoes-padrao', autenticar, (_req, res) => res.json({ instrucoes: especificacao().analista }));

  app.post('/api/modelos', autenticar, limiteModelos, async (req: Request, res: Response) => {
    const provider = req.body?.provider;
    if (!PROVEDORES.includes(provider)) return res.status(400).json({ error: 'Motor de IA inválido.' });
    const apiKey = req.header('x-llm-api-key')?.trim() || (await chaveGeral.chave(provider));
    if (!apiKey) return res.status(400).json({ error: 'Informe a chave de API para consultar os modelos.' });
    if (apiKey.length < 8 || apiKey.length > 400 || /\s/.test(apiKey)) return res.status(400).json({ error: 'Chave de API em formato inválido.' });
    try {
      const [modelos, niveis] = await Promise.all([listarModelos(provider, apiKey), niveisResolvidos(provider, apiKey)]);
      res.json({ modelos, niveis });
    } catch (err) {
      const status = err instanceof ProviderError ? (err.status === 401 || err.status === 403 ? 400 : 502) : 500;
      res.status(status).json({ error: err instanceof ProviderError ? err.message : 'Erro ao consultar os modelos.' });
    }
  });

  // Base de temas do STJ (dados abertos): pesquisa por número ou por texto, para a tela de sobrestamento.
  app.get('/api/temas-stj', autenticar, async (req: Request, res: Response) => {
    const base = await baseStj();
    if (!base) return res.status(503).json({ error: 'A base de temas do STJ não está disponível agora. Tente de novo em alguns minutos.', ...statusBaseStj() });
    const numero = String(req.query.numero ?? '').replace(/\D/g, '').slice(0, 6);
    const q = String(req.query.q ?? '').slice(0, 2000);
    const pendentes = req.query.pendentes === '1';
    const temas = numero
      ? [temaPorNumero(base.indice, numero)].filter(Boolean).map((t) => ({ ...t!, pontuacao: 0 }))
      : q.trim().length >= 3
        ? buscarTemas(base.indice, q, { limite: 12, fases: pendentes ? ['pendente'] : ['pendente', 'julgado'] })
        : [];
    res.json({ atualizadaEm: base.atualizadaEm, temas });
  });

  // Súmulas do STJ: o navegador recebe a base atualizada pelo administrador quando ela for mais nova que a sua.
  app.get('/api/sumulas-stj', autenticar, (req: Request, res: Response) => {
    const { em, lista } = sumulasStj();
    const doCliente = String(req.query.em ?? '');
    res.json(em > doCliente ? { em, sumulas: lista } : { em });
  });

  // Pesquisa de jurisprudência do STJ (tela "Pesquisa"): por dispositivo, com palavras, órgão e período opcionais.
  const PesquisaJurisSchema = z.object({
    dispositivos: z.string().trim().min(1, 'Informe ao menos um dispositivo.').max(500),
    q: z.string().max(500).optional(),
    orgao: z.enum(ORGAOS_JURIS).optional().or(z.literal('').transform(() => undefined)),
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
    ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  });
  const limitePesquisa = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => (req as Request).usuario!.id, message: { error: 'Muitas pesquisas seguidas. Aguarde um minuto.' } });
  app.get('/api/jurisprudencia-stj', autenticar, limitePesquisa, async (req: Request, res: Response) => {
    const p = PesquisaJurisSchema.safeParse(req.query);
    if (!p.success) return invalido(res, p.error);
    try {
      const r = await pesquisarJurisprudencia(p.data);
      if (!r) return res.status(503).json({ error: 'A base de jurisprudência do STJ ainda não foi carregada. O administrador a carrega em Configurações → Bases do STJ.' });
      res.json(r);
    } catch (e) {
      if (e instanceof PesquisaInvalida) return res.status(400).json({ error: e.message });
      res.status(500).json({ error: 'Erro ao pesquisar a jurisprudência.' });
    }
  });

  // --- Bases oficiais do STJ: situação e atualização pelo administrador ----------------------------------------------
  const resumoSumulas = () => {
    const { em, lista } = sumulasStj();
    return { em, total: lista.length, canceladas: lista.filter((x) => x.situacao === 'cancelada').length, ultima: lista[lista.length - 1]?.numero ?? 0 };
  };
  app.get('/api/bases-stj/avisos', autenticar, async (_req: Request, res: Response) => {
    const j = await situacaoJurisprudencia();
    res.json({ avisos: avisosDasBases({ sumulas: sumulasStj().em, jurisprudencia: j.disponivel ? j.em : undefined }) });
  });
  app.get('/api/admin/bases-stj', autenticar, exigirAdmin, async (_req: Request, res: Response) => {
    res.json({ temas: statusBaseStj(), sumulas: resumoSumulas(), jurisprudencia: await situacaoJurisprudencia() });
  });
  app.post('/api/admin/sumulas-stj', autenticar, exigirAdmin, async (req: Request, res: Response) => {
    try {
      const r = await atualizarSumulasStj();
      auditar({ evento: 'sumulas_stj_atualizadas', usuario: req.usuario!.id, total: r.total, novas: r.novas.length });
      res.json({ resultado: r, sumulas: resumoSumulas() });
    } catch (e) {
      auditar({ evento: 'sumulas_stj_atualizacao_falhou', usuario: req.usuario!.id, ok: false });
      res.status(502).json({ error: redigirSegredos((e as Error).message || 'Não foi possível atualizar as súmulas.') });
    }
  });
  app.post('/api/admin/jurisprudencia-stj', autenticar, exigirAdmin, async (req: Request, res: Response) => {
    try {
      const r = await atualizarJurisprudencia();
      auditar({ evento: 'jurisprudencia_stj_atualizada', usuario: req.usuario!.id, processados: r.processados, pendentes: r.pendentes, falhas: r.falhas.length });
      res.json(r);
    } catch (e) {
      auditar({ evento: 'jurisprudencia_stj_atualizacao_falhou', usuario: req.usuario!.id, ok: false });
      res.status(502).json({ error: redigirSegredos((e as Error).message || 'Não foi possível atualizar a jurisprudência.') });
    }
  });

  // Links de PDF arrastados de outro site, com o sistema aberto fora da extensão do Chrome: o servidor baixa (só links públicos).
  const limiteLinks = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitos downloads seguidos. Aguarde um minuto.' } });
  app.post('/api/baixar-link', autenticar, limiteLinks, async (req: Request, res: Response) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.slice(0, 4000) : '';
    const nome = typeof req.body?.nome === 'string' ? req.body.nome.slice(0, 300) : undefined;
    if (!url) return res.status(400).json({ error: 'Informe o endereço.' });
    try {
      const r = await baixarLink(url, nome);
      res.set('x-nome-arquivo', encodeURIComponent(r.nome)).type('application/pdf').send(r.dados);
    } catch (e) {
      res.status(e instanceof ErroLink ? 422 : 502).json({ error: e instanceof ErroLink ? e.message : 'Não foi possível baixar o arquivo.' });
    }
  });

  const limiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MIN * 60_000,
    limit: RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: `Muitas análises em pouco tempo. Tente novamente em alguns minutos.` },
  });

  // --- Chave geral: situação para todos; configuração só para o administrador --------------------------------------
  app.get('/api/chave-geral', autenticar, async (req: Request, res: Response) => {
    res.json({ situacao: await chaveGeral.situacao(req.usuario!.id) });
  });
  app.get('/api/admin/chave-geral', autenticar, exigirAdmin, async (_req: Request, res: Response) => {
    const nomes = new Map((await store.usuarios.listar()).map((u) => [u.id, u.nome]));
    res.json({ chaveGeral: await chaveGeral.paraAdmin(nomes) });
  });
  app.put('/api/admin/chave-geral', autenticar, exigirAdmin, async (req: Request, res: Response) => {
    // o corpo pode conter chaves de API: nunca é registrado em log nem devolvido
    const p = AlteracaoChaveGeralSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    await chaveGeral.alterar(p.data, req.usuario!.nome);
    auditar({
      evento: 'chave_geral_alterada',
      usuario: req.usuario!.id,
      campos: Object.keys(p.data).filter((k) => k !== 'chaves'),
      chaves: Object.fromEntries(Object.entries(p.data.chaves ?? {}).map(([k, v]) => [k, v === null ? 'removida' : 'cadastrada'])),
    });
    const nomes = new Map((await store.usuarios.listar()).map((u) => [u.id, u.nome]));
    res.json({ chaveGeral: await chaveGeral.paraAdmin(nomes) });
  });

  /** Gasto de todos os usuários no mês e espaço ocupado pelos arquivos guardados. */
  app.get('/api/admin/uso', autenticar, exigirAdmin, async (req: Request, res: Response) => {
    const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.mes ?? '')) ? String(req.query.mes) : mesAtual();
    const [gasto, espaco] = await Promise.all([chaveGeral.gastoDeTodos(await store.usuarios.listar(), mes), store.espaco()]);
    res.json({ gasto, espaco: { ...espaco, dias: DIAS_PECAS_SERVIDOR } });
  });

  /** Custo previsto pelo tamanho do pedido, a preço de referência: é o que fica reservado enquanto ele roda. */
  const estimarPedidoUsd = (corpo: unknown): number => {
    const c = (corpo ?? {}) as { files?: unknown; pedido?: { files?: unknown } };
    const files = (Array.isArray(c.files) ? c.files : Array.isArray(c.pedido?.files) ? c.pedido.files : []) as Array<{ dataBase64?: unknown; textPreview?: unknown }>;
    const entrada = files.reduce((t, f) => t + (typeof f?.dataBase64 === 'string' ? Math.ceil((f.dataBase64.length * 0.75) / 60_000) * TOKENS_POR_PAGINA_PDF : tokensDeTexto(typeof f?.textPreview === 'string' ? f.textPreview.length : 0)), 8_000);
    return custoParaLimite('', { ...USO_ZERO, entrada, saida: 8_000 });
  };

  type Chave = { chave: string; doUsuario: boolean; geral: boolean };
  /** Chave do usuário (cabeçalho) ou a geral, validada; ou a mensagem de erro. */
  const chaveDe = async (req: Request, cabecalho: string, provider: (typeof PROVEDORES)[number]): Promise<Chave | { erro: string }> => {
    const doUsuario = req.header(cabecalho)?.trim();
    const chave = doUsuario || (await chaveGeral.chave(provider));
    if (!chave) return { erro: `Informe a chave de API do motor ${provider.toUpperCase()} nas configurações.` };
    if (chave.length < 8 || chave.length > 400 || /\s/.test(chave)) return { erro: 'Chave de API em formato inválido.' };
    return { chave, doUsuario: Boolean(doUsuario), geral: !doUsuario };
  };

  /** Cota da chave geral para o pedido (reserva antes de começar); null se o pedido só usa chaves do usuário. */
  type Cota = { reserva: Reserva; chaves: string[]; valor: number } | null;
  const abrirCota = async (req: Request, res: Response, ks: Array<Chave | undefined>): Promise<Cota | false> => {
    const gerais = ks.filter((k): k is Chave => Boolean(k?.geral)).map((k) => k.chave);
    if (!gerais.length) return null;
    const valor = Math.max(RESERVA_USD, estimarPedidoUsd(req.body));
    const r = await chaveGeral.reservar(req.usuario!.id, Date.now(), valor);
    if (!r.ok) {
      res.status(429).json({ error: r.erro, codigo: 'limite_chave_geral' });
      return false;
    }
    return { reserva: r.reserva, chaves: gerais, valor };
  };

  /** Resposta em NDJSON: etapas reais de progresso + resultado final, com pulso periódico que mantém a conexão viva. */
  async function emFluxo(
    req: Request,
    res: Response,
    meta: Record<string, unknown>,
    trabalho: (etapa: (m: string) => void, signal: AbortSignal, aoCriarLote: (id: string, modelo: string) => void) => Promise<Record<string, unknown>>,
    cota: Cota = null,
    etapaLote?: 'requisitos' | 'verificacao' | 'revisao',
  ) {
    const inicio = Date.now();
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    const enviar = (obj: unknown) => {
      if (!res.writableEnded) res.write(JSON.stringify(obj) + '\n');
    };
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    const base = { ...meta, usuario: req.usuario!.id, ip: hashIp(req.ip), ...(cota ? { chaveGeral: true } : {}) };
    const pulso = setInterval(() => enviar({ type: 'ping' }), 20_000);
    // lote retomável (assistente): o número vai para a tela e fica registrado; as rodadas são sequenciais, então só o
    // último lote criado pode estar pendente quando a conexão cai
    let ultimoLote: string | null = null;
    const registros: Promise<unknown>[] = [];
    const aoCriarLote = (id: string, modelo: string) => {
      if (!etapaLote || !ID_LOTE.test(id)) return;
      ultimoLote = id;
      enviar({ type: 'lote', id });
      const doc: RegistroLote = { usuario: req.usuario!.id, geral: Boolean(cota), modelo, etapa: etapaLote, em: new Date().toISOString(), mes: mesAtual() };
      registros.push(store.sistema.alterar(docLote(id), () => ({ valor: doc, resultado: undefined })).catch(() => undefined));
    };
    try {
      const m = await medir(cota?.chaves ?? [], () => trabalho((mensagem) => enviar({ type: 'stage', mensagem }), abort.signal, aoCriarLote));
      // a página fechou com um lote em curso: lança um valor provisório (zero, com a chave da pessoa), acertado quando o lote for retomado
      let provisorio = 0;
      if (abort.signal.aborted && ultimoLote) {
        await Promise.all(registros);
        // mesmo cancelado, o lote pode ter sido processado e cobrado: o previsto fica até o resultado ser buscado
        const valor = cota ? cota.valor : 0;
        provisorio = await store.sistema.alterar(docLote(ultimoLote), (atual) => {
          const r = atual as RegistroLote | null;
          if (!r || r.provisorio !== undefined) return { resultado: 0 };
          return { valor: { ...r, provisorio: valor }, resultado: valor };
        });
      }
      if (cota) await chaveGeral.liquidar(cota.reserva, m.usd + provisorio).catch(() => auditar({ evento: 'chave_geral_liquidacao_falhou', usuario: req.usuario!.id }));
      await chaveGeral.somarProprio(req.usuario!.id, m.usdProprio).catch(() => auditar({ evento: 'gasto_proprio_nao_registrado', usuario: req.usuario!.id }));
      if (m.erro !== undefined) throw m.erro;
      enviar({ type: 'result', ...m.resultado! });
      auditar({ ...base, ok: true, ms: Date.now() - inicio, ...(cota ? { usdChaveGeral: Math.round(m.usd * 10000) / 10000 } : {}) });
    } catch (err) {
      const msg = err instanceof RequisicaoInvalida || err instanceof ProviderError ? err.message : 'Erro interno ao processar a análise.';
      enviar({ type: 'error', error: redigirSegredos(msg) });
      auditar({ ...base, ok: false, ms: Date.now() - inicio, erro: err instanceof ProviderError ? `provider_${err.status}` : (err as Error)?.name });
    } finally {
      clearInterval(pulso);
      res.end();
    }
  }

  /** Registro de um lote retomável do assistente (sistema/lote-assistente-{id}); não guarda peças nem chaves. */
  interface RegistroLote {
    usuario: string;
    geral: boolean;
    modelo: string;
    etapa: 'inicio' | 'requisitos' | 'verificacao' | 'revisao';
    /** Lote por pasta: modelo de cada pedido do lote. */
    modelos?: Record<string, string>;
    em: string;
    mes: string;
    /** Valor lançado no consumo da chave geral quando a página fechou com o lote em curso. */
    provisorio?: number;
    /** O provisório já foi trocado pelo custo real. */
    acertado?: boolean;
    cancelado?: boolean;
  }
  const docLote = (id: string) => `lote-assistente-${id}`;

  /** Troca o valor provisório pelo custo real (uma única vez, mesmo com consultas simultâneas). */
  const acertarLote = async (id: string, usdReal: number) => {
    const r = await store.sistema.alterar(docLote(id), (atual) => {
      const x = atual as RegistroLote | null;
      if (!x || x.provisorio === undefined || x.acertado) return { resultado: null };
      return { valor: { ...x, acertado: true }, resultado: x };
    });
    if (r?.geral) await chaveGeral.ajustar(r.usuario, r.mes, usdReal - (r.provisorio ?? 0));
    else if (r) await chaveGeral.somarProprio(r.usuario, usdReal, r.mes);
  };

  const invalido = (res: Response, e: z.ZodError) => res.status(400).json({ error: e.issues[0]?.message ?? 'Requisição inválida.' });

  // --- Execução por etapas: usada quando um dos papéis é feito pelo Copilot (pasta do OneDrive) ---------------------

  const EtapaSchema = z.enum(['analista', 'verificador']);
  const IdSchema = z.string().regex(/^[\w-]{4,60}$/, 'Identificador inválido.');
  const ChamadaSchema = z.object({
    etapa: z.string().max(40),
    modelo: z.string().max(80),
    entrada: z.number(),
    saida: z.number(),
    cacheGravado: z.number(),
    cacheLido: z.number(),
    buscas: z.number(),
    paginas: z.number(),
    usd: z.number().nullable(),
  });
  const MotorSchema = z.object({ provedor: z.string().max(20), modelo: z.string().max(80) });

  /** Pedido em Markdown para o Copilot (analista: só os autos; verificador: autos + afirmações do analista). */
  app.post('/api/agente/pacote', autenticar, limiter, async (req: Request, res: Response) => {
    const p = z.object({ etapa: EtapaSchema, id: IdSchema, pedido: AnalyzeRequestSchema, analise: AnaliseSchema.optional() }).safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    if (p.data.etapa === 'verificador' && !p.data.analise) return res.status(400).json({ error: 'Falta a análise a verificar.' });
    try {
      const ctx = await prepararContexto(p.data.pedido);
      const semTexto = ctx.docs.filter((d) => !d.arquivo.textPreview?.trim()).map((d) => d.nome);
      res.json({
        markdown: pedidoCopilot(p.data.etapa, ctx, p.data.id, p.data.analise),
        avisos: semTexto.length ? [`Sem texto extraído (PDF digitalizado), não vão para o Copilot: ${semTexto.join(', ')}.`] : [],
        securityWarnings: ctx.avisos,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof RequisicaoInvalida ? err.message : 'Não foi possível montar o pedido.' });
    }
  });

  /** Confere a resposta do Copilot com o schema; se falhar, devolve o pedido de correção. */
  app.post('/api/agente/validar', autenticar, (req: Request, res: Response) => {
    const p = z
      .object({ etapa: EtapaSchema, id: IdSchema, texto: z.string().max(2_000_000), tentativa: z.number().int().min(1).max(5).default(1), pedidoOriginal: z.string().max(8_000_000).optional() })
      .safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const r = validarResposta(p.data.etapa, p.data.texto);
    if (r.ok) return res.json({ ok: true, dados: r.dados });
    res.json({ ok: false, erro: r.erro, correcao: p.data.pedidoOriginal ? pedidoCorrecao(p.data.etapa, p.data.id, p.data.tentativa, p.data.texto, r.erro, p.data.pedidoOriginal) : undefined });
  });

  const comIdentificadores = (res: Response, p: PedidoAssistente) => {
    const tipos = identificadoresNoPedido(p);
    if (!tipos) return false;
    auditar({ evento: 'envio_nao_anonimizado', ok: false, tipos });
    res.status(400).json({ error: `O pedido foi recusado: o texto ainda traz ${Object.keys(tipos).join(', ')}. Confira a prévia da anonimização e tente de novo.` });
    return true;
  };

  // --- Assistente (fluxo atual): triagem; demais requisitos depois da prejudicial ---------------
  app.post('/api/assistente/inicio', autenticar, limiter, async (req: Request, res: Response) => {
    const p = PedidoAssistenteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    if (comIdentificadores(res, p.data)) return;
    const k = await chaveDe(req, 'x-llm-api-key', p.data.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'assistente_inicio', provedor: p.data.provider, arquivos: p.data.files.length, chaveDoUsuario: k.doUsuario }, async (etapa, signal) => {
      const r = await iniciarExame(p.data, k.chave, etapa, signal);
      return { ...r };
    }, cota);
  });

  app.post('/api/assistente/requisitos', autenticar, limiter, async (req: Request, res: Response) => {
    const p = PedidoAssistenteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    if (comIdentificadores(res, p.data)) return;
    const k = await chaveDe(req, 'x-llm-api-key', p.data.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'assistente_requisitos', provedor: p.data.provider, questoes: p.data.questoes?.length ?? 0, chaveDoUsuario: k.doUsuario }, async (etapa, signal, aoCriarLote) => {
      const r = await examinarRequisitos(p.data, k.chave, etapa, signal, undefined, aoCriarLote);
      return { ...r };
    }, cota, 'requisitos');
  });

  /** Verificação do pedido 3 pelo motor do verificador (provider/model do pedido são os do verificador). */
  app.post('/api/assistente/verificacao', autenticar, limiter, async (req: Request, res: Response) => {
    const p = PedidoAssistenteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    if (comIdentificadores(res, p.data)) return;
    const k = await chaveDe(req, 'x-llm-api-key', p.data.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'assistente_verificacao', provedor: p.data.provider, questoes: p.data.questoes?.length ?? 0, chaveDoUsuario: k.doUsuario }, async (etapa, signal, aoCriarLote) => {
      const r = await verificarRequisitos(p.data, k.chave, etapa, signal, undefined, aoCriarLote);
      return { ...r };
    }, cota, 'verificacao');
  });

  /** Revisão contrária: o óbice mais forte à admissão proposta, o controle dos óbices e a coerência das justificativas. */
  app.post('/api/assistente/revisao', autenticar, limiter, async (req: Request, res: Response) => {
    const p = PedidoAssistenteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    if (comIdentificadores(res, p.data)) return;
    const k = await chaveDe(req, 'x-llm-api-key', p.data.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'assistente_revisao', provedor: p.data.provider, questoes: p.data.tarefas?.length ?? 0, chaveDoUsuario: k.doUsuario }, async (etapa, signal, aoCriarLote) => {
      const r = await revisarExame(p.data, k.chave, etapa, signal, undefined, aoCriarLote);
      return { ...r };
    }, cota, 'revisao');
  });

  /** Chave para consultar ou cancelar um lote: a geral, se foi enviado com ela; senão, a do usuário (mesma conta do fornecedor). */
  const chaveDoLote = async (req: Request, r: RegistroLote): Promise<string | null> => (r.geral ? ((await chaveGeral.chave('claude')) ?? null) : req.header('x-llm-api-key')?.trim() || null);
  const LoteSchema = z.object({ lote: z.string().regex(ID_LOTE, 'Número de lote inválido.'), numeros: z.array(z.string().max(10)).max(60).optional().default([]) });

  /**
   * Retomada de um lote do assistente (a página foi fechada ou a conexão caiu enquanto o pedido 3 ou a verificação
   * esperava). Devolve { pronto: false } enquanto processa, ou o resultado no formato da rota original.
   */
  app.post('/api/assistente/lote', autenticar, limiter, async (req: Request, res: Response) => {
    const p = LoteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const r = (await store.sistema.ler(docLote(p.data.lote))) as RegistroLote | null;
    if (!r || r.usuario !== req.usuario!.id || r.etapa === 'inicio') return res.status(404).json({ error: 'Lote não encontrado neste sistema.' });
    const chave = await chaveDoLote(req, r);
    if (!chave) return res.status(400).json({ error: 'Informe a mesma chave de API do Claude usada no envio para buscar o resultado.' });
    try {
      const s = await resultadoDoLote(chave, p.data.lote, r.modelo);
      if (s.situacao === 'processando') return res.json({ pronto: false, etapa: r.etapa, desde: r.em });
      if (s.situacao === 'falhou') {
        await acertarLote(p.data.lote, s.usd ?? 0);
        return res.status(502).json({ error: `O lote não trouxe resposta: ${s.motivo}.`, definitivo: true });
      }
      await acertarLote(p.data.lote, s.resposta.usd ?? custoParaLimite(r.modelo, s.resposta.uso, s.resposta.maiorPrompt));
      const resultado = resultadoRetomado(r.etapa, p.data.numeros, s.resposta.texto, { modelo: r.modelo, inicio: r.em, uso: s.resposta.uso, usd: s.resposta.usd });
      auditar({ evento: 'assistente_lote_retomado', usuario: req.usuario!.id, etapa: r.etapa, chaveGeral: r.geral });
      res.json({ pronto: true, etapa: r.etapa, ...resultado });
    } catch (e) {
      const definitivo = e instanceof ProviderError && e.status === 502;
      res.status(e instanceof ProviderError ? (e.status >= 400 && e.status < 600 ? e.status : 502) : 500).json({ error: redigirSegredos(e instanceof ProviderError ? e.message : 'Erro ao consultar o lote.'), definitivo });
    }
  });

  /** A pessoa cancelou o pedido na tela: cancela o lote no fornecedor (antes de a conexão ser fechada). */
  app.post('/api/assistente/lote/cancelar', autenticar, limiter, async (req: Request, res: Response) => {
    const p = LoteSchema.safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const r = await store.sistema.alterar(docLote(p.data.lote), (atual) => {
      const x = atual as RegistroLote | null;
      return x && x.usuario === req.usuario!.id ? { valor: { ...x, cancelado: true }, resultado: x } : { resultado: null };
    });
    if (!r) return res.status(404).json({ error: 'Lote não encontrado neste sistema.' });
    const chave = await chaveDoLote(req, r);
    if (chave) await cancelarLote(chave, p.data.lote);
    res.json({ ok: true });
  });

  // --- Lote por pasta: vários processos, cada um com os seus lotes no Claude ----------------------------------------
  // limite próprio, por pessoa: um lote de dezenas de processos não cabe no limite das análises avulsas
  const limiterPasta = rateLimit({
    windowMs: 15 * 60_000,
    limit: 400,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req as Request).usuario!.id,
    message: { error: 'Muitos pedidos do lote em pouco tempo. Tente de novo em alguns minutos.' },
  });

  /** Cria o lote da triagem ("inicio") ou dos demais requisitos ("requisitos") de um processo e devolve o número; não espera o resultado. */
  app.post('/api/assistente/pasta/enviar', autenticar, limiterPasta, async (req: Request, res: Response) => {
    const p = z.object({ etapa: z.enum(['inicio', 'requisitos']), pedido: PedidoAssistenteSchema }).safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const { etapa, pedido } = p.data;
    if (pedido.provider !== 'claude') return res.status(400).json({ error: 'O lote por pasta usa o Claude.' });
    if (comIdentificadores(res, pedido)) return;
    const k = await chaveDe(req, 'x-llm-api-key', 'claude');
    if ('erro' in k) return res.status(400).json({ error: k.erro, codigo: 'sem_chave' });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    const base = { evento: 'assistente_lote_pasta', etapa, usuario: req.usuario!.id, arquivos: pedido.files.length, chaveGeral: k.geral };
    let lancar = 0;
    try {
      const m = await medir<LoteCriado>(cota?.chaves ?? [], () => (etapa === 'inicio' ? loteInicio(pedido, k.chave) : loteRequisitos(pedido, k.chave)));
      if (m.erro !== undefined) throw m.erro;
      const { modelos, previstoUsd, ...lote } = m.resultado!;
      // chave geral: lança já o custo previsto, trocado pelo real quando o resultado é buscado
      const provisorio = previstoUsd ?? RESERVA_USD;
      const doc: RegistroLote = { usuario: req.usuario!.id, geral: k.geral, modelo: Object.values(modelos)[0]!, modelos, etapa, em: new Date().toISOString(), mes: mesAtual(), provisorio: k.geral ? provisorio : 0 };
      try {
        await store.sistema.alterar(docLote(lote.id), () => ({ valor: doc, resultado: undefined }));
      } catch (e) {
        // sem o registro, o resultado não poderia ser buscado: não deixa o lote correr à toa
        await cancelarLote(k.chave, lote.id);
        throw e;
      }
      if (k.geral) lancar = provisorio;
      auditar({ ...base, ok: true });
      res.json(lote);
    } catch (err) {
      auditar({ ...base, ok: false, erro: err instanceof ProviderError ? `provider_${err.status}` : (err as Error)?.name });
      const conhecido = err instanceof RequisicaoInvalida || err instanceof ProviderError;
      res.status(err instanceof RequisicaoInvalida ? 400 : err instanceof ProviderError ? err.status : 500).json({ error: redigirSegredos(conhecido ? (err as Error).message : 'Erro interno ao enviar o lote.') });
    } finally {
      if (cota) await chaveGeral.liquidar(cota.reserva, lancar).catch(() => auditar({ evento: 'chave_geral_liquidacao_falhou', usuario: req.usuario!.id }));
    }
  });

  /** Situação de vários lotes da pessoa: processando, pronto (com o resultado), falhou (não adianta insistir) ou erro (tentar depois). */
  app.post('/api/assistente/pasta/consultar', autenticar, limiterPasta, async (req: Request, res: Response) => {
    const p = z.object({ lotes: z.array(LoteSchema).min(1).max(20) }).safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const consultar = async ({ lote, numeros }: z.infer<typeof LoteSchema>): Promise<Record<string, unknown>> => {
      const falhou = (error: string) => ({ lote, situacao: 'falhou', error: redigirSegredos(error) });
      try {
        const r = (await store.sistema.ler(docLote(lote))) as RegistroLote | null;
        if (!r || r.usuario !== req.usuario!.id || (r.etapa !== 'inicio' && r.etapa !== 'requisitos')) return falhou('Lote não encontrado neste sistema.');
        const chave = await chaveDoLote(req, r);
        if (!chave) return { lote, situacao: 'erro', error: 'Informe a mesma chave de API do Claude usada no envio para buscar o resultado.' };
        const modelos = r.modelos ?? { pedido: r.modelo };
        const partes = await resultadosDoLote(chave, lote, modelos);
        if (!partes) return { lote, situacao: 'processando' };
        const lidas = Object.values(partes);
        await acertarLote(lote, Object.entries(partes).reduce((t, [id, x]) => t + (x.situacao === 'pronto' ? (x.resposta.usd ?? custoParaLimite(modelos[id] ?? r.modelo, x.resposta.uso, x.resposta.maiorPrompt)) : (x.usd ?? 0)), 0));
        const ruim = lidas.find((x) => x.situacao === 'falhou');
        if (ruim?.situacao === 'falhou') return falhou(`O lote não trouxe resposta: ${ruim.motivo}.`);
        const resposta = (id: string) => (partes[id] as Extract<(typeof partes)[string], { situacao: 'pronto' }>).resposta;
        try {
          const resultado =
            r.etapa === 'inicio'
              ? await inicioDoLote(resposta('triagem'), modelos.triagem ?? r.modelo, r.em)
              : resultadoRetomado('requisitos', numeros, resposta('pedido').texto, { modelo: r.modelo, inicio: r.em, uso: resposta('pedido').uso, usd: resposta('pedido').usd });
          return { lote, situacao: 'pronto', resultado };
        } catch (e) {
          if (e instanceof ProviderError) return falhou(e.message);
          throw e;
        }
      } catch (e) {
        return { lote, situacao: 'erro', error: redigirSegredos(e instanceof ProviderError ? e.message : 'Não foi possível consultar o lote.') };
      }
    };
    const resultados: Record<string, unknown>[] = [];
    for (let i = 0; i < p.data.lotes.length; i += 5) resultados.push(...(await Promise.all(p.data.lotes.slice(i, i + 5).map(consultar))));
    res.json({ resultados });
  });

  /** Prompts padrão do assistente (a tela permite ver e editar). */
  app.get('/api/assistente/prompts', autenticar, (_req, res) => res.json({ prompts: PROMPTS_PADRAO }));

  /** Analista pela API (quando o verificador é o Copilot). */
  app.post('/api/agente/analista', autenticar, limiter, async (req: Request, res: Response) => {
    const parsed = AnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) return invalido(res, parsed.error);
    const dados = parsed.data;
    const k = await chaveDe(req, 'x-llm-api-key', dados.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'analista', provedor: dados.provider, arquivos: dados.files.length, chaveDoUsuario: k.doUsuario }, async (etapa, signal) => {
      const ctx = await prepararContexto(dados);
      const motor = await resolverMotor(dados.provider, dados.model, k.chave, signal, dados.lote ?? LOTE_PADRAO);
      const custos: Registro = [];
      const analise = await etapaAnalista(ctx, motor, chamarModelo, etapa, custos);
      return { analise, custos, motor: { provedor: motor.provider, modelo: motor.model }, securityWarnings: ctx.avisos };
    }, cota);
  });

  /** Verificador pela API (quando o analista é o Copilot): provider/model do pedido são os do verificador. */
  app.post('/api/agente/verificador', autenticar, limiter, async (req: Request, res: Response) => {
    const p = z.object({ pedido: AnalyzeRequestSchema, analise: AnaliseSchema }).safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    const { pedido, analise } = p.data;
    const k = await chaveDe(req, 'x-llm-api-key', pedido.provider);
    if ('erro' in k) return res.status(400).json({ error: k.erro });
    const cota = await abrirCota(req, res, [k]);
    if (cota === false) return;
    await emFluxo(req, res, { evento: 'verificador', provedor: pedido.provider, arquivos: pedido.files.length, chaveDoUsuario: k.doUsuario }, async (etapa, signal) => {
      const ctx = await prepararContexto(pedido);
      const motor = await resolverMotor(pedido.provider, pedido.model, k.chave, signal, pedido.lote ?? LOTE_PADRAO);
      const custos: Registro = [];
      const verificacao = await etapaVerificador(ctx, motor, analise, etapaChecagens(ctx, analise), chamarModelo, etapa, custos);
      return { verificacao, custos, motor: { provedor: motor.provider, modelo: motor.model } };
    }, cota);
  });

  /** Consolidação final (checagens por código + regras), a partir das respostas das duas etapas. */
  app.post('/api/agente/consolidar', autenticar, limiter, async (req: Request, res: Response) => {
    const p = z
      .object({
        pedido: AnalyzeRequestSchema,
        analise: AnaliseSchema,
        verificacao: VerificacaoSchema.nullable(),
        custos: z.array(ChamadaSchema).max(40).default([]),
        motores: z.object({ analista: MotorSchema, verificador: MotorSchema }),
        inicio: z.number().optional(),
        semVerificador: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return invalido(res, p.error);
    try {
      const ctx = await prepararContexto(p.data.pedido as AnalyzeRequest);
      // a verificação veio do navegador: não alimenta as fontes confirmadas, que valem para todos
      const r = await etapaConsolidar(ctx, p.data.analise, p.data.verificacao, p.data.custos, p.data.motores, p.data.inicio ?? Date.now(), null, Boolean(p.data.semVerificador), false);
      res.json({ data: r.data, securityWarnings: r.avisosSeguranca });
    } catch (err) {
      res.status(400).json({ error: err instanceof RequisicaoInvalida ? err.message : 'Não foi possível consolidar.' });
    }
  });

  // JSON malformado / corpo grande demais
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Arquivos grandes demais. O limite é de cerca de 22 MB de PDFs por análise.' });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requisição malformada.' });
    // erro inesperado (ex.: banco indisponível): atinge só este pedido, não o servidor
    auditar({ ok: false, evento: 'erro_na_rota', metodo: _req.method, rota: _req.path.replace(/[\w-]{16,}/g, ':id'), erro: err?.name, codigo: err?.code });
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'O servidor não conseguiu concluir este pedido. Tente de novo em instantes.' });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

  // Em produção o .zip vem pronto do build (dist/); em desenvolvimento, é montado na hora.
  if (!IS_PROD) {
    app.get(`/${NOME_ZIP_EXTENSAO}`, (_req, res) => {
      res.type('application/zip').attachment(NOME_ZIP_EXTENSAO).send(ziparPasta(path.resolve(__dirname, '../extensao-chrome'), 'extensao-admissibilidade'));
    });
  }

  return app;
}

async function iniciar() {
  // uma promessa esquecida não pode derrubar os exames em curso: fica no log
  process.on('unhandledRejection', (e) => console.error(JSON.stringify({ severity: 'ERROR', evento: 'promessa_rejeitada', erro: (e as Error)?.name, mensagem: redigirSegredos(String((e as Error)?.message ?? '')).slice(0, 200) })));
  especificacao(); // falha cedo se o documento do agente estiver ausente ou com marcadores quebrados
  const store = await criarStore();
  await semearAdmin(store, auditar);
  const app = createApp(store);
  // carrega a base de temas do STJ ao ligar (cópia guardada ou download), fora do pico de memória de uma análise
  void baseStj(60_000);

  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(process.cwd(), 'dist');
    app.use(express.static(dist, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(JSON.stringify({ severity: 'ERROR', evento: 'erro_nao_tratado', erro: (err as Error)?.name }));
    if (res.headersSent) return _next(err);
    res.status(500).json({ error: 'Erro interno.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(JSON.stringify({ severity: 'INFO', evento: 'inicio', porta: PORT, producao: IS_PROD, armazenamento: process.env.STORE || (IS_PROD ? 'firestore' : 'file') }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  iniciar().catch((err) => {
    console.error('Falha ao iniciar:', err);
    process.exit(1);
  });
}
