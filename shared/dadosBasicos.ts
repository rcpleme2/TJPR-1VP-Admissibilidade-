/**
 * Dados básicos lidos do texto das peças pelo próprio sistema, sem IA: número do processo, partes e data do julgamento.
 * Cálculo puro, no navegador. Só devolve o que está escrito em formato conhecido (carimbo do Projudi, cabeçalho e fecho dos
 * acórdãos do TJPR, rótulos das partes); na dúvida não devolve nada, e o campo fica para a IA. A pessoa confere na tela.
 */
import type { DadosBasicos } from './assistente';
import { numerosCnj } from './lotePasta';
import { validarCNJ } from './registro';

export interface PecaLidaTexto {
  papel: string;
  texto: string;
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const DATA = String.raw`(?:\d{1,2}[/.]\d{1,2}[/.]\d{4}|\d{1,2}[ºo°]?\s+de\s+\p{L}+\s+de\s+\d{4})`;

function iso(v: string): string {
  const t = semAcento(v.toLowerCase()).trim();
  const n = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  const e = t.match(/^(\d{1,2})[ºo°]?\s+de\s+([a-z]+)\s+de\s+(\d{4})$/);
  const [d, m, a] = n ? [Number(n[1]), Number(n[2]), Number(n[3])] : e ? [Number(e[1]), MESES.indexOf(e[2]) + 1, Number(e[3])] : [0, 0, 0];
  const x = new Date(Date.UTC(a, m - 1, d));
  return a >= 2000 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : '';
}

const semPaginas = (s: string) => s.replace(/^\[p\. \d+\]$/gm, '');
/** Linhas do carimbo e da validação do Projudi: não são texto da peça. */
const semCarimbo = (s: string) => semPaginas(s).replace(/^.*(?:PROJUDI\s*-|JUNTADA\s+DE|Valida[çc][ãa]o\s+deste).*$/gim, '');

/** Número do acórdão: o do carimbo do Projudi ou o do cabeçalho. Se os dois existem e divergem, não escolhe. */
function numeroDoAcordao(texto: string): string {
  const valido = (n?: string) => (n && validarCNJ(n).valido ? n : '');
  const cont = new Map<string, number>();
  for (const m of texto.matchAll(/PROJUDI\s*-\s*(?:Recurso|Processo)\s*:\s*([\d.\-]{15,30})/gi)) {
    const n = valido(numerosCnj(m[1])[0]);
    if (n) cont.set(n, (cont.get(n) ?? 0) + 1);
  }
  const carimbos = [...cont].sort((a, b) => b[1] - a[1]);
  const carimbo = carimbos.length > 1 && carimbos[0][1] === carimbos[1][1] ? '' : (carimbos[0]?.[0] ?? '');
  // no cabeçalho, só o número que vem com a classe do recurso ("APELAÇÃO CÍVEL N° …")
  const topo = semCarimbo(texto).slice(0, 2500);
  const m = topo.match(/(?:apela[çc][ãa]o|agravo|recurso|reexame|remessa|a[çc][ãa]o\s+rescis[óo]ria|autos)[^\n]{0,60}?(?:\n[^\n]{0,20}?)?(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})/i);
  const cabecalho = valido(m?.[1]);
  if (carimbo && cabecalho && carimbo !== cabecalho) return '';
  return carimbo || cabecalho;
}

/** Data da sessão: a da certidão do julgamento ou a do fecho do acórdão. Datas diferentes sem certidão: não escolhe. */
function dataDoJulgamento(texto: string): string {
  const limpo = semCarimbo(texto);
  const sessao = [...limpo.matchAll(new RegExp(String.raw`(?:sess[ãa]o\s+(?:virtual|presencial|ordin[áa]ria|extraordin[áa]ria|de\s+julgamento|por\s+videoconfer[êe]ncia|realizada)|julgamento\s+(?:realizado|ocorrido)|julgad[oa]\s+em)[^\n.;]{0,60}?(${DATA})(?:[^\n\p{L}\d]{0,3}\d{0,2}[:h]?\d{0,2}\s*(?:a|at[ée])\s+(${DATA}))?`, 'giu'))]
    .map((m) => iso(m[2] ?? m[1]))
    .filter(Boolean);
  const unica = (l: string[]) => (new Set(l).size === 1 ? l[0] : '');
  // só depois do "ACORDAM": no relatório e no voto há datas de outros atos
  const i = limpo.search(/\bacordam\b/i);
  const fecho = (i < 0 ? '' : limpo.slice(i)).split('\n').flatMap((l) => {
    const m = l.trim().match(new RegExp(`^(?:Curitiba(?:\\s*[/(-]?\\s*PR\\)?)?\\s*,?\\s*(?:em\\s+)?)?(${DATA})\\s*\\.?$`, 'iu'));
    const d = m ? iso(m[1]) : '';
    return d ? [d] : [];
  });
  return unica(sessao) || (sessao.length ? '' : unica(fecho));
}

const POLOS = String.raw`RECORRENTE|RECORRID[OA]|RECTE|RECD[OA]|APELANTE|APELAD[OA]|AGRAVANTE|AGRAVAD[OA]|EMBARGANTE|EMBARGAD[OA]`;
/** "Apelante(s): Fulano", "RECORRIDOS: …", "Recte.: …"; o nome pode estar na linha de baixo. */
const ROTULO = new RegExp(String.raw`^\s*(${POLOS})(?:S|ES)?\.?(?:\s?\((?:A|S|AS|ES|OS)\))*(?:\s+\d{1,2})?\s*:\s*(.*)$`, 'iu');
const OUTRO_ROTULO = /\b(?:RECORR|RECT|RECD|APELA[NDT]|AGRAVA[ND]|EMBARGA[ND])\p{L}*\.?\s*(?:\([^)]*\))?\s*:/iu;
/** Quadro de abertura das razões, sem dois-pontos: "Recorrente FULANO DE TAL". */
const SEM_PONTOS = /^\s*(RECORRENTE|RECORRID[OA])S?(?:\s*[-–])?\s+(.+)$/iu;
const LIGACAO = /^(?:d[aeo]s?|e|em)$/i;
const poloDe = (s: string) => {
  const p = s.toUpperCase().replace(/[OA]$/, 'O');
  return p === 'RECTE' ? 'RECORRENTE' : p === 'RECDO' ? 'RECORRIDO' : p;
};
const nomeLimpo = (s: string) =>
  s
    .replace(/\s*[-–(,]?\s*(?:CPF|CNPJ|RG|OAB|ADVOGAD[OA]|ADV\.?|RELATOR[A]?)\b.*$/iu, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s;,.–-]+$/, (f) => (/^\./.test(f) && /(?:S\.?A|LTDA|CIA)$/i.test(s.trim().replace(/[\s;,.–-]+$/, '')) ? '.' : ''))
    .trim();
const compacto = (s: string) => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const linhasDe = (texto: string, max: number) => semCarimbo(texto).slice(0, max).split('\n').map((l) => l.trim()).filter(Boolean);
/** Nome que termina em "e", "de"… continua na linha seguinte. */
const comContinuacao = (nome: string, seguinte = '') => (/\s(?:d[aeo]s?|e)$/i.test(nome.trim()) && !ROTULO.test(seguinte) && !SEM_PONTOS.test(seguinte) ? `${nome.trim()} ${seguinte}` : nome);

/** Partes pelos rótulos do começo da peça, por polo. */
function rotulos(texto: string, max = 5000): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const juntar = (polo: string, bruto: string) => {
    const nome = nomeLimpo(bruto);
    if (!/\p{L}{2}/u.test(nome) || nome.length > 200) return;
    const l = out.get(polo) ?? [];
    if (!l.some((x) => compacto(x) === compacto(nome))) l.push(nome);
    out.set(polo, l);
  };
  const linhas = linhasDe(texto, max);
  linhas.forEach((l, i) => {
    const m = l.match(ROTULO);
    // dois rótulos na mesma linha (colunas do PDF): não dá para separar com segurança
    if (!m || OUTRO_ROTULO.test(m[2])) return;
    const abaixo = linhas[i + 1] ?? '';
    if (m[2].trim()) juntar(poloDe(m[1]), comContinuacao(m[2], abaixo));
    else if (!/:/.test(abaixo) && ehNomeProprio(abaixo)) juntar(poloDe(m[1]), abaixo);
  });
  if (out.get('RECORRENTE') || out.get('RECORRIDO')) return out;
  // sem dois-pontos, só vale o par recorrente e recorrido em linhas próximas: evita títulos e frases do texto
  const soltos = linhas.flatMap((l, i) => {
    const m = l.match(SEM_PONTOS);
    const nome = m ? comContinuacao(m[2], linhas[i + 1]) : '';
    return m && ehNomeProprio(nome) ? [{ i, polo: poloDe(m[1]), nome }] : [];
  });
  for (const a of soltos.filter((x) => x.polo === 'RECORRENTE')) {
    const b = soltos.find((x) => x.polo === 'RECORRIDO' && Math.abs(x.i - a.i) <= 4);
    if (!b) continue;
    juntar('RECORRENTE', a.nome);
    juntar('RECORRIDO', b.nome);
    break;
  }
  return out;
}

/** Duas palavras ou mais, todas com inicial maiúscula, salvo as de ligação. */
function ehNomeProprio(s: string): boolean {
  const ps = s.replace(/[.,;]+$/, '').split(/\s+/);
  return ps.length >= 2 && ps.length <= 14 && !/[?!:"“”]/.test(s) && !/^(?:n[ãa]o|foi|que)$/i.test(ps[0]) && ps.every((p) => LIGACAO.test(p) || /^[\p{Lu}\d&(]/u.test(p));
}

/** Partes de um rótulo ("A e B", "A, B") citadas no trecho, com a posição da primeira. O "e" pode ser do próprio nome. */
function citadas(rotulo: string, trecho: string): { nomes: string[]; onde: number } {
  const cortes = [...rotulo.matchAll(/\s+e\s+|\s*[;,]\s*/gi)];
  const ini = [0, ...cortes.map((m) => m.index + m[0].length)];
  const fim = [...cortes.map((m) => m.index), rotulo.length];
  const nomes: string[] = [];
  let onde = Infinity;
  for (let i = 0; i < ini.length; i++) {
    for (let j = fim.length - 1; j >= i; j--) {
      const nome = rotulo.slice(ini[i], fim[j]).trim();
      const c = compacto(nome.replace(/\s+E\s+OUTR[OA]S?.*$/i, ''));
      const p = c.includes(' ') ? trecho.indexOf(` ${c} `) : -1;
      if (p < 0) continue;
      nomes.push(nomeLimpo(nome));
      onde = Math.min(onde, p);
      i = j;
      break;
    }
  }
  return { nomes, onde };
}

/** Começo da petição, até o pedido ("vem interpor…"). */
function abertura(recurso: string): string {
  const corpo = linhasDe(recurso, 6000).filter((l) => !ROTULO.test(l)).join('\n');
  const fim = corpo.search(/\b(?:interp(?:or|õe|oe)|apresentar|manejar|aviar)(?![\p{L}])/iu);
  return fim < 0 ? '' : corpo.slice(0, fim);
}

const PALAVRA = String.raw`\p{Lu}[\p{Lu}\d./&'’-]*`;
const QUALIFICADO = new RegExp(
  String.raw`^(${PALAVRA}(?: (?:${PALAVRA}|&|d[aeo]s?|e))+)\s*(?:\([^)]{0,60}\)\s*)?, ?(?:j[áa] |devidamente |pessoa jur[íi]dica|sociedade |institui[çc][ãa]o |empresa |autarquia |brasileir|inscrit|qualificad|por (?:seu|sua|meio|interm))`,
  'u',
);
/** "FULANO DE TAL, já qualificado…": o nome em maiúsculas que começa a linha e abre a petição. */
function qualificado(inicio: string): string {
  const linhas = inicio.split('\n');
  // da linha mais próxima da qualificação para trás: o endereçamento, também em maiúsculas, vem antes
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (!QUALIFICADO.test(linhas.slice(i, i + 4).join(' '))) continue;
    // nome quebrado: a linha de cima termina em "E", "DE"…
    while (i > 0 && /^[\p{Lu}\d .&/'’-]+\s(?:D[AEO]S?|E)$/u.test(linhas[i - 1])) i--;
    const nome = nomeLimpo(linhas.slice(i, i + 4).join(' ').match(QUALIFICADO)?.[1] ?? '');
    return /(?:^|\s)(?:TRIBUNAL|EXCELENT\p{L}*|DESEMBARG\p{L}*|PRESIDENTE|AUTOS|RECURSO)(?:\s|$)/u.test(nome) ? '' : nome;
  }
  return '';
}

function partes(recurso: string, outras: string[]): Pick<DadosBasicos, 'recorrente' | 'recorrido'> {
  const rot = rotulos(recurso, 9000);
  let recorrente = rot.get('RECORRENTE')?.join('; ') ?? '';
  let recorrido = rot.get('RECORRIDO')?.join('; ') ?? '';
  if (recorrente && recorrido) return { recorrente, recorrido };
  const inicio = abertura(recurso);
  // o recorrente é quem abre a petição ou o que ela rotula; o recorrido é o outro polo do acórdão
  const trecho = ` ${compacto(recorrente || inicio)} `;
  for (const acordao of outras) {
    const doAcordao = rotulos(acordao);
    for (const [a, b] of [['APELANTE', 'APELADO'], ['AGRAVANTE', 'AGRAVADO'], ['EMBARGANTE', 'EMBARGADO'], ['RECORRENTE', 'RECORRIDO']]) {
      const [x, y] = [doAcordao.get(a), doAcordao.get(b)];
      if (!x || !y) continue;
      const [cx, cy] = [citadas(x.join('; '), trecho), citadas(y.join('; '), trecho)];
      if (cx.onde === cy.onde) continue;
      const [quem, outro] = cx.onde < cy.onde ? [cx, y] : [cy, x];
      recorrente ||= quem.nomes.join('; ');
      recorrido ||= outro.join('; ');
      return { recorrente, recorrido };
    }
  }
  return { recorrente: recorrente || qualificado(inicio), recorrido };
}

export function extrairDadosBasicos(pecas: PecaLidaTexto[]): DadosBasicos {
  const de = (papel: string) => pecas.filter((p) => p.papel === papel && p.texto.trim());
  const acordaos = de('acordao');
  const acordao = acordaos.length === 1 ? acordaos[0].texto : '';
  const recurso = de('recurso_especial')[0]?.texto ?? '';
  const out: DadosBasicos = { autos: acordao && numeroDoAcordao(acordao), dataAcordao: acordao && dataDoJulgamento(acordao), ...(recurso ? partes(recurso, [...acordaos, ...de('acordao_embargos')].map((p) => p.texto)) : {}) };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as DadosBasicos;
}
