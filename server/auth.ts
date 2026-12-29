import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { IS_PROD } from './config';
import type { Papel, Store, Usuario, UsuarioPublico } from './store/types';

const scrypt = promisify(crypto.scrypt) as (senha: string, salt: Buffer, len: number) => Promise<Buffer>;

/**
 * Sessão persistente: o cookie vale 400 dias (o máximo que o Chrome aceita) e é renovado a cada dia de uso,
 * então quem usa o sistema não precisa entrar de novo. Sair, trocar a senha ou desativar a conta encerra a sessão.
 */
export const SESSAO_DIAS = 400;
const SESSAO_SEG = SESSAO_DIAS * 86_400;
/** Renova o cookie quando ele já tem mais de um dia. */
const RENOVAR_APOS_SEG = 86_400;
const COOKIE = 'sid';

// --- senhas -------------------------------------------------------------------------------------------

export async function hashSenha(senha: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(senha, salt, 64);
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}

export async function verificarSenha(senha: string, armazenado: string): Promise<boolean> {
  const [alg, salt, h] = armazenado.split('$');
  if (alg !== 'scrypt' || !salt || !h) return false;
  const esperado = Buffer.from(h, 'base64');
  const calc = await scrypt(senha, Buffer.from(salt, 'base64'), esperado.length);
  return crypto.timingSafeEqual(calc, esperado);
}

export const SenhaSchema = z.string().min(10, 'A senha deve ter ao menos 10 caracteres.').max(200);

// --- sessão (token assinado em cookie HttpOnly) ----------------------------------------------------------

function segredo(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (IS_PROD) throw new Error('SESSION_SECRET (mínimo 32 caracteres) é obrigatório em produção.');
  return (segredoEfemero ??= crypto.randomBytes(32).toString('hex'));
}
let segredoEfemero: string | undefined;

const assinar = (corpo: string) => crypto.createHmac('sha256', segredo()).update(corpo).digest('base64url');

/** Selo da senha atual: trocar a senha (ou o admin redefini-la) invalida todas as sessões abertas. */
/** O contador `sessao` sobe a cada saída: o selo muda e os tokens emitidos antes deixam de valer. */
const seloSenha = (senhaHash: string, sessao = 0) => assinar(sessao ? `senha:${senhaHash}:${sessao}` : `senha:${senhaHash}`).slice(0, 16);

export function criarSessao(uid: string, senhaHash: string, agora = Date.now(), sessao = 0): string {
  const corpo = `${uid}.${Math.floor(agora / 1000) + SESSAO_SEG}.${seloSenha(senhaHash, sessao)}`;
  return `${corpo}.${assinar(corpo)}`;
}

/** Sessão lida do cookie. O formato antigo (sem selo da senha) não vale mais: sobreviveria à troca de senha. */
export function lerSessao(token: string | undefined, agora = Date.now()): { uid: string; exp: number; selo: string } | null {
  if (!token) return null;
  const partes = token.split('.');
  if (partes.length !== 4) return null;
  const [uid, exp, selo, sig] = partes;
  if (!selo) return null;
  const esperado = assinar(`${uid}.${exp}.${selo}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(exp) * 1000 < agora) return null;
  return { uid, exp: Number(exp), selo };
}

/** A sessão vale para este usuário se ele não trocou a senha nem saiu desde o login. */
export const sessaoConfere = (s: { selo: string }, u: Pick<Usuario, 'senhaHash' | 'sessao'>) => s.selo === seloSenha(u.senhaHash, u.sessao);

/** Precisa renovar o cookie? (emitido há mais de um dia) */
export const sessaoParaRenovar = (s: { exp: number }, agora = Date.now()) =>
  s.exp - Math.floor(agora / 1000) < SESSAO_SEG - RENOVAR_APOS_SEG;

/**
 * Todos os valores do cookie: o navegador pode mandar mais de um `sid` (ex.: um antigo, de outro contexto, ao lado
 * do novo, como no painel da extensão). Ler só o primeiro fazia o login voltar para a tela de entrada sem parar.
 */
export const lerCookies = (cabecalho: string | undefined, nome: string): string[] =>
  (cabecalho ?? '')
    .split(';')
    .map((c) => c.trim())
    .filter((c) => c.startsWith(`${nome}=`))
    .map((c) => c.slice(nome.length + 1))
    .filter(Boolean);

const opcoesCookie = () => `Path=/; HttpOnly; SameSite=Strict${IS_PROD ? '; Secure' : ''}`;
const definirCookie = (res: Response, token: string) => res.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${SESSAO_SEG}; ${opcoesCookie()}`);
const limparCookie = (res: Response) => res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; ${opcoesCookie()}`);

// --- usuários ---------------------------------------------------------------------------------------

export const publico = ({ senhaHash: _s, sessao: _n, ...u }: Usuario): UsuarioPublico => u;
const normalizaEmail = (e: string) => e.trim().toLowerCase();

declare module 'express-serve-static-core' {
  interface Request {
    usuario?: Usuario;
  }
}

/** Cria o primeiro administrador (ADMIN_EMAIL/ADMIN_PASSWORD) quando ainda não há usuários. */
export async function semearAdmin(store: Store, log: (m: Record<string, unknown>) => void = () => {}) {
  if ((await store.usuarios.contar()) > 0) return;
  let email = process.env.ADMIN_EMAIL;
  let senha = process.env.ADMIN_PASSWORD;
  let gerada = false;
  if (!email || !senha) {
    if (IS_PROD) {
      log({ severity: 'ERROR', evento: 'sem_usuarios', mensagem: 'Nenhum usuário cadastrado: defina ADMIN_EMAIL e ADMIN_PASSWORD.' });
      return;
    }
    email = 'admin@local.test';
    senha = crypto.randomBytes(9).toString('base64url');
    gerada = true;
  }
  const agora = new Date().toISOString();
  await store.usuarios.criar({
    id: crypto.randomUUID(),
    email: normalizaEmail(email),
    nome: process.env.ADMIN_NOME || 'Administrador',
    papel: 'admin',
    ativo: true,
    senhaHash: await hashSenha(senha),
    criadoEm: agora,
    atualizadoEm: agora,
  });
  log({ severity: 'NOTICE', evento: 'admin_criado', email: normalizaEmail(email) });
  if (gerada) console.log(`\n>>> Administrador de desenvolvimento criado: ${email}  senha: ${senha}\n`);
}

export function criarAuth(store: Store) {
  const cache = new Map<string, { u: Usuario | null; ate: number }>();
  const carregar = async (uid: string) => {
    const c = cache.get(uid);
    if (c && c.ate > Date.now()) return c.u;
    const u = await store.usuarios.porId(uid);
    cache.set(uid, { u, ate: Date.now() + 3_000 });
    return u;
  };
  const invalidar = (uid: string) => cache.delete(uid);

  const sessaoDe = async (tokens: string[]) => {
    for (const t of tokens) {
      const s = lerSessao(t);
      const u = s ? await carregar(s.uid) : null;
      if (s && u && u.ativo && sessaoConfere(s, u)) return { s, u };
    }
    return null;
  };

  /** Exige sessão válida de usuário ativo. */
  const autenticar = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.usuario) return next(); // já conferida antes da leitura do corpo
      const tokens = lerCookies(req.headers.cookie, COOKIE);
      const achou = await sessaoDe(tokens);
      if (!achou) {
        if (tokens.length) limparCookie(res); // apaga o cookie inválido, para não atrapalhar o próximo login
        return res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente.', codigo: 'nao_autenticado' });
      }
      const { s, u } = achou;
      req.usuario = u;
      if (sessaoParaRenovar(s)) definirCookie(res, criarSessao(u.id, u.senhaHash, Date.now(), u.sessao));
      next();
    } catch (e) {
      next(e);
    }
  };

  const exigirAdmin = (req: Request, res: Response, next: NextFunction) =>
    req.usuario?.papel === 'admin' ? next() : res.status(403).json({ error: 'Apenas administradores podem fazer isto.' });

  const auth = Router();
  const limiteLogin = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas tentativas de login. Aguarde alguns minutos.' } });
  // por conta, além de por IP: só as tentativas que falham contam
  const limitePorConta = rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: false, legacyHeaders: false, keyGenerator: (req) => `conta:${normalizaEmail(String(req.body?.email ?? '')).slice(0, 200)}`, message: { error: 'Muitas tentativas de login para esta conta. Aguarde alguns minutos.' } });
  const limiteSenha = rateLimit({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `senha:${(req as Request).usuario!.id}`, message: { error: 'Muitas tentativas. Aguarde alguns minutos.' } });
  const DUMMY = hashSenha('senha-fictícia-para-igualar-o-tempo');

  auth.post('/login', limiteLogin, limitePorConta, async (req, res) => {
    const p = z.object({ email: z.string().email().max(200), senha: z.string().min(1).max(200) }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Informe e-mail e senha.' });
    const u = await store.usuarios.porEmail(normalizaEmail(p.data.email));
    const ok = await verificarSenha(p.data.senha, u ? u.senhaHash : await DUMMY);
    if (!u || !ok || !u.ativo) return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    definirCookie(res, criarSessao(u.id, u.senhaHash, Date.now(), u.sessao));
    res.json({ usuario: publico(u) });
  });

  /** Sair encerra as sessões da conta em todos os aparelhos. */
  auth.post('/logout', async (req, res) => {
    const achou = await sessaoDe(lerCookies(req.headers.cookie, COOKIE));
    if (achou) {
      await store.usuarios.atualizar(achou.u.id, { sessao: (achou.u.sessao ?? 0) + 1 });
      invalidar(achou.u.id);
    }
    limparCookie(res);
    res.json({ ok: true });
  });

  auth.get('/me', autenticar, (req, res) => res.json({ usuario: publico(req.usuario!) }));

  auth.post('/senha', autenticar, limiteSenha, async (req, res) => {
    const p = z.object({ atual: z.string().min(1), nova: SenhaSchema }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
    if (!(await verificarSenha(p.data.atual, req.usuario!.senhaHash))) return res.status(400).json({ error: 'A senha atual não confere.' });
    const senhaHash = await hashSenha(p.data.nova);
    await store.usuarios.atualizar(req.usuario!.id, { senhaHash });
    invalidar(req.usuario!.id);
    // as outras sessões caem com a troca de senha; esta continua
    definirCookie(res, criarSessao(req.usuario!.id, senhaHash, Date.now(), req.usuario!.sessao));
    res.json({ ok: true });
  });

  const usuarios = Router();
  usuarios.use(autenticar, exigirAdmin);

  usuarios.get('/', async (_req, res) => res.json({ usuarios: (await store.usuarios.listar()).map(publico) }));

  usuarios.post('/', async (req, res) => {
    const p = z
      .object({ email: z.string().email().max(200), nome: z.string().trim().min(2).max(120), senha: SenhaSchema, papel: z.enum(['admin', 'assessor']).default('assessor') })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
    const agora = new Date().toISOString();
    const u: Usuario = {
      id: crypto.randomUUID(),
      email: normalizaEmail(p.data.email),
      nome: p.data.nome,
      papel: p.data.papel as Papel,
      ativo: true,
      senhaHash: await hashSenha(p.data.senha),
      criadoEm: agora,
      atualizadoEm: agora,
    };
    const r = await store.usuarios.criar(u);
    if (!r.ok) return res.status(409).json({ error: 'Já existe um usuário com este e-mail.' });
    res.status(201).json({ usuario: publico(u) });
  });

  usuarios.patch('/:id', async (req, res) => {
    const p = z
      .object({ nome: z.string().trim().min(2).max(120).optional(), papel: z.enum(['admin', 'assessor']).optional(), ativo: z.boolean().optional(), senha: SenhaSchema.optional() })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
    if (req.params.id === req.usuario!.id && (p.data.papel || p.data.ativo === false)) {
      return res.status(400).json({ error: 'Você não pode alterar o próprio papel nem desativar a própria conta.' });
    }
    const { senha, ...resto } = p.data;
    const novo = await store.usuarios.atualizar(req.params.id, { ...resto, ...(senha ? { senhaHash: await hashSenha(senha) } : {}) });
    if (!novo) return res.status(404).json({ error: 'Usuário não encontrado.' });
    invalidar(req.params.id);
    res.json({ usuario: publico(novo) });
  });

  /** Proteção CSRF para escritas: exige cabeçalho personalizado (não enviável por formulário de outro site). */
  const exigirAjax = (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.header('x-requested-with') !== 'fetch') return res.status(400).json({ error: 'Requisição não permitida.' });
    next();
  };

  return { autenticar, exigirAdmin, exigirAjax, auth, usuarios };
}
