import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const extensao = JSON.parse(readFileSync(new URL('./extensao-chrome/manifest.json', import.meta.url), 'utf8')) as { version: string };

/** Motor de OCR e decodificadores do pdf.js, servidos pelo próprio sistema em /ocr/ (nada vem de CDN). */
const modulo = (p: string) => path.resolve(import.meta.dirname, 'node_modules', p);
const ARQUIVOS_OCR: Record<string, string> = {
  'worker.min.js': modulo('tesseract.js/dist/worker.min.js'),
  'idioma/por.traineddata.gz': modulo('@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz'),
  // o motor escolhe um dos três, conforme o processador
  ...Object.fromEntries(['', '-simd', '-relaxedsimd'].map((v) => [`nucleo/tesseract-core${v}-lstm.wasm.js`, modulo(`tesseract.js-core/tesseract-core${v}-lstm.wasm.js`)])),
  ...Object.fromEntries(['jbig2.wasm', 'jbig2_nowasm_fallback.js', 'openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'qcms_bg.wasm'].map((n) => [`pdfjs/${n}`, modulo(`pdfjs-dist/wasm/${n}`)])),
};
const arquivosOcr = (): Plugin => ({
  name: 'arquivos-ocr',
  configureServer(s) {
    s.middlewares.use('/ocr/', (req, res, next) => {
      const arquivo = ARQUIVOS_OCR[(req.url ?? '').split('?')[0].replace(/^\//, '')];
      if (!arquivo) return next();
      res.setHeader('Content-Type', arquivo.endsWith('.js') ? 'text/javascript' : arquivo.endsWith('.wasm') ? 'application/wasm' : 'application/gzip');
      res.end(readFileSync(arquivo));
    });
  },
  generateBundle() {
    for (const [nome, arquivo] of Object.entries(ARQUIVOS_OCR)) this.emitFile({ type: 'asset', fileName: `ocr/${nome}`, source: readFileSync(arquivo) });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), arquivosOcr()],
  define: { __VERSAO_EXTENSAO__: JSON.stringify(extensao.version) },
  build: { chunkSizeWarningLimit: 900 },
});
