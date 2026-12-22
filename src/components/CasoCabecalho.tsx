import React, { useEffect, useState } from 'react';
import { History, Loader2, Lock } from 'lucide-react';
import { ehAgente, ehAssistente, numeroDe, rotuloRecurso, STATUS_CASO, validarCNJ, type RegistroDados, type StatusCaso } from '../../shared/registro';
import { ROTULO_TIPO_RECURSO } from '../../shared/agente';
import { exameCompleto } from '../../shared/decisoes';
import { nuvem } from '../lib/nuvem';
import { Botao, dataHora } from './ui';

export type EstadoSalvamento = 'exemplo' | 'novo' | 'salvando' | 'salvo' | 'erro' | 'conflito' | 'numero_invalido';

export const ROTULO_STATUS: Record<StatusCaso, string> = { em_analise: 'Em análise', revisado: 'Revisado', concluido: 'Concluído' };

interface Props {
  dados: RegistroDados;
  estado: EstadoSalvamento;
  onNumero: (n: string) => void;
  versao?: number;
  atualizadoPor?: string;
  atualizadoEm?: string;
  status: StatusCaso;
  /** `incluirNoBanco` só é informado ao concluir um exame do assistente. */
  onStatus: (s: StatusCaso, incluirNoBanco?: boolean) => void;
  casoId?: string;
  mensagem?: string;
  onRetry: () => void;
  onHistorico: () => void;
  /** Mais de um recurso no processo: 2, 3… */
  recurso?: number;
  restrito?: boolean;
  /** Só para quem pode mudar o acesso (autor do registro ou administrador). */
  onAcesso?: () => void;
  conflito?: { versao: number; por: string; em: string };
  onCarregarNuvem: () => void;
  onSobrescrever: () => void;
}

export const CasoCabecalho: React.FC<Props> = (p) => {
  const assist = ehAssistente(p.dados) ? p.dados : null;
  const agente = ehAgente(p.dados) ? p.dados : null;
  const v1 = ehAgente(p.dados) || ehAssistente(p.dados) ? null : p.dados;
  const meta = p.dados.meta;
  const numeroGravado = numeroDe(p.dados);
  const [numero, setNumero] = useState(numeroGravado);
  useEffect(() => setNumero(numeroGravado), [numeroGravado]);
  const cnj = validarCNJ(numero);
  // concluir um exame do assistente: a pessoa escolhe se a decisão entra no banco
  const [concluindo, setConcluindo] = useState(false);
  const [incluir, setIncluir] = useState(true);
  const [noBanco, setNoBanco] = useState<boolean | null>(null);
  const ehAssist = Boolean(assist);
  const completo = !assist || (exameCompleto(assist) && !p.restrito);
  useEffect(() => {
    if (!ehAssist || !p.casoId) return setNoBanco(null);
    let vivo = true;
    nuvem.decisoes.existe(p.casoId).then(
      (x) => vivo && setNoBanco(x),
      () => vivo && setNoBanco(null),
    );
    return () => {
      vivo = false;
    };
  }, [ehAssist, p.casoId, p.versao]);
  const mudarStatus = (s: StatusCaso) => {
    if (s === 'concluido' && assist && p.estado !== 'exemplo') {
      setIncluir(true);
      setConcluindo(true);
      return;
    }
    setConcluindo(false);
    p.onStatus(s);
  };
  const exemplo = p.estado === 'exemplo';

  const salvamento = {
    exemplo: <span>Caso de exemplo, não é gravado</span>,
    novo: (
      <span>
        Ainda não gravado{' '}
        <button type="button" onClick={p.onRetry} className="font-medium text-toga underline underline-offset-2">
          Gravar
        </button>
      </span>
    ),
    salvando: (
      <span className="inline-flex items-center gap-1.5">
        <Loader2 className="size-3.5 animate-spin" /> Gravando
      </span>
    ),
    salvo: (
      <span className="num">
        Gravado{p.versao ? `, versão ${p.versao}` : ''}
        {p.atualizadoPor ? `, por ${p.atualizadoPor}` : ''}
        {p.atualizadoEm ? ` em ${dataHora(p.atualizadoEm)}` : ''}
      </span>
    ),
    erro: (
      <span className="text-obice">
        {p.mensagem || 'Não foi possível gravar.'}{' '}
        <button type="button" onClick={p.onRetry} className="font-medium underline underline-offset-2">
          Tentar de novo
        </button>
      </span>
    ),
    conflito: <span className="text-atencao">Conflito de edição</span>,
    numero_invalido: <span className="text-atencao">{p.mensagem || 'Corrija o número do processo para gravar.'}</span>,
  }[p.estado];

  const ficha = agente?.analise.ficha;
  const recorrentes = agente ? [...new Set(agente.analise.recursos.map((r) => r.recorrente).filter(Boolean))].join('; ') : '';
  const dados: Array<[string, string]> = assist
    ? [
        ['Órgão julgador', assist.dados.orgao || 'Não identificado'],
        ['Data do acórdão', assist.dados.dataAcordao || 'Não identificada'],
        ['Embargos de declaração', assist.dados.embargos || 'Não identificado'],
        ['Recorrente', assist.dados.recorrente || 'Não identificado'],
      ]
    : agente
    ? [
        ['Órgão julgador', ficha?.orgao_julgador || 'Não identificado'],
        ['Publicação do acórdão', ficha?.data_publicacao_acordao || 'Não identificada'],
        ['Acórdão dos embargos', ficha?.data_publicacao_acordao_embargos ? `Publicado em ${ficha.data_publicacao_acordao_embargos}` : 'Não houve ou não identificado'],
        ['Recorrente', recorrentes || 'Não identificado'],
      ]
    : [
        ['Órgão julgador', v1!.processo.origemOrgao || 'Não identificado'],
        ['Publicação do acórdão', v1!.processo.dataPublicacaoAcordao || 'Não identificada'],
        ['Embargos de declaração', v1!.processo.houveEmbargosDeclaracao ? `Opostos${v1!.processo.dataPublicacaoEmbargos ? `, publicados em ${v1!.processo.dataPublicacaoEmbargos}` : ''}` : 'Não opostos'],
        ['Valor da causa', v1!.processo.valorCausa || 'Não informado'],
      ];
  const titulo = assist
    ? 'Recurso especial'
    : agente
    ? agente.analise.recursos.map((r, i) => (i ? ROTULO_TIPO_RECURSO[r.tipo].toLowerCase() : ROTULO_TIPO_RECURSO[r.tipo])).join(' e ') || 'Recurso aos tribunais superiores'
    : v1!.processo.materia || 'Matéria não identificada';
 const classe = assist || agente ? 'Juízo de admissibilidade' : v1!.processo.classe || 'Recurso aos tribunais superiores';

  const nomeProv = (p: string) => (p === 'gpt' ? 'GPT' : p[0]!.toUpperCase() + p.slice(1));
  const motores = agente?.meta.motores;
  const origem =
    agente?.semVerificador && motores
      ? `Rascunho gerado só pelo analista ${nomeProv(motores.analista.provedor)} (${motores.analista.modelo}), sem verificador, em ${dataHora(agente.meta.geradoEm)}.`
      : motores && (motores.analista.provedor !== motores.verificador.provedor || motores.analista.modelo !== motores.verificador.modelo)
      ? `Rascunho gerado em ${dataHora(agente!.meta.geradoEm)}: analista ${nomeProv(motores.analista.provedor)} (${motores.analista.modelo}), verificador ${nomeProv(motores.verificador.provedor)} (${motores.verificador.modelo}).`
      : meta && meta.provedor !== 'exemplo'
      ? `Rascunho gerado por ${meta.provedor === 'gpt' ? 'GPT' : meta.provedor[0]!.toUpperCase() + meta.provedor.slice(1)} (${meta.modelo}) em ${dataHora(meta.geradoEm)}.`
      : meta?.provedor === 'exemplo'
        ? 'Caso simulado para demonstração.'
        : 'Rascunho gerado com IA.';

  return (
    <header className="space-y-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-3xl">
          <p className="text-[13px] text-tinta-3">{classe}{p.recurso && p.recurso > 1 ? `, ${rotuloRecurso(p)} do processo` : ''}</p>
          <h1 className="mt-1.5 font-serif text-[30px] font-semibold leading-[1.15] tracking-[-0.015em] text-tinta sm:text-[34px]">
            {titulo}
          </h1>
          <div className="mt-3">
            <label htmlFor="num-proc" className="sr-only">
              Número do processo
            </label>
            <input
              id="num-proc"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              onBlur={() => numero !== numeroGravado && p.onNumero(numero.trim())}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              aria-invalid={!cnj.valido}
              placeholder="Número do processo"
              title="Clique para corrigir o número"
              className={`num -ml-2 h-8 w-[19rem] max-w-full rounded-md border bg-transparent px-2 text-[15px] text-tinta-2 transition-colors hover:border-linha-forte focus:border-toga focus:bg-folha focus:outline-none ${
                cnj.valido ? 'border-transparent' : 'border-atencao/60'
              }`}
            />
            {!cnj.valido && !exemplo && <p className="mt-1 text-[13px] text-atencao">{cnj.motivo}</p>}
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-2 lg:items-end">
          <div className="flex items-center gap-2">
            <label htmlFor="situacao" className="sr-only">
              Situação
            </label>
            <select
              id="situacao"
              value={concluindo ? 'concluido' : p.status}
              onChange={(e) => mudarStatus(e.target.value as StatusCaso)}
              disabled={exemplo}
              className="h-8 rounded-md border border-linha-forte bg-folha pl-2.5 pr-7 text-[13px] font-medium text-tinta focus:border-toga focus:outline-none disabled:opacity-50"
            >
              {STATUS_CASO.map((s) => (
                <option key={s} value={s}>
                  {ROTULO_STATUS[s]}
                </option>
              ))}
            </select>
            <Botao tamanho="sm" variante="discreto" onClick={p.onHistorico} disabled={exemplo || p.estado === 'novo'}>
              <History className="size-4" /> Histórico
            </Botao>
            {p.onAcesso && !exemplo && (
              <Botao tamanho="sm" variante="discreto" onClick={p.onAcesso}>
                <Lock className="size-4" /> Acesso
              </Botao>
            )}
          </div>
          {p.restrito && (
            <p className="inline-flex items-center gap-1.5 text-[13px] text-atencao">
              <Lock className="size-3.5" /> Registro restrito
            </p>
          )}
          <p role="status" aria-live="polite" className="text-[13px] text-tinta-3">
            {salvamento}
          </p>
          {assist && !exemplo && !concluindo && p.status === 'concluido' && noBanco !== null && (
            <p className="max-w-xs text-[12px] text-tinta-3 lg:text-right">{noBanco ? 'Decisão incluída no banco de decisões.' : 'Concluído sem inclusão no banco de decisões.'}</p>
          )}
        </div>
      </div>

      {concluindo && (
        <div role="dialog" aria-labelledby="concluir-titulo" className="space-y-3 border-l-2 border-acento bg-folha px-4 py-4 sm:px-5">
          <p id="concluir-titulo" className="text-[15px] font-semibold text-tinta">
            Concluir o exame
          </p>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-tinta-2">
            <input type="checkbox" checked={incluir && completo} disabled={!completo} onChange={(e) => setIncluir(e.target.checked)} className="mt-0.5 size-4 accent-acento" />
            <span>
              {noBanco ? 'Atualizar a decisão no banco de decisões' : 'Incluir a decisão no banco de decisões'}
              <span className="block text-[13px] text-tinta-3">
                {!completo
                  ? p.restrito
                    ? 'Registro restrito: a decisão não entra no banco, que é aberto a toda a equipe.'
                    : 'Há questão sem exame completo: a decisão não pode entrar no banco.'
                  : noBanco
                  ? incluir
                    ? 'A versão incluída antes é substituída por esta, inclusive as edições feitas no banco.'
                    : 'A decisão incluída antes continua no banco, como está.'
                  : 'Sem o nome das partes. A decisão fica disponível para consulta por toda a equipe.'}
              </span>
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Botao
              tamanho="sm"
              variante="primario"
              onClick={() => {
                setConcluindo(false);
                p.onStatus('concluido', incluir && completo);
              }}
            >
              Concluir
            </Botao>
            <Botao tamanho="sm" variante="discreto" onClick={() => setConcluindo(false)}>
              Cancelar
            </Botao>
          </div>
        </div>
      )}

      {p.estado === 'conflito' && p.conflito && (
        <div role="alert" className="space-y-3 border-l-2 border-atencao pl-4">
          <p className="text-sm text-tinta-2">
            <strong className="font-semibold text-tinta">{p.conflito.por}</strong> gravou a versão {p.conflito.versao} em {dataHora(p.conflito.em)}, depois que você abriu
            este registro. Suas alterações ainda não foram gravadas; nenhuma versão se perde.
          </p>
          <div className="flex flex-wrap gap-2">
            <Botao tamanho="sm" onClick={p.onCarregarNuvem}>
              Carregar a versão gravada
            </Botao>
            <Botao tamanho="sm" variante="primario" onClick={p.onSobrescrever}>
              Gravar a minha por cima
            </Botao>
          </div>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 border-y border-linha py-4 lg:grid-cols-4">
        {dados.map(([t, d]) => (
          <div key={t} className="min-w-0">
            <dt className="text-[13px] text-tinta-3">{t}</dt>
            <dd className="num mt-0.5 truncate text-sm text-tinta" title={d}>
              {d}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-[13px] text-tinta-3">
        {origem}{' '}
        {agente
          ? 'Cada afirmação traz a fonte e foi conferida por código e por um verificador independente; ainda assim, a revisão humana é obrigatória.'
          : 'A IA pode errar fatos, datas e citações: confira os autos, os prazos e os precedentes antes de usar.'}
      </p>
    </header>
  );
};
