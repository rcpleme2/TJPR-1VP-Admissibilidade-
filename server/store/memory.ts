import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { casoDaPessoa, chaveUnica, type AcessoRegistrado, type Caso, type EntradaHistorico, type RegistroDados } from '../../shared/registro';
import type { Decisao } from '../../shared/decisoes';
import { chaveBase } from '../../shared/precedentes';
import { MAX_HISTORICO, resumoDe, type EntradaBaseNuvem, type PecasGuardadas, type Store, type Usuario } from './types';

interface Dump {
  usuarios: Usuario[];
  casos: Caso[];
  historicos: Record<string, Array<EntradaHistorico & { dados: RegistroDados }>>;
  base: EntradaBaseNuvem[];
  decisoes?: Decisao[];
  sistema?: Record<string, unknown>;
  acessos?: Record<string, AcessoRegistrado[]>;
  pecas?: Record<string, { dados: string; em: string; expiraEm: string }>;
}

const clone = <T>(v: T): T => structuredClone(v);

/**
 * Implementação em memória, com persistência opcional em arquivo JSON (desenvolvimento e testes).
 * Instância única: NÃO use em produção com várias instâncias (use o Firestore).
 */
export function criarStoreMemoria(arquivo?: string): Store {
  const usuarios = new Map<string, Usuario>();
  const casos = new Map<string, Caso>();
  const historicos = new Map<string, Array<EntradaHistorico & { dados: RegistroDados }>>();
  const base = new Map<string, EntradaBaseNuvem>();
  const decisoes = new Map<string, Decisao>();
  const arquivos = new Map<string, { dados: Buffer; em: string }>();
  const sistema = new Map<string, unknown>();
  const acessos = new Map<string, AcessoRegistrado[]>();
  const pecas = new Map<string, PecasGuardadas>();
  // com persistência em arquivo, os arquivos do sistema ficam numa pasta ao lado do JSON
  const pastaArquivos = arquivo ? path.join(path.dirname(arquivo), 'arquivos') : null;
  const nomeSeguro = (nome: string) => nome.replace(/[^a-z0-9_.-]/gi, '_');

  if (arquivo && fs.existsSync(arquivo)) {
    const d = JSON.parse(fs.readFileSync(arquivo, 'utf8')) as Dump;
    d.usuarios.forEach((u) => usuarios.set(u.id, u));
    d.casos.forEach((c) => casos.set(c.id, c));
    Object.entries(d.historicos).forEach(([k, v]) => historicos.set(k, v));
    d.base.forEach((e) => base.set(chaveBase(e), e));
    (d.decisoes ?? []).forEach((x) => decisoes.set(x.id, x));
    Object.entries(d.sistema ?? {}).forEach(([k, v]) => sistema.set(k, v));
    Object.entries(d.acessos ?? {}).forEach(([k, v]) => acessos.set(k, v));
    Object.entries(d.pecas ?? {}).forEach(([k, v]) => pecas.set(k, { ...v, dados: Buffer.from(v.dados, 'base64') }));
  }

  let fila: Promise<void> = Promise.resolve();
  const persistir = () => {
    if (!arquivo) return;
    const dump: Dump = { usuarios: [...usuarios.values()], casos: [...casos.values()], historicos: Object.fromEntries(historicos), base: [...base.values()], decisoes: [...decisoes.values()], sistema: Object.fromEntries(sistema), acessos: Object.fromEntries(acessos), pecas: Object.fromEntries([...pecas].map(([k, v]) => [k, { ...v, dados: v.dados.toString('base64') }])) };
    const json = JSON.stringify(dump);
    fila = fila.then(async () => {
      await fs.promises.mkdir(path.dirname(arquivo), { recursive: true });
      const tmp = `${arquivo}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fs.promises.writeFile(tmp, json, { mode: 0o600 });
      await fs.promises.rename(tmp, arquivo);
    });
  };

  const porChave = (n: string, ignorar?: string) => [...casos.values()].find((c) => c.id !== ignorar && n && chaveUnica(c) === n);

  return {
    usuarios: {
      async contar() {
        return usuarios.size;
      },
      async porId(id) {
        return clone(usuarios.get(id) ?? null);
      },
      async porEmail(email) {
        return clone([...usuarios.values()].find((u) => u.email === email) ?? null);
      },
      async listar() {
        return clone([...usuarios.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
      },
      async criar(u) {
        if ([...usuarios.values()].some((x) => x.email === u.email)) return { ok: false, motivo: 'email_duplicado' };
        usuarios.set(u.id, clone(u));
        persistir();
        return { ok: true };
      },
      async atualizar(id, patch) {
        const u = usuarios.get(id);
        if (!u) return null;
        const novo = { ...u, ...patch, atualizadoEm: new Date().toISOString() };
        usuarios.set(id, novo);
        persistir();
        return clone(novo);
      },
    },
    casos: {
      async listar(limite) {
        return [...casos.values()]
          .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
          .slice(0, limite)
          .map((c) => clone(resumoDe(c)));
      },
      async listarDaPessoa(id) {
        return [...casos.values()]
          .filter((c) => casoDaPessoa(c, id))
          .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
          .map((c) => clone(resumoDe(c)));
      },
      async obter(id) {
        return clone(casos.get(id) ?? null);
      },
      async criar(caso) {
        const dup = porChave(chaveUnica(caso));
        if (dup) return { ok: false, motivo: 'numero_duplicado', existente: clone(resumoDe(dup)) };
        casos.set(caso.id, clone(caso));
        historicos.set(caso.id, [{ versao: caso.versao, por: caso.criadoPor, em: caso.criadoEm, resumo: ['Registro criado'], dados: clone(caso.dados) }]);
        persistir();
        return { ok: true, caso: clone(caso) };
      },
      async atualizar(id, baseVersao, montar) {
        const atual = casos.get(id);
        if (!atual) return { ok: false, motivo: 'nao_encontrado' };
        if (atual.versao !== baseVersao) return { ok: false, motivo: 'conflito', atual: clone(resumoDe(atual)) };
        const m = montar(clone(atual));
        if (!m) return { ok: true, caso: clone(atual) };
        const dup = porChave(chaveUnica(m.caso), id);
        if (dup) return { ok: false, motivo: 'numero_duplicado', existente: clone(resumoDe(dup)) };
        const h = historicos.get(id) ?? [];
        h.push({ versao: m.caso.versao, por: m.caso.atualizadoPor, em: m.caso.atualizadoEm, resumo: m.resumo, ...(m.alteracoes?.length ? { alteracoes: m.alteracoes } : {}), dados: clone(m.caso.dados) });
        historicos.set(id, h.slice(-MAX_HISTORICO));
        casos.set(id, clone(m.caso));
        persistir();
        return { ok: true, caso: clone(m.caso) };
      },
      async excluir(id) {
        const ok = casos.delete(id);
        historicos.delete(id);
        acessos.delete(id);
        if (ok) persistir();
        return ok;
      },
      async historico(id) {
        return (historicos.get(id) ?? []).map(({ dados: _d, ...h }) => clone(h)).reverse();
      },
      async versao(id, versao) {
        const h = (historicos.get(id) ?? []).find((x) => x.versao === versao);
        return h ? clone(h.dados) : null;
      },
      async definirAcesso(id, acesso) {
        const c = casos.get(id);
        if (!c) return false;
        casos.set(id, { ...c, acesso: clone(acesso) });
        persistir();
        return true;
      },
      async registrarAcesso(id, a) {
        acessos.set(id, [...(acessos.get(id) ?? []), clone(a)]);
        persistir();
      },
      async acessos(id, limite) {
        return clone((acessos.get(id) ?? []).slice(-limite).reverse());
      },
    },
    arquivos: {
      async ler(nome) {
        const m = arquivos.get(nome);
        if (m) return { dados: Buffer.from(m.dados), em: m.em };
        if (!pastaArquivos) return null;
        try {
          const em = await fs.promises.readFile(path.join(pastaArquivos, `${nomeSeguro(nome)}.em`), 'utf8');
          const dados = await fs.promises.readFile(path.join(pastaArquivos, nomeSeguro(nome)));
          arquivos.set(nome, { dados, em });
          return { dados: Buffer.from(dados), em };
        } catch {
          return null;
        }
      },
      async gravar(nome, dados, em) {
        arquivos.set(nome, { dados: Buffer.from(dados), em });
        if (!pastaArquivos) return;
        await fs.promises.mkdir(pastaArquivos, { recursive: true });
        await fs.promises.writeFile(path.join(pastaArquivos, nomeSeguro(nome)), dados, { mode: 0o600 });
        await fs.promises.writeFile(path.join(pastaArquivos, `${nomeSeguro(nome)}.em`), em, { mode: 0o600 });
      },
    },
    pecas: {
      async ler(id, agora = new Date()) {
        const p = pecas.get(id);
        return p && p.expiraEm > agora.toISOString() ? { ...p, dados: Buffer.from(p.dados) } : null;
      },
      async gravar(id, p) {
        pecas.set(id, { ...p, dados: Buffer.from(p.dados) });
        persistir();
      },
      async excluir(id) {
        if (pecas.delete(id)) persistir();
      },
      async limpar(agora = new Date()) {
        const vencidas = [...pecas].filter(([, p]) => p.expiraEm <= agora.toISOString());
        vencidas.forEach(([id]) => pecas.delete(id));
        if (vencidas.length) persistir();
        return vencidas.length;
      },
    },
    async espaco() {
      const somar = (l: Array<{ dados: Buffer }>) => ({ itens: l.length, bytes: l.reduce((t, x) => t + x.dados.length, 0) });
      return { pecas: somar([...pecas.values()]), bases: somar([...arquivos.values()]) };
    },
    sistema: {
      async ler(nome) {
        return clone(sistema.get(nome) ?? null);
      },
      // síncrono entre a leitura e a gravação: equivale a uma transação numa instância única
      async alterar(nome, f) {
        const r = f(clone(sistema.get(nome) ?? null));
        if (r.valor !== undefined) {
          sistema.set(nome, clone(r.valor));
          persistir();
        }
        return r.resultado;
      },
    },
    decisoes: {
      async listar() {
        return clone([...decisoes.values()]);
      },
      async obter(id) {
        return clone(decisoes.get(id) ?? null);
      },
      async salvar(d) {
        decisoes.set(d.id, clone(d));
        persistir();
      },
      async atualizar(d) {
        if (!decisoes.has(d.id)) return false;
        decisoes.set(d.id, clone(d));
        persistir();
        return true;
      },
      async excluir(id) {
        const ok = decisoes.delete(id);
        if (ok) persistir();
        return ok;
      },
    },
    base: {
      async listar() {
        return clone([...base.values()]);
      },
      async salvar(e) {
        base.set(chaveBase(e), clone(e));
        persistir();
      },
      async excluir(chave) {
        base.delete(chave);
        persistir();
      },
    },
  };
}
