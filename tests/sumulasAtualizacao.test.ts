import { describe, expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { definirSumulasStj, diferencasSumulas, lerSumulasStj, sumulasStj, validarSumulasStj, type SumulaStj } from '../shared/sumulasStj';
import { SUMULAS_STJ } from '../shared/sumulasStjDados';
import { atualizarSumulasStj, configurarSumulasStj } from '../server/sumulasStj';
import { criarStoreMemoria } from '../server/store/memory';

/** Texto como o pdf.js extrai (marcador "l" no cabeçalho). */
const textoPdf = (lista: SumulaStj[]) =>
  lista
    .map(
      (s) =>
        `l SÚMULA ${s.numero}${s.situacao === 'cancelada' ? ' (SÚMULA CANCELADA)' : ''} VEJA MAIS\n${s.enunciado}\n(${s.orgao || 'SEGUNDA SEÇÃO'}, julgado em ${s.julgamento || '1/1/2000'}, DJe 2/1/2000)`,
    )
    .join('\nscon.stj.jus.br/SCON/sumstj/ 12\n\f');

describe('leitura e validação das súmulas', () => {
  it('lê o texto no formato do pdf.js', () => {
    const l = lerSumulasStj(textoPdf(SUMULAS_STJ.slice(0, 3)));
    expect(l.map((x) => x.numero)).toEqual([1, 2, 3]);
    expect(l[0].enunciado).toBe(SUMULAS_STJ[0].enunciado);
  });

  it('recusa base truncada ou com lacunas', () => {
    expect(validarSumulasStj(SUMULAS_STJ.slice(0, 100))).toMatch(/só 100/);
    expect(validarSumulasStj(SUMULAS_STJ.filter((x) => x.numero !== 300))).toMatch(/faltam enunciados.*300/);
    expect(validarSumulasStj(SUMULAS_STJ)).toBeNull();
  });

  it('aponta novas, canceladas e alteradas', () => {
    const depois = SUMULAS_STJ.map((x) =>
      x.numero === 7 ? { ...x, situacao: 'cancelada' as const } : x.numero === 83 ? { ...x, enunciado: `${x.enunciado} (alterado)` } : x,
    );
    depois.push({ numero: SUMULAS_STJ.length + 1, situacao: 'vigente', enunciado: 'Nova.', orgao: 'CORTE ESPECIAL', julgamento: '1/12/2026' });
    expect(diferencasSumulas(SUMULAS_STJ, depois)).toEqual({ novas: [SUMULAS_STJ.length + 1], canceladas: [7], alteradas: [83] });
  });
});

describe('atualização pelo administrador', () => {
  it('troca a base e guarda a cópia no armazenamento', async () => {
    const store = criarStoreMemoria();
    await configurarSumulasStj(store);
    const nova: SumulaStj = {
      numero: SUMULAS_STJ.length + 1,
      situacao: 'vigente',
      enunciado: 'Enunciado novo de teste.',
      orgao: 'CORTE ESPECIAL',
      julgamento: '1/12/2026',
    };
    const r = await atualizarSumulasStj(
      async () => new Uint8Array([1]),
      async () => textoPdf([...SUMULAS_STJ, nova]),
    );
    expect(r.novas).toEqual([nova.numero]);
    expect(r.total).toBe(SUMULAS_STJ.length + 1);
    expect(sumulasStj().lista.at(-1)!.enunciado).toBe('Enunciado novo de teste.');
    const g = await store.arquivos.ler('sumulas-stj.json.gz');
    expect(JSON.parse(gunzipSync(g!.dados).toString())).toHaveLength(SUMULAS_STJ.length + 1);
    // base mais velha não substitui a atual
    expect(definirSumulasStj(SUMULAS_STJ, '2000-01-01')).toBe(false);
  });

  it('PDF ilegível não troca a base', async () => {
    const antes = sumulasStj();
    await expect(
      atualizarSumulasStj(
        async () => new Uint8Array([1]),
        async () => 'texto qualquer',
      ),
    ).rejects.toThrow(/não foi trocada/);
    expect(sumulasStj()).toBe(antes);
  });
});
