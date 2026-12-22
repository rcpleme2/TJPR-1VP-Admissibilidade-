import React, { useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, Loader2, Search } from 'lucide-react';
import type { EntradaBase } from '../../shared/precedentesBase';
import type { SugestaoTemaStj } from '../../shared/schema';
import {
  citacaoAcordao,
  ementaComReferencia,
  linkInteiroTeor,
  nomeProprio,
  ORGAOS_JURIS,
  ROTULO_ORGAO,
  rotuloChave,
  type AcordaoEncontrado,
} from '../../shared/jurisprudenciaStj';
import { nuvem } from '../lib/nuvem';
import { ConsultaPrecedentes } from './ConsultaPrecedentes';
import { ItemTemaStj } from './BaseTemasStj';
import { Abas, Botao, botao, campo, campoSelect, Folha } from './ui';

type Aba = 'sumulas' | 'temas' | 'jurisprudencia';

interface Props {
  baseCustom: EntradaBase[];
  onBaseChange: (b: EntradaBase[]) => void;
  onClose: () => void;
}

const dataBr = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('/') : iso);

/** Pesquisa nas bases oficiais (súmulas, temas e jurisprudência do STJ), separada da análise, sem IA. */
export const PesquisaView: React.FC<Props> = ({ baseCustom, onBaseChange, onClose }) => {
  const [aba, setAba] = useState<Aba>('sumulas');
  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={onClose} className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
          <ArrowLeft className="size-3.5" /> Voltar
        </button>
        <h1 className="mt-3 font-serif text-[32px] font-semibold leading-[1.1] tracking-[-0.015em] text-tinta">Pesquisa</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-tinta-2">
          Consulta direta às bases oficiais guardadas no sistema, sem IA e sem custo de API. O que não constar delas deve ser conferido nos portais do STJ e do
          STF.
        </p>
      </div>
      <div className="border-b border-linha">
        <Abas
          rotulo="Bases de pesquisa"
          ativa={aba}
          onChange={setAba}
          quebrar
          itens={[
            { id: 'sumulas', rotulo: 'Súmulas' },
            { id: 'temas', rotulo: 'Temas do STJ' },
            { id: 'jurisprudencia', rotulo: 'Jurisprudência do STJ' },
          ]}
        />
      </div>
      {/* as abas ficam montadas: a pesquisa feita numa não se perde ao passar para outra */}
      <div hidden={aba !== 'sumulas'}>
        <ConsultaPrecedentes embutido baseCustom={baseCustom} onBaseChange={onBaseChange} />
      </div>
      <div hidden={aba !== 'temas'}>
        <PesquisaTemas />
      </div>
      <div hidden={aba !== 'jurisprudencia'}>
        <PesquisaJurisprudencia />
      </div>
    </div>
  );
};

const PesquisaTemas: React.FC = () => {
  const [q, setQ] = useState('');
  const [pendentes, setPendentes] = useState(false);
  const [estado, setEstado] = useState<{ carregando?: boolean; erro?: string; temas?: SugestaoTemaStj[]; em?: string }>({});

  const pesquisar = async (e: React.FormEvent) => {
    e.preventDefault();
    const texto = q.trim();
    if (!texto) return;
    const numero = /^(tema\s*)?\d[\d.]*$/i.test(texto) ? texto.replace(/\D/g, '') : undefined;
    if (!numero && texto.length < 3) return setEstado({ erro: 'Digite o número do tema ou ao menos 3 letras.' });
    setEstado({ carregando: true });
    try {
      const r = await nuvem.temasStj(numero ? { numero } : { q: texto, pendentes });
      setEstado({ temas: r.temas, em: r.atualizadaEm });
    } catch (err) {
      setEstado({ erro: (err as Error).message });
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={pesquisar} className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-tinta-3" />
          <input
            type="search"
            aria-label="Pesquisar temas do STJ"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Número do tema (1.076) ou palavras da questão de direito"
            className={`${campo} h-12 pl-11 text-[15px]`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-[13px] text-tinta-2">
            <input type="checkbox" checked={pendentes} onChange={(e) => setPendentes(e.target.checked)} />
            só temas com mérito pendente
          </label>
          <Botao type="submit" variante="primario" tamanho="sm" disabled={estado.carregando}>
            {estado.carregando ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Pesquisar
          </Botao>
        </div>
      </form>
      {estado.erro && (
        <p role="alert" className="text-sm text-obice">
          {estado.erro}
        </p>
      )}
      {estado.temas &&
        (estado.temas.length === 0 ? (
          <p className="py-4 text-sm text-tinta-3">Nenhum tema encontrado. Tente outras palavras.</p>
        ) : (
          <Folha as="div" className="px-5 sm:px-6">
            <ul className="divide-y divide-linha">
              {estado.temas.map((t) => (
                <ItemTemaStj key={`${t.especie}${t.numero}`} t={t} incluido={false} copiavel />
              ))}
            </ul>
          </Folha>
        ))}
      <p className="text-[12px] text-tinta-3">
        Temas repetitivos e de relevância dos dados abertos do STJ: questão submetida, situação, ordem de suspensão e tese.
        {estado.em ? ` Base de ${new Date(estado.em).toLocaleDateString('pt-BR')}.` : ''}
      </p>
    </div>
  );
};

const PesquisaJurisprudencia: React.FC = () => {
  const [f, setF] = useState({ dispositivos: '', q: '', orgao: '', desde: '', ate: '' });
  const [estado, setEstado] = useState<{ carregando?: boolean; erro?: string; acordaos?: AcordaoEncontrado[]; chaves?: string[]; em?: string; parcial?: { lidos: number; total: number } }>({});
  const [copiado, setCopiado] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  const pesquisar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.dispositivos.trim()) return setEstado({ erro: 'Informe ao menos um dispositivo, por exemplo "art. 51 da Lei 8.245/91".' });
    setEstado({ carregando: true });
    setAbertos(new Set());
    try {
      const r = await nuvem.jurisprudenciaStj(f);
      setEstado({ acordaos: r.acordaos, chaves: r.chaves, em: r.em, parcial: r.parcial });
    } catch (err) {
      setEstado({ erro: (err as Error).message });
    }
  };

  const copiar = (id: string, texto: string) =>
    navigator.clipboard
      .writeText(texto)
      .then(() => {
        setCopiado(id);
        setTimeout(() => setCopiado(''), 2000);
      })
      .catch(() => undefined);

  return (
    <div className="space-y-4">
      <form onSubmit={pesquisar} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="juris-disp" className="mb-1 block text-[13px] font-medium text-tinta-3">
              Dispositivos (obrigatório)
            </label>
            <input
              id="juris-disp"
              value={f.dispositivos}
              onChange={(e) => setF({ ...f, dispositivos: e.target.value })}
              placeholder="arts. 186 e 927 do CC; art. 51 da Lei 8.245/91"
              className={campo}
            />
          </div>
          <div>
            <label htmlFor="juris-q" className="mb-1 block text-[13px] font-medium text-tinta-3">
              Palavras (opcional, para ordenar)
            </label>
            <input
              id="juris-q"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
              placeholder="inscrição indevida, dano moral"
              className={campo}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="juris-orgao" className="mb-1 block text-[13px] font-medium text-tinta-3">
              Órgão julgador
            </label>
            <select id="juris-orgao" value={f.orgao} onChange={(e) => setF({ ...f, orgao: e.target.value })} className={`${campoSelect} !w-auto`}>
              <option value="">Todos</option>
              {ORGAOS_JURIS.map((o) => (
                <option key={o} value={o}>
                  {ROTULO_ORGAO[o]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="juris-desde" className="mb-1 block text-[13px] font-medium text-tinta-3">
              Julgado de
            </label>
            <input id="juris-desde" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} className={`${campo} !w-auto`} />
          </div>
          <div>
            <label htmlFor="juris-ate" className="mb-1 block text-[13px] font-medium text-tinta-3">
              até
            </label>
            <input id="juris-ate" type="date" value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} className={`${campo} !w-auto`} />
          </div>
          <Botao type="submit" variante="primario" disabled={estado.carregando}>
            {estado.carregando ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Pesquisar
          </Botao>
        </div>
      </form>

      {estado.erro && (
        <p role="alert" className="text-sm text-obice">
          {estado.erro}
        </p>
      )}
      {estado.acordaos && (
        <p className="text-[13px] text-tinta-3" role="status">
          {estado.acordaos.length === 0
            ? 'Nenhum acórdão da base aplica esses dispositivos no período escolhido.'
            : `${estado.acordaos.length} acórdão(s) que aplicam ${estado.chaves!.map(rotuloChave).join('; ')}, dos mais próximos aos menos próximos.`}
          {estado.parcial &&
            ` A pesquisa leu os ${estado.parcial.lidos} arquivos mensais mais recentes de ${estado.parcial.total} com esses dispositivos; para alcançar os demais, escolha o órgão ou um período menor.`}
        </p>
      )}
      {estado.acordaos && estado.acordaos.length > 0 && (
        <Folha as="div">
          <ul className="divide-y divide-linha">
            {estado.acordaos.map((a) => {
              const id = `${a.processo}-${a.data}`;
              const citacao = citacaoAcordao(a);
              const link = linkInteiroTeor(a);
              const aberto = abertos.has(id);
              return (
                <li key={id} className="px-5 py-5 sm:px-6">
                  <h3 className="font-serif text-[17px] font-semibold text-tinta">{a.processo}</h3>
                  <p className="mt-0.5 text-[13px] text-tinta-3">
                    {a.orgao} · Rel. Min. {nomeProprio(a.relator)} · julgado em {dataBr(a.data)}
                    {a.publicacao ? ` · ${a.publicacao.replace(' ', ' de ')}` : ''}
                    {a.dispositivos.length ? ` · ${a.dispositivos.map(rotuloChave).join('; ')}` : ''}
                  </p>
                  {a.ressalva && <p className="mt-1 text-[13px] text-atencao">{a.ressalva}. Confira a ementa.</p>}
                  <p className="mt-2 max-w-[80ch] font-serif text-[15px] leading-[1.6] text-tinta">
                    {aberto || a.ementa.length <= 500 ? a.ementa : `${a.ementa.slice(0, 500)}…`}
                  </p>
                  {a.ementa.length > 500 && (
                    <button
                      type="button"
                      onClick={() => setAbertos((s) => new Set(aberto ? [...s].filter((x) => x !== id) : [...s, id]))}
                      aria-expanded={aberto}
                      className="mt-1 text-[13px] text-toga underline-offset-2 hover:underline"
                    >
                      {aberto ? 'Mostrar menos' : 'Ver a ementa inteira'}
                    </button>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Botao
                      tamanho="sm"
                      onClick={() => copiar(`${id}-e`, ementaComReferencia(a))}
                      aria-label={`Copiar a ementa e a referência de ${a.processo}`}
                    >
                      {copiado === `${id}-e` ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />} Copiar ementa e referência
                    </Botao>
                    <Botao tamanho="sm" variante="discreto" onClick={() => copiar(`${id}-r`, citacao)} aria-label={`Copiar só a referência de ${a.processo}`}>
                      {copiado === `${id}-r` ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />} Copiar só a referência
                    </Botao>
                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={botao('discreto', 'sm')}
                        aria-label={`Abrir o inteiro teor de ${a.processo} no site do STJ`}
                      >
                        <ExternalLink className="size-3.5" /> Inteiro teor (STJ)
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Folha>
      )}
      <p className="text-[12px] text-tinta-3">
        Espelhos de acórdãos dos dados abertos do STJ (Corte Especial, Seções e Turmas)
        {estado.em ? `, base de ${new Date(estado.em).toLocaleDateString('pt-BR')}` : ''}. O inteiro teor abre em PDF no site do STJ; acórdãos carregados antes
        desta versão só ganham o link depois da próxima atualização da base. Dispositivos só de cabimento do recurso (arts. 489 e 1.022 do CPC, por exemplo) não
        são indexados.
      </p>
    </div>
  );
};
