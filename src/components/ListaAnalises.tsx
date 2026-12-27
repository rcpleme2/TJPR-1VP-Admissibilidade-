import React, { useState } from 'react';
import { BarChart3, Lock, Search, Trash2 } from 'lucide-react';
import { DIAS_PECAS_SERVIDOR } from '../../shared/regras';
import { grupoDoCaso, GRUPOS_CASO, rotuloRecurso, type CasoResumo, type GrupoCaso } from '../../shared/registro';
import { Botao, campo, campoSelect, dataHora, TituloSecao } from './ui';

const GRUPO: Record<GrupoCaso, { rotulo: string; dica: string }> = {
  processando: { rotulo: 'Em processamento', dica: 'À espera da IA, ou interrompidas antes do fim.' },
  em_analise: { rotulo: 'Em análise', dica: 'A IA terminou; falta a conferência.' },
  revisado: { rotulo: 'Revisadas', dica: 'Conferidas, ainda sem conclusão.' },
  concluido: { rotulo: 'Concluídas', dica: 'Análise encerrada.' },
};

interface Props {
  casos: CasoResumo[];
  /** O administrador vê as análises de todos e pode filtrar por usuário. */
  admin: boolean;
  usuarioId: string;
  usuarios: Array<{ id: string; nome: string }>;
  filtroUsuario: string;
  onFiltroUsuario: (id: string) => void;
  busca: string;
  onBusca: (q: string) => void;
  onAbrir: (id: string) => void;
  onExcluir: (c: CasoResumo) => void;
  podeExcluir: (c: CasoResumo) => boolean;
  onMais?: () => void;
  onRelatorio?: () => void;
}

/** Análises gravadas, separadas pela situação: as da própria pessoa ou, para o administrador, as de todos. */
export const ListaAnalises: React.FC<Props> = ({ casos, admin, usuarioId, usuarios, filtroUsuario, onFiltroUsuario, busca, onBusca, onAbrir, onExcluir, podeExcluir, onMais, onRelatorio }) => {
  const [grupo, setGrupo] = useState<GrupoCaso | ''>('');
  const porGrupo = GRUPOS_CASO.map((g) => ({ g, lista: casos.filter((c) => grupoDoCaso(c) === g) }));
  const visiveis = porGrupo.filter((x) => (grupo ? x.g === grupo : x.lista.length > 0));
  const mais = onMais ? '+' : '';
  return (
    <section aria-labelledby="registros-titulo">
      <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <TituloSecao id="registros-titulo">{admin ? 'Análises da equipe' : 'Minhas análises'}</TituloSecao>
          <p className="mt-1 text-[13px] text-tinta-3">
            {admin ? 'Como administrador, você vê as análises de todos.' : 'Aqui aparecem só as suas análises e as restritas que um colega abriu para você.'} O texto das peças, sem os nomes, fica guardado por {DIAS_PECAS_SERVIDOR} dias. Os PDFs nunca são gravados.
          </p>
          {onRelatorio && (
            <button type="button" onClick={onRelatorio} className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-acento underline-offset-2 hover:underline">
              <BarChart3 className="size-3.5" /> Relatório de divergências (IA × conferência)
            </button>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:w-72 sm:shrink-0">
          {admin && (
            <select aria-label="Filtrar por usuário" value={filtroUsuario} onChange={(e) => onFiltroUsuario(e.target.value)} className={campoSelect}>
              <option value="">Todos os usuários</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-tinta-3" />
            <input
              type="search"
              aria-label="Buscar análises por número, matéria ou nome"
              value={busca}
              onChange={(e) => onBusca(e.target.value)}
              placeholder={admin ? 'Número, matéria ou autor' : 'Número ou matéria'}
              className={`${campo} pl-8`}
            />
          </div>
        </div>
      </div>

      <div role="group" aria-label="Situação" className="flex flex-wrap gap-x-5 gap-y-1 border-b border-linha">
        {[{ g: '' as const, rotulo: 'Todas', n: casos.length }, ...porGrupo.map((x) => ({ g: x.g, rotulo: GRUPO[x.g].rotulo, n: x.lista.length }))].map((x) => (
          <button
            key={x.g}
            type="button"
            aria-pressed={grupo === x.g}
            onClick={() => setGrupo(x.g)}
            className={`-mb-px border-b-2 py-2 text-sm ${grupo === x.g ? 'border-toga font-medium text-toga' : 'border-transparent text-tinta-2 hover:text-tinta'}`}
          >
            {x.rotulo} <span className="num text-tinta-3">{x.n}{x.n ? mais : ''}</span>
          </button>
        ))}
      </div>

      {casos.length === 0 ? (
        <p className="py-6 text-sm text-tinta-3">{busca ? 'Nenhuma análise corresponde à busca.' : filtroUsuario ? 'Este usuário ainda não tem análises.' : 'Nenhuma análise ainda. As que forem feitas aparecem aqui.'}</p>
      ) : (
        visiveis.map(({ g, lista }) => (
          <div key={g} className="pt-5">
            <h3 className="text-sm font-semibold text-tinta">
              {GRUPO[g].rotulo} <span className="ml-1 text-[13px] font-normal text-tinta-3">{GRUPO[g].dica}</span>
            </h3>
            {lista.length === 0 ? (
              <p className="py-3 text-sm text-tinta-3">Nenhuma análise nesta situação.</p>
            ) : (
              <table className="mt-1.5 w-full text-sm">
                <thead className="sr-only">
                  <tr>
                    <th>Processo</th>
                    <th>Autor</th>
                    <th>Última alteração</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linha border-y border-linha">
                  {lista.map((c) => {
                    const deOutro = c.criadoPor.id !== usuarioId;
                    return (
                      <tr key={c.id} className="group">
                        <td className="py-3 pr-4 align-top">
                          <button type="button" onClick={() => onAbrir(c.id)} className="num text-left font-medium text-toga underline-offset-2 hover:underline">
                            {c.numeroProcesso}
                          </button>
                          {(c.recurso ?? 1) > 1 && <span className="ml-2 text-[13px] text-tinta-3">{rotuloRecurso(c)}</span>}
                          {c.acesso?.restrito && (
                            <span className="ml-2 inline-flex items-center gap-1 text-[13px] text-atencao" title="Só as pessoas autorizadas abrem este registro">
                              <Lock className="size-3" /> Restrito
                            </span>
                          )}
                          <span className="mt-0.5 block text-[13px] text-tinta-3 sm:hidden">
                            {(admin || deOutro) && `${c.criadoPor.nome}, `}
                            {dataHora(c.atualizadoEm)}
                          </span>
                        </td>
                        {(admin || deOutro) && <td className="hidden py-3 pr-4 align-top text-tinta-2 sm:table-cell">{admin ? c.criadoPor.nome : `Aberta por ${c.criadoPor.nome}`}</td>}
                        <td colSpan={admin || deOutro ? 1 : 2} className="hidden py-3 pr-4 text-right align-top text-tinta-3 sm:table-cell">
                          <span className="num">
                            {dataHora(c.atualizadoEm)}
                            {c.atualizadoPor.id !== c.criadoPor.id && `, por ${c.atualizadoPor.nome}`}
                          </span>
                        </td>
                        <td className="w-10 py-2 text-right align-top">
                          {podeExcluir(c) && (
                            <button
                              type="button"
                              onClick={() => onExcluir(c)}
                              aria-label={`Excluir registro ${c.numeroProcesso}`}
                              className="rounded-md p-1.5 text-tinta-3 opacity-60 transition hover:bg-obice-fundo hover:text-obice group-hover:opacity-100"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ))
      )}
      {onMais && (
        <div className="pt-3">
          <Botao tamanho="sm" variante="discreto" onClick={onMais}>
            Mostrar análises mais antigas
          </Botao>
        </div>
      )}
    </section>
  );
};
