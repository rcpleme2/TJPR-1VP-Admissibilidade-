/**
 * Texto das peças guardado no servidor por DIAS_PECAS_SERVIDOR dias, para reabrir o exame em outro computador.
 *
 * Só entra texto já sem os dados das pessoas (marcas no lugar), de exame anonimizado, também dos registros restritos. PDF
 * nunca é guardado: de peça sem texto (escaneada) fica só o aviso. O nome do arquivo também não é gravado. Quem pode abrir
 * o registro pode ler as peças dele.
 */
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { z } from 'zod';
import { identificadores } from '../shared/anonimizacao';
import { DIAS_PECAS_SERVIDOR } from '../shared/regras';
import type { Store } from './store';

const compactar = promisify(gzip);
const descompactar = promisify(gunzip);

/** Uma por documento do registro, na mesma ordem. */
export const PecasSchema = z.object({
  pecas: z.array(z.object({ texto: z.string().max(8_000_000), paginas: z.number().int().min(0).max(100_000).optional() })).min(1).max(40),
});
export type Pecas = z.infer<typeof PecasSchema>['pecas'];

/** Onde o banco está; vazio se não informado. */
export const localDoBanco = () => (process.env.FIRESTORE_LOCAL ?? '').trim();
const usaFirestore = () => (process.env.STORE || (process.env.NODE_ENV === 'production' ? 'firestore' : 'file')) === 'firestore';
/** As peças só são guardadas com o banco no Brasil. Fora do Firestore (testes, desenvolvimento) o banco é local. */
export const guardaPecas = () => !usaFirestore() || localDoBanco().startsWith('southamerica-');

/** Tipos de identificador ainda presentes no texto (nunca os valores), ou null. */
export function identificadoresNasPecas(pecas: Pecas): Record<string, number> | null {
  const r = identificadores(pecas.map((p) => p.texto).join('\n')) as Record<string, number>;
  return Object.keys(r).length ? r : null;
}

export async function gravarPecas(store: Store, id: string, pecas: Pecas, agora = new Date()) {
  const dados = await compactar(Buffer.from(JSON.stringify(pecas)));
  const expiraEm = new Date(agora.getTime() + DIAS_PECAS_SERVIDOR * 86_400_000).toISOString();
  await store.pecas.gravar(id, { dados, em: agora.toISOString(), expiraEm });
  return { expiraEm, bytes: dados.length };
}

export async function lerPecas(store: Store, id: string, agora = new Date()): Promise<{ pecas: Pecas; expiraEm: string } | null> {
  const g = await store.pecas.ler(id, agora);
  return g ? { pecas: JSON.parse((await descompactar(g.dados)).toString('utf8')) as Pecas, expiraEm: g.expiraEm } : null;
}

/** Apaga o que venceu ao ligar e a cada hora de uso (a política de TTL do banco cobre o tempo em que o servidor está parado). */
export function criarLimpeza(store: Store, avisar: (e: Record<string, unknown>) => void) {
  let proxima = 0;
  return () => {
    if (Date.now() < proxima) return;
    proxima = Date.now() + 3_600_000;
    store.pecas.limpar().then(
      (n) => n && avisar({ evento: 'pecas_vencidas_apagadas', registros: n }),
      (e) => avisar({ evento: 'limpeza_pecas_falhou', ok: false, erro: (e as Error)?.name }),
    );
  };
}
