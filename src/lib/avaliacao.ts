import { CasoAvaliacaoSchema, montarCasoAvaliacao, type ArquivoAvaliacao, type CasoAvaliacao } from '../../shared/avaliacao';
import type { ResultadoAssistente } from '../../shared/assistente';
import type { UploadedFileItem } from '../types/admissibility';
import { montarPedido } from './api';
import { extrairPdf } from './pdfText';

/** Lê de novo uma peça escolhida pela pessoa, do mesmo modo que a tela de envio. */
export async function lerPeca(f: File, role: UploadedFileItem['role']): Promise<UploadedFileItem> {
  const base = { id: f.name, name: f.name, size: f.size, role, label: f.name, arquivo: f };
  if (!/\.pdf$/i.test(f.name)) return { ...base, modo: 'texto', textPreview: await f.text() };
  const r = await extrairPdf(f);
  return r.escaneado || !r.caracteres ? { ...base, modo: 'pdf', paginas: r.paginas } : { ...base, modo: 'texto', textPreview: r.texto, paginas: r.paginas };
}

export async function baixarCaso(r: ResultadoAssistente, pecas: UploadedFileItem[]) {
  const { files } = await montarPedido({ provider: 'claude', files: pecas, appealType: 'resp', notes: '', prazo: undefined as never });
  const caso = montarCasoAvaliacao(r, files as ArquivoAvaliacao[]);
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([JSON.stringify(caso)], { type: 'application/json' })),
    download: `caso-avaliacao-${r.dados.autos.replace(/[^\d.-]/g, '') || 'sem-numero'}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function lerCaso(f: File): Promise<CasoAvaliacao> {
  let bruto: unknown;
  try {
    bruto = JSON.parse(await f.text());
  } catch {
    throw new Error(`${f.name}: não é um arquivo de caso de avaliação.`);
  }
  const r = CasoAvaliacaoSchema.safeParse(bruto);
  if (!r.success) throw new Error(`${f.name}: não é um arquivo de caso de avaliação.`);
  return r.data;
}

/** As peças do caso no formato da tela de envio. */
export const pecasDoCaso = (c: CasoAvaliacao): UploadedFileItem[] =>
  c.arquivos.map((a, i) => {
    const base = { id: String(i), name: a.name, size: 0, role: a.role, label: a.name, paginas: a.paginas };
    if (a.mimeType === 'text/plain') return { ...base, modo: 'texto' as const, textPreview: a.textPreview ?? '' };
    const bytes = Uint8Array.from(atob(a.dataBase64 ?? ''), (ch) => ch.charCodeAt(0));
    return { ...base, modo: 'pdf' as const, arquivo: new File([bytes], a.name, { type: a.mimeType }) };
  });
