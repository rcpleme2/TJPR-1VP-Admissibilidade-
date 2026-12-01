import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { AnalyzeRequestSchema, LIMITES, PROVEDORES, type ModelOutput } from '../shared/schema';
import { enriquecer, executarAnalise, RequisicaoInvalida } from './analyze';
import {
  chaveDoServidor,
  IS_PROD,
  MODELO_FIXO,
  PORT,
  provedoresComChaveNoServidor,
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
import { confirmadorBaseStj, executarAgente } from './agente/orquestrar';
import { AnaliseSchema, VerificacaoSchema, type ResultadoAgente } from '../shared/agente';
import { checarPorCodigo, consolidar } from '../shared/agenteChecagens';
import { niveisResolvidos, reserva } from './modelosNivel';
import { NIVEIS } from '../shared/modelos';
import { baseStj, configurarBaseStj, statusBaseStj } from './temasStj';
import { configurarFontesConfirmadas } from './fontesConfirmadas';
import { buscarTemas, temaPorNumero } from '../shared/temasStj';
import { especificacao } from './agente/especificacao';
import { redigirSegredos } from './sanitize';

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
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Cloud Run encaminha o IP real via X-Forwarded-For

  app.use(
    helmet({
      contentSecurityPolicy: IS_PROD
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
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

  // Cloud Run limita a requisição a 32 MiB; 30 MB cobre os 22 MB de PDF em base64.
  app.use('/api', express.json({ limit: '30mb' }));

  const { autenticar, exigirAjax, auth, usuarios } = criarAuth(store);
  const rotas = criarRotasCasos(store);
  app.use('/api', exigirAjax);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/config', (_req, res) => {
    res.json({
      autenticacao: true,
      serverKeys: provedoresComChaveNoServidor(),
      provedores: PROVEDORES,
      modelosReserva: Object.fromEntries(PROVEDORES.map((p) => [p, Object.fromEntries(NIVEIS.map((n) => [n, MODELO_FIXO[p] ?? reserva(p, n)]))])),
      limites: LIMITES,
    });
  });

  app.use('/api/auth', auth);
  app.use('/api/usuarios', usuarios);
  app.use('/api/casos', autenticar, rotas.casos);
  app.use('/api/base-precedentes', autenticar, rotas.base);

  // Caso de exemplo no formato do agente v2: as etapas 2 (código) e 4 (consolidação) rodam de verdade sobre ele.
  app.get('/api/sample-case', autenticar, async (_req, res) => {
    const caso = JSON.parse(readFileSync(path.resolve(__dirname, IS_PROD ? '../server/fixtures/caso-exemplo-v2.json' : 'fixtures/caso-exemplo-v2.json'), 'utf8'));
    const analise = AnaliseSchema.parse(caso.analise);
    const verificacao = VerificacaoSchema.parse(caso.verificacao);
    const docs = caso.documentos.map((d: { id: string; nome: string; papel: string }) => ({ id: d.id, nome: d.nome, papel: d.papel }));
    const base = await baseStj(3000);
    const checagens = checarPorCodigo(analise, confirmadorBaseStj(base?.indice));
    const data: ResultadoAgente = {
      versao: 2,
      documentos: docs.map((d: { id: string; nome: string; papel: string }) => ({ id: d.id, nome: d.nome, papel: d.papel })),
      analise,
      verificacao,
      checagens,
      consolidacao: consolidar(analise, checagens, verificacao),
      pesquisaWeb: true,
      meta: { provedor: 'exemplo', modelo: 'caso-simulado', geradoEm: new Date().toISOString() },
    };
    res.json({ success: true, data, aviso: caso.aviso });
  });

  const limiteModelos = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas consultas seguidas. Aguarde um minuto.' } });

  app.get('/api/instrucoes-padrao', autenticar, (_req, res) => res.json({ instrucoes: especificacao().analista }));

  app.post('/api/modelos', autenticar, limiteModelos, async (req: Request, res: Response) => {
    const provider = req.body?.provider;
    if (!PROVEDORES.includes(provider)) return res.status(400).json({ error: 'Motor de IA inválido.' });
    const apiKey = req.header('x-llm-api-key')?.trim() || chaveDoServidor(provider);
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

  app.post('/api/analyze', autenticar, limiter, async (req: Request, res: Response) => {
    const inicio = Date.now();
    const parsed = AnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? 'Requisição inválida.';
      return res.status(400).json({ error: msg });
    }
    const dados = parsed.data;

    const chaveUsuario = req.header('x-llm-api-key')?.trim();
    const apiKey = chaveUsuario || chaveDoServidor(dados.provider);
    if (!apiKey) {
      return res.status(400).json({ error: `Informe a chave de API do motor ${dados.provider.toUpperCase()} nas configurações.` });
    }
    if (apiKey.length < 8 || apiKey.length > 400 || /\s/.test(apiKey)) {
      return res.status(400).json({ error: 'Chave de API em formato inválido.' });
    }

    // Resposta em NDJSON: etapas reais de progresso + resultado final (mantém a conexão ativa).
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

    const meta = {
      evento: 'analise',
      provedor: dados.provider,
      modelo: dados.model ?? 'nivel:intermediario',
      arquivos: dados.files.length,
      chaveDoUsuario: Boolean(chaveUsuario),
      usuario: req.usuario!.id,
      ip: hashIp(req.ip),
    };
    try {
      // o agente leva minutos (duas chamadas, com pesquisa): um sinal periódico mantém a conexão viva
      const pulso = setInterval(() => enviar({ type: 'ping' }), 20_000);
      try {
        const r = await executarAgente(dados, apiKey, (mensagem) => enviar({ type: 'stage', mensagem }), abort.signal);
        enviar({ type: 'result', data: r.data, securityWarnings: r.avisosSeguranca });
      } finally {
        clearInterval(pulso);
      }
      auditar({ ...meta, ok: true, ms: Date.now() - inicio });
    } catch (err) {
      const msg =
        err instanceof RequisicaoInvalida || err instanceof ProviderError
          ? err.message
          : 'Erro interno ao processar a análise.';
      enviar({ type: 'error', error: redigirSegredos(msg) });
      auditar({ ...meta, ok: false, ms: Date.now() - inicio, erro: err instanceof ProviderError ? `provider_${err.status}` : (err as Error)?.name });
    } finally {
      res.end();
    }
  });

  // JSON malformado / corpo grande demais
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Arquivos grandes demais. O limite é de cerca de 22 MB de PDFs por análise.' });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requisição malformada.' });
    next(err);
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
