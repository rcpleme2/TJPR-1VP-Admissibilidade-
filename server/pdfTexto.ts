/**
 * Texto de um PDF no servidor (pdf.js, versão para Node), página a página, com as linhas na ordem visual.
 * Usado para PDFs oficiais baixados pelo sistema (ex.: enunciados das súmulas do STJ), nunca para as peças.
 */
export async function textoDoPdf(dados: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: dados, verbosity: 0 });
  const doc = await task.promise;
  const paginas: string[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const c = await page.getTextContent();
      const linhas: string[] = [];
      let atual = '';
      let y0: number | null = null;
      for (const it of c.items as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>) {
        if (typeof it.str !== 'string') continue;
        const y = it.transform?.[5] ?? 0;
        const h = Math.abs(it.transform?.[3] ?? 10) || 10;
        if (y0 !== null && Math.abs(y - y0) > h * 0.6) {
          linhas.push(atual);
          atual = '';
        }
        atual += it.str;
        y0 = y;
        if (it.hasEOL) {
          linhas.push(atual);
          atual = '';
          y0 = null;
        }
      }
      if (atual) linhas.push(atual);
      paginas.push(linhas.join('\n'));
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return paginas.join('\f');
}
