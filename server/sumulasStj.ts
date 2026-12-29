/**
 * Atualização da base de súmulas do STJ pelo administrador (sem console nem nova publicação): baixa o PDF oficial de
 * enunciados, lê, confere e guarda a cópia no armazenamento do sistema (Firestore em produção). As instâncias leem a
 * cópia ao subir; os navegadores a recebem por GET /api/sumulas-stj.
 */
import { baixarOficial } from './baixarOficial';
import { gunzipSync, gzipSync } from 'node:zlib';
import { definirSumulasStj, diferencasSumulas, lerSumulasStj, sumulasStj, validarSumulasStj, type SumulaStj } from '../shared/sumulasStj';
import { textoDoPdf } from './pdfTexto';
import type { Store } from './store/types';

export const URL_SUMULAS_STJ =
  process.env.STJ_SUMULAS_URL || 'https://www.stj.jus.br/docs_internet/jurisprudencia/tematica/download/SU/Verbetes/VerbetesSTJ_asc.pdf';
const ARQUIVO = 'sumulas-stj.json.gz';

let store: Store | null = null;

/** Lê a cópia guardada (se for mais nova que a que acompanha o sistema). */
export async function configurarSumulasStj(s: Store): Promise<void> {
  store = s;
  try {
    const g = await s.arquivos.ler(ARQUIVO);
    if (g) definirSumulasStj(JSON.parse(gunzipSync(g.dados).toString('utf8')) as SumulaStj[], g.em);
  } catch (e) {
    console.log(JSON.stringify({ severity: 'WARNING', evento: 'sumulas_stj_copia_invalida', erro: (e as Error).message }));
  }
}

export interface ResultadoAtualizacaoSumulas {
  em: string;
  total: number;
  canceladas: number;
  ultima: number;
  novas: number[];
  canceladasAgora: number[];
  alteradas: number[];
}

/** Baixa o PDF oficial, lê e, se estiver íntegro, passa a usar e guarda a nova base. */
export async function atualizarSumulasStj(
  baixar: (url: string) => Promise<Uint8Array> = baixarPdf,
  ler: (pdf: Uint8Array) => Promise<string> = textoDoPdf,
): Promise<ResultadoAtualizacaoSumulas> {
  const lista = lerSumulasStj(await ler(await baixar(URL_SUMULAS_STJ)));
  const erro = validarSumulasStj(lista);
  if (erro) throw new Error(`A base não foi trocada: ${erro}.`);
  const antes = sumulasStj().lista;
  const d = diferencasSumulas(antes, lista);
  // a data do dia (com hora, para valer mesmo se atualizada duas vezes no dia)
  const em = new Date().toISOString();
  definirSumulasStj(lista, em);
  await store?.arquivos.gravar(ARQUIVO, gzipSync(JSON.stringify(lista)), em);
  console.log(JSON.stringify({ severity: 'INFO', evento: 'sumulas_stj_atualizadas', total: lista.length, ...d }));
  return {
    em,
    total: lista.length,
    canceladas: lista.filter((x) => x.situacao === 'cancelada').length,
    ultima: lista[lista.length - 1].numero,
    novas: d.novas,
    canceladasAgora: d.canceladas,
    alteradas: d.alteradas,
  };
}

async function baixarPdf(url: string): Promise<Uint8Array> {
  const r = await baixarOficial(url, 60_000, 'application/pdf', 60 * 1024 * 1024);
  if (!r.ok) throw new Error(`O STJ respondeu HTTP ${r.status} ao baixar o PDF das súmulas.`);
  const b = new Uint8Array(r.dados);
  if (b.length < 10_000 || String.fromCharCode(...b.slice(0, 4)) !== '%PDF') throw new Error('O endereço do STJ não devolveu um PDF.');
  return b;
}
