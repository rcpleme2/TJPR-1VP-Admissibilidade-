import React, { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import type { ResultadoAssistente } from '../../shared/assistente';
import { exameCompleto, impedimentoAprovacao } from '../../shared/decisoes';
import type { StatusCaso } from '../../shared/registro';
import { nuvem } from '../lib/nuvem';
import { Botao, dataHora, Folha, TituloSecao } from './ui';

/** A decisão deste registro já está no banco de decisões? (null: ainda não se sabe) */
export function useNoBanco(casoId: string | undefined, versao: number | undefined): boolean | null {
  const [noBanco, setNoBanco] = useState<boolean | null>(null);
  useEffect(() => {
    if (!casoId) return setNoBanco(null);
    let vivo = true;
    nuvem.decisoes.existe(casoId).then(
      (x) => vivo && setNoBanco(x),
      () => vivo && setNoBanco(null),
    );
    return () => {
      vivo = false;
    };
  }, [casoId, versao]);
  return noBanco;
}

/** Escolha de incluir (ou atualizar) a decisão no banco ao concluir o exame. */
export const OpcaoBanco: React.FC<{ completo: boolean; restrito?: boolean; noBanco: boolean | null; incluir: boolean; onIncluir: (v: boolean) => void }> = ({ completo, restrito, noBanco, incluir, onIncluir }) => {
  const permitido = completo && !restrito;
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-tinta-2">
      <input type="checkbox" checked={incluir && permitido} disabled={!permitido} onChange={(e) => onIncluir(e.target.checked)} className="mt-0.5 size-4 accent-acento" />
      <span>
        {noBanco ? 'Atualizar a decisão no banco de decisões' : 'Incluir a decisão no banco de decisões'}
        <span className="block text-[13px] text-tinta-3">
          {restrito
            ? 'Registro restrito: a decisão não entra no banco, que é aberto a toda a equipe.'
            : !completo
              ? 'Há questão sem exame completo: a decisão não pode entrar no banco.'
              : noBanco
                ? incluir
                  ? 'A versão incluída antes é substituída por esta, inclusive as edições feitas no banco.'
                  : 'A decisão incluída antes continua no banco, como está.'
                : 'Sem o nome das partes. A decisão fica disponível para consulta por toda a equipe.'}
        </span>
      </span>
    </label>
  );
};

/** Fecho da análise: aprovar conclui o registro; reabrir devolve a "Em análise". */
export const AprovarAnalise: React.FC<{
  dados: ResultadoAssistente;
  /** null: ainda não gravado. */
  registro: { id: string; versao: number; status: StatusCaso; restrito?: boolean } | null;
  onAprovar: (incluirNoBanco: boolean) => void;
  onReabrir: () => void;
}> = ({ dados: r, registro, onAprovar, onReabrir }) => {
  const noBanco = useNoBanco(registro?.id, registro?.versao);
  const [incluir, setIncluir] = useState(true);
  const completo = exameCompleto(r);
  const impedimento = !registro ? 'Grave o registro antes de aprovar (veja a situação no alto da página).' : impedimentoAprovacao(r);
  const aprovada = r.aprovacao && registro?.status === 'concluido' ? r.aprovacao : null;
  return (
    <Folha aria-labelledby="aprovar-titulo" className="p-6 sm:p-8">
      <TituloSecao id="aprovar-titulo">Aprovação</TituloSecao>
      {aprovada ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3" role="status">
          <p className="flex items-start gap-2 text-sm text-ok">
            <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              Análise aprovada por {aprovada.por} em {dataHora(aprovada.em)}.
              <span className="block text-[13px] text-tinta-3">Qualquer alteração retira a aprovação e devolve o registro a “Em análise”.</span>
            </span>
          </p>
          <Botao tamanho="sm" variante="discreto" onClick={onReabrir}>
            <RotateCcw className="size-3.5" /> Reabrir
          </Botao>
        </div>
      ) : (
        <>
          <p className="mt-1 text-[13px] text-tinta-3">Ao aprovar, o registro passa a “Concluído”, com o seu nome e a data.</p>
          <div className="mt-4 space-y-4">
            {!impedimento && <OpcaoBanco completo={completo} restrito={registro?.restrito} noBanco={noBanco} incluir={incluir} onIncluir={setIncluir} />}
            {impedimento && <p className="text-sm text-atencao">{impedimento}</p>}
            <Botao variante="primario" disabled={Boolean(impedimento)} onClick={() => onAprovar(incluir && completo && !registro?.restrito)}>
              <CheckCircle2 className="size-4" /> Aprovar análise
            </Botao>
          </div>
        </>
      )}
    </Folha>
  );
};
