// Pasta do Copilot (OneDrive sincronizado) acessada pela própria extensão. O sistema, embutido no painel lateral ou na
// janela da extensão, não pode usar a File System Access API (o Chrome a bloqueia em páginas embutidas de outra
// origem); por isso pede as operações por mensagem, e esta página da extensão as executa. A pasta escolhida fica no
// IndexedDB da extensão e vale para o painel, a janela e a página de opções.

const BANCO = 'tjpr-copilot-ext';

function abrirBanco() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function kv(modo, fn) {
  const db = await abrirBanco();
  try {
    return await new Promise((resolve, reject) => {
      const r = fn(db.transaction('kv', modo).objectStore('kv'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

export const pastaSalva = async () => (await kv('readonly', (s) => s.get('pasta'))) ?? null;
export const esquecerPasta = () => kv('readwrite', (s) => s.delete('pasta'));

export async function escolherPasta() {
  const h = await window.showDirectoryPicker({ id: 'tjpr-copilot', mode: 'readwrite' });
  await h.getDirectoryHandle('entrada', { create: true });
  await h.getDirectoryHandle('saida', { create: true });
  await kv('readwrite', (s) => s.put(h, 'pasta'));
  return h;
}

export async function permitido(h, pedir = false) {
  const o = { mode: 'readwrite' };
  if ((await h.queryPermission(o)) === 'granted') return true;
  if (!pedir) return false;
  return (await h.requestPermission(o)) === 'granted';
}

const NOME_VALIDO = /^[\w.-]{1,120}$/;

async function exigir() {
  const h = await pastaSalva();
  if (!h) throw new Error('Nenhuma pasta do Copilot escolhida.');
  if (!(await permitido(h))) throw new Error('O Chrome precisa de nova permissão para a pasta do OneDrive.');
  return h;
}

/** Executa um pedido do sistema ({ op, ... }) e devolve o valor. Só toca nas subpastas entrada/ e saida/. */
export async function executar(msg) {
  switch (msg.op) {
    case 'status':
      return (await pastaSalva())?.name ?? null;
    case 'escolher':
      return (await escolherPasta()).name;
    case 'esquecer':
      await esquecerPasta();
      return null;
    case 'permitido': {
      const h = await pastaSalva();
      return h ? permitido(h, Boolean(msg.pedir)) : false;
    }
    case 'gravar': {
      if (!NOME_VALIDO.test(msg.nome) || !msg.nome.endsWith('.md') || typeof msg.texto !== 'string') throw new Error('Pedido inválido.');
      const dir = await (await exigir()).getDirectoryHandle('entrada', { create: true });
      const w = await (await dir.getFileHandle(msg.nome, { create: true })).createWritable();
      await w.write(new Blob([msg.texto], { type: 'text/markdown' }));
      await w.close();
      return null;
    }
    case 'ler': {
      if (!NOME_VALIDO.test(msg.nome) || !msg.nome.endsWith('.json')) throw new Error('Pedido inválido.');
      const dir = await (await exigir()).getDirectoryHandle('saida', { create: true });
      try {
        const f = await (await dir.getFileHandle(msg.nome)).getFile();
        return f.size ? await f.text() : null;
      } catch {
        return null;
      }
    }
    case 'limpar': {
      if (!/^[\w-]{4,60}$/.test(msg.exame)) throw new Error('Pedido inválido.');
      const h = await exigir();
      for (const sub of ['entrada', 'saida']) {
        try {
          const dir = await h.getDirectoryHandle(sub);
          const nomes = [];
          for await (const n of dir.keys()) if (n.startsWith(`${msg.exame}-`)) nomes.push(n);
          for (const n of nomes) await dir.removeEntry(n).catch(() => {});
        } catch {
          /* subpasta ausente */
        }
      }
      return null;
    }
    default:
      throw new Error('Operação desconhecida.');
  }
}
