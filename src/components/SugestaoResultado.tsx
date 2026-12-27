import React from 'react';
import { custoDoExame, sugestao, type ResultadoAssistente } from '../../shared/assistente';
import { formatarUsd } from '../../shared/custos';
import { Folha } from './ui';

/** Primeiro item do resultado: o que se sugere, com que fundamento, e quanto o exame custou. */
export const SugestaoResultado: React.FC<{ r: ResultadoAssistente }> = ({ r }) => {
  const s = sugestao(r);
  const c = custoDoExame(r.log);
  const temCusto = r.log.some((l) => l.ok && (l.entrada > 0 || l.usd !== null));
  if (!s && !temCusto) return null;
  return (
    <Folha className="p-6 sm:p-8" aria-labelledby="sugestao-titulo">
      {s ? (
        <>
          <h2 id="sugestao-titulo" className="text-[24px] font-semibold leading-tight tracking-[-0.01em] text-toga">
            {s.fundamento ? 'Sugestão: ' : 'Resultado: '}
            {s.titulo.charAt(0).toLowerCase() + s.titulo.slice(1)}
          </h2>
          {s.fundamento ? (
            <p className="mt-2 text-[15px] text-tinta">
              <span className="font-medium">Fundamento:</span> {s.fundamento}.
            </p>
          ) : (
            <p className="mt-2 max-w-[75ch] text-[15px] text-tinta">Há requisito determinante ainda não demonstrado. O sistema não sugere resultado até a conferência dos pontos abaixo.</p>
          )}
          <ul className="mt-2 max-w-[75ch] space-y-1 text-[14px] text-tinta-2">
            {s.motivos.map((m, i) => (
              <li key={i}>
                {m.questao && <span className="font-medium text-tinta">{m.questao}: </span>}
                {m.texto}
                {m.faltas && m.faltas.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px]">
                    {m.faltas.map((f) => (
                      <li key={f}>{f}.</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <h2 id="sugestao-titulo" className="text-[17px] font-semibold text-tinta">
          Sugestão ainda não disponível: o exame não está completo.
        </h2>
      )}
      {temCusto && (
        <p className="num mt-4 border-t border-linha pt-3 text-[13px] text-tinta-3">
          Custo da IA neste exame: <span className="font-medium text-tinta">{formatarUsd(c.usd)}</span>
          {c.partes.length > 1 && ` (${c.partes.map((p) => `${p.nome}: ${formatarUsd(p.usd)}`).join('; ')})`}
          {c.semPreco && '. Há etapa sem preço cadastrado, fora desta soma'}. Valor estimado pelo uso informado pela API.
        </p>
      )}
    </Folha>
  );
};
