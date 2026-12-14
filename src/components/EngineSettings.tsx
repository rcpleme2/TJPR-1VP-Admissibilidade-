import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import { listarModelos, type ConfigServidor } from '../lib/api';
import type { ConfigMotor } from '../lib/storage';
import type { Provedor } from '../types/admissibility';
import { Ajuda, Botao, campo, campoSelect, Nota, Rotulo } from './ui';
import { UsoChaveGeral } from './UsoChaveGeral';
import { DESCRICAO_NIVEL, ETAPAS_ASSISTENTE, FAMILIA_NIVEL, NIVEIS, nivelDoValor, ROTULO_ETAPA, ROTULO_NIVEL, valorNivel, type Nivel } from '../../shared/modelos';

interface Props {
  config: ConfigMotor;
  onConfig: (c: ConfigMotor) => void;
  chaves: Partial<Record<Provedor, string>>;
  onChaves: (c: Partial<Record<Provedor, string>>) => void;
  servidor: ConfigServidor | null;
  /** Fornecedores escolhidos em "Quem faz cada papel" (pela API), com o papel de cada um. */
  papeis: Array<{ provedor: Provedor; papel: string }>;
  /** Administrador: vê o consumo da chave geral mesmo usando a própria chave. */
  admin?: boolean;
}

const MOTORES: Array<{ id: Provedor; nome: string; empresa: string; onde: string }> = [
  { id: 'gemini', nome: 'Gemini', empresa: 'Google', onde: 'aistudio.google.com/apikey' },
  { id: 'claude', nome: 'Claude', empresa: 'Anthropic', onde: 'console.anthropic.com' },
  { id: 'gpt', nome: 'GPT', empresa: 'OpenAI', onde: 'platform.openai.com/api-keys' },
];

export const EngineSettings: React.FC<Props> = ({ config, onConfig, chaves, onChaves, servidor, papeis, admin }) => {
  const [mostrar, setMostrar] = useState(false);
  // só os fornecedores escolhidos nos papéis: aqui se configura a chave e o nível de cada um, não se escolhe outro motor
  const p = papeis.some((x) => x.provedor === config.provider) ? config.provider : (papeis[0]?.provedor ?? config.provider);
  const info = MOTORES.find((m) => m.id === p)!;
  const temChaveNoServidor = Boolean(servidor?.serverKeys.includes(p));
  const usandoServidor = temChaveNoServidor && config.usarChaveDoServidor;
  const pronto = usandoServidor || Boolean(chaves[p]);
  const [consulta, setConsulta] = useState<{ carregando: boolean; erro?: string; ok?: string }>({ carregando: false });
  const nivelAtual = nivelDoValor(config.model[p]) ?? 'intermediario';
  const resolvidos = config.niveis?.[p];
  const modeloDo = (n: Nivel) => resolvidos?.[n]?.id ?? servidor?.modelosReserva?.[p]?.[n];
  // os níveis permitidos pelo administrador valem só para a chave geral; com a própria chave, todos ficam livres
  const permitidos: readonly Nivel[] = usandoServidor ? (servidor?.niveisPermitidos ?? NIVEIS) : NIVEIS;
  const permitido = (n: Nivel) => permitidos.includes(n);
  const etapasBloqueadas = ETAPAS_ASSISTENTE.filter((e) => config.etapas?.[e] && !permitido(config.etapas[e] as Nivel));

  const conferir = async () => {
    setConsulta({ carregando: true });
    try {
      const r = await listarModelos(p, usandoServidor ? undefined : chaves[p]);
      onConfig({ ...config, modelosDisponiveis: { ...config.modelosDisponiveis, [p]: r.modelos }, niveis: { ...config.niveis, [p]: r.niveis } });
      const daLista = NIVEIS.filter((n) => r.niveis?.[n]?.origem === 'lista').length;
      setConsulta({
        carregando: false,
        ok: daLista === 3 ? 'Modelos conferidos: os três níveis estão disponíveis para esta chave.' : 'Conferido. Onde a chave não lista um modelo da família, vale o modelo de reserva.',
      });
    } catch (e) {
      setConsulta({ carregando: false, erro: (e as Error).message });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-tinta-2">
          Chave e nível {papeis.length > 1 ? 'de cada motor' : `do ${info.nome} (${papeis[0]?.papel ?? 'analista'})`}
        </p>
        {papeis.length > 1 && (
          <div role="tablist" aria-label="Motor a configurar" className="grid grid-cols-2 rounded-md border border-linha-forte p-0.5">
            {papeis.map(({ provedor, papel }) => (
              <button
                key={provedor}
                type="button"
                role="tab"
                aria-selected={p === provedor}
                onClick={() => onConfig({ ...config, provider: provedor })}
                className={`h-8 rounded-[5px] text-sm transition-colors ${p === provedor ? 'bg-toga font-medium text-white' : 'text-tinta-2 hover:text-tinta'}`}
              >
                {nomeMotor(provedor).nome} <span className={p === provedor ? 'text-white/80' : 'text-tinta-3'}>({papel})</span>
              </button>
            ))}
          </div>
        )}
        <Ajuda>O motor de cada papel é escolhido acima, em “Quem faz cada papel”.</Ajuda>
      </div>

      {temChaveNoServidor && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-tinta-2">
          <input type="checkbox" checked={config.usarChaveDoServidor} onChange={(e) => onConfig({ ...config, usarChaveDoServidor: e.target.checked })} />
          Usar a chave geral do sistema
        </label>
      )}
      {(usandoServidor || (admin && temChaveNoServidor)) && <UsoChaveGeral />}

      {!usandoServidor && (
        <div>
          <Rotulo htmlFor="api-key">Chave de API da {info.empresa}</Rotulo>
          <div className="relative">
            <input
              id="api-key"
              type={mostrar ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={chaves[p] ?? ''}
              onChange={(e) => onChaves({ ...chaves, [p]: e.target.value.trim() })}
              placeholder={info.onde}
              className={`${campo} pr-9`}
            />
            <button
              type="button"
              onClick={() => setMostrar((v) => !v)}
              aria-label={mostrar ? 'Ocultar chave' : 'Mostrar chave'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-tinta-3 hover:text-tinta"
            >
              {mostrar ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] text-tinta-2">
            <input type="checkbox" checked={config.lembrarChaves} onChange={(e) => onConfig({ ...config, lembrarChaves: e.target.checked })} />
            Lembrar neste navegador
          </label>
        </div>
      )}

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium text-tinta-2">Nível do modelo</legend>
        {temChaveNoServidor && !usandoServidor && servidor?.niveisPermitidos && servidor.niveisPermitidos.length < NIVEIS.length && (
          <Ajuda className="mb-2">
            Com a sua própria chave, todos os níveis ficam liberados. Os níveis desabilitados pelo administrador valem só para a chave geral (marque “Usar a chave geral do sistema” para
            usá-la).
          </Ajuda>
        )}
        {!permitido(nivelAtual) && (
          <Nota tom="obice" className="mb-2" role="alert">
            O nível {ROTULO_NIVEL[nivelAtual]} não está liberado para a chave geral. Escolha outro ou use a sua própria chave.
          </Nota>
        )}
        <div className="space-y-1.5">
          {NIVEIS.map((n) => {
            const ativo = nivelAtual === n;
            const id = modeloDo(n);
            const bloqueado = !permitido(n);
            return (
              <label
                key={n}
                className={`flex gap-3 rounded-md border px-3 py-2.5 transition-colors ${bloqueado ? 'cursor-not-allowed border-linha bg-sup2 opacity-60' : `cursor-pointer ${ativo ? 'border-toga bg-toga-claro' : 'border-linha-forte bg-folha hover:border-tinta-3'}`}`}
              >
                <input
                  type="radio"
                  name={`nivel-${p}`}
                  className="mt-1"
                  checked={ativo}
                  disabled={bloqueado}
                  onChange={() => onConfig({ ...config, model: { ...config.model, [p]: valorNivel(n) } })}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className={`text-sm font-semibold ${ativo ? 'text-toga' : 'text-tinta'}`}>{ROTULO_NIVEL[n]}</span>
                    <span className="text-[13px] text-tinta-2">
                      {info.nome} {FAMILIA_NIVEL[p][n]}
                    </span>
                    {id && <span className="num truncate text-[12px] text-tinta-3">{id}</span>}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-tinta-3">{bloqueado ? 'Não liberado para a chave geral (com a sua própria chave, pode usar).' : DESCRICAO_NIVEL[n]}</span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Botao tamanho="sm" onClick={conferir} disabled={!pronto || consulta.carregando} title={pronto ? 'Conferir quais modelos a chave pode usar' : 'Informe a chave primeiro'}>
            {consulta.carregando ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Conferir com a chave
          </Botao>
        </div>
        {consulta.erro ? (
          <Ajuda className="text-obice">{consulta.erro}</Ajuda>
        ) : consulta.ok ? (
          <Ajuda>{consulta.ok}</Ajuda>
        ) : (
          <Ajuda>Na análise, o sistema usa o modelo mais recente da família escolhida que a sua chave permite. A escolha fica salva neste navegador.</Ajuda>
        )}
      </fieldset>

      {p === 'claude' && (
        <label className="flex cursor-pointer items-start gap-2 text-sm text-tinta">
          <input type="checkbox" className="mt-0.5" checked={config.loteClaude} onChange={(e) => onConfig({ ...config, loteClaude: e.target.checked })} />
          <span>
            Enviar a fase complexa em lote
            <span className="block text-[13px] leading-snug text-tinta-3">
              Vale para o pedido 3 (demais requisitos) e a verificação dele; os pedidos 1 e 2 vão sempre direto. Metade do preço dos tokens, com a mesma resposta: o pedido entra numa fila da
              Anthropic e costuma levar alguns minutos. Enquanto isso, o que já chegou fica na tela; se a página fechar, o resultado é buscado quando o registro for aberto de novo.
            </span>
          </span>
        </label>
      )}

      <fieldset>
        <legend className="mb-1 text-[13px] font-medium text-tinta-2">Nível por etapa do assistente</legend>
        <Ajuda className="mb-2">
          Cada pedido à IA pode usar um nível diferente. Por exemplo, {info.nome} {FAMILIA_NIVEL[p].basico} na leitura inicial e {info.nome} {FAMILIA_NIVEL[p].intermediario} nos demais requisitos. Em
          “Nível geral” vale a escolha acima.
        </Ajuda>
        <div className="space-y-2.5">
          {ETAPAS_ASSISTENTE.map((e) => (
            <div key={e} className="grid gap-1 sm:grid-cols-[1fr_220px] sm:items-center sm:gap-3">
              <label htmlFor={`etapa-${e}`} className="min-w-0">
                <span className="block text-sm text-tinta">{ROTULO_ETAPA[e].titulo}</span>
                <span className="block text-[12px] leading-snug text-tinta-3">{ROTULO_ETAPA[e].dica}</span>
              </label>
              <select
                id={`etapa-${e}`}
                className={campoSelect}
                value={config.etapas?.[e] ?? ''}
                onChange={(ev) => onConfig({ ...config, etapas: { ...config.etapas, [e]: ev.target.value as Nivel | '' } })}
              >
                <option value="">Nível geral ({ROTULO_NIVEL[nivelAtual].toLowerCase()})</option>
                {NIVEIS.filter((n) => permitido(n) || config.etapas?.[e] === n).map((n) => (
                  <option key={n} value={n} disabled={!permitido(n)}>
                    {ROTULO_NIVEL[n]}: {info.nome} {FAMILIA_NIVEL[p][n]}
                    {permitido(n) ? '' : ' (desabilitado)'}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {etapasBloqueadas.length > 0 && (
          <p className="mt-2 text-[13px] text-obice" role="alert">
            Nível não liberado para a chave geral em: {etapasBloqueadas.map((e) => ROTULO_ETAPA[e].titulo).join('; ')}. Escolha outro.
          </p>
        )}
        {ETAPAS_ASSISTENTE.some((e) => config.etapas?.[e]) && (
          <button type="button" onClick={() => onConfig({ ...config, etapas: { dados: '', triagem: '', requisitos: '' } })} className="mt-2 text-[12px] text-tinta-3 underline-offset-2 hover:text-tinta hover:underline">
            Usar o nível geral em todas as etapas
          </button>
        )}
      </fieldset>

      <p className="text-[13px] leading-snug text-tinta-3">
        {usandoServidor
          ? `A chave geral fica cifrada no servidor e nunca é enviada ao navegador; o uso é descontado dos limites definidos pelo administrador.`
          : `A sua chave só é repassada à ${info.empresa} na análise e na consulta de modelos; não é gravada nem registrada, e o uso não é descontado dos limites da chave geral.`}
      </p>
    </div>
  );
};

export const nomeMotor = (p: Provedor) => MOTORES.find((m) => m.id === p)!;
