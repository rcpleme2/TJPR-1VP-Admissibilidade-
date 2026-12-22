import React, { useEffect, useState } from 'react';
import type { AcessoCaso, AcessoRegistrado } from '../../shared/registro';
import { nuvem } from '../lib/nuvem';
import { Botao, dataHora, Modal } from './ui';

interface Props {
  casoId: string;
  autorId: string;
  acesso?: AcessoCaso;
  onSalvo: (a: AcessoCaso) => void;
  onClose: () => void;
}

const ACAO: Record<AcessoRegistrado['acao'], string> = { abriu: 'abriu o registro', restringiu: 'restringiu o acesso', liberou: 'liberou para toda a equipe' };

/** Quem pode abrir o registro (ex.: segredo de justiça) e quem já o abriu. */
export const AcessoModal: React.FC<Props> = ({ casoId, autorId, acesso, onSalvo, onClose }) => {
  const [restrito, setRestrito] = useState(Boolean(acesso?.restrito));
  const [autorizados, setAutorizados] = useState<string[]>(acesso?.autorizados ?? []);
  const [equipe, setEquipe] = useState<Array<{ id: string; nome: string; papel: string }>>([]);
  const [consultas, setConsultas] = useState<AcessoRegistrado[] | null>(null);
  const [msg, setMsg] = useState('');
  const [salvando, setSalvando] = useState(false);

  const lerConsultas = () => nuvem.casos.acessos(casoId).then(setConsultas, (e: Error) => setMsg(e.message));
  useEffect(() => {
    nuvem.casos.equipe().then(setEquipe, (e: Error) => setMsg(e.message));
    void lerConsultas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casoId]);

  const salvar = async () => {
    setSalvando(true);
    setMsg('');
    try {
      onSalvo(await nuvem.casos.definirAcesso(casoId, { restrito, autorizados }));
      setMsg('Acesso atualizado.');
      void lerConsultas();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };
  const outros = equipe.filter((u) => u.papel !== 'admin' && u.id !== autorId);

  return (
    <Modal titulo="Acesso ao registro" onClose={onClose} largura="max-w-xl">
      <div className="space-y-6 text-sm">
        <section className="space-y-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" className="mt-0.5" checked={restrito} onChange={(e) => setRestrito(e.target.checked)} />
            <span className="text-tinta">
              Restringir este registro
              <span className="block text-[13px] text-tinta-3">
                Para processos em segredo de justiça. Só o autor do registro, os administradores e as pessoas marcadas abaixo o veem na lista e o abrem. Se a decisão estiver no banco de decisões, ela sai de lá.
              </span>
            </span>
          </label>
          {restrito && (
            <fieldset className="space-y-1.5 border-l-2 border-linha-forte pl-4">
              <legend className="mb-1 text-[13px] font-medium text-tinta-3">Também podem abrir</legend>
              {outros.map((u) => (
                <label key={u.id} className="flex cursor-pointer items-center gap-2 text-tinta-2">
                  <input type="checkbox" checked={autorizados.includes(u.id)} onChange={(e) => setAutorizados((a) => (e.target.checked ? [...a, u.id] : a.filter((x) => x !== u.id)))} />
                  {u.nome}
                </label>
              ))}
              {!outros.length && <p className="text-[13px] text-tinta-3">Não há outros assessores ativos.</p>}
            </fieldset>
          )}
          <div className="flex items-center gap-3">
            <Botao variante="primario" onClick={salvar} disabled={salvando}>
              Salvar acesso
            </Botao>
            {msg && (
              <span role="status" className="text-[13px] text-tinta-2">
                {msg}
              </span>
            )}
          </div>
        </section>
        <section>
          <h3 className="font-medium text-tinta">Consultas</h3>
          <p className="text-[13px] text-tinta-3">Aberturas seguidas da mesma pessoa em até 30 minutos contam uma vez. Registradas a partir de 22-12-2026.</p>
          <ul className="mt-2 max-h-60 divide-y divide-linha overflow-y-auto border-y border-linha">
            {consultas?.map((c, i) => (
              <li key={i} className="flex justify-between gap-3 py-1.5 text-[13px]">
                <span className="text-tinta-2">
                  <span className="text-tinta">{c.por.nome}</span> {ACAO[c.acao]}
                </span>
                <span className="num shrink-0 text-tinta-3">{dataHora(c.em)}</span>
              </li>
            ))}
            {consultas && !consultas.length && <li className="py-2 text-[13px] text-tinta-3">Nenhuma consulta registrada.</li>}
          </ul>
        </section>
      </div>
    </Modal>
  );
};
