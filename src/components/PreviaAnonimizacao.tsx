import React, { useEffect, useMemo, useState } from 'react';
import { anonimizarPecas, type Anonimizacao, type Escolhas, type EntradaMapa } from '../../shared/anonimizacao';
import type { UploadedFileItem } from '../types/admissibility';
import { Botao, campo, Modal, Nota } from './ui';

const link = 'font-medium text-toga underline-offset-2 hover:underline';

/** Texto das peças com os dados trocados por marcas. Nada sai do navegador e o envio não muda. */
export const PreviaAnonimizacao: React.FC<{ files: UploadedFileItem[]; onClose: () => void }> = ({ files, onClose }) => {
  const [escolhas, setEscolhas] = useState<Escolhas>({ retirar: [], manter: [] });
  const [indice, setIndice] = useState(0);
  const [termo, setTermo] = useState('');
  const [r, setR] = useState<Anonimizacao | null>(null);
  const [erro, setErro] = useState('');
  const comTexto = useMemo(() => files.filter((f) => f.modo === 'texto' && f.textPreview), [files]);
  const semTexto = files.filter((f) => !comTexto.includes(f));

  useEffect(() => {
    // deixa a janela aparecer antes do cálculo, que pode levar um instante em peças longas
    const t = setTimeout(() => {
      try {
        setR(anonimizarPecas(comTexto.map((f) => ({ id: f.id, nome: f.name, papel: f.role, texto: f.textPreview! })), escolhas));
      } catch (e) {
        setErro((e as Error).message);
      }
    }, 30);
    return () => clearTimeout(t);
  }, [comTexto, escolhas]);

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

  const ehNome = (m: EntradaMapa) => ['RECORRENTE', 'RECORRIDO', 'PARTE', 'ADVOGADO', 'JULGADOR', 'EMPRESA', 'PESSOA'].includes(m.tipo);
  const total = r?.mapa.reduce((s, m) => s + m.vezes, 0) ?? 0;

  return (
    <Modal titulo="Prévia da anonimização" subtitulo="Em teste. O cálculo é feito neste navegador e o envio à IA ainda usa o texto original." largura="max-w-6xl" onClose={onClose}>
      {semTexto.length > 0 && (
        <div className="mb-4">
          <Nota tom="atencao">
            Sem prévia, porque {semTexto.length === 1 ? 'vai' : 'vão'} como PDF original ou ainda não {semTexto.length === 1 ? 'foi lido' : 'foram lidos'}: {semTexto.map((f) => f.name).join('; ')}.
          </Nota>
        </div>
      )}
      {erro && <p role="alert" className="text-sm text-obice">Não foi possível montar a prévia: {erro}</p>}
      {!r && !erro && <p role="status" className="text-sm text-tinta-3">{comTexto.length ? 'Procurando nomes e identificadores…' : 'Nenhuma peça com texto.'}</p>}
      {r && peca && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <select aria-label="Peça" className={campo} value={Math.min(indice, r.pecas.length - 1)} onChange={(e) => setIndice(Number(e.target.value))}>
              {comTexto.map((f, i) => (
                <option key={f.id} value={i}>
                  {f.name} ({r.pecas[i]?.trocas.length ?? 0} trocas)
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

            {r.suspeitas.length > 0 && (
              <section aria-label="Dúvidas">
                <h3 className="font-semibold text-atencao">Pode ser nome ({r.suspeitas.length})</h3>
                <ul className="mt-1.5 divide-y divide-linha">
                  {r.suspeitas
                    .filter((s) => !escolhas.manter.includes(s.termo))
                    .map((s) => (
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
                    {ehNome(m) && (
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
