/** Download das bases oficiais: só https em tribunais (inclusive depois de redirecionamento) e com tamanho máximo. */
const hostOficial = (h: string) => /(^|\.)(stj|stf)\.jus\.br$/i.test(h);

export function conferirUrlOficial(url: string): void {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !hostOficial(u.hostname)) throw new Error(`Endereço fora dos portais oficiais: ${u.hostname.slice(0, 80)}`);
}

export async function baixarOficial(url: string, ms: number, accept: string, maxBytes: number): Promise<{ status: number; ok: boolean; dados: Buffer }> {
  conferirUrlOficial(url);
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept } });
  if (r.url) conferirUrlOficial(r.url);
  if (!r.ok) return { status: r.status, ok: false, dados: Buffer.alloc(0) };
  const grande = () => new Error(`Arquivo do portal oficial maior que o limite de ${Math.round(maxBytes / 1048576)} MB.`);
  if (Number(r.headers.get('content-length') || 0) > maxBytes) throw grande();
  const partes: Uint8Array[] = [];
  let total = 0;
  if (r.body) {
    for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
      total += p.length;
      if (total > maxBytes) throw grande();
      partes.push(p);
    }
  }
  return { status: r.status, ok: true, dados: Buffer.concat(partes) };
}
