/**
 * Lote por pasta: reúne por processo os arquivos de uma pasta do computador, sugere o tipo de cada peça e aponta o que
 * impede ou desaconselha o envio. Cálculo puro, no navegador e sem IA; a pessoa confere a lista antes de qualquer gasto.
 */
import { detectarPapel, papelPeloConteudo, type PapelArquivo } from './classificacao';
import { tokensDeTexto, TOKENS_POR_PAGINA_PDF } from './custos';
import { soDigitos, validarCNJ } from './registro';
import { LIMITES } from './schema';

export type PapelLote = Exclude<PapelArquivo, 'recurso_extraordinario' | 'guia_preparo'> | 'nao_enviar';

/** Arquivo lido da pasta. */
export interface PecaLida {
  id: string;
  /** Pastas até o arquivo, a começar pela escolhida. */
  pastas: string[];
  nome: string;
  tamanho: number;
  modo: 'texto' | 'pdf';
  texto: string;
  paginas?: number;
  /** O arquivo não pode ser usado (grande demais, vazio…). */
  erro?: string;
  /** O texto tem trecho com cara de ordem à IA. */
  injecao?: boolean;
  /** Páginas digitalizadas: lidas por OCR ou sem leitura. */
  avisoExtracao?: string;
}

export interface ItemLote extends PecaLida {
  grupo: string;
  /** Como o processo do arquivo foi definido. */
  agrupadoPor: 'pasta' | 'nome' | 'texto' | 'nenhum' | 'pessoa';
  papel: PapelLote;
  /** Explicação do tipo sugerido, quando ele merece conferência. */
  nota?: string;
}

export interface ProcessoLote {
  chave: string;
  numero: string;
  /** O nome da pasta (ou do arquivo) não traz um número válido: a pessoa informa. */
  pedeNumero: boolean;
  /** Pasta de origem, sem a pasta escolhida (vazia para arquivos soltos). */
  pasta: string;
  itens: ItemLote[];
  impedimentos: string[];
  avisos: string[];
  /** Começa desmarcado: há dúvida que a pessoa precisa resolver. */
  duvida: boolean;
  tokens: number;
}

export const SEM_PROCESSO = 'sem-processo';

export const extensaoAceita = (nome: string) => /\.(pdf|md)$/i.test(nome) && !/^(\.|~\$)/.test(nome);

const formatar = (d: string) => `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;

/** Números de processo (CNJ) no texto, na ordem, com repetição. `exigirDigito`: só os de dígito verificador correto. */
export function numerosCnj(texto: string, exigirDigito = false): string[] {
  const achados = [...texto.matchAll(/(?<!\d)\d{7}[-._\s]?\d{2}[-._\s]?\d{4}[-._\s]?\d[-._\s]?\d{2}[-._\s]?\d{4}(?!\d)/g)].map((m) => formatar(soDigitos(m[0])));
  return exigirDigito ? achados.filter((n) => validarCNJ(n).valido) : achados;
}

function maisCitado(textos: string[]): string {
  const n = new Map<string, number>();
  for (const x of textos.flatMap((t) => numerosCnj(t, true))) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].reduce((m, x) => (x[1] > m[1] ? x : m), ['', 0] as [string, number])[0];
}

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Tipo da peça pelo começo do texto, para arquivos cujo nome não diz nada; null se não der para saber. */
export function papelPeloTexto(texto: string): PapelArquivo | null {
  const t = normalizar(texto.slice(0, 8000));
  const cabeca = t.slice(0, 2500);
  if (/contrarrazoes|contra-razoes/.test(cabeca)) return 'contrarrazoes';
  if (/excelentissim|egregio superior|colendo superior|razoes (?:de|do) recurso|\binterpor\b/.test(cabeca)) {
    const [esp, ext] = [t.indexOf('recurso especial'), t.indexOf('recurso extraordinario')];
    if (esp >= 0 && (ext < 0 || esp < ext)) return 'recurso_especial';
    if (ext >= 0) return 'recurso_extraordinario';
  }
  if (/\bacordam\b|vistos, relatados e discutidos/.test(t)) return papelPeloConteudo('acordao', texto);
  return null;
}

function sugerirPapel(p: PecaLida): Pick<ItemLote, 'papel' | 'nota'> {
  const peloNome = detectarPapel(p.nome, 'outro');
  let papel: PapelArquivo = papelPeloConteudo(peloNome, p.texto);
  let nota = papel !== peloNome ? 'O texto decide embargos de declaração.' : undefined;
  if (papel === 'outro') {
    const peloTexto = papelPeloTexto(p.texto);
    papel = peloTexto ?? 'outro';
    nota = peloTexto ? 'Tipo reconhecido pelo texto.' : 'Tipo não reconhecido: confira.';
  }
  if (papel === 'guia_preparo') return { papel: 'nao_enviar', nota: 'Preparo não é examinado.' };
  if (papel === 'recurso_extraordinario') return { papel: 'nao_enviar', nota: 'Recurso extraordinário não é examinado.' };
  return { papel, nota };
}

/** Distribui os arquivos por processo: pela pasta com o número, pela subpasta, pelo nome do arquivo ou pelo texto. */
export function organizarPasta(pecas: PecaLida[]): ItemLote[] {
  const caminho = (p: PecaLida) => p.pastas.join('/');
  // subpasta sem número no nome: um processo só, salvo se os arquivos dela trazem números diferentes
  const numerosDaPasta = new Map<string, Set<string>>();
  for (const p of pecas) {
    const n = numerosCnj(p.nome)[0];
    const s = numerosDaPasta.get(caminho(p)) ?? new Set<string>();
    if (n) s.add(n);
    numerosDaPasta.set(caminho(p), s);
  }
  const grupoDe = (p: PecaLida): Pick<ItemLote, 'grupo' | 'agrupadoPor'> => {
    // a pasta mais externa com número é a do recurso (a escolhida só conta na falta de outra); dentro dela pode haver as do processo principal
    const comNumero = [...p.pastas.keys()].slice(1).concat(0).find((i) => p.pastas[i] !== undefined && numerosCnj(p.pastas[i]).length) ?? -1;
    if (comNumero >= 0) return { grupo: `pasta:${p.pastas.slice(0, comNumero + 1).join('/')}`, agrupadoPor: 'pasta' };
    if (p.pastas.length > 1 && numerosDaPasta.get(caminho(p))!.size <= 1) return { grupo: `pasta:${caminho(p)}`, agrupadoPor: 'pasta' };
    const peloNome = numerosCnj(p.nome)[0];
    if (peloNome) return { grupo: peloNome, agrupadoPor: 'nome' };
    const peloTexto = maisCitado([p.texto]);
    return peloTexto ? { grupo: peloTexto, agrupadoPor: 'texto' } : { grupo: SEM_PROCESSO, agrupadoPor: 'nenhum' };
  };
  // a mesma peça em PDF e em .md: vai só o .md, que já é o texto
  const base = (p: PecaLida) => `${caminho(p)}/${p.nome.replace(/\.[^.]+$/, '').toLowerCase()}`;
  const emMd = new Set(pecas.filter((p) => /\.md$/i.test(p.nome) && !p.erro).map(base));
  return pecas.map((p) => ({
    ...p,
    ...grupoDe(p),
    ...(/\.pdf$/i.test(p.nome) && emMd.has(base(p)) ? { papel: 'nao_enviar' as const, nota: 'Há a mesma peça em .md, que será usada.' } : sugerirPapel(p)),
  }));
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Processos da lista, com o que impede o envio e o que merece conferência. `registrados`: números (só dígitos) já gravados.
 * O número do recurso vem só do nome da pasta, do nome do arquivo ou da pessoa (`informados`, por chave). O texto das peças
 * traz o do processo principal (apelação, agravo) e nunca define o número.
 */
export function montarProcessos(itens: ItemLote[], registrados: ReadonlySet<string> = new Set(), informados: Readonly<Record<string, string>> = {}): ProcessoLote[] {
  const grupos = new Map<string, ItemLote[]>();
  for (const i of itens) if (i.grupo !== SEM_PROCESSO) grupos.set(i.grupo, [...(grupos.get(i.grupo) ?? []), i]);

  const processos = [...grupos].map(([chave, lista]): ProcessoLote => {
    const naPasta = chave.startsWith('pasta:');
    const caminho = naPasta ? chave.slice(6) : '';
    const enviados = lista.filter((i) => i.papel !== 'nao_enviar');
    const de = (papel: PapelLote) => enviados.filter((i) => i.papel === papel);
    const [acordaos, recursos] = [de('acordao'), de('recurso_especial')];
    const doNome = naPasta ? (numerosCnj(caminho.split('/').at(-1)!)[0] ?? lista.flatMap((i) => numerosCnj(i.nome))[0] ?? '') : lista.some((i) => i.agrupadoPor === 'nome') ? chave : '';
    const numero = informados[chave] ? (numerosCnj(informados[chave])[0] ?? '') : doNome;
    const pedeNumero = !validarCNJ(doNome).valido;

    const impedimentos: string[] = [];
    if (!validarCNJ(numero).valido) impedimentos.push(numero ? `O número ${numero} tem erro de digitação (o dígito verificador não confere): informe o correto.` : 'O nome da pasta não traz o número do recurso: informe-o.');
    if (!acordaos.length) impedimentos.push('Falta o acórdão recorrido.');
    if (!recursos.length) impedimentos.push('Falta o recurso especial.');
    for (const i of enviados) if (i.erro) impedimentos.push(`${i.nome}: ${i.erro}`);
    if (enviados.length > LIMITES.maxArquivos) impedimentos.push(`São ${enviados.length} arquivos; o limite é ${LIMITES.maxArquivos} por exame.`);
    const pdfs = enviados.filter((i) => i.modo === 'pdf');
    if (pdfs.reduce((t, i) => t + i.tamanho, 0) > LIMITES.maxBytesTotal) impedimentos.push(`Os PDFs escaneados somam mais de ${LIMITES.maxBytesTotal / 1048576} MB.`);
    const textos = enviados.filter((i) => i.modo === 'texto');
    if (textos.some((i) => i.texto.length > LIMITES.maxTextoPorArquivo) || textos.reduce((t, i) => t + i.texto.length, 0) > LIMITES.maxTextoTotal)
      impedimentos.push('O texto das peças passa do limite de um exame.');

    const duvidas: string[] = [];
    if (recursos.length > 1) duvidas.push(`Há ${recursos.length} arquivos de recurso especial. Se forem recursos diferentes, deixe só um: cada exame trata de um recurso.`);
    if (acordaos.length > 1) duvidas.push(`Há ${acordaos.length} acórdãos recorridos: confira.`);
    if (numero && registrados.has(soDigitos(numero))) duvidas.push('Já existe registro deste processo.');

    const avisos: string[] = [];
    if (!de('contrarrazoes').length) avisos.push('Sem contrarrazões.');
    if (pdfs.length) avisos.push(`${plural(pdfs.length, 'PDF escaneado vai', 'PDFs escaneados vão')} como imagem, com custo maior.`);
    for (const i of enviados) if (i.modo === 'texto' && i.avisoExtracao) avisos.push(`${i.nome}: ${i.avisoExtracao}`);
    if (enviados.some((i) => i.injecao)) avisos.push('Há trecho com aparência de instrução à IA.');

    return {
      chave,
      numero,
      pedeNumero,
      pasta: caminho.split('/').slice(1).join('/') || caminho,
      itens: lista,
      impedimentos,
      avisos: [...duvidas, ...avisos],
      duvida: duvidas.length > 0,
      tokens: enviados.reduce((t, i) => t + (i.modo === 'pdf' ? (i.paginas ?? 20) * TOKENS_POR_PAGINA_PDF : tokensDeTexto(i.texto.length)), 0),
    };
  });

  const vezes = new Map<string, number>();
  for (const p of processos) if (p.numero) vezes.set(p.numero, (vezes.get(p.numero) ?? 0) + 1);
  for (const p of processos)
    if ((vezes.get(p.numero) ?? 0) > 1) {
      p.avisos.unshift('O mesmo número aparece em mais de um item da lista.');
      p.duvida = true;
    }
  return processos.sort((a, b) => (a.pasta || a.numero).localeCompare(b.pasta || b.numero, 'pt-BR', { numeric: true }));
}
