import { describe, expect, it } from 'vitest';
import { custoPrevistoLote } from '../shared/custos';
import { extensaoAceita, montarProcessos, numerosCnj, organizarPasta, papelPeloTexto, SEM_PROCESSO, type PecaLida } from '../shared/lotePasta';

/** Número com dígito verificador correto. */
const cnj = (seq: number) => {
  const s = String(seq).padStart(7, '0');
  const dv = String(98n - (BigInt(`${s}20228160014`) * 100n) % 97n).padStart(2, '0');
  return `${s}-${dv}.2022.8.16.0014`;
};
const [A, B] = [cnj(4521), cnj(777)];
let n = 0;
const peca = (caminho: string, texto = 'Texto qualquer.', extra: Partial<PecaLida> = {}): PecaLida => {
  const p = caminho.split('/');
  return { id: String(n++), pastas: p.slice(0, -1), nome: p.at(-1)!, tamanho: 1000, modo: 'texto', texto, ...extra };
};
const acordao = (num: string) => `Apelação Cível nº ${num}. Vistos, relatados e discutidos estes autos, ACORDAM os Desembargadores.`;
const resp = (num: string) => `Excelentíssimo Desembargador 1º Vice-Presidente. Autos ${num}. Fulano vem interpor RECURSO ESPECIAL.`;

describe('lote por pasta', () => {
  it('reconhece números de processo e arquivos aceitos', () => {
    expect(numerosCnj(`x ${A} y ${B}`)).toEqual([A, B]);
    expect(numerosCnj(A.replace(/\D/g, '')).concat(numerosCnj(A.replace(/[-.]/g, '_')))).toEqual([A, A]);
    expect(numerosCnj('0004521-00.2022.8.16.0014', true)).toEqual([]);
    expect(['a.pdf', 'b.MD', '.x.md', '~$c.pdf', 'd.docx'].map(extensaoAceita)).toEqual([true, true, false, false, false]);
  });

  it('subpasta por processo: tudo pronto', () => {
    const [p, ...resto] = montarProcessos(organizarPasta([peca(`raiz/${A} Fulano/acordao.pdf`, acordao(A)), peca(`raiz/${A} Fulano/resp.md`), peca(`raiz/${A} Fulano/anexos/contrarrazoes.pdf`)]));
    expect(resto).toEqual([]);
    expect(p).toMatchObject({ numero: A, pasta: `${A} Fulano`, impedimentos: [], avisos: [], duvida: false });
    expect(p.itens.map((i) => i.papel)).toEqual(['acordao', 'recurso_especial', 'contrarrazoes']);
  });

  it('o número vem da pasta, do nome do arquivo ou da pessoa, nunca do texto das peças', () => {
    const itens = organizarPasta([
      peca('raiz/Fulano/1.pdf', acordao(A)),
      peca('raiz/Fulano/2.pdf', resp(A)),
      peca(`raiz/${B}_acordao.pdf`, acordao(B)),
      peca('raiz/peticao.pdf', resp(B)),
      peca('raiz/avulso.pdf'),
    ]);
    expect(itens.at(-1)!.grupo).toBe(SEM_PROCESSO);
    const falta = 'O nome da pasta não traz o número do recurso: informe-o.';
    const resumo = (ps: ReturnType<typeof montarProcessos>) => ps.map((p) => [p.numero, p.pedeNumero, p.impedimentos]);
    expect(resumo(montarProcessos(itens))).toEqual([[B, false, []], ['', true, [falta]]]);
    expect(resumo(montarProcessos(itens, new Set(), { 'pasta:raiz/Fulano': A }))).toEqual([[B, false, []], [A, true, []]]);
    const errado = A.replace(/-\d\d/, '-00');
    expect(montarProcessos(organizarPasta([peca(`r/${errado}/acordao.pdf`, acordao(A)), peca(`r/${errado}/resp.pdf`)]))[0]).toMatchObject({ numero: errado, pedeNumero: true, impedimentos: [expect.stringMatching(/dígito verificador/)] });
  });

  it('pasta do recurso com peças e subpasta do processo principal: vale o número da pasta do recurso', () => {
    const ps = montarProcessos(organizarPasta([peca(`r/REsp ${A}/Apelação ${B}/acordao ${B}.pdf`, acordao(B)), peca(`r/REsp ${A}/resp.pdf`, resp(B))]));
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ numero: A, impedimentos: [], avisos: ['Sem contrarrazões.'], duvida: false });
    // um processo só: a própria pasta escolhida
    expect(montarProcessos(organizarPasta([peca(`${A}/acordao.pdf`, acordao(B)), peca(`${A}/resp.pdf`)]))[0].numero).toBe(A);
  });

  it('subpasta com arquivos de números diferentes é separada por número', () => {
    expect(montarProcessos(organizarPasta([peca(`raiz/semana/${A} acordao.pdf`), peca(`raiz/semana/${B} acordao.pdf`)]))).toHaveLength(2);
  });

  it('aponta peça faltando, dois recursos, número divergente, repetido e já registrado', () => {
    const d = (...ps: PecaLida[]) => montarProcessos(organizarPasta(ps), new Set([B.replace(/\D/g, '')]));
    expect(d(peca(`r/${A}/acordao.pdf`))[0].impedimentos).toEqual(['Falta o recurso especial.']);
    const dois = d(peca(`r/${A}/acordao.pdf`, acordao(B)), peca(`r/${A}/resp1.pdf`, resp(A)), peca(`r/${A}/resp 2.pdf`, resp(A)))[0];
    expect(dois).toMatchObject({ impedimentos: [], duvida: true });
    expect(dois.avisos.join(' ')).toMatch(/2 arquivos de recurso especial/);
    expect(dois.numero).toBe(A);
    expect(d(peca(`r/${B}/acordao.pdf`), peca(`r/${B}/resp.pdf`))[0].avisos[0]).toBe('Já existe registro deste processo.');
    expect(d(peca(`r/${A} a/acordao.pdf`), peca(`r/${A} b/acordao.pdf`)).every((p) => p.duvida && /mesmo número/.test(p.avisos[0]))).toBe(true);
  });

  it('não envia preparo, extraordinário nem o PDF que também existe em .md', () => {
    const itens = organizarPasta([peca(`r/${A}/guia.pdf`), peca(`r/${A}/recurso extraordinario.pdf`), peca(`r/${A}/acordao.pdf`), peca(`r/${A}/Acordao.md`)]);
    expect(itens.map((i) => i.papel)).toEqual(['nao_enviar', 'nao_enviar', 'nao_enviar', 'acordao']);
  });

  it('arquivo com erro só impede se for enviado; escaneado conta por página', () => {
    const base = [peca(`r/${A}/acordao.pdf`), peca(`r/${A}/resp.pdf`, '', { modo: 'pdf', paginas: 10 }), peca(`r/${A}/outro.md`, '', { erro: 'o arquivo está vazio.' })];
    const itens = organizarPasta(base);
    expect(montarProcessos(itens)[0].impedimentos).toEqual(['outro.md: o arquivo está vazio.']);
    const p = montarProcessos(itens.map((i) => (i.erro ? { ...i, papel: 'nao_enviar' as const } : i)))[0];
    expect(p.impedimentos).toEqual([]);
    expect(p.tokens).toBeGreaterThan(16_000);
  });

  it('tipo pelo texto', () => {
    expect(papelPeloTexto(resp(A))).toBe('recurso_especial');
    expect(papelPeloTexto('CONTRARRAZÕES ao recurso especial')).toBe('contrarrazoes');
    expect(papelPeloTexto(`${acordao(A)} Rejeito os embargos de declaração.`)).toBe('acordao_embargos');
    expect(papelPeloTexto('Procuração')).toBeNull();
  });

  it('custo previsto: três pedidos a metade do preço; sem preço, null', () => {
    const m = 'claude-opus-5-6';
    expect(custoPrevistoLote(92_000, { dados: m, triagem: m, requisitos: m })).toBeCloseTo(3 * 0.5 * (0.1 * 4 + 0.005 * 20), 5);
    expect(custoPrevistoLote(1, { dados: m, triagem: undefined, requisitos: m })).toBeNull();
  });
});
