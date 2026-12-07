import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, FileQuestion, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import {
  EFEITOS_ENUNCIADO,
  extrairJsonEnunciados,
  paraArquivo,
  PROMPT_EXPORTACAO,
  ROTULO_EFEITO,
  validarImportacao,
  type BaseEnunciados,
  type Decisao,
  type Enunciado,
  type Grupo,
  type RelatorioImportacao,
} from '../../shared/enunciados';
import { normalizar } from '../../shared/agenteChecagens';
import { ErroApi, nuvem } from '../lib/nuvem';
import { Abas, Ajuda, Botao, campo, campoArea, campoSelect, Folha, Marca, Modal, Nota, Rotulo } from './ui';

interface Props {
  base: BaseEnunciados;
  onBase: (b: BaseEnunciados) => void;
  admin: boolean;
  onClose: () => void;
  /** Abre já o seletor de arquivo (atalho "Importar enunciados" da tela inicial). */
  importarAoAbrir?: boolean;
}

type Aba = 'enunciados' | 'grupos' | 'decisoes';
type Form = { tipo: 'grupos'; item: Grupo; idAnterior?: string } | { tipo: 'enunciados'; item: Enunciado; idAnterior?: string } | { tipo: 'decisoes'; item: Decisao; idAnterior?: string };

const baixar = (nome: string, texto: string) => {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const proximoId = (prefixo: string, existentes: string[], digitos: number) => {
  const n = existentes.map((x) => Number(x.replace(new RegExp(`^${prefixo}`), ''))).filter(Number.isFinite);
  return `${prefixo}${String((n.length ? Math.max(...n) : 0) + 1).padStart(digitos, '0')}`;
};

const separar = (t: string) =>
  t
    .split(/[\n;]/)
    .map((x) => x.trim())
    .filter(Boolean);

export const EnunciadosView: React.FC<Props> = ({ base, onBase, admin, onClose, importarAoAbrir }) => {
  const [aba, setAba] = useState<Aba>('enunciados');
  const [q, setQ] = useState('');
  const [grupo, setGrupo] = useState('');
  const [doEnunciado, setDoEnunciado] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [erroForm, setErroForm] = useState('');
  const [msg, setMsg] = useState('');
  const [importacao, setImportacao] = useState<{ nome: string; dados: unknown; rel: RelatorioImportacao; modo: 'mesclar' | 'substituir'; enviando?: boolean; erroServidor?: string } | null>(null);
  const [ajudaAberta, setAjudaAberta] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (importarAoAbrir) arquivo.current?.click();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nomeGrupo = useMemo(() => new Map(base.grupos.map((g) => [g.id, g.nome])), [base.grupos]);
  const decisoesPorEnunciado = useMemo(() => {
    const m = new Map<string, number>();
    base.decisoes.forEach((d) => d.enunciados_ids.forEach((e) => m.set(e, (m.get(e) ?? 0) + 1)));
    return m;
  }, [base.decisoes]);
  const contaGrupo = (id: string) => ({ e: base.enunciados.filter((x) => x.grupo_id === id).length, d: base.decisoes.filter((x) => x.grupo_id === id).length });

  const termo = normalizar(q);
  const casa = (...t: Array<string | null | undefined>) => !termo || normalizar(t.filter(Boolean).join(' ')).includes(termo);
  const enunciados = base.enunciados.filter((e) => (!grupo || e.grupo_id === grupo) && casa(e.id, e.numero, e.texto, e.fundamentos.join(' '), e.palavras_chave.join(' '), e.observacoes));
  const grupos = base.grupos.filter((g) => casa(g.id, g.nome, g.descricao, g.materia));
  const decisoes = base.decisoes.filter((d) => (!grupo || d.grupo_id === grupo) && (!doEnunciado || d.enunciados_ids.includes(doEnunciado)) && casa(d.id, d.processo, d.resumo, d.trecho, d.resultado, d.arquivo));

  // --- edição -------------------------------------------------------------------------------------
  const novo = () => {
    setErroForm('');
    const g = grupo || base.grupos[0]?.id || '';
    if (aba === 'grupos') return setForm({ tipo: 'grupos', item: { id: proximoId('G', base.grupos.map((x) => x.id), 2), nome: '', descricao: null, materia: null } });
    if (!base.grupos.length) return setMsg('Crie um grupo antes.');
    if (aba === 'enunciados')
      return setForm({
        tipo: 'enunciados',
        item: { id: proximoId('E', base.enunciados.map((x) => x.id), 2), grupo_id: g, numero: null, texto: '', tipo_recurso: 'AMBOS', efeito: 'INADMITIR', fundamentos: [], palavras_chave: [], situacao: 'ATIVO', observacoes: null },
      });
    setForm({
      tipo: 'decisoes',
      item: { id: proximoId('D', base.decisoes.map((x) => x.id), 3), processo: null, data: null, tipo_recurso: 'RESP', resultado: null, grupo_id: g, enunciados_ids: doEnunciado ? [doEnunciado] : [], resumo: null, trecho: null, arquivo: null, origem: 'manual' },
    });
  };

  const salvar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!form) return;
    setErroForm('');
    try {
      onBase(await nuvem.enunciados.salvar(form.tipo, form.item, form.idAnterior));
      setForm(null);
      setMsg('Salvo.');
    } catch (e) {
      setErroForm((e as Error).message);
    }
  };

  const excluir = async (tipo: Aba, id: string, descricao: string) => {
    if (!window.confirm(`Excluir ${descricao}?${tipo === 'enunciados' ? ' As decisões continuam na base, sem a ligação com este enunciado.' : ''}`)) return;
    try {
      onBase(await nuvem.enunciados.excluir(tipo, id));
      setMsg('Excluído.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  // --- importação ---------------------------------------------------------------------------------
  const abrirArquivo = async (f: File) => {
    let dados: unknown;
    try {
      dados = extrairJsonEnunciados(await f.text());
    } catch (e) {
      return setMsg(`Não foi possível ler ${f.name}: ${(e as Error).message}`);
    }
    const modo = base.grupos.length || base.enunciados.length ? 'mesclar' : 'substituir';
    setImportacao({ nome: f.name, dados, modo, rel: validarImportacao(dados, modo === 'mesclar' ? base : null) });
  };
  const mudarModo = (modo: 'mesclar' | 'substituir') => importacao && setImportacao({ ...importacao, modo, rel: validarImportacao(importacao.dados, modo === 'mesclar' ? base : null), erroServidor: undefined });
  const confirmarImportacao = async () => {
    if (!importacao) return;
    setImportacao({ ...importacao, enviando: true, erroServidor: undefined });
    try {
      const r = await nuvem.enunciados.importar(importacao.dados, importacao.modo);
      onBase(r.base);
      setMsg(`Importado: ${importacao.rel.grupos.length} grupo(s), ${importacao.rel.enunciados.length} enunciado(s), ${importacao.rel.decisoes.length} decisão(ões).`);
      setImportacao(null);
    } catch (e) {
      const rel = e instanceof ErroApi ? (e.extra?.relatorio as { erros: string[]; avisos: string[] } | undefined) : undefined;
      setImportacao({ ...importacao, enviando: false, erroServidor: (e as Error).message, ...(rel ? { rel: { ...importacao.rel, erros: rel.erros, avisos: rel.avisos, ok: false } } : {}) });
    }
  };
  const novos = (xs: { id: string }[], ys: { id: string }[]) => xs.filter((x) => !ys.some((y) => y.id === x.id)).length;

  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={onClose} className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
          <ArrowLeft className="size-3.5" /> Voltar
        </button>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-serif text-[32px] font-semibold leading-[1.1] tracking-[-0.015em] text-tinta">Enunciados da 1ª VP</h1>
            <p className="mt-2 max-w-2xl text-[15px] text-tinta-2">
              Entendimentos extraídos das decisões da Vice-Presidência, organizados em grupos. Em cada exame novo, o sistema indica o enunciado que se aplica a cada capítulo.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Botao onClick={() => setAjudaAberta(true)}>
              <FileQuestion className="size-4" /> Como gerar o arquivo
            </Botao>
            <Botao onClick={() => arquivo.current?.click()}>
              <Upload className="size-4" /> Importar
            </Botao>
            <Botao onClick={() => baixar(`enunciados-1vp-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(paraArquivo(base), null, 2))} disabled={!base.grupos.length}>
              <Download className="size-4" /> Exportar
            </Botao>
            <input
              ref={arquivo}
              type="file"
              accept=".json,application/json,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) abrirArquivo(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>
        {base.atualizadoEm && (
          <p className="mt-2 text-[13px] text-tinta-3">
            Última alteração por {base.atualizadoPor?.nome ?? '—'} em {new Date(base.atualizadoEm).toLocaleString('pt-BR')}.
          </p>
        )}
      </div>

      {msg && (
        <Nota role="status" className="flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button type="button" className="text-[13px] text-tinta-3 hover:text-tinta" onClick={() => setMsg('')}>
            Fechar
          </button>
        </Nota>
      )}

      {!base.grupos.length && !base.enunciados.length ? (
        <Folha className="px-6 py-10 text-center">
          <p className="text-[15px] text-tinta-2">Nenhum enunciado cadastrado.</p>
          <p className="mt-1 text-[13px] text-tinta-3">Importe o arquivo gerado a partir das decisões ou crie um grupo para cadastrar à mão.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Botao variante="primario" onClick={() => arquivo.current?.click()}>
              <Upload className="size-4" /> Importar arquivo
            </Botao>
            <Botao onClick={() => setAjudaAberta(true)}>Como gerar o arquivo</Botao>
            <Botao
              onClick={() => {
                setAba('grupos');
                setForm({ tipo: 'grupos', item: { id: 'G01', nome: '', descricao: null, materia: null } });
              }}
            >
              <Plus className="size-4" /> Novo grupo
            </Botao>
          </div>
        </Folha>
      ) : (
        <div>
          <Abas
            rotulo="Base de enunciados"
            ativa={aba}
            onChange={(a) => (setAba(a), setDoEnunciado(''))}
            className="border-b border-linha"
            itens={[
              { id: 'enunciados', rotulo: 'Enunciados', contagem: base.enunciados.length },
              { id: 'grupos', rotulo: 'Grupos', contagem: base.grupos.length },
              { id: 'decisoes', rotulo: 'Decisões', contagem: base.decisoes.length },
            ]}
          />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tinta-3" />
              <input className={`${campo} pl-9`} placeholder="Buscar por texto, número, processo, súmula…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
            </div>
            {aba !== 'grupos' && (
              <select className={`${campoSelect} w-auto max-w-[16rem]`} value={grupo} onChange={(e) => setGrupo(e.target.value)} aria-label="Filtrar por grupo">
                <option value="">Todos os grupos</option>
                {base.grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.id} · {g.nome}
                  </option>
                ))}
              </select>
            )}
            <Botao variante="primario" onClick={novo}>
              <Plus className="size-4" /> {aba === 'grupos' ? 'Novo grupo' : aba === 'enunciados' ? 'Novo enunciado' : 'Nova decisão'}
            </Botao>
          </div>
          {doEnunciado && aba === 'decisoes' && (
            <p className="mt-3 text-[13px] text-tinta-2">
              Decisões que aplicam o enunciado {doEnunciado}.{' '}
              <button type="button" className="text-toga hover:underline" onClick={() => setDoEnunciado('')}>
                Mostrar todas
              </button>
            </p>
          )}

          <ul className="mt-4 space-y-3">
            {aba === 'enunciados' &&
              enunciados.map((e) => (
                <li key={e.id}>
                  <Folha as="article" className="px-5 py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-[13px] text-tinta-3">
                        <span className="num font-semibold text-tinta">{e.numero ? `Enunciado ${e.numero}` : e.id}</span>
                        {e.numero && <span className="num"> · {e.id}</span>} · {e.grupo_id} {nomeGrupo.get(e.grupo_id) ?? '(grupo inexistente)'} · {e.tipo_recurso === 'AMBOS' ? 'REsp e RE' : e.tipo_recurso === 'RESP' ? 'REsp' : 'RE'} ·{' '}
                        {ROTULO_EFEITO[e.efeito]}
                      </p>
                      <Marca tom={e.situacao === 'ATIVO' ? 'ok' : 'atencao'}>{e.situacao === 'ATIVO' ? 'Ativo' : 'Superado'}</Marca>
                    </div>
                    <p className="mt-2 font-serif text-[16px] leading-relaxed text-tinta">{e.texto}</p>
                    {(e.fundamentos.length > 0 || e.palavras_chave.length > 0) && (
                      <p className="mt-2 text-[13px] text-tinta-2">
                        {e.fundamentos.length > 0 && <span>Fundamentos: {e.fundamentos.join('; ')}. </span>}
                        {e.palavras_chave.length > 0 && <span className="text-tinta-3">Palavras-chave: {e.palavras_chave.join(', ')}.</span>}
                      </p>
                    )}
                    {e.observacoes && <p className="mt-1 text-[13px] text-tinta-3">{e.observacoes}</p>}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Botao
                        tamanho="sm"
                        variante="discreto"
                        onClick={() => {
                          setAba('decisoes');
                          setGrupo('');
                          setDoEnunciado(e.id);
                        }}
                      >
                        {decisoesPorEnunciado.get(e.id) ?? 0} decisão(ões)
                      </Botao>
                      <Botao tamanho="sm" variante="discreto" onClick={() => (setErroForm(''), setForm({ tipo: 'enunciados', item: e, idAnterior: e.id }))}>
                        <Pencil className="size-3.5" /> Editar
                      </Botao>
                      {admin && (
                        <Botao tamanho="sm" variante="perigo" onClick={() => excluir('enunciados', e.id, `o enunciado ${e.id}`)}>
                          <Trash2 className="size-3.5" /> Excluir
                        </Botao>
                      )}
                    </div>
                  </Folha>
                </li>
              ))}
            {aba === 'grupos' &&
              grupos.map((g) => {
                const c = contaGrupo(g.id);
                return (
                  <li key={g.id}>
                    <Folha as="article" className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-tinta">
                          <span className="num text-tinta-3">{g.id}</span> {g.nome}
                        </p>
                        {g.materia && <p className="text-[13px] text-tinta-3">{g.materia}</p>}
                        {g.descricao && <p className="mt-1 text-sm text-tinta-2">{g.descricao}</p>}
                        <p className="mt-1 text-[13px] text-tinta-3">
                          {c.e} enunciado(s), {c.d} decisão(ões)
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <Botao tamanho="sm" variante="discreto" onClick={() => (setErroForm(''), setForm({ tipo: 'grupos', item: g, idAnterior: g.id }))}>
                          <Pencil className="size-3.5" /> Editar
                        </Botao>
                        {admin && (
                          <Botao tamanho="sm" variante="perigo" onClick={() => excluir('grupos', g.id, `o grupo ${g.id}`)}>
                            <Trash2 className="size-3.5" />
                          </Botao>
                        )}
                      </div>
                    </Folha>
                  </li>
                );
              })}
            {aba === 'decisoes' &&
              decisoes.slice(0, 300).map((d) => (
                <li key={d.id}>
                  <Folha as="article" className="px-5 py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-[13px] text-tinta-3">
                        <span className="num font-semibold text-tinta">{d.processo ?? d.id}</span>
                        {d.processo && <span className="num"> · {d.id}</span>}
                        {d.data && <> · {d.data.split('-').reverse().join('/')}</>}
                        {d.tipo_recurso && <> · {d.tipo_recurso === 'RESP' ? 'REsp' : 'RE'}</>}
                        {d.resultado && <> · {d.resultado}</>}
                        {d.origem === 'sistema' && <> · vinculada num exame</>}
                      </p>
                      <p className="text-[13px] text-tinta-2">
                        {d.grupo_id} {nomeGrupo.get(d.grupo_id)}
                        {d.enunciados_ids.length > 0 && <> · aplica {d.enunciados_ids.join(', ')}</>}
                      </p>
                    </div>
                    {d.resumo && <p className="mt-1.5 text-sm text-tinta-2">{d.resumo}</p>}
                    {d.trecho && (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-[13px] text-toga">Trecho da decisão</summary>
                        <q className="mt-1 block font-serif text-[14px] leading-relaxed text-tinta-2">{d.trecho}</q>
                      </details>
                    )}
                    <div className="mt-2 flex gap-1.5">
                      <Botao tamanho="sm" variante="discreto" onClick={() => (setErroForm(''), setForm({ tipo: 'decisoes', item: d, idAnterior: d.id }))}>
                        <Pencil className="size-3.5" /> Editar
                      </Botao>
                      <Botao tamanho="sm" variante="perigo" onClick={() => excluir('decisoes', d.id, `a decisão ${d.processo ?? d.id}`)}>
                        <Trash2 className="size-3.5" /> Excluir
                      </Botao>
                    </div>
                  </Folha>
                </li>
              ))}
          </ul>
          {aba === 'decisoes' && decisoes.length > 300 && <Ajuda>Mostrando 300 de {decisoes.length} decisões; refine a busca.</Ajuda>}
          {((aba === 'enunciados' && !enunciados.length) || (aba === 'grupos' && !grupos.length) || (aba === 'decisoes' && !decisoes.length)) && <p className="mt-6 text-sm text-tinta-3">Nada encontrado.</p>}
        </div>
      )}

      {form && (
        <Modal
          titulo={`${form.idAnterior ? 'Editar' : 'Novo'} ${form.tipo === 'grupos' ? 'grupo' : form.tipo === 'enunciados' ? 'enunciado' : 'decisão'}`}
          onClose={() => setForm(null)}
          largura="max-w-2xl"
          rodape={
            <>
              <Botao variante="discreto" onClick={() => setForm(null)}>
                Cancelar
              </Botao>
              <Botao variante="primario" type="submit" form="form-enunciado">
                Salvar
              </Botao>
            </>
          }
        >
          <form id="form-enunciado" onSubmit={salvar} className="space-y-4">
            <FormItem form={form} setForm={setForm} base={base} />
            {erroForm && <p className="text-[13px] text-obice">{erroForm}</p>}
          </form>
        </Modal>
      )}

      {importacao && (
        <Modal
          titulo="Importar enunciados"
          subtitulo={importacao.nome}
          onClose={() => setImportacao(null)}
          largura="max-w-2xl"
          rodape={
            <>
              <Botao variante="discreto" onClick={() => setImportacao(null)}>
                Cancelar
              </Botao>
              <Botao variante="primario" onClick={confirmarImportacao} disabled={!importacao.rel.ok || importacao.enviando || (importacao.modo === 'substituir' && !admin)}>
                {importacao.enviando ? 'Importando…' : 'Importar'}
              </Botao>
            </>
          }
        >
          <div className="space-y-4 text-sm text-tinta-2">
            <p>
              No arquivo: <strong className="text-tinta">{importacao.rel.grupos.length}</strong> grupo(s), <strong className="text-tinta">{importacao.rel.enunciados.length}</strong> enunciado(s) e{' '}
              <strong className="text-tinta">{importacao.rel.decisoes.length}</strong> decisão(ões) válidos.
              {importacao.modo === 'mesclar' && (
                <>
                  {' '}
                  Novos: {novos(importacao.rel.grupos, base.grupos)} grupo(s), {novos(importacao.rel.enunciados, base.enunciados)} enunciado(s), {novos(importacao.rel.decisoes, base.decisoes)} decisão(ões); os demais
                  atualizam os de mesmo id.
                </>
              )}
            </p>
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-[13px] font-medium text-tinta-2">Como importar</legend>
              <label className="flex gap-2">
                <input type="radio" checked={importacao.modo === 'mesclar'} onChange={() => mudarModo('mesclar')} />
                <span>
                  <strong className="text-tinta">Mesclar</strong>: inclui os novos e atualiza os de mesmo id; o resto da base continua. Use para partes do mesmo trabalho.
                </span>
              </label>
              <label className="flex gap-2">
                <input type="radio" checked={importacao.modo === 'substituir'} onChange={() => mudarModo('substituir')} disabled={!admin} />
                <span>
                  <strong className="text-tinta">Substituir tudo</strong>: a base passa a ser só o conteúdo do arquivo{!admin && ' (apenas administradores)'}.
                </span>
              </label>
            </fieldset>
            {importacao.erroServidor && <p className="text-obice">{importacao.erroServidor}</p>}
            {importacao.rel.erros.length > 0 && (
              <div>
                <p className="font-medium text-obice">{importacao.rel.erros.length} erro(s): corrija na origem e importe de novo. Nada será gravado enquanto houver erro.</p>
                <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-[13px]">
                  {importacao.rel.erros.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {importacao.rel.avisos.length > 0 && (
              <div>
                <p className="font-medium text-atencao">{importacao.rel.avisos.length} aviso(s) (não impedem a importação):</p>
                <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-[13px]">
                  {importacao.rel.avisos.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Modal>
      )}

      {ajudaAberta && <ComoGerar onClose={() => setAjudaAberta(false)} />}
    </div>
  );
};

/** Campos de cada tipo de item. */
const FormItem: React.FC<{ form: Form; setForm: (f: Form) => void; base: BaseEnunciados }> = ({ form, setForm, base }) => {
  const set = (patch: Record<string, unknown>) => setForm({ ...form, item: { ...form.item, ...patch } } as Form);
  const nulo = (v: string) => (v.trim() ? v : null);
  const IdCampo = (
    <div>
      <Rotulo htmlFor="f-id" dica="mudar o id atualiza as relações">
        Identificador
      </Rotulo>
      <input id="f-id" className={campo} value={form.item.id} onChange={(e) => set({ id: e.target.value.trim() })} required />
    </div>
  );
  const GrupoCampo = 'grupo_id' in form.item && (
    <div>
      <Rotulo htmlFor="f-grupo">Grupo</Rotulo>
      <select id="f-grupo" className={campoSelect} value={form.item.grupo_id} onChange={(e) => set({ grupo_id: e.target.value })}>
        {base.grupos.map((g) => (
          <option key={g.id} value={g.id}>
            {g.id} · {g.nome}
          </option>
        ))}
      </select>
    </div>
  );

  if (form.tipo === 'grupos') {
    const g = form.item;
    return (
      <>
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          {IdCampo}
          <div>
            <Rotulo htmlFor="f-nome">Nome</Rotulo>
            <input id="f-nome" className={campo} value={g.nome} onChange={(e) => set({ nome: e.target.value })} required />
          </div>
        </div>
        <div>
          <Rotulo htmlFor="f-materia">Matéria</Rotulo>
          <input id="f-materia" className={campo} value={g.materia ?? ''} onChange={(e) => set({ materia: nulo(e.target.value) })} />
        </div>
        <div>
          <Rotulo htmlFor="f-desc">Descrição</Rotulo>
          <textarea id="f-desc" rows={3} className={campoArea} value={g.descricao ?? ''} onChange={(e) => set({ descricao: nulo(e.target.value) })} />
        </div>
      </>
    );
  }
  if (form.tipo === 'enunciados') {
    const e = form.item;
    return (
      <>
        <div className="grid gap-4 sm:grid-cols-3">
          {IdCampo}
          <div>
            <Rotulo htmlFor="f-num">Número</Rotulo>
            <input id="f-num" className={campo} value={e.numero ?? ''} onChange={(ev) => set({ numero: nulo(ev.target.value) })} />
          </div>
          {GrupoCampo}
        </div>
        <div>
          <Rotulo htmlFor="f-texto">Texto do enunciado</Rotulo>
          <textarea id="f-texto" rows={5} className={campoArea} value={e.texto} onChange={(ev) => set({ texto: ev.target.value })} required />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Rotulo htmlFor="f-tipo">Recurso</Rotulo>
            <select id="f-tipo" className={campoSelect} value={e.tipo_recurso} onChange={(ev) => set({ tipo_recurso: ev.target.value })}>
              <option value="AMBOS">REsp e RE</option>
              <option value="RESP">REsp</option>
              <option value="RE">RE</option>
            </select>
          </div>
          <div>
            <Rotulo htmlFor="f-efeito">Efeito</Rotulo>
            <select id="f-efeito" className={campoSelect} value={e.efeito} onChange={(ev) => set({ efeito: ev.target.value })}>
              {EFEITOS_ENUNCIADO.map((x) => (
                <option key={x} value={x}>
                  {ROTULO_EFEITO[x]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Rotulo htmlFor="f-sit">Situação</Rotulo>
            <select id="f-sit" className={campoSelect} value={e.situacao} onChange={(ev) => set({ situacao: ev.target.value })}>
              <option value="ATIVO">Ativo</option>
              <option value="SUPERADO">Superado</option>
            </select>
          </div>
        </div>
        <div>
          <Rotulo htmlFor="f-fund" dica="um por linha">
            Fundamentos
          </Rotulo>
          <textarea id="f-fund" rows={3} className={campoArea} value={e.fundamentos.join('\n')} onChange={(ev) => set({ fundamentos: separar(ev.target.value) })} />
        </div>
        <div>
          <Rotulo htmlFor="f-chaves" dica="uma por linha; usadas para sugerir o enunciado">
            Palavras-chave
          </Rotulo>
          <textarea id="f-chaves" rows={3} className={campoArea} value={e.palavras_chave.join('\n')} onChange={(ev) => set({ palavras_chave: separar(ev.target.value) })} />
        </div>
        <div>
          <Rotulo htmlFor="f-obs">Observações</Rotulo>
          <textarea id="f-obs" rows={2} className={campoArea} value={e.observacoes ?? ''} onChange={(ev) => set({ observacoes: nulo(ev.target.value) })} />
        </div>
      </>
    );
  }
  const d = form.item;
  const doGrupo = base.enunciados.filter((x) => x.grupo_id === d.grupo_id);
  const outros = base.enunciados.filter((x) => x.grupo_id !== d.grupo_id && d.enunciados_ids.includes(x.id));
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {IdCampo}
        <div>
          <Rotulo htmlFor="f-proc">Processo</Rotulo>
          <input id="f-proc" className={campo} value={d.processo ?? ''} onChange={(ev) => set({ processo: nulo(ev.target.value) })} />
        </div>
        <div>
          <Rotulo htmlFor="f-data">Data</Rotulo>
          <input id="f-data" type="date" className={campo} value={d.data ?? ''} onChange={(ev) => set({ data: nulo(ev.target.value) })} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {GrupoCampo}
        <div>
          <Rotulo htmlFor="f-tr">Recurso</Rotulo>
          <select id="f-tr" className={campoSelect} value={d.tipo_recurso ?? ''} onChange={(ev) => set({ tipo_recurso: ev.target.value || null })}>
            <option value="">—</option>
            <option value="RESP">REsp</option>
            <option value="RE">RE</option>
          </select>
        </div>
        <div>
          <Rotulo htmlFor="f-res">Resultado</Rotulo>
          <input id="f-res" className={campo} value={d.resultado ?? ''} onChange={(ev) => set({ resultado: nulo(ev.target.value) })} />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium text-tinta-2">Enunciados que a decisão aplica</legend>
        {doGrupo.length + outros.length === 0 ? (
          <Ajuda>O grupo não tem enunciados.</Ajuda>
        ) : (
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {[...doGrupo, ...outros].map((x) => (
              <label key={x.id} className="flex gap-2 text-[13px] text-tinta-2">
                <input
                  type="checkbox"
                  checked={d.enunciados_ids.includes(x.id)}
                  onChange={(ev) => set({ enunciados_ids: ev.target.checked ? [...d.enunciados_ids, x.id] : d.enunciados_ids.filter((y) => y !== x.id) })}
                />
                <span>
                  <span className="num font-medium text-tinta">{x.id}</span> {x.texto.slice(0, 160)}
                  {x.texto.length > 160 ? '…' : ''}
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div>
        <Rotulo htmlFor="f-resumo">Resumo</Rotulo>
        <textarea id="f-resumo" rows={3} className={campoArea} value={d.resumo ?? ''} onChange={(ev) => set({ resumo: nulo(ev.target.value) })} />
      </div>
      <div>
        <Rotulo htmlFor="f-trecho">Trecho da decisão</Rotulo>
        <textarea id="f-trecho" rows={4} className={campoArea} value={d.trecho ?? ''} onChange={(ev) => set({ trecho: nulo(ev.target.value) })} />
      </div>
    </>
  );
};

/** O pedido exato a fazer à IA que processou as decisões, e um modelo do arquivo. */
const ComoGerar: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [copiado, setCopiado] = useState(false);
  const modelo = PROMPT_EXPORTACAO.slice(PROMPT_EXPORTACAO.indexOf('{'), PROMPT_EXPORTACAO.indexOf('\n\nRegras'));
  return (
    <Modal
      titulo="Como gerar o arquivo de importação"
      subtitulo="Cole o pedido abaixo na mesma conversa (ou ferramenta) em que as decisões foram processadas."
      onClose={onClose}
      largura="max-w-3xl"
      rodape={
        <>
          <Botao onClick={() => baixar('modelo-enunciados.json', modelo)}>
            <Download className="size-4" /> Baixar modelo
          </Botao>
          <Botao
            variante="primario"
            onClick={async () => {
              await navigator.clipboard.writeText(PROMPT_EXPORTACAO).catch(() => {});
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            }}
          >
            {copiado ? <Check className="size-4" /> : <Copy className="size-4" />} {copiado ? 'Copiado' : 'Copiar o pedido'}
          </Botao>
        </>
      }
    >
      <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-tinta-2">
        <li>Copie o pedido e envie na conversa em que os enunciados foram produzidos.</li>
        <li>Salve a resposta como arquivo .json (ou .txt; o sistema tira o texto em volta do JSON).</li>
        <li>Clique em Importar. O sistema confere o formato e as ligações entre decisões, grupos e enunciados antes de gravar.</li>
        <li>Se a resposta vier em partes, importe cada uma com "Mesclar", na ordem.</li>
      </ol>
      <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md bg-papel p-4 text-[12.5px] leading-relaxed text-tinta">{PROMPT_EXPORTACAO}</pre>
    </Modal>
  );
};
