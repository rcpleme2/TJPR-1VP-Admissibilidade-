import { describe, expect, it } from 'vitest';
import { montarEnvio, SEM_ESCOLHAS } from '../src/lib/envioAnonimo';
import { extrairDadosBasicos } from '../shared/dadosBasicos';
import { areaDeImagens, avisoDigitalizadas, caracteresUteis, instrucaoOcr, juntarOcr, listaPaginas, MARCA_FIM_IMAGEM, MARCA_ILEGIVEL, MARCA_IMAGEM, MARCA_IMAGEM_ILEGIVEL, MARCA_OCR, montarMarkdown, posicaoDaImagem, precisaOcr, printsColados, retangulosDeImagens, semMarcasOcr, textoDaImagem } from '../shared/textoPdf';

const CARIMBO = ['PROJUDI - Recurso: 0010045-96.2026.8.16.0045 - Ref. mov. 1.1 - Assinado digitalmente por Fulano', '20/07/2026: JUNTADA DE PETIÇÃO DE RECURSO ESPECIAL. Arq: Petição'];
const OPS = { save: 1, restore: 2, transform: 3, paintImageXObject: 4, paintFormXObjectBegin: 5, paintFormXObjectEnd: 6, paintInlineImageXObject: 7, paintImageMaskXObject: 8, paintImageXObjectRepeat: 9, paintInlineImageXObjectGroup: 10 };
const area = (...l: Array<[number, unknown?]>) => areaDeImagens(retangulosDeImagens({ fnArray: l.map((x) => x[0]), argsArray: l.map((x) => x[1] ?? null) }, OPS), 100 * 200);

describe('páginas digitalizadas', () => {
  it('o carimbo do Projudi não conta como texto da página, mesmo em peça curta', () => {
    expect(caracteresUteis([CARIMBO, [...CARIMBO, 'Texto da peça']])).toEqual([0, 11]);
  });

  it('só vai ao OCR a página com pouco texto e imagem grande', () => {
    expect(precisaOcr(0, 0.9)).toBe(true);
    expect(precisaOcr(0, 0)).toBe(false); // página em branco
    expect(precisaOcr(50, 0.02)).toBe(false); // fecho com brasão
    expect(precisaOcr(2000, 1)).toBe(false); // digitalizada que já tem texto pesquisável
  });

  it('mede a área das imagens, inclusive em tiras e dentro de formulário', () => {
    expect(area([1], [3, [100, 0, 0, 200, 0, 0]], [4], [2])).toBe(1);
    expect(area([1], [3, [100, 0, 0, 50, 0, 0]], [4], [2], [1], [3, [100, 0, 0, 50, 0, 50]], [4], [2])).toBe(0.5);
    expect(area([5, [[0.5, 0, 0, 0.5, 0, 0]]], [3, [100, 0, 0, 200, 0, 0]], [4], [6], [4])).toBeCloseTo(0.25, 3);
    expect(area([3, [0, 200, -100, 0, 0, 0]], [4])).toBe(1); // girada
  });

  it('junta o que o OCR leu e descarta a releitura do carimbo', () => {
    const r = juntarOcr(CARIMBO, { confianca: 90, texto: 'PR0JUDI - Recurso: 0010045-96.2026.8.16.0O45 - Ref. mov. 1.1 - Assinado digitalmente por Fulan0\nTrata-se de recurso especial interposto contra acórdão.' });
    expect(r).toEqual({ situacao: 'ocr', linhas: [...CARIMBO, 'Trata-se de recurso especial interposto contra acórdão.'] });
  });

  it('sem leitura confiável, a página fica marcada, e não some', () => {
    expect(juntarOcr(CARIMBO, { confianca: 20, texto: 'xk;. lkj qwe rty uio pas dfg hjk' }).situacao).toBe('ilegivel');
    expect(juntarOcr([], null).situacao).toBe('ilegivel');
    expect(juntarOcr(['Termos em que pede deferimento. '.repeat(5)], { confianca: 90, texto: 'OAB' }).situacao).toBeUndefined(); // papel timbrado
    const { texto } = montarMarkdown([['Página com texto.'], ['Lida por OCR.'], []], new Map([[2, 'ocr'], [3, 'ilegivel']] as const));
    expect(texto).toBe(`[p. 1]\nPágina com texto.\n\n[p. 2]\n${MARCA_OCR}\nLida por OCR.\n\n[p. 3]\n${MARCA_ILEGIVEL}`);
  });

  it('avisa a pessoa e a IA', () => {
    expect(listaPaginas([3, 5, 6, 7, 9, 10])).toBe('3, 5 a 7, 9 e 10');
    expect(avisoDigitalizadas(new Map())).toBeUndefined();
    expect(avisoDigitalizadas(new Map([[2, 'ocr'], [4, 'ilegivel']] as const))).toMatch(/^Página 2: texto lido por OCR.*Página 4: digitalizada, sem texto legível/);
    expect(instrucaoOcr(['texto comum', undefined])).toBe('');
    expect(instrucaoOcr([`[p. 1]\n${MARCA_OCR}`])).not.toContain(MARCA_ILEGIVEL);
  });

  it('as marcas passam intactas pela anonimização e não atrapalham a leitura dos dados', () => {
    const corpo = 'RECURSO ESPECIAL\nRecorrente: MARIA DA SILVA SOUZA\nRecorrido: JOÃO PEREIRA LIMA\nMARIA DA SILVA SOUZA, já qualificada, interpõe recurso especial.';
    const com = `[p. 1]\n${MARCA_OCR}\n${corpo}\n\n[p. 2]\n${MARCA_ILEGIVEL}`;
    const arq = { id: 'a', name: 'resp.pdf', size: 1, role: 'recurso_especial' as const, label: 'resp', modo: 'texto' as const, textPreview: com };
    const t = montarEnvio([arq], '', SEM_ESCOLHAS).envio.files[0].textPreview!;
    expect(t).toContain(MARCA_OCR);
    expect(t).toContain(MARCA_ILEGIVEL);
    expect(t).not.toContain('MARIA');
    const ler = (texto: string) => extrairDadosBasicos([{ papel: 'recurso_especial', texto }]);
    expect(ler(com)).toEqual(ler(`[p. 1]\n${corpo}`));
  });
});

describe('prints colados em página com texto', () => {
  const caixa = [0, 0, 595, 842];
  const PRINT = { x: 80, y: 400, w: 430, h: 60 };
  const LOGO = { x: 200, y: 770, w: 200, h: 60 };

  it('acha o print e ignora brasão, fundo da página e o que se repete no mesmo lugar', () => {
    const brasao = { x: 260, y: 700, w: 60, h: 60 };
    const fundo = { x: 0, y: 0, w: 595, h: 842 };
    const paginas = [[LOGO, PRINT, brasao], [LOGO, fundo], [LOGO], []].map((imagens) => ({ caixa, imagens }));
    expect(printsColados(paginas)).toEqual([[PRINT], [], [], []]);
    // no meio da página, a mesma posição em poucas páginas ainda é print
    expect(printsColados([PRINT, PRINT, PRINT, null, null, null, null].map((r) => ({ caixa, imagens: r ? [r] : [] }))).flat()).toHaveLength(3);
  });

  it('junta o print cortado em tiras e corta o que sai da página', () => {
    const tiras = [0, 40, 20].map((d) => ({ x: 80, y: 400 + d, w: 430, h: 20 }));
    expect(printsColados([{ caixa, imagens: tiras }])).toEqual([[PRINT]]);
    expect(printsColados([{ caixa, imagens: [{ x: 300, y: 400, w: 900, h: 100 }] }])).toEqual([[{ x: 300, y: 400, w: 295, h: 100 }]]);
  });

  it('põe o texto depois da linha de cima, mesmo com carimbo no fim da lista', () => {
    expect(posicaoDaImagem(['Consta do acórdão:', 'Como se vê', 'carimbo no alto'], [480, 380, 830], PRINT)).toBe(1);
    expect(posicaoDaImagem(['Abaixo da imagem'], [100], PRINT)).toBe(0);
  });

  it('marca o que foi lido, avisa o ilegível e não repete o que a página já tem', () => {
    const lido = { confianca: 90, texto: 'A matéria foi expressamente enfrentada no julgamento.' };
    expect(textoDaImagem(['Consta do acórdão:'], lido, 0.1)).toEqual({ situacao: 'ocr', linhas: [MARCA_IMAGEM, lido.texto, MARCA_FIM_IMAGEM] });
    expect(textoDaImagem([lido.texto], lido, 0.1)).toBeNull();
    expect(textoDaImagem([], null, 0.1)).toEqual({ situacao: 'ilegivel', linhas: [MARCA_IMAGEM_ILEGIVEL] });
    expect(textoDaImagem([], null, 0.03)).toBeNull(); // assinatura
  });

  it('as marcas não somem como cabeçalho repetido, saem na leitura dos dados e geram aviso', () => {
    const pagina = (i: number) => [MARCA_IMAGEM, `trecho ${'abcdef'[i]} da decisão`, MARCA_FIM_IMAGEM];
    const { texto } = montarMarkdown([0, 1, 2, 3].map(pagina));
    expect(texto.split(MARCA_IMAGEM)).toHaveLength(5);
    expect(semMarcasOcr(texto)).not.toMatch(/Imagem|imagem/);
    expect(instrucaoOcr([texto])).toContain('faz parte dela');
    expect(avisoDigitalizadas(new Map(), [[3, 'ocr'], [3, 'ocr'], [5, 'ilegivel']])).toMatch(/^Página 3: imagem colada com texto.*Página 5: imagem colada sem texto legível/);
  });
});
