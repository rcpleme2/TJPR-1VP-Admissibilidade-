import { describe, expect, it } from 'vitest';
import { anonimizarPecas, comMarcasDoRegistro, criarMascara, criarVolta, identificadores, mascararRegistro, restaurarRegistro, restos, type PecaTexto } from '../shared/anonimizacao';
import { conferirCorpo, mesmoArquivo, montarEnvio, restaurarResposta, SEM_ESCOLHAS, mapaVazio } from '../src/lib/envioAnonimo';
import type { UploadedFileItem } from '../src/types/admissibility';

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

describe('envio e gravação com marcas', () => {
  const REAIS = /Genivaldo|Krzyzanowski|Meridional|Gobbo|Pruzak|Zuleica|012\.345\.678|7\.123\.456|99912|genivaldo\.k|Araucárias/i;
  const arq = (x: PecaTexto, extra: Partial<UploadedFileItem> = {}) => ({ id: x.id, name: `${x.papel} Genivaldo Krzyzanowski.pdf`, role: x.papel, textPreview: x.texto, modo: 'texto', ...extra }) as unknown as UploadedFileItem;
  const files = [arq(ACORDAO), arq(RESP)];
  const { envio } = montarEnvio(files, 'Atenção ao pedido de Genivaldo Krzyzanowski de Souza.', SEM_ESCOLHAS);

  it('o corpo do envio não leva nome, documento nem nome de arquivo real', () => {
    const corpo = JSON.stringify([envio.files.map((f) => [f.name, f.textPreview]), envio.instrucoes]);
    expect(corpo).not.toMatch(REAIS);
    expect(corpo).not.toContain('0004521-56');
    expect(envio.files.map((f) => f.name)).toEqual(['Acórdão recorrido 1', 'Recurso especial 1']);
    expect(envio.instrucoes).toContain('[RECORRENTE 1]');
    expect(() => conferirCorpo({ files: envio.files, instrucoes: envio.instrucoes }, envio.mapa)).not.toThrow();
  });
  it('as travas acusam nome completo e identificador que restaram', () => {
    expect(() => conferirCorpo({ files: [], instrucoes: 'GENIVALDO KRZYZANOWSKI DE SOUZA' }, envio.mapa)).toThrow(/interrompido/);
    expect(restos('CPF 987.654.321-00', mapaVazio())).toEqual(['CPF']);
    expect(identificadores('x@exemplo.com.br e OAB/PR 12.345')).toEqual({ 'E-MAIL': 1, OAB: 1 });
  });
  it('a resposta volta com nomes e arquivos reais, mesmo com a marca em outra caixa', () => {
    const r = restaurarResposta({ dados: { autos: '[PROCESSO 1]', recorrente: '[Recorrente 1]' }, documentosLidos: 'Acórdão recorrido 1; Recurso especial 1.pdf', log: [{ x: '[RECORRENTE 1]' }] }, envio);
    expect(r.dados).toEqual({ autos: '0004521-56.2022.8.16.0014', recorrente: 'Genivaldo Krzyzanowski de Souza' });
    expect(r.documentosLidos).toBe(`${files[0].name}; ${files[1].name}`);
    expect(r.log[0].x).toBe('[RECORRENTE 1]');
  });
  it('peça enviada como imagem: os nomes da resposta entram no mapa', () => {
    const e = montarEnvio([arq(ACORDAO), arq({ ...RESP, id: 'img' }, { modo: 'pdf', arquivo: {} as File, textPreview: undefined })], '', SEM_ESCOLHAS).envio;
    restaurarResposta({ dados: { recorrente: 'Zuleica Krzyzanowski', recorrido: '' } }, e);
    expect(e.mapa.entradas.some((x) => x.valor === 'Zuleica Krzyzanowski')).toBe(true);
  });
  it('mapa anterior mantém as marcas; dado novo recebe o próximo número', () => {
    const nova = p('Compareceu a testemunha Osvaldina Tchukovski da Rocha, CPF 987.654.321-00.', 'contrarrazoes');
    const b = anonimizarPecas([nova, ACORDAO, RESP], undefined, envio.mapa.entradas);
    for (const x of envio.mapa.entradas) expect(b.mapa.find((y) => y.marca === x.marca)?.valor).toBe(x.valor);
    expect(new Set(b.mapa.map((x) => x.marca)).size).toBe(b.mapa.length);
    expect(b.mapa.find((x) => x.valor === '987.654.321-00')?.marca).toBe('[CPF 2]');
  });
  it('registro: vai com marcas e volta idêntico, com a grafia que a pessoa usou', () => {
    const reg = { dados: { autos: '0004521-56.2022.8.16.0014', recorrente: 'Genivaldo Krzyzanowski de Souza', recorrido: 'Banco Meridional do Sul S.A.' }, minutaEditada: 'GENIVALDO KRZYZANOWSKI DE SOUZA interpôs recurso contra o Meridional. O Sr. Genivaldo alega violação.', documentos: [{ nome: 'REsp Genivaldo.pdf' }] };
    const { registro, entradas } = mascararRegistro(reg, envio.mapa);
    expect(JSON.stringify(registro)).not.toMatch(REAIS);
    expect(registro.dados.autos).toBe(reg.dados.autos);
    expect(restaurarRegistro(registro, entradas)).toEqual(reg);
    // gravar de novo não muda nada
    expect(mascararRegistro(reg, { ...envio.mapa, entradas }).registro).toEqual(registro);
  });
  it('parte digitada pela pessoa também vai com marca; ente público não', () => {
    const reg = { dados: { recorrente: 'Adalgisa Wronski Pinto', recorrido: 'Município de Londrina' }, texto: 'Adalgisa Wronski Pinto recorre.' };
    const { registro, entradas } = mascararRegistro(reg, mapaVazio());
    expect(registro).toEqual({ dados: { recorrente: '[RECORRENTE 1]', recorrido: 'Município de Londrina' }, texto: '[RECORRENTE 1] recorre.' });
    expect(restaurarRegistro(registro, entradas)).toEqual(reg);
    // nome corrigido depois não deixa o anterior no mapa
    expect(mascararRegistro({ dados: { recorrente: 'Outra Wronski Pessoa', recorrido: '' } }, { entradas, fixos: [] }).entradas).toHaveLength(1);
  });
  it('mesmas peças em outro computador dão o mesmo resumo; peça diferente, não', () => {
    expect(montarEnvio(files, '', SEM_ESCOLHAS).envio.mapa.resumo).toBe(envio.mapa.resumo);
    expect(montarEnvio([files[0]], '', SEM_ESCOLHAS).envio.mapa.resumo).not.toBe(envio.mapa.resumo);
  });
  it('sem os nomes neste navegador, um novo envio não reaproveita os números do registro', () => {
    const entradas = comMarcasDoRegistro({ a: '[PESSOA 3] e [ADVOGADO 1]', b: '[fls 2]' }, []);
    expect(entradas.map((x) => x.marca)).toEqual(['[PESSOA 3]', '[ADVOGADO 1]']);
    const r = anonimizarPecas([ACORDAO, RESP], undefined, entradas);
    expect(r.mapa.filter((x) => x.tipo === 'PESSOA' && x.valor !== x.marca).every((x) => Number(x.marca.match(/\d+/)![0]) > 3)).toBe(true);
    expect(criarVolta(r.mapa)('[PESSOA 3]')).toBe('[PESSOA 3]');
  });
  it('nome com inicial abreviada é a mesma pessoa', () => {
    expect(anonimizarPecas([ACORDAO]).mapa.filter((x) => /Genivaldo/.test(x.valor))).toHaveLength(1);
  });
  it('mantém no registro o que a pessoa mandou manter e reconhece arquivo com marca', () => {
    const e = montarEnvio(files, '', { retirar: [], manter: ['Zuleica Krzyzanowski'] }).envio;
    expect(criarMascara(e.mapa)('Zuleica Krzyzanowski')).toBe('Zuleica Krzyzanowski');
    expect(mesmoArquivo('REsp [RECORRENTE 1.2].pdf', 'REsp Genivaldo.pdf')).toBe(true);
    expect(mesmoArquivo('REsp [RECORRENTE 1.2].pdf', 'Acórdão.pdf')).toBe(false);
  });
});
