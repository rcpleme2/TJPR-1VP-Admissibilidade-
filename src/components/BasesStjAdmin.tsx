import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { nuvem, type ResultadoSumulas, type SituacaoBasesStj } from '../lib/nuvem';
import { definirSumulasStj } from '../../shared/sumulasStj';
import { Ajuda, Botao, dataHora, Nota } from './ui';
import { dataBr } from '../../shared/datas';

const mesAno = (aaaammdd?: string) => (aaaammdd ? `${aaaammdd.slice(4, 6)}/${aaaammdd.slice(0, 4)}` : '');
/** "aaaa-mm-dd" (base que acompanha o sistema) ou data e hora (base atualizada pelo administrador). */
const versao = (em: string) => (em.length <= 10 ? dataBr(em) : dataHora(em));
const lista = (ns: number[]) => (ns.length > 12 ? `${ns.slice(0, 12).join(', ')} e mais ${ns.length - 12}` : ns.join(', '));

/** Painel do administrador: situação das bases oficiais do STJ e atualização das súmulas e da jurisprudência. */
export const BasesStjAdmin: React.FC = () => {
  const [s, setS] = useState<SituacaoBasesStj | null>(null);
  const [erro, setErro] = useState('');
  const [sumulas, setSumulas] = useState<{ andamento?: boolean; resultado?: ResultadoSumulas; erro?: string }>({});
  const [juris, setJuris] = useState<{ andamento?: string; msg?: string; erro?: string }>({});
  const parar = useRef(false);

  useEffect(() => {
    nuvem.basesStj.situacao().then(setS, (e: Error) => setErro(e.message));
    return () => {
      parar.current = true;
    };
  }, []);

  const atualizarSumulas = async () => {
    setSumulas({ andamento: true });
    try {
      const r = await nuvem.basesStj.atualizarSumulas();
      setS((x) => (x ? { ...x, sumulas: r.sumulas } : x));
      setSumulas({ resultado: r.resultado });
      // a base deste navegador também passa a ser a nova
      void nuvem.sumulasStj('').then((x) => x.sumulas && definirSumulasStj(x.sumulas, x.em));
    } catch (e) {
      setSumulas({ erro: (e as Error).message });
    }
  };

  /** Cada chamada processa alguns arquivos; repete enquanto houver pendentes e algum avanço. */
  const atualizarJurisprudencia = async () => {
    parar.current = false;
    let total = 0;
    setJuris({ andamento: 'Consultando o portal de dados abertos do STJ…' });
    try {
      for (;;) {
        const r = await nuvem.basesStj.atualizarJurisprudencia();
        total += r.processados;
        setS((x) => (x ? { ...x, jurisprudencia: r.situacao } : x));
        if (!r.pendentes || !r.processados || parar.current) {
          const falhas = r.falhas.length ? ` ${r.falhas.length} arquivo(s) falharam: ${r.falhas.slice(0, 3).join('; ')}.` : '';
          const resto = r.pendentes ? ` Faltam ${r.pendentes} arquivo(s): clique de novo para continuar.` : '';
          setJuris({ msg: `${total ? `${total} arquivo(s) processado(s).` : 'A base já estava em dia.'}${resto}${falhas}` });
          return;
        }
        setJuris({ andamento: `${total} arquivo(s) processado(s); faltam ${r.pendentes}…` });
      }
    } catch (e) {
      setJuris({ erro: (e as Error).message });
    }
  };

  if (!s)
    return erro ? (
      <Nota tom="obice">{erro}</Nota>
    ) : (
      <p className="flex items-center gap-2 text-sm text-tinta-3">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </p>
    );

  const j = s.jurisprudencia;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-tinta">Súmulas do STJ</h3>
        <p className="text-sm text-tinta-2">
          {s.sumulas.total} súmulas (até a nº {s.sumulas.ultima}), {s.sumulas.canceladas} canceladas ou revogadas. Versão de {versao(s.sumulas.em)}.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Botao onClick={atualizarSumulas} disabled={sumulas.andamento}>
            {sumulas.andamento ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Atualizar súmulas
          </Botao>
          {sumulas.resultado && (
            <span className="text-[13px] text-ok" role="status">
              {sumulas.resultado.novas.length || sumulas.resultado.canceladasAgora.length || sumulas.resultado.alteradas.length
                ? [
                    sumulas.resultado.novas.length ? `novas: ${lista(sumulas.resultado.novas)}` : '',
                    sumulas.resultado.canceladasAgora.length ? `canceladas: ${lista(sumulas.resultado.canceladasAgora)}` : '',
                    sumulas.resultado.alteradas.length ? `alteradas: ${lista(sumulas.resultado.alteradas)}` : '',
                  ]
                    .filter(Boolean)
                    .join('; ')
                : 'Atualizada, sem mudanças nos enunciados.'}
            </span>
          )}
          {sumulas.erro && (
            <span className="text-[13px] text-obice" role="alert">
              {sumulas.erro}
            </span>
          )}
        </div>
        <Ajuda>
          Baixa o PDF oficial de enunciados do site do STJ, confere a numeração e só troca a base se a leitura estiver íntegra. Vale para todos os usuários.
        </Ajuda>
      </section>

      <section className="space-y-2 border-t border-linha pt-4">
        <h3 className="text-sm font-semibold text-tinta">Jurisprudência do STJ (Súmula 83)</h3>
        <p className="text-sm text-tinta-2">
          {j.disponivel && j.arquivos
            ? `${j.acordaos.toLocaleString('pt-BR')} acórdãos de ${j.meses} meses (${j.arquivos} arquivos dos órgãos julgadores), o mais recente de ${mesAno(j.maisRecente)}. Atualizada em ${j.em ? dataHora(j.em) : '—'}.`
            : 'Ainda não carregada. A primeira carga leva alguns minutos; o exame funciona sem ela.'}
        </p>
        {j.semTexto > 0 && (
          <p className="text-sm text-atencao">
            Falta montar o índice por palavras de {j.semTexto} arquivo(s). Até lá, a pesquisa de cada questão usa só os artigos. Clique em “Atualizar jurisprudência”: não é preciso baixar os arquivos de novo.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Botao onClick={atualizarJurisprudencia} disabled={Boolean(juris.andamento) || j.atualizando}>
            {juris.andamento ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Atualizar jurisprudência
          </Botao>
          {juris.andamento && (
            <span className="text-[13px] text-tinta-3" role="status">
              {juris.andamento}
            </span>
          )}
          {juris.msg && (
            <span className="text-[13px] text-ok" role="status">
              {juris.msg}
            </span>
          )}
          {juris.erro && (
            <span className="text-[13px] text-obice" role="alert">
              {juris.erro}
            </span>
          )}
        </div>
        <Ajuda>
          Espelhos de acórdãos publicados nos dados abertos do STJ (Corte Especial, Seções e Turmas), dos últimos meses. No exame dos requisitos, cada questão recebe os
          acórdãos que aplicam os mesmos dispositivos legais, para a conclusão sobre a Súmula 83/STJ. Mantenha a página aberta durante a atualização; a base
          nova é publicada mês a mês.
        </Ajuda>
      </section>

      <section className="space-y-2 border-t border-linha pt-4">
        <h3 className="text-sm font-semibold text-tinta">Temas repetitivos e de relevância</h3>
        <p className="text-sm text-tinta-2">
          {s.temas.disponivel
            ? `${s.temas.temas.toLocaleString('pt-BR')} temas, versão de ${s.temas.atualizadaEm ? dataHora(s.temas.atualizadaEm) : '—'}.`
            : `Indisponível agora${s.temas.erro ? `: ${s.temas.erro}` : ''}.`}
        </p>
        <Ajuda>Atualizada automaticamente a partir dos dados abertos do STJ.</Ajuda>
      </section>
    </div>
  );
};
