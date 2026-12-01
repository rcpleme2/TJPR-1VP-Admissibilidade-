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

type Pasta = FileSystemDirectoryHandle;

export const copilotDisponivel = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window && window.top === window.self;

export async function pastaSalva(): Promise<Pasta | null> {
  try {
    return (await op<Pasta | undefined>(KV, 'readonly', (s) => s.get('pasta'))) ?? null;
  } catch {
    return null;
  }
}

/** Abre o seletor de pastas do Chrome (precisa de clique do usuário) e cria as subpastas entrada/ e saida/. */
export async function escolherPasta(): Promise<Pasta> {
  const h: Pasta = await (window as any).showDirectoryPicker({ id: 'tjpr-copilot', mode: 'readwrite' });
  await h.getDirectoryHandle('entrada', { create: true });
  await h.getDirectoryHandle('saida', { create: true });
  await op(KV, 'readwrite', (s) => s.put(h, 'pasta'));
  return h;
}

export async function esquecerPasta() {
  await op(KV, 'readwrite', (s) => s.delete('pasta'));
}

/** O navegador ainda permite ler e gravar na pasta? Com `pedir`, mostra a pergunta (precisa de clique do usuário). */
export async function temPermissao(h: Pasta, pedir = false): Promise<boolean> {
  const o = { mode: 'readwrite' } as const;
  const anyH = h as any;
  if ((await anyH.queryPermission?.(o)) === 'granted') return true;
  if (!pedir) return false;
  return (await anyH.requestPermission?.(o)) === 'granted';
}

export async function gravarPedido(h: Pasta, nome: string, texto: string) {
  const dir = await h.getDirectoryHandle('entrada', { create: true });
  const arq = await dir.getFileHandle(nome, { create: true });
  const w = await (arq as any).createWritable();
  await w.write(new Blob([texto], { type: 'text/markdown' }));
  await w.close();
}

/** Texto da resposta, ou null se ainda não chegou (ou se o OneDrive ainda está baixando o arquivo). */
export async function lerResposta(h: Pasta, nome: string): Promise<string | null> {
  try {
    const dir = await h.getDirectoryHandle('saida', { create: true });
    const arq = await dir.getFileHandle(nome);
    const f = await arq.getFile();
    if (!f.size) return null;
    return await f.text();
  } catch {
    return null;
  }
}

/** Apaga os arquivos do exame nas duas pastas (os autos não ficam no OneDrive depois de concluído). */
export async function limparArquivos(h: Pasta, id: string) {
  for (const sub of ['entrada', 'saida']) {
    try {
      const dir = await h.getDirectoryHandle(sub);
      for await (const nome of (dir as any).keys() as AsyncIterable<string>) {
        if (nome.startsWith(`${id}-`)) await dir.removeEntry(nome).catch(() => {});
      }
    } catch {
      /* pasta ausente ou sem permissão */
    }
  }
}

// --- exames em andamento --------------------------------------------------------------------------

export type EtapaExame = 'analista' | 'verificador' | 'consolidacao' | 'pronto' | 'erro';

export interface ExameCopilot {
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

export const listarExames = async (): Promise<ExameCopilot[]> => {
  try {
    const l = await op<ExameCopilot[]>(EXAMES, 'readonly', (s) => s.getAll());
    return l.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
  } catch {
    return [];
  }
};
export const salvarExame = (e: ExameCopilot) => op(EXAMES, 'readwrite', (s) => s.put(e));
export const removerExame = (id: string) => op(EXAMES, 'readwrite', (s) => s.delete(id));

export const novoId = () => `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8)}`;
