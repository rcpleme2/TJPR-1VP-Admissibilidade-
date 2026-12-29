import { dataHoraBr } from '../../shared/datas';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, ExternalLink, FileDown, Pencil, Plus, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import {
  BLOCOS_CHECKLIST,
  ROTULO_PROVIDENCIA,
  ROTULO_RESULTADO_CAPITULO,
  ROTULO_SITUACAO,
  ROTULO_STATUS_VERIFICACAO,
  ROTULO_TIPO_RECURSO,
  PROVIDENCIAS,
  RESOLUCOES_VAZIAS,
  semMarcadores,
  type Afirmacao,
  type Destaque,
  type Resolucoes,
  type StatusVerificacao,
  type Providencia,
  type ResultadoAgente,
  type ResultadoCapitulo, dominioOficial } from '../../shared/agente';
import { Abas, Botao, campoArea, Folha, Marca, TituloSecao, type Tom } from './ui';
import { BaseTemasStj } from './BaseTemasStj';
import { formatarUsd } from '../../shared/custos';

type Aba = 'decisao' | 'checklist' | 'fontes';

interface Props {
  dados: ResultadoAgente;
  usuarioNome?: string;
  /** Resoluções manuais: o App refaz a consolidação com elas. */
  onResolucoes: (r: Resolucoes) => void;
  onMinuta: (texto: string | undefined) => void;
  onExportarPdf: () => void;
  onWord: () => void;
  onNovoExame: () => void;
}

export const tomProvidencia = (p: Providencia): Tom =>
  p === 'INDEFINIDO' ? 'atencao' : p.startsWith('ADMITIR') ? 'ok' : p === 'SOBRESTAR' || p === 'RETRATACAO' ? 'atencao' : 'obice';

const TOM_CAPITULO: Record<ResultadoCapitulo, Tom> = {
  ADMISSIVEL: 'ok',
  INADMISSIVEL: 'obice',
  NEGATIVA_SEGUIMENTO: 'obice',
  SOBRESTAMENTO: 'atencao',
  RETRATACAO: 'atencao',
  NAO_ANALISADO_ARRASTO: 'neutro',
  PENDENTE: 'atencao',
};

const COR_TOM: Record<Tom, string> = { ok: 'text-ok', atencao: 'text-atencao', obice: 'text-obice', neutro: 'text-tinta-3' };

/** Referência a uma afirmação ([A004]), colorida pelo estado na consolidação. */
const Ref: React.FC<{ id: string; dados: ResultadoAgente; onAbrir: (id: string) => void }> = ({ id, dados, onAbrir }) => {
  const e = dados.consolidacao.afirmacoes[id];
  const tom = !e ? 'text-obice border-obice/30' : e.utilizavel ? 'text-ok border-ok/30' : e.destaque === 'removida' ? 'text-obice border-obice/30' : 'text-atencao border-atencao/40';
  return (
    <button
      type="button"
      onClick={() => onAbrir(id)}
      title={!e ? 'Afirmação inexistente' : e.utilizavel ? 'Confirmada' : e.motivo}
      className={`num mx-0.5 inline-flex h-[18px] items-center rounded border px-1 align-[1px] font-sans text-[11px] font-medium leading-none hover:bg-tinta/[0.04] ${tom}`}
    >
      {id}
    </button>
  );
};

/** Minuta com os marcadores de fonte e os destaques da consolidação (⚠). */
function renderMinuta(texto: string, dados: ResultadoAgente, abrir: (id: string) => void): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /⚠ \[REMOVIDO: ([^\]]*)\]|⚠ \[NÃO CONFIRMADO: ([^\]]*)\] ([\s\S]*?) \[\/\]|\[#(A\d{3}(?:\s*[,;]\s*#?A\d{3})*)\]/g;
  let i = 0;
  let k = 0;
  for (const m of texto.matchAll(re)) {
    if (m.index! > i) out.push(texto.slice(i, m.index));
    if (m[1] !== undefined) {
      out.push(
        <span key={k++} className="mx-0.5 rounded bg-obice-fundo px-1.5 py-0.5 font-sans text-[12px] text-obice" title="Trecho removido na consolidação">
          ⚠ removido: {m[1]}
        </span>,
      );
    } else if (m[2] !== undefined) {
      out.push(
        <mark key={k++} className="rounded-sm bg-atencao-fundo px-0.5 text-tinta decoration-atencao/60 underline decoration-dotted underline-offset-4" title={`Não confirmado: ${m[2]}`}>
          {renderMinuta(m[3], dados, abrir)}
        </mark>,
      );
    } else {
      (m[4].match(/A\d{3}/g) ?? []).forEach((id) => out.push(<Ref key={k++} id={id} dados={dados} onAbrir={abrir} />));
    }
    i = m.index! + m[0].length;
  }
  if (i < texto.length) out.push(texto.slice(i));
  return out;
}

/** Botão que abre um campo de nota antes de registrar a decisão do assessor. */
const ComNota: React.FC<{ rotulo: string; variante?: 'primario' | 'secundario' | 'discreto'; onConfirmar: (nota: string) => void; dica?: string; abertoDeInicio?: boolean; onCancelar?: () => void }> = ({
  rotulo,
  variante = 'secundario',
  onConfirmar,
  dica,
  abertoDeInicio,
  onCancelar,
}) => {
  const [aberto, setAberto] = useState(Boolean(abertoDeInicio));
  const [nota, setNota] = useState('');
  if (!aberto)
    return (
      <Botao tamanho="sm" variante={variante} onClick={() => setAberto(true)}>
        {rotulo}
      </Botao>
    );
  return (
    <span className="flex w-full flex-wrap items-center gap-1.5">
      <input
        autoFocus
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (onConfirmar(nota.trim()), setAberto(false))}
        placeholder={dica ?? 'Nota (opcional): o que você conferiu'}
        className="h-8 min-w-[12rem] flex-1 rounded-md border border-linha-forte bg-folha px-2 text-[13px] focus:border-toga focus:outline-none"
      />
      <Botao tamanho="sm" variante="primario" onClick={() => (onConfirmar(nota.trim()), setAberto(false))}>
        {rotulo}
      </Botao>
      <Botao tamanho="sm" variante="discreto" onClick={() => (setAberto(false), onCancelar?.())}>
        Cancelar
      </Botao>
    </span>
  );
};

const quando = dataHoraBr;

const BARRA_TOM: Record<Tom, string> = { ok: 'bg-ok-barra', atencao: 'bg-atencao-barra', obice: 'bg-obice-barra', neutro: 'bg-neutro-barra' };
const SELO_SITUACAO = {
  PRONTO_PARA_REVISAO: { tom: 'ok' as Tom, icone: CheckCircle2 },
  REVISAO_COM_DESTAQUES: { tom: 'atencao' as Tom, icone: AlertTriangle },
  BLOQUEADO: { tom: 'obice' as Tom, icone: XCircle },
};
const idCapitulo = (rid: string, cid: string) => `cap-${rid}-${cid}`.replace(/[^\w-]/g, '_');
const irPara = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.classList.remove('destaque-alvo');
  void el.offsetWidth;
  el.classList.add('destaque-alvo');
};

/** Topo do exame: a proposta final de cada recurso e a trilha dos capítulos (cada trecho leva ao capítulo). */
const Veredito: React.FC<{ dados: ResultadoAgente }> = ({ dados }) => {
  const { analise, consolidacao } = dados;
  const s = consolidacao.situacao;
  const selo = SELO_SITUACAO[s];
  const caps = analise.recursos.flatMap((r) => {
    const c = consolidacao.recursos.find((x) => x.recurso_id === r.id);
    return r.capitulos.map((cap) => ({ r, cap, res: c?.capitulos.find((x) => x.id === cap.id)?.resultado ?? cap.resultado }));
  });
  const varios = analise.recursos.length > 1;
  return (
    <section aria-label="Proposta" className="border border-linha bg-folha px-5 pb-4 pt-5 shadow-[0_1px_2px_rgba(35,52,59,0.05)] sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[13px] font-medium text-tinta-3">Proposta</p>
          {analise.recursos.map((r) => {
            const c = consolidacao.recursos.find((x) => x.recurso_id === r.id);
            const prov = c?.providencia ?? r.providencia;
            return (
              <h2 key={r.id} className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-toga sm:text-[24px]">
                <span className="font-medium text-tinta-2">{ROTULO_TIPO_RECURSO[r.tipo]}: </span>
                {ROTULO_PROVIDENCIA[prov].toLowerCase()}
                {varios && r.recorrente ? <span className="text-[15px] font-normal text-tinta-3">, {r.recorrente}</span> : null}
              </h2>
            );
          })}
        </div>
        <Marca tom={selo.tom} icone={selo.icone}>
          {ROTULO_SITUACAO[s]}
        </Marca>
      </div>
      {caps.length > 0 && (
        <ol aria-label="Capítulos" className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-[3px] gap-y-3">
          {caps.map(({ r, cap, res }) => {
            const tom = TOM_CAPITULO[res];
            return (
              <li key={`${r.id}-${cap.id}`} className="min-w-0">
                <button type="button" onClick={() => irPara(idCapitulo(r.id, cap.id))} className="group block w-full text-left" title={cap.questao}>
                  <span aria-hidden className={`block h-1.5 transition-opacity group-hover:opacity-75 ${BARRA_TOM[tom]}`} />
                  <span className="mt-1.5 block truncate pr-2 text-[13px] font-medium text-tinta">
                    {cap.id}. {cap.questao}
                  </span>
                  <span className={`block text-[12px] ${COR_TOM[tom]}`}>{ROTULO_RESULTADO_CAPITULO[res]}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

/** Painel lateral: o andamento da revisão humana (inconsistências) e as saídas do exame. */
const Revisao: React.FC<{ dados: ResultadoAgente; onWord: () => void; onExportarPdf: () => void }> = ({ dados, onWord, onExportarPdf }) => {
  const d = dados.consolidacao.destaques;
  const feitas = d.filter((x) => x.resolvido).length;
  const abertas = d.filter((x) => !x.resolvido);
  return (
    <Folha as="div" className="p-5">
      <h3 className="text-[16px] font-semibold text-tinta">Sua revisão</h3>
      {d.length ? (
        <>
          <p className="num mt-2 text-sm text-tinta">
            {feitas} de {d.length} {d.length === 1 ? 'inconsistência resolvida' : 'inconsistências resolvidas'}
          </p>
          <div className="mt-2 h-1.5 bg-sup2" aria-hidden>
            <div className="h-full bg-ok-barra transition-[width] duration-300" style={{ width: `${(feitas / d.length) * 100}%` }} />
          </div>
          {abertas.length > 0 && (
            <ul className="mt-3 divide-y divide-linha border-t border-linha">
              {abertas.slice(0, 6).map((x) => (
                <li key={x.chave}>
                  <button type="button" onClick={() => irPara(`inc-${x.chave}`.replace(/[^\w-]/g, '_'))} className="flex w-full gap-2 py-2 text-left text-[13px] leading-snug text-tinta-2 hover:text-tinta">
                    <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-atencao" />
                    <span className="line-clamp-2">{x.texto}</span>
                  </button>
                </li>
              ))}
              {abertas.length > 6 && <li className="py-2 text-[13px] text-tinta-3">e mais {abertas.length - 6}</li>}
            </ul>
          )}
        </>
      ) : null}
      <p className="mt-3 text-[13px] leading-snug text-tinta-3">
        {abertas.length
          ? 'Resolva as inconsistências e confira os capítulos. A revisão humana é obrigatória.'
          : 'Nenhuma inconsistência aberta. Confira os capítulos e a minuta antes de usar.'}{' '}
        {dados.pesquisaWeb ? 'Fontes pesquisadas nos sites oficiais.' : 'Sem pesquisa nas fontes oficiais nesta análise: o que dependia delas ficou sem confirmação.'}
      </p>
      <div className="mt-4 flex flex-col gap-2">
        <Botao variante="primario" onClick={onWord}>
          <FileDown className="size-4" /> Baixar minuta em Word
        </Botao>
        <Botao onClick={onExportarPdf}>
          <Download className="size-4" /> Baixar relatório em PDF
        </Botao>
      </div>
    </Folha>
  );
};

/** Resposta do verificador em linguagem direta: concorda ou discorda do analista. */
export const RESPOSTA_PROVIDENCIA = { SUSTENTADA: 'Concorda', PARCIALMENTE_SUSTENTADA: 'Discorda em parte', NAO_SUSTENTADA: 'Discorda' } as const;
export function respostaAfirmacao(status?: StatusVerificacao): { rotulo: string; tom: Tom } {
  if (!status) return { rotulo: 'Não examinou', tom: 'atencao' };
  if (status === 'CONFIRMADO') return { rotulo: 'Concorda', tom: 'ok' };
  if (status === 'CONFIRMADO_COM_AJUSTE') return { rotulo: 'Concorda, com ajuste', tom: 'ok' };
  if (status === 'NAO_CONFIRMADO') return { rotulo: 'Não conseguiu conferir', tom: 'atencao' };
  return { rotulo: 'Discorda', tom: 'obice' };
}

const mil = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace('.', ',')} mil` : String(n));

/** Custo efetivo (uso informado pela API × tabela de preços) e a estimativa feita antes de analisar. */
const Custo: React.FC<{ dados: ResultadoAgente }> = ({ dados }) => {
  const [aberto, setAberto] = useState(false);
  const c = dados.meta.custo;
  if (!c) return null;
  const tot = c.chamadas.reduce((t, x) => ({ e: t.e + x.entrada + x.cacheGravado, l: t.l + x.cacheLido, s: t.s + x.saida, b: t.b + x.buscas, p: t.p + x.paginas }), { e: 0, l: 0, s: 0, b: 0, p: 0 });
  const dur = c.segundos ? `${Math.floor(c.segundos / 60)} min ${c.segundos % 60} s` : null;
  return (
    <div className="border border-linha bg-folha px-4 py-3 text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-tinta-2">
          <span className="font-medium text-tinta">Custo efetivo: {c.totalUsd !== null ? formatarUsd(c.totalUsd) : 'sem preço cadastrado para o modelo'}</span>
          {c.estimativa ? ` (estimado: ${formatarUsd(c.estimativa.minimo)} a ${formatarUsd(c.estimativa.maximo)})` : ''}
          {dur ? `; ${dur}` : ''}
          {[dados.meta.motores?.analista.provedor, dados.meta.motores?.verificador.provedor].includes('copilot') ? '. A etapa do Copilot não tem custo medido.' : ''}
        </p>
        <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className="text-toga underline-offset-2 hover:underline">
          {aberto ? 'Ocultar o detalhe' : 'Ver o detalhe'}
        </button>
      </div>
      <p className="mt-0.5 text-tinta-3">
        {mil(tot.e)} tokens de entrada, {mil(tot.l)} lidos do cache, {mil(tot.s)} de saída; {tot.b} {tot.b === 1 ? 'busca' : 'buscas'} e {tot.p} {tot.p === 1 ? 'página lida' : 'páginas lidas'}.
      </p>
      {aberto && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-[12px]">
            <thead className="text-tinta-3">
              <tr>
                {['Etapa', 'Modelo', 'Entrada', 'Cache lido', 'Saída', 'Buscas', 'Páginas', 'Custo'].map((h) => (
                  <th key={h} className="py-1 pr-3 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num text-tinta-2">
              {c.chamadas.map((x, i) => (
                <tr key={i} className="border-t border-linha">
                  <td className="py-1 pr-3">{x.etapa}</td>
                  <td className="py-1 pr-3">{x.modelo}</td>
                  <td className="py-1 pr-3">{mil(x.entrada + x.cacheGravado)}</td>
                  <td className="py-1 pr-3">{mil(x.cacheLido)}</td>
                  <td className="py-1 pr-3">{mil(x.saida)}</td>
                  <td className="py-1 pr-3">{x.buscas}</td>
                  <td className="py-1 pr-3">{x.paginas}</td>
                  <td className="py-1 pr-3">{x.usd !== null ? formatarUsd(x.usd) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[12px] text-tinta-3">
            A API informa o uso (tokens, cache, buscas e páginas); o valor é calculado com a tabela de preços do sistema (shared/custos.ts). O valor faturado aparece no painel do fornecedor.
          </p>
        </div>
      )}
    </div>
  );
};

const Lista: React.FC<{ titulo: string; itens: string[]; tom?: Tom }> = ({ titulo, itens, tom = 'neutro' }) =>
  itens.length ? (
    <div>
      <h4 className="text-[13px] font-medium text-tinta-2">{titulo}</h4>
      <ul className="mt-1.5 space-y-1">
        {itens.map((t, i) => (
          <li key={i} className="flex gap-2 text-[13px] leading-snug text-tinta-2">
            <span aria-hidden className={`mt-[6px] size-[6px] shrink-0 rounded-[1.5px] bg-current ${COR_TOM[tom]}`} />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

export const ResultadoAgenteView: React.FC<Props> = ({ dados, usuarioNome, onResolucoes, onMinuta, onExportarPdf, onWord, onNovoExame }) => {
  const [aba, setAba] = useState<Aba>('decisao');
  const [editando, setEditando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [soDestaques, setSoDestaques] = useState(false);
  const [definindo, setDefinindo] = useState<string | null>(null);
  const [escolha, setEscolha] = useState<Providencia>('ADMITIR');
  const [verResolvidas, setVerResolvidas] = useState(false);
  const { analise, consolidacao, verificacao, checagens } = dados;
  const minuta = dados.minutaEditada ?? consolidacao.minuta;
  const destaquesFontes = Object.values(consolidacao.afirmacoes).filter((e) => !e.utilizavel && !e.manual).length;
  // no caso de exemplo as resoluções funcionam, mas nada é gravado
  const exemplo = false;

  // --- resoluções manuais ---
  const res: Resolucoes = dados.resolucoes ?? RESOLUCOES_VAZIAS;
  const assinatura = () => ({ por: usuarioNome || 'Assessor', em: new Date().toISOString() });
  const sem = <T,>(r: Record<string, T>, k: string) => Object.fromEntries(Object.entries(r).filter(([x]) => x !== k));
  const resolverAfirmacao = (id: string, decisao: 'confirmar' | 'descartar', nota: string) => onResolucoes({ ...res, afirmacoes: { ...res.afirmacoes, [id]: { decisao, nota, ...assinatura() } } });
  const desfazerAfirmacao = (id: string) => onResolucoes({ ...res, afirmacoes: sem(res.afirmacoes, id) });
  const resolverInconsistencia = (chave: string, nota: string) => onResolucoes({ ...res, inconsistencias: { ...res.inconsistencias, [chave]: { nota, ...assinatura() } } });
  const desfazerInconsistencia = (chave: string) => onResolucoes({ ...res, inconsistencias: sem(res.inconsistencias, chave) });
  const definirProvidencia = (rid: string, providencia: Providencia, nota: string) => onResolucoes({ ...res, providencias: { ...res.providencias, [rid]: { providencia, nota, ...assinatura() } } });
  const desfazerProvidencia = (rid: string) => onResolucoes({ ...res, providencias: sem(res.providencias, rid) });
  const abertas = consolidacao.destaques.filter((d) => !d.resolvido);
  const resolvidas = consolidacao.destaques.filter((d) => d.resolvido);

  const abrirFonte = (id: string) => {
    setAba('fontes');
    setSoDestaques(false);
    setTimeout(() => document.getElementById(`af-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  };

  const nomeDoc = (ref?: string | null) => {
    const m = ref?.match(/DOC[-\s]?(\d+)/i);
    const d = m ? dados.documentos.find((x) => x.id === `DOC-${Number(m[1])}`) : undefined;
    return d ? `${d.id} (${d.nome})` : ref || 'documento não indicado';
  };

  const verif = useMemo(() => new Map((verificacao?.afirmacoes ?? []).map((v) => [v.id, v])), [verificacao]);
  const alertas = [...(analise.autoavaliacao?.alertas ?? []), ...(verificacao?.alertas ?? [])];

  const copiar = () => {
    navigator.clipboard.writeText(semMarcadores(minuta));
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  const abas: Array<{ id: Aba; rotulo: string; contagem?: number; alerta?: boolean }> = [
    { id: 'decisao', rotulo: 'Decisão' },
    { id: 'checklist', rotulo: 'Checklist' },
    { id: 'fontes', rotulo: 'Fontes', contagem: destaquesFontes || undefined, alerta: destaquesFontes > 0 },
  ];

  return (
    <div>
      <div className="sticky top-0 z-30 -mx-4 mb-8 mt-4 border-b border-linha bg-papel/95 px-4 backdrop-blur-sm sm:-mx-8 sm:px-8">
        <div className="flex items-center justify-between gap-4">
          <Abas rotulo="Seções do exame" itens={abas} ativa={aba} onChange={setAba} />
          <div className="flex shrink-0 items-center gap-1">
            <Botao tamanho="sm" variante="discreto" onClick={onExportarPdf}>
              <Download className="size-4" />
              <span className="hidden sm:inline">Exportar</span>
            </Botao>
            <Botao tamanho="sm" variante="discreto" onClick={onNovoExame} title="Começar outro exame (este fica gravado nos registros)">
              <Plus className="size-4" />
              <span className="hidden sm:inline">Novo exame</span>
            </Botao>
          </div>
        </div>
      </div>

      {aba === 'decisao' && (
        <div className="space-y-7">
          <Veredito dados={dados} />

          <div className="grid gap-7 lg:grid-cols-12">
          <div className="min-w-0 space-y-7 lg:col-span-8">
          {consolidacao.destaques.length > 0 && (
            <Folha aria-labelledby="inc-titulo" className="overflow-hidden">
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-linha px-6 py-4">
                <h3 id="inc-titulo" className="font-serif text-[18px] font-semibold text-tinta">
                  Inconsistências {abertas.length ? `a resolver (${abertas.length})` : 'resolvidas'}
                </h3>
                <p className="text-[13px] text-tinta-3">Cada decisão fica registrada com o seu nome, a data e a nota.</p>
              </header>
              {abertas.length > 0 && (
                <ul className="divide-y divide-linha">
                  {abertas.map((d) => (
                    <li key={d.chave} id={`inc-${d.chave}`.replace(/[^\w-]/g, '_')} className="scroll-mt-24 space-y-2 px-6 py-3.5">
                      <p className="text-sm leading-snug text-tinta">{d.texto}</p>
                      {!exemplo && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {d.tipo === 'afirmacao' && d.afirmacao_id ? (
                            <>
                              <ComNota rotulo="Confirmar (conferi)" onConfirmar={(n) => resolverAfirmacao(d.afirmacao_id!, 'confirmar', n)} />
                              <ComNota rotulo="Descartar" variante="discreto" onConfirmar={(n) => resolverAfirmacao(d.afirmacao_id!, 'descartar', n)} />
                              <button type="button" onClick={() => abrirFonte(d.afirmacao_id!)} className="text-[13px] text-toga underline-offset-2 hover:underline">
                                Ver a fonte
                              </button>
                            </>
                          ) : d.resolvivel ? (
                            <ComNota rotulo="Marcar como resolvida" onConfirmar={(n) => resolverInconsistencia(d.chave, n)} dica="Como foi resolvida (opcional)" />
                          ) : (
                            <p className="text-[13px] text-tinta-3">Resolva confirmando as fontes do capítulo ou definindo manualmente o resultado final do recurso.</p>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {resolvidas.length > 0 && (
                <div className="border-t border-linha px-6 py-3">
                  <button type="button" onClick={() => setVerResolvidas((v) => !v)} aria-expanded={verResolvidas} className="text-[13px] font-medium text-toga underline-offset-2 hover:underline">
                    {verResolvidas ? 'Ocultar' : 'Ver'} as {resolvidas.length} resolvidas
                  </button>
                  {verResolvidas && (
                    <ul className="mt-2 space-y-2">
                      {resolvidas.map((d) => {
                        const r = d.afirmacao_id ? res.afirmacoes[d.afirmacao_id] : res.inconsistencias[d.chave];
                        const pelaProvidencia = !r && d.recurso_id ? res.providencias[d.recurso_id] : undefined;
                        return (
                          <li key={d.chave} className="text-[13px] leading-snug text-tinta-2">
                            <span className="text-ok">✓ </span>
                            {d.texto}
                            {r && (
                              <span className="text-tinta-3">
                                {' '}
                                (por {r.por} em {quando(r.em)}
                                {r.nota && !d.afirmacao_id ? `: ${r.nota}` : ''}){' '}
                              </span>
                            )}
                            {pelaProvidencia && <span className="text-tinta-3"> (coberta pelo resultado final definido por {pelaProvidencia.por})</span>}
                            {r && !exemplo && (
                              <button
                                type="button"
                                onClick={() => (d.afirmacao_id ? desfazerAfirmacao(d.afirmacao_id) : desfazerInconsistencia(d.chave))}
                                className="font-medium text-toga underline-offset-2 hover:underline"
                              >
                                Desfazer
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </Folha>
          )}

          {analise.escopo_invalido && (
            <Folha className="p-6">
              <p className="font-serif text-[20px] font-semibold text-obice">Fora do escopo do agente</p>
              <p className="mt-2 text-sm text-tinta-2">{analise.motivo_escopo_invalido || 'O recurso não é cível ou é de Juizado Especial.'}</p>
            </Folha>
          )}

          {analise.recursos.map((r) => {
            const c = consolidacao.recursos.find((x) => x.recurso_id === r.id);
            const prov = c?.providencia ?? r.providencia;
            const mudou = c && (c.providenciaConsolidada ?? c.providencia) !== c.providenciaOriginal;
            const g = r.requisitos_globais;
            const classif = verificacao?.providencias.find((p) => p.recurso_id === r.id);
            const manual = res.providencias[r.id];
            return (
              <Folha key={r.id} aria-labelledby={`rec-${r.id}`} className="overflow-hidden">
                <header className="border-b border-linha px-6 py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <p id={`rec-${r.id}`} className="text-[13px] text-tinta-3">
                      {ROTULO_TIPO_RECURSO[r.tipo]}
                      {r.recorrente ? `, ${r.recorrente}` : ''}
                    </p>
                    {r.confianca && (
                      <p className="text-[13px] text-tinta-3" title={r.justificativa_confianca ?? undefined}>
                        Confiança do analista: {r.confianca === 'ALTO' ? 'alta' : r.confianca === 'MEDIO' ? 'média' : 'baixa'}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_1.3fr]">
                    <div className="rounded-md border border-linha px-3.5 py-3">
                      <p className="text-[12px] font-medium text-tinta-3">Analista</p>
                      <p className={`mt-1 font-serif text-[17px] font-semibold leading-snug ${COR_TOM[tomProvidencia(r.providencia)]}`}>{ROTULO_PROVIDENCIA[r.providencia]}</p>
                      {r.justificativa_confianca && <p className="mt-1 text-[12px] leading-snug text-tinta-3">{r.justificativa_confianca}</p>}
                    </div>
                    <div className="rounded-md border border-linha px-3.5 py-3">
                      <p className="text-[12px] font-medium text-tinta-3">Verificador</p>
                      {classif ? (
                        <>
                          <p className={`mt-1 font-serif text-[17px] font-semibold leading-snug ${classif.classificacao === 'SUSTENTADA' ? 'text-ok' : classif.classificacao === 'NAO_SUSTENTADA' ? 'text-obice' : 'text-atencao'}`}>
                            {RESPOSTA_PROVIDENCIA[classif.classificacao]}
                          </p>
                          <p className="mt-1 text-[12px] leading-snug text-tinta-2">
                            <span className="text-tinta-3">Fundamentos: </span>
                            {classif.motivo}
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-[13px] text-atencao">{verificacao ? 'Não classificou esta providência.' : dados.semVerificador ? 'Sem verificador: exame só com o analista.' : 'Verificação não concluída.'}</p>
                      )}
                    </div>
                    <div className={`rounded-md border px-3.5 py-3 ${c?.manual ? 'border-toga/50 bg-toga-claro/40' : 'border-linha-forte'}`}>
                      <p className="flex items-baseline justify-between gap-2 text-[12px] font-medium text-tinta-3">
                        <span>Resultado final</span>
                        {c?.manual && <span className="text-toga">definido manualmente</span>}
                      </p>
                      <p className={`mt-1 font-serif text-[22px] font-semibold leading-tight ${COR_TOM[tomProvidencia(prov)]}`}>{ROTULO_PROVIDENCIA[prov]}</p>
                      {manual ? (
                        <p className="mt-1 text-[12px] text-tinta-2">
                          Por {manual.por} em {quando(manual.em)}
                          {manual.nota ? `: ${manual.nota}` : ''}
                          {c?.providenciaConsolidada && c.providenciaConsolidada !== prov ? ` (a consolidação indicava “${ROTULO_PROVIDENCIA[c.providenciaConsolidada].toLowerCase()}”)` : ''}.{' '}
                          {!exemplo && (
                            <button type="button" onClick={() => desfazerProvidencia(r.id)} className="font-medium text-toga underline-offset-2 hover:underline">
                              Desfazer
                            </button>
                          )}
                        </p>
                      ) : (
                        mudou && <p className="mt-1 text-[12px] text-tinta-2">A consolidação não sustentou a proposta do analista.</p>
                      )}
                      {!exemplo && (
                        <div className="mt-2">
                          {definindo === r.id ? (
                            <div className="space-y-1.5">
                              <select
                                aria-label="Providência final"
                                value={escolha}
                                onChange={(e) => setEscolha(e.target.value as Providencia)}
                                className="h-8 w-full rounded-md border border-linha-forte bg-folha pl-2 pr-7 text-[13px] focus:border-toga focus:outline-none"
                              >
                                {PROVIDENCIAS.filter((p) => p !== 'INDEFINIDO').map((p) => (
                                  <option key={p} value={p}>
                                    {ROTULO_PROVIDENCIA[p]}
                                  </option>
                                ))}
                              </select>
                              <ComNota
                                rotulo="Definir"
                                variante="primario"
                                abertoDeInicio
                                onCancelar={() => setDefinindo(null)}
                                dica="Fundamento da decisão do assessor"
                                onConfirmar={(nota) => {
                                  definirProvidencia(r.id, escolha, nota);
                                  setDefinindo(null);
                                }}
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEscolha(prov === 'INDEFINIDO' ? r.providencia : prov);
                                setDefinindo(r.id);
                              }}
                              className="text-[13px] font-medium text-toga underline-offset-2 hover:underline"
                            >
                              {manual ? 'Alterar' : 'Definir manualmente'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-[13px]">
                    {g?.topico_relevancia && g.topico_relevancia !== 'NAO_SE_APLICA' && (
                      <div>
                        <dt className="inline text-tinta-3">Tópico de relevância: </dt>
                        <dd className="inline text-tinta">{g.topico_relevancia.toLowerCase().replace(/_/g, ' ')}</dd>
                      </div>
                    )}
                    {g?.preliminar_rg && g.preliminar_rg !== 'NAO_SE_APLICA' && (
                      <div>
                        <dt className="inline text-tinta-3">Preliminar de repercussão geral: </dt>
                        <dd className="inline text-tinta">{g.preliminar_rg.toLowerCase().replace(/_/g, ' ')}</dd>
                      </div>
                    )}
                    {g?.cabimento && (
                      <div className="basis-full">
                        <dt className="inline text-tinta-3">Cabimento: </dt>
                        <dd className="inline text-tinta-2">{g.cabimento}</dd>
                      </div>
                    )}
                  </dl>
                </header>

                <ol className="divide-y divide-linha">
                  {r.capitulos.map((cap) => {
                    const cc = c?.capitulos.find((x) => x.id === cap.id);
                    const resCap = cc?.resultado ?? cap.resultado;
                    return (
                      <li key={cap.id} id={idCapitulo(r.id, cap.id)} className="scroll-mt-24 grid gap-x-6 gap-y-2 px-6 py-4 md:grid-cols-[minmax(0,1fr)_13rem]">
                        <div className="min-w-0">
                          <p className="text-[12px] text-tinta-3">
                            {cap.id}
                            {cap.alineas?.length ? `, alínea ${cap.alineas.join(', ')}` : ''}
                            {cap.localizacao_no_recurso ? `, ${cap.localizacao_no_recurso}` : ''}
                          </p>
                          <p className="mt-0.5 text-[15px] font-medium leading-snug text-tinta">{cap.questao}</p>
                          {cap.dispositivos_indicados?.length ? <p className="mt-0.5 text-[13px] text-tinta-3">{cap.dispositivos_indicados.join('; ')}</p> : null}
                          {cap.tese_aplicada && (
                            <p className="mt-2 text-[13px] leading-snug text-tinta-2">
                              <span className="text-tinta-3">Tese aplicada: </span>
                              {cap.tese_aplicada}
                            </p>
                          )}
                          {(cap.obices ?? []).length > 0 && (
                            <ul className="mt-2 space-y-1">
                              {cap.obices!.map((o, i) => (
                                <li key={i} className="text-[13px] leading-snug text-tinta-2">
                                  <span className="text-obice">Óbice: </span>
                                  {o.descricao}
                                  {o.fundamento_legal ? ` (${o.fundamento_legal})` : ''}
                                  {o.afirmacoes_ids.map((id) => (
                                    <Ref key={id} id={id} dados={dados} onAbrir={abrirFonte} />
                                  ))}
                                </li>
                              ))}
                            </ul>
                          )}
                          {(cap.afirmacoes_ids_essenciais ?? []).length > 0 && (
                            <p className="mt-1.5 text-[12px] text-tinta-3">
                              Apoio:
                              {cap.afirmacoes_ids_essenciais!.map((id) => (
                                <Ref key={id} id={id} dados={dados} onAbrir={abrirFonte} />
                              ))}
                            </p>
                          )}
                        </div>
                        <dl className="space-y-1 text-[12px] md:text-right">
                          <div>
                            <dt className="inline text-tinta-3">Analista: </dt>
                            <dd className="inline text-tinta-2">{ROTULO_RESULTADO_CAPITULO[cap.resultado]}</dd>
                          </div>
                          {(() => {
                            const ids = [...new Set([...(cap.obices ?? []).flatMap((o) => o.afirmacoes_ids), ...(cap.afirmacoes_ids_essenciais ?? [])])];
                            if (!ids.length) return null;
                            const conf = ids.filter((id) => ['CONFIRMADO', 'CONFIRMADO_COM_AJUSTE'].includes(verif.get(id)?.status ?? '')).length;
                            return (
                              <div>
                                <dt className="inline text-tinta-3">Verificador: </dt>
                                <dd className={`inline ${conf === ids.length ? 'text-ok' : 'text-atencao'}`}>
                                  {conf === ids.length ? 'concorda' : 'discorda'} ({conf} de {ids.length} {ids.length === 1 ? 'fonte confirmada' : 'fontes confirmadas'})
                                </dd>
                              </div>
                            );
                          })()}
                          <div className="pt-0.5">
                            <dt className="sr-only">Resultado final: </dt>
                            <dd>
                              <Marca tom={TOM_CAPITULO[resCap]}>{ROTULO_RESULTADO_CAPITULO[resCap]}</Marca>
                            </dd>
                          </div>
                          {cc && cc.obicesDescartados > 0 && <dd className="text-atencao">{cc.obicesDescartados} {cc.obicesDescartados === 1 ? 'óbice sem fonte confirmada' : 'óbices sem fonte confirmada'}</dd>}
                        </dl>
                      </li>
                    );
                  })}
                </ol>
              </Folha>
            );
          })}

          {(analise.contrarrazoes_preliminares ?? []).length > 0 && (
            <Folha className="p-6">
              <TituloSecao as="h3" className="!text-[17px]">
                Preliminares das contrarrazões
              </TituloSecao>
              <ul className="mt-3 divide-y divide-linha">
                {analise.contrarrazoes_preliminares!.map((p, i) => (
                  <li key={i} className="py-3 text-sm">
                    <p className="font-medium text-tinta">{p.preliminar}</p>
                    <p className="mt-0.5 text-tinta-2">
                      {p.resposta}
                      {(p.afirmacoes_ids ?? []).map((id) => (
                        <Ref key={id} id={id} dados={dados} onAbrir={abrirFonte} />
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            </Folha>
          )}

          </div>
          <aside className="space-y-4 self-start lg:sticky lg:top-20 lg:col-span-4">
            <Revisao dados={dados} onWord={onWord} onExportarPdf={onExportarPdf} />
            <Custo dados={dados} />
          </aside>
          </div>

          <Folha aria-labelledby="minuta-titulo" className="p-6 sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <TituloSecao id="minuta-titulo">Minuta</TituloSecao>
                <p className="mt-1 text-[13px] text-tinta-3">
                  {dados.minutaEditada !== undefined ? 'Editada pelo assessor.' : 'Consolidada: trechos sem fonte confirmada aparecem removidos ou marcados.'} As referências levam à fonte.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Botao tamanho="sm" variante={editando ? 'primario' : 'secundario'} onClick={() => setEditando((v) => !v)} aria-pressed={editando}>
                  {editando ? <Check className="size-4" /> : <Pencil className="size-3.5" />}
                  {editando ? 'Concluir' : 'Editar'}
                </Botao>
                {dados.minutaEditada !== undefined && (
                  <Botao tamanho="sm" variante="discreto" onClick={() => onMinuta(undefined)} title="Voltar à minuta consolidada">
                    <RotateCcw className="size-3.5" /> Restaurar
                  </Botao>
                )}
                <Botao tamanho="sm" variante="discreto" onClick={copiar}>
                  {copiado ? <Check className="size-4 text-ok" /> : <Copy className="size-3.5" />}
                  {copiado ? 'Copiada' : 'Copiar'}
                </Botao>
                <Botao tamanho="sm" variante="discreto" onClick={onWord}>
                  <FileDown className="size-4" /> Word
                </Botao>
              </div>
            </div>
            {analise.minuta.ementa && <p className="mt-5 max-w-[46rem] border-l-2 border-acento bg-bege px-4 py-3 text-[14px] leading-relaxed text-tinta-2">{analise.minuta.ementa}</p>}
            {editando ? (
              <textarea aria-label="Texto da minuta" value={minuta} rows={24} onChange={(e) => onMinuta(e.target.value)} className={`${campoArea} mt-5 font-serif text-[15px] leading-[1.7]`} />
            ) : (
              <div className="mt-5 max-w-[46rem] whitespace-pre-line text-justify text-[15px] leading-[1.7] text-tinta [hyphens:auto]">{renderMinuta(minuta, dados, abrirFonte)}</div>
            )}
          </Folha>

          {(alertas.length > 0 || analise.autoavaliacao) && (
            <Folha className="space-y-5 p-6">
              <TituloSecao as="h3" className="!text-[17px]">
                Alertas e autoavaliação do analista
              </TituloSecao>
              {alertas.length > 0 && (
                <div className="rounded-md bg-obice-fundo px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[13px] font-medium text-obice">
                    <ShieldAlert className="size-3.5" /> Alertas (inclusive instruções embutidas nos documentos)
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[13px] text-tinta-2">
                    {alertas.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Lista titulo="Pendências apontadas pelo analista" itens={analise.autoavaliacao?.pendencias ?? []} />
              <Lista titulo="Riscos de reforma em agravo" itens={analise.autoavaliacao?.riscos ?? []} />
              <Lista titulo="Fontes problemáticas" itens={analise.autoavaliacao?.fontes_problematicas ?? []} />
            </Folha>
          )}
        </div>
      )}

      {aba === 'checklist' && (
        <div className="space-y-8">
          {Object.entries(BLOCOS_CHECKLIST).map(([letra, titulo]) => {
            const itens = analise.checklist.filter((i) => i.codigo.toUpperCase().startsWith(letra));
            if (!itens.length) return null;
            return (
              <Folha key={letra} aria-labelledby={`bl-${letra}`}>
                <h3 id={`bl-${letra}`} className="border-b border-linha px-6 py-4 font-serif text-[18px] font-semibold text-tinta">
                  {letra}. {titulo}
                </h3>
                <ul className="divide-y divide-linha">
                  {itens.map((it, i) => {
                    const tom: Tom = it.status === 'ATENDIDO' ? 'ok' : it.status === 'NAO_ATENDIDO' ? 'obice' : it.status === 'PENDENTE' ? 'atencao' : 'neutro';
                    return (
                      <li key={i} className="grid gap-x-5 gap-y-1 px-6 py-3.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_9rem]">
                        <p className="num text-sm font-semibold text-tinta">{it.codigo}</p>
                        <div className="min-w-0 text-sm leading-snug text-tinta-2">
                          {(it.recurso_id || it.capitulo_id) && <p className="text-[12px] text-tinta-3">{[it.recurso_id, it.capitulo_id].filter(Boolean).join(' · ')}</p>}
                          <p>
                            {it.fundamentacao}
                            {(it.afirmacoes_ids ?? []).map((id) => (
                              <Ref key={id} id={id} dados={dados} onAbrir={abrirFonte} />
                            ))}
                          </p>
                        </div>
                        <div className="sm:text-right">
                          <Marca tom={tom}>{it.status.toLowerCase().replace(/_/g, ' ').replace('nao', 'não').replace('analisado arrasto', 'analisado (arrasto)')}</Marca>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Folha>
            );
          })}
        </div>
      )}

      {aba === 'fontes' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-tinta-2">
              {analise.afirmacoes.length} afirmações; {destaquesFontes} sem confirmação ou descartadas. Utilizável é a confirmada pelo verificador independente (e, se for da web, com fonte oficial) ou conferida por você.
            </p>
            <label className="flex items-center gap-2 text-[13px] text-tinta-2">
              <input type="checkbox" checked={soDestaques} onChange={(e) => setSoDestaques(e.target.checked)} />
              Só as com destaque
            </label>
          </div>
          <Folha>
            <ul className="divide-y divide-linha">
              {analise.afirmacoes
                .filter((a) => !soDestaques || (!consolidacao.afirmacoes[a.id]?.utilizavel && !consolidacao.afirmacoes[a.id]?.manual))
                .map((a: Afirmacao) => {
                  const e = consolidacao.afirmacoes[a.id];
                  const ch = checagens.afirmacoes[a.id] ?? {};
                  const v = verif.get(a.id);
                  const estado: [Tom, string] = e?.utilizavel ? ['ok', e.manual ? 'Utilizável (manual)' : 'Utilizável'] : e?.destaque === 'removida' ? ['obice', e.manual ? 'Descartada (manual)' : 'Descartada'] : ['atencao', 'Não confirmada'];
                  const trecho = a.tipo_origem === 'AUTOS' ? a.autos?.trecho_literal : a.web?.trecho_literal;
                  return (
                    <li key={a.id} id={`af-${a.id}`} className="scroll-mt-24 px-6 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <p className="text-sm font-medium text-tinta">
                          <span className="num mr-2 text-tinta-3">{a.id}</span>
                          {a.texto}
                        </p>
                        <Marca tom={estado[0]}>{estado[1]}</Marca>
                      </div>
                      <div className="mt-2 grid gap-3 md:grid-cols-2">
                        <div className="rounded-md bg-papel/70 px-3 py-2.5">
                          <p className="text-[12px] font-medium text-tinta-3">Analista</p>
                          <p className="mt-0.5 text-[13px] text-tinta-2">
                            {a.tipo_origem === 'AUTOS' ? (
                              <>
                                Autos: {nomeDoc(a.autos?.documento)}
                                {a.autos?.localizacao ? `, ${a.autos.localizacao}` : ''}
                              </>
                            ) : a.web?.url ? (
                              <a href={a.web.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-toga underline-offset-2 hover:underline">
                                {(() => {
                                  try {
                                    return new URL(a.web.url).hostname;
                                  } catch {
                                    return a.web.url;
                                  }
                                })()}
                                <ExternalLink className="size-3" />
                              </a>
                            ) : (
                              'Fonte web sem endereço'
                            )}
                            {a.web?.data_consulta ? `, consultada em ${a.web.data_consulta}` : ''}
                          </p>
                          {trecho && <q className="mt-1.5 block font-serif text-[14px] leading-relaxed text-tinta-2">{trecho}</q>}
                        </div>
                        <div className="rounded-md bg-papel/70 px-3 py-2.5">
                          <p className="text-[12px] font-medium text-tinta-3">Verificador</p>
                          {dados.semVerificador && !v ? (
                            <p className="mt-0.5 text-[13px] text-tinta-3">Sem verificador (exame só com o analista).</p>
                          ) : (
                            <p className={`mt-0.5 text-[13px] font-medium ${COR_TOM[respostaAfirmacao(v?.status).tom]}`}>{respostaAfirmacao(v?.status).rotulo}</p>
                          )}
                          {(v?.observacao || (v && !['CONFIRMADO', 'CONFIRMADO_COM_AJUSTE'].includes(v.status))) && (
                            <p className="mt-0.5 text-[13px] leading-snug text-tinta-2">
                              <span className="text-tinta-3">Fundamentos: </span>
                              {v && !['CONFIRMADO', 'CONFIRMADO_COM_AJUSTE'].includes(v.status) ? `${ROTULO_STATUS_VERIFICACAO[v.status]}. ` : ''}
                              {v?.observacao}
                            </p>
                          )}
                          {v?.correcao && <p className="mt-0.5 text-[13px] text-atencao">Correção: {v.correcao}</p>}
                          {v?.url_confirmacao_independente && !dominioOficial(v.url_confirmacao_independente) && (
                            <p className="mt-0.5 break-all text-[12px] text-atencao">Confirmação indicada em endereço não oficial: {v.url_confirmacao_independente}</p>
                          )}
                          {v?.url_confirmacao_independente && dominioOficial(v.url_confirmacao_independente) && (
                            <a href={v.url_confirmacao_independente} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-toga underline-offset-2 hover:underline">
                              Confirmação independente ({new URL(v.url_confirmacao_independente).hostname}) <ExternalLink className="size-3" />
                            </a>
                          )}
                          <p className="mt-1 text-[12px] text-tinta-3">
                            {ch.dominio ? `Domínio ${ch.dominio === 'oficial' ? 'oficial' : ch.dominio === 'sem_url' ? 'sem endereço' : 'não oficial'}. ` : ''}
                            {ch.baseStj ? 'Conferida na base oficial de temas do STJ.' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                        {e?.manual ? (
                          <span className="text-toga">
                            {e.motivo}{' '}
                            {!exemplo && (
                              <button type="button" onClick={() => desfazerAfirmacao(a.id)} className="font-medium underline-offset-2 hover:underline">
                                Desfazer
                              </button>
                            )}
                          </span>
                        ) : (
                          <>
                            {e && !e.utilizavel && e.motivo && <span className="text-atencao">{e.motivo}</span>}
                            {!exemplo && (
                              <span className="flex flex-wrap gap-1.5">
                                {!e?.utilizavel && <ComNota rotulo="Confirmar (conferi)" onConfirmar={(n) => resolverAfirmacao(a.id, 'confirmar', n)} />}
                                <ComNota rotulo="Descartar" variante="discreto" onConfirmar={(n) => resolverAfirmacao(a.id, 'descartar', n)} />
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
            </ul>
          </Folha>

          <BaseTemasStj sugestoes={[]} baseEm={dados.meta.baseStjEm} incluidos={new Set()} onIncluir={() => {}} somenteConsulta />
        </div>
      )}
    </div>
  );
};
