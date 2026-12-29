/**
 * Conversão do texto extraído de PDFs para Markdown enxuto (menos tokens).
 * A extração em si (pdf.js) fica no navegador; aqui há só a limpeza, que é testável.
 */

export interface ResultadoMarkdown {
  texto: string;
  paginas: number;
  caracteres: number;
  linhasRepetidasRemovidas: number;
}

/** Normaliza para comparar linhas repetidas: números viram "#", exceto datas (carimbos com datas diferentes não se confundem). */
const normalizaCabecalho = (l: string) =>
  l
    .toLowerCase()
    .replace(/(\d{2}\/\d{2}\/\d{4})|\d+/g, (_m, data: string | undefined) => data ?? '#')
    .replace(/\s+/g, ' ')
    .trim();

/** Estimativa grosseira: ~3,6 caracteres por token em português. */
export function estimarTokensTexto(chars: number): number {
  return Math.ceil(chars / 3.6);
}

/** Estimativa grosseira para PDF enviado como arquivo (varia por provedor: ~1.500–3.000 tokens/página). */
export function estimarTokensPdf(paginas: number): number {
  return paginas * 2000;
}

/** Como a página digitalizada chegou ao texto: lida por OCR ou sem leitura possível. */
export type PaginaDigitalizada = 'ocr' | 'ilegivel';

export const MARCA_OCR = '[Página digitalizada: texto lido por OCR, sujeito a erro de leitura]';
export const MARCA_ILEGIVEL = '[Página digitalizada sem texto legível: o conteúdo dela não foi lido]';
/** Tira as marcas de página digitalizada, que não são texto da peça. */
export const semMarcasOcr = (s: string) => s.replaceAll(MARCA_OCR, '').replaceAll(MARCA_ILEGIVEL, '');

/** Aviso à IA, só quando alguma peça tem página digitalizada; vazio nos demais casos. */
export function instrucaoOcr(textos: Array<string | undefined>): string {
  const ha = (m: string) => textos.some((t) => t?.includes(m));
  return [
    ha(MARCA_OCR) ? `As páginas com a marca "${MARCA_OCR}" podem ter letras, números e sinais trocados (ex.: "inciso 1" por "inciso I"). Transcreva como está no texto e não trate esses erros como falha da peça.` : '',
    ha(MARCA_ILEGIVEL) ? `As páginas com a marca "${MARCA_ILEGIVEL}" existem nos autos, mas não puderam ser lidas. Não conclua que algo falta na peça sem ressalvar que pode estar numa dessas páginas.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Carimbo e validação do Projudi: aparecem como texto até nas páginas digitalizadas. */
const CARIMBO = /PROJUDI\s*-|JUNTADA\s+DE|Valida[çc][ãa]o\s+deste|assinado\s+digitalmente/i;
const contar = (linhas: string[]) => linhas.join('').replace(/\s/g, '').length;

/** Caracteres de cada página, sem o carimbo e sem os cabeçalhos e rodapés repetidos. */
export function caracteresUteis(linhasPorPagina: string[][]): number[] {
  const { repetida } = repetidas(linhasPorPagina);
  return linhasPorPagina.map((linhas) => {
    const margem = naMargem(linhas);
    return contar(linhas.filter((l, i) => !CARIMBO.test(l) && !repetida(l, margem.has(i))));
  });
}

/** Página a passar pelo OCR: pouco texto próprio e imagem em boa parte dela. */
export const precisaOcr = (uteis: number, areaImagens: number) => uteis < 300 && areaImagens >= 0.3;

type Matriz = [number, number, number, number, number, number];
const vezes = (m: Matriz, n: ArrayLike<number>): Matriz => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Parte da página coberta por imagens (0 a 1), pela lista de operações do pdf.js. Digitalização em tiras conta somada. */
export function areaDeImagens(ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }, OPS: Record<string, number>, areaPagina: number): number {
  let m: Matriz = [1, 0, 0, 1, 0, 0];
  const pilha: Matriz[] = [];
  let area = 0;
  const somar = (x: Matriz, n = 1) => void (area += Math.abs(x[0] * x[3] - x[1] * x[2]) * n);
  for (let i = 0; i < ops.fnArray.length; i++) {
    const a = ops.argsArray[i] as never[];
    switch (ops.fnArray[i]) {
      case OPS.save:
        pilha.push(m);
        break;
      case OPS.paintFormXObjectBegin:
        pilha.push(m);
        if (a?.[0]) m = vezes(m, a[0]);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        m = pilha.pop() ?? m;
        break;
      case OPS.transform:
        m = vezes(m, a);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        somar(m);
        break;
      case OPS.paintImageXObjectRepeat:
        somar(vezes(m, [a[1], 0, 0, a[2], 0, 0]), (a[3] as ArrayLike<number>).length / 2);
        break;
      case OPS.paintInlineImageXObjectGroup:
        for (const g of a[1] as Array<{ transform: number[] }>) somar(vezes(m, g.transform));
        break;
    }
  }
  return areaPagina > 0 ? Math.min(1, area / areaPagina) : 0;
}

const trios = (s: string) => {
  const t = s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  return new Set(Array.from({ length: Math.max(0, t.length - 2) }, (_, i) => t.slice(i, i + 3)));
};

/**
 * Junta o texto próprio da página (em geral, só o carimbo) ao que o OCR leu dela. As linhas que o OCR releu do texto
 * próprio saem, porque a original não tem erro. Leitura pouco confiável é descartada.
 */
export function juntarOcr(proprias: string[], lido: { texto: string; confianca: number } | null): { linhas: string[]; situacao?: PaginaDigitalizada } {
  const jaTem = proprias.map(trios).filter((t) => t.size > 0);
  const novas = (lido && lido.confianca >= 50 ? lido.texto.split('\n') : []).filter((l) => {
    const t = trios(l);
    return !jaTem.some((p) => t.size > 0 && (2 * [...t].filter((x) => p.has(x)).length) / (t.size + p.size) >= 0.6);
  });
  if (contar(novas) >= 20) return { linhas: [...proprias, ...novas], situacao: 'ocr' };
  // página com texto próprio e imagem sem texto (papel timbrado, brasão): nada se perdeu
  if (contar(proprias.filter((l) => !CARIMBO.test(l))) >= 100) return { linhas: proprias };
  return { linhas: proprias, situacao: 'ilegivel' };
}

/** "3, 5 a 7 e 9" */
export function listaPaginas(paginas: number[]): string {
  const faixas: string[] = [];
  for (let i = 0; i < paginas.length; i++) {
    const ini = paginas[i];
    while (paginas[i + 1] === paginas[i] + 1) i++;
    if (paginas[i] - ini > 1) faixas.push(`${ini} a ${paginas[i]}`);
    else for (let n = ini; n <= paginas[i]; n++) faixas.push(String(n));
  }
  return faixas.length > 1 ? `${faixas.slice(0, -1).join(', ')} e ${faixas.at(-1)}` : (faixas[0] ?? '');
}

/** Aviso do card da peça sobre as páginas digitalizadas. */
export function avisoDigitalizadas(situacoes: ReadonlyMap<number, PaginaDigitalizada>): string | undefined {
  const de = (s: PaginaDigitalizada) => [...situacoes].filter(([, v]) => v === s).map(([n]) => n).sort((a, b) => a - b);
  const [ocr, ilegiveis] = [de('ocr'), de('ilegivel')];
  const p = (l: number[]) => `${l.length === 1 ? 'Página' : 'Páginas'} ${listaPaginas(l)}`;
  return (
    [
      ocr.length ? `${p(ocr)}: texto lido por OCR, que pode ter erros. Confira números e dispositivos legais, e também os nomes: um nome lido errado pode escapar da anonimização.` : '',
      ilegiveis.length ? `${p(ilegiveis)}: ${ilegiveis.length === 1 ? 'digitalizada, sem texto legível. O conteúdo dela não será examinado' : 'digitalizadas, sem texto legível. O conteúdo delas não será examinado'}, a menos que o PDF original seja enviado.` : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined
  );
}

const MARGEM = 3; // só as 3 primeiras e as 3 últimas linhas de cada página são candidatas a cabeçalho/rodapé
function naMargem(linhas: string[]): Set<number> {
  const idx = linhas.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
  return new Set([...idx.slice(0, MARGEM), ...idx.slice(-MARGEM)]);
}

/** Cabeçalho/rodapé: linha (com números normalizados) na margem de >= 50% das páginas (mín. 4 páginas). */
function repetidas(linhasPorPagina: string[][]) {
  const n = linhasPorPagina.length;
  const contagem = new Map<string, number>();
  if (n >= 4) {
    for (const linhas of linhasPorPagina) {
      const m = naMargem(linhas);
      for (const k of new Set([...m].map((i) => normalizaCabecalho(linhas[i])).filter((x) => x.length > 3))) {
        contagem.set(k, (contagem.get(k) ?? 0) + 1);
      }
    }
  }
  const repetida = (l: string, naMg: boolean) => naMg && n >= 4 && (contagem.get(normalizaCabecalho(l)) ?? 0) >= Math.ceil(n * 0.5);
  return { repetida };
}

/** `digitalizadas`: página (a partir de 1) que é imagem, com a situação da leitura; recebe uma marca no texto. */
export function montarMarkdown(linhasPorPagina: string[][], digitalizadas: ReadonlyMap<number, PaginaDigitalizada> = new Map()): ResultadoMarkdown {
  const n = linhasPorPagina.length;
  const { repetida } = repetidas(linhasPorPagina);
  let removidas = 0;
  const partes: string[] = [];
  const carimbos = new Map<string, string>(); // linha normalizada -> 1ª ocorrência (mostrada uma única vez no topo)
  linhasPorPagina.forEach((linhas, i) => {
    const margem = naMargem(linhas);
    const uteis = linhas
      .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
      .filter((l, k) => {
        if (!l) return true;
        if (repetida(l, margem.has(k))) {
          removidas++;
          const chave = normalizaCabecalho(l);
          if (!carimbos.has(chave)) carimbos.set(chave, l);
          return false;
        }
        return true;
      });
    let corpo = uteis.join('\n');
    corpo = corpo
      .replace(/(\p{Ll})-\n(\p{Ll})/gu, '$1$2') // hifenização de fim de linha
      .replace(/([^\n.:;!?»")\]])\n(?=\p{Ll})/gu, '$1 ') // quebra no meio de frase
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const situacao = digitalizadas.get(i + 1);
    const marca = situacao && (situacao === 'ocr' ? MARCA_OCR : MARCA_ILEGIVEL);
    if (corpo || marca) partes.push([`[p. ${i + 1}]`, marca, corpo].filter(Boolean).join('\n'));
  });
  // o conteúdo do carimbo (protocolo, assinatura, número do recurso) é informação dos autos: fica uma vez só, no topo
  if (carimbos.size > 0) {
    partes.unshift(`[Cabeçalho/rodapé repetido em todas as páginas, mostrado uma vez]\n${[...carimbos.values()].join('\n')}`);
  }
  const texto = partes.join('\n\n');
  return { texto, paginas: n, caracteres: texto.length, linhasRepetidasRemovidas: removidas };
}

/** PDF escaneado (sem camada de texto): poucos caracteres por página. */
export function pareceEscaneado(r: Pick<ResultadoMarkdown, 'caracteres' | 'paginas'>): boolean {
  return r.paginas > 0 && r.caracteres / r.paginas < 150;
}
