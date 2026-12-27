import React, { createContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FileText, X } from 'lucide-react';
import { localizarNoTexto } from '../../shared/trechos';
import { dataBr } from '../../shared/datas';
import { DIAS_PECAS_SERVIDOR } from '../../shared/regras';
import { DIAS_PECAS } from '../lib/pecasLocais';
import type { UploadedFileItem } from '../types/admissibility';
import { Botao, campo, dataHora, Nota } from './ui';

/** Abre o painel no trecho citado (null: as peças não estão neste navegador). */
export const AbrirTrecho = createContext<((trecho: string) => void) | null>(null);

export interface PecasDoExame {
  /** null: as peças deste exame não estão neste navegador. */
  files: UploadedFileItem[] | null;
  /** O navegador não conseguiu guardar as peças: elas somem quando o registro for fechado. */
  naoGuardadas: boolean;
  /** Peças escolhidas de novo no computador (mesmos nomes). */
  onEscolher: (arquivos: File[]) => Promise<void>;
  onApagar: () => Promise<void>;
  /** As peças abertas vieram do servidor (texto sem nomes): até quando ficam lá. */
  doServidor?: string;
  /** Os nomes não estão neste navegador: escolher os arquivos os refaz. */
  semNomes?: boolean;
}

const Escaneado: React.FC<{ arquivo: File }> = ({ arquivo }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  return url ? <iframe src={url} title={`Visualização de ${arquivo.name}`} className="h-full w-full bg-papel" /> : null;
};

/** Texto das peças ao lado da conferência, com busca. */
export const PecasPainel: React.FC<
  PecasDoExame & {
    documentos: string[];
    processadoEm: string;
    /** Trecho pedido na conferência; `vez` muda a cada pedido. */
    pedido: { trecho: string; vez: number } | null;
    onFechar: () => void;
  }
> = ({ files, naoGuardadas, onEscolher, onApagar, doServidor, semNomes, documentos, processadoEm, pedido, onFechar }) => {
  const [indice, setIndice] = useState(0);
  const [busca, setBusca] = useState('');
  const [atual, setAtual] = useState(0);
  const [erro, setErro] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const marca = useRef<HTMLElement>(null);

  // em tela larga, a conferência se estreita para o painel não cobrir nada
  useEffect(() => {
    document.documentElement.classList.add('com-pecas');
    return () => document.documentElement.classList.remove('com-pecas');
  }, []);
  useEffect(() => {
    if (!pedido || !files) return;
    const i = files.findIndex((f) => localizarNoTexto(f.textPreview ?? '', pedido.trecho).length);
    if (i >= 0) setIndice(i);
    setBusca(pedido.trecho);
    setAtual(0);
  }, [pedido, files]);

  const f = files?.[Math.min(indice, files.length - 1)];
  const texto = f?.textPreview ?? '';
  const achados = useMemo(() => localizarNoTexto(texto, busca), [texto, busca]);
  const n = achados.length ? Math.min(atual, achados.length - 1) : 0;
  useEffect(() => {
    // sem return: em navegadores novos, scrollIntoView devolve uma Promise
    marca.current?.scrollIntoView({ block: 'center' });
  }, [achados, n]);

  const partes = useMemo(() => {
    const out: React.ReactNode[] = [];
    let fim = 0;
    achados.forEach(([a, b], i) => {
      out.push(
        texto.slice(fim, a),
        <mark key={i} ref={i === n ? marca : undefined} className={i === n ? 'bg-acento/50 text-tinta' : 'bg-acento/20 text-tinta'}>
          {texto.slice(a, b)}
        </mark>,
      );
      fim = b;
    });
    out.push(texto.slice(fim));
    return out;
  }, [texto, achados, n]);
  const andar = (d: number) => achados.length && setAtual((n + d + achados.length) % achados.length);

  const escolher = (
    <>
      <input
        ref={entrada}
        type="file"
        multiple
        accept=".pdf,.md"
        hidden
        onChange={(e) => {
          const l = [...(e.target.files ?? [])];
          e.target.value = '';
          setErro('');
          if (l.length) onEscolher(l).catch((x: Error) => setErro(x.message));
        }}
      />
      {erro && (
        <p role="alert" className="mt-3 text-[13px] text-obice">
          {erro}
        </p>
      )}
    </>
  );

  return (
    <aside aria-label="Peças do exame" className="painel-pecas fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-linha-forte bg-folha">
      <div className="flex items-center justify-between gap-3 border-b border-linha px-4 py-3">
        <h2 className="text-[15px] font-semibold text-tinta">Peças do exame</h2>
        <button type="button" onClick={onFechar} aria-label="Fechar as peças" className="rounded p-1 text-tinta-3 hover:text-tinta">
          <X className="size-5" />
        </button>
      </div>
      {!files || !f ? (
        <div className="overflow-y-auto p-4 text-sm text-tinta-2">
          <Nota tom="atencao">
            <strong className="block font-semibold text-tinta">Os arquivos deste exame não estão neste navegador.</strong>
            Eles ficam no computador em que ocorreu o primeiro processamento ({dataHora(processadoEm)}). O servidor guarda só o texto sem os nomes das partes, por até {DIAS_PECAS_SERVIDOR} dias, e não há cópia dele para este exame.
          </Nota>
          <p className="mt-4">Abra o registro naquele computador ou escolha aqui os mesmos arquivos, com os mesmos nomes:</p>
          <ul className="mt-1.5 list-disc break-words pl-5 text-[13px]">
            {documentos.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          <Botao className="mt-4" onClick={() => entrada.current?.click()}>
            Escolher os arquivos
          </Botao>
          {escolher}
        </div>
      ) : (
        <>
          <div className="space-y-2 border-b border-linha px-4 py-3">
            <select aria-label="Peça" className={campo} value={files.indexOf(f)} onChange={(e) => setIndice(Number(e.target.value))}>
              {files.map((x, i) => (
                <option key={i} value={i}>
                  {x.name}
                </option>
              ))}
            </select>
            {f.modo === 'texto' && (
              <div className="flex items-center gap-1">
                <input
                  type="search"
                  aria-label="Buscar no texto"
                  placeholder="Buscar no texto"
                  className={campo}
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    setAtual(0);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && andar(e.shiftKey ? -1 : 1)}
                />
                <span className="num shrink-0 px-1 text-[13px] text-tinta-3" aria-live="polite">
                  {busca.trim() ? (achados.length ? `${n + 1} de ${achados.length}` : 'Não achado') : ''}
                </span>
                <button type="button" aria-label="Anterior" disabled={!achados.length} onClick={() => andar(-1)} className="rounded p-1 text-tinta-2 hover:text-tinta disabled:opacity-40">
                  <ChevronUp className="size-4" />
                </button>
                <button type="button" aria-label="Próximo" disabled={!achados.length} onClick={() => andar(1)} className="rounded p-1 text-tinta-2 hover:text-tinta disabled:opacity-40">
                  <ChevronDown className="size-4" />
                </button>
              </div>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {f.modo === 'pdf' && f.arquivo ? (
              <Escaneado arquivo={f.arquivo} />
            ) : doServidor && !f.textPreview?.trim() ? (
              <p className="px-4 py-4 text-sm text-tinta-2">Esta peça era um PDF digitalizado, sem texto. PDFs não são guardados no servidor.</p>
            ) : (
              <div className="whitespace-pre-wrap break-words px-4 py-4 text-[14px] leading-relaxed text-tinta">{partes}</div>
            )}
          </div>
          <div className="border-t border-linha px-4 py-2.5 text-[12px] text-tinta-3">
            {doServidor ? (
              <>
                Texto sem os nomes das partes, guardado no servidor até {dataBr(doServidor)}.{' '}
                {(semNomes || files.some((x) => !x.textPreview?.trim())) && (
                  <button type="button" className="text-toga underline-offset-2 hover:underline" onClick={() => entrada.current?.click()}>
                    {semNomes ? 'Escolher os arquivos para ver os nomes' : 'Escolher os arquivos'}
                  </button>
                )}
                {escolher}
              </>
            ) : naoGuardadas ? (
              <span className="text-atencao">Este navegador não conseguiu salvar os arquivos: eles só ficam disponíveis enquanto o registro estiver aberto.</span>
            ) : (
              <>
                Salvos apenas neste navegador, por {DIAS_PECAS} dias desde a última abertura do registro.{' '}
                <button
                  type="button"
                  className="text-obice underline-offset-2 hover:underline"
                  onClick={() => {
                    if (window.confirm('Apagar deste navegador os arquivos deste exame? O registro continua gravado.')) onApagar().catch(() => window.alert('Não foi possível apagar os arquivos.'));
                  }}
                >
                  Apagar daqui
                </button>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
};

export const BotaoPecas: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 border border-toga bg-toga px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-toga-escuro"
  >
    <FileText aria-hidden className="size-4" /> Ver peças
  </button>
);
