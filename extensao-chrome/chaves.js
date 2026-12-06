// Chaves de API que o usuário pediu para lembrar, compartilhadas entre a aba comum do sistema e o painel/janela da
// extensão. Ficam só neste computador (chrome.storage.local), nunca são sincronizadas pela conta do Google.

const PROVEDORES = ['gemini', 'claude', 'gpt'];

const limpas = (c) =>
  Object.fromEntries(
    Object.entries(c && typeof c === 'object' ? c : {}).filter(([p, v]) => PROVEDORES.includes(p) && typeof v === 'string' && v.length >= 8 && v.length <= 400 && !/\s/.test(v)),
  );

/** { op: 'ler' } devolve as chaves; { op: 'gravar', chaves } grava (null apaga). */
export async function operarChaves(msg) {
  if (msg.op === 'gravar') {
    if (msg.chaves === null) await chrome.storage.local.remove('chavesApi');
    else await chrome.storage.local.set({ chavesApi: limpas(msg.chaves) });
    return null;
  }
  const { chavesApi } = await chrome.storage.local.get('chavesApi');
  return chavesApi ? limpas(chavesApi) : null;
}
