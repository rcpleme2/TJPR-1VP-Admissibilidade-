import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, ExternalLink, FileDown, Pencil, Plus, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import {
  BLOCOS_CHECKLIST,
  ROTULO_PROVIDENCIA,
  ROTULO_RESULTADO_CAPITULO,
  ROTULO_SITUACAO,
  ROTULO_STATUS_VERIFICACAO,
  ROTULO_TIPO_RECURSO,
  semMarcadores,
  type Afirmacao,
  type Providencia,
  type ResultadoAgente,
  type ResultadoCapitulo,
} from '../../shared/agente';
import { Abas, Botao, campoArea, Folha, Marca, TituloSecao, type Tom } from './ui';
import { BaseTemasStj } from './BaseTemasStj';

type Aba = 'decisao' | 'checklist' | 'fontes';

interface Props {
  dados: ResultadoAgente;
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

const Situacao: React.FC<{ dados: ResultadoAgente }> = ({ dados }) => {
  const s = dados.consolidacao.situacao;
  const cor = s === 'PRONTO_PARA_REVISAO' ? 'border-ok/30 bg-ok-fundo text-ok' : s === 'REVISAO_COM_DESTAQUES' ? 'border-atencao/30 bg-atencao-fundo text-atencao' : 'border-obice/30 bg-obice-fundo text-obice';
  const Icone = s === 'PRONTO_PARA_REVISAO' ? CheckCircle2 : s === 'REVISAO_COM_DESTAQUES' ? AlertTriangle : XCircle;
  const n = dados.consolidacao.destaques.length;
  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${cor}`}>
      <Icone className="mt-0.5 size-5 shrink-0" />
      <div className="text-sm">
        <p className="font-semibold">{ROTULO_SITUACAO[s]}</p>
        <p className="mt-0.5 text-[13px] text-tinta-2">
          {n ? `${n} ${n === 1 ? 'destaque' : 'destaques'} para conferir.` : 'Nenhum destaque; a revisão humana continua obrigatória.'}{' '}
          {dados.pesquisaWeb ? 'Fontes pesquisadas nos sites oficiais.' : 'Sem pesquisa nas fontes oficiais nesta análise (motor sem pesquisa): o que dependia delas ficou sem confirmação.'}
        </p>
      </div>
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

export const ResultadoAgenteView: React.FC<Props> = ({ dados, onMinuta, onExportarPdf, onWord, onNovoExame }) => {
  const [aba, setAba] = useState<Aba>('decisao');
  const [editando, setEditando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [soDestaques, setSoDestaques] = useState(false);
  const { analise, consolidacao, verificacao, checagens } = dados;
  const minuta = dados.minutaEditada ?? consolidacao.minuta;
  const destaquesFontes = Object.values(consolidacao.afirmacoes).filter((e) => !e.utilizavel).length;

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
        <div className="space-y-8">
          <Situacao dados={dados} />

          {analise.escopo_invalido && (
            <Folha className="p-6">
              <p className="font-serif text-[20px] font-semibold text-obice">Fora do escopo do agente</p>
              <p className="mt-2 text-sm text-tinta-2">{analise.motivo_escopo_invalido || 'O recurso não é cível ou é de Juizado Especial.'}</p>
            </Folha>
          )}

          {analise.recursos.map((r) => {
            const c = consolidacao.recursos.find((x) => x.recurso_id === r.id);
            const prov = c?.providencia ?? r.providencia;
            const mudou = c && c.providencia !== c.providenciaOriginal;
            const g = r.requisitos_globais;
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
                        Confiança {r.confianca === 'ALTO' ? 'alta' : r.confianca === 'MEDIO' ? 'média' : 'baixa'}
                        {c?.classificacaoVerificador ? `; verificador: ${c.classificacaoVerificador === 'SUSTENTADA' ? 'sustentada' : c.classificacaoVerificador === 'PARCIALMENTE_SUSTENTADA' ? 'parcialmente sustentada' : 'não sustentada'}` : ''}
                      </p>
                    )}
                  </div>
                  <p className={`mt-1 font-serif text-[26px] font-semibold leading-tight ${COR_TOM[tomProvidencia(prov)]}`}>{ROTULO_PROVIDENCIA[prov]}</p>
                  {mudou && <p className="mt-1 text-[13px] text-tinta-2">O analista propôs “{ROTULO_PROVIDENCIA[c!.providenciaOriginal].toLowerCase()}”; a consolidação não a sustentou.</p>}
                  {c?.capituloQueJustifica && prov.startsWith('ADMITIR') && <p className="mt-1 text-[13px] text-tinta-2">Admissão pelo capítulo {c.capituloQueJustifica}; os demais sobem por arrasto (Súmulas 292 e 528/STF).</p>}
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
                    const res = cc?.resultado ?? cap.resultado;
                    return (
                      <li key={cap.id} className="grid gap-x-6 gap-y-2 px-6 py-4 md:grid-cols-[minmax(0,1fr)_11rem]">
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
                        <div className="md:text-right">
                          <Marca tom={TOM_CAPITULO[res]}>{ROTULO_RESULTADO_CAPITULO[res]}</Marca>
                          {res !== cap.resultado && <p className="mt-0.5 text-[12px] text-tinta-3 line-through">{ROTULO_RESULTADO_CAPITULO[cap.resultado]}</p>}
                          {cc && cc.obicesDescartados > 0 && (
                            <p className="mt-0.5 text-[12px] text-atencao">
                              {cc.obicesDescartados} {cc.obicesDescartados === 1 ? 'óbice sem fonte confirmada' : 'óbices sem fonte confirmada'}
                            </p>
                          )}
                        </div>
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
            {analise.minuta.ementa && <p className="mt-5 max-w-[46rem] border-l-2 border-toga/40 pl-4 font-serif text-[15px] italic leading-relaxed text-tinta-2">{analise.minuta.ementa}</p>}
            {editando ? (
              <textarea aria-label="Texto da minuta" value={minuta} rows={24} onChange={(e) => onMinuta(e.target.value)} className={`${campoArea} mt-5 font-serif text-[15px] leading-[1.7]`} />
            ) : (
              <div className="mt-5 max-w-[46rem] whitespace-pre-line text-justify font-serif text-[16px] leading-[1.75] text-tinta [hyphens:auto]">{renderMinuta(minuta, dados, abrirFonte)}</div>
            )}
          </Folha>

          {(alertas.length > 0 || consolidacao.destaques.length > 0 || analise.autoavaliacao) && (
            <Folha className="space-y-5 p-6">
              <TituloSecao as="h3" className="!text-[17px]">
                Destaques, alertas e autoavaliação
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
              <Lista titulo="Destaques da consolidação" itens={consolidacao.destaques} tom="atencao" />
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
              {analise.afirmacoes.length} afirmações; {destaquesFontes} sem confirmação ou descartadas. Utilizável é a que passou nas checagens por código e foi confirmada pelo verificador.
            </p>
            <label className="flex items-center gap-2 text-[13px] text-tinta-2">
              <input type="checkbox" checked={soDestaques} onChange={(e) => setSoDestaques(e.target.checked)} />
              Só as com destaque
            </label>
          </div>
          <Folha>
            <ul className="divide-y divide-linha">
              {analise.afirmacoes
                .filter((a) => !soDestaques || !consolidacao.afirmacoes[a.id]?.utilizavel)
                .map((a: Afirmacao) => {
                  const e = consolidacao.afirmacoes[a.id];
                  const ch = checagens.afirmacoes[a.id] ?? {};
                  const v = verif.get(a.id);
                  const estado: [Tom, string] = e?.utilizavel ? ['ok', 'Utilizável'] : e?.destaque === 'removida' ? ['obice', 'Descartada'] : ['atencao', 'Não confirmada'];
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
                      <p className="mt-1 text-[13px] text-tinta-3">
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
                      {trecho && <q className="mt-2 block border-l-2 border-linha pl-3 font-serif text-[14px] leading-relaxed text-tinta-2">{trecho}</q>}
                      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-tinta-3">
                        {ch.literal && (
                          <span>
                            Conferência literal:{' '}
                            {
                              {
                                literal_ok: 'encontrado no local indicado',
                                literal_ok_outra_localizacao: `encontrado em outro local${ch.localizacaoEncontrada ? ` (${ch.localizacaoEncontrada})` : ''}`,
                                literal_falhou: 'não encontrado nos autos',
                                literal_nao_verificavel: 'documento sem texto (escaneado)',
                              }[ch.literal]
                            }
                          </span>
                        )}
                        {ch.dominio && <span>Domínio: {ch.dominio === 'oficial' ? 'oficial' : ch.dominio === 'sem_url' ? 'sem endereço' : 'não oficial'}</span>}
                        {ch.baseStj && <span className="text-ok">Conferida na base oficial de temas do STJ</span>}
                        <span>
                          Verificador: {v ? ROTULO_STATUS_VERIFICACAO[v.status].toLowerCase() : 'não examinou'}
                          {v?.observacao ? `. ${v.observacao}` : ''}
                        </span>
                        {v?.correcao && <span className="text-atencao">Correção: {v.correcao}</span>}
                        {e && !e.utilizavel && e.motivo && <span className="basis-full text-atencao">{e.motivo}</span>}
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
