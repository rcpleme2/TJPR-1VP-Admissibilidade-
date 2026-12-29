import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, FolderOpen, Loader2, X } from 'lucide-react';
import { LOTE_POR_PASTA } from '../../shared/regras';
import { custoPrevistoLote, formatarUsd } from '../../shared/custos';
import { detectarInjecao } from '../../shared/injecao';
import { extensaoAceita, montarProcessos, numerosCnj, organizarPasta, SEM_PROCESSO, type ItemLote, type PapelLote, type PecaLida, type ProcessoLote } from '../../shared/lotePasta';
import type { EtapaAssistente } from '../../shared/modelos';
import { soDigitos } from '../../shared/registro';
import { lerPeca } from '../lib/lerPeca';
import type { FilaLote, ProcessoNaFila } from '../lib/filaLote';
import { nuvem } from '../lib/nuvem';
import { abrirPasta, pastaDoCampo, temSeletorDePasta, type ArquivoDaPasta, type PastaEscolhida } from '../lib/pasta';
import type { UploadedFileItem } from '../types/admissibility';
import { FilaLoteView } from './FilaLoteView';
import { Botao, Marca, Nota } from './ui';

interface Props {
  onClose: () => void;
  /** Modelo do Claude em cada pedido, para a estimativa. */
  modelos: Record<EtapaAssistente, string | undefined>;
  fila: FilaLote;
  onAbrir: (p: ProcessoNaFila) => void;
  /** Não há chave do Claude (própria nem geral). */
  semChave: boolean;
  onConfigurar: () => void;
}

const PAPEIS: Array<{ v: PapelLote; r: string }> = [
  { v: 'acordao', r: 'Acórdão recorrido' },
  { v: 'acordao_embargos', r: 'Acórdão (ED)' },
  { v: 'recurso_especial', r: 'Recurso especial' },
  { v: 'contrarrazoes', r: 'Contrarrazões' },
  { v: 'outro', r: 'Outros' },
  { v: 'nao_enviar', r: 'Não enviar' },
];
const seletor = 'h-8 max-w-full rounded-md border border-linha-forte bg-folha pl-2 pr-7 text-[13px] text-tinta-2';

/** Executa em paralelo, com no máximo `n` por vez. */
async function emParalelo<T>(itens: T[], n: number, f: (x: T, i: number) => Promise<void>) {
  let prox = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, itens.length) }, async () => {
      while (prox < itens.length) {
        const i = prox++;
        await f(itens[i], i);
      }
    }),
  );
}

/** Lote por pasta: lê a pasta no navegador, reúne as peças por processo, estima o custo e envia os escolhidos à fila. */
export const LoteView: React.FC<Props> = ({ onClose, modelos, fila, onAbrir, semChave, onConfigurar }) => {
  const [pasta, setPasta] = useState<{ nome: string; ignorados: number } | null>(null);
  const [itens, setItens] = useState<ItemLote[]>([]);
  const [lendo, setLendo] = useState<{ feitos: number; total: number } | null>(null);
  const [erro, setErro] = useState('');
  const [registrados, setRegistrados] = useState<ReadonlySet<string>>(new Set());
  const [semConsulta, setSemConsulta] = useState(false);
  /** Escolha da pessoa; sem ela, vale a sugestão (marcado, salvo dúvida). */
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const [soPendentes, setSoPendentes] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const leitura = useRef(0);
  const [restrito, setRestrito] = useState(false);
  /** Arquivos da pasta (para ler de novo) e PDFs sem texto (vão no original), pelo id da peça. */
  const origem = useRef(new Map<string, ArquivoDaPasta>());
  const originais = useRef(new Map<string, File>());
  const [relendo, setRelendo] = useState<string | null>(null);
  useEffect(() => () => void leitura.current++, []);

  /** Números digitados pela pessoa, pela chave do processo, quando a pasta não traz um número válido. */
  const [informados, setInformados] = useState<Record<string, string>>({});
  const processos = useMemo(() => montarProcessos(itens, registrados, informados), [itens, registrados, informados]);
  const soltos = itens.filter((i) => i.grupo === SEM_PROCESSO);
  const marcado = (p: ProcessoLote) => !p.impedimentos.length && (marcados[p.chave] ?? !p.duvida);
  const escolhidos = processos.filter(marcado);
  const custo = (p: ProcessoLote) => custoPrevistoLote(p.tokens, modelos);
  const custos = escolhidos.map(custo);
  const total = custos.some((c) => c === null) ? null : custos.reduce<number>((t, c) => t + (c ?? 0), 0);

  const lerArquivo = async (id: string, { nome, pastas, obter }: ArquivoDaPasta): Promise<PecaLida> => {
    const base = { id, pastas, nome, tamanho: 0, modo: 'texto' as const, texto: '' };
    try {
      const r = await lerPeca(obter);
      const texto = r.textPreview ?? '';
      if (r.arquivo) originais.current.set(id, r.arquivo);
      return { ...base, tamanho: r.arquivo?.size ?? texto.length, modo: r.modo, texto, paginas: r.paginas, injecao: detectarInjecao(texto, nome).length > 0, avisoExtracao: r.avisoExtracao };
    } catch (e) {
      return { ...base, erro: (e as Error).message };
    }
  };
  /** Tenta de novo um arquivo que o navegador não conseguiu abrir. */
  const relerArquivo = async (id: string) => {
    setRelendo(id);
    const vez = leitura.current;
    const nova = await lerArquivo(id, origem.current.get(id)!);
    if (leitura.current !== vez) return;
    setRelendo(null);
    // com o texto, o tipo e o processo podem ser outros: refaz só a sugestão deste arquivo
    setItens((l) => l.map((i) => (i.id !== id ? i : nova.erro ? { ...i, erro: nova.erro } : { ...organizarPasta([nova])[0], ...(i.agrupadoPor === 'texto' || i.agrupadoPor === 'nenhum' ? {} : { grupo: i.grupo, agrupadoPor: i.agrupadoPor }) })));
  };

  const pecasDe = (p: ProcessoLote): UploadedFileItem[] =>
    p.itens
      .filter((i) => i.papel !== 'nao_enviar' && !i.erro)
      .map((i) => ({
        id: i.id,
        name: i.nome,
        size: i.tamanho,
        role: i.papel as UploadedFileItem['role'],
        label: i.nome.replace(/\.[^/.]+$/, ''),
        modo: i.modo,
        paginas: i.paginas,
        avisoExtracao: i.avisoExtracao,
        ...(i.modo === 'pdf' ? { arquivo: originais.current.get(i.id) } : { textPreview: i.texto, caracteres: i.texto.length }),
      }));
  const enviar = () => {
    fila.incluir(escolhidos.map((p) => ({ chave: p.chave, numero: p.numero, nome: nomeDe(p), files: pecasDe(p) })), restrito);
    const enviados = new Set(escolhidos.map((p) => p.chave));
    setItens((l) => l.filter((i) => !enviados.has(i.grupo)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const ler = async (p: PastaEscolhida) => {
    const vez = ++leitura.current;
    const atual = () => leitura.current === vez;
    setErro('');
    setItens([]);
    origem.current = new Map(p.arquivos.map((a, i) => [String(i), a]));
    originais.current = new Map();
    setRelendo(null);
    setMarcados({});
    setInformados({});
    setAbertos({});
    setRegistrados(new Set());
    setSemConsulta(false);
    setSoPendentes(false);
    setPasta({ nome: p.nome, ignorados: p.ignorados });
    if (!p.arquivos.length) return setErro('A pasta não tem arquivos PDF nem .md.');
    setLendo({ feitos: 0, total: p.arquivos.length });
    const pecas: PecaLida[] = [];
    await emParalelo(p.arquivos, 3, async (a, i) => {
      if (!atual()) return;
      pecas[i] = await lerArquivo(String(i), a);
      if (atual()) setLendo((l) => l && { ...l, feitos: l.feitos + 1 });
    });
    if (!atual()) return;
    const todos = organizarPasta(pecas);
    // processos já enviados: a fila recebe as peças de volta, e eles saem da lista
    const naFila = new Set(fila.religar(montarProcessos(todos).map((x) => ({ chave: x.chave, numero: x.numero, files: pecasDe(x) }))));
    const organizados = todos.filter((i) => !naFila.has(i.grupo));
    setItens(organizados);
    setLendo(null);
    // processos que já têm registro visível para esta pessoa
    await conferirRegistros(montarProcessos(organizados).map((x) => x.numero));
  };
  const conferirRegistros = async (lista: string[]) => {
    const vez = leitura.current;
    const atual = () => leitura.current === vez;
    const numeros = [...new Set(lista.map(soDigitos).filter((n) => n.length === 20))];
    const achados: string[] = [];
    await emParalelo(numeros, 4, async (n) => {
      if (!atual()) return;
      try {
        const { casos } = await nuvem.casos.listar(n, 5);
        if (casos.some((c) => soDigitos(c.numeroProcesso) === n)) achados.push(n);
      } catch {
        if (atual()) setSemConsulta(true);
      }
    });
    if (atual() && achados.length) setRegistrados((r) => new Set([...r, ...achados]));
  };

  const escolher = async () => {
    if (!temSeletorDePasta()) return campo.current?.click();
    try {
      await ler(await abrirPasta(extensaoAceita));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErro(`Não foi possível ler a pasta: ${(e as Error).message}`);
    }
  };
  const cancelar = () => {
    leitura.current++;
    setLendo(null);
    setPasta(null);
  };

  const mudar = (id: string, patch: Partial<ItemLote>) => setItens((l) => l.map((i) => (i.id === id ? { ...i, ...patch, nota: undefined } : i)));
  /** Tira processos da lista (nada é apagado do computador). */
  const excluir = (ps: ProcessoLote[]) => {
    const fora = new Set(ps.map((p) => p.chave));
    setItens((l) => l.filter((i) => !fora.has(i.grupo)));
  };
  const marcarTodos = (v: boolean) => setMarcados(Object.fromEntries(processos.map((p) => [p.chave, v])));
  const comProblema = processos.filter((p) => p.impedimentos.length);
  const nomeDe = (p: ProcessoLote) => p.numero || p.pasta || `Arquivos soltos que citam o processo ${p.chave}`;

  const linhaPeca = (i: ItemLote) => (
    <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-[13px]">
      <span className="min-w-[12rem] flex-1 basis-[12rem]">
        <span className={`break-words ${i.papel === 'nao_enviar' ? 'text-tinta-3' : 'text-tinta'}`}>{i.nome}</span>
        <span className="block text-tinta-3">
          {[i.erro ? `Não será usado: ${i.erro}` : '', i.paginas ? `${i.paginas} ${i.paginas === 1 ? 'página' : 'páginas'}` : '', i.modo === 'pdf' ? 'sem texto' : '', i.agrupadoPor === 'texto' ? 'processo identificado pelo texto' : '']
            .filter(Boolean)
            .join(', ')}
          {i.nota && <span className="block">{i.nota}</span>}
        </span>
        {i.erro && (
          <button type="button" disabled={relendo !== null} onClick={() => void relerArquivo(i.id)} className="text-toga hover:underline disabled:opacity-60">
            {relendo === i.id ? 'Lendo…' : 'Ler de novo'}
          </button>
        )}
      </span>
      {i.agrupadoPor !== 'pasta' && i.agrupadoPor !== 'nome' && (
        <select aria-label={`Processo de ${i.nome}`} className={seletor} value={i.grupo} onChange={(e) => mudar(i.id, { grupo: e.target.value, agrupadoPor: 'pessoa' })}>
          <option value={SEM_PROCESSO}>Sem processo</option>
          {processos.map((p) => (
            <option key={p.chave} value={p.chave}>
              {nomeDe(p)}
            </option>
          ))}
        </select>
      )}
      <select aria-label={`Tipo de peça de ${i.nome}`} className={seletor} value={i.papel} onChange={(e) => mudar(i.id, { papel: e.target.value as PapelLote })}>
        {PAPEIS.map((p) => (
          <option key={p.v} value={p.v}>
            {p.r}
          </option>
        ))}
      </select>
    </li>
  );

  const pendentes = processos.filter((p) => p.impedimentos.length || p.duvida);
  if (!LOTE_POR_PASTA)
    return (
      <div className="space-y-6">
        <div>
          <button type="button" onClick={onClose} className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
            <ArrowLeft className="size-3.5" /> Voltar
          </button>
          <h1 className="mt-3 font-serif text-[32px] font-semibold leading-[1.1] tracking-[-0.015em] text-tinta">Lote por pasta</h1>
          <p className="mt-2 max-w-2xl text-[15px] text-tinta-2">O envio de vários processos de uma vez está desativado por enquanto. Os que já foram enviados continuam até o fim e podem ser abertos aqui. Se algum ficou sem as peças, retire-o da lista e faça o exame em “Novo exame”.</p>
        </div>
        <FilaLoteView fila={fila} estado={fila.estado()} onAbrir={onAbrir} />
      </div>
    );
  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={onClose} className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
          <ArrowLeft className="size-3.5" /> Voltar
        </button>
        <h1 className="mt-3 font-serif text-[32px] font-semibold leading-[1.1] tracking-[-0.015em] text-tinta">Lote por pasta</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-tinta-2">
          Escolha uma pasta com as peças de vários processos, em PDF ou .md. Use uma subpasta por recurso, com o número dele no nome: é esse número que vale no registro, e não o que aparece nas peças. Arquivos soltos são reunidos pelo número no nome ou no texto. A leitura é feita neste computador; só os processos que você marcar e enviar vão para o Claude.
        </p>
        <p className="mt-2 max-w-2xl text-[13px] text-atencao">O lote ainda não é anonimizado: as peças vão com os nomes e documentos das partes.</p>
      </div>

      <FilaLoteView fila={fila} estado={fila.estado()} onAbrir={onAbrir} />

      <div className="flex flex-wrap items-center gap-3">
        <Botao variante={pasta ? 'secundario' : 'primario'} onClick={escolher} disabled={Boolean(lendo)}>
          <FolderOpen className="size-4" /> {pasta ? 'Escolher outra pasta' : 'Escolher pasta'}
        </Botao>
        <input
          ref={campo}
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: '' }}
          onChange={(e) => {
            const l = [...(e.target.files ?? [])];
            e.target.value = '';
            if (!l.length) return;
            try {
              void ler(pastaDoCampo(l, extensaoAceita));
            } catch (err) {
              setErro((err as Error).message);
            }
          }}
        />
        {lendo && (
          <span role="status" className="inline-flex items-center gap-2 text-sm text-tinta-2">
            <Loader2 className="size-4 animate-spin" /> Lendo as peças: {lendo.feitos} de {lendo.total}
            <button type="button" onClick={cancelar} className="underline underline-offset-2 hover:text-tinta">
              Cancelar
            </button>
          </span>
        )}
        {pasta && !lendo && (
          <span className="text-[13px] text-tinta-3">
            Pasta “{pasta.nome}”{pasta.ignorados ? `; ${pasta.ignorados} arquivo(s) de outros tipos ignorado(s)` : ''}.
          </span>
        )}
      </div>
      {erro && (
        <Nota tom="obice" role="alert">
          {erro}
        </Nota>
      )}
      {semConsulta && <Nota tom="atencao">Não foi possível conferir se todos os processos já têm registro.</Nota>}

      {soltos.length > 0 && (
        <section className="border border-linha bg-folha px-5 py-4">
          <h2 className="text-[15px] font-semibold text-tinta">Arquivos sem processo identificado</h2>
          <p className="text-[13px] text-tinta-3">Indique o processo de cada um. Os que ficarem aqui não entram no lote.</p>
          <ul className="mt-1 divide-y divide-linha">{soltos.map(linhaPeca)}</ul>
        </section>
      )}

      {processos.length > 0 && (
        <section aria-label="Processos da pasta">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-linha pb-3">
            <p className="text-sm text-tinta" aria-live="polite">
              <span className="font-semibold">
                {escolhidos.length} de {processos.length} {processos.length === 1 ? 'processo marcado' : 'processos marcados'}
              </span>
              <span className="text-tinta-2">{!escolhidos.length ? '.' : total === null ? '. Modelo sem preço cadastrado.' : `. Custo estimado: cerca de ${formatarUsd(total)}, com envio em lote.`}</span>
            </p>
            {pendentes.length > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-tinta-2">
                <input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} />
                Mostrar só os que pedem atenção ({pendentes.length})
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-linha py-2.5 text-[13px]">
            <button type="button" onClick={() => marcarTodos(true)} className="text-toga hover:underline">
              Marcar todos
            </button>
            <button type="button" onClick={() => marcarTodos(false)} className="text-toga hover:underline">
              Desmarcar todos
            </button>
            {comProblema.length > 0 && (
              <button type="button" onClick={() => excluir(comProblema)} className="text-obice hover:underline">
                Excluir da lista {comProblema.length === 1 ? 'o processo com problema' : `os ${comProblema.length} processos com problema`}
              </button>
            )}
          </div>
          <ul className="divide-y divide-linha">
            {(soPendentes ? pendentes : processos).map((p) => {
              const aberto = abertos[p.chave] ?? (p.impedimentos.length > 0 || p.duvida);
              const c = custo(p);
              const enviados = p.itens.filter((i) => i.papel !== 'nao_enviar').length;
              return (
                <li key={p.chave} className="py-3.5">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={`Incluir ${nomeDe(p)}`}
                      checked={marcado(p)}
                      disabled={p.impedimentos.length > 0}
                      onChange={(e) => setMarcados((m) => ({ ...m, [p.chave]: e.target.checked }))}
                    />
                    <div className="min-w-[13rem] flex-1 basis-[13rem]">
                      <p className="num font-medium text-tinta">{nomeDe(p)}</p>
                      {p.numero && p.pasta && p.pasta !== p.numero && <p className="break-words text-[13px] text-tinta-3">{p.pasta}</p>}
                      {p.pedeNumero && (
                        <input
                          aria-label={`Número do recurso de ${p.pasta || p.chave}`}
                          placeholder="Número do recurso"
                          className="num mt-1.5 h-8 w-60 max-w-full rounded-md border border-linha-forte bg-folha px-2 text-[13px]"
                          value={informados[p.chave] ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            setInformados((x) => ({ ...x, [p.chave]: v }));
                            const [n] = numerosCnj(v, true);
                            if (n) void conferirRegistros([n]);
                          }}
                        />
                      )}
                    </div>
                    <Marca tom={p.impedimentos.length ? 'obice' : p.duvida ? 'atencao' : 'ok'}>{p.impedimentos.length ? 'Incompleto' : p.duvida ? 'Conferir' : 'Pronto'}</Marca>
                    <span className="num w-20 text-right text-[13px] text-tinta-2">{c === null ? '' : formatarUsd(c)}</span>
                    <button
                      type="button"
                      aria-expanded={aberto}
                      onClick={() => setAbertos((a) => ({ ...a, [p.chave]: !aberto }))}
                      className="inline-flex items-center gap-1 text-[13px] text-toga hover:underline"
                    >
                      {enviados} {enviados === 1 ? 'peça' : 'peças'}
                      <ChevronDown aria-hidden className={`size-4 transition-transform ${aberto ? 'rotate-180' : ''}`} />
                    </button>
                    <button type="button" aria-label={`Excluir ${nomeDe(p)} da lista`} title="Excluir da lista (nada é apagado do computador)" onClick={() => excluir([p])} className="rounded p-0.5 text-tinta-3 hover:text-obice">
                      <X className="size-4" />
                    </button>
                  </div>
                  {(p.impedimentos.length > 0 || p.avisos.length > 0) && (
                    <ul className="mt-1.5 space-y-0.5 pl-7 text-[13px]">
                      {p.impedimentos.map((x) => (
                        <li key={x} className="text-obice">
                          {x}
                        </li>
                      ))}
                      {p.avisos.map((x) => (
                        <li key={x} className={p.duvida ? 'text-atencao' : 'text-tinta-3'}>
                          {x}
                        </li>
                      ))}
                    </ul>
                  )}
                  {aberto && <ul className="ml-7 mt-2 divide-y divide-linha border-t border-linha">{p.itens.map(linhaPeca)}</ul>}
                </li>
              );
            })}
          </ul>
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-linha bg-papel py-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-tinta-2">
              <input type="checkbox" checked={restrito} onChange={(e) => setRestrito(e.target.checked)} />
              Criar os registros com acesso restrito (segredo de justiça)
            </label>
            {escolhidos.length < processos.length && <p className="text-[13px] text-tinta-3">Só os marcados são enviados. Os demais continuam na lista e podem ir depois.</p>}
            {semChave ? (
              <Botao onClick={onConfigurar}>Configurar a chave do Claude</Botao>
            ) : (
              <Botao variante="primario" disabled={!escolhidos.length} onClick={enviar}>
                Enviar {escolhidos.length} {escolhidos.length === 1 ? 'processo' : 'processos'}
                {total ? ` (cerca de ${formatarUsd(total)})` : ''}
              </Botao>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
