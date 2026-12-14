import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Copy, ExternalLink, Library, Loader2, Pencil, Search, Trash2, X } from 'lucide-react';
import { ROTULO_DESTINO, type Destino } from '../../shared/assistente';
import type { Decisao, EdicaoDecisao, FiltroDecisoes, IndiceDecisoes } from '../../shared/decisoes';
import { DIPLOMAS, interpretarDispositivos, rotuloDispositivo, type Dispositivo } from '../../shared/dispositivos';
import { nuvem } from '../lib/nuvem';
import { Botao, campo, campoArea, campoSelect, dataHora, Folha, Marca, Modal, Nota, TituloSecao, type Tom } from './ui';

interface Props {
  usuario: { id: string; papel: 'admin' | 'assessor' } | null;
  onAbrirCaso: (id: string) => void;
  onClose: () => void;
}

const VAZIO: FiltroDecisoes = { dispositivo: '', lei: '', artigo: '', paragrafo: '', inciso: '', alinea: '', q: '', sumula: '', tema: '', desfecho: '', orgao: '', de: '', ate: '' };
const TOM: Record<Destino, Tom> = { ADMITIR: 'ok', INADMITIR: 'obice', NEGAR_SEGUIMENTO: 'obice', SOBRESTAR: 'atencao', RETRATACAO: 'atencao' };
const tomResultado = (d: Decisao): Tom => (d.desfechos.includes('ADMITIR') ? 'ok' : d.desfechos.some((x) => x === 'SOBRESTAR' || x === 'RETRATACAO') ? 'atencao' : 'obice');
const dataBr = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('/') : iso);
const milhar = (t: string) => {
  // "1046/STF" → "1.046/STF"; os do STJ vêm só com o número
  const [n = '', trib] = t.split('/');
  return `${n.length > 3 ? `${n.slice(0, -3)}.${n.slice(-3)}` : n}${trib ? `/${trib}` : ''}`;
};
const rotuloLei = (sigla: string) => DIPLOMAS.find((d) => d.sigla === sigla)?.nome ?? sigla;

const Rot: React.FC<{ htmlFor: string; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="mb-1 block text-[12px] font-medium text-tinta-3">
    {children}
  </label>
);

/** Chip de dispositivo: clicar pesquisa por ele. */
const Chip: React.FC<{ d: Dispositivo; onClick: () => void }> = ({ d, onClick }) => (
  <button type="button" onClick={onClick} title="Pesquisar por este dispositivo" className="num border border-linha-forte bg-folha px-2 py-0.5 text-[12px] text-tinta-2 hover:border-acento hover:text-acento">
    {rotuloDispositivo(d)}
  </button>
);

// --- Edição ---------------------------------------------------------------------------------------------------

const EdicaoModal: React.FC<{ d: Decisao; onClose: () => void; onSalvo: (d: Decisao) => void }> = ({ d, onClose, onSalvo }) => {
  const [questoes, setQuestoes] = useState(d.questoes.map((q) => ({ numero: q.numero, titulo: q.titulo, dispositivos: q.dispositivos })));
  const [palavras, setPalavras] = useState(d.palavrasChave.join(', '));
  const [observacao, setObservacao] = useState(d.observacao);
  const [ementa, setEmenta] = useState(d.ementa);
  const [minuta, setMinuta] = useState(d.minuta);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const salvar = async () => {
    setSalvando(true);
    setErro('');
    const e: EdicaoDecisao = {
      questoes,
      palavrasChave: palavras
        .split(/[,;\n]/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 20),
      observacao,
      ementa,
      minuta,
    };
    try {
      onSalvo(await nuvem.decisoes.atualizar(d.id, e));
    } catch (x) {
      setErro((x as Error).message);
      setSalvando(false);
    }
  };

  return (
    <Modal
      titulo="Editar decisão do banco"
      subtitulo={<span className="num">{d.numeroProcesso}</span>}
      onClose={onClose}
      largura="max-w-3xl"
      rodape={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {erro && <span className="mr-auto text-[13px] text-obice">{erro}</span>}
          <Botao variante="discreto" onClick={onClose}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar} disabled={salvando}>
            {salvando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Gravar
          </Botao>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        <Nota>As alterações valem só para o banco. Se o registro for reaberto e concluído de novo, a decisão é gerada outra vez a partir dele.</Nota>
        {questoes.map((q, i) => (
          <fieldset key={q.numero} className="space-y-2 border-l-2 border-linha-forte pl-3">
            <legend className="text-[13px] font-medium text-tinta-2">Questão {q.numero}</legend>
            <div>
              <Rot htmlFor={`ed-t-${q.numero}`}>Título</Rot>
              <input id={`ed-t-${q.numero}`} className={campo} value={q.titulo} onChange={(e) => setQuestoes((xs) => xs.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)))} />
            </div>
            <div>
              <Rot htmlFor={`ed-d-${q.numero}`}>Artigos tidos por violados</Rot>
              <input id={`ed-d-${q.numero}`} className={campo} value={q.dispositivos} onChange={(e) => setQuestoes((xs) => xs.map((x, j) => (j === i ? { ...x, dispositivos: e.target.value } : x)))} />
              <p className="mt-1 text-[12px] text-tinta-3">
                Entendido: {interpretarDispositivos(q.dispositivos).map((x) => rotuloDispositivo(x)).join('; ') || 'nenhum dispositivo reconhecido'}
              </p>
            </div>
          </fieldset>
        ))}
        <div>
          <Rot htmlFor="ed-p">Palavras-chave (separadas por vírgula)</Rot>
          <input id="ed-p" className={campo} value={palavras} onChange={(e) => setPalavras(e.target.value)} placeholder="Ex.: acidente de trânsito, juros de mora" />
        </div>
        <div>
          <Rot htmlFor="ed-o">Observação</Rot>
          <textarea id="ed-o" rows={2} className={campoArea} value={observacao} maxLength={2000} onChange={(e) => setObservacao(e.target.value)} />
        </div>
        <div>
          <Rot htmlFor="ed-e">Ementa do acórdão recorrido</Rot>
          <textarea id="ed-e" rows={4} className={campoArea} value={ementa} onChange={(e) => setEmenta(e.target.value)} />
        </div>
        <div>
          <Rot htmlFor="ed-m">Minuta</Rot>
          <textarea id="ed-m" rows={14} className={`${campoArea} font-[inherit]`} value={minuta} onChange={(e) => setMinuta(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
};

// --- Resultado -------------------------------------------------------------------------------------------------

const Cartao: React.FC<{
  d: Decisao;
  podeEditar: boolean;
  podeExcluir: boolean;
  onEditar: () => void;
  onExcluir: () => void;
  onAbrir: () => void;
  onDispositivo: (d: Dispositivo) => void;
  onSumula: (s: string) => void;
}> = ({ d, podeEditar, podeExcluir, onEditar, onExcluir, onAbrir, onDispositivo, onSumula }) => {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    await navigator.clipboard.writeText(d.minuta);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };
  return (
    <Folha as="article" className="p-5 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="num text-[15px] font-semibold text-tinta">{d.numeroProcesso}</p>
          <p className="text-[13px] text-tinta-3">
            {[d.orgao, d.dataAcordao && `acórdão de ${dataBr(d.dataAcordao)}`, d.alineas && `alínea${/e|,/.test(d.alineas) ? 's' : ''} ${d.alineas}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <Marca tom={tomResultado(d)} className="self-start">
          {d.resultado}
        </Marca>
      </header>

      <ol className="mt-4 divide-y divide-linha border-y border-linha">
        {d.questoes.map((q) => (
          <li key={q.numero} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-[14px] text-tinta">
                <span className="text-tinta-3">{q.numero}.</span> {q.titulo}
              </p>
              <span className="text-[12px] text-tinta-2">
                <span className={TOM[q.desfecho] === 'ok' ? 'text-ok' : TOM[q.desfecho] === 'atencao' ? 'text-atencao' : 'text-obice'}>{ROTULO_DESTINO[q.desfecho]}</span>
                {q.fundamentos.length > 0 && <span className="text-tinta-3"> · {q.fundamentos.join('; ')}</span>}
              </span>
            </div>
            {q.normas.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {q.normas.map((n, i) => (
                  <Chip key={i} d={n} onClick={() => onDispositivo(n)} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>

      {(d.sumulas.length > 0 || d.palavrasChave.length > 0) && (
        <div className="mt-3 flex flex-wrap gap-1.5 text-[12px]">
          {d.sumulas.map((s) => (
            <button key={s} type="button" onClick={() => onSumula(s)} className="bg-sup2 px-2 py-0.5 text-tinta-2 hover:text-acento" title="Pesquisar por esta súmula">
              {s}
            </button>
          ))}
          {d.palavrasChave.map((p) => (
            <span key={p} className="border border-dashed border-linha-forte px-2 py-0.5 text-tinta-3">
              {p}
            </span>
          ))}
        </div>
      )}
      {d.observacao && <p className="mt-3 border-l-2 border-ouro pl-3 text-[13px] text-tinta-2">{d.observacao}</p>}

      <details className="group mt-4">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-acento">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" /> Ver a minuta
        </summary>
        <div className="mt-3 max-h-[28rem] overflow-y-auto whitespace-pre-wrap border border-linha bg-papel p-4 text-[13px] leading-relaxed text-tinta">{d.minuta}</div>
      </details>

      <footer className="mt-4 flex flex-col gap-3 border-t border-linha pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[12px] text-tinta-3">
          Aprovada por {d.aprovadoPor.nome} em {dataHora(d.aprovadoEm)}
          {d.editadoPor && d.editadoEm ? `; editada por ${d.editadoPor.nome} em ${dataHora(d.editadoEm)}` : ''}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Botao tamanho="sm" variante="discreto" onClick={copiar}>
            {copiado ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copiado ? 'Copiada' : 'Copiar minuta'}
          </Botao>
          <Botao tamanho="sm" variante="discreto" onClick={onAbrir}>
            <ExternalLink className="size-3.5" /> Abrir registro
          </Botao>
          {podeEditar && (
            <Botao tamanho="sm" variante="discreto" onClick={onEditar}>
              <Pencil className="size-3.5" /> Editar
            </Botao>
          )}
          {podeExcluir && (
            <Botao tamanho="sm" variante="discreto" onClick={onExcluir} aria-label="Remover do banco">
              <Trash2 className="size-3.5" />
            </Botao>
          )}
        </div>
      </footer>
    </Folha>
  );
};

// --- Índice ---------------------------------------------------------------------------------------------------

const Indice: React.FC<{ indice: IndiceDecisoes; filtro: FiltroDecisoes; onFiltro: (p: Partial<FiltroDecisoes>) => void }> = ({ indice, filtro, onFiltro }) => {
  const ativo = 'font-semibold text-acento';
  return (
    <nav aria-label="Índice do banco" className="space-y-6 text-[13px]">
      <div>
        <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-tinta-3">Por lei e artigo</h3>
        {indice.leis.length === 0 && <p className="text-tinta-3">Sem dispositivos ainda.</p>}
        <ul className="space-y-1">
          {indice.leis.map((l) => (
            <li key={l.diploma}>
              <details open={filtro.lei === l.diploma} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-1 hover:text-acento">
                  <span className={filtro.lei === l.diploma ? ativo : 'text-tinta-2'} title={l.nome}>
                    <ChevronDown className="mr-1 inline size-3.5 -rotate-90 transition-transform group-open:rotate-0" />
                    {l.diploma === '?' ? 'Lei não indicada' : l.diploma}
                  </span>
                  <span className="num text-tinta-3">{l.n}</span>
                </summary>
                <div className="flex flex-wrap gap-1 py-1.5 pl-5">
                  {l.artigos.map((a) => (
                    <button
                      key={a.artigo}
                      type="button"
                      onClick={() => onFiltro({ lei: l.diploma === '?' ? '' : l.diploma, artigo: a.artigo, paragrafo: '', inciso: '', alinea: '', dispositivo: '' })}
                      className={`num border px-1.5 py-0.5 text-[12px] ${filtro.lei === l.diploma && filtro.artigo === a.artigo ? 'border-acento bg-acento text-white' : 'border-linha-forte bg-folha text-tinta-2 hover:border-acento'}`}
                    >
                      art. {milhar(a.artigo)} <span className="opacity-70">({a.n})</span>
                    </button>
                  ))}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
      {indice.sumulas.length > 0 && (
        <div>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-tinta-3">Por súmula</h3>
          <ul className="space-y-0.5">
            {indice.sumulas.map((s) => (
              <li key={s.sumula}>
                <button type="button" onClick={() => onFiltro({ sumula: filtro.sumula === s.sumula ? '' : s.sumula })} className={`flex w-full justify-between py-0.5 hover:text-acento ${filtro.sumula === s.sumula ? ativo : 'text-tinta-2'}`}>
                  <span>{s.sumula}</span>
                  <span className="num text-tinta-3">{s.n}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {indice.desfechos.length > 0 && (
        <div>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-tinta-3">Por desfecho</h3>
          <ul className="space-y-0.5">
            {indice.desfechos.map((x) => (
              <li key={x.desfecho}>
                <button type="button" onClick={() => onFiltro({ desfecho: filtro.desfecho === x.desfecho ? '' : x.desfecho })} className={`flex w-full justify-between py-0.5 hover:text-acento ${filtro.desfecho === x.desfecho ? ativo : 'text-tinta-2'}`}>
                  <span>{x.rotulo}</span>
                  <span className="num text-tinta-3">{x.n}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {indice.temas.length > 0 && (
        <div>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-tinta-3">Por tema</h3>
          <div className="flex flex-wrap gap-1">
            {indice.temas.map((t) => (
              <button key={t.tema} type="button" onClick={() => onFiltro({ tema: filtro.tema === t.tema ? '' : t.tema })} className={`num border px-1.5 py-0.5 text-[12px] ${filtro.tema === t.tema ? 'border-acento bg-acento text-white' : 'border-linha-forte bg-folha text-tinta-2'}`}>
                Tema {milhar(t.tema)} ({t.n})
              </button>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
};

// --- Tela -----------------------------------------------------------------------------------------------------

/** Banco de decisões aprovadas: pesquisa por dispositivo (lei, artigo, §, inciso, alínea), súmula, tema e texto. */
export const BancoDecisoesView: React.FC<Props> = ({ usuario, onAbrirCaso, onClose }) => {
  const [filtro, setFiltro] = useState<FiltroDecisoes>(VAZIO);
  const [indice, setIndice] = useState<IndiceDecisoes | null>(null);
  const [res, setRes] = useState<{ total: number; decisoes: Decisao[] } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState<Decisao | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    nuvem.decisoes.indice().then(setIndice).catch((e: Error) => setErro(e.message));
  }, [versao]);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    const t = setTimeout(() => {
      nuvem.decisoes
        .buscar(filtro)
        .then((r) => vivo && (setRes(r), setErro('')))
        .catch((e: Error) => vivo && setErro(e.message))
        .finally(() => vivo && setCarregando(false));
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [filtro, versao]);

  const mudar = (p: Partial<FiltroDecisoes>) => setFiltro((f) => ({ ...f, ...p }));
  const entendido = useMemo(() => (filtro.dispositivo.trim() ? interpretarDispositivos(filtro.dispositivo) : []), [filtro.dispositivo]);
  const filtrando = JSON.stringify(filtro) !== JSON.stringify(VAZIO);
  const leis = useMemo(() => {
    const presentes = new Set((indice?.leis ?? []).map((l) => l.diploma));
    return [...DIPLOMAS.map((d) => d.sigla), ...[...presentes].filter((s) => s !== '?' && !DIPLOMAS.some((d) => d.sigla === s))];
  }, [indice]);

  const porDispositivo = (d: Dispositivo) => {
    setFiltro({ ...VAZIO, lei: d.diploma === '?' ? '' : d.diploma, artigo: d.artigo, paragrafo: d.paragrafo ?? '', inciso: d.inciso ?? '', alinea: d.alinea ?? '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const excluir = async (d: Decisao) => {
    if (!window.confirm(`Remover do banco a decisão do processo ${d.numeroProcesso}? O registro de origem não é alterado.`)) return;
    try {
      await nuvem.decisoes.excluir(d.id);
      setVersao((v) => v + 1);
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-[13px] text-tinta-3">
            <Library className="size-4" /> Decisões aprovadas da 1ª Vice-Presidência
          </p>
          <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-[-0.02em] text-tinta">Banco de decisões</h1>
          <p className="mt-1 max-w-2xl text-[14px] text-tinta-2">
            Cada exame concluído entra aqui, sem o nome das partes. Pesquise por lei, artigo, parágrafo, inciso ou alínea, por súmula, tema, desfecho ou palavras.
          </p>
        </div>
        <Botao variante="discreto" onClick={onClose}>
          <ArrowLeft className="size-4" /> Voltar
        </Botao>
      </div>

      <Folha className="p-5 sm:p-6" aria-label="Pesquisa">
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div>
            <Rot htmlFor="f-disp">Dispositivo (como se escreve na decisão)</Rot>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-tinta-3" />
              <input id="f-disp" className={`${campo} pl-8`} value={filtro.dispositivo} onChange={(e) => mudar({ dispositivo: e.target.value })} placeholder="Ex.: art. 489, § 1º, IV, do CPC" />
            </div>
            {filtro.dispositivo.trim() && (
              <p className="mt-1 text-[12px] text-tinta-3">
                {entendido.length ? (
                  <>
                    Entendido: <span className="text-tinta-2">{entendido.map((d) => rotuloDispositivo(d)).join('; ')}</span>
                  </>
                ) : (
                  <span className="text-atencao">Nenhum dispositivo reconhecido. Escreva como “art. 1.022, II, do CPC”.</span>
                )}
              </p>
            )}
          </div>
          <div>
            <Rot htmlFor="f-q">Palavras (minuta, ementa, títulos, palavras-chave)</Rot>
            <input id="f-q" type="search" className={campo} value={filtro.q} onChange={(e) => mudar({ q: e.target.value })} placeholder="Ex.: juros de mora citação" />
          </div>
        </div>

        <fieldset className="mt-4">
          <legend className="mb-1 text-[12px] font-medium text-tinta-3">Ou monte o dispositivo por partes</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
            <select aria-label="Lei" className={`${campoSelect} col-span-2 sm:col-span-1`} value={filtro.lei} onChange={(e) => mudar({ lei: e.target.value })}>
              <option value="">Qualquer lei</option>
              {leis.map((s) => (
                <option key={s} value={s}>
                  {s === rotuloLei(s) ? s : `${s} — ${rotuloLei(s)}`}
                </option>
              ))}
            </select>
            <input aria-label="Artigo" className={campo} value={filtro.artigo} onChange={(e) => mudar({ artigo: e.target.value.replace(/[^\d.A-Za-z-]/g, '') })} placeholder="Artigo" inputMode="numeric" />
            <input aria-label="Parágrafo" className={campo} value={filtro.paragrafo} onChange={(e) => mudar({ paragrafo: e.target.value })} placeholder="§ (ou único)" />
            <input aria-label="Inciso" className={campo} value={filtro.inciso} onChange={(e) => mudar({ inciso: e.target.value.toUpperCase().replace(/[^IVXL]/g, '') })} placeholder="Inciso" />
            <input aria-label="Alínea" className={campo} value={filtro.alinea} maxLength={1} onChange={(e) => mudar({ alinea: e.target.value.toLowerCase().replace(/[^a-z]/g, '') })} placeholder="Alínea" />
          </div>
        </fieldset>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <Rot htmlFor="f-sum">Súmula</Rot>
            <select id="f-sum" className={campoSelect} value={filtro.sumula} onChange={(e) => mudar({ sumula: e.target.value })}>
              <option value="">Qualquer</option>
              {indice?.sumulas.map((s) => (
                <option key={s.sumula} value={s.sumula}>
                  {s.sumula}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Rot htmlFor="f-tema">Tema</Rot>
            <input id="f-tema" className={campo} value={filtro.tema} onChange={(e) => mudar({ tema: e.target.value.replace(/[^\d.]/g, '') })} placeholder="Nº do tema" inputMode="numeric" />
          </div>
          <div>
            <Rot htmlFor="f-des">Desfecho</Rot>
            <select id="f-des" className={campoSelect} value={filtro.desfecho} onChange={(e) => mudar({ desfecho: e.target.value as FiltroDecisoes['desfecho'] })}>
              <option value="">Qualquer</option>
              {(Object.keys(ROTULO_DESTINO) as Destino[]).map((d) => (
                <option key={d} value={d}>
                  {ROTULO_DESTINO[d]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Rot htmlFor="f-org">Órgão julgador</Rot>
            <select id="f-org" className={campoSelect} value={filtro.orgao} onChange={(e) => mudar({ orgao: e.target.value })}>
              <option value="">Qualquer</option>
              {indice?.orgaos.map((o) => (
                <option key={o.orgao} value={o.orgao}>
                  {o.orgao}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Rot htmlFor="f-de">Aprovadas a partir de</Rot>
            <input id="f-de" type="date" lang="pt-BR" className={campo} value={filtro.de} onChange={(e) => mudar({ de: e.target.value })} />
          </div>
          <div>
            <Rot htmlFor="f-ate">Aprovadas até</Rot>
            <input id="f-ate" type="date" lang="pt-BR" className={campo} value={filtro.ate} onChange={(e) => mudar({ ate: e.target.value })} />
          </div>
        </div>
        {filtrando && (
          <button type="button" onClick={() => setFiltro(VAZIO)} className="mt-3 inline-flex items-center gap-1 text-[13px] text-tinta-3 hover:text-tinta">
            <X className="size-3.5" /> Limpar a pesquisa
          </button>
        )}
      </Folha>

      {erro && <Nota tom="obice">{erro}</Nota>}

      <div className="grid gap-8 lg:grid-cols-12">
        <aside className="lg:col-span-3">{indice && <Indice indice={indice} filtro={filtro} onFiltro={mudar} />}</aside>
        <section className="space-y-4 lg:col-span-9" aria-labelledby="res-titulo">
          <div className="flex items-center justify-between border-b border-linha pb-2">
            <TituloSecao id="res-titulo">
              {res ? `${res.total} ${res.total === 1 ? 'decisão' : 'decisões'}` : 'Decisões'}
              {filtrando && res && <span className="text-[14px] font-normal text-tinta-3"> {res.total === 1 ? 'encontrada' : 'encontradas'}</span>}
            </TituloSecao>
            {carregando && <Loader2 className="size-4 animate-spin text-tinta-3" aria-label="Carregando" />}
          </div>
          {res && res.total === 0 && (
            <p className="py-6 text-sm text-tinta-3">
              {filtrando ? 'Nenhuma decisão atende à pesquisa.' : 'O banco ainda está vazio. Ao concluir um exame do assistente, a decisão aparece aqui.'}
            </p>
          )}
          {res?.decisoes.map((d) => (
            <Cartao
              key={d.id}
              d={d}
              podeEditar={usuario?.papel === 'admin' || usuario?.id === d.aprovadoPor.id}
              podeExcluir={usuario?.papel === 'admin'}
              onEditar={() => setEditando(d)}
              onExcluir={() => excluir(d)}
              onAbrir={() => onAbrirCaso(d.id)}
              onDispositivo={porDispositivo}
              onSumula={(s) => mudar({ sumula: s })}
            />
          ))}
          {res && res.total > res.decisoes.length && <p className="text-[13px] text-tinta-3">Mostrando as {res.decisoes.length} mais recentes. Refine a pesquisa para ver as demais.</p>}
        </section>
      </div>

      {editando && (
        <EdicaoModal
          d={editando}
          onClose={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            setVersao((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};
