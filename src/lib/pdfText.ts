import { extrairDataProtocolo, type ProtocoloDetectado } from '../../shared/protocolo';
import {
  areaDeImagens,
  avisoDigitalizadas,
  caracteresUteis,
  juntarOcr,
  montarMarkdown,
  pareceEscaneado,
  posicaoDaImagem,
  precisaOcr,
  printsColados,
  retangulosDeImagens,
  textoDaImagem,
  type ImagensDaPagina,
  type PaginaDigitalizada,
  type Retangulo,
} from '../../shared/textoPdf';
import { abrirOcr, MAX_LEITURAS_OCR, WASM_PDFJS } from './ocr';

export interface PdfExtraido {
  texto: string;
  paginas: number;
  caracteres: number;
  escaneado: boolean;
  linhasRemovidas: number;
  protocolo: ProtocoloDetectado | null;
  /** Páginas e imagens lidas por OCR ou que ficaram sem leitura. */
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
  /** Altura de cada linha na página, para pôr o texto das imagens no lugar. */
  const alturas: number[][] = [];
  const digitalizadas = new Map<number, PaginaDigitalizada>();
  const imagensColadas: Array<[number, PaginaDigitalizada]> = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const linhas: string[] = [];
      const ys: number[] = [];
      let atual = '';
      let ultimoY: number | null = null;
      for (const it of content.items as ItemTexto[]) {
        if (typeof it.str !== 'string') continue;
        const y = it.transform?.[5] ?? 0;
        const altura = Math.abs(it.transform?.[3] ?? 10) || 10;
        if (ultimoY !== null && Math.abs(y - ultimoY) > altura * 0.6) {
          linhas.push(atual);
          ys.push(ultimoY);
          atual = '';
        }
        atual += it.str;
        ultimoY = y;
        if (it.hasEOL) {
          linhas.push(atual);
          ys.push(y);
          atual = '';
          ultimoY = null;
        }
      }
      if (atual) {
        linhas.push(atual);
        ys.push(ultimoY ?? 0);
      }
      alturas.push(ys);
      linhasPorPagina.push(linhas);
      page.cleanup();
    }
    // páginas que são imagem e prints colados: sem o OCR, o conteúdo deles sumiria do texto sem aviso
    const uteis = caracteresUteis(linhasPorPagina);
    const comImagens: ImagensDaPagina[] = [];
    const inteiras = new Set<number>();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const caixa = page.view;
      const imagens = retangulosDeImagens(await page.getOperatorList(), pdfjs.OPS);
      if (precisaOcr(uteis[n - 1], areaDeImagens(imagens, (caixa[2] - caixa[0]) * (caixa[3] - caixa[1])))) inteiras.add(n);
      comImagens.push({ caixa, imagens });
      page.cleanup();
    }
    const prints = printsColados(comImagens);
    const leituras = prints.flatMap((l, i): Array<{ n: number; area?: Retangulo }> => (inteiras.has(i + 1) ? [{ n: i + 1 }] : l.map((area) => ({ n: i + 1, area }))));
    if (leituras.length) {
      const ocr = abrirOcr();
      try {
        for (const [i, { n, area }] of leituras.entries()) {
          onProgresso?.(`lendo ${area ? 'imagem colada' : 'página digitalizada'}, ${i + 1} de ${leituras.length} (OCR)…`);
          const lido = i < MAX_LEITURAS_OCR ? await ocr.ler(await doc.getPage(n), area) : null;
          const linhas = linhasPorPagina[n - 1];
          if (!area) {
            const r = juntarOcr(linhas, lido);
            linhasPorPagina[n - 1] = r.linhas;
            if (r.situacao) digitalizadas.set(n, r.situacao);
            continue;
          }
          const c = comImagens[n - 1].caixa;
          const r = textoDaImagem(linhas, lido, (area.w * area.h) / ((c[2] - c[0]) * (c[3] - c[1])));
          if (!r) continue;
          const em = posicaoDaImagem(linhas, alturas[n - 1], area);
          linhas.splice(em, 0, ...r.linhas);
          // as linhas da imagem ficam na altura dela, para a próxima imagem da página achar o lugar certo
          alturas[n - 1].splice(em, 0, ...r.linhas.map(() => area.y + area.h / 2));
          imagensColadas.push([n, r.situacao]);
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
    aviso: avisoDigitalizadas(digitalizadas, imagensColadas),
  };
}
