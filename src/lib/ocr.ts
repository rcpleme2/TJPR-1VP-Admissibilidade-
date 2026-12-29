/**
 * OCR das páginas digitalizadas, no próprio navegador (Tesseract em português): a imagem não sai do computador.
 * Os arquivos do motor vêm do próprio sistema (plugin "arquivos-ocr" em vite.config.ts), só quando há o que ler.
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import type { Worker as Leitor } from 'tesseract.js';

/** Páginas lidas por peça; as demais ficam marcadas como não lidas. */
export const MAX_PAGINAS_OCR = 100;
const MAX_MS_POR_PAGINA = 60_000;
const DPI = 200;
const MAX_LADO = 4000;

const endereco = (caminho: string) => new URL(`/ocr/${caminho}`, window.location.origin).href;
/** Decodificadores de imagem do pdf.js (JBIG2 e JPEG 2000, comuns em digitalizações). */
export const WASM_PDFJS = () => endereco('pdfjs/');

async function imagemDaPagina(page: PDFPageProxy): Promise<Blob> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(DPI / 72, MAX_LADO / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return await new Promise<Blob>((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('imagem da página não gerada'))), 'image/png'));
  } finally {
    canvas.width = canvas.height = 0; // libera a memória já
    page.cleanup();
  }
}

const comPrazo = <T>(p: Promise<T>): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, falha) => (t = setTimeout(() => falha(new Error('OCR sem resposta')), MAX_MS_POR_PAGINA)))]).finally(() => clearTimeout(t));
};

/** Um leitor por peça. `ler` devolve null se a página não pôde ser lida; nunca impede a leitura do resto da peça. */
export function abrirOcr() {
  let leitor: Promise<Leitor> | null = null;
  let falhas = 0;
  const fechar = () => {
    void leitor?.then((l) => l.terminate()).catch(() => {});
    leitor = null;
  };
  const abrir = async () => {
    const { createWorker, OEM } = await import('tesseract.js');
    return createWorker('por', OEM.LSTM_ONLY, {
      workerPath: endereco('worker.min.js'),
      corePath: endereco('nucleo'),
      langPath: endereco('idioma'),
      workerBlobURL: false,
      errorHandler: () => {}, // a falha já chega pela promessa
    });
  };
  return {
    async ler(page: PDFPageProxy): Promise<{ texto: string; confianca: number } | null> {
      if (falhas >= 2) return null; // o motor não abre ou travou: não insiste em cada página
      try {
        const imagem = await imagemDaPagina(page);
        const { data } = await comPrazo((leitor ??= abrir()).then((l) => l.recognize(imagem)));
        falhas = 0;
        return { texto: data.text, confianca: data.confidence };
      } catch {
        falhas++;
        fechar();
        return null;
      }
    },
    fechar,
  };
}
