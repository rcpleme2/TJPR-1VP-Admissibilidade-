/** Prepara as peças de um exame para saírem do navegador sem os dados das pessoas. Cálculo local; nada é enviado daqui. */
import { ampliarMapa, anonimizarPecas, criarMascara, criarVolta, ID_INSTRUCOES, nosTextos, restos, type Anonimizacao, type Escolhas, type MapaTroca } from '../../shared/anonimizacao';
import { ROTULO_TIPO } from '../../shared/assistente';
import type { UploadedFileItem } from '../types/admissibility';

/** Mapa de um exame: marcas ↔ dados reais. Fica só neste navegador (src/lib/mapaNomes). */
export interface MapaExame extends MapaTroca {
  escolhas: Escolhas;
  /** Peças que a pessoa aceitou enviar como imagem, sem anonimização. */
  escaneados: string[];
  resumo: string;
}
export const SEM_ESCOLHAS: Escolhas = { retirar: [], manter: [] };
export const mapaVazio = (): MapaExame => ({ entradas: [], fixos: [], escolhas: SEM_ESCOLHAS, escaneados: [], resumo: '' });

export interface EnvioAnonimo {
  mapa: MapaExame;
  /** As peças com nome neutro e texto com marcas. */
  files: UploadedFileItem[];
  instrucoes: string;
  /** Nome neutro → nome real do arquivo. */
  arquivos: Record<string, string>;
}

export const enviadaComoImagem = (f: UploadedFileItem) => f.modo === 'pdf' && Boolean(f.arquivo);

export const analisarPecas = (files: UploadedFileItem[], instrucoes: string, escolhas: Escolhas, antes?: MapaTroca | null): Anonimizacao =>
  anonimizarPecas(
    [
      ...files.filter((f) => !enviadaComoImagem(f)).map((f) => ({ id: f.id, nome: f.name, papel: f.role, texto: f.textPreview ?? '' })),
      ...(instrucoes.trim() ? [{ id: ID_INSTRUCOES, nome: '', papel: '', texto: instrucoes }] : []),
    ],
    escolhas,
    antes?.entradas,
  );

export function montarEnvio(files: UploadedFileItem[], instrucoes: string, escolhas: Escolhas, antes?: MapaExame | null): { envio: EnvioAnonimo; suspeitas: Anonimizacao['suspeitas'] } {
  const a = analisarPecas(files, instrucoes, escolhas, antes);
  const textos = new Map(a.pecas.map((p) => [p.id, p.texto]));
  const vezes: Record<string, number> = {};
  const arquivos: Record<string, string> = {};
  const neutros = files.map((f) => {
    const rotulo = f.role === 'outro' ? 'Outro documento' : (ROTULO_TIPO[f.role] ?? 'Documento');
    vezes[rotulo] = (vezes[rotulo] ?? 0) + 1;
    const name = `${rotulo} ${vezes[rotulo]}`;
    arquivos[name] = f.name;
    return { ...f, name, textPreview: textos.get(f.id) ?? (enviadaComoImagem(f) ? undefined : '') };
  });
  return {
    envio: {
      mapa: {
        entradas: a.mapa,
        fixos: [...new Set([...(antes?.fixos ?? []), ...a.fixos])],
        escolhas,
        escaneados: files.filter(enviadaComoImagem).map((f) => f.name),
        resumo: antes?.resumo || a.resumo,
      },
      files: neutros,
      instrucoes: textos.get(ID_INSTRUCOES) ?? '',
      arquivos,
    },
    suspeitas: a.suspeitas.filter((s) => !escolhas.manter.includes(s.termo) && !escolhas.retirar.includes(s.termo)),
  };
}

/** Questões e respostas reenviadas à IA: a tela tem os dados reais. */
export const mascararValor = <T>(v: T, mapa: MapaTroca): T => nosTextos(v, criarMascara(mapa));

/** Última conferência do corpo pronto: se algo conhecido restou, o envio para. */
export function conferirCorpo(corpo: { files: Array<{ name: string; textPreview?: string }>; instrucoes: string; questoes?: unknown; requisitos?: unknown }, mapa: MapaTroca) {
  const texto = [corpo.instrucoes, ...corpo.files.flatMap((f) => [f.name, f.textPreview ?? '']), JSON.stringify([corpo.questoes ?? '', corpo.requisitos ?? ''], null, 1)].join('\n');
  const r = restos(texto, mapa);
  if (r.length)
    throw Object.assign(new Error(`O envio foi interrompido: depois da anonimização, ainda restou no texto ${r.slice(0, 3).join('; ')}. Abra a prévia da anonimização, use "Retirar também" ou corrija o texto da peça, e tente de novo.`), { name: 'ErroAnonimizacao' });
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CAMPOS_ARQUIVO = ['documentosLidos', 'alertaArquivo', 'documento', 'arquivosNaoLidos', 'paginas'];

/** Resposta da IA com os dados e os nomes de arquivo reais. Atualiza o mapa se houve peça sem texto. */
export function restaurarResposta<T>(resp: T, envio: Pick<EnvioAnonimo, 'mapa'> & Partial<EnvioAnonimo>): T {
  const { mapa, arquivos = {} } = envio;
  if (mapa.escaneados.length) {
    const textos: string[] = [];
    nosTextos(resp, (s) => (s.length > 3 && textos.push(s), s), new Set(['log', 'motor', 'temasBase', 'acordaosStj', 'pesquisaStj', 'citados', ...CAMPOS_ARQUIVO]));
    const d = (resp as { dados?: { recorrente?: string; recorrido?: string } }).dados;
    Object.assign(mapa, ampliarMapa(mapa, { recorrente: d?.recorrente, recorrido: d?.recorrido, textos }, mapa.escolhas.manter));
  }
  const volta = criarVolta(mapa.entradas);
  const nomes = Object.keys(arquivos).sort((a, b) => b.length - a.length);
  const re = nomes.length ? new RegExp(`(?:${nomes.map(escapar).join('|')})(?!\\d)(?:\\.pdf)?`, 'gi') : null;
  const minusculo = new Map(nomes.map((n) => [n.toLowerCase(), arquivos[n]]));
  const deArquivo = (s: string) => (re ? s.replace(re, (m) => minusculo.get(m.toLowerCase()) ?? minusculo.get(m.toLowerCase().replace(/\.pdf$/, '')) ?? m) : s);
  const andar = (v: unknown, k = ''): unknown =>
    typeof v === 'string'
      ? CAMPOS_ARQUIVO.includes(k)
        ? deArquivo(volta(v))
        : volta(v)
      : Array.isArray(v)
        ? v.map((x) => andar(x, k))
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([c, x]) => [c, ['log', 'motor', 'temasBase', 'acordaosStj', 'pesquisaStj', 'citados'].includes(c) ? x : andar(x, c)]))
          : v;
  return andar(resp) as T;
}

/** Texto das peças com os nomes na mesma grafia em que voltam da IA, para conferir os trechos citados. */
export function textosCanonicos(files: UploadedFileItem[], mapa: MapaTroca): string[] {
  const m = criarMascara(mapa);
  const volta = criarVolta(mapa.entradas);
  return files.map((f) => volta(m(f.textPreview ?? '')));
}

/** O nome gravado no servidor pode ter marca no lugar do nome da parte. Sem expressão montada com dado gravado. */
export function mesmoArquivo(gravado: string, escolhido: string): boolean {
  if (gravado === escolhido) return true;
  const partes = gravado.toLowerCase().split(/\[[\p{L}-]+ [\d.]+\]/u);
  if (partes.length < 2) return false;
  const nome = escolhido.toLowerCase();
  if (!nome.startsWith(partes[0]!) || !nome.endsWith(partes[partes.length - 1]!)) return false;
  // entre um pedaço fixo e outro há sempre ao menos um caractere (o nome que a marca substituiu)
  let pos = partes[0]!.length;
  for (const p of partes.slice(1, -1)) {
    const k = nome.indexOf(p, pos + 1);
    if (k < 0) return false;
    pos = k + p.length;
  }
  return pos + 1 <= nome.length - partes[partes.length - 1]!.length;
}
