/**
 * Atualiza a base de súmulas do STJ (shared/sumulasStjDados.ts) a partir do PDF oficial de enunciados.
 * Requer o pdftotext (poppler-utils). Uso: npm run sumulas:stj [caminho do PDF já baixado]
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lerSumulasStj } from '../shared/sumulasStj';

const URL_PDF = 'https://www.stj.jus.br/docs_internet/jurisprudencia/tematica/download/SU/Verbetes/VerbetesSTJ_asc.pdf';

let pdf = process.argv[2];
if (!pdf) {
  const r = await fetch(URL_PDF);
  if (!r.ok) throw new Error(`Falha ao baixar o PDF (HTTP ${r.status}).`);
  pdf = path.join(mkdtempSync(path.join(tmpdir(), 'sumulas-')), 'sumulas.pdf');
  writeFileSync(pdf, Buffer.from(await r.arrayBuffer()));
}
const texto = execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
const sumulas = lerSumulasStj(texto);
if (sumulas.length < 600) throw new Error(`Só ${sumulas.length} súmulas lidas; o formato do PDF pode ter mudado.`);
const faltam = Array.from({ length: sumulas[sumulas.length - 1].numero }, (_, i) => i + 1).filter((n) => !sumulas.some((s) => s.numero === n));
if (faltam.length) console.warn(`Números sem enunciado no PDF: ${faltam.join(', ')}`);
const hoje = new Date().toISOString().slice(0, 10);
const saida = `// Gerado por scripts/atualizar-sumulas-stj.ts em ${hoje}. Não edite à mão: rode npm run sumulas:stj.
import type { SumulaStj } from './sumulasStj';

export const SUMULAS_STJ_EM = '${hoje}';
export const SUMULAS_STJ: SumulaStj[] = ${JSON.stringify(sumulas, null, 0).replace(/\},\{/g, '},\n  {')};
`;
writeFileSync(path.join(import.meta.dirname, '../shared/sumulasStjDados.ts'), saida);
console.log(`${sumulas.length} súmulas (${sumulas.filter((s) => s.situacao === 'cancelada').length} canceladas), até a ${sumulas[sumulas.length - 1].numero}.`);
