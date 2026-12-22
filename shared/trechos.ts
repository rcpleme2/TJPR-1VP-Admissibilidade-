/**
 * Conferência dos trechos que a IA diz ter copiado das peças. É só um aviso: nada é descartado nem muda de valor.
 *
 * O texto extraído de PDF tem quebras, hífens e espaços fora do lugar. Por isso a comparação ignora tudo o que não é letra
 * ou número e mede quanto do trecho aparece nas peças, em pedaços curtos, em vez de exigir a cópia exata.
 */
import type { ResultadoAssistente } from './assistente';

const TAMANHO = 14;
const PASSO = 5;
/** Parcela mínima dos pedaços encontrados. Uma paráfrase fica bem abaixo; uma cópia com cortes ou falhas de leitura, acima. */
const MINIMO = 0.5;

export const soLetras = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** O trecho está nas peças? null = curto demais para dizer. `pecas` já normalizadas por soLetras. */
export function trechoAchado(trecho: string, pecas: string[]): boolean | null {
  const t = soLetras(trecho);
  if (t.length < 30) return null;
  let total = 0;
  let achados = 0;
  for (let i = 0; i + TAMANHO <= t.length; i += PASSO) {
    total++;
    const p = t.slice(i, i + TAMANHO);
    if (pecas.some((x) => x.includes(p))) achados++;
  }
  return achados / total >= MINIMO;
}

/** Todos os trechos do exame, por chave: "dados.decisao", "q1.argumento", "q1.fatos", "q1.fatosRecurso", "v1.fatos" (verificador). */
export function trechosDoExame(r: Pick<ResultadoAssistente, 'ia' | 'verificacao'>): Array<[string, string]> {
  const out: Array<[string, string]> = [['dados.decisao', r.ia.dados.decisaoTrecho]];
  const campos = (numero: string, x: Record<string, string>) => {
    for (const [k, v] of Object.entries(x)) if (k.endsWith('Trecho')) out.push([`q${numero}.${k.slice(0, -'Trecho'.length)}`, v]);
  };
  for (const q of r.ia.questoes) campos(q.numero, q);
  for (const x of r.ia.requisitos ?? []) campos(x.numero, x);
  for (const i of r.verificacao?.itens ?? []) out.push([`v${i.numero}.${i.conclusao}`, i.trecho]);
  return out.filter(([, v]) => v?.trim());
}

/** Chaves dos trechos que não aparecem nas peças. */
export function trechosNaoAchados(r: Pick<ResultadoAssistente, 'ia' | 'verificacao'>, textos: string[]): string[] {
  const pecas = textos.map(soLetras);
  return trechosDoExame(r)
    .filter(([, v]) => trechoAchado(v, pecas) === false)
    .map(([k]) => k);
}
