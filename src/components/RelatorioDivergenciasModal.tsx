import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, Loader2 } from 'lucide-react';
import { PEDIDO_DO_GRUPO, relatorioEmTexto, taxa, type LinhaDivergencia, type RelatorioDivergencias } from '../../shared/divergencias';
import { nuvem } from '../lib/nuvem';
import { Botao, campoSelect, dataHora, Modal, Nota } from './ui';

interface Props {
  onClose: () => void;
  onAbrirCaso: (id: string) => void;
  /** Medir o acerto da IA com casos já conferidos. */
  onAvaliar: () => void;
}

const PERIODOS: Array<[number, string]> = [
  [30, 'Últimos 30 dias'],
  [90, 'Últimos 90 dias'],
  [365, 'Último ano'],
  [0, 'Todo o período'],
];
const pct = (x: number) => `${Math.round(x * 100)}%`;

const Numero: React.FC<{ valor: number; rotulo: string }> = ({ valor, rotulo }) => (
  <div className="border-l-2 border-linha-forte pl-3">
    <p className="num text-[22px] font-semibold leading-none text-tinta">{valor}</p>
    <p className="mt-1 text-[12px] text-tinta-3">{rotulo}</p>
  </div>
);

const Linha: React.FC<{ l: LinhaDivergencia; onAbrirCaso: (id: string) => void }> = ({ l, onAbrirCaso }) => {
  const t = taxa(l);
  const cor = l.examinadas < 3 ? 'bg-linha-forte' : t >= 0.2 ? 'bg-obice' : t >= 0.1 ? 'bg-atencao' : 'bg-ok';
  return (
    <details className="group border-b border-linha">
      <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-3 sm:grid-cols-[1fr_180px_auto]">
        <span className="min-w-0">
          <span className="block text-[14px] font-medium text-tinta">{l.rotulo}</span>
          <span className="block text-[12px] text-tinta-3">{PEDIDO_DO_GRUPO[l.grupo]}</span>
        </span>
        <span className="order-3 col-span-2 flex items-center gap-2 sm:order-none sm:col-span-1">
          <span className="h-1.5 flex-1 bg-sup2" aria-hidden>
            <span className={`block h-full ${cor}`} style={{ width: `${Math.max(t * 100, l.corrigidas ? 3 : 0)}%` }} />
          </span>
          <span className="num w-10 text-right text-[13px] text-tinta-2">{pct(t)}</span>
        </span>
        <span className="num flex items-center gap-1.5 text-[13px] text-tinta-2">
          {l.corrigidas} de {l.examinadas}
          <ChevronDown className="size-4 text-tinta-3 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="space-y-4 pb-5 pt-1 text-[13px]">
        {l.trocas.length === 0 ? (
          <p className="text-tinta-3">Nenhuma correção: a equipe confirmou a IA em todas as conferências.</p>
        ) : (
          <>
            <div>
              <p className="mb-1.5 font-medium text-tinta-2">Correções (o que a IA sugeriu → o que a equipe deixou)</p>
              <ul className="space-y-1">
                {l.trocas.map((x, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 text-tinta-2">
                      “{x.de}” <span className="text-tinta-3">→</span> “{x.para}”
                    </span>
                    <span className="num shrink-0 text-tinta-3">{x.n}×</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1.5 font-medium text-tinta-2">Exemplos</p>
              <ul className="divide-y divide-linha border-y border-linha">
                {l.exemplos.map((e, i) => (
                  <li key={i} className="py-2.5">
                    <button type="button" onClick={() => onAbrirCaso(e.casoId)} className="num text-acento underline-offset-2 hover:underline">
                      {e.processo || 'Processo sem número'}
                    </button>
                    {e.questao && <span className="text-tinta-3"> · Questão {e.questao}</span>}
                    <p className="text-tinta-2">
                      “{e.de}” → “{e.para}”
                    </p>
                    {e.justificativaIa && <p className="mt-1 border-l-2 border-linha-forte pl-2 text-[12px] text-tinta-3">A IA justificou: {e.justificativaIa}</p>}
                  </li>
                ))}
              </ul>
              {l.corrigidas > l.exemplos.length && <p className="mt-1 text-[12px] text-tinta-3">Mostrando {l.exemplos.length} de {l.corrigidas} correções.</p>}
            </div>
          </>
        )}
      </div>
    </details>
  );
};

/** Relatório de divergências: o que a equipe mais corrige nas sugestões da IA, para revisar os prompts. */
export const RelatorioDivergenciasModal: React.FC<Props> = ({ onClose, onAbrirCaso, onAvaliar }) => {
  const [dias, setDias] = useState(90);
  const [situacao, setSituacao] = useState<'todas' | 'revisados'>('todas');
  const [dados, setDados] = useState<{ relatorio: RelatorioDivergencias; geradoEm: string; limitadoA?: number; noPeriodo?: number } | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro('');
    nuvem.relatorios
      .divergencias({ dias, situacao })
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [dias, situacao]);

  const r = dados?.relatorio;
  const copiar = async () => {
    if (!r) return;
    const periodo = PERIODOS.find(([d]) => d === dias)?.[1] ?? '';
    await navigator.clipboard.writeText(relatorioEmTexto(r, `Relatório de divergências (IA × conferência da equipe) — ${periodo.toLowerCase()}`));
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <Modal
      titulo="Relatório de divergências"
      subtitulo="Compara o que a IA sugeriu com o que a equipe conferiu ou corrigiu. Serve para revisar os prompts; nada é alterado automaticamente."
      onClose={onClose}
      largura="max-w-3xl"
      rodape={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-[12px] text-tinta-3">{dados ? `Gerado em ${dataHora(dados.geradoEm)}` : ''}</span>
          <Botao tamanho="sm" variante="discreto" className="ml-auto" onClick={onAvaliar}>
            Medir o acerto da IA
          </Botao>
          <Botao tamanho="sm" onClick={copiar} disabled={!r?.registros}>
            {copiado ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copiado ? 'Copiado' : 'Copiar relatório'}
          </Botao>
        </div>
      }
    >
      <div className="space-y-6 text-sm">
        <div className="grid items-center gap-3 sm:grid-cols-[200px_240px_auto]">
          <select aria-label="Período" value={dias} onChange={(e) => setDias(Number(e.target.value))} className={campoSelect}>
            {PERIODOS.map(([d, n]) => (
              <option key={d} value={d}>
                {n}
              </option>
            ))}
          </select>
          <select aria-label="Registros considerados" value={situacao} onChange={(e) => setSituacao(e.target.value as 'todas' | 'revisados')} className={campoSelect}>
            <option value="todas">Todos os registros</option>
            <option value="revisados">Só revisados e concluídos</option>
          </select>
          {carregando && <Loader2 className="size-4 animate-spin text-tinta-3" aria-label="Carregando" />}
        </div>

        {erro && <Nota tom="obice">{erro}</Nota>}

        {r && r.registros === 0 && !carregando && (
          <p className="text-tinta-3">Nenhum exame do assistente no período. O relatório usa os registros gravados com o fluxo atual (dados, triagem e demais requisitos).</p>
        )}

        {dados?.limitadoA && (
          <Nota tom="atencao">
            O período tem {dados.noPeriodo} registros; o relatório considera os {dados.limitadoA} alterados mais recentemente.
          </Nota>
        )}

        {r && r.registros > 0 && (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Numero valor={r.registros} rotulo="exames" />
              <Numero valor={r.questoes} rotulo="questões" />
              <Numero valor={r.discordouDaPrejudicial} rotulo={`discordâncias da prejudicial (de ${r.prejudiciais})`} />
              <Numero valor={r.minutasEditadas} rotulo="minutas editadas à mão" />
            </div>

            <div>
              <h3 className="mb-2 text-[15px] font-semibold text-tinta">Pontos de atenção para os prompts</h3>
              {r.sugestoes.length ? (
                <ul className="space-y-2">
                  {r.sugestoes.map((s, i) => (
                    <li key={i} className="border-l-2 border-atencao-barra bg-atencao-fundo px-3 py-2 text-[13px] text-tinta-2">
                      {s}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-tinta-3">Nenhum ponto com correção frequente (20% ou mais, com ao menos 3 conferências).</p>
              )}
            </div>

            <div>
              <h3 className="text-[15px] font-semibold text-tinta">Conclusões</h3>
              <p className="mb-2 text-[12px] text-tinta-3">
                Contam só as conclusões conferidas ou corrigidas. Clique numa linha para ver as correções, a justificativa que a IA deu e abrir o registro.
              </p>
              <div className="border-t border-linha">
                {r.linhas.map((l) => (
                  <Linha key={l.chave} l={l} onAbrirCaso={onAbrirCaso} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
