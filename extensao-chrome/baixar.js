// Download de um PDF por link, com a sessão que o usuário já tem no site de origem (painel e service worker).

export const LIMITE = 60 * 1024 * 1024;

/** Nome do arquivo: Content-Disposition > nome sugerido pelo link > fim do endereço. */
function nomeDoArquivo(resp, url, sugerido) {
  const cd = resp.headers.get('content-disposition') || '';
  const m = cd.match(/filename\*\s*=\s*UTF-8''([^;]+)/i) || cd.match(/filename\s*=\s*"?([^";]+)"?/i);
  let nome = m ? decodeURIComponent(m[1].trim()) : (sugerido || '').trim();
  if (!nome) nome = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'documento');
  nome = nome.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 150) || 'documento';
  return /\.pdf$/i.test(nome) ? nome : `${nome}.pdf`;
}

export async function baixar(item) {
  const url = new URL(item.url);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('Só é possível trazer arquivos de endereços https.');
  const permitido = await chrome.permissions.contains({ origins: [local ? 'http://localhost/*' : `${url.origin}/*`] });
  if (!permitido) throw new Error(`A extensão não tem acesso a ${url.hostname}. Libere o site nas opções da extensão.`);
  // credentials: a sessão que o usuário já tem aberta no site de origem
  const resp = await fetch(url.href, { credentials: 'include', redirect: 'follow' });
  if (resp.status === 401 || resp.status === 403) throw new Error(`O site recusou o download (HTTP ${resp.status}). Confira se você está logado nele.`);
  if (!resp.ok) throw new Error(`O site respondeu com erro (HTTP ${resp.status}).`);
  const tamanho = Number(resp.headers.get('content-length') || 0);
  if (tamanho > LIMITE) throw new Error('Arquivo com mais de 60 MB.');
  // o tamanho pode não vir declarado: conta enquanto lê e para no limite
  const partes = [];
  let lidos = 0;
  const leitor = resp.body.getReader();
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    lidos += value.byteLength;
    if (lidos > LIMITE) {
      await leitor.cancel();
      throw new Error('Arquivo com mais de 60 MB.');
    }
    partes.push(value);
  }
  const dados = await new Blob(partes).arrayBuffer();
  const inicio = new TextDecoder('latin1').decode(new Uint8Array(dados.slice(0, 1024)));
  if (!inicio.includes('%PDF-')) {
    throw new Error('O link não leva direto a um PDF (abre uma página). Abra o documento e arraste o link de download, ou baixe o arquivo e arraste-o.');
  }
  return { nome: nomeDoArquivo(resp, url.href, item.nome), dados };
}
