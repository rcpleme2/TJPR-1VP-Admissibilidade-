/**
 * Dados do processo lidos do texto das peças pelo próprio sistema, sem IA. Cálculo puro, no navegador. Só devolve o que está
 * escrito em formato conhecido (carimbo do Projudi, cabeçalho e fecho dos acórdãos do TJPR, rótulos das partes, fórmulas do
 * recurso); na dúvida não devolve nada, e a pessoa preenche na conferência.
 *   extrairDadosBasicos → campos do painel de juntada (número, partes e data do julgamento)
 *   dadosDasPecas       → todos os dados do exame: os do painel (com as correções da pessoa) e os demais, lidos aqui
 */
import { semMarcasOcr } from './textoPdf';
import { DadosSchema, type Dados, type DadosBasicos } from './assistente';
import { detectarInjecao } from './injecao';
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

const semPaginas = (s: string) => semMarcasOcr(s).replace(/^\[p\. \d+\]$/gm, '');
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
  const sessao = [...limpo.matchAll(new RegExp(String.raw`(?:sess[ãa]o\s+(?:virtual|presencial|ordin[áa]ria|extraordin[áa]ria|de\s+julgamento|por\s+videoconfer[êe]ncia|realizada)|julgamento\s+(?:realizado|ocorrido))[^\n.;]{0,60}?(${DATA})(?:[^\n\p{L}\d]{0,3}\d{0,2}[:h]?\d{0,2}\s*(?:a|at[ée])\s+(${DATA}))?`, 'giu'))]
    .map((m) => iso(m[2] ?? m[1]))
    .filter(Boolean);
  const unica = (l: string[]) => (new Set(l).size === 1 ? l[0] : '');
  // só depois do "ACORDAM": no relatório e no voto há datas de outros atos
  // ("julgado em" não serve: é a fórmula dos precedentes citados)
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
const linhasDe = (texto: string, max: number) => semCarimbo(texto).replace(/[ \t]+/g, ' ').slice(0, max).split('\n').map((l) => l.trim()).filter(Boolean);
/** Nome que termina em "e", "de"… continua na linha seguinte. */
const comContinuacao = (nome: string, seguinte = '') => (/\s(?:d[aeo]s?|e)$/i.test(nome.trim()) && !ROTULO.test(seguinte) && !SEM_PONTOS.test(seguinte) ? `${nome.trim()} ${seguinte}` : nome);

/** Começo de ementa ou de título, que também vem em maiúsculas. */
const NAO_NOME = /\.\s|\.$(?<!(?:S\.?A|LTDA|CIA|ME|EPP)\.)|(?:^|\s)(?:AGRAVO|APELA[ÇC][ÃA]O|A[ÇC][ÃA]O|RECURSO|EMBARGOS|DIREITO|EMENTA|AC[ÓO]RD[ÃA]O|DECIS[ÃA]O|SENTEN[ÇC]A|RELAT[ÓO]RIO|VISTOS|PODER|TRIBUNAL|C[ÂA]MARA|PROCESSUAL|C[ÍI]VEL|CUMPRIMENTO|EXECU[ÇC][ÃA]O|HABEAS|MANDADO)(?=\s|$|\.)/iu;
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
    if (m[2].trim()) {
      juntar(poloDe(m[1]), comContinuacao(m[2], abaixo));
      // cabeçalho do Projudi, "Agravado(s):": um nome por linha, até a ementa ou outro rótulo
      if (/^\s*\p{L}+\(s\)\s*:/iu.test(l) && !/\s(?:d[aeo]s?|e)$/i.test(m[2].trim()))
        for (let k = i + 1; k < linhas.length && k < i + 60 && !linhas[k].includes(':') && ehNomeProprio(linhas[k]) && !NAO_NOME.test(linhas[k]); k++) juntar(poloDe(m[1]), linhas[k]);
    }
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
  const fim = corpo.search(/\b(?:interp(?:or|õe|oe)|apresentar|manejar|aviar|recorrer)(?![\p{L}])/iu);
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

// --- Demais dados do exame ---------------------------------------------------------------------------------

const ORDINAIS = ['primeira', 'segunda', 'terceira', 'quarta', 'quinta', 'sexta', 'setima', 'oitava', 'nona', 'decima'];
/** "décima quinta" → 15. */
function ordinal(s: string): number {
  const t = semAcento(s.toLowerCase()).trim();
  if (/^\d+/.test(t)) return parseInt(t, 10);
  if (/^vigesima/.test(t)) return 20 + ORDINAIS.indexOf(t.replace(/^vigesima\s*/, '')) + 1;
  const [a, b] = t.split(/[\s-]+/);
  return a === 'decima' && b ? 10 + ORDINAIS.indexOf(b) + 1 : ORDINAIS.indexOf(a) + 1;
}
const NUMERAL = String.raw`(?:\d{1,2}\s*[ªaº°]?\.?|(?:vig[ée]sima|d[ée]cima)(?:[\s-]+\p{L}+)?|primeira|segunda|terceira|quarta|quinta|sexta|s[ée]tima|oitava|nona)`;
const ORGAO = String.raw`(${NUMERAL})\s+(C[âa]mara\s+(?:C[íi]vel|Criminal)(?:\s+Suplementar)?|Turma\s+Recursal|Se[çc][ãa]o\s+C[íi]vel)|([ÓO]rg[ãa]o\s+Especial)|(Se[çc][ãa]o\s+C[íi]vel(?:\s+Ordin[áa]ria)?)`;
function nomeOrgao(m: RegExpMatchArray): string {
  if (m[3]) return 'Órgão Especial';
  if (m[4]) return 'Seção Cível';
  const t = semAcento(m[2].toLowerCase()).replace(/\s+/g, ' ');
  const nome = t.startsWith('turma') ? 'Turma Recursal' : t.startsWith('secao') ? 'Seção Cível' : `Câmara ${/criminal/.test(t) ? 'Criminal' : 'Cível'}${/suplementar/.test(t) ? ' Suplementar' : ''}`;
  const n = ordinal(m[1]);
  return n > 0 ? `${n}ª ${nome}` : '';
}

/** Órgão e natureza da decisão, pelo fecho ("acordam os Desembargadores da 15ª Câmara Cível…") ou pelo cabeçalho. */
function decisaoRecorrida(texto: string): Pick<Dados, 'orgao' | 'decisao' | 'decisaoJustificativa' | 'decisaoTrecho'> {
  const limpo = semCarimbo(texto);
  const fechos = [...limpo.matchAll(new RegExp(String.raw`\bacordam\b[^;]{0,260}?(?:${ORGAO})[^.;]{0,120}`, 'giu'))].map((m) => ({ orgao: nomeOrgao(m), trecho: m[0].replace(/\s+/g, ' ').trim().slice(0, 300), em: m.index }));
  // o voto pode transcrever o fecho de outro acórdão: órgãos diferentes só valem se um deles estiver no fim da peça
  const orgaos = new Set(fechos.map((x) => x.orgao));
  const fecho = orgaos.size === 1 ? fechos[fechos.length - 1] : fechos.filter((x) => x.em > limpo.length - 6000).pop();
  const topo = limpo.slice(0, 1500).match(new RegExp(ORGAO, 'iu'));
  const orgao = fecho?.orgao || (topo && !fechos.length ? nomeOrgao(topo) : '');
  if (fecho?.orgao)
    return {
      orgao,
      decisao: /Turma Recursal/.test(orgao) ? 'juizado' : 'acordao',
      decisaoJustificativa: `O fecho da decisão mostra julgamento colegiado ${/^\d+ª (?:Câmara|Turma|Seção)|^Seção/.test(orgao) ? 'da' : 'do'} ${orgao}.`,
      decisaoTrecho: fecho.trecho,
    };
  const mono = !/\bacordam\b|\bAC[ÓO]RD[ÃA]O\b/i.test(limpo.slice(0, 4000)) ? limpo.slice(0, 4000).match(/^[ \t]*(?:[Dd]ecis[ãa]o\s+[Mm]onocr[áa]tica|[^\n\p{Ll}]*DECIS[ÃA]O\s+MONOCR[ÁA]TICA)\b[^\n]*$/mu) : null;
  if (mono && !/\bacordam\b/i.test(limpo))
    return { orgao, decisao: 'monocratica', decisaoJustificativa: 'A peça se apresenta como decisão monocrática e não traz fecho de julgamento colegiado.', decisaoTrecho: mono[0].replace(/\s+/g, ' ').trim().slice(0, 300) };
  return { orgao, decisao: '', decisaoJustificativa: '', decisaoTrecho: '' };
}

/** Linha que é continuação da anterior vira texto corrido; linha em branco separa parágrafos. */
const corrido = (s: string) =>
  s
    .replace(/^.*(?:Documento\s+assinado\s+digitalmente|Lei\s+n[ºo°]\s*11\.419).*$/gim, '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, '$1').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    // página ou carimbo no meio da frase: o parágrafo continua
    .reduce<string[]>((l, p) => (l.length && !/[.:;!?"”)]$/.test(l[l.length - 1]) ? [...l.slice(0, -1), `${l[l.length - 1]} ${p}`] : [...l, p]), [])
    .join('\n');

const FIM_EMENTA = /^[ \t]*(?:VISTOS\b|(?:[I1]\s*[-–.)]*\s*)?(?:DO\s+)?RELAT[ÓO]RIO\b|AC[ÓO]RD[ÃA]O[ \t]*:?[ \t]*$|ACORDAM\b|VOTO\b|Trata-se\s+de\b|Cuida-se\s+de\b)/im;
/** Ementa do acórdão: do rótulo "EMENTA", ou do parágrafo em maiúsculas depois do cabeçalho, até o relatório. */
function ementaDe(texto: string): string {
  const limpo = semCarimbo(texto);
  const rotulo = limpo.slice(0, 12_000).match(/^[ \t]*EMENTA\b[ \t]*[:.–-]*[ \t]*/im);
  let ini = rotulo ? rotulo.index! + rotulo[0].length : -1;
  if (ini < 0) {
    const linhas = [...limpo.slice(0, 8000).matchAll(/^.*$/gm)];
    // última linha do cabeçalho com o nome de parte ou do relator
    const cab = linhas.filter((l) => ROTULO.test(l[0]) || /^\s*(?:RELATOR[A]?|INTERESSAD[OA]S?|REVISOR[A]?)\b[^\n]*:/i.test(l[0])).pop();
    const maiuscula = (l: string) => /\p{Lu}{4}/u.test(l) && !/\p{Ll}{2}/u.test(l);
    const i = cab ? linhas.findIndex((l, k) => l.index > cab.index && maiuscula(l[0]) && /\p{L}\. |[.]\s*$/u.test(`${l[0]}\n`) && maiuscula(linhas.slice(k + 1).find((x) => x[0].trim())?.[0] ?? '')) : -1;
    if (i >= 0) ini = linhas[i].index;
  }
  if (ini < 0) return '';
  const resto = limpo.slice(ini, ini + 20_000);
  const fim = resto.search(FIM_EMENTA);
  if (fim < 0) return '';
  const e = corrido(resto.slice(0, fim));
  return e.length >= 60 && e.length <= 12_000 ? e : '';
}

const RESULTADOS_ED: Array<[string, RegExp]> = [
  ['não conhecidos', /n[ãa]o\s*-?\s*conhec(?:er|imento|idos?)|deixar\s+de\s+conhecer/i],
  ['acolhidos em parte', /(?:acolh\w+|provi\w+)\s*,?\s*(?:em\s+parte|parcial(?:mente)?)|parcial(?:mente)?\s+(?:acolh|provi)\w*|em\s+parte\s*,?\s*(?:os\s+)?acolh/i],
  ['rejeitados', /rejei[tç]\w+|n[ãa]o\s*-?\s*acolh\w+|desacolh\w+|(?:negar|negado)(?:-lhes?)?\s+provimento/i],
  ['acolhidos', /acolh(?:er|imento|idos?)|(?:dar|dado)(?:-lhes?)?\s+provimento/i],
];
/** Resultado dos embargos, pelo fecho do acórdão que os julgou. */
function resultadoEmbargos(texto: string): string {
  const limpo = semCarimbo(texto).replace(/\s+/g, ' ');
  const i = limpo.toLowerCase().lastIndexOf('acordam');
  const fecho = i < 0 ? '' : limpo.slice(i, i + 900).split(/O julgamento foi|Participaram|Curitiba,/i)[0];
  return RESULTADOS_ED.find(([, re]) => re.test(fecho))?.[0] ?? '';
}

/** Alíneas do art. 105, III, da CF invocadas na abertura do recurso (ou, se ela não diz, no texto). */
function alineasDe(recurso: string): string {
  const t = semCarimbo(recurso).replace(/\s+/g, ' ');
  const A = String.raw`["“”'‘’(]*\b([abc])\b["“”'‘’)]*`;
  const LISTA = String.raw`${A}(?:\s*(?:,|;|e/ou|e|ou)\s*(?:al[íi]neas?\s*)?${A})?(?:\s*(?:,|;|e/ou|e|ou)\s*(?:al[íi]neas?\s*)?${A})?`;
  const formas = [
    new RegExp(String.raw`\b105\s*,?\s*(?:inc(?:iso|\.)?\s*)?(?:III|3º)\s*,?\s*(?:(?:nas?|pelas?)\s+)?(?:al[íi]neas?|letras?)\s*${LISTA}`, 'gi'),
    new RegExp(String.raw`\b105\s*,?\s*(?:inc(?:iso|\.)?\s*)?(?:III|3º)\s*,?\s*${LISTA}(?=\s*(?:,|\)|\.|;|da\s+(?:CF|Constitui|Carta|Magna|Lei)))`, 'gi'),
    new RegExp(String.raw`\b(?:al[íi]neas?|letras?)\s*${LISTA}\s*,?\s*(?:do|da)\s+(?:permissivo|(?:inc(?:iso|\.)?\s*)?III\b|art(?:igo|\.)?\s*105)`, 'gi'),
  ];
  const achar = (s: string) => new Set(formas.flatMap((re) => [...s.matchAll(re)].flatMap((m) => m.slice(1).filter(Boolean).map((x) => x.toLowerCase()))));
  // no corpo do recurso, o art. 105 também aparece em ementas transcritas
  const l = achar(t.slice(0, 6000));
  return [...(l.size ? l : achar(t.slice(0, 20_000)))].sort().join('; ');
}

const FALA_RELEVANCIA = /relev[âa]ncia\s+(?:(?:jur[íi]dica|econ[ôo]mica|pol[íi]tica|social)\s+)?(?:d[aeo]s?\s+)?(?:quest(?:[ãa]o|[õo]es)|mat[ée]rias?|recurso\s+especial|direito\s+federal)|1\.?035\s*-\s*A|EC\s*(?:n[ºo.°]*\s*)?125|emenda\s+constitucional\s*(?:n[ºo.°]*\s*)?125|15\.484/i;
/** Tópico próprio sobre a relevância da questão federal: "sim" se há título com ela; "nao" se o recurso nada diz; vazio na dúvida. */
function topicoRelevancia(recurso: string): Pick<Dados, 'topicoRelevancia' | 'topicoRelevanciaTrecho'> {
  const limpo = semCarimbo(recurso);
  if (limpo.trim().length < 1500) return { topicoRelevancia: '', topicoRelevanciaTrecho: '' };
  const linhas = limpo.split('\n').map((l) => l.trim());
  // título: linha curta com "relevância", sem ponto final de frase, em maiúsculas ou numerada
  const i = linhas.findIndex((l) => l.length <= 160 && /relev[âa]ncia/i.test(l) && !/repercuss/i.test(l) && (!/\p{Ll}{2}/u.test(l) || /^(?:[IVX]+|\d+(?:\.\d+)*|[a-z])\s*[-–.)]/i.test(l) || /^d[ao]s?\s+(?:\p{L}+\s+){0,3}relev[âa]ncia\b[^.;,]*[.:]?$/iu.test(l)));
  const fala = limpo.replace(/\s+/g, ' ').match(new RegExp(`.{0,120}(?:${FALA_RELEVANCIA.source}).{0,160}`, 'i'));
  if (i >= 0) return { topicoRelevancia: 'sim', topicoRelevanciaTrecho: linhas.slice(i, i + 8).filter(Boolean).join(' ').slice(0, 300) };
  return fala ? { topicoRelevancia: '', topicoRelevanciaTrecho: fala[0].trim().slice(0, 300) } : { topicoRelevancia: 'nao', topicoRelevanciaTrecho: '' };
}

/** Todos os dados do exame, sem IA. `basicos` são os do painel de juntada, já com as correções da pessoa: valem sobre o texto. */
export function dadosDasPecas(pecas: Array<PecaLidaTexto & { nome: string }>, basicos: DadosBasicos = {}): Dados {
  const de = (papel: string) => pecas.filter((p) => p.papel === papel);
  const [acordaos, eds, recursos] = [de('acordao'), de('acordao_embargos'), de('recurso_especial')];
  const texto = (l: PecaLidaTexto[]) => (l.length === 1 ? l[0].texto : '');
  const acordao = texto(acordaos);
  const recurso = recursos.map((p) => p.texto).join('\n');
  // de vários embargos, vale o resultado comum a todos
  const res = new Set(eds.map((p) => resultadoEmbargos(p.texto)));
  const alertas = pecas.flatMap((p) => detectarInjecao(p.texto, p.nome));
  const a = alertas[0];
  return DadosSchema.parse({
    documentosLidos: pecas.map((p) => p.nome).join('; ').slice(0, 6000),
    ...decisaoRecorrida(acordao),
    ementa: acordao && ementaDe(acordao),
    embargos: res.size === 1 ? [...res][0] : '',
    contrarrazoes: de('contrarrazoes').length ? 'sim' : '',
    alineas: recurso && alineasDe(recurso),
    ...topicoRelevancia(recurso),
    ...(a
      ? {
          alertaDescricao: `${a.descricao}${alertas.length > 1 ? ` (e mais ${alertas.length - 1} ${alertas.length === 2 ? 'trecho suspeito' : 'trechos suspeitos'})` : ''}.`,
          alertaArquivo: a.documento ?? '',
          alertaPagina: a.pagina ? String(a.pagina) : '',
          alertaTrecho: a.trecho.slice(0, 300),
        }
      : {}),
    ...Object.fromEntries(Object.entries(basicos).map(([c, v]) => [c, (v ?? '').trim()])),
  });
}
