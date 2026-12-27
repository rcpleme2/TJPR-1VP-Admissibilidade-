import { describe, expect, it } from 'vitest';
import { dataBr, dataHoraBr, datasNoTexto, mascaraData, paraIso } from '../shared/datas';

describe('datas no padrão DD/MM/AAAA', () => {
  it('mostra qualquer formato no padrão e devolve o que não é data', () => {
    for (const v of ['2026-08-04', '04/08/2026', '4.8.2026', '04/08/2026']) expect(dataBr(v)).toBe('04/08/2026');
    expect(dataBr('2026-08-04T12:00:00.000Z')).toBe('04/08/2026');
    for (const v of ['', '31/02/2026', 'agosto de 2026']) expect(dataBr(v)).toBe(v);
    expect(dataHoraBr(new Date(2026, 7, 4, 9, 5))).toBe('04/08/2026 09:05');
    expect(datasNoTexto('de 01/02/2026 a 03/02/2026')).toBe('de 01/02/2026 a 03/02/2026');
  });
  it('converte o que a pessoa digita', () => {
    expect(['04/08/2026', '4/8/2026', '2026-08-04', '31/02/2026'].map(paraIso)).toEqual(['2026-08-04', '2026-08-04', '2026-08-04', '31/02/2026']);
  });
});

describe('máscara do campo de data', () => {
  const digitar = (t: string) => [...t].reduce((v, c) => mascaraData(v + c, v), '');
  it('põe as barras na digitação e aceita quem as digita', () => {
    expect(digitar('06062019')).toBe('06/06/2019');
    expect(digitar('06/06/2019')).toBe('06/06/2019');
    expect(digitar('0606201999')).toBe('06/06/2019');
    expect(digitar('06')).toBe('06/');
    expect(digitar('6/6/2019')).toBe('06/06/2019');
  });
  it('colar e apagar', () => {
    expect(mascaraData('06062019')).toBe('06/06/2019');
    expect(mascaraData('6.6.2019')).toBe('06/06/2019');
    expect(mascaraData('2019-06-05')).toBe('05/06/2019');
    // apagar a barra não a traz de volta
    expect(mascaraData('06', '06/')).toBe('06');
    expect(mascaraData('06/0', '06/06')).toBe('06/0');
  });
});
