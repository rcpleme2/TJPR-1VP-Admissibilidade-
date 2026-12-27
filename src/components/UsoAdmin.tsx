import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { nuvem, type UsoAdmin as Dados } from '../lib/nuvem';
import { campoSelect, Nota } from './ui';
import { nomeMes, usd } from './UsoChaveGeral';

const tamanho = (b: number) =>
  b >= 1024 ** 3 ? `${(b / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.ceil(b / 1024).toLocaleString('pt-BR')} KB`;
const ultimosMeses = () => {
  const h = new Date();
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
};

/** Painel do administrador: custo da API por usuário no mês e espaço ocupado pelos arquivos guardados. */
export const UsoAdmin: React.FC = () => {
  const [mes, setMes] = useState(ultimosMeses()[0]);
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vale = true;
    setErro('');
    nuvem.uso(mes).then(
      (x) => vale && setD(x),
      (e: Error) => vale && setErro(e.message),
    );
    return () => void (vale = false);
  }, [mes]);

  if (erro) return <Nota tom="obice">{erro}</Nota>;
  if (!d)
    return (
      <p className="flex items-center gap-2 text-[13px] text-tinta-3">
        <Loader2 className="size-3.5 animate-spin" /> Consultando…
      </p>
    );
  const { gasto: g, espaco: e } = d;
  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-sm font-semibold text-tinta">Custo da API de todos os usuários</h3>
          <select aria-label="Mês" value={mes} onChange={(x) => setMes(x.target.value)} className={`${campoSelect} !w-auto`}>
            {ultimosMeses().map((m) => (
              <option key={m} value={m}>
                {nomeMes(m)}
              </option>
            ))}
          </select>
        </div>
        <p className="num text-[24px] font-semibold text-toga">{usd(g.geralUsd + g.propriaUsd)}</p>
        {g.ilegivel && <Nota tom="obice">Parte do registro deste mês não pôde ser lida: o total está incompleto.</Nota>}
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-linha text-left text-tinta-3">
                <th className="py-1.5 font-medium">Usuário</th>
                {['Pedidos', 'Chave geral', 'Chave própria', 'Total'].map((h) => (
                  <th key={h} className="py-1.5 pl-3 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {g.usuarios.map((u) => (
                <tr key={u.id} className="border-b border-linha/60 text-right">
                  <td className="py-1.5 text-left text-tinta">{u.nome}</td>
                  <td className="py-1.5 pl-3 text-tinta-2">{u.pedidos}</td>
                  <td className="py-1.5 pl-3 text-tinta-2">{usd(u.geralUsd)}</td>
                  <td className="py-1.5 pl-3 text-tinta-2">{usd(u.propriaUsd)}</td>
                  <td className="py-1.5 pl-3 font-medium text-tinta">{usd(u.geralUsd + u.propriaUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-tinta-3">Valores estimados pelo uso informado pela API. O uso com chave própria passou a ser medido em 27/12/2026; o que veio antes não aparece aqui.</p>
      </section>

      <section className="space-y-3 border-t border-linha pt-4">
        <h3 className="text-sm font-semibold text-tinta">Espaço ocupado pelos arquivos salvos</h3>
        <dl className="num grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[1fr_auto]">
          <dt className="text-tinta-2">Peças anonimizadas, de {e.pecas.itens} {e.pecas.itens === 1 ? 'exame' : 'exames'} (apagadas após {e.dias} dias)</dt>
          <dd className="font-medium text-tinta sm:text-right">{tamanho(e.pecas.bytes)}</dd>
          <dt className="text-tinta-2">Bases do STJ e preferências dos usuários ({e.bases.itens} arquivos)</dt>
          <dd className="font-medium text-tinta sm:text-right">{tamanho(e.bases.bytes)}</dd>
          <dt className="font-medium text-tinta">Total</dt>
          <dd className="font-medium text-tinta sm:text-right">{tamanho(e.pecas.bytes + e.bases.bytes)}</dd>
        </dl>
        <p className="text-[12px] text-tinta-3">Tamanho dos arquivos compactados. Não inclui os registros dos exames, que são dados do banco. PDFs não são guardados.</p>
        {!e.guardaPecas && (
          <Nota tom="atencao">As peças ainda não estão sendo guardadas: o banco de dados não está configurado como localizado no Brasil. Execute a mudança para São Paulo (scripts/migrar-brasil.sh).</Nota>
        )}
        {e.local && <p className="text-[13px] text-tinta-2">Local do banco de dados: {e.local === 'southamerica-east1' ? 'São Paulo, Brasil' : e.local}.</p>}
      </section>
    </div>
  );
};
