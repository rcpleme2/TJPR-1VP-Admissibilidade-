import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, FolderOpen, Loader2 } from 'lucide-react';
import { custoPrevistoLote, formatarUsd } from '../../shared/custos';
import { detectarInjecao } from '../../shared/injecao';
import { extensaoAceita, montarProcessos, organizarPasta, SEM_PROCESSO, type ItemLote, type PapelLote, type PecaLida, type ProcessoLote } from '../../shared/lotePasta';
import type { EtapaAssistente } from '../../shared/modelos';
import { soDigitos } from '../../shared/registro';
import { lerPeca, MAX_BYTES_PECA } from '../lib/lerPeca';
import { nuvem } from '../lib/nuvem';
import { abrirPasta, pastaDoCampo, temSeletorDePasta, type PastaEscolhida } from '../lib/pasta';
import { Botao, Marca, Nota } from './ui';

interface Props {
  onClose: () => void;
  /** Modelo do Claude em cada pedido, para a estimativa. */
  modelos: Record<EtapaAssistente, string | undefined>;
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

/** Lote por pasta, etapa 1: lê a pasta no navegador, reúne as peças por processo e estima o custo. Não chama a IA. */
export const LoteView: React.FC<Props> = ({ onClose, modelos }) => {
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
  useEffect(() => () => void leitura.current++, []);

  const processos = useMemo(() => montarProcessos(itens, registrados), [itens, registrados]);
  const soltos = itens.filter((i) => i.grupo === SEM_PROCESSO);
  const marcado = (p: ProcessoLote) => !p.impedimentos.length && (marcados[p.chave] ?? !p.duvida);
  const escolhidos = processos.filter(marcado);
  const custo = (p: ProcessoLote) => custoPrevistoLote(p.tokens, modelos);
  const custos = escolhidos.map(custo);
  const total = custos.some((c) => c === null) ? null : custos.reduce<number>((t, c) => t + (c ?? 0), 0);

  const ler = async (p: PastaEscolhida) => {
    const vez = ++leitura.current;
    const atual = () => leitura.current === vez;
    setErro('');
    setItens([]);
    setMarcados({});
    setAbertos({});
    setRegistrados(new Set());
    setSemConsulta(false);
    setSoPendentes(false);
    setPasta({ nome: p.nome, ignorados: p.ignorados });
    if (!p.arquivos.length) return setErro('A pasta não tem arquivos PDF nem .md.');
    setLendo({ feitos: 0, total: p.arquivos.length });
    const pecas: PecaLida[] = [];
    await emParalelo(p.arquivos, 3, async ({ arquivo, pastas }, i) => {
      if (!atual()) return;
      const base = { id: String(i), pastas, nome: arquivo.name, tamanho: arquivo.size, modo: 'texto' as const, texto: '' };
      try {
        if (arquivo.size > MAX_BYTES_PECA) throw new Error('tem mais de 60 MB.');
        const r = await lerPeca(arquivo);
        const texto = r.textPreview ?? '';
        pecas[i] = { ...base, modo: r.modo, texto, paginas: r.paginas, injecao: detectarInjecao(texto, arquivo.name).length > 0 };
      } catch (e) {
        pecas[i] = { ...base, erro: (e as Error).message };
      }
      if (atual()) setLendo((l) => l && { ...l, feitos: l.feitos + 1 });
    });
    if (!atual()) return;
    const organizados = organizarPasta(pecas);
    setItens(organizados);
    setLendo(null);
    // processos que já têm registro visível para esta pessoa
    const numeros = [...new Set(montarProcessos(organizados).map((x) => soDigitos(x.numero)).filter((n) => n.length === 20))];
    const achados = new Set<string>();
    await emParalelo(numeros, 4, async (n) => {
      if (!atual()) return;
      try {
        const { casos } = await nuvem.casos.listar(n, 5);
        if (casos.some((c) => soDigitos(c.numeroProcesso) === n)) achados.add(n);
      } catch {
        if (atual()) setSemConsulta(true);
      }
    });
    if (atual()) setRegistrados(achados);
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
  const nomeDe = (p: ProcessoLote) => p.numero || p.pasta || 'Sem número';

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
  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={onClose} className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
          <ArrowLeft className="size-3.5" /> Voltar
        </button>
        <h1 className="mt-3 font-serif text-[32px] font-semibold leading-[1.1] tracking-[-0.015em] text-tinta">Lote por pasta</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-tinta-2">
          Escolha uma pasta com as peças de vários processos, em PDF ou .md. O ideal é uma subpasta por processo, com o número no nome; arquivos soltos são reunidos pelo número no nome ou no texto. A leitura é feita neste computador.
        </p>
      </div>

      <Nota>Por enquanto, esta tela só prepara a lista e estima o custo: nada é enviado à IA nem gravado.</Nota>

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
              <span className="text-tinta-2">{total === null ? '. Modelo sem preço cadastrado.' : `. Custo estimado: cerca de ${formatarUsd(total)}, com envio em lote.`}</span>
            </p>
            {pendentes.length > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-tinta-2">
                <input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} />
                Mostrar só os que pedem atenção ({pendentes.length})
              </label>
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
                      {p.pasta && p.pasta !== p.numero && <p className="break-words text-[13px] text-tinta-3">{p.pasta}</p>}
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
        </section>
      )}
    </div>
  );
};
