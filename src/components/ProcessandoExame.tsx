import React, { useEffect, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import type { ResultadoAssistente } from '../../shared/assistente';
import { Botao, dataHora, Folha } from './ui';

interface Props {
  /** null enquanto a triagem não termina: o exame ainda não existe. */
  dados: ResultadoAssistente | null;
  /** Número do processo, antes de o exame existir. */
  numero?: string;
  /** Etapa em curso e a última notícia dela. */
  etapa: 'preparo' | 'inicio' | 'requisitos' | 'verificacao' | 'revisao';
  andamento?: string;
  /** Nome do motor verificador (null se não há verificação). */
  verificador: string | null;
  onCancelar: () => void;
  onNovoExame: () => void;
}

const decorrido = (desde: string, agora: number) => {
  const s = Math.max(0, Math.floor((agora - Date.parse(desde)) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
};

/** Tela de espera: o resultado só aparece quando todas as etapas terminam. */
export const ProcessandoExame: React.FC<Props> = ({ dados: r, numero, etapa, andamento, verificador, onCancelar, onNovoExame }) => {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const antes = etapa === 'preparo' || etapa === 'inicio';
  const ag = antes ? undefined : r?.aguardando;
  const etapas = [
    { nome: 'Preparo das peças: leitura dos dados e retirada dos nomes', feita: etapa !== 'preparo' },
    { nome: 'Triagem das questões e temas', feita: !antes },
    { nome: 'Demais requisitos de cada questão', feita: etapa === 'verificacao' || etapa === 'revisao' },
    ...(verificador || etapa === 'verificacao' ? [{ nome: 'Verificação independente', feita: etapa === 'revisao' }] : []),
    { nome: 'Revisão contrária do resultado', feita: false },
  ];
  const atual = etapas.findIndex((e) => !e.feita);
  return (
    <Folha className="mx-auto max-w-2xl p-6 sm:p-8" aria-labelledby="proc-titulo">
      <p className="num text-[13px] text-tinta-3">{r?.dados.autos || numero || 'Processo sem número identificado'}</p>
      <h1 id="proc-titulo" className="mt-1 flex items-center gap-2.5 text-[24px] font-semibold leading-tight tracking-[-0.01em] text-toga">
        <Loader2 aria-hidden className="size-5 animate-spin text-acento" /> Processando o exame
      </h1>
      <p className="mt-2 text-sm text-tinta-2">O resultado aparece quando todas as etapas terminarem.</p>
      <ol className="mt-6 divide-y divide-linha border-y border-linha">
        {etapas.map((e, i) => (
          <li key={e.nome} aria-current={i === atual ? 'step' : undefined} className="flex items-start gap-3 py-3 text-sm">
            <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center">
              {e.feita ? <Check className="size-4 text-ok" /> : i === atual ? <Loader2 className="size-4 animate-spin text-acento" /> : <span className="size-1.5 rounded-full bg-linha-forte" />}
            </span>
            <span className="min-w-0">
              <span className={i === atual ? 'font-medium text-tinta' : e.feita ? 'text-tinta-2' : 'text-tinta-3'}>{e.nome}</span>
              <span className="sr-only">{e.feita ? ' (concluída)' : i === atual ? ' (em andamento)' : ' (a seguir)'}</span>
              {i === atual && andamento && (
                <span aria-live="polite" className="mt-0.5 block text-[13px] text-tinta-3">
                  {andamento}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {ag && (
        <p className="num mt-4 text-[13px] text-tinta-3">
          Enviado em {dataHora(ag.desde)}, há {decorrido(ag.desde, agora)}.
          {ag.lote && ' Pelo envio em lote (metade do preço), o retorno costuma levar alguns minutos e pode levar até 24 horas.'}
        </p>
      )}
      <p className="mt-2 text-[13px] text-tinta-3">
        {ag?.loteId
          ? `Pode sair desta tela: o lote continua no fornecedor e o resultado é buscado quando o registro for aberto de novo.${etapa !== 'revisao' ? ' Nesse caso, a conferência que viria depois só é feita se ele for aberto neste mesmo navegador, onde estão as peças.' : ''}`
          : 'Não feche a página nem comece outro exame antes do fim: o pedido em curso se perderia.'}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Botao onClick={onCancelar}>{etapa === 'verificacao' ? 'Dispensar a verificação e ver o resultado' : etapa === 'revisao' ? 'Dispensar a revisão e ver o resultado' : 'Cancelar'}</Botao>
        {ag?.loteId && (
          <Botao variante="discreto" onClick={onNovoExame}>
            <Plus className="size-4" /> Sair e começar outro exame
          </Botao>
        )}
      </div>
    </Folha>
  );
};
