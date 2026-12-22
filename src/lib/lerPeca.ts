import type { UploadedFileItem } from '../types/admissibility';
import { extrairPdf } from './pdfText';

export const MAX_BYTES_PECA = 60 * 1048576;
/** Tipos aceitos como peça, em todos os modos: PDF e Markdown (texto pronto). */
export const ACEITA_PECAS = 'application/pdf,.pdf,.md';
export const ehPdf = (f: File) => /\.pdf$/i.test(f.name) || (f.type === 'application/pdf' && !ehMd(f));
export const ehMd = (f: File) => /\.md$/i.test(f.name);

/** Texto de um arquivo .md: UTF-8 ou, se não for, a codificação antiga do Windows. */
async function lerMd(f: File): Promise<string> {
  const bytes = await f.arrayBuffer();
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes);
  }
  return texto.replace(/\r\n?/g, '\n');
}

export type Leitura = Pick<UploadedFileItem, 'modo' | 'paginas' | 'textPreview' | 'caracteres' | 'linhasRemovidas' | 'protocolo' | 'avisoExtracao'>;

/** Lê uma peça no navegador. PDF sem texto (ou ilegível) segue no original; .md vazio lança erro. */
export async function lerPeca(f: File): Promise<Leitura> {
  if (!ehPdf(f)) {
    const texto = await lerMd(f);
    if (!texto.trim()) throw new Error('o arquivo está vazio.');
    return { modo: 'texto', textPreview: texto, caracteres: texto.length };
  }
  try {
    const r = await extrairPdf(f);
    if (r.escaneado || r.caracteres === 0)
      return { modo: 'pdf', paginas: r.paginas, avisoExtracao: 'PDF sem camada de texto (escaneado): será enviado como PDF, com mais tokens. Se possível, use uma versão pesquisável.' };
    return { modo: 'texto', paginas: r.paginas, textPreview: r.texto, caracteres: r.caracteres, linhasRemovidas: r.linhasRemovidas, protocolo: r.protocolo ?? undefined };
  } catch {
    return { modo: 'pdf', avisoExtracao: 'Não foi possível ler o texto deste PDF: será enviado o arquivo original.' };
  }
}
