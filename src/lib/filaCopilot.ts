/**
 * Fila do Copilot numa pasta sincronizada do OneDrive.
 *
 * O navegador grava o pedido em "entrada/<id>-<etapa>.md"; um fluxo do Copilot Studio / Power Automate, disparado pela
 * criação do arquivo, roda o agente e grava a resposta em "saida/<id>-<etapa>.json". O sistema confere a pasta de
 * tempos em tempos e segue o exame quando a resposta aparece. O acesso à pasta usa a File System Access API do Chrome:
 * funciona numa aba comum (no painel lateral da extensão o Chrome não oferece essa API).
 *
 * A pasta escolhida e os exames em andamento ficam no IndexedDB deste navegador, para sobreviver a recarregar a página.
 */

import { origemDaExtensao } from './extensao';

const BANCO = 'tjpr1vp-copilot';
const KV = 'kv';
const EXAMES = 'exames';

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(KV);
      r.result.createObjectStore(EXAMES, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function op<T>(loja: string, modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await abrir();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(loja, modo);
      const r = fn(t.objectStore(loja));
      r.onsuccess = () => resolve(r.result as T);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

// --- pasta --------------------------------------------------------------------------------------

/**
 * A pasta sincronizada, vista pelo sistema. Numa aba comum, o próprio navegador acessa a pasta (File System Access API).
 * Dentro da extensão (painel lateral ou janela própria) o Chrome não oferece essa API a páginas embutidas; quem acessa a
 * pasta é a página da extensão que embute o sistema, por mensagens (extensão 1.4.0 ou mais nova).
 */
export interface PastaCopilot {
  nome: string;
  /** O navegador ainda permite ler e gravar? Com `pedir`, mostra a pergunta (precisa de clique do usuário). */
  permitido(pedir?: boolean): Promise<boolean>;
  gravar(nome: string, texto: string): Promise<void>;
  /** Texto da resposta em saida/, ou null se ainda não chegou. */
  ler(nome: string): Promise<string | null>;
  /** Apaga os arquivos do exame nas duas pastas (os autos não ficam no OneDrive depois de concluído). */
  limpar(id: string): Promise<void>;
}

const viaPonte = () => origemDaExtensao() !== null;
const apiLocal = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window && window.top === window.self;

/** Dá para usar o Copilot aqui? (aba comum do Chrome/Edge, ou dentro da extensão) */
export const copilotDisponivel = () => apiLocal() || viaPonte();

// - acesso direto (aba comum) -

const local = (h: FileSystemDirectoryHandle): PastaCopilot => ({
  nome: h.name,
  async permitido(pedir = false) {
    const o = { mode: 'readwrite' } as const;
    const anyH = h as any;
    if ((await anyH.queryPermission?.(o)) === 'granted') return true;
    if (!pedir) return false;
    return (await anyH.requestPermission?.(o)) === 'granted';
  },
  async gravar(nome, texto) {
    const dir = await h.getDirectoryHandle('entrada', { create: true });
    const arq = await dir.getFileHandle(nome, { create: true });
    const w = await (arq as any).createWritable();
    await w.write(new Blob([texto], { type: 'text/markdown' }));
    await w.close();
  },
  async ler(nome) {
    try {
      const dir = await h.getDirectoryHandle('saida', { create: true });
      const f = await (await dir.getFileHandle(nome)).getFile();
      return f.size ? await f.text() : null;
    } catch {
      return null;
    }
  },
  async limpar(id) {
    for (const sub of ['entrada', 'saida']) {
      try {
        const dir = await h.getDirectoryHandle(sub);
        const nomes: string[] = [];
        for await (const n of (dir as any).keys() as AsyncIterable<string>) if (n.startsWith(`${id}-`)) nomes.push(n);
        for (const n of nomes) await dir.removeEntry(n).catch(() => {});
      } catch {
        /* pasta ausente ou sem permissão */
      }
    }
  },
});

// - pela extensão (painel lateral / janela) -

let seq = 0;
const esperando = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void; timer: number }>();
let ouvindoPonte = false;

function pedirPonte<T>(op: string, args: Record<string, unknown> = {}, prazoMs = 15_000): Promise<T> {
  const origem = origemDaExtensao();
  if (!origem) return Promise.reject(new Error('Fora da extensão.'));
  if (!ouvindoPonte) {
    ouvindoPonte = true;
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || e.origin !== origem) return;
      const m = e.data as { tipo?: string; id?: string; ok?: boolean; valor?: unknown; erro?: string; nomeErro?: string };
      if (m?.tipo !== 'tjpr:pasta-r' || !m.id) return;
      const p = esperando.get(m.id);
      if (!p) return;
      esperando.delete(m.id);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.valor);
      else {
        const err = new Error(m.erro || 'Falha ao acessar a pasta.');
        if (m.nomeErro) err.name = m.nomeErro;
        p.reject(err);
      }
    });
  }
  const id = `p${++seq}`;
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      esperando.delete(id);
      reject(new Error('A extensão não respondeu. Atualize a extensão do Chrome para a versão 1.4.0 ou mais nova (Configurações › Extensão do Chrome).'));
    }, prazoMs);
    esperando.set(id, { resolve, reject, timer });
    window.parent.postMessage({ tipo: 'tjpr:pasta', id, op, ...args }, origem);
  });
}

const ponte = (nome: string): PastaCopilot => ({
  nome,
  permitido: (pedir = false) => pedirPonte<boolean>('permitido', { pedir }, pedir ? 120_000 : 15_000),
  gravar: (n, texto) => pedirPonte<void>('gravar', { nome: n, texto }, 60_000),
  ler: (n) => pedirPonte<string | null>('ler', { nome: n }, 60_000),
  limpar: (id) => pedirPonte<void>('limpar', { exame: id }),
});

// - escolha e lembrança da pasta -

export async function pastaSalva(): Promise<PastaCopilot | null> {
  try {
    if (viaPonte()) {
      const nome = await pedirPonte<string | null>('status', {}, 4000);
      return nome ? ponte(nome) : null;
    }
    const h = await op<FileSystemDirectoryHandle | undefined>(KV, 'readonly', (s) => s.get('pasta'));
    return h ? local(h) : null;
  } catch {
    return null;
  }
}

/** Abre o seletor de pastas do Chrome (precisa de clique do usuário) e cria as subpastas entrada/ e saida/. */
export async function escolherPasta(): Promise<PastaCopilot> {
  if (viaPonte()) return ponte(await pedirPonte<string>('escolher', {}, 300_000));
  const h: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'tjpr-copilot', mode: 'readwrite' });
  await h.getDirectoryHandle('entrada', { create: true });
  await h.getDirectoryHandle('saida', { create: true });
  await op(KV, 'readwrite', (s) => s.put(h, 'pasta'));
  return local(h);
}

export async function esquecerPasta() {
  if (viaPonte()) return void (await pedirPonte('esquecer'));
  await op(KV, 'readwrite', (s) => s.delete('pasta'));
}

// --- exames em andamento --------------------------------------------------------------------------

export type EtapaExame = 'analista' | 'verificador' | 'consolidacao' | 'pronto' | 'erro';

export interface ExameCopilot {
  /** Conta que criou o exame neste navegador. */
  conta?: string;
  id: string;
  titulo: string;
  criadoEm: string;
  inicio: number;
  /** Corpo da requisição de análise (arquivos já convertidos), reenviado às etapas do servidor. */
  pedido: any;
  papeis: { analista: string; verificador: string };
  /** Modelo e chave (só a indicação de usar a do servidor) dos papéis feitos pela API. */
  modelos: { analista?: string; verificador?: string };
  etapa: EtapaExame;
  /** Arquivo de resposta esperado na pasta saida/, quando a etapa atual está com o Copilot. */
  aguardando?: string;
  pedidoMd?: string;
  tentativa: number;
  /** Quando o pedido atual foi gravado, e o tamanho da resposta na última conferência (espera o OneDrive terminar de baixar). */
  desde?: number;
  tamanhoVisto?: number;
  /** Avisos sobre o pedido (ex.: PDF digitalizado que não foi ao Copilot). */
  alertas?: string[];
  analise?: unknown;
  verificacao?: unknown;
  custos: unknown[];
  motores: { analista?: { provedor: string; modelo: string }; verificador?: { provedor: string; modelo: string } };
  mensagem?: string;
  resultado?: unknown;
  avisos?: unknown[];
}

const todosExames = async (): Promise<ExameCopilot[]> => {
  try {
    const l = await op<ExameCopilot[]>(EXAMES, 'readonly', (s) => s.getAll());
    return l.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
  } catch {
    return [];
  }
};
// a conta que gravou cada exame; os gravados antes disso são da primeira conta usada neste navegador
const lerChave = (k: string) => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
const conta = () => lerChave('tjpr1vp:dono');
const primeiraConta = () => {
  const p = lerChave('tjpr1vp:primeiro-dono');
  if (p || !conta()) return p;
  try {
    localStorage.setItem('tjpr1vp:primeiro-dono', conta());
  } catch {
    /* sem armazenamento */
  }
  return conta();
};
export const listarExames = async (): Promise<ExameCopilot[]> => {
  const primeira = primeiraConta();
  return (await todosExames()).filter((e) => (e.conta ?? primeira) === conta());
};
export const salvarExame = (e: ExameCopilot) => op(EXAMES, 'readwrite', (s) => s.put({ ...e, conta: e.conta ?? conta() }));
export const removerExame = (id: string) => op(EXAMES, 'readwrite', (s) => s.delete(id));

export const novoId = () => `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8)}`;
