import { describe, expect, it } from 'vitest';
import { dataBr, dataHoraBr, datasNoTexto, paraIso } from '../shared/datas';

describe('datas no padrão DD-MM-AAAA', () => {
  it('mostra qualquer formato no padrão e devolve o que não é data', () => {
    for (const v of ['2026-08-04', '04/08/2026', '4.8.2026', '04-08-2026']) expect(dataBr(v)).toBe('04-08-2026');
    expect(dataBr('2026-08-04T12:00:00.000Z')).toBe('04-08-2026');
    for (const v of ['', '31-02-2026', 'agosto de 2026']) expect(dataBr(v)).toBe(v);
    expect(dataHoraBr(new Date(2026, 7, 4, 9, 5))).toBe('04-08-2026 09:05');
    expect(datasNoTexto('de 01/02/2026 a 03/02/2026')).toBe('de 01-02-2026 a 03-02-2026');
  });
  it('converte o que a pessoa digita', () => {
    expect(['04-08-2026', '4/8/2026', '2026-08-04', '31-02-2026'].map(paraIso)).toEqual(['2026-08-04', '2026-08-04', '2026-08-04', '31-02-2026']);
  });
});
