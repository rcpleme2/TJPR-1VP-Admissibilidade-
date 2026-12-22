/**
 * Escolha de uma pasta do computador. Numa aba comum do Chrome ou do Edge, usa a File System Access API (só leitura);
 * nos demais casos (outros navegadores, painel da extensão), o campo de pasta do próprio navegador. Nada é enviado.
 */
export interface ArquivoDaPasta {
  /** Pastas até o arquivo, a começar pela escolhida. */
  pastas: string[];
  nome: string;
  /** Abre o arquivo na hora da leitura (a referência antiga deixa de valer se ele mudar ou estiver em sincronização). */
  obter: () => Promise<File>;
}
export interface PastaEscolhida {
  nome: string;
  arquivos: ArquivoDaPasta[];
  /** Arquivos de outros tipos, deixados de fora. */
  ignorados: number;
}

export const MAX_ARQUIVOS_PASTA = 600;
const MAX_PROFUNDIDADE = 8;
const erroMuitos = () => new Error(`A pasta tem mais de ${MAX_ARQUIVOS_PASTA} peças. Divida em pastas menores.`);

export const temSeletorDePasta = () => 'showDirectoryPicker' in window && window.top === window.self;

export async function abrirPasta(aceita: (nome: string) => boolean): Promise<PastaEscolhida> {
  const raiz: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'tjpr-lote', mode: 'read' });
  const arquivos: ArquivoDaPasta[] = [];
  let ignorados = 0;
  const percorrer = async (dir: FileSystemDirectoryHandle, pastas: string[]) => {
    for await (const item of (dir as any).values() as AsyncIterable<FileSystemHandle>) {
      if (item.kind === 'directory') {
        if (pastas.length < MAX_PROFUNDIDADE) await percorrer(item as FileSystemDirectoryHandle, [...pastas, item.name]);
      } else if (!aceita(item.name)) ignorados++;
      else {
        if (arquivos.length >= MAX_ARQUIVOS_PASTA) throw erroMuitos();
        arquivos.push({ pastas, nome: item.name, obter: () => (item as FileSystemFileHandle).getFile() });
      }
    }
  };
  await percorrer(raiz, [raiz.name]);
  return { nome: raiz.name, arquivos, ignorados };
}

/** Arquivos de um `<input webkitdirectory>`. */
export function pastaDoCampo(lista: File[], aceita: (nome: string) => boolean): PastaEscolhida {
  const aceitos = lista.filter((f) => aceita(f.name));
  if (aceitos.length > MAX_ARQUIVOS_PASTA) throw erroMuitos();
  const arquivos = aceitos.map((arquivo) => ({ nome: arquivo.name, obter: async () => arquivo, pastas: arquivo.webkitRelativePath.split('/').slice(0, -1) }));
  return { nome: lista[0]?.webkitRelativePath.split('/')[0] ?? '', arquivos, ignorados: lista.length - aceitos.length };
}
