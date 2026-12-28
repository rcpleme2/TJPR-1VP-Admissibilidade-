import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, Play, Square } from 'lucide-react';
import { compararCaso, custoDoLog, fontesMedidas, porcento, questoesDoPedido3, resumirAvaliacao, type CasoAvaliacao, type Comparacao, type ResumoAvaliacao } from '../../shared/avaliacao';
import { recursoExtraordinarioDe, normalizarRevisao, tarefasDaRevisao } from '../../shared/assistente';
import { dadosDasPecas, extrairDadosBasicos } from '../../shared/dadosBasicos';
import { custoUsd, formatarUsd, tokensDeTexto, TOKENS_POR_PAGINA_PDF, USO_ZERO } from '../../shared/custos';
import { assistente, type ParametrosAssistente } from '../lib/api';
import { lerCaso, pecasDoCaso } from '../lib/avaliacao';
import { Botao, dataHora, Modal, Nota } from './ui';

interface Props {
  onClose: () => void;
  /** Motivo para não poder rodar (sem chave etc.); vazio se pode. */
  impedimento: string;
  /** Motor e prompts em uso, para identificar a rodada. */
  descricao: string;
  modeloEstimativa?: string;
  parametros: Pick<ParametrosAssistente, 'provider' | 'model' | 'modelos' | 'apiKey' | 'prompts' | 'lote'>;
}

interface Feito {
  processo: string;
  comparacoes: Comparacao[];
  usd: number | null;
}
/** Rodadas anteriores, só os números (sem dados do processo), neste navegador. */
interface Rodada {
  em: string;
  descricao: string;
  modelo: string;
  resumo: Pick<ResumoAvaliacao, 'casos' | 'acertos' | 'total' | 'desfecho'>;
  usd: number | null;
}
const CHAVE = 'tjpr-avaliacoes';
const lerRodadas = (): Rodada[] => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

const espera = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok, falha) => {
    const t = setTimeout(ok, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      falha(new DOMException('cancelado', 'AbortError'));
    });
  });

/** Mede o acerto da IA: refaz exames já conferidos com o motor e os prompts atuais e compara com o gabarito. */
/** Os dados do processo saem das peças, sem IA: a medida mostra também o acerto dessa leitura. O recurso extraordinário é informado pela pessoa: vem do gabarito. */
const dadosLidos = (c: CasoAvaliacao) => {
  const pecas = c.arquivos.map((a) => ({ papel: a.role, nome: a.name, texto: a.textPreview ?? '' }));
  return dadosDasPecas(pecas, { ...extrairDadosBasicos(pecas), recursoExtraordinario: recursoExtraordinarioDe(c.gabarito.dados) ?? 'nao' });
};

export const AvaliacaoModal: React.FC<Props> = ({ onClose, impedimento, descricao, modeloEstimativa, parametros }) => {
  const [casos, setCasos] = useState<CasoAvaliacao[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [andamento, setAndamento] = useState('');
  const [feitos, setFeitos] = useState<Feito[]>([]);
  const [rodadas, setRodadas] = useState<Rodada[]>(lerRodadas);
  const entrada = useRef<HTMLInputElement>(null);
  const abortar = useRef<AbortController | null>(null);
  useEffect(() => () => abortar.current?.abort(), []);

  const abrir = async (lista: File[]) => {
    const novos: CasoAvaliacao[] = [];
    const falhas: string[] = [];
    for (const f of lista)
      await lerCaso(f).then(
        (c) => novos.push(c),
        (e: Error) => falhas.push(e.message),
      );
    setCasos(novos);
    setErros(falhas);
    setFeitos([]);
  };

  // três envios das peças por caso (triagem, requisitos e revisão contrária), sem contar o desconto de cache e de lote
  const tokens = casos.reduce((t, c) => t + c.arquivos.reduce((s, a) => s + (a.mimeType === 'text/plain' ? tokensDeTexto((a.textPreview ?? '').length) : (a.paginas ?? 20) * TOKENS_POR_PAGINA_PDF), 0), 0);
  const estimativa = modeloEstimativa ? custoUsd(modeloEstimativa, { ...USO_ZERO, entrada: 3 * tokens + casos.length * 30_000, saida: casos.length * 15_000 }) : null;

  const rodar = async () => {
    const custo = estimativa === null ? 'O modelo não tem preço cadastrado.' : `Custo estimado: até cerca de ${formatarUsd(estimativa)}.`;
    if (!window.confirm(`Refazer ${casos.length} exame(s) com ${descricao}? ${custo} As peças são enviadas ao fornecedor da IA no texto original, SEM anonimização, mesmo as de exames que foram anonimizados.`)) return;
    const ctl = new AbortController();
    abortar.current = ctl;
    setErros([]);
    setFeitos([]);
    const prontos: Feito[] = [];
    const falhas: string[] = [];
    let modelo = '';
    for (const [i, c] of casos.entries()) {
      const nome = `Caso ${i + 1} de ${casos.length}`;
      const dados = dadosLidos(c);
      const comum = { ...parametros, files: pecasDoCaso(c), instrucoes: c.instrucoes, recursoExtraordinario: recursoExtraordinarioDe(dados), signal: ctl.signal, onStage: (m: string) => setAndamento(`${nome}: ${m}`) };
      // o servidor aceita um número limitado de pedidos por período: espera e tenta de novo
      const insistir = async <T,>(f: () => Promise<T>): Promise<T> => {
        for (let n = 0; ; n++) {
          try {
            return await f();
          } catch (e) {
            if ((e as { status?: number }).status !== 429 || !/^Muitas/.test((e as Error).message) || n >= 20) throw e;
            setAndamento(`${nome}: aguardando a vez (limite de pedidos por período)…`);
            await espera(60_000, ctl.signal);
          }
        }
      };
      try {
        setAndamento(`${nome}: enviando…`);
        const ini = await insistir(() => assistente.inicio(comum));
        const qs = questoesDoPedido3(c);
        const req = qs.length ? await insistir(() => assistente.requisitos({ ...comum, questoes: qs })) : null;
        // a revisão contrária faz parte do resultado que a tela mostraria
        const tarefas = req ? tarefasDaRevisao({ dados, questoes: qs, requisitos: req.requisitos }) : [];
        const rev = req && tarefas.length ? await insistir(() => assistente.revisao({ ...comum, questoes: qs, requisitos: req.requisitos, tarefas })) : null;
        const revisao = rev ? { motor: rev.motor, em: '', ...normalizarRevisao(rev.itens, tarefas) } : undefined;
        modelo = [...new Set([ini.motor.modelo, ...(req ? [req.motor.modelo] : []), ...(rev ? [rev.motor.modelo] : [])])].join(' + ');
        prontos.push({ processo: c.processo, comparacoes: compararCaso(c, { dados, questoes: ini.questoes, requisitos: req?.requisitos ?? [] }, fontesMedidas(c, ini, req, revisao)), usd: custoDoLog([...ini.log, ...(req?.log ?? []), ...(rev?.log ?? [])]) });
        setFeitos([...prontos]);
      } catch (e) {
        if (ctl.signal.aborted) break;
        falhas.push(`${c.processo || nome}: ${(e as Error).message}`);
        setErros([...falhas]);
        if ((e as { status?: number }).status === 429) break; // limite da chave geral: os próximos também falhariam
      }
    }
    abortar.current = null;
    setAndamento('');
    if (prontos.length) {
      const { linhas: _l, ...resumo } = resumirAvaliacao(prontos.map((p) => p.comparacoes));
      const usd = prontos.some((p) => p.usd === null) ? null : prontos.reduce((t, p) => t + (p.usd ?? 0), 0);
      const novas = [{ em: new Date().toISOString(), descricao, modelo, resumo, usd }, ...lerRodadas()].slice(0, 12);
      setRodadas(novas);
      try {
        localStorage.setItem(CHAVE, JSON.stringify(novas));
      } catch {
        /* sem armazenamento: a rodada aparece só nesta tela */
      }
    }
  };

  const resumo = feitos.length ? resumirAvaliacao(feitos.map((f) => f.comparacoes)) : null;
  return (
    <Modal
      titulo="Medir o acerto da IA"
      subtitulo="Refaz exames que a equipe já conferiu, com o motor e os prompts atuais, e compara com o gabarito. Use antes e depois de trocar um prompt ou um modelo."
      onClose={onClose}
      largura="max-w-3xl"
    >
      <div className="space-y-6 text-sm">
        <section className="space-y-3">
          <p className="text-tinta-2">
            Os casos são arquivos no seu computador, criados pelo botão “Guardar como caso de avaliação”, no fim de um exame conferido. Os arquivos originais não ficam gravados no servidor. De 20 a 30 casos variados dão uma medida confiável.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Botao onClick={() => entrada.current?.click()} disabled={Boolean(andamento)}>
              <FolderOpen className="size-4" /> Abrir casos
            </Botao>
            <input
              ref={entrada}
              type="file"
              multiple
              accept=".json"
              hidden
              onChange={(e) => {
                const l = [...(e.target.files ?? [])];
                e.target.value = '';
                if (l.length) void abrir(l);
              }}
            />
            {andamento ? (
              <Botao onClick={() => abortar.current?.abort()}>
                <Square className="size-4" /> Parar
              </Botao>
            ) : (
              <Botao variante="primario" onClick={rodar} disabled={!casos.length || Boolean(impedimento)}>
                <Play className="size-4" /> Medir
              </Botao>
            )}
            <span className="text-[13px] text-tinta-3">
              {casos.length ? `${casos.length} caso(s) aberto(s). ` : ''}
              {descricao}
              {casos.length && estimativa !== null ? `, até cerca de ${formatarUsd(estimativa)}` : ''}.
            </span>
          </div>
          {impedimento && <Nota tom="atencao">{impedimento}</Nota>}
          {andamento && (
            <p role="status" className="flex items-center gap-2 text-tinta-2">
              <Loader2 className="size-4 animate-spin" /> {andamento} Mantenha esta janela aberta.
            </p>
          )}
          {erros.length > 0 && (
            <Nota tom="obice">
              {erros.map((e, i) => (
                <p key={i}>{e}</p>
              ))}
            </Nota>
          )}
        </section>

        {resumo && (
          <section className="space-y-4">
            <div>
              <h3 className="text-[15px] font-semibold text-tinta">Resultado em {resumo.casos} caso(s)</h3>
              <p className="mt-1 text-tinta-2">
                Conclusões, uma a uma: {porcento(resumo.acertos, resumo.total)} ({resumo.acertos} de {resumo.total}).
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-[13px]">
                <thead>
                  <tr className="border-b border-linha text-left text-tinta-3">
                    {['Resultado', 'Acertos', 'Admissões indevidas', 'Inadmissões indevidas', 'Pediu verificação sem precisar'].map((h, i) => (
                      <th key={h} className={`py-1.5 font-medium ${i ? 'pl-3 text-right' : ''}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {([['Por recurso', resumo.recurso], ['Por questão', resumo.desfecho]] as const).map(
                    ([rotulo, p]) =>
                      p &&
                      p.total > 0 && (
                        <tr key={rotulo} className="border-b border-linha/60">
                          <td className="py-1.5 text-tinta">{rotulo}</td>
                          <td className="num py-1.5 pl-3 text-right text-tinta">
                            {p.acertos} de {p.total} ({porcento(p.acertos, p.total)})
                          </td>
                          <td className="num py-1.5 pl-3 text-right text-tinta">{p.admitiuIndevidamente}</td>
                          <td className="num py-1.5 pl-3 text-right text-tinta">{p.barrouIndevidamente}</td>
                          <td className="num py-1.5 pl-3 text-right text-tinta">{p.exigiuVerificacao ?? 0}</td>
                        </tr>
                      ),
                  )}
                </tbody>
              </table>
            </div>
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-linha text-left text-tinta-3">
                  <th className="py-1.5 font-medium">Conclusão</th>
                  <th className="py-1.5 text-right font-medium">Acertos</th>
                  <th className="w-16 py-1.5 text-right font-medium">Taxa</th>
                </tr>
              </thead>
              <tbody>
                {resumo.linhas.map((l) => (
                  <tr key={l.chave} className="border-b border-linha/60">
                    <td className="py-1.5 text-tinta">{l.rotulo}</td>
                    <td className="num py-1.5 text-right text-tinta-2">
                      {l.acertos} de {l.total}
                    </td>
                    <td className="num py-1.5 text-right text-tinta">{porcento(l.acertos, l.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {feitos.map((f, i) => {
              const dif = f.comparacoes.filter((c) => !c.ok);
              return (
                <details key={i} className="border-b border-linha pb-2 text-[13px]">
                  <summary className="cursor-pointer text-tinta-2">
                    {f.processo || `Caso ${i + 1}`}: {dif.length ? `${dif.length} diferença(s)` : 'igual ao gabarito'}
                  </summary>
                  <ul className="mt-1.5 space-y-1 pl-4 text-tinta-2">
                    {dif.map((d, j) => (
                      <li key={j}>
                        {d.onde && `${d.onde}, `}
                        {d.rotulo}: a IA respondeu “{d.obtido}”; gabarito “{d.esperado}”.
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </section>
        )}

        {rodadas.length > 0 && (
          <section>
            <h3 className="text-[15px] font-semibold text-tinta">Rodadas anteriores neste navegador</h3>
            <p className="text-[13px] text-tinta-3">Só se comparam rodadas feitas com os mesmos casos.</p>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full min-w-[36rem] text-[13px]">
                <thead>
                  <tr className="border-b border-linha text-left text-tinta-3">
                    {['Quando', 'Motor', 'Casos', 'Questões', 'Admissões indevidas', 'Inadmissões indevidas', 'Conclusões', 'Custo'].map((h) => (
                      <th key={h} className="py-1.5 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="num text-tinta-2">
                  {rodadas.map((x) => (
                    <tr key={x.em} className="border-b border-linha/60 align-top">
                      <td className="whitespace-nowrap py-1.5 pr-3">{dataHora(x.em)}</td>
                      <td className="py-1.5 pr-3">
                        {x.modelo}
                        <span className="block text-tinta-3">{x.descricao}</span>
                      </td>
                      <td className="py-1.5 pr-3">{x.resumo.casos}</td>
                      <td className="py-1.5 pr-3">{porcento(x.resumo.desfecho.acertos, x.resumo.desfecho.total)}</td>
                      <td className="py-1.5 pr-3">{x.resumo.desfecho.admitiuIndevidamente}</td>
                      <td className="py-1.5 pr-3">{x.resumo.desfecho.barrouIndevidamente}</td>
                      <td className="py-1.5 pr-3">{porcento(x.resumo.acertos, x.resumo.total)}</td>
                      <td className="py-1.5">{x.usd === null ? 'sem preço' : formatarUsd(x.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
};
