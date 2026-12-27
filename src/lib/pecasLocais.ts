/**
 * Peças dos exames guardadas neste navegador (IndexedDB), para conferir o texto depois. Em outro computador ou
 * navegador, elas não existem: lá só há o texto sem os nomes, que o servidor guarda por alguns dias (server/pecas).
 * Cada pessoa só vê as que ela mesma usou.
 */
import type { UploadedFileItem } from '../types/admissibility';

const BANCO = 'tjpr1vp-pecas';
const LOJA = 'exames';
/** Dias sem abrir o registro até as peças serem apagadas deste navegador. */
export const DIAS_PECAS = 90;

interface Guardado {
  chave: string;
  em: number;
  files: UploadedFileItem[];
}
const chaveDe = (usuarioId: string, casoId: string) => `${usuarioId}:${casoId}`;

async function comLoja<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => void r.result.createObjectStore(LOJA, { keyPath: 'chave' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(LOJA, modo);
      const r = fn(t.objectStore(LOJA));
      // só depois de a transação terminar: a falta de espaço aparece no fim dela
      t.oncomplete = () => resolve(r.result as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

/** Grava as peças do registro. Devolve false se o navegador não permitir ou não houver espaço. */
export async function guardarPecas(usuarioId: string, casoId: string, files: UploadedFileItem[]): Promise<boolean> {
  try {
    // com texto extraído, guarda só o texto; o arquivo original fica apenas para os PDFs escaneados
    const g: Guardado = { chave: chaveDe(usuarioId, casoId), em: Date.now(), files: files.map((f) => (f.modo === 'pdf' ? f : { ...f, arquivo: undefined })) };
    await comLoja('readwrite', (s) => s.put(g));
    return true;
  } catch {
    return false;
  }
}

export async function lerPecasGuardadas(usuarioId: string, casoId: string): Promise<UploadedFileItem[]> {
  try {
    const g = await comLoja<Guardado | undefined>('readonly', (s) => s.get(chaveDe(usuarioId, casoId)));
    if (!g) return [];
    void comLoja('readwrite', (s) => s.put({ ...g, em: Date.now() })).catch(() => {});
    return g.files;
  } catch {
    return [];
  }
}

export async function apagarPecas(usuarioId: string, casoId: string): Promise<void> {
  await comLoja('readwrite', (s) => s.delete(chaveDe(usuarioId, casoId)));
}

/** Apaga as peças dos registros que não são abertos aqui há muito tempo. */
export async function limparPecasAntigas(): Promise<void> {
  const limite = Date.now() - DIAS_PECAS * 86_400_000;
  await comLoja('readwrite', (s) => {
    const r = s.openCursor();
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return;
      if ((c.value as Guardado).em < limite) c.delete();
      c.continue();
    };
    return r;
  }).catch(() => {});
}
