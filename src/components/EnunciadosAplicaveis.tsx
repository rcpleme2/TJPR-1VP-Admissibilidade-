import React, { useMemo, useState } from 'react';
import { Link2, Link2Off } from 'lucide-react';
import type { ResultadoAgente } from '../../shared/agente';
import { ROTULO_EFEITO, sugerirEnunciados, type BaseEnunciados, type Enunciado } from '../../shared/enunciados';
import { Botao, Folha } from './ui';

type Vinculo = NonNullable<ResultadoAgente['enunciadosVinculados']>[number];

interface Props {
  dados: ResultadoAgente;
  base: BaseEnunciados | null;
  /** Vincula (ou desvincula) o enunciado ao capítulo; o App grava no registro e na base de decisões. */
  onVincular?: (v: { enunciado: Enunciado; recurso_id: string; capitulo_id: string }, vincular: boolean) => void;
  onAbrirBase?: () => void;
}

/** Enunciados da 1ª VP que se aplicam a cada capítulo do exame (sugestão por código) e os já vinculados. */
export const EnunciadosAplicaveis: React.FC<Props> = ({ dados, base, onVincular, onAbrirBase }) => {
  const [todos, setTodos] = useState(false);
  const sugestoes = useMemo(() => (base ? sugerirEnunciados(dados, base) : []), [dados.analise, base]);
  const vinculos = dados.enunciadosVinculados ?? [];
  if (!base || !base.enunciados.length) return null;
  const porId = new Map(base.enunciados.map((e) => [e.id, e]));
  const grupo = new Map(base.grupos.map((g) => [g.id, g.nome]));
  const vinculado = (eid: string, rid: string, cid: string) => vinculos.some((v) => v.enunciado_id === eid && v.recurso_id === rid && v.capitulo_id === cid);

  // por capítulo: vinculados primeiro, depois as sugestões ainda não vinculadas
  const linhas = dados.analise.recursos.flatMap((r) =>
    r.capitulos.map((c) => {
      const vs = vinculos.filter((v) => v.recurso_id === r.id && v.capitulo_id === c.id);
      const ss = sugestoes.filter((s) => s.recurso_id === r.id && s.capitulo_id === c.id && !vinculado(s.enunciado_id, r.id, c.id));
      return { r, c, vs, ss };
    }),
  );
  const comAlgo = linhas.filter((l) => l.vs.length || l.ss.length);
  const visiveis = todos ? linhas : comAlgo;

  const Cartao: React.FC<{ e: Enunciado; rid: string; cid: string; ligado: boolean; motivos?: string[]; v?: Vinculo }> = ({ e, rid, cid, ligado, motivos, v }) => (
    <div className={`rounded-md border px-3.5 py-3 ${ligado ? 'border-toga/50 bg-toga-claro/40' : 'border-linha'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[12px] text-tinta-3">
          <span className="num font-semibold text-tinta">{e.numero ? `Enunciado ${e.numero}` : e.id}</span> · {grupo.get(e.grupo_id) ?? e.grupo_id} · {ROTULO_EFEITO[e.efeito]}
        </p>
        {onVincular && (
          <Botao tamanho="sm" variante={ligado ? 'discreto' : 'secundario'} onClick={() => onVincular({ enunciado: e, recurso_id: rid, capitulo_id: cid }, !ligado)}>
            {ligado ? <Link2Off className="size-3.5" /> : <Link2 className="size-3.5" />}
            {ligado ? 'Desvincular' : 'Aplica-se'}
          </Botao>
        )}
      </div>
      <p className="mt-1 font-serif text-[15px] leading-relaxed text-tinta">{e.texto}</p>
      {motivos && motivos.length > 0 && <p className="mt-1 text-[12px] text-tinta-3">Em comum com o capítulo: {motivos.join(', ')}.</p>}
      {v && (
        <p className="mt-1 text-[12px] text-tinta-3">
          Vinculado por {v.por} em {new Date(v.em).toLocaleDateString('pt-BR')}.
        </p>
      )}
    </div>
  );

  return (
    <Folha aria-labelledby="enun-titulo" className="overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-linha px-6 py-4">
        <h3 id="enun-titulo" className="font-serif text-[18px] font-semibold text-tinta">
          Enunciados da 1ª VP
        </h3>
        <p className="text-[13px] text-tinta-3">
          Sugestão por referências e palavras-chave em comum; confirme com "Aplica-se".{' '}
          {onAbrirBase && (
            <button type="button" className="text-toga hover:underline" onClick={onAbrirBase}>
              Ver a base
            </button>
          )}
        </p>
      </header>
      {visiveis.length === 0 ? (
        <p className="px-6 py-4 text-sm text-tinta-2">Nenhum enunciado da base corresponde aos capítulos deste exame.</p>
      ) : (
        <ul className="divide-y divide-linha">
          {visiveis.map(({ r, c, vs, ss }) => (
            <li key={`${r.id}-${c.id}`} className="space-y-2 px-6 py-4">
              <p className="text-[13px] text-tinta-2">
                <span className="font-medium text-tinta">
                  {r.id}, capítulo {c.id}:
                </span>{' '}
                {c.questao.slice(0, 220)}
                {c.questao.length > 220 ? '…' : ''}
              </p>
              {vs.map((v) => {
                const e = porId.get(v.enunciado_id);
                return e ? <Cartao key={v.enunciado_id} e={e} rid={r.id} cid={c.id} ligado v={v} /> : <p key={v.enunciado_id} className="text-[13px] text-atencao">Enunciado {v.enunciado_id} vinculado, mas excluído da base.</p>;
              })}
              {ss.map((s) => {
                const e = porId.get(s.enunciado_id)!;
                return <Cartao key={s.enunciado_id} e={e} rid={r.id} cid={c.id} ligado={false} motivos={s.motivos} />;
              })}
              {!vs.length && !ss.length && <p className="text-[13px] text-tinta-3">Sem enunciado correspondente.</p>}
            </li>
          ))}
        </ul>
      )}
      {comAlgo.length < linhas.length && (
        <p className="border-t border-linha px-6 py-2.5 text-[13px]">
          <button type="button" className="text-toga hover:underline" onClick={() => setTodos((x) => !x)}>
            {todos ? 'Mostrar só os capítulos com enunciado' : `Mostrar todos os capítulos (${linhas.length - comAlgo.length} sem enunciado)`}
          </button>
        </p>
      )}
    </Folha>
  );
};
