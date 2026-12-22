import React from 'react';
import { rotuloRecurso, type CasoResumo } from '../../shared/registro';
import { Botao, dataHora, Modal } from './ui';

interface Props {
  existente?: CasoResumo;
  /** O registro existente é restrito e a pessoa não pode abri-lo: nome de quem o criou. */
  restritoDe?: string;
  onEscolha: (e: 'outro' | 'substituir' | 'abrir') => void;
  onClose: () => void;
}

/** Já existe registro do processo: outro recurso, nova análise do mesmo recurso ou abrir o que existe. */
export const DuplicadoModal: React.FC<Props> = ({ existente, restritoDe, onEscolha, onClose }) => (
  <Modal titulo="Já existe um registro deste processo" onClose={onClose} largura="max-w-xl">
    <div className="space-y-4 text-sm text-tinta-2">
      {existente ? (
        <p>
          {existente.numeroProcesso}
          {rotuloRecurso(existente) ? `, ${rotuloRecurso(existente)}` : ''}: versão {existente.versao}, alterada por {existente.atualizadoPor.nome} em {dataHora(existente.atualizadoEm)}.
        </p>
      ) : (
        <p>O registro é restrito{restritoDe ? ` e foi criado por ${restritoDe}` : ''}. Peça acesso a essa pessoa ou a um administrador.</p>
      )}
      <ul className="space-y-3">
        <li>
          <Botao variante="primario" onClick={() => onEscolha('outro')}>
            Gravar como outro recurso
          </Botao>
          <p className="mt-1 text-[13px] text-tinta-3">Para outro recurso especial no mesmo processo. O registro existente não muda.</p>
        </li>
        {existente && (
          <>
            <li>
              <Botao onClick={() => onEscolha('substituir')}>Substituir pela nova análise</Botao>
              <p className="mt-1 text-[13px] text-tinta-3">Para o mesmo recurso. A versão anterior fica no histórico.</p>
            </li>
            <li>
              <Botao onClick={() => onEscolha('abrir')}>Abrir o registro existente</Botao>
              <p className="mt-1 text-[13px] text-tinta-3">A análise feita agora é descartada.</p>
            </li>
          </>
        )}
      </ul>
      <p className="text-[13px] text-tinta-3">Se fechar este aviso, a análise continua na tela, mas ainda não fica gravada.</p>
    </div>
  </Modal>
);
