import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { nuvem, type SituacaoChaveGeral } from '../lib/nuvem';

export const usd = (n: number) => `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const nomeMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** Barra de consumo: usado (e em curso) diante do limite; sem limite, só o valor. */
export const Medidor: React.FC<{ rotulo: string; usado: number; emCurso?: number; limite: number | null; restante: number | null }> = ({ rotulo, usado, emCurso = 0, limite, restante }) => {
  const frac = limite ? Math.min(1, (usado + emCurso) / limite) : 0;
  const cor = limite && restante === 0 ? 'bg-obice' : frac >= 0.8 ? 'bg-atencao' : 'bg-toga';
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
        <span className="text-tinta-2">{rotulo}</span>
        <span className="num text-tinta">
          {usd(usado)}
          {limite !== null ? <span className="text-tinta-3"> de {usd(limite)}</span> : <span className="text-tinta-3"> (sem limite)</span>}
        </span>
      </div>
      {limite !== null && (
        <>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-sup2"
            role="meter"
            aria-label={rotulo}
            aria-valuemin={0}
            aria-valuemax={limite}
            aria-valuenow={Math.min(limite, usado + emCurso)}
          >
            <div className={`h-full rounded-full ${cor}`} style={{ width: `${Math.max(frac * 100, usado > 0 ? 2 : 0)}%` }} />
          </div>
          <p className={`num mt-0.5 text-[12px] ${restante === 0 ? 'text-obice' : 'text-tinta-3'}`}>
            {restante === 0 ? 'Limite atingido.' : `Restam ${usd(restante ?? 0)}.`}
            {emCurso > 0 && ` ${usd(emCurso)} reservados para exames em curso.`}
          </p>
        </>
      )}
    </div>
  );
};

/** Consumo do mês da chave geral, para qualquer usuário (o total do sistema e o próprio). */
export const UsoChaveGeral: React.FC<{ atualizar?: number }> = ({ atualizar }) => {
  const [s, setS] = useState<SituacaoChaveGeral | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    nuvem.chaveGeral.situacao().then(setS, (e: Error) => setErro(e.message));
  }, [atualizar]);

  if (erro) return <p className="text-[13px] text-obice">{erro}</p>;
  if (!s)
    return (
      <p className="flex items-center gap-2 text-[13px] text-tinta-3">
        <Loader2 className="size-3.5 animate-spin" /> Consultando o consumo…
      </p>
    );
  if (s.consumoIlegivel) return <p className="text-[13px] text-obice">O consumo deste mês não pôde ser lido; a chave geral está parada até o administrador resolver.</p>;
  return (
    <div className="space-y-2.5 rounded-md border border-linha bg-sup2 px-3 py-2.5">
      <p className="text-[13px] font-medium text-tinta-2">Consumo da chave geral em {nomeMes(s.mes)}</p>
      <Medidor rotulo="Todos os usuários" usado={s.usadoGeralUsd} emCurso={s.reservadoGeralUsd} limite={s.limiteGeralUsd} restante={s.restanteGeralUsd} />
      <Medidor rotulo="Você" usado={s.usadoMeuUsd} limite={s.limiteIndividualUsd} restante={s.restanteMeuUsd} />
      <p className="text-[12px] leading-snug text-tinta-3">
        Valores estimados pelo uso informado pela API. O limite é conferido antes de cada pedido. Com a sua própria chave, nada é descontado daqui.
      </p>
    </div>
  );
};
