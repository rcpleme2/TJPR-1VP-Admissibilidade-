import React, { useEffect, useState } from 'react';
import { Check, KeyRound, Loader2, Trash2 } from 'lucide-react';
import { nuvem, type AlteracaoChaveGeral, type ChaveGeralAdmin as Dados } from '../lib/nuvem';
import { NIVEIS, ROTULO_NIVEL, type Nivel } from '../../shared/modelos';
import { Ajuda, Botao, campo, dataHora, Nota, Rotulo } from './ui';
import { Medidor, nomeMes, usd } from './UsoChaveGeral';

const MOTORES = [
  { id: 'gemini', nome: 'Gemini (Google)' },
  { id: 'claude', nome: 'Claude (Anthropic)' },
  { id: 'gpt', nome: 'GPT (OpenAI)' },
] as const;

const paraNumero = (t: string): number | null => {
  const v = t.trim().replace(/\./g, '').replace(',', '.');
  return v === '' ? null : Number(v);
};
const paraTexto = (n: number | null) => (n === null ? '' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }));

/** Painel do administrador: chave geral (cifrada no servidor), limites mensais e níveis de modelo permitidos. */
export const ChaveGeralAdmin: React.FC<{ onAlterado: () => void }> = ({ onAlterado }) => {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [novas, setNovas] = useState<Partial<Record<(typeof MOTORES)[number]['id'], string>>>({});
  const [form, setForm] = useState({ habilitada: true, geral: '', individual: '', niveis: [...NIVEIS] as Nivel[] });

  const carregar = (x: Dados) => {
    setD(x);
    setForm({ habilitada: x.habilitada, geral: paraTexto(x.limiteGeralUsd), individual: paraTexto(x.limiteIndividualUsd), niveis: x.niveisPermitidos });
  };
  useEffect(() => {
    nuvem.chaveGeral.admin().then(carregar, (e: Error) => setErro(e.message));
  }, []);

  const enviar = async (a: AlteracaoChaveGeral, ok: string) => {
    setSalvando(true);
    setErro('');
    setMsg('');
    try {
      carregar(await nuvem.chaveGeral.alterar(a));
      setMsg(ok);
      onAlterado();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };

  const geral = paraNumero(form.geral);
  const individual = paraNumero(form.individual);
  const invalido = [geral, individual].some((v) => v !== null && (!Number.isFinite(v) || v < 0)) || form.niveis.length === 0;
  const salvarConfig = () =>
    enviar({ habilitada: form.habilitada, limiteGeralUsd: geral, limiteIndividualUsd: individual, niveisPermitidos: form.niveis }, 'Configurações salvas. Valem para todos os usuários.');

  if (!d)
    return erro ? (
      <Nota tom="obice">{erro}</Nota>
    ) : (
      <p className="flex items-center gap-2 text-sm text-tinta-3">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </p>
    );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-tinta">Chave geral</h3>
        <label className="flex cursor-pointer items-start gap-2 text-sm text-tinta">
          <input type="checkbox" className="mt-0.5" checked={form.habilitada} onChange={(e) => setForm({ ...form, habilitada: e.target.checked })} />
          <span>
            Permitir que os usuários analisem com a chave geral
            <span className="block text-[13px] text-tinta-3">Quem preferir pode continuar usando a própria chave, sem consumir os limites abaixo.</span>
          </span>
        </label>

        {!d.mestraPropria && Object.values(d.chaves).some((c) => c?.origem === 'painel') && (
          <Nota tom="atencao">
            O servidor não tem a variável CHAVE_MESTRA: as chaves abaixo estão cifradas com o SESSION_SECRET, e trocá-lo as inutiliza. Crie a CHAVE_MESTRA (32 ou mais caracteres) no Cloud Run, sem mudar o SESSION_SECRET: as chaves
            passam para ela sozinhas.
          </Nota>
        )}
        <div className="space-y-2">
          {MOTORES.map((m) => {
            const c = d.chaves[m.id];
            return (
              <div key={m.id} className="rounded-md border border-linha px-3 py-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-sm font-medium text-tinta">{m.nome}</span>
                  <span className={`text-[12px] ${c && !c.valida ? 'text-obice' : 'text-tinta-3'}`}>
                    {!c
                      ? 'Sem chave'
                      : !c.valida
                        ? 'Cadastrada, mas não abre com a chave mestra atual: cadastre de novo'
                        : c.origem === 'ambiente'
                          ? `Definida no servidor (variável de ambiente) ···${c.final}`
                          : `···${c.final}, cadastrada ${c.em ? `em ${dataHora(c.em)}` : ''}${c.por ? ` por ${c.por}` : ''}`}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <label htmlFor={`geral-${m.id}`} className="sr-only">
                    Nova chave de API do {m.nome}
                  </label>
                  <input
                    id={`geral-${m.id}`}
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={c?.origem === 'painel' ? 'Nova chave (substitui)' : 'Colar a chave de API'}
                    value={novas[m.id] ?? ''}
                    onChange={(e) => setNovas({ ...novas, [m.id]: e.target.value.trim() })}
                    className={`${campo} min-w-0 flex-1`}
                  />
                  <Botao
                    onClick={() =>
                      enviar({ chaves: { [m.id]: novas[m.id] } }, `Chave do ${m.nome} cadastrada.`).then(() => setNovas((n) => ({ ...n, [m.id]: '' })))
                    }
                    disabled={salvando || (novas[m.id] ?? '').length < 8}
                  >
                    <KeyRound className="size-4" /> Salvar
                  </Botao>
                  {c?.origem === 'painel' && (
                    <Botao variante="discreto" onClick={() => enviar({ chaves: { [m.id]: null } }, `Chave do ${m.nome} removida.`)} disabled={salvando} aria-label={`Remover a chave do ${m.nome}`} title="Remover">
                      <Trash2 className="size-4" />
                    </Botao>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <Ajuda>
          A chave é enviada uma única vez, guardada cifrada (AES-256) no servidor e nunca volta ao navegador nem aparece nos registros: aqui se veem só os 4 últimos caracteres. Defina também um teto de
          gastos no console do fornecedor, como segunda barreira.
        </Ajuda>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-tinta">Limites mensais da chave geral</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Rotulo htmlFor="limite-geral">Geral, todos os usuários (US$)</Rotulo>
            <input id="limite-geral" inputMode="decimal" className={campo} placeholder="Sem limite" value={form.geral} onChange={(e) => setForm({ ...form, geral: e.target.value })} />
          </div>
          <div>
            <Rotulo htmlFor="limite-individual">Individual, por usuário (US$)</Rotulo>
            <input id="limite-individual" inputMode="decimal" className={campo} placeholder="Sem limite" value={form.individual} onChange={(e) => setForm({ ...form, individual: e.target.value })} />
          </div>
        </div>
        <Ajuda>
          Em branco, sem limite. O mês é o civil e os contadores recomeçam no dia 1º. O limite é conferido antes de cada pedido (com reserva de {usd(d.reservaUsd)}); um pedido já iniciado pode ultrapassá-lo
          pelo próprio custo.
        </Ajuda>
      </section>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold text-tinta">Níveis de modelo liberados para a chave geral</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {NIVEIS.map((n) => (
            <label key={n} className="flex cursor-pointer items-center gap-2 text-sm text-tinta">
              <input
                type="checkbox"
                checked={form.niveis.includes(n)}
                onChange={(e) => setForm({ ...form, niveis: e.target.checked ? NIVEIS.filter((x) => x === n || form.niveis.includes(x)) : form.niveis.filter((x) => x !== n) })}
              />
              {ROTULO_NIVEL[n]}
            </label>
          ))}
        </div>
        <Ajuda>Vale para todos os usuários que analisam com a chave geral. Quem usa a própria chave escolhe qualquer nível. {form.niveis.length === 0 && <span className="text-obice">Mantenha ao menos um nível.</span>}</Ajuda>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Botao variante="primario" onClick={salvarConfig} disabled={salvando || invalido}>
          {salvando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Salvar configurações
        </Botao>
        {invalido && form.niveis.length > 0 && <span className="text-[13px] text-obice">Limite inválido.</span>}
        {msg && (
          <span className="text-[13px] text-ok" role="status">
            {msg}
          </span>
        )}
        {erro && (
          <span className="text-[13px] text-obice" role="alert">
            {erro}
          </span>
        )}
      </div>

      <section className="space-y-3 border-t border-linha pt-4">
        <h3 className="text-sm font-semibold text-tinta">Consumo em {nomeMes(d.uso.mes)}</h3>
        {d.consumoIlegivel && (
          <Nota tom="obice">
            <p>O registro de consumo deste mês não pôde ser lido. A chave geral está parada, para não passar dos limites sem controle. Confira o gasto no console do fornecedor antes de recomeçar a contagem.</p>
            <div className="mt-2">
              <Botao tamanho="sm" disabled={salvando} onClick={() => window.confirm('Zerar a contagem deste mês e liberar a chave geral?') && enviar({ zerarConsumoIlegivel: true }, 'Contagem do mês recomeçada.')}>
                Zerar a contagem do mês
              </Botao>
            </div>
          </Nota>
        )}
        <Medidor
          rotulo="Todos os usuários"
          usado={d.uso.totalUsd}
          emCurso={d.uso.reservadoUsd}
          limite={d.limiteGeralUsd}
          restante={d.limiteGeralUsd === null ? null : Math.max(0, d.limiteGeralUsd - d.uso.totalUsd - d.uso.reservadoUsd)}
        />
        {d.uso.porUsuario.length ? (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-linha text-left text-tinta-3">
                <th className="py-1.5 font-medium">Usuário</th>
                <th className="py-1.5 text-right font-medium">Pedidos</th>
                <th className="py-1.5 text-right font-medium">Consumo</th>
              </tr>
            </thead>
            <tbody>
              {d.uso.porUsuario.map((u) => (
                <tr key={u.id} className="border-b border-linha/60">
                  <td className="py-1.5 text-tinta">{u.nome}</td>
                  <td className="num py-1.5 text-right text-tinta-2">{u.pedidos}</td>
                  <td className={`num py-1.5 text-right ${d.limiteIndividualUsd !== null && u.usd >= d.limiteIndividualUsd ? 'text-obice' : 'text-tinta'}`}>{usd(u.usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[13px] text-tinta-3">Ninguém usou a chave geral neste mês.</p>
        )}
      </section>
    </div>
  );
};
