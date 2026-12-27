import { describe, expect, it } from 'vitest';
import { anonimizarPecas, type PecaTexto } from '../shared/anonimizacao';

// partes, números e endereços fictícios
const p = (texto: string, papel = 'acordao', id = papel): PecaTexto => ({ id, nome: `${id}.pdf`, papel, texto });
const uma = (texto: string, papel?: string) => anonimizarPecas([p(texto, papel)]);
const t = (texto: string, papel?: string) => uma(texto, papel).pecas[0].texto;

const ACORDAO = p(`PROJUDI - Recurso: 0004521-56.2022.8.16.0014 - Ref. mov. 21.1 - Assinado digitalmente por Marcelo Gobbo Dalla Dea:9921
[p. 1]
APELAÇÃO CÍVEL N° 0004521-56.2022.8.16.0014, DA 3ª VARA CÍVEL DA COMARCA DE LONDRINA
APELANTE: GENIVALDO KRZYZANOWSKI DE SOUZA
APELADOS: BANCO MERIDIONAL DO SUL S.A. E OUTRO
INTERESSADO: MUNICÍPIO DE FRANCISCO BELTRÃO
RELATOR: DESEMBARGADOR MARCELO GOBBO DALLA DEA
APELAÇÃO CÍVEL. AÇÃO REVISIONAL DE CONTRATO BANCÁRIO. JUROS REMUNERATÓRIOS. ABUSIVIDADE CONFIGURADA. SENTENÇA MANTIDA.
Vistos, relatados e discutidos estes autos, em que é apelante Genivaldo Krzyzanowski
de Souza e apelado Banco Meridional do Sul S/A.
[p. 2]
Recurso interposto por Genivaldo K. de Souza. O Sr. Genivaldo assinou a Cédula de Crédito Bancário nº 5523.991-2 e a testemunha Josemar Pruzak confirmou.
(TJPR - 14ª C.Cível - 0001234-65.2019.8.16.0001 - Curitiba - J. 10.05.2021)
(STJ, REsp 1.061.530/RS, Rel. Ministra Nancy Andrighi, Segunda Seção, DJe 10/03/2009) e AREsp n. 1.234.567/PR, relator Ministro Zózimo Barbalho Lins, Quarta Turma.
Súmulas 5 e 7 do STJ. Tema 27/STJ. Art. 51, § 1º, do Código de Defesa do Consumidor. Lei Maria da Penha. Como ensina Nelson Nery Junior.`);
const RESP = p(
  `[p. 1]
GENIVALDO KRZYZANOWSKI DE SOUZA, brasileiro, portador do RG nº 7.123.456-8 SSP/PR e do CPF nº 012.345.678-90, residente na Rua das Araucárias, nº 1.245, apto 32, CEP 86065-000, telefone (43) 99912-3456, e-mail genivaldo.k@exemplo.com.br
RECORRENTE: Genivaldo Krzyzanowski de Souza
RECORRIDO: Banco Meridional do Sul S.A.
O Meridional cobrou juros de 12% ao ano sobre R$ 45.300,00. A esposa, Zuleica Krzyzanowski, também assinou.
Everaldo Tchukovski Neto
OAB/PR 45.678`,
  'recurso_especial',
);

describe('anonimização das peças', () => {
  it('não deixa nome nem identificador das pessoas do caso em nenhuma peça', () => {
    const r = anonimizarPecas([ACORDAO, RESP]);
    const tudo = r.pecas.map((x) => x.texto).join('\n');
    expect(tudo).not.toMatch(/genivaldo|krzyz|souza|meridional|josemar|pruzak|zuleica|gobbo|tchukovski|everaldo/i);
    expect(tudo).not.toMatch(/0004521|012\.345|7\.123|45\.678|86065|99912|exemplo\.com|5523|Araucárias/);
    expect(r.pecas[0].texto).toContain('APELANTE: [RECORRENTE 1]');
    expect(r.pecas[0].texto).toContain('[RECORRIDO 1]');
  });

  it('mantém o que a análise usa', () => {
    const a = anonimizarPecas([ACORDAO, RESP]).pecas[0].texto;
    for (const x of [
      '[p. 1]', '[p. 2]', 'COMARCA DE LONDRINA', 'MUNICÍPIO DE FRANCISCO BELTRÃO', '0001234-65.2019.8.16.0001', 'REsp 1.061.530/RS', 'Nancy Andrighi', 'Zózimo Barbalho Lins',
      'AREsp n. 1.234.567/PR', 'Súmulas 5 e 7 do STJ. Tema 27/STJ. Art. 51, § 1º, do Código de Defesa do Consumidor. Lei Maria da Penha. Como ensina Nelson Nery Junior.',
      'AÇÃO REVISIONAL DE CONTRATO BANCÁRIO. JUROS REMUNERATÓRIOS. ABUSIVIDADE CONFIGURADA. SENTENÇA MANTIDA.',
    ])
      expect(a).toContain(x);
  });

  it('gera as mesmas marcas em qualquer ordem de anexação, e as trocas apontam o lugar certo', () => {
    const a = anonimizarPecas([ACORDAO, RESP]);
    const b = anonimizarPecas([RESP, ACORDAO]);
    expect(b.mapa).toEqual(a.mapa);
    expect(b.pecas[1]).toEqual(a.pecas[0]);
    for (const x of a.pecas) for (const m of x.trocas) expect(x.texto.slice(m.ini, m.fim)).toBe(m.marca);
  });

  it('parte com nome de ministro ou de autor é trocada; o ministro fica', () => {
    const r = t('APELANTE: MARCO AURÉLIO PIRES\nAPELADO: EDUARDO RIBEIRO\nMarco Aurélio Pires venceu Eduardo Ribeiro. O Min. Marco Aurélio votou.');
    expect(r).not.toMatch(/pires|ribeiro/i);
    expect(r).toContain('Min. Marco Aurélio votou');
  });

  it('lista de partes, entes públicos e empresas', () => {
    const r = t('Agravante: Banco do Brasil S/A\nAgravado(a): Maria Aparecida dos Santos, João Carlos da Rosa e Outros\nInteressado: Caixa Econômica Federal\nA rosa. O INSS e a Fazenda Pública do Estado do Paraná.');
    expect(r).not.toMatch(/Aparecida|Santos|João|Carlos/);
    expect(r).toContain('Banco do Brasil');
    expect(r).toContain('Caixa Econômica Federal');
    expect(r).toContain('A rosa. O INSS e a Fazenda Pública do Estado do Paraná.');
    const e = t('RECORRENTE: Silva & Filhos Comércio de Móveis Ltda - ME\nRECORRIDA: COOPERATIVA AGROINDUSTRIAL VALE VERDE LTDA\nA Vale Verde negou o vale-transporte. A Silva & Filhos pagou.', 'recurso_especial');
    expect(e).toContain('A [RECORRIDO 1] negou o vale-transporte. A [RECORRENTE 1] pagou.');
  });

  it('não confunde termo jurídico, cidade ou precedente com nome', () => {
    const s =
      'Tribunal Pleno. Código de Processo Civil. Juros de Mora. Dano Moral. Segunda Câmara de Direito Privado. Plano de Saúde. Tabela Price. Comarca de Cândido de Abreu. Vara de Família de Pato Branco. ADI-4277. R$ 86.065,00. Resolução 414/2010.';
    expect(t(s)).toBe(s);
    expect(uma(s).suspeitas).toEqual([]);
  });

  it('dúvida e escolhas da pessoa', () => {
    const s = 'O imóvel fica no Jardim Bandeirantes e foi visto por Zrinka Hvostova.\nApelado: Pedro Lima.';
    const r = uma(s);
    expect(r.suspeitas.map((x) => x.termo)).toContain('Zrinka Hvostova');
    const e = anonimizarPecas([p(s)], { retirar: ['zrinka hvostova'], manter: ['Pedro Lima'] });
    expect(e.pecas[0].texto).toContain('visto por [TERMO 1].');
    expect(e.pecas[0].texto).toContain('Apelado: Pedro Lima.');
    expect(e.suspeitas.map((x) => x.termo)).not.toContain('Zrinka Hvostova');
  });

  it('peça longa em tempo razoável', () => {
    const longa = p(ACORDAO.texto + '\n' + 'O recurso não merece provimento, porque a prova pericial de Genivaldo é clara. '.repeat(6000));
    const ini = Date.now();
    expect(anonimizarPecas([longa, RESP]).pecas[0].texto).not.toContain('Genivaldo');
    expect(Date.now() - ini).toBeLessThan(5000);
  });
});
