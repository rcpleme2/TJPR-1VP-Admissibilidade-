import { extrairDataProtocolo, type ProtocoloDetectado } from '../../shared/protocolo';
import { areaDeImagens, avisoDigitalizadas, caracteresUteis, juntarOcr, montarMarkdown, pareceEscaneado, precisaOcr, type PaginaDigitalizada } from '../../shared/textoPdf';
import { abrirOcr, MAX_PAGINAS_OCR, WASM_PDFJS } from './ocr';

export interface PdfExtraido {
  texto: string;
  paginas: number;
  caracteres: number;
  escaneado: boolean;
  linhasRemovidas: number;
  protocolo: ProtocoloDetectado | null;
  /** Páginas lidas por OCR ou que ficaram sem leitura. */
  aviso?: string;
}

interface ItemTexto {
  str: string;
  transform: number[];
  hasEOL?: boolean;
}

/** Extrai o texto de um PDF no navegador (pdf.js carregado sob demanda) e o converte em Markdown enxuto. */
export async function extrairPdf(file: File, onProgresso?: (etapa: string) => void): Promise<PdfExtraido> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: WASM_PDFJS() });
  const doc = await task.promise;
  const linhasPorPagina: string[][] = [];
  const digitalizadas = new Map<number, PaginaDigitalizada>();
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const linhas: string[] = [];
      let atual = '';
      let ultimoY: number | null = null;
      for (const it of content.items as ItemTexto[]) {
        if (typeof it.str !== 'string') continue;
        const y = it.transform?.[5] ?? 0;
        const altura = Math.abs(it.transform?.[3] ?? 10) || 10;
        if (ultimoY !== null && Math.abs(y - ultimoY) > altura * 0.6) {
          linhas.push(atual);
          atual = '';
        }
        atual += it.str;
        ultimoY = y;
        if (it.hasEOL) {
          linhas.push(atual);
          atual = '';
          ultimoY = null;
        }
      }
      if (atual) linhas.push(atual);
      linhasPorPagina.push(linhas);
      page.cleanup();
    }
    // páginas que são imagem: sem o OCR, o conteúdo delas sumiria do texto sem aviso
    const uteis = caracteresUteis(linhasPorPagina);
    const candidatas: number[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (!precisaOcr(uteis[n - 1], 1)) continue;
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      if (precisaOcr(uteis[n - 1], areaDeImagens(await page.getOperatorList(), pdfjs.OPS, width * height))) candidatas.push(n);
      page.cleanup();
    }
    if (candidatas.length) {
      const ocr = abrirOcr();
      try {
        for (const [i, n] of candidatas.entries()) {
          onProgresso?.(`lendo página digitalizada ${i + 1} de ${candidatas.length} (OCR)…`);
          const lido = i < MAX_PAGINAS_OCR ? await ocr.ler(await doc.getPage(n)) : null;
          const r = juntarOcr(linhasPorPagina[n - 1], lido);
          linhasPorPagina[n - 1] = r.linhas;
          if (r.situacao) digitalizadas.set(n, r.situacao);
        }
      } finally {
        ocr.fechar();
      }
    }
  } finally {
    await task.destroy();
  }
  const md = montarMarkdown(linhasPorPagina, digitalizadas);
  const ilegiveis = [...digitalizadas.values()].filter((s) => s === 'ilegivel').length;
  return {
    texto: md.texto,
    paginas: md.paginas,
    caracteres: md.caracteres,
    // a maior parte sem leitura: melhor a IA ver o PDF
    escaneado: pareceEscaneado(md) || ilegiveis > doc.numPages / 2,
    linhasRemovidas: md.linhasRepetidasRemovidas,
    protocolo: extrairDataProtocolo(linhasPorPagina.map((l) => l.join('\n'))),
    aviso: avisoDigitalizadas(digitalizadas),
  };
}
