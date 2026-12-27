import React, { useEffect, useMemo, useState } from 'react';
import { ehNome, ID_INSTRUCOES, type Anonimizacao, type Escolhas } from '../../shared/anonimizacao';
import { analisarPecas, enviadaComoImagem, SEM_ESCOLHAS } from '../lib/envioAnonimo';
import type { UploadedFileItem } from '../types/admissibility';
import { Botao, campo, Modal, Nota } from './ui';

const link = 'font-medium text-toga underline-offset-2 hover:underline';

/**
 * Texto das peças com os dados trocados por marcas. Com `onEnviar`, é a conferência antes do envio: só libera com as
 * dúvidas resolvidas e as peças sem texto confirmadas. Sem ele, é só uma prévia.
 */
export const PreviaAnonimizacao: React.FC<{
  files: UploadedFileItem[];
  notes: string;
  onClose: () => void;
  onEnviar?: (e: Escolhas) => void;
  escolhasIniciais?: Escolhas;
}> = ({ files, notes, onClose, onEnviar, escolhasIniciais }) => {
  const [escolhas, setEscolhas] = useState<Escolhas>(escolhasIniciais ?? SEM_ESCOLHAS);
  const [aceitos, setAceitos] = useState<string[]>([]);
  const [indice, setIndice] = useState(0);
  const [termo, setTermo] = useState('');
  const [r, setR] = useState<Anonimizacao | null>(null);
  /** Escolhas com que `r` foi calculado. */
  const [de, setDe] = useState<Escolhas | null>(null);
  const [erro, setErro] = useState('');
  const comTexto = useMemo(() => files.filter((f) => !enviadaComoImagem(f) && f.textPreview), [files]);
  const semTexto = files.filter((f) => !comTexto.includes(f));

  useEffect(() => {
    // deixa a janela aparecer antes do cálculo, que pode levar um instante em peças longas
    const t = setTimeout(() => {
      try {
        setR(analisarPecas(comTexto, notes, escolhas));
        setDe(escolhas);
      } catch (e) {
        setErro((e as Error).message);
      }
    }, 30);
    return () => clearTimeout(t);
  }, [comTexto, notes, escolhas]);

  /** Instruções da pessoa entram na lista como se fossem mais uma peça. */
  const itens = [...comTexto.map((f) => ({ id: f.id, nome: f.name })), ...(notes.trim() ? [{ id: ID_INSTRUCOES, nome: 'Instruções específicas' }] : [])];
  const duvidas = (r?.suspeitas ?? []).filter((s) => !escolhas.manter.includes(s.termo) && !escolhas.retirar.includes(s.termo));
  const porAceitar = semTexto.filter((f) => !aceitos.includes(f.id));
  const pronto = Boolean(r && de === escolhas) && !duvidas.length && !porAceitar.length;

  const todas = (campo: keyof Escolhas) => setEscolhas((e) => ({ ...e, [campo]: [...e[campo], ...duvidas.map((s) => s.termo)] }));
  const retirar = (t: string) => setEscolhas((e) => ({ retirar: [...e.retirar.filter((x) => x !== t), t], manter: e.manter.filter((x) => x !== t) }));
  const manter = (t: string) => setEscolhas((e) => ({ manter: [...e.manter.filter((x) => x !== t), t], retirar: e.retirar.filter((x) => x !== t) }));
  const desfazer = (t: string) => setEscolhas((e) => ({ manter: e.manter.filter((x) => x !== t), retirar: e.retirar.filter((x) => x !== t) }));

  const valores = useMemo(() => new Map(r?.mapa.map((m) => [m.marca, m.valor])), [r]);
  const peca = r?.pecas[Math.min(indice, r.pecas.length - 1)];
  const partes = useMemo(() => {
    if (!peca) return null;
    const out: React.ReactNode[] = [];
    let fim = 0;
    for (const t of peca.trocas) {
      out.push(
        peca.texto.slice(fim, t.ini),
        <mark key={t.ini} title={valores.get(t.marca)} className="bg-acento/20 text-tinta">
          {t.marca}
        </mark>,
      );
      fim = t.fim;
    }
    out.push(peca.texto.slice(fim));
    return out;
  }, [peca, valores]);

  const total = r?.mapa.reduce((s, m) => s + m.vezes, 0) ?? 0;

  return (
    <Modal 
      titulo={onEnviar ? 'Confira antes de enviar' : 'Prévia da anonimização'}
      subtitulo={onEnviar ? 'Resolva os pontos indicados. Os textos vão à IA com as marcas.' : 'É este o texto que a IA recebe. O que ficar em dúvida será perguntado na hora do envio.'}
      largura="max-w-6xl"
      onClose={onClose}
      rodape={
        onEnviar && (
          <>
            <Botao onClick={onClose}>Cancelar</Botao>
            <Botao variante="primario" disabled={!pronto} onClick={() => onEnviar(escolhas)}>
              Enviar anonimizado
            </Botao>
          </>
        )
      }
    >
      {semTexto.length > 0 && (
        <div className="mb-4">
          <Nota tom="atencao">
            <strong className="font-semibold text-tinta">{semTexto.length === 1 ? 'Esta peça vai' : 'Estas peças vão'} à IA como imagem, com todos os nomes e documentos.</strong> Para anonimizar, use um PDF pesquisável ou um arquivo .md.
            <ul className="mt-2 space-y-1.5">
              {semTexto.map((f) => (
                <li key={f.id}>
                  {onEnviar ? (
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={aceitos.includes(f.id)} onChange={(e) => setAceitos((l) => (e.target.checked ? [...l, f.id] : l.filter((x) => x !== f.id)))} />
                      <span>
                        Enviar <span className="font-medium text-tinta">{f.name}</span> sem anonimização
                      </span>
                    </label>
                  ) : (
                    f.name
                  )}
                </li>
              ))}
            </ul>
          </Nota>
        </div>
      )}
      {erro && <p role="alert" className="text-sm text-obice">Não foi possível montar a prévia: {erro}</p>}
      {!r && !erro && <p role="status" className="text-sm text-tinta-3">{itens.length ? 'Procurando nomes e identificadores…' : 'Nenhuma peça com texto.'}</p>}
      {r && peca && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <select aria-label="Peça" className={campo} value={Math.min(indice, r.pecas.length - 1)} onChange={(e) => setIndice(Number(e.target.value))}>
              {itens.map((f, i) => (
                <option key={f.id} value={i}>
                  {f.nome} ({r.pecas[i]?.trocas.length ?? 0} trocas)
                </option>
              ))}
            </select>
            <div tabIndex={0} aria-label="Texto anonimizado" className="mt-3 h-[58vh] overflow-y-auto whitespace-pre-wrap break-words border border-linha px-4 py-3 text-[14px] leading-relaxed text-tinta">
              {partes}
            </div>
            <p className="mt-1.5 text-[12px] text-tinta-3">Passe o mouse sobre uma marca para ver o dado original.</p>
          </div>

          <div className="space-y-6 text-[13px] lg:max-h-[66vh] lg:overflow-y-auto lg:pr-1">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (termo.trim().length > 1) retirar(termo.trim());
                setTermo('');
              }}
            >
              <label htmlFor="retirar-tambem" className="font-semibold text-tinta">
                Retirar também
              </label>
              <div className="mt-1.5 flex gap-2">
                <input id="retirar-tambem" className={campo} value={termo} placeholder="Nome ou termo que escapou" onChange={(e) => setTermo(e.target.value)} />
                <Botao type="submit" disabled={termo.trim().length < 2}>
                  Retirar
                </Botao>
              </div>
            </form>

            {duvidas.length > 0 && (
              <section aria-label="Dúvidas">
                <h3 className="font-semibold text-atencao">Pode ser nome ({duvidas.length})</h3>
                {duvidas.length > 1 && (
                  <p className="mt-1">
                    <button type="button" className={link} onClick={() => todas('retirar')}>
                      Retirar todos
                    </button>
                    <button type="button" className={`${link} ml-4`} onClick={() => todas('manter')}>
                      Manter todos
                    </button>
                  </p>
                )}
                <ul className="mt-1.5 divide-y divide-linha">
                  {duvidas.map((s) => (
                      <li key={s.termo} className="py-2">
                        <strong className="font-medium text-tinta">{s.termo}</strong>
                        <span className="block text-[12px] text-tinta-3">…{s.contexto}…</span>
                        <button type="button" className={link} onClick={() => retirar(s.termo)}>
                          Retirar
                        </button>
                        <button type="button" className={`${link} ml-4`} onClick={() => manter(s.termo)}>
                          Manter
                        </button>
                      </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-label="Dados trocados">
              <h3 className="font-semibold text-tinta">
                {r.mapa.length} {r.mapa.length === 1 ? 'dado trocado' : 'dados trocados'}, {total} {total === 1 ? 'ocorrência' : 'ocorrências'}
              </h3>
              <ul className="mt-1.5 divide-y divide-linha">
                {r.mapa.map((m) => (
                  <li key={m.marca} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="min-w-0 break-words">
                      <span className="text-tinta">{m.valor}</span>
                      <span className="block text-[12px] text-tinta-3">
                        {m.marca}, {m.vezes}×
                      </span>
                    </span>
                    {ehNome(m.tipo) && (
                      <button type="button" aria-label={`Manter ${m.valor}`} className={link} onClick={() => manter(m.valor)}>
                        Manter
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {escolhas.manter.length + escolhas.retirar.length > 0 && (
              <section aria-label="Suas escolhas">
                <h3 className="font-semibold text-tinta">Suas escolhas</h3>
                <ul className="mt-1.5 divide-y divide-linha">
                  {[...escolhas.manter.map((t) => [t, 'manter'] as const), ...escolhas.retirar.map((t) => [t, 'retirar'] as const)].map(([t, o]) => (
                    <li key={o + t} className="flex items-baseline justify-between gap-3 py-1.5">
                      <span className="min-w-0 break-words">
                        {t} <span className="text-tinta-3">({o})</span>
                      </span>
                      <button type="button" aria-label={`Desfazer ${t}`} className={link} onClick={() => desfazer(t)}>
                        Desfazer
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
