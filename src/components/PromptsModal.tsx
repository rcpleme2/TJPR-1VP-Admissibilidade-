import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { completarPrompts, MAX_PROMPT, PROMPTS_PADRAO, type Prompts } from '../../shared/assistente';
import { Botao, campoArea, Modal } from './ui';

const BLOCOS: Array<{ k: keyof Prompts; titulo: string; dica: string; linhas: number }> = [
  { k: 'papel', titulo: 'Papel', dica: 'Comum a todos os pedidos.', linhas: 3 },
  { k: 'identificacao', titulo: 'Identificação', dica: 'Comum a todos os pedidos. A lista dos arquivos com o tipo que você indicou vai junto.', linhas: 2 },
  { k: 'seguranca', titulo: 'Segurança', dica: 'Comum a todos os pedidos.', linhas: 5 },
  { k: 'instrucoesUsuario', titulo: 'Instruções do usuário', dica: 'Só entra quando as instruções específicas estão preenchidas; {texto} é o que você digitou.', linhas: 3 },
  { k: 'regras', titulo: 'Regras', dica: 'Comum a todos os pedidos. Os blocos comuns vão primeiro e a tarefa de cada pedido vai depois das peças, para as peças saírem do cache.', linhas: 3 },
  { k: 'triagem', titulo: 'Triagem', dica: 'Primeiro pedido. Divide o recurso em questões e verifica os temas.', linhas: 14 },
  { k: 'requisitos', titulo: 'Demais requisitos', dica: 'Só quando não há questão prejudicial (ou se você discordar dela). {QUESTOES} é a lista da triagem; {N}, a quantidade.', linhas: 16 },
  { k: 'verificacao', titulo: 'Verificação dos requisitos', dica: 'Feita pelo motor do verificador, logo depois do exame dos requisitos. As respostas do analista vão junto; {VALORES} são os valores possíveis de cada conclusão.', linhas: 12 },
  { k: 'revisao', titulo: 'Revisão contrária', dica: 'Última chamada, independente do verificador: procura o óbice mais forte à admissão, testa os óbices apontados e compara as justificativas. {CONCLUSOES} e {VALORES} são preenchidos pelo sistema.', linhas: 14 },
];

/** Ver e editar os prompts do assistente. O formato da resposta (JSON) é acrescentado pelo sistema e não muda. */
export const PromptsModal: React.FC<{ valor: Partial<Prompts>; onSalvar: (p: Partial<Prompts>) => void; onClose: () => void }> = ({ valor, onSalvar, onClose }) => {
  const [p, setP] = useState<Prompts>(() => completarPrompts(valor));
  const alterados = (Object.keys(PROMPTS_PADRAO) as Array<keyof Prompts>).filter((k) => p[k].trim() !== PROMPTS_PADRAO[k].trim());
  const salvar = () => {
    onSalvar(Object.fromEntries(alterados.map((k) => [k, p[k]])) as Partial<Prompts>);
    onClose();
  };
  return (
    <Modal
      titulo="Prompts do assistente"
      subtitulo="O que é enviado à IA em cada pedido. As alterações ficam só neste navegador. O formato da resposta é acrescentado pelo sistema."
      onClose={onClose}
      largura="max-w-3xl"
      rodape={
        <>
          {alterados.length > 0 && (
            <Botao variante="discreto" onClick={() => setP({ ...PROMPTS_PADRAO })}>
              <RotateCcw className="size-4" /> Restaurar todos
            </Botao>
          )}
          <Botao onClick={onClose}>Cancelar</Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar prompts
          </Botao>
        </>
      }
    >
      <div className="space-y-6">
        {BLOCOS.map((b) => (
          <div key={b.k}>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor={`pr-${b.k}`} className="text-[14px] font-semibold text-tinta">
                {b.titulo}
                {alterados.includes(b.k) && <span className="ml-2 text-[12px] font-medium text-ardosia">alterado</span>}
              </label>
              {alterados.includes(b.k) && (
                <button type="button" onClick={() => setP((x) => ({ ...x, [b.k]: PROMPTS_PADRAO[b.k] }))} className="text-[13px] text-toga underline-offset-2 hover:underline">
                  Restaurar o padrão
                </button>
              )}
            </div>
            <p className="mb-1.5 text-[13px] text-tinta-3">{b.dica}</p>
            <textarea id={`pr-${b.k}`} rows={b.linhas} maxLength={MAX_PROMPT} value={p[b.k]} onChange={(e) => setP((x) => ({ ...x, [b.k]: e.target.value }))} className={`${campoArea} text-[13px] leading-relaxed`} />
          </div>
        ))}
      </div>
    </Modal>
  );
};
