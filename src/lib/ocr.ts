/**
 * OCR das páginas digitalizadas, no próprio navegador (Tesseract em português): a imagem não sai do computador.
 * Os arquivos do motor vêm do próprio sistema (plugin "arquivos-ocr" em vite.config.ts), só quando há o que ler.
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import type { Worker as Leitor } from 'tesseract.js';
import type { Retangulo } from '../../shared/textoPdf';

/** Leituras por peça (páginas digitalizadas e imagens coladas); as demais ficam marcadas como não lidas. */
export const MAX_LEITURAS_OCR = 100;
const MAX_MS_POR_PAGINA = 60_000;
const DPI = 200;
/** Print colado: letra menor e área pequena, vale a resolução maior. */
const DPI_IMAGEM = 300;
const MAX_LADO = 4000;

const endereco = (caminho: string) => new URL(`/ocr/${caminho}`, window.location.origin).href;
/** Decodificadores de imagem do pdf.js (JBIG2 e JPEG 2000, comuns em digitalizações). */
export const WASM_PDFJS = () => endereco('pdfjs/');

async function imagemDaPagina(page: PDFPageProxy, area?: Retangulo): Promise<Blob> {
  const base = page.getViewport({ scale: 1 });
  const [[x0, y0], [x1, y1]] = area ? [base.convertToViewportPoint(area.x, area.y), base.convertToViewportPoint(area.x + area.w, area.y + area.h)] : [[0, 0], [base.width, base.height]];
  const [largura, altura] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
  const scale = Math.min((area ? DPI_IMAGEM : DPI) / 72, MAX_LADO / Math.max(largura, altura));
  const viewport = page.getViewport({ scale, offsetX: -Math.min(x0, x1) * scale, offsetY: -Math.min(y0, y1) * scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(largura * scale);
  canvas.height = Math.ceil(altura * scale);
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

/** Um leitor por peça. `ler` lê a página ou só uma área dela; devolve null se não deu para ler; nunca impede a leitura do resto da peça. */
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
    async ler(page: PDFPageProxy, area?: Retangulo): Promise<{ texto: string; confianca: number } | null> {
      if (falhas >= 2) return null; // o motor não abre ou travou: não insiste em cada página
      try {
        const imagem = await imagemDaPagina(page, area);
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
