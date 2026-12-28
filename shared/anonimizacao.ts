/**
 * Anonimização das peças: acha nomes e identificadores e os troca por marcas ([RECORRENTE 1], [CPF 1]…).
 * Cálculo puro, no navegador e sem IA. As mesmas peças, com as mesmas escolhas, geram sempre as mesmas marcas.
 *
 * O que fica: entes públicos, ministros, autores citados, cidades, órgãos julgadores e números de outros julgados.
 */
import { numerosCnj } from './lotePasta';
import { PRENOMES as DADOS_PRENOMES, VOCABULARIO as DADOS_VOCABULARIO } from './nomesDados';
import { soDigitos } from './registro';

export type TipoMarca =
  | 'RECORRENTE' | 'RECORRIDO' | 'PARTE' | 'ADVOGADO' | 'JULGADOR' | 'EMPRESA' | 'PESSOA' | 'TERMO'
  | 'PROCESSO' | 'CPF' | 'CNPJ' | 'RG' | 'OAB' | 'E-MAIL' | 'TELEFONE' | 'ENDEREÇO' | 'CEP' | 'PLACA' | 'CONTA' | 'REGISTRO' | 'NASCIMENTO' | 'CÓDIGO';

export interface PecaTexto {
  id: string;
  nome: string;
  papel: string;
  texto: string;
}
export interface Troca {
  ini: number;
  fim: number;
  marca: string;
}
export interface EntradaMapa {
  marca: string;
  tipo: TipoMarca;
  valor: string;
  vezes: number;
  /** Nomes: as formas que valem na troca, normalizadas; com "^", só quando escritas com inicial maiúscula. */
  formas?: string[];
  /** Veio de "Recorrente:", "Apelado:"… */
  rotulo?: boolean;
  /** Outras grafias já trocadas nos textos gravados: "[RECORRENTE 1.2]" volta como a 2ª delas. */
  variantes?: string[];
  /** Nome digitado pela pessoa no campo Recorrente ou Recorrido: refeito a cada gravação. */
  digitado?: boolean;
}
export interface Suspeita {
  termo: string;
  vezes: number;
  contexto: string;
}
export interface Escolhas {
  /** Termos que a pessoa mandou retirar. */
  retirar: string[];
  /** Termos que a pessoa mandou manter. */
  manter: string[];
}
export interface Anonimizacao {
  pecas: Array<{ id: string; texto: string; trocas: Troca[] }>;
  mapa: EntradaMapa[];
  suspeitas: Suspeita[];
  /** Nomes que ficam como estão (ministros lidos nas peças e escolhas da pessoa), para as trocas seguintes. */
  fixos: string[];
  /** Resumo da sequência das marcas nas peças: se bater, as mesmas marcas são dos mesmos dados. Não contém dado algum. */
  resumo: string;
}
/** O necessário para trocar e destrocar os textos de um exame. */
export interface MapaTroca {
  entradas: EntradaMapa[];
  fixos: string[];
}
/** Id do texto que não é peça (instruções da pessoa): entra por último e fora do resumo. */
export const ID_INSTRUCOES = '~instrucoes';

const lista = (s: string) => new Set(s.trim().split(/\s+/));
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const PRENOMES = lista(DADOS_PRENOMES);
const VOCABULARIO = lista(DADOS_VOCABULARIO);

const LIGACAO = lista('da de do das dos del della di von van');
/** Sobrenomes comuns: valem depois de um prenome mesmo quando também são palavras da língua. */
const SOBRENOMES = lista(`silva souza sousa costa rocha campos leite pereira lima ramos pinto barros reis nunes prado machado carneiro coelho lobo ribeiro monteiro
cardoso teixeira freitas vieira moura duarte dias flores fontes luz neves paz pires porto castro matos mattos melo mello miranda guerra cruz santos rosa franco braga
nobre viana salgado serra vale valente amaral bueno bravo cordeiro correa correia ferreira ferraz figueira figueiredo franca garcia guimaraes macedo marques martins mendes mendonca
morais moraes moreira nogueira oliveira parente passos peixoto pinheiro ramalho rego sales sampaio toledo torres trindade vasconcelos veiga xavier gomes goncalves
rodrigues fernandes alves almeida andrade araujo azevedo barbosa batista borges brito camargo carvalho cavalcanti cunha farias fonseca gouveia henriques lopes maciel
magalhaes medeiros menezes moraes negrao pacheco padilha paiva pimentel queiroz resende rezende rios santana santiago siqueira soares tavares teles telles vargas vaz ventura
vidal kowalski schmidt schneider muller becker wagner weber fischer hoffmann filho neto junior sobrinho segundo nascimento aparecido aparecida conceicao jesus espirito
bittencourt bastos bezerra albuquerque antunes aguiar abreu assis brandao caldas chagas dantas esteves evangelista faria galvao leal maia marinho mota motta muniz pinho
pontes portela quadros rangel sá salles saraiva simoes tenorio torquato valadares varela vilela villela zanetti zanella`);

/** Rótulos e termos de peça: nunca fazem parte de um nome. */
const NUNCA = lista(`recorrente recorrentes recorrido recorrida recorridos recorridas apelante apelantes apelado apelada apelados apeladas agravante agravantes agravado
agravada agravados agravadas embargante embargantes embargado embargada embargados embargadas autor autora autores reu reus requerente requerentes requerido requerida requeridos
exequente executado executada executados impetrante impetrado interessado interessada interessados advogado advogada advogados advogadas procurador procuradora procuradores relator relatora
desembargador desembargadora des desa juiz juiza ministro ministra min dr dra doutor doutora excelentissimo excelentissima senhor senhora sr sra presidente vice revisor
revisora redator acordao ementa voto recurso especial extraordinario apelacao agravo embargos declaracao instrumento interno civel criminal camara turma secao vara comarca foro
tribunal justica superior supremo federal estado estadual municipio municipal uniao ministerio publico defensoria procuradoria fazenda nacional instituto constituicao codigo processo
civil penal lei resp aresp earesp eresp agint agrg edcl rel stj stf tjpr tjsp tjrj tjrs tjsc tjmg trf oab cpf cnpj rg cep art artigo sumula tema dje brasil parana curitiba pagina
fls mov projudi autos terceiro terceira perito perita testemunha testemunhas assinado assinada digitalmente documento relatorio vistos presentes unanimidade publica
advocacia sociedade termos excelencia egregio egregia colendo colenda douto douta nobre primeira segunda quarta quinta sexta setima oitava janeiro fevereiro abril maio junho julho
agosto setembro outubro novembro dezembro diario eletronico oficial meritissimo ilustre assunto classe origem data valor causa pedido nome assistente litisconsorte o a os as mesmo mesma mesmos mesmas outro outra outros outras ambos subst substituto substituta convocado convocada designado designada grau srs sras senhores ministros desembargadores juizes cpc cc cdc cf clt crfb ctn lindb lgpd inpc ipca selic igpm ibge`);

/** Depois destas palavras vem lugar ou órgão, não pessoa. */
const ANTES_DE_LUGAR = lista('municipio municipal comarca foro cidade prefeitura estado regiao metropolitana distrito bairro forum');
/** Antes de um nome, dizem o que ele é. */
const TITULOS: Array<[Set<string>, TipoMarca]> = [
  [lista('des desa desembargador desembargadora juiz juiza relator relatora rel revisor revisora magistrado magistrada'), 'JULGADOR'],
  [lista('dr dra doutor doutora advogado advogada advogados advogadas procurador procuradora'), 'ADVOGADO'],
  [lista('sr sra senhor senhora testemunha perito perita autor autora reu re curador curadora sindico inventariante socio socia'), 'PESSOA'],
];
const INICIO_EMPRESA = lista(`banco construtora cooperativa associacao condominio seguradora transportadora incorporadora industria comercio distribuidora hospital clinica colegio
faculdade universidade fundacao sindicato supermercado posto auto agropecuaria imobiliaria companhia cia empresa igreja grupo editora farmacia laboratorio loteadora madeireira
metalurgica mercado restaurante hotel escola consorcio administradora financeira viacao concessionaria frigorifico panificadora residencial edificio espolio`);
/** Ramo de atividade: não distingue uma empresa da outra. */
const RAMO = lista(`agroindustrial agricola alimentos moveis veiculos transportes servicos construcoes construcao empreendimentos imobiliarios participacoes investimentos seguros
engenharia medico medica medicos saude credito financiamento produtos materiais equipamentos solucoes tecnologia gestao assessoria energia telecomunicacoes brasileira paranaense`);
const SUFIXO_EMPRESA = [['ltda'], ['s', 'a'], ['sa'], ['eireli'], ['epp'], ['me'], ['limitada'], ['cia'], ['s', 's'], ['slu']];

/** Entidades federais que influem na competência ou nos temas repetitivos: ficam mesmo quando são parte. */
const ENTES = 'Caixa Econômica Federal;Banco do Brasil;Banco Central do Brasil;Banco Central';

/** Nomes conhecidos que não são de pessoas do caso: ministros, autores e cidades. */
const FIXAS = `
Nancy Andrighi;Daniela Teixeira;Moura Ribeiro;Humberto Martins;Ricardo Villas Bôas Cueva;Ricardo Villas Bôas;Villas Bôas Cueva;Raul Araújo;Luis Felipe Salomão;João Otávio de Noronha;
Og Fernandes;Maria Isabel Gallotti;Isabel Gallotti;Paulo de Tarso Sanseverino;Mauro Campbell Marques;Mauro Campbell;Herman Benjamin;Marco Aurélio Bellizze;Rogerio Schietti Cruz;Rogerio Schietti;
Regina Helena Costa;Marco Buzzi;Sebastião Reis Júnior;Arnaldo Esteves Lima;Benedito Gonçalves;Laurita Vaz;Gurgel de Faria;Franciulli Netto;Assusete Magalhães;Francisco Falcão;Sérgio Kukina;
Paulo Sérgio Domingues;Teodoro Silva Santos;Afrânio Vilela;Antonio Carlos Ferreira;Reynaldo Soares da Fonseca;Joel Ilan Paciornik;Messod Azulay Neto;Antonio Saldanha Palheiro;Jorge Mussi;Felix Fischer;
Napoleão Nunes Maia Filho;Eliana Calmon;Luiz Fux;Teori Albino Zavascki;Teori Zavascki;Aldir Passarinho Junior;Sidnei Beneti;Massami Uyeda;Castro Meira;Castro Filho;Ari Pargendler;José Delgado;
Humberto Gomes de Barros;Barros Monteiro;Cesar Asfor Rocha;Ruy Rosado de Aguiar;Sálvio de Figueiredo Teixeira;Carlos Alberto Menezes Direito;Fernando Gonçalves;Hamilton Carvalhido;Denise Arruda;
Eduardo Ribeiro;Waldemar Zveiter;Nilson Naves;Peçanha Martins;João Batista Moreira;Carlos Cini Marchionatti;Lázaro Guimarães;Diva Malerbi;Azulay Neto;Marluce Caldas;Carlos Brandão;
Flávio Dino;Cristiano Zanin;Alexandre de Moraes;Edson Fachin;Luís Roberto Barroso;Roberto Barroso;Gilmar Mendes;Dias Toffoli;Cármen Lúcia;Nunes Marques;André Mendonça;Rosa Weber;Ricardo Lewandowski;
Marco Aurélio;Celso de Mello;Ayres Britto;Joaquim Barbosa;Cezar Peluso;Ellen Gracie;Eros Grau;Sepúlveda Pertence;Moreira Alves;Ilmar Galvão;Néri da Silveira;Carlos Velloso;Octavio Gallotti;
Nelson Nery Junior;Nelson Nery;Rosa Maria de Andrade Nery;Humberto Theodoro Júnior;Theodoro Júnior;Fredie Didier Jr;Fredie Didier Junior;Fredie Didier;Barbosa Moreira;José Carlos Barbosa Moreira;Pontes de Miranda;
Luiz Guilherme Marinoni;Sérgio Cruz Arenhart;Daniel Mitidiero;Cassio Scarpinella Bueno;Scarpinella Bueno;Cândido Rangel Dinamarco;José Miguel Garcia Medina;Garcia Medina;Araken de Assis;Maria Berenice Dias;
Caio Mário da Silva Pereira;Caio Mário;Sílvio de Salvo Venosa;Silvio Venosa;Sergio Cavalieri Filho;Cavalieri Filho;Flávio Tartuce;Carlos Roberto Gonçalves;Hely Lopes Meirelles;Celso Antônio Bandeira de Mello;
Bandeira de Mello;Maria Sylvia Zanella Di Pietro;José dos Santos Carvalho Filho;Teresa Arruda Alvim;Arruda Alvim;Daniel Amorim Assumpção Neves;Alexandre Freitas Câmara;Leonardo Carneiro da Cunha;Orlando Gomes;
Silvio Rodrigues;Washington de Barros Monteiro;Maria Helena Diniz;Pablo Stolze Gagliano;Pablo Stolze;Rodolfo Pamplona Filho;Cristiano Chaves de Farias;Nelson Rosenvald;Claudia Lima Marques;Rizzatto Nunes;
Fábio Ulhoa Coelho;Hugo de Brito Machado;Paulo de Barros Carvalho;Leandro Paulsen;José Afonso da Silva;Gilmar Ferreira Mendes;Guilherme de Souza Nucci;Rodolfo de Camargo Mancuso;Athos Gusmão Carneiro;
Maria da Penha;João de Barro;Carolina Dieckmann;Marco Civil;Marco Legal;Santa Catarina;São Paulo;
Assis Chateaubriand;Barbosa Ferraz;Bela Vista do Paraíso;Campina Grande do Sul;Campo Largo;Campo Mourão;Cândido de Abreu;Capitão Leônidas Marques;Coronel Vivida;Cruz Machado;Doutor Camargo;Engenheiro Beltrão;
Fernandes Pinheiro;Francisco Alves;Francisco Beltrão;General Carneiro;Honório Serpa;Joaquim Távora;José Boiteux;Júlio de Castilhos;Leópolis;Marechal Cândido Rondon;Cândido Rondon;Mariano Moro;Moreira Sales;Nova Esperança;
Presidente Castelo Branco;Primeiro de Maio;Ribeirão Claro;Rio Branco do Sul;Rio Negro;Salgado Filho;Salto do Lontra;Santa Helena;Santa Mariana;Santo Antônio da Platina;São José dos Pinhais;Senador Salgado Filho;
Siqueira Campos;Teixeira Soares;Telêmaco Borba;Tijucas do Sul;Tomazina;União da Vitória;Wenceslau Braz;Ivaiporã;Foz do Iguaçu;Ponta Grossa;Almirante Tamandaré;Fazenda Rio Grande;Cornélio Procópio;Pato Branco;
Belo Horizonte;Porto Alegre;Rio de Janeiro;Espírito Santo;Minas Gerais;Mato Grosso;Rio Grande do Sul;Rio Grande do Norte;Distrito Federal;Campo Grande;João Pessoa;Bento Gonçalves;Juiz de Fora;Governador Valadares;
Código Bustamante`;

interface Token {
  n: string;
  ini: number;
  fim: number;
  /** m: minúscula; t: Inicial maiúscula; c: CAIXA ALTA; d: com número. */
  f: 'm' | 't' | 'c' | 'd';
}
interface Trecho {
  ini: number;
  fim: number;
  chave: string;
  tipo: TipoMarca;
}
interface Entidade {
  tipo: TipoMarca;
  /** Palavras do nome, já normalizadas, sem o sufixo societário. */
  p: string[];
  valor: string;
  /** Veio de "Recorrente:", "Apelado:"…: é parte mesmo que o nome coincida com o de ministro, autor ou cidade. */
  rotulo: boolean;
}

function tokens(texto: string): Token[] {
  const out: Token[] = [];
  for (const m of texto.matchAll(/[\p{L}\p{M}\d]+(?:['’´][\p{L}\p{M}]+)*(?:-\n(?=\p{Lu})\p{Lu}+(?!\p{L}))?/gu)) {
    const s = m[0].replace(/-\n/g, '');
    const f = /\d/.test(s) ? 'd' : !/^\p{Lu}/u.test(s) ? 'm' : s.length > 1 && s === s.toUpperCase() ? 'c' : 't';
    out.push({ n: norm(s).replace(/[^a-z\d]/g, ''), ini: m.index, fim: m.index + m[0].length, f });
  }
  return out;
}

/** Entre duas palavras do mesmo nome só cabem espaços, hífen, ponto de abreviatura, "&" ou "/" e, no máximo, uma quebra de linha. */
const junto = (s: string) => s.length <= 5 && /^[\s.\-&/]*$/.test(s) && (s.match(/\n/g)?.length ?? 0) <= 1 && !/\.\s*\n|\.\s+.*\.|\s-\s/.test(s);

const cpfValido = (d: string) => {
  if (!/^\d{11}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => (([...d.slice(0, n)].reduce((s, x, i) => s + Number(x) * (n + 1 - i), 0) * 10) % 11) % 10;
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
};
const cnpjValido = (d: string) => {
  if (!/^\d{14}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => {
    const r = [...d.slice(0, n)].reduce((s, x, i) => s + Number(x) * (((n - 1 - i) % 8) + 2), 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
};

const NUM = String.raw`(?:\s{0,10}(?:sob\s{1,5}o\s{1,5})?(?:n[º°.o]{0,4}|n[úu]mero))?\s{0,10}:?\s{0,10}`;
/** Padrões de identificadores. Com grupo 1, só ele é trocado. */
const PADROES: Array<{ tipo: TipoMarca; re: RegExp; se?: (d: string) => boolean }> = [
  { tipo: 'E-MAIL', re: /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,10}/g },
  { tipo: 'CNPJ', re: /(?<!\d)\d{2}\.\d{3}\.\d{3}\s?\/\s?\d{4}\s?-\s?\d{2}(?!\d)/g },
  { tipo: 'CNPJ', re: /(?<!\d|\d\.)\d{14}(?!\d|\.\d)/g, se: cnpjValido },
  { tipo: 'CPF', re: /(?<!\d)(?:\d{3}|[*Xx]{3})\.\d{3}\.\d{3}\s?-\s?(?:\d{2}|[*Xx]{2})(?!\d)/g },
  { tipo: 'CPF', re: /(?<!\d|\d\.)\d{9}-?\d{2}(?!\d|\.\d)/g, se: cpfValido },
  { tipo: 'OAB', re: /OAB[\s:,/\-–]{0,10}(?:[A-Z]{2}\b[\s:,/\-–]{0,10})?(?:sob\s{1,5}o\s{1,5})?(?:n[º°.o]{0,4}[\s:]{0,5})?\d[\d.]{2,7}(?:\s?-?\s?[A-Z](?![\p{L}]))?(?:\s{0,5}[/\-–]\s{0,5}[A-Z]{2}\b)?/gu },
  { tipo: 'RG', re: new RegExp(String.raw`(?:\bRG|\bR\.G\.|[Cc](?:arteira|édula)\s+de\s+[Ii]dentidade(?:\s+RG)?)${NUM}(\d[\d.\-/]{4,}[\dXx])`, 'g') },
  { tipo: 'TELEFONE', re: /(?<!\d)(?:\+?55\s?)?\(\d{2}\)\s?9?\s?\d{4}[-.\s]?\d{4}(?!\d)/g },
  { tipo: 'TELEFONE', re: /(?:[Tt]el(?:efone)?|[Cc]elular|[Ff]one|[Ww]hats[Aa]pp)\.?\s{0,10}:?\s{0,10}(\d[\d\s.\-]{7,14}\d)/g },
  { tipo: 'ENDEREÇO', re: /(?<!\p{L})(?:Rua|RUA|R\.|Avenida|AVENIDA|Av\.|AV\.|Travessa|TRAVESSA|Alameda|ALAMEDA|Rodovia|RODOVIA|Praça|PRAÇA|Estrada|ESTRADA)\s+(?=\p{Lu}|\d|d[aeo]s?\s)[^\n;,]{2,60}?(?:,\s{0,10}|\s{1,10})(?:n[º°.o]{0,4}\s{0,5}|[Kk][Mm]\s{0,5})?\d[\d.]{0,12}(?:\s{0,5},\s{0,5}(?!CEP|[Tt]el|[Ff]one|[Cc]elular|e-?mail)(?:[^\n;.,(]{0,40}(?:\d|[Bb]airro|[Cc]entro|[Aa]p|[Ss]ala|[Cc]onj|[Aa]ndar)[^\n;.,(]{0,30}))*/gu },
  { tipo: 'CEP', re: /(?<![\d.\-/])\d{2}\.?\d{3}-\d{3}(?![\d\-/])/g },
  { tipo: 'PLACA', re: /(?<![\p{L}\d])[A-Z]{3}[-\s]?\d[A-J]\d{2}(?![\p{L}\d])/gu },
  { tipo: 'PLACA', re: /[Pp]lacas?\s{0,10}:?\s{0,10}([A-Z]{3}[-\s]?\d{4})(?!\d)/g },
  { tipo: 'CONTA', re: new RegExp(String.raw`(?:\b[Aa]g[êe]ncia|\b[Cc]onta(?:[\s-]+(?:corrente|poupança|salário))?|\b[Cc]\/[Cc])${NUM}(\d[\d.\-]{2,}[\dXx])`, 'g') },
  { tipo: 'REGISTRO', re: new RegExp(String.raw`(?:[Mm]atr[íi]culas?|MATR[ÍI]CULA|[Cc]ontrato|CONTRATO|[Cc][ée]dula(?:\s+de\s+[Cc]rédito\s+[Bb]ancário)?|[Aa]p[óo]lice|[Bb]enef[íi]cio|NB|[Uu]nidade\s+[Cc]onsumidora|[Pp]rontu[áa]rio|CRM(?:[/-][A-Z]{2})?|PIS|NIT|CTPS)${NUM}(\d[\d.\-/]{3,}\d)`, 'g') },
  { tipo: 'NASCIMENTO', re: /[Nn]ascid[oa]\s+(?:em|aos|no\s+dia)\s+(\d{1,2}(?:[/.-]\d{1,2}[/.-]|\s+de\s+\p{L}+\s+de\s+)\d{2,4})/gu },
  { tipo: 'CÓDIGO', re: /(?:[Ii]dentificador|[Cc]ódigo\s+(?:de\s+)?(?:valida|verifica|autentica)[^\s:]{0,30}(?:\s{1,5}[^\n:]{0,30})?)\s{0,10}:?\s{0,10}((?=[A-Z\d. -]*\d)[A-Z\d]{4,}(?:[ .-][A-Z\d]{4,})*)/g },
];

// ordem dos grupos separa o rótulo (seguido de dois-pontos) do valor, que vai até o fim da linha ou o próximo rótulo
const R_AUTOR = 'RECORRENTE|AGRAVANTE|APELANTE|EMBARGANTE|AUTORA|AUTOR|REQUERENTE|EXEQUENTE|IMPETRANTE';
const R_REU = 'RECORRID[OA]|AGRAVAD[OA]|APELAD[OA]|EMBARGAD[OA]|REQUERID[OA]|EXECUTAD[OA]|IMPETRAD[OA]|R[ÉE]U|R[ÉE]';
const R_OUTRO = 'INTERESSAD[OA]|TERCEIR[OA]|LITISCONSORTE|ASSISTENTE';
const R_ADV = 'ADVOGAD[OA]|ADV|PROCURADOR[A]?|DEFENSOR[A]?';
const R_JUIZ = 'RELATOR[A]?|REL|REVISOR[A]?|REDATOR[A]?|DESEMBARGADOR[A]?|JUIZ|JU[ÍI]ZA|PRESIDENTE';
const ROTULO = new RegExp(
  String.raw`(?<![\p{L}])(?:(${R_AUTOR})|(${R_REU})|(${R_OUTRO})|(${R_ADV})|(${R_JUIZ}))(?:S|ES)?(?:\s?\((?:A|S|AS|ES|OS)\))*(?:\s+(?:PRINCIPAL|ADESIV[OA]|CONVOCAD[OA]|DESIGNAD[OA]|D[OA]\s+AC[ÓO]RD[ÃA]O|\d{1,2}))?\s*(?::|\.:)\s*`,
  'giu',
);

const iguais = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const semLigacao = (p: string[]) => p.filter((x) => !LIGACAO.has(x) && x !== 'e');
/** `a` aparece em `b`, na ordem, a começar pela mesma palavra. */
const contido = (a: string[], b: string[]) => {
  let i = 0;
  for (const x of b) if (x === a[i]) i++;
  return a[0] === b[0] && i === a.length;
};

/** Índice de expressões por primeira palavra, da mais longa para a mais curta. */
class Indice<T> {
  private m = new Map<string, Array<{ p: string[]; v: T; soMaiuscula: boolean }>>();
  por(p: string[], v: T, soMaiuscula = false) {
    if (!p.length) return;
    const l = this.m.get(p[0]) ?? [];
    if (l.some((x) => iguais(x.p, p))) return;
    l.push({ p, v, soMaiuscula });
    l.sort((a, b) => b.p.length - a.p.length);
    this.m.set(p[0], l);
  }
  achar(t: Token[], i: number, texto: string): { v: T; n: number } | null {
    for (const x of this.m.get(t[i].n) ?? []) {
      if (i + x.p.length > t.length) continue;
      if (x.soMaiuscula && t[i].f === 'm') continue;
      if (x.p.every((w, k) => t[i + k].n === w && (k === 0 || junto(texto.slice(t[i + k - 1].fim, t[i + k].ini))))) return { v: x.v, n: x.p.length };
    }
    return null;
  }
}
const palavras = (s: string) => tokens(s).map((t) => t.n);

const livre = (l: Array<{ ini: number; fim: number }>, ini: number, fim: number) => !l.some((x) => ini < x.fim && fim > x.ini);

/** Palavra comum da língua ou do processo; `minusculas`: as que aparecem em minúsculas nas peças. */
const criarComum = (minusculas: Set<string>) => (n: string) => {
  if (VOCABULARIO.has(n)) return true;
  if (PRENOMES.has(n) || SOBRENOMES.has(n)) return false;
  // feminino e plural de palavra comum também são comuns
  const s = n.replace(/s$/, '');
  return minusculas.has(n) || VOCABULARIO.has(s) || VOCABULARIO.has(s.replace(/a$/, 'o')) || VOCABULARIO.has(s.replace(/o$/, 'a'));
};

/** Expressões que ficam. 1: nome conhecido (cede a um nome maior ou a uma parte); 2: escolha da pessoa ou ente (vale sempre). */
function indiceFixos(daPessoa: string[], conhecidos: string[] = []): Indice<1 | 2> {
  const manter = new Indice<1 | 2>();
  for (const x of daPessoa) {
    manter.por(palavras(x), 2);
    manter.por(palavras(x.replace(/[\s,]+(?:ltda|s[./]?\s?a|eireli|epp|me)\.?$/i, '')), 2);
  }
  ENTES.split(';').forEach((x) => manter.por(palavras(x), 2));
  FIXAS.split(';').forEach((x) => manter.por(palavras(x), 1));
  conhecidos.forEach((x) => manter.por(palavras(x), 1));
  return manter;
}

/** Para cada palavra: 0 livre, 1 nome conhecido, 2 intocável. */
function travas(t: Token[], texto: string, manter: Indice<1 | 2>, cobertos: Trecho[], comum: (n: string) => boolean): Uint8Array {
  const f = new Uint8Array(t.length);
  // "Marco Aurélio Pires" não é o ministro: vizinho com cara de nome desfaz a proteção
  const vizinho = (k: number, esq: number) =>
    k >= 0 && k < t.length && /[tc]/.test(t[k].f) && t[k].n.length > 1 && !NUNCA.has(t[k].n) && !comum(t[k].n) && /^[ \n]$/.test(texto.slice(t[esq].fim, t[esq + 1].ini));
  for (let i = 0; i < t.length; ) {
    const a = t[i].f === 'm' ? null : manter.achar(t, i, texto);
    if (a && (a.v === 2 || !(vizinho(i - 1, i - 1) || vizinho(i + a.n, i + a.n - 1)))) f.fill(a.v, i, i + a.n);
    i += a?.n ?? 1;
  }
  t.forEach((x, i) => {
    if (!livre(cobertos, x.ini, x.fim)) f[i] = 2;
  });
  return f;
}

/** Nomes completos primeiro: uma palavra que dois nomes têm em comum fica com o primeiro deles. */
function indiceNomes(formas: string[][]): Indice<number> {
  const nomes = new Indice<number>();
  for (const curta of [false, true]) formas.forEach((l, i) => l.forEach((f) => f.startsWith('^') === curta && nomes.por(f.replace('^', '').split(' '), i, curta)));
  return nomes;
}

/** Acha as formas dos nomes no texto. Marcas vizinhas do mesmo nome ("Genivaldo" K. de "Souza") viram uma só. */
function acharNomes(t: Token[], texto: string, fixo: Uint8Array, nomes: Indice<number>, rotulo: (i: number) => boolean): Array<{ ini: number; fim: number; v: number }> {
  const out: Array<{ ini: number; fim: number; v: number }> = [];
  for (let i = 0; i < t.length; i++) {
    const a = nomes.achar(t, i, texto);
    if (!a) continue;
    // nome completo de parte vence a lista de nomes conhecidos; uma palavra só, não
    const trava = rotulo(a.v) && a.n > 1 ? 2 : 1;
    if (fixo.subarray(i, i + a.n).some((x) => x >= trava)) continue;
    if (a.n === 1 && i > 1 && (ANTES_DE_LUGAR.has(t[i - 1].n) || (LIGACAO.has(t[i - 1].n) && ANTES_DE_LUGAR.has(t[i - 2].n)))) continue;
    let fim = t[i + a.n - 1].fim;
    // o sufixo societário vai junto
    const suf = texto.slice(fim, fim + 30).match(/^[\s,.-]{1,3}(?:LTDA|S[./]\s?A|S\/A|SA|EIRELI|EPP|ME|Ltda|Eireli)\b\.?(?:\s*[-–]?\s*(?:ME|EPP)\b)?/);
    if (suf) fim += suf[0].length;
    const u = out[out.length - 1];
    if (u && u.v === a.v && /^\s(?:\p{Lu}\.\s)?(?:(?:d[aeo]s?|D[AEO]S?)\s)?$/u.test(texto.slice(u.fim, t[i].ini))) u.fim = fim;
    else out.push({ ini: t[i].ini, fim, v: a.v });
    i += a.n - 1;
  }
  return out;
}

const TIPOS_DADO = new Set<string>(['TERMO', 'PROCESSO', 'CPF', 'CNPJ', 'RG', 'OAB', 'E-MAIL', 'TELEFONE', 'ENDEREÇO', 'CEP', 'PLACA', 'CONTA', 'REGISTRO', 'NASCIMENTO', 'CÓDIGO']);
const EH_NOME = new Set<TipoMarca>(['RECORRENTE', 'RECORRIDO', 'PARTE', 'ADVOGADO', 'JULGADOR', 'EMPRESA', 'PESSOA']);
export const ehNome = (t: TipoMarca) => EH_NOME.has(t);
const numeroDaMarca = (m: string) => Number(m.match(/(\d+)\]$/)?.[1] ?? 0);
const compacto = (s: string) => norm(s).replace(/[^a-z\d@]/g, '');

/** Resumo curto (cyrb53) de um texto. */
function resumir(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const ORDEM: Record<string, number> = { RECORRENTE: 0, RECORRIDO: 1, PARTE: 2, ADVOGADO: 3, JULGADOR: 4, EMPRESA: 5, PESSOA: 6 };

export function anonimizarPecas(entrada: PecaTexto[], escolhas: Escolhas = { retirar: [], manter: [] }, previo: EntradaMapa[] = []): Anonimizacao {
  // ordem própria: a numeração das marcas não depende da ordem em que a pessoa anexou os arquivos
  const pecas = [...entrada]
    .sort((a, b) => Number(a.id === ID_INSTRUCOES) - Number(b.id === ID_INSTRUCOES) || (a.papel + '\0' + a.nome < b.papel + '\0' + b.nome ? -1 : 1))
    .map((p) => ({ ...p, t: tokens(p.texto), cobertos: [] as Trecho[], fixos: [] as Array<[number, number]> }));

  // palavra que aparece em minúsculas em alguma peça é palavra comum, não nome
  const minusculas = new Set<string>();
  for (const p of pecas) for (const t of p.t) if (t.f === 'm') minusculas.add(t.n);
  const comum = criarComum(minusculas);
  const prenome = (n: string) => PRENOMES.has(n);
  const forte = (n: string) => PRENOMES.has(n) && !VOCABULARIO.has(n);

  // --- 1. Números e identificadores -----------------------------------------------------------------------
  const proprios = new Set<string>();
  for (const p of pecas) {
    numerosCnj(p.nome).forEach((n) => proprios.add(soDigitos(n)));
    // cabeçalho da peça e carimbo do Projudi: número do próprio caso; no corpo, pode ser de outro julgado
    for (const linha of p.texto.slice(0, 1500).split('\n')) if (!/TJ[A-Z]{2}\s?-|paradigma|TJ(?!PR)[A-Z]{2}/.test(linha)) numerosCnj(linha).forEach((n) => proprios.add(soDigitos(n)));
    for (const m of p.texto.matchAll(/PROJUDI[^\n]{0,80}|\b[Aa]utos\s+(?:n[º°.o]*\s*)?[\d.\-]{20,27}/g)) numerosCnj(m[0]).forEach((n) => proprios.add(soDigitos(n)));
  }
  for (const p of pecas) {
    for (const m of p.texto.matchAll(/(?<!\d)\d{7}[-._\s]?\d{2}[-._\s]?\d{4}[-._\s]?\d[-._\s]?\d{2}[-._\s]?\d{4}(?!\d)/g)) {
      const d = soDigitos(m[0]);
      const f = { ini: m.index, fim: m.index + m[0].length };
      if (proprios.has(d)) p.cobertos.push({ ...f, tipo: 'PROCESSO', chave: d });
      else p.fixos.push([f.ini, f.fim]);
    }
    for (const { tipo, re, se } of PADROES) {
      for (const m of p.texto.matchAll(re)) {
        const v = m[1] ?? m[0];
        if (se && !se(soDigitos(v))) continue;
        const ini = m.index + (m[1] ? m[0].lastIndexOf(m[1]) : 0);
        const fim = ini + v.length;
        if (livre(p.cobertos, ini, fim) && !p.fixos.some(([a, b]) => ini < b && fim > a)) p.cobertos.push({ ini, fim, tipo, chave: norm(v).replace(/[^a-z\d@]/g, '') });
      }
    }
  }

  // --- 2. O que fica sempre como está ---------------------------------------------------------------------
  const retirarManual = new Indice<string>();
  escolhas.retirar.forEach((x) => retirarManual.por(palavras(x), x));
  // nomes de ministro lidos nas próprias peças
  const ministros = new Set<string>();
  for (const p of pecas) {
    for (const m of p.texto.matchAll(/(?:\bMin\.|\bMIN\.|\bMinistr[oa]|\bMINISTR[OA])\s+(?:Relatora?\s+|RELATORA?\s+)?((?:\p{Lu}[\p{L}]+\s+(?:d[aeo]s?\s+|D[AEO]S?\s+)?){1,4}\p{Lu}[\p{L}]+)/gu)) {
      const w = palavras(m[1]);
      const corte = w.findIndex((x) => NUNCA.has(x));
      const nome = corte < 0 ? w : w.slice(0, corte);
      if (nome.length >= 2 && nome.length <= 5) ministros.add(nome.join(' '));
    }
  }
  const manter = indiceFixos(escolhas.manter, [...ministros]);
  const fixo = pecas.map((p) => travas(p.t, p.texto, manter, p.cobertos, comum));

  // --- 3. Nomes -------------------------------------------------------------------------------------------
  const entidades: Entidade[] = [];
  const suspeitos = new Map<string, Suspeita>();
  const anotar = (tipo: TipoMarca, p: string[], valor: string, rotulo: boolean) => {
    const n = semLigacao(p);
    // só "Banco" ou só uma palavra comum não identifica ninguém
    if (!n.length || n.every((x) => INICIO_EMPRESA.has(x) || RAMO.has(x)) || (n.length === 1 && comum(n[0]))) return;
    entidades.push({ tipo, p, valor: valor.replace(/\s+/g, ' ').trim(), rotulo });
  };

  pecas.forEach((p, ip) => {
    const { t, texto } = p;
    const travado = fixo[ip];
    const maiuscula = (i: number) => t[i].f === 't' || t[i].f === 'c';
    const cola = (i: number) => {
      if (i === 0) return false;
      const entre = texto.slice(t[i - 1].fim, t[i].ini);
      // ponto só depois de abreviatura; senão, é fim de frase
      return junto(entre) && (!entre.includes('.') || t[i - 1].n.length <= 2);
    };
    /** Depois de quebra de linha, o nome só continua se a linha de cima estiver cheia ou terminar em "da", "dos"… */
    const continua = (i: number) => {
      const entre = texto.slice(t[i - 1].fim, t[i].ini);
      if (!entre.includes('\n')) return true;
      return LIGACAO.has(t[i - 1].n) || t[i - 1].ini - texto.lastIndexOf('\n', t[i - 1].ini) > 60;
    };
    const sufixo = (i: number) => {
      for (const s of SUFIXO_EMPRESA) {
        if (i + s.length <= t.length && s.every((x, k) => t[i + k].n === x && maiuscula(i + k) && (k === 0 || t[i + k].ini - t[i + k - 1].fim <= 2))) {
          // "me" só vale em caixa alta e "s.a." com as duas letras isoladas
          if (s[0] === 'me' && t[i].f !== 'c') continue;
          return s.length;
        }
      }
      return 0;
    };

    /** Lê um nome a partir da palavra i. `solto`: o contexto já garante que é nome (rótulo, título), então aceita uma palavra só. */
    const ler = (i: number, solto: boolean, trava = 1): { fim: number; empresa: boolean } | null => {
      if (!maiuscula(i) || travado[i] >= trava || NUNCA.has(t[i].n) || LIGACAO.has(t[i].n)) return null;
      // empresa: vai até o sufixo societário
      for (let j = i; j < t.length && j < i + 14; j++) {
        if (j > i && !(junto(texto.slice(t[j - 1].fim, t[j].ini)) || /^\s?[,&]\s?$/.test(texto.slice(t[j - 1].fim, t[j].ini))) ) break;
        if (j > i && sufixo(j)) return { fim: j, empresa: true };
        if (j > i && (NUNCA.has(t[j].n) || (t[j].f === 'm' && !LIGACAO.has(t[j].n) && t[j].n !== 'e') || !continua(j) || travado[j] >= trava)) break;
      }
      let j = i;
      const empresa = INICIO_EMPRESA.has(t[i].n);
      let uteis = 0;
      while (j < t.length) {
        if (j > i && (!cola(j) || !continua(j))) break;
        if (travado[j] >= trava) break;
        if (LIGACAO.has(t[j].n) && j > i) {
          j++;
          continue;
        }
        if (!maiuscula(j) || NUNCA.has(t[j].n)) break;
        const n = t[j].n;
        // inicial abreviada no meio do nome: "João P. Souza"
        if (n.length === 1 && j === i) break;
        if (trava < 2 && comum(n) && !SOBRENOMES.has(n) && !(prenome(n) && (t[j].f === 't' || (j + 1 < t.length && cola(j + 1) && maiuscula(j + 1) && !NUNCA.has(t[j + 1].n) && !comum(t[j + 1].n)))) && !(empresa && j <= i + 1)) break;
        uteis++;
        j++;
      }
      while (j > i + 1 && (LIGACAO.has(t[j - 1].n) || t[j - 1].n.length === 1)) j--;
      if (!uteis || (uteis < 2 && !solto)) return null;
      return { fim: j, empresa };
    };
    const valor = (i: number, fim: number) => texto.slice(t[i].ini, t[fim - 1].fim);
    const registrar = (tipo: TipoMarca, i: number, r: { fim: number; empresa: boolean }, rotulo = false) => {
      const n = sufixo(r.fim);
      anotar(tipo, t.slice(i, r.fim).map((x) => x.n), valor(i, r.fim + (r.empresa ? n : 0)), rotulo);
    };

    // 3a. rótulos: "Apelante: Fulano", "Advogado(a): Beltrana (OAB…)"
    let rotulos = 0;
    for (const m of texto.matchAll(ROTULO)) {
      if (++rotulos > 2000) break;
      const doRecurso = /^RECORR/i.test(m[0]);
      const tipo: TipoMarca = m[1] ? (doRecurso ? 'RECORRENTE' : 'PARTE') : m[2] ? (doRecurso ? 'RECORRIDO' : 'PARTE') : m[3] ? 'PARTE' : m[4] ? 'ADVOGADO' : 'JULGADOR';
      const ini = m.index + m[0].length;
      const linha = texto.slice(ini, ini + 500).match(/^[^\n]*(?:\n(?=[^\n:]{2,80}(?:LTDA|S[./]?A)\b)[^\n]*)?/)?.[0] ?? '';
      const outro = linha.search(new RegExp(ROTULO.source, 'iu'));
      const fim = ini + Math.min(outro < 0 ? linha.length : outro, 400);
      // busca binária: as palavras estão em ordem de posição
      let baixo = 0;
      let alto = t.length;
      while (baixo < alto) {
        const meio = (baixo + alto) >> 1;
        if (t[meio].ini < ini) baixo = meio + 1;
        else alto = meio;
      }
      let i = baixo < t.length ? baixo : -1;
      let primeiro = true;
      while (i >= 0 && i < t.length && t[i].ini < fim) {
        const parte = Boolean(m[1] ?? m[2] ?? m[3]);
        if (ANTES_DE_LUGAR.has(t[i].n) || t[i].n === 'uniao') {
          // "Município de Francisco Beltrão": ente público; segue no próximo nome da lista
          const sep = texto.slice(t[i].ini, fim).search(/[;,]|\s[eE]\s/);
          if (sep < 0) break;
          const prox = t[i].ini + sep;
          while (i < t.length && (t[i].ini <= prox || t[i].n === 'e')) i++;
          primeiro = true;
          continue;
        }
        const r = ler(i, primeiro, parte ? 2 : 1);
        if (r) {
          registrar(tipo, i, r, parte);
          i = r.fim + sufixo(r.fim);
          primeiro = /^\s*(?:[;,]|e\s)/.test(texto.slice(t[i - 1].fim));
        } else {
          // ente público ou texto corrido: não é a lista de nomes
          if (maiuscula(i) && !TITULOS.some(([s]) => s.has(t[i].n))) primeiro = false;
          if (t[i].f === 'm' && t[i].n !== 'e' && !LIGACAO.has(t[i].n)) break;
          i++;
        }
      }
    }

    // 3b. texto corrido
    for (let i = 0; i < t.length; i++) {
      if (!maiuscula(i) || travado[i]) continue;
      const antes = i > 0 ? t[i - 1] : null;
      const entre = antes ? texto.slice(antes.fim, t[i].ini) : '';
      const colado = antes && (/^[ :]{1,3}$/.test(entre) || (/^(?:\((?:a|o|as|os)\))?[.ªº]{0,2} ?$/i.test(entre) && antes.n.length <= 3));
      const titulo = colado ? TITULOS.find(([s]) => s.has(antes.n) && (antes.f !== 'm' || !['re', 'rel', 'des'].includes(antes.n))) : undefined;
      const lugar = i > 1 && LIGACAO.has(t[i - 1].n) ? ANTES_DE_LUGAR.has(t[i - 2].n) : Boolean(colado && ANTES_DE_LUGAR.has(antes.n));
      if (lugar) {
        // "Comarca de Cândido de Abreu": passa por cima do nome do lugar
        while (i + 1 < t.length && cola(i + 1) && (maiuscula(i + 1) || (LIGACAO.has(t[i + 1].n) && i + 2 < t.length && maiuscula(i + 2))) && !NUNCA.has(t[i + 1].n)) i++;
        continue;
      }
      if (NUNCA.has(t[i].n)) continue;
      const r = ler(i, Boolean(titulo) && t[i].n.length > 2 && !comum(t[i].n));
      if (!r) continue;
      const ps = t.slice(i, r.fim).filter((x) => !LIGACAO.has(x.n));
      const depois = texto.slice(t[r.fim - 1].fim, t[r.fim - 1].fim + 60);
      const temSufixo = r.empresa && sufixo(r.fim) > 0;
      const novas = ps.filter((x) => !comum(x.n));
      const temPrenome = ps.some((x) => forte(x.n)) || (prenome(ps[0].n) && ps.length > 1 && novas.length > 0);
      const qualificado = /^[\s,(\-–]*(?:OAB|(?:brasileir|casad|solteir|divorciad|viúv|aposentad|inscrit|portador|pessoa\s+jurídica|já\s+qualificad|qualificad)[oa]?)/i.test(depois);
      const oab = /^[\s,(\-–:]*(?:OAB|\n\s*OAB)/.test(depois);
      const assinatura = /(?:assinad[oa][^\n]{0,40}\spor|assinado\s+eletronicamente\s+por)\s*:?\s*$/i.test(texto.slice(Math.max(0, t[i].ini - 70), t[i].ini));
      const parte = /(?:interpost[oa]\s+por|ajuizad[oa]\s+por|propost[oa]\s+por|movid[oa]\s+por|em\s+face\s+d[eoa]s?|em\s+desfavor\s+d[eoa]s?|promovid[oa]\s+por|em\s+que\s+(?:é|são)\s+\p{L}+)\s*$/iu.test(texto.slice(Math.max(0, t[i].ini - 40), t[i].ini));
      const tipo: TipoMarca = temSufixo || r.empresa ? 'EMPRESA' : oab ? 'ADVOGADO' : titulo ? titulo[1] : parte ? 'PARTE' : 'PESSOA';
      const certo =
        (temSufixo && (novas.length > 0 || !['limitada', 'me', 'cia'].includes(t[r.fim].n))) ||
        (r.empresa && novas.length > 0 && ps.length > 1) ||
        (Boolean(titulo) && novas.length > 0) ||
        ((qualificado || oab || assinatura || parte) && novas.length > 0) ||
        (temPrenome && ps.length > 1);
      if (certo) registrar(parte && r.empresa ? 'PARTE' : tipo, i, r);
      else if (novas.length > 1 && (ps.every((x) => x.f === 't') || ps.some((x) => SOBRENOMES.has(x.n)))) {
        const termo = valor(i, r.fim).replace(/\s+/g, ' ');
        const s = suspeitos.get(norm(termo));
        if (s) s.vezes++;
        else suspeitos.set(norm(termo), { termo, vezes: 1, contexto: texto.slice(Math.max(0, t[i].ini - 60), t[r.fim - 1].fim + 60).replace(/\s+/g, ' ').trim() });
      }
      i = r.fim - 1 + (temSufixo ? sufixo(r.fim) : 0);
    }
  });

  // --- 4. Reúne as formas do mesmo nome -------------------------------------------------------------------
  const grupos: Array<{ tipo: TipoMarca; valor: string; formas: string[][]; nucleo: string[]; rotulo: boolean }> = [];
  // "Genivaldo K. de Souza" é "Genivaldo Krzyzanowski de Souza": a inicial tem de bater com alguma palavra do nome
  const mesmoNome = (n: string[], x: string[]) => {
    const inteiras = n.filter((w) => w.length > 1);
    return inteiras.length > 1 && contido(inteiras, x) && n.every((w) => w.length > 1 || x.some((y) => y.startsWith(w)));
  };
  for (const e of [...entidades].sort((a, b) => b.p.length - a.p.length)) {
    const nucleo = semLigacao(e.p);
    if (!nucleo.length) continue;
    const g = grupos.find((x) => (nucleo.length > 1 ? mesmoNome(nucleo, x.nucleo) : x.nucleo.includes(nucleo[0]) && !SOBRENOMES.has(nucleo[0])));
    if (!g) grupos.push({ tipo: e.tipo, valor: e.valor, formas: [e.p], nucleo, rotulo: e.rotulo });
    else {
      if ((ORDEM[e.tipo] ?? 9) < (ORDEM[g.tipo] ?? 9)) g.tipo = e.tipo;
      g.formas.push(e.p);
      // mesmo nome em caixa alta e em caixa mista: fica a grafia comum, que serve ao texto da minuta
      if (e.p.length === g.formas[0].length && g.valor === g.valor.toUpperCase() && e.valor !== e.valor.toUpperCase()) g.valor = e.valor;
      g.rotulo ||= e.rotulo;
    }
  }

  // formas de cada nome; "^": só com inicial maiúscula
  const formas = grupos.map((g) => {
    const out = new Set(g.formas.map((f) => (f.length === 1 ? '^' : '') + f.join(' ')));
    const n = g.nucleo;
    if (n.length < 2) return [...out];
    const proprio = n.filter((w) => !INICIO_EMPRESA.has(w) && !RAMO.has(w));
    if (!INICIO_EMPRESA.has(n[0]) && g.tipo !== 'EMPRESA') out.add(`${n[0]} ${n[n.length - 1]}`);
    if (proprio.length > 1 && proprio.length < n.length) out.add('^' + proprio.join(' '));
    // uma palavra só do nome: vale se não for palavra comum
    for (const w of n) if (w.length > 3 && !comum(w) && !NUNCA.has(w) && !INICIO_EMPRESA.has(w) && !['filho', 'neto', 'junior', 'sobrinho', 'segundo'].includes(w)) out.add('^' + w);
    return [...out];
  });
  const nomes = indiceNomes(formas);

  // --- 5. Troca em todas as peças -------------------------------------------------------------------------
  const resolvidos = new Set<string>();
  pecas.forEach((p, ip) => {
    const { t, texto } = p;
    for (let i = 0; i < t.length; i++) {
      const manual = retirarManual.achar(t, i, texto);
      if (manual) {
        const f = { ini: t[i].ini, fim: t[i + manual.n - 1].fim };
        if (livre(p.cobertos, f.ini, f.fim)) p.cobertos.push({ ...f, tipo: 'TERMO', chave: `termo:${norm(manual.v)}` });
        i += manual.n - 1;
        continue;
      }
    }
    // a escolha da pessoa vem antes dos nomes achados
    const f = fixo[ip];
    t.forEach((x, i) => {
      if (!livre(p.cobertos, x.ini, x.fim)) f[i] = 2;
    });
    for (const a of acharNomes(t, texto, f, nomes, (i) => grupos[i].rotulo)) p.cobertos.push({ ini: a.ini, fim: a.fim, tipo: grupos[a.v].tipo, chave: `nome:${a.v}` });
    p.cobertos.sort((a, b) => a.ini - b.ini);
    // dúvida que a troca (ou a escolha da pessoa) já resolveu
    const trocados = p.cobertos.map((c) => norm(texto.slice(c.ini, c.fim)).replace(/\s+/g, ' '));
    for (const s of suspeitos.keys()) if (trocados.some((x) => x.includes(s))) resolvidos.add(s);
  });

  // --- 6. Numera e monta ----------------------------------------------------------------------------------
  const marcas = new Map<string, EntradaMapa>();
  const contagem = new Map<TipoMarca, number>();
  for (const e of previo) contagem.set(e.tipo, Math.max(contagem.get(e.tipo) ?? 0, numeroDaMarca(e.marca)));
  /** Dado já conhecido do exame mantém a marca que tinha. */
  const conhecido = (tipo: TipoMarca, valor: string, fs?: string[]) =>
    previo.find((e) => !usadas.has(e.marca) && (fs ? EH_NOME.has(e.tipo) && (compacto(e.valor) === compacto(valor) || fs.some((x) => !x.startsWith('^') && e.formas?.includes(x))) : e.tipo === tipo && compacto(e.valor) === compacto(valor)));
  const usadas = new Set<string>();
  const saida = pecas.map((p) => {
    let texto = '';
    let fim = 0;
    const trocas: Troca[] = [];
    for (const c of p.cobertos) {
      let m = marcas.get(c.tipo + c.chave);
      if (!m) {
        const g = c.chave.startsWith('nome:') ? Number(c.chave.slice(5)) : -1;
        const valor = (grupos[g]?.valor ?? p.texto.slice(c.ini, c.fim)).replace(/\s+/g, ' ').trim();
        const antes = conhecido(c.tipo, valor, formas[g]);
        if (antes) {
          usadas.add(antes.marca);
          m = { ...antes, digitado: undefined, vezes: 0, ...(g >= 0 ? { formas: [...new Set([...(antes.formas ?? []), ...formas[g]])], rotulo: antes.rotulo || grupos[g].rotulo } : {}) };
        } else {
          const n = (contagem.get(c.tipo) ?? 0) + 1;
          contagem.set(c.tipo, n);
          m = { marca: `[${c.tipo} ${n}]`, tipo: c.tipo, valor, vezes: 0, ...(g >= 0 ? { formas: formas[g], rotulo: grupos[g].rotulo } : {}) };
        }
        marcas.set(c.tipo + c.chave, m);
      }
      m.vezes++;
      texto += p.texto.slice(fim, c.ini);
      trocas.push({ ini: texto.length, fim: texto.length + m.marca.length, marca: m.marca });
      texto += m.marca;
      fim = c.fim;
    }
    return { id: p.id, texto: texto + p.texto.slice(fim), trocas };
  });
  const porId = new Map(saida.map((s) => [s.id, s]));
  return {
    pecas: entrada.map((e) => porId.get(e.id)!),
    // o que só estava no mapa anterior continua valendo para os textos já gravados
    mapa: [...marcas.values(), ...previo.filter((e) => !usadas.has(e.marca)).map((e) => ({ ...e, vezes: 0 }))],
    fixos: [...new Set([...escolhas.manter, ...ministros])],
    // termo retirado à mão fica fora: quem refaz as marcas em outro computador não conhece essa escolha
    resumo: resumir(saida.filter((x) => x.id !== ID_INSTRUCOES).map((x) => x.trocas.map((c) => c.marca).filter((c) => !c.startsWith('[TERMO')).join('')).join('|')),
    suspeitas: [...suspeitos].filter(([k]) => !resolvidos.has(k)).map(([, s]) => s),
  };
}

// --- Troca e volta nos demais textos do exame (instruções, questões, respostas, registro) ------------------

const MARCA = /\[\s*([\p{Lu}-]+)\s+(\d+)(?:\.(\d+))?\s*\]/giu;
const chaveMarca = (tipo: string, n: string | number) => `${norm(tipo)} ${Number(n)}`;

/**
 * Troca pelas marcas os dados conhecidos do exame. Com `gravar`, a grafia diferente da principal ganha um número próprio
 * ("[RECORRENTE 1.1]"), guardado no mapa, para o texto da pessoa voltar exatamente como ela escreveu.
 */
export function criarMascara({ entradas, fixos }: MapaTroca, gravar = false): (texto: string) => string {
  const nomes = entradas.filter((e) => e.formas?.length);
  const indice = indiceNomes(nomes.map((e) => e.formas!));
  const manter = indiceFixos([], fixos);
  const comum = criarComum(new Set());
  const outros = entradas
    .filter((e) => !e.formas?.length && e.valor.length > 2)
    .sort((a, b) => b.valor.length - a.valor.length)
    .map((e) => ({ e, re: new RegExp(`(?<![\\p{L}\\d])${e.valor.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\d])`, 'giu') }));
  const marcaDe = (e: EntradaMapa, original: string) => {
    if (!gravar || original === e.valor) return e.marca;
    e.variantes ??= [];
    let k = e.variantes.indexOf(original);
    if (k < 0) k = e.variantes.push(original) - 1;
    return e.marca.replace(']', `.${k + 1}]`);
  };
  return (texto) => {
    if (!texto || !/\p{L}|\d/u.test(texto)) return texto;
    const trechos: Array<Trecho & { e: EntradaMapa }> = [];
    const cobertos: Trecho[] = [...texto.matchAll(MARCA)].map((m) => ({ ini: m.index, fim: m.index + m[0].length, chave: '', tipo: 'TERMO' }));
    for (const { e, re } of outros) {
      for (const m of texto.matchAll(re)) {
        const x = { ini: m.index, fim: m.index + m[0].length, chave: '', tipo: e.tipo, e };
        if (!livre(cobertos, x.ini, x.fim)) continue;
        cobertos.push(x);
        trechos.push(x);
      }
    }
    const t = tokens(texto);
    for (const a of acharNomes(t, texto, travas(t, texto, manter, cobertos, comum), indice, (i) => Boolean(nomes[i].rotulo))) trechos.push({ ...a, chave: '', tipo: nomes[a.v].tipo, e: nomes[a.v] });
    if (!trechos.length) return texto;
    trechos.sort((a, b) => a.ini - b.ini);
    let out = '';
    let fim = 0;
    for (const x of trechos) {
      out += texto.slice(fim, x.ini) + marcaDe(x.e, texto.slice(x.ini, x.fim));
      fim = x.fim;
    }
    return out + texto.slice(fim);
  };
}

/** Devolve os dados reais no lugar das marcas. Marca desconhecida fica como está. */
export function criarVolta(entradas: EntradaMapa[]): (texto: string) => string {
  const por = new Map(entradas.map((e) => [chaveMarca(e.tipo, numeroDaMarca(e.marca)), e]));
  return (texto) =>
    texto.replace(MARCA, (m, tipo: string, n: string, k?: string) => {
      const e = por.get(chaveMarca(tipo, n));
      return e ? ((k && e.variantes?.[Number(k) - 1]) || e.valor) : m;
    });
}

/**
 * Marcas de um registro sem nome neste mapa (exame feito em outro computador). Entram no mapa valendo por si mesmas, para
 * que um novo envio não dê o mesmo número a outra pessoa.
 */
export function comMarcasDoRegistro(registro: unknown, entradas: EntradaMapa[]): EntradaMapa[] {
  const conhecidas = new Set(entradas.map((e) => e.marca));
  const novas = new Map<string, EntradaMapa>();
  for (const [, tipo, n] of JSON.stringify(registro).matchAll(/\[([\p{Lu}-]+) (\d+)(?:\.\d+)?\]/gu)) {
    const marca = `[${tipo} ${n}]`;
    if (!conhecidas.has(marca) && (EH_NOME.has(tipo as TipoMarca) || TIPOS_DADO.has(tipo))) novas.set(marca, { marca, tipo: tipo as TipoMarca, valor: marca, vezes: 0 });
  }
  return [...entradas, ...novas.values()];
}

export const temMarca = (texto: string) => texto.search(MARCA) >= 0;

/** Aplica `fn` a todos os textos de um valor JSON, menos nas chaves de `fora`. */
export function nosTextos<T>(v: T, fn: (s: string) => string, fora: ReadonlySet<string> = new Set()): T {
  if (typeof v === 'string') return fn(v) as T;
  if (Array.isArray(v)) return v.map((x) => nosTextos(x, fn, fora)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fora.has(k) ? x : nosTextos(x, fn, fora)])) as T;
  return v;
}

/** Junta ao mapa os nomes que só aparecem na resposta da IA (peça enviada como imagem, sem texto para trocar). */
export function ampliarMapa(m: MapaTroca, resposta: { recorrente?: string; recorrido?: string; textos: string[] }, manter: string[]): MapaTroca {
  const texto = [resposta.recorrente ? `RECORRENTE: ${resposta.recorrente}` : '', resposta.recorrido ? `RECORRIDO: ${resposta.recorrido}` : '', '', ...resposta.textos].join('\n');
  const r = anonimizarPecas([{ id: 'resposta', nome: '', papel: '', texto }], { retirar: [], manter }, m.entradas);
  return { entradas: r.mapa, fixos: [...new Set([...m.fixos, ...r.fixos])] };
}

/** Registro do exame: o que não passa pela troca. O número do processo identifica o registro; as bases do STJ são públicas. */
const FORA_DA_TROCA = new Set(['autos', 'meta', 'log', 'aguardando', 'aprovacao', 'conferidos', 'motor', 'temasBase', 'acordaosStj', 'pesquisaStj', 'citados', 'trechosNaoAchados', 'origens', 'anonimizacao', 'informados', 'numero', 'tipo']);

type ComPartes = { dados: { recorrente: string; recorrido: string } };

/** O registro com marcas, para o servidor, e o mapa com os nomes digitados nos campos Recorrente e Recorrido. */
export function mascararRegistro<T extends ComPartes>(r: T, mapa: MapaTroca): { registro: T; entradas: EntradaMapa[] } {
  const entradas = mapa.entradas.filter((e) => !e.digitado).map((e) => ({ ...e, variantes: e.variantes && [...e.variantes] }));
  const semNovos = criarMascara({ entradas, fixos: mapa.fixos });
  for (const [campo, tipo] of [['recorrente', 'RECORRENTE'], ['recorrido', 'RECORRIDO']] as const) {
    for (const parte of semNovos(r.dados[campo]).split(/[;\n]/)) {
      if (temMarca(parte) || !/\p{L}{2}/u.test(parte)) continue;
      // quem diz se é nome ou ente público é o próprio motor
      for (const e of anonimizarPecas([{ id: 'x', nome: '', papel: '', texto: `${tipo}: ${parte.trim()}` }]).mapa) {
        if (!EH_NOME.has(e.tipo)) continue;
        let n = 1;
        // marca ainda sem nome neste navegador (valor igual à marca) é a que a pessoa está preenchendo
        while (entradas.some((x) => x.marca === `[${tipo} ${n}]` && x.valor !== x.marca)) n++;
        const vazia = entradas.findIndex((x) => x.marca === `[${tipo} ${n}]`);
        entradas.splice(vazia < 0 ? entradas.length : vazia, vazia < 0 ? 0 : 1, { ...e, tipo, marca: `[${tipo} ${n}]`, vezes: 0, digitado: true, variantes: mapa.entradas.find((x) => x.digitado && x.marca === `[${tipo} ${n}]`)?.variantes?.slice() });
      }
    }
  }
  return { registro: nosTextos(r, criarMascara({ entradas, fixos: mapa.fixos }, true), FORA_DA_TROCA), entradas };
}

/** O registro com os dados reais, para a tela. */
export const restaurarRegistro = <T>(r: T, entradas: EntradaMapa[]): T => nosTextos(r, criarVolta(entradas), FORA_DA_TROCA);

// --- Travas ------------------------------------------------------------------------------------------------

/** Identificadores que não podem sair num envio anonimizado, por tipo. */
const PROIBIDOS = new Set<TipoMarca>(['CPF', 'CNPJ', 'OAB', 'E-MAIL']);
export function identificadores(texto: string): Partial<Record<TipoMarca, number>> {
  const out: Partial<Record<TipoMarca, number>> = {};
  for (const { tipo, re, se } of PADROES) {
    if (!PROIBIDOS.has(tipo)) continue;
    // sem pontuação, só conta o que tem dígito verificador válido
    const n = [...texto.matchAll(re)].filter((m) => !se || se(soDigitos(m[1] ?? m[0]))).length;
    if (n) out[tipo] = (out[tipo] ?? 0) + n;
  }
  return out;
}

/** O que ainda restou de dado conhecido num texto pronto para envio: nome completo (3 palavras ou mais) e identificadores. */
export function restos(texto: string, mapa: MapaTroca): string[] {
  const corrido = ` ${tokens(texto).map((t) => t.n).join(' ')} `;
  const nomes = mapa.entradas.filter((e) => e.formas && semLigacao(palavras(e.valor)).length >= 3 && corrido.includes(` ${palavras(e.valor).join(' ')} `)).map((e) => e.valor);
  return [...nomes, ...Object.keys(identificadores(texto))];
}
