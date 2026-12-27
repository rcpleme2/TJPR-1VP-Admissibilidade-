import { describe, expect, it } from 'vitest';
import { extrairCitacoes, mesmoCitado, precedentesCitados, recursosDoStjCitados, situacaoCitado, textoCitados, type FontesCitados } from '../shared/precedentesCitados';
import { lerIncidentesStj, lerParadigmasStj, lerTemasStj, suspensaoDoTexto } from '../shared/temasStj';

// textos e números fictícios
const CAB = 'tipoPrecedente,numeroPrecedente,dataPrimeiraAfetacao,dataJulgamento,situacao,informacoesComplementares,questaoSubmetidaAJulgamento,teseFirmada,delimitacaoJulgado,anotacoesNUGEPNAC';
const csv = [
  CAB,
  'Tema,8001,2024-01-01,2026-05-20,Acórdão Publicado,Há determinação de suspensão,Definir X,Tese X,Não abrange Y,',
  'Tema,8002,2026-02-01,,Afetado,"Há determinação para suspender os processos com recurso especial, salvo tutela de urgência",Definir Z,,,',
  'Tema,8003,2024-01-01,,Cancelado,,Definir W,,,',
  'IAC,77,2024-01-01,2025-01-01,Trânsito em Julgado,,Definir K,Tese K,,',
  'SIRDR,55,,,Suspensão Deferida,,Definir J,,,',
].join('\n');
const base: FontesCitados = {
  temas: lerTemasStj(csv),
  outros: lerIncidentesStj(csv),
  paradigmas: lerParadigmasStj('tipoPrecedente,numeroPrecedente,Processo\nTema,8002,REsp 2990001\nTema,8001,REsp 2990002\nControvérsia,5,REsp 2990003'),
  em: '2026-12-20',
};
const achar = (texto: string, b: FontesCitados | null = base, tipo = 'recurso_especial') => precedentesCitados([{ tipo, texto }], b);
const rotulos = (t: string) => achar(t).map((x) => x.rotulo);

describe('precedentes citados nas peças (código)', () => {
  it.each<[string, string[]]>([
    ['nos Temas 8.001 e 8.002 do STJ', ['Tema 8.001/STJ', 'Tema 8.002/STJ']],
    ['Temas 8001, 8002 e 8003/STJ', ['Tema 8.001/STJ', 'Tema 8.002/STJ', 'Tema 8.003/STJ']],
    ['Tema Repetitivo nº 8.001', ['Tema 8.001/STJ']],
    ['Tema 9.046 da Repercussão Geral', ['Tema 9.046/STF']],
    ['o STF, ao julgar o Tema 9.046, decidiu', ['Tema 9.046/STF']],
    ['Tema\n[p. 7]\n8.001/STJ', ['Tema 8.001/STJ']],
    ['a tese do Tema 8.001, art. 1.022 do CPC', ['Tema 8.001']],
    ['IRDR nº 99 do TJPR', ['IRDR 99/TJPR']],
    ['IAC 77/STJ e SIRDR 55', ['IAC 77/STJ', 'SIRDR 55/STJ']],
    ['de acordo com o tema, 3 dias depois', []],
    ['o REsp 2.777.777/PR decidiu caso parecido', []],
    ['RE 9.876.543, com repercussão geral reconhecida', ['RE 9.876.543']],
  ])('%s', (t, esperado) => expect(rotulos(t)).toEqual(esperado));

  it('o recurso paradigma leva ao tema, e a citação repetida é uma só', () => {
    const r = achar('[p. 2] o Tema 8.002/STJ [p. 5] no REsp 2.990.001/SP, afetado');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rotulo: 'Tema 8.002/STJ', paradigmas: ['REsp 2.990.001'], fase: 'pendente', suspensao: 'determinada' });
    expect(r[0]!.citadoEm).toEqual([{ tipo: 'recurso_especial', pagina: 2 }]);
    expect(rotulos('REsp 2.990.002')).toEqual(['Tema 8.001/STJ']);
    // sem o tribunal num ponto e com ele noutro: a mesma citação
    expect(rotulos('o Tema 8.001, afinal. E o REsp 2.990.002')).toEqual(['Tema 8.001/STJ']);
  });

  it('traz a situação oficial, com alcance da suspensão, delimitação, fonte e data', () => {
    const [julgado, pendente] = achar('Temas 8.001 e 8.002 do STJ');
    expect(julgado).toMatchObject({ encontrado: true, fase: 'julgado', tese: 'Tese X', observacoes: 'Não abrange Y', em: '2026-12-20' });
    expect(situacaoCitado(julgado!)).toMatch(/julgado em 20\/05\/2026; não há mais julgamento a aguardar/);
    expect(pendente!.textoSuspensao).toContain('salvo tutela de urgência');
    const texto = textoCitados([julgado!, pendente!], ['Recurso especial 1']);
    expect(texto).toContain('Suspensão que vigorou até o julgamento');
    expect(texto).toContain('Alcance da suspensão');
    expect(texto).toContain('não pôde procurar');
  });

  it('o que não tem fonte oficial nunca aparece como verificado', () => {
    expect(situacaoCitado(achar('Tema 9.046/STF')[0]!)).toMatch(/^situação não verificada/);
    expect(situacaoCitado(achar('IRDR 99 do TJPR')[0]!)).toMatch(/^situação não verificada/);
    expect(achar('Tema 8.999/STJ')[0]).toMatchObject({ encontrado: false });
    expect(achar('conforme o Tema 8.001, aplica-se')[0]).toMatchObject({ tribunal: '', encontrado: null });
    expect(achar('Tema 8.001/STJ', null)[0]).toMatchObject({ encontrado: null, situacao: '' });
  });

  it('compara o nome que a IA devolve com o extraído', () => {
    const [t] = achar('Tema 8.001/STJ');
    expect(['Tema 8001', 'Tema 8.001/STJ', 'tema repetitivo 8.001 do STJ'].every((x) => mesmoCitado(t!, x))).toBe(true);
    expect(['Tema 8.001/STF', 'IAC 8.001', 'Tema 8.002/STJ'].some((x) => mesmoCitado(t!, x))).toBe(false);
  });

  it('julgados do STJ citados, para procurar na base', () => {
    expect(recursosDoStjCitados([{ tipo: 'acordao', texto: 'AgInt no AREsp n. 2.111.222/SP e RE 9.876.543' }])).toMatchObject([{ rotulo: 'AREsp 2.111.222', numero: '2111222' }]);
    expect(extrairCitacoes([{ tipo: 'acordao', texto: '' }])).toEqual([]);
  });

  it.each([
    ['Há determinação para suspender os processos', 'determinada'],
    ['Há determinação de suspender os recursos', 'determinada'],
    ['Há determinação de não suspender os processos', 'nao_determinada'],
    ['Não há determinação de suspensão nacional', 'nao_determinada'],
    ['', 'nao_informada'],
  ])('suspensão: "%s" → %s', (t, e) => expect(suspensaoDoTexto(t)).toBe(e));
});
