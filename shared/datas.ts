/**
 * Datas na tela, na minuta e nos documentos: sempre DD/MM/AAAA. Por dentro (registro, IA, filtros) continuam em AAAA-MM-DD.
 */
const dois = (n: number) => String(n).padStart(2, '0');
const valida = (a: number, m: number, d: number) => {
  const x = new Date(Date.UTC(a, m - 1, d));
  return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};

/** Data no padrão DD/MM/AAAA. Aceita AAAA-MM-DD, DD-MM-AAAA, D.M.AAAA, data e hora (ISO) ou Date; o que não for data volta como veio. */
export function dataBr(v: string | Date | null | undefined): string {
  if (!v) return '';
  if (typeof v === 'string') {
    const iso = paraIso(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('/');
    if (!/^\d{4}-\d{2}-\d{2}T/.test(v)) return v;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** DD/MM/AAAA HH:MM, no horário local. */
export function dataHoraBr(v: string | Date): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : `${dataBr(d)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/**
 * Máscara do campo de data: põe as barras enquanto a pessoa digita ("06062019" vira "06/06/2019"). `anterior` é o texto antes
 * da tecla: ao apagar, a barra do fim não volta. Aceita também a data colada com outros separadores ou em AAAA-MM-DD.
 */
export function mascaraData(v: string, anterior = ''): string {
  const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  // dia ou mês com um dígito, seguido de separador
  const d = v.trim().replace(/^(\d)[^\d]/, '0$1/').replace(/^(\d{2})[^\d]?(\d)[^\d]/, '$1/0$2/').replace(/\D/g, '').slice(0, 8);
  const barra = v.length > anterior.length;
  const partes = [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
  return barra && (d.length === 2 || d.length === 4) ? `${partes}/` : partes;
}

/** Data digitada (DD/MM/AAAA, DD-MM-AAAA ou D.M.AAAA) para AAAA-MM-DD; o que não for data volta como veio. */
export function paraIso(v: string): string {
  const t = v.trim();
  const br = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (!br) return t;
  const [d, m, a] = [Number(br[1]), Number(br[2]), Number(br[3])];
  return valida(a, m, d) ? `${a}-${dois(m)}-${dois(d)}` : t;
}

/** Troca, num texto do sistema, as datas DD-MM-AAAA (padrão anterior, em registros antigos) por DD/MM/AAAA. */
export const datasNoTexto = (s: string) => s.replace(/(?<![\d.-])(\d{2})-(\d{2})-(\d{4})(?![\d.-])/g, '$1/$2/$3');
