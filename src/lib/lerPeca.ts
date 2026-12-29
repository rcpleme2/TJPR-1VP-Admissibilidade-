import type { UploadedFileItem } from '../types/admissibility';
import { extrairPdf } from './pdfText';

export const MAX_BYTES_PECA = 60 * 1048576;
/** Tipos aceitos como peça, em todos os modos: PDF e Markdown (texto pronto). */
export const ACEITA_PECAS = 'application/pdf,.pdf,.md';
export const ehPdf = (f: File) => /\.pdf$/i.test(f.name) || (f.type === 'application/pdf' && !ehMd(f));
export const ehMd = (f: File) => /\.md$/i.test(f.name);

/** Esperas entre as tentativas de abrir um arquivo ocupado (antivírus, OneDrive, conversor ainda gravando…). */
const ESPERAS_MS = [300, 1000, 2500];
const semAcesso = (e: unknown) => ['NotReadableError', 'NotFoundError', 'InvalidStateError', 'NoModificationAllowedError'].includes((e as Error)?.name);

/** Cópia do arquivo na memória: depois dela, mudanças no arquivo do computador não atrapalham a leitura nem o envio. */
export async function copiarArquivo(obter: () => Promise<File>): Promise<File> {
  for (let i = 0; ; i++) {
    try {
      const f = await obter();
      if (f.size > MAX_BYTES_PECA) throw new Error('tem mais de 60 MB.');
      return new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified });
    } catch (e) {
      if (!semAcesso(e)) throw e;
      if (i >= ESPERAS_MS.length)
        throw new Error('o navegador não conseguiu abrir o arquivo. Ele pode estar aberto em outro programa, ainda em sincronização (OneDrive, Google Drive) ou ter sido alterado. Feche-o ou aguarde e tente de novo.');
      await new Promise((ok) => setTimeout(ok, ESPERAS_MS[i]));
    }
  }
}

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

export type Leitura = Pick<UploadedFileItem, 'modo' | 'arquivo' | 'paginas' | 'textPreview' | 'caracteres' | 'linhasRemovidas' | 'protocolo' | 'avisoExtracao'>;

/** Lê uma peça no navegador. PDF sem texto (ou ilegível) segue no original; .md vazio lança erro. */
export async function lerPeca(origem: File | (() => Promise<File>), onProgresso?: (etapa: string) => void): Promise<Leitura> {
  const f = await copiarArquivo(typeof origem === 'function' ? origem : async () => origem);
  if (!ehPdf(f)) {
    const texto = await lerMd(f);
    if (!texto.trim()) throw new Error('o arquivo está vazio.');
    return { modo: 'texto', textPreview: texto, caracteres: texto.length };
  }
  try {
    const r = await extrairPdf(f, onProgresso);
    if (r.escaneado || r.caracteres === 0)
      return { modo: 'pdf', arquivo: f, paginas: r.paginas, avisoExtracao: 'PDF digitalizado, e o OCR não conseguiu ler a maior parte: será enviado como PDF, com mais tokens. Se possível, use uma versão pesquisável.' };
    return { modo: 'texto', paginas: r.paginas, textPreview: r.texto, caracteres: r.caracteres, linhasRemovidas: r.linhasRemovidas, protocolo: r.protocolo ?? undefined, avisoExtracao: r.aviso };
  } catch {
    return { modo: 'pdf', arquivo: f, avisoExtracao: 'Não foi possível ler o texto deste PDF: será enviado o arquivo original.' };
  }
}
