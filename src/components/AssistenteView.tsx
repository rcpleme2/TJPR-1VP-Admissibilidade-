import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, ChevronRight, Copy, FileDown, Loader2, Plus, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  CHAVE_CITADOS,
  chavesConferencia,
  CONCLUSOES,
  CONCLUSOES_REQUISITOS,
  cotejoIncompleto,
  desfechoNoExame,
  lerFundamentos,
  lerTemasExaminados,
  NAO_VERIFICADO,
  PERGUNTAS,
  prejudicialNova,
  questaoQueSustenta,
  ROTULO_ESTADO,
  ROTULO_RELACAO,
  situacaoRequisitos,
  type SituacaoRequisito,
  obicesDaQuestao,
  passoAtual,
  redigirMinuta,
  chavesPendentes,
  chavesSemResposta,
  conferirTemaNaBase,
  numeroDoTema,
  temaBaseAtual,
  tribunalTema,
  type TemaBase,
  type AcordaoStj,
  type Citados,
  type PesquisaStj,
  rotuloChave,
  ROTULO_DESTINO,
  type Conclusao,
  type Dados,
  comDadosCorrigidos,
  faltamRequisitos,
  fontes,
  MAX_INSTRUCOES_ASSISTENTE,
  ordemConferencia,
  relevancia,
  contradicoesConfirmadas,
  faltaRevisao,
  semProva,
  tarefaDaRevisao,
  type ItemRevisao,
  type ItemVerificacao,
  type Questao,
  type Requisitos,
  type ResultadoAssistente,
} from '../../shared/assistente';
import { impedimentoGabarito } from '../../shared/avaliacao';
import { nuvem } from '../lib/nuvem';
import { linkInteiroTeor, rotuloChave as rotuloDispositivo } from '../../shared/jurisprudenciaStj';
import { mesmoCitado, ondeCitado, semFonteOficial, situacaoCitado } from '../../shared/precedentesCitados';
import { dataBr, paraIso } from '../../shared/datas';
import { pecaDoTrecho } from '../../shared/trechos';
import { formatarUsd } from '../../shared/custos';
import { CampoData } from './CampoData';
import { SugestaoResultado } from './SugestaoResultado';
import { AprovarAnalise } from './AprovarAnalise';
import { AbrirTrecho, BotaoPecas, PecasPainel, type PecasDoExame } from './PecasPainel';
import { Botao, campo, campoArea, campoSelect, dataHora, Folha, Marca, Nota, TituloSecao, type Tom } from './ui';

interface Props {
  dados: ResultadoAssistente;
  usuarioNome?: string;
  onChange: (r: ResultadoAssistente) => void;
  onPrejudicial: (d: 'concordo' | 'discordo') => void;
  /** Falha do pedido 3 (em andamento, a tela mostra ProcessandoExame no lugar desta). */
  requisitos: { erro?: string };
  onRepetirRequisitos: () => void;
  /** Falha da verificação do pedido 3. */
  verificacao: { erro?: string };
  revisao: { erro?: string };
  /** Nome do motor que faz a revisão contrária. */
  revisor: string;
  onRevisar: () => void;
  /** Nome do motor verificador (null se não há verificador pela API). */
  verificador: string | null;
  onVerificar: () => void;
  /** Os arquivos não estão mais na tela (registro aberto da lista): o pedido 3 precisa deles. */
  semArquivos: boolean;
  /** Peças do exame neste navegador, para conferir o texto (ausente no caso de exemplo). */
  pecas?: PecasDoExame;
  onWord: (texto: string) => void;
  onNovoExame: () => void;
  /** Aprovação da análise, ao fim da tela (ausente no caso de exemplo). */
  /** Novo envio à IA no mesmo registro, com outras orientações (ausente no caso de exemplo). */
  reprocessar?: { impedimento?: string; erro?: string; onReprocessar: (instrucoes: string, tudo: boolean) => void };
  aprovacao?: Omit<React.ComponentProps<typeof AprovarAnalise>, 'dados'>;
  /** Guarda o exame conferido como caso de avaliação (arquivo no computador); sem as peças na tela, pede os arquivos. */
  onCasoAvaliacao?: (arquivos: File[] | null) => Promise<void>;
}

const TOM_DESFECHO: Record<string, Tom> = {
  ADMITIR: 'ok',
  INADMITIR: 'obice',
  NEGAR_SEGUIMENTO: 'obice',
  SOBRESTAR: 'atencao',
  RETRATACAO: 'atencao',
  PREJUDICADA: 'atencao',
  NAO_EXAMINADA: 'atencao',
  VERIFICAR: 'atencao',
};

/** Situação de um requisito (regra do código) e, se não verificado, o que falta. */
const NotaSituacao: React.FC<{ s?: SituacaoRequisito; fonte?: string }> = ({ s, fonte }) =>
  !s || s.estado === 'nao_se_aplica' ? null : (
    <p className={`mt-2 max-w-[75ch] text-[13px] ${s.estado === 'nao_verificado' ? 'text-atencao' : 'text-tinta-3'}`}>
      <span className="font-medium">
        {s.estado === 'nao_verificado' ? ROTULO_ESTADO[s.estado] : s.conclusao === 'tema' ? 'Verificado' : s.conclusao === 'objeto' ? (s.estado === 'obice' ? 'Perda de objeto demonstrada' : 'Pedido ainda útil') : ROTULO_ESTADO[s.estado]}
        {s.humano ? ' (conferido por pessoa)' : ''}
        {s.faltas.length ? ': ' : '.'}
      </span>
      {s.faltas.length ? `${s.faltas.join('; ')}.` : ''}
      {fonte ? ` Fonte: ${fonte}.` : ''}
      {s.estado === 'nao_verificado' && !s.determinante ? ' Não impede a decisão pela alínea "a".' : ''}
    </p>
  );

/** O que o verificador achou de uma conclusão do analista. */
/** Resultado da conferência do tema na base oficial do STJ (feita pelo código, sem IA). */
const NotaBaseTema: React.FC<{ item?: TemaBase; em?: string; temTema: boolean; stj: boolean; onConferir: () => Promise<void> }> = ({ item, em, temTema, stj, onConferir }) => {
  const [estado, setEstado] = useState<{ andamento?: boolean; erro?: string }>({});
  if (!temTema) return null;
  const versao = em ? ` (versão de ${dataBr(em)})` : '';
  if (!item && !em && !stj) return null;
  if (!item)
    return (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-tinta-3">
        <span>{stj ? 'Tema ainda não conferido na base oficial do STJ.' : 'Tema do STF: não há base local. Confira no portal do STF.'}</span>
        {stj && (
          <Botao
            tamanho="sm"
            disabled={estado.andamento}
            onClick={() => {
              setEstado({ andamento: true });
              onConferir()
                .then(() => setEstado({}))
                .catch((e: Error) => setEstado({ erro: e.message }));
            }}
          >
            {estado.andamento ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />} Conferir na base do STJ
          </Botao>
        )}
        {estado.erro && <span className="text-obice">{estado.erro}</span>}
      </div>
    );
  if (item.encontrado && !item.aviso)
    return (
      <p className="mt-2 flex items-start gap-1.5 text-[13px] text-ok">
        <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Conferido na base oficial do STJ{versao}: {item.situacao || 'situação não informada'}. A tese abaixo é o texto oficial.
        </span>
      </p>
    );
  return (
    <div className="mt-2 border-l-2 border-atencao-barra bg-atencao-fundo px-3.5 py-2.5 text-[13px] text-tinta">
      <p className="font-medium text-atencao">{item.encontrado === null ? 'Tema sem base local' : `Base oficial do STJ${versao}`}</p>
      <p className="mt-1 text-tinta-2">{item.aviso}</p>
    </div>
  );
};

/** Acórdãos do STJ (base de jurisprudência dos dados abertos) que o pedido 3 recebeu para a Súmula 83/STJ. */
const AcordaosStj: React.FC<{ lista?: AcordaoStj[]; em?: string; titulo?: string }> = ({ lista, em, titulo }) => {
  if (!em) return null;
  if (!lista?.length) return titulo ? null : <p className="mt-2 text-[13px] text-tinta-3">A pesquisa não localizou acórdãos do STJ sobre esta questão. Isso não quer dizer que o STJ não tenha orientação.</p>;
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer text-tinta-2">
        {lista.length} {titulo ?? 'acórdão(s) do STJ localizados na pesquisa e enviados à IA'} (base de {dataBr(em)})
      </summary>
      <ul className="mt-2 space-y-2">
        {lista.map((a) => (
          <li key={`${a.processo}-${a.data}`} className="border-l-2 border-linha pl-3">
            <p className="font-medium text-tinta">
              {a.processo}, {a.orgao}, Rel. {a.relator}, julgado em {dataBr(a.data)}
              {a.dispositivos.length ? <span className="font-normal text-tinta-3"> · {a.dispositivos.map(rotuloDispositivo).join('; ')}</span> : null}
            </p>
            {a.ressalva && <p className="text-atencao">{a.ressalva}.</p>}
            <p className="mt-0.5 max-w-[80ch] leading-snug text-tinta-2">{a.ementa.length > 600 ? `${a.ementa.slice(0, 600)}…` : a.ementa}</p>
            {linkInteiroTeor(a) && (
              <a href={linkInteiroTeor(a)!} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-block text-toga underline-offset-2 hover:underline">
                Inteiro teor no site do STJ
              </a>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
};

/** O que se pesquisou na base do STJ para esta questão. */
const NotaPesquisa: React.FC<{ p?: PesquisaStj; numero: string }> = ({ p, numero }) => {
  const q = p?.questoes[numero];
  if (!p || !q) return null;
  const mes = (m: string) => m.split('-').reverse().join('/');
  const fora = p.citados.filter((c) => !c.achado).map((c) => c.processo);
  return (
    <div className="mt-2 max-w-[80ch] text-[13px] leading-snug text-tinta-3">
      <p>
        <span className="font-medium">Pesquisado:</span> {p.porTexto ? `título e argumento da questão${q.termos ? `; termos: ${q.termos}` : ''}${q.tipoProcesso ? `; tipo de processo: ${q.tipoProcesso}` : ''}; ` : ''}
        artigos: {q.artigos.join('; ') || 'nenhum de mérito'}. Base: {p.acordaos.toLocaleString('pt-BR')} acórdãos publicados de {mes(p.desde)} a {mes(p.ate)}.
      </p>
      {!p.porTexto && <p className="text-atencao">A pesquisa foi só pelos artigos: falta montar o índice por palavras (Configurações, atualizar a base de jurisprudência).</p>}
      {fora.length > 0 && <p>Julgados do STJ citados nas peças que não estão na base (conteúdo não verificado): {fora.join('; ')}.</p>}
    </div>
  );
};

/** Precedentes qualificados citados nas peças, com a situação oficial e a relação de cada um com o recurso. */
const PrecedentesCitados: React.FC<{ citados?: Citados; questoes: Questao[] }> = ({ citados, questoes }) => {
  if (!citados) return null;
  const { itens, semTexto } = citados;
  return (
    <Folha className="p-6" aria-labelledby="citados-titulo">
      <h2 id="citados-titulo" className="text-[17px] font-semibold text-tinta">
        Temas e precedentes citados nas peças
      </h2>
      <p className="mt-1 max-w-[75ch] text-[13px] text-tinta-3">
        Localizados pelo sistema no texto das peças, inclusive nas transcrições. A situação vem da base oficial; a relação com cada questão é indicada pela IA.
      </p>
      {semTexto > 0 && (
        <p className="mt-2 text-[13px] text-atencao">
          {semTexto === 1 ? 'Uma peça foi enviada como imagem: nela' : `${semTexto} peças foram enviadas como imagem: nelas`} o sistema não pôde procurar. Confira se há outros precedentes citados.
        </p>
      )}
      {!itens.length ? (
        <p className="mt-3 text-[14px] text-tinta-2">Nenhum tema, incidente ou recurso paradigma foi localizado no texto das peças.</p>
      ) : (
        <ul className="mt-3 divide-y divide-linha">
          {itens.map((t) => {
            const relacoes = questoes.flatMap((q) => lerTemasExaminados(q.temasExaminados).filter((e) => mesmoCitado(t, e.precedente)).map((e) => ({ ...e, numero: q.numero })));
            const uteis = relacoes.some((e) => e.relacao !== 'nenhuma') ? relacoes.filter((e) => e.relacao !== 'nenhuma') : relacoes.slice(0, 1);
            return (
              <li key={`${t.especie}${t.tribunal}${t.numero}`} className="py-3 text-[13px] leading-snug">
                <p className="text-[14px] font-medium text-tinta">
                  {t.rotulo}
                  {t.paradigmas.length > 0 && <span className="font-normal text-tinta-3"> · {t.paradigmas.join(', ')}</span>}
                </p>
                <p className={semFonteOficial(t) ? 'text-atencao' : 'text-tinta-2'}>
                  {maiuscula(situacaoCitado(t))}.{t.fonte ? ` Fonte: ${t.fonte}, versão de ${dataBr(t.em)}.` : ''}
                </p>
                <p className="text-tinta-3">Citado em: {ondeCitado(t)}.</p>
                {uteis.map((e) => (
                  <p key={e.numero} className="text-tinta-2">
                    {e.relacao === 'nenhuma' ? 'Sem relação com o recurso' : `Questão ${e.numero}: ${ROTULO_RELACAO[e.relacao]}`}
                    {e.justificativa ? `. ${e.justificativa}` : ''}
                  </p>
                ))}
                {!relacoes.length && <p className="text-atencao">A IA não disse se tem relação com o recurso: confira.</p>}
                {(t.tese || t.questao || t.textoSuspensao || t.observacoes) && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-tinta-2">Texto oficial</summary>
                    <div className="mt-1 max-w-[80ch] space-y-1 border-l-2 border-linha pl-3 text-tinta-2">
                      {t.questao && <p>Questão: {t.questao}</p>}
                      {t.tese && <p>Tese: {t.tese}</p>}
                      {t.textoSuspensao && <p>{t.fase === 'julgado' ? 'Suspensão até o julgamento' : 'Alcance da suspensão'}: {t.textoSuspensao}</p>}
                      {t.observacoes && <p>Delimitação e observações: {t.observacoes}</p>}
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Folha>
  );
};

/** O que a revisão contrária achou deste requisito. `semProva`: afirmação sem trecho ou fonte, que não pesa no resultado. */
const NotaRevisao: React.FC<{ item?: ItemRevisao; semProva: string; naoAchado?: boolean; rotulos: Record<string, string>; valor: string; onUsar: (v: string) => void }> = ({ item, semProva: falta, naoAchado, rotulos, valor, onUsar }) => {
  if (!item) return null;
  const obice = item.tarefa === 'obice';
  if (!item.plausivel || falta)
    return (
      <p className="mt-2 max-w-[75ch] text-[13px] text-tinta-3">
        <span className="font-medium">Revisão contrária:</span>{' '}
        {!item.plausivel ? (obice ? 'examinou este óbice e entendeu que não incide.' : 'entendeu que o óbice se mantém.') : `${obice ? 'apontou óbice' : 'apontou razão para afastar o óbice'}, mas ${falta}; por isso, não pesa no resultado.`}
        {item.justificativa ? ` ${item.justificativa}` : ''}
      </p>
    );
  return (
    <div className="mt-2 border-l-2 border-atencao-barra bg-atencao-fundo px-3.5 py-2.5 text-[13px] text-tinta">
      <p className="font-medium text-atencao">
        {obice ? 'A revisão contrária aponta óbice plausível' : 'A revisão contrária aponta razão para afastar o óbice'}
        {item.valorSugerido ? `: “${rotulos[item.valorSugerido] ?? item.valorSugerido}”` : ''}.
      </p>
      {item.justificativa && <p className="mt-1 text-tinta-2">{item.justificativa}</p>}
      {item.precedente && <p className="mt-1 text-tinta-2">Precedente: {item.precedente}.</p>}
      <Trecho texto={item.trecho} chave={`r${item.numero}.${item.conclusao}`} naoAchado={naoAchado} />
      {item.valorSugerido && item.valorSugerido !== valor && (
        <Botao className="mt-2" tamanho="sm" onClick={() => onUsar(item.valorSugerido)}>
          Usar a sugestão da revisão
        </Botao>
      )}
    </div>
  );
};

const NotaVerificador: React.FC<{
  item?: ItemVerificacao;
  valor: string;
  rotulos: Record<string, string>;
  onUsar: (v: string) => void;
  naoAchado?: boolean;
}> = ({ item, valor, rotulos, onUsar, naoAchado }) => {
  if (!item) return null;
  if (item.avaliacao === 'confirma')
    return (
      <p className="mt-2 flex items-start gap-1.5 text-[13px] text-ok">
        <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          O verificador confirma.
          {item.justificativa ? <span className="text-tinta-2"> {item.justificativa}</span> : null}
        </span>
      </p>
    );
  if (item.avaliacao === 'incerto')
    return (
      <p className="mt-2 text-[13px] text-tinta-3">
        O verificador não conseguiu confirmar nem afastar.
        {item.justificativa ? ` ${item.justificativa}` : ''}
      </p>
    );
  const sugerido = item.valorSugerido;
  return (
    <div className="mt-2 border-l-2 border-atencao-barra bg-atencao-fundo px-3.5 py-2.5 text-[13px] text-tinta">
      <p className="font-medium text-atencao">
        O verificador diverge
        {sugerido ? `: entende que é “${rotulos[sugerido] ?? sugerido}”` : ''}.
      </p>
      {item.justificativa && <p className="mt-1 text-tinta-2">{item.justificativa}</p>}
      <Trecho texto={item.trecho} naoAchado={naoAchado} />
      {sugerido && sugerido !== valor && (
        <Botao className="mt-2" tamanho="sm" onClick={() => onUsar(sugerido)}>
          Usar a sugestão do verificador
        </Botao>
      )}
    </div>
  );
};

/** Peça e página de um trecho, pela chave dele. */
const FonteTrecho = createContext<(chave: string) => string>(() => '');

/** Trecho literal da peça, com o rótulo e a origem (peça e página). */
const Trecho: React.FC<{ texto?: string; rotulo?: string; naoAchado?: boolean; chave?: string }> = ({ texto, rotulo, naoAchado, chave }) => {
  const abrir = useContext(AbrirTrecho);
  const fonte = useContext(FonteTrecho);
  return texto?.trim() ? (
    <blockquote className="mt-2 border-l-2 border-acento bg-bege px-3.5 py-2 text-[13px] leading-relaxed text-tinta-2">
      {rotulo && <span className="mb-0.5 block text-[12px] font-medium not-italic text-tinta-3">{rotulo}</span>}“{texto.trim()}”
      {chave && !naoAchado && <span className="num mt-1 block text-[12px] text-tinta-3">{maiuscula(fonte(chave))}</span>}
      {naoAchado && <span className="mt-1 block text-[12px] text-atencao">Não localizado no texto dos arquivos. Confira na peça antes de citar.</span>}
      {abrir && !naoAchado && (
        <button type="button" onClick={() => abrir(texto)} className="mt-1 block text-[12px] font-medium text-toga underline-offset-2 hover:underline">
          Ver na peça
        </button>
      )}
    </blockquote>
  ) : null;
};
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Omissão alegada: de um lado o que o recurso diz, do outro a passagem em que o acórdão tratou do ponto. */
const Comparacao: React.FC<{ q: Questao; req: Requisitos; semTrecho: Set<string> }> = ({ q, req, semTrecho }) => {
  const valor = req.omissao.trim();
  // registros antigos não têm o trecho próprio da alegação: usa-se o do argumento da questão
  const alegacao = req.omissaoRecursoTrecho.trim() ? 'omissaoRecurso' : 'argumento';
  const textoAlegacao = req.omissaoRecursoTrecho.trim() || q.argumentoTrecho.trim();
  const lado = (titulo: string, texto: string, chave: string, vazio: string) => (
    <div className="min-w-0">
      <p className="text-[13px] font-semibold text-tinta">{titulo}</p>
      {texto ? <Trecho texto={texto} chave={chave} naoAchado={semTrecho.has(chave)} /> : <p className="mt-2 border-l-2 border-linha-forte px-3.5 py-2 text-[13px] text-tinta-3">{vazio}</p>}
    </div>
  );
  return (
    <div className="mt-3 grid gap-4 md:grid-cols-2">
      {lado('Alegação (recurso)', textoAlegacao, `q${q.numero}.${alegacao}`, 'A IA não indicou o trecho do recurso.')}
      {lado(
        'Análise (acórdão)',
        req.omissaoTrecho.trim(),
        `q${q.numero}.omissao`,
        valor === 'omisso' ? 'Segundo a IA, o ponto não foi analisado.' : 'A IA não indicou onde o ponto foi analisado. Confira no acórdão e no dos embargos.',
      )}
    </div>
  );
};

/** Súmula 283/STF: cada fundamento do acórdão e, ao lado, o trecho do recurso que o ataca. */
const TabelaFundamentos: React.FC<{ numero: string; tabela: string; semTrecho: Set<string> }> = ({ numero, tabela, semTrecho }) => (
  <ol className="mt-3 space-y-4">
    {lerFundamentos(tabela).map((f, i) => {
      const [a, b] = [`q${numero}.fundamento${i + 1}`, `q${numero}.ataque${i + 1}`];
      const constitucional = f.natureza.startsWith('constitucional');
      return (
        <li key={i} className="border-l-2 border-linha-forte pl-3.5">
          <p className="text-[14px] text-tinta">
            <span className="font-semibold">Fundamento {i + 1}:</span> {f.fundamento}
            <span className="text-[13px] text-tinta-3">
              {' '}
              ({f.suficiente ? 'basta para manter o acórdão' : 'não basta, sozinho, para manter o acórdão'}
              {constitucional ? '; constitucional' : ''})
            </span>
          </p>
          <div className="mt-1 grid gap-4 md:grid-cols-2">
            <div className="min-w-0">
              {f.acordaoTrecho ? <Trecho texto={f.acordaoTrecho} chave={a} naoAchado={semTrecho.has(a)} rotulo="No acórdão" /> : <p className="mt-2 text-[13px] text-atencao">A IA não indicou o trecho do acórdão.</p>}
            </div>
            <div className="min-w-0">
              {f.recursoTrecho ? (
                <Trecho texto={f.recursoTrecho} chave={b} naoAchado={semTrecho.has(b)} rotulo="Impugnação no recurso" />
              ) : (
                <p className={`mt-2 text-[13px] ${f.suficiente && !constitucional ? 'font-medium text-obice' : 'text-tinta-3'}`}>Sem trecho do recurso que o ataque: não impugnado.</p>
              )}
            </div>
          </div>
        </li>
      );
    })}
  </ol>
);

/** Manda a IA examinar de novo, com outras orientações, no mesmo registro. */
const Reprocessar: React.FC<{
  r: ResultadoAssistente;
  semArquivos: boolean;
  soRequisitos: boolean;
  impedimento?: string;
  erro?: string;
  onReprocessar: (instrucoes: string, tudo: boolean) => void;
}> = ({ r, semArquivos, soRequisitos, impedimento, erro, onReprocessar }) => {
  const [texto, setTexto] = useState(r.instrucoes ?? '');
  const [tudo, setTudo] = useState(true);
  const parado = impedimento ?? (semArquivos ? 'As peças não estão neste navegador. Abra “Ver peças” e escolha os arquivos para reprocessar.' : '');
  const completo = tudo || !soRequisitos;
  return (
    <details open={erro ? true : undefined} className="border border-linha bg-folha px-5 py-3">
      <summary className="cursor-pointer text-[14px] font-medium text-toga">Reprocessar com novas orientações</summary>
      <div className="mt-3 max-w-[46rem] space-y-3 pb-2 text-sm text-tinta-2">
        {erro && (
          <p role="alert" className="text-obice">
            {erro} O resultado anterior foi mantido.
          </p>
        )}
        <div>
          <label htmlFor="reproc-txt" className="mb-1 block text-[13px] font-medium text-tinta-3">
            Orientações para a IA neste recurso
          </label>
          <textarea
            id="reproc-txt"
            rows={4}
            maxLength={MAX_INSTRUCOES_ASSISTENTE}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ex.: examine a prescrição como questão separada; confira se o acórdão dos embargos tratou da multa contratual."
            className={`${campoArea} text-[14px]`}
          />
          <p className="num mt-1 text-[12px] text-tinta-3">
            {texto.length} de {MAX_INSTRUCOES_ASSISTENTE} caracteres
          </p>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-[13px] font-medium text-tinta-3">O que examinar de novo</legend>
          <label className="flex cursor-pointer items-start gap-2">
            <input type="radio" name="reproc" className="mt-1" checked={completo} onChange={() => setTudo(true)} />
            <span>Tudo: dados do processo, questões, temas e demais requisitos</span>
          </label>
          <label className={`flex items-start gap-2 ${soRequisitos ? 'cursor-pointer' : 'text-tinta-3'}`}>
            <input type="radio" name="reproc" className="mt-1" disabled={!soRequisitos} checked={!completo} onChange={() => setTudo(false)} />
            <span>Só os demais requisitos, com as questões e os temas como estão na tela</span>
          </label>
        </fieldset>
        <p className="text-[13px] text-tinta-3">
          {completo ? 'As correções e as conferências feitas neste registro serão substituídas.' : 'As correções e as conferências dos demais requisitos serão substituídas.'} A versão atual continua no histórico do registro. O reprocessamento é cobrado como um novo envio.
        </p>
        {parado && <p className="text-[13px] text-atencao">{parado}</p>}
        <Botao variante="primario" disabled={Boolean(parado)} onClick={() => onReprocessar(texto.trim(), completo)}>
          <RotateCcw className="size-4" /> Reprocessar
        </Botao>
      </div>
    </details>
  );
};

const Conferido: React.FC<{
  marcado: boolean;
  onMarcar: (v: boolean) => void;
  quem?: { por: string; em: string };
}> = ({ marcado, onMarcar, quem }) => (
  <label
    className={`inline-flex shrink-0 cursor-pointer items-center gap-2 border px-2.5 py-1 text-[13px] font-medium transition-colors ${marcado ? 'border-ok-barra bg-ok-fundo text-ok' : 'border-linha-forte bg-folha text-tinta-2 hover:bg-sup2'}`}
    title={quem ? `Conferido por ${quem.por} em ${dataHora(quem.em)}` : undefined}
  >
    <input type="checkbox" checked={marcado} onChange={(e) => onMarcar(e.target.checked)} />
    Conferido
  </label>
);

/** Guarda o exame conferido, com as peças, num arquivo no computador da pessoa: serve para medir o acerto da IA depois. */
const GuardarCaso: React.FC<{ impedimento: string | null; semArquivos: boolean; documentos: string[]; onGuardar: (arquivos: File[] | null) => Promise<void> }> = ({
  impedimento,
  semArquivos,
  documentos,
  onGuardar,
}) => {
  const [msg, setMsg] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  if (impedimento) return null;
  const guardar = (arquivos: File[] | null) => {
    setMsg('Preparando…');
    onGuardar(arquivos).then(
      () => setMsg('Arquivo baixado. Guarde-o em local seguro: contém as peças do processo.'),
      (e: Error) => setMsg(e.message),
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border border-linha bg-folha px-5 py-3 text-[13px] text-tinta-2">
      <span>
        Este exame está conferido e pode servir de gabarito para medir o acerto da IA.
        {semArquivos && ` Será preciso escolher de novo as peças: ${documentos.join('; ')}.`}
      </span>
      <Botao tamanho="sm" variante="discreto" onClick={() => (semArquivos ? entrada.current?.click() : guardar(null))}>
        <FileDown className="size-3.5" /> Guardar como caso de avaliação
      </Botao>
      <input
        ref={entrada}
        type="file"
        multiple
        accept=".pdf,.md"
        hidden
        onChange={(e) => {
          const l = [...(e.target.files ?? [])];
          e.target.value = '';
          if (l.length) guardar(l);
        }}
      />
      {msg && <span role="status">{msg}</span>}
    </div>
  );
};

/** Passos do exame, no topo. */
const Passos: React.FC<{ r: ResultadoAssistente }> = ({ r }) => {
  const passo = passoAtual(r);
  const itens: Array<{
    id: string;
    rotulo: string;
    estado: 'feito' | 'atual' | 'depois' | 'pulado';
  }> = [
    { id: 'doc', rotulo: 'Documentos', estado: 'feito' },
    { id: 'ana', rotulo: 'Análise', estado: 'feito' },
    ...(r.prejudicial
      ? [
          {
            id: 'pre',
            rotulo: 'Questão prejudicial',
            estado: passo === 'prejudicial' ? ('atual' as const) : ('feito' as const),
          },
        ]
      : []),
    {
      id: 'conf',
      rotulo: 'Conferência',
      estado: r.decisaoPrejudicial === 'concordo' ? 'pulado' : passo === 'conferencia' || passo === 'requisitos' ? 'atual' : 'depois',
    },
    {
      id: 'min',
      rotulo: 'Minuta',
      estado: passo === 'minuta' ? 'atual' : 'depois',
    },
  ];
  return (
    <ol aria-label="Passos do exame" className="flex flex-wrap items-center gap-x-1 gap-y-2 text-[13px]">
      {itens.map((p, i) => (
        <li key={p.id} className="flex items-center gap-1">
          {i > 0 && <ChevronRight aria-hidden className="size-3.5 text-tinta-3" />}
          <span
            aria-current={p.estado === 'atual' ? 'step' : undefined}
            className={`inline-flex items-center gap-1.5 px-2 py-1 ${
              p.estado === 'atual'
                ? 'bg-toga-claro font-semibold text-toga shadow-[inset_0_-2px_0_var(--color-acento)]'
                : p.estado === 'feito'
                  ? 'text-ok'
                  : p.estado === 'pulado'
                    ? 'text-tinta-3 line-through'
                    : 'text-tinta-3'
            }`}
          >
            {p.estado === 'feito' && <Check aria-hidden className="size-3.5" />}
            {p.rotulo}
          </span>
        </li>
      ))}
    </ol>
  );
};

const CAMPOS_DADOS_TELA: Array<{
  k: keyof Dados;
  rotulo: string;
  tipo?: 'select' | 'area';
  opcoes?: Record<string, string>;
  largura?: string;
}> = [
  { k: 'autos', rotulo: 'Número do processo' },
  { k: 'orgao', rotulo: 'Órgão julgador' },
  { k: 'recorrente', rotulo: 'Recorrente' },
  { k: 'recorrido', rotulo: 'Recorrido' },
  { k: 'alineas', rotulo: 'Alíneas (art. 105, III, da CF)' },
  { k: 'dataAcordao', rotulo: 'Data do julgamento do acórdão (DD/MM/AAAA)' },
  { k: 'publicacaoAcordao', rotulo: 'Publicação do acórdão recorrido (DD/MM/AAAA)' },
  {
    k: 'embargos',
    rotulo: 'Embargos de declaração',
    tipo: 'select',
    opcoes: {
      '': 'Não houve',
      rejeitados: 'Rejeitados',
      acolhidos: 'Acolhidos',
      'acolhidos em parte': 'Acolhidos em parte',
      'não conhecidos': 'Não conhecidos',
    },
  },
  { k: 'publicacaoEmbargos', rotulo: 'Publicação do acórdão dos embargos (DD/MM/AAAA)' },
  {
    k: 'topicoRelevancia',
    rotulo: 'Tópico de relevância da questão federal no recurso',
    tipo: 'select',
    opcoes: { '': 'Não informado', sim: 'Consta do recurso', nao: 'Não consta do recurso' },
  },
  {
    k: 'contrarrazoes',
    rotulo: 'Contrarrazões',
    tipo: 'select',
    opcoes: {
      '': 'Não informado',
      sim: 'Apresentadas',
      nao: 'Não apresentadas',
    },
  },
  {
    k: 'recursoExtraordinario',
    rotulo: 'Há recurso extraordinário concomitante?',
    tipo: 'select',
    opcoes: { '': 'Não informado', nao: 'Não', sim: 'Sim' },
  },
  {
    k: 'decisao',
    rotulo: 'Decisão recorrida',
    tipo: 'select',
    opcoes: {
      acordao: 'Acórdão de Câmara do TJPR',
      monocratica: 'Monocrática, sem agravo interno',
      juizado: 'Turma Recursal',
    },
  },
  {
    k: 'ementa',
    rotulo: 'Ementa do acórdão recorrido',
    tipo: 'area',
    largura: 'sm:col-span-2',
  },
];

const DATAS = new Set<keyof Dados>(['dataAcordao', 'publicacaoAcordao', 'publicacaoEmbargos']);

/** Valor da IA diferente do atual: marca "corrigido". */
const Corrigido: React.FC<{
  ia: string;
  atual: string;
  rotulos?: Record<string, string>;
  /** O valor inicial foi preenchido antes do envio, não pela IA. */
  semIa?: boolean;
}> = ({ ia, atual, rotulos, semIa }) =>
  ia.trim() !== atual.trim() ? (
    <span className="text-[12px] text-ardosia" title={`${semIa ? 'Antes do envio' : 'A IA indicou'}: ${rotulos?.[ia] ?? (ia || 'vazio')}`}>
      corrigido ({semIa ? 'antes do envio' : 'a IA indicou'}: {rotulos?.[ia.trim()] ?? (ia.trim() || 'vazio')})
    </span>
  ) : null;

function Selecao({ valor, opcoes, onChange, id }: { valor: string; opcoes: Record<string, string>; onChange: (v: string) => void; id: string }) {
  const conhecido = valor in opcoes;
  return (
    <select id={id} value={valor} onChange={(e) => onChange(e.target.value)} className={`${campoSelect} sm:max-w-[22rem]`}>
      {!conhecido && <option value={valor}>{valor === NAO_VERIFICADO ? 'Não verificado: escolha após conferir' : valor ? `${valor} (valor da IA)` : 'Não informado'}</option>}
      {Object.entries(opcoes).map(([v, r]) => (
        <option key={v} value={v}>
          {r}
        </option>
      ))}
    </select>
  );
}

/** Campos extras de cada conclusão (editáveis). */
const EXTRAS: Partial<Record<Conclusao, Array<{ k: string; rotulo: string; area?: boolean }>>> = {
  objeto: [{ k: 'objetoFato', rotulo: 'Fato posterior que esvaziou o pedido (só na perda de objeto)', area: true }],
  tema: [
    { k: 'temaNum', rotulo: 'Número do tema' },
    { k: 'temaTribunal', rotulo: 'Tribunal do tema (STJ ou STF)' },
    { k: 'temaTese', rotulo: 'Tese fixada ou questão delimitada' },
    { k: 'temaSintese', rotulo: 'O acórdão recorrido concluiu que…' },
  ],
  fundamentacao: [{ k: 'fundamentacaoComando', rotulo: 'O que cada artigo determina e se isso sustenta a tese', area: true }],
  prequestionamento: [{ k: 'naoPrequestionados', rotulo: 'Artigos não debatidos' }],
  fundamentos: [{ k: 'fundamentoNaoAtacado', rotulo: 'Fundamento não impugnado' }],
  fatos: [
    {
      k: 'premissaFatica',
      rotulo: 'O órgão julgador concluiu, a partir das provas, que…',
    },
  ],
  jurisprudencia: [{ k: 'precedentes', rotulo: 'Precedentes do STJ que sustentam a conclusão' }],
  divergencia: [
    { k: 'paradigma', rotulo: 'Acórdão paradigma (tribunal, classe e número)' },
    { k: 'similitudeFatica', rotulo: 'Semelhança de fatos: nos dois casos,…', area: true },
    { k: 'solucaoDivergente', rotulo: 'Soluções opostas: a do acórdão recorrido e a do paradigma', area: true },
  ],
};

export const AssistenteView: React.FC<Props> = ({
  dados: r,
  usuarioNome,
  onChange,
  onPrejudicial,
  requisitos,
  onRepetirRequisitos,
  verificacao,
  revisao,
  revisor,
  onRevisar,
  verificador,
  onVerificar,
  semArquivos,
  pecas,
  onWord,
  onNovoExame,
  onCasoAvaliacao,
  aprovacao,
  reprocessar,
}) => {
  const passo = passoAtual(r);
  const [pecasAbertas, setPecasAbertas] = useState(false);
  const [pedidoTrecho, setPedidoTrecho] = useState<{ trecho: string; vez: number } | null>(null);
  const temPecas = Boolean(pecas?.files);
  const abrirTrecho = useMemo(
    () =>
      temPecas
        ? (trecho: string) => {
            setPedidoTrecho((p) => ({ trecho, vez: (p?.vez ?? 0) + 1 }));
            setPecasAbertas(true);
          }
        : null,
    [temPecas],
  );
  const [copiado, setCopiado] = useState(false);
  const minutaGerada = useMemo(() => redigirMinuta(r), [r]);
  const minuta = r.minutaEditada ?? minutaGerada;
  const chaves = chavesConferencia(r);
  // conferida ou alterada pela pessoa; a minuta só é gerada quando não resta nenhuma pendente
  const pendentes = chavesPendentes(r);
  const semResposta = chavesSemResposta(r);
  const semTrecho = new Set(r.trechosNaoAchados ?? []);
  const feitas = chaves.length - pendentes.length;
  const minutaLiberada = passo !== 'conferencia' || (!pendentes.length && !prejudicialNova(r)) || r.minutaEditada !== undefined;
  const reqs = new Map((r.requisitos ?? []).map((x) => [x.numero, x]));
  const iaQ = new Map(r.ia.questoes.map((q) => [q.numero, q]));
  const iaR = new Map((r.ia.requisitos ?? []).map((x) => [x.numero, x]));
  const ver = new Map((r.verificacao?.itens ?? []).map((x) => [`${x.numero}.${x.conclusao}`, x]));
  const contagem = (a: ItemVerificacao['avaliacao']) => (r.verificacao?.itens ?? []).filter((x) => x.avaliacao === a).length;
  // etapa gravada como "aguardando", mas nada em andamento nesta tela: a página foi fechada antes do retorno
  const revisoes = new Map((r.aprovacao ? [] : (r.revisao?.itens ?? [])).map((x) => [`${x.numero}.${x.conclusao}`, x]));
  const semRevisao = r.questoes.filter((q) => faltaRevisao({ ...r, conferidos: {} }, q)).map((q) => q.numero);
  const objecoes = [...revisoes.values()].filter((x) => x.plausivel && !semProva(r, x));
  const contar = (n: number, um: string, varios: string, zero: string) => (n ? `${n} ${n === 1 ? um : varios}` : zero);
  const resumoRevisao = [
    contar(objecoes.filter((x) => x.tarefa === 'obice').length, 'óbice plausível apontado', 'óbices plausíveis apontados', 'nenhum óbice plausível apontado'),
    contar(objecoes.filter((x) => x.tarefa === 'controle').length, 'óbice posto em dúvida', 'óbices postos em dúvida', 'nenhum óbice posto em dúvida'),
    contar(r.questoes.reduce((t, q) => t + contradicoesConfirmadas(r, q).length, 0), 'contradição', 'contradições', 'nenhuma contradição'),
  ].join('; ') + '.';
  const interrompido = (etapa: 'requisitos' | 'verificacao' | 'revisao') => r.aguardando?.etapa === etapa && !{ requisitos, verificacao, revisao }[etapa].erro;

  const conferir = (k: string, v: boolean) => {
    const c = { ...r.conferidos };
    if (v) c[k] = { por: usuarioNome || 'Assessor', em: new Date().toISOString() };
    else delete c[k];
    onChange({ ...r, conferidos: c });
  };
  const mudarDados = (k: keyof Dados, v: string) => {
    const novo = { ...r, dados: { ...r.dados, [k]: v } };
    onChange(DATAS.has(k) || k === 'embargos' || k === 'topicoRelevancia' || k === 'decisao' ? comDadosCorrigidos(novo) : novo);
  };
  const rel = relevancia(r.dados);
  const fonte = useMemo(() => {
    const f = fontes(r);
    return (chave: string) => f(chave, pecaDoTrecho(chave));
  }, [r]);
  // admissíveis primeiro. A ordem é a de quando as respostas chegaram: os cartões não mudam de lugar durante a conferência
  const ordem = useMemo(() => ordemConferencia(r), [r.meta.geradoEm, r.ia.requisitos]);
  const questoes = [...r.questoes].sort((a, b) => ordem.indexOf(a.numero) - ordem.indexOf(b.numero));
  /** Mudou alguma conclusão: a conferência reforçada da questão que sustenta as demais precisa ser refeita. */
  const semReforco = (x: ResultadoAssistente): ResultadoAssistente => ({ ...x, conferidos: Object.fromEntries(Object.entries(x.conferidos).filter(([k]) => !k.endsWith('.sustenta'))) });
  const nova = prejudicialNova(r);
  const sustenta = r.aprovacao ? null : questaoQueSustenta(r);
  const mudarQuestao = (n: string, patch: Partial<Questao>) =>
    onChange(semReforco({
      ...r,
      questoes: r.questoes.map((q) => (q.numero === n ? { ...q, ...patch } : q)),
    }));
  /** Confere na base oficial do STJ o tema que está na questão (depois de a pessoa trocar o número). */
  const conferirTema = async (q: Questao) => {
    const { atualizadaEm, temas } = await nuvem.temasStj({ numero: numeroDoTema(q.temaNum).replace(/\D/g, '') });
    const { questao, temaBase } = conferirTemaNaBase(q, temas.find((t) => t.especie === 'repetitivo') ?? temas[0]);
    onChange({
      ...r,
      questoes: r.questoes.map((x) => (x.numero === q.numero ? questao : x)),
      temasBase: [...(r.temasBase ?? []).filter((t) => t.questao !== q.numero), ...(temaBase ? [temaBase] : [])],
      baseTemasEm: atualizadaEm,
    });
  };
  const mudarReq = (n: string, patch: Partial<Requisitos>) =>
    onChange(semReforco({
      ...r,
      requisitos: (r.requisitos ?? []).map((x) => (x.numero === n ? { ...x, ...patch } : x)),
    }));

  const copiar = () => {
    navigator.clipboard.writeText(minuta).then(
      () => {
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
      },
      () => {},
    );
  };

  const alertaInjecao = r.dados.alertaDescricao.trim();

  return (
    <FonteTrecho.Provider value={fonte}>
    <AbrirTrecho.Provider value={abrirTrecho}>
    <div className="mt-6 space-y-7">
      {pecas && !pecasAbertas && <BotaoPecas onClick={() => setPecasAbertas(true)} />}
      {pecas && pecasAbertas && (
        <PecasPainel
          {...pecas}
          documentos={r.documentos.map((d) => d.nome)}
          processadoEm={r.meta.geradoEm}
          pedido={pedidoTrecho}
          onFechar={() => {
            setPecasAbertas(false);
            setPedidoTrecho(null);
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linha pb-3">
        <Passos r={r} />
        <Botao tamanho="sm" variante="discreto" onClick={onNovoExame} title="Começar outro exame (este fica gravado nos registros)">
          <Plus className="size-4" /> Novo exame
        </Botao>
      </div>

      <SugestaoResultado r={r} />

      {alertaInjecao && (
        <div role="alert" className="border-l-2 border-obice bg-obice-fundo px-4 py-3 text-sm text-tinta">
          <p className="flex items-center gap-2 font-semibold text-obice">
            <ShieldAlert className="size-4" /> Texto dirigido à IA encontrado nos documentos
          </p>
          <p className="mt-1">{alertaInjecao}</p>
          <p className="mt-1 text-[13px] text-tinta-2">
            Arquivo: {r.dados.alertaArquivo || 'não identificado'}; página: {r.dados.alertaPagina || 'não identificada'}. A IA foi orientada a não seguir esse
            texto; confira o resultado com atenção.
          </p>
          <Trecho texto={r.dados.alertaTrecho} />
        </div>
      )}

      {r.arquivosNaoLidos.length > 0 && (
        <Nota tom="atencao" role="alert">
          <p className="font-medium text-atencao">A IA não diz ter lido {r.arquivosNaoLidos.length === 1 ? 'este arquivo' : 'estes arquivos'}:</p>
          <ul className="mt-1 list-inside list-disc">
            {r.arquivosNaoLidos.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-1">Confira se as conclusões dependem dele. Se for o caso, comece outro exame com o arquivo em versão pesquisável (PDF com texto).</p>
        </Nota>
      )}

      {passo === 'prejudicial' && r.prejudicial && (
        <Folha className="p-6 sm:p-8" aria-labelledby="prej-titulo">
          <h2 id="prej-titulo" className="text-[17px] font-semibold text-tinta">
            Questão prejudicial: {r.prejudicial.titulo.toLowerCase()}
          </h2>
          <p className="mt-3 max-w-[70ch] text-[15px] leading-relaxed text-tinta">{r.prejudicial.justificativa || 'A IA não deu justificativa.'}</p>
          <Trecho texto={r.prejudicial.trecho} naoAchado={semTrecho.has(r.prejudicial.questoes.length ? `q${r.prejudicial.questoes[0]}.tema` : 'dados.decisao')} />
          <p className="mt-4 max-w-[70ch] text-[13px] text-tinta-3">
            Esta questão dispensa o exame dos demais requisitos. Se concordar, a minuta abaixo é a final (você pode editá-la). Se discordar,{' '}
            {faltamRequisitos(r) ? 'a IA examina os demais requisitos de cada questão.' : 'a conferência continua de onde estava, sem novo envio à IA.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Botao variante="primario" onClick={() => onPrejudicial('concordo')}>
              <CheckCircle2 className="size-4" /> Concordo, ver minuta
            </Botao>
            <Botao
              onClick={() => onPrejudicial('discordo')}
              disabled={semArquivos && faltamRequisitos(r)}
              title={semArquivos && faltamRequisitos(r) ? 'Escolha os arquivos em “Ver peças” para continuar a análise' : undefined}
            >
              {faltamRequisitos(r) ? 'Discordo, continuar a análise dos demais requisitos' : 'Discordo, voltar à conferência'}
            </Botao>
          </div>
          {semArquivos && faltamRequisitos(r) && (
            <p className="mt-2 text-[13px] text-atencao">Para continuar a análise, escolha os arquivos em “Ver peças”: eles não estão neste navegador.</p>
          )}
          <div className="mt-7 border-t border-linha pt-5">
            <h3 className="text-[15px] font-semibold text-tinta">Minuta nesses termos</h3>
            <div className="mt-3 max-w-[46rem] whitespace-pre-line text-[14px] leading-[1.7] text-tinta-2">{minutaGerada}</div>
          </div>
        </Folha>
      )}

      {passo === 'requisitos' && (
        <Folha className="p-6" aria-live="polite">
          {requisitos.erro ? (
            <>
              <p className="font-semibold text-obice">Não foi possível examinar os demais requisitos.</p>
              <p className="mt-1 text-sm text-tinta-2">{requisitos.erro}</p>
              <Botao className="mt-3" variante="primario" onClick={onRepetirRequisitos} disabled={semArquivos}>
                <RotateCcw className="size-4" /> Tentar de novo
              </Botao>
            </>
          ) : interrompido('requisitos') ? (
            <>
              <p className="font-semibold text-atencao">O exame dos demais requisitos foi enviado em {dataHora(r.aguardando!.desde)}, mas o retorno não chegou.</p>
              <p className="mt-1 text-sm text-tinta-2">
                A página foi fechada ou recarregada antes da resposta.{' '}
                {semArquivos ? 'Os arquivos não estão neste navegador: para continuar, escolha-os em “Ver peças”.' : 'Envie de novo para continuar.'}
              </p>
              {!semArquivos && (
                <Botao className="mt-3" variante="primario" onClick={onRepetirRequisitos}>
                  <RotateCcw className="size-4" /> Enviar de novo
                </Botao>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-tinta-2">
                Os demais requisitos ainda não foram examinados.{semArquivos ? ' Os arquivos não estão neste navegador: para continuar, escolha-os em “Ver peças”.' : ''}
              </p>
              {!semArquivos && (
                <Botao className="mt-3" variante="primario" onClick={onRepetirRequisitos}>
                  Examinar os demais requisitos
                </Botao>
              )}
            </>
          )}
        </Folha>
      )}

      {(passo === 'conferencia' || passo === 'requisitos') && (
        <>
          {nova && (
            <Nota tom="atencao" role="alert">
              <p className="font-medium text-atencao">A mudança de tema altera o resultado do recurso</p>
              <p className="mt-1">
                {nova.titulo} (questão {nova.questoes.join(', ')}): {ROTULO_DESTINO[nova.destino].toLowerCase()} ({nova.fundamento}). Complete o número e a tese do tema e aplique a mudança.
              </p>
              <Botao className="mt-2" tamanho="sm" variante="primario" onClick={() => onChange({ ...r, prejudicial: nova, decisaoPrejudicial: undefined, minutaEditada: undefined })}>
                Aplicar a mudança
              </Botao>
            </Nota>
          )}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <TituloSecao>Conferência</TituloSecao>
              <p className="mt-1 max-w-[70ch] text-sm text-tinta-2">
                Confira cada conclusão da IA com a justificativa e o trecho. Corrija o que for preciso ou marque “Conferido”. A minuta, no fim da página, é
                gerada quando todas as conclusões estiverem conferidas ou alteradas.
              </p>
              {r.decisaoPrejudicial === 'discordo' && (
                <p className="mt-1 max-w-[70ch] text-sm text-atencao">
                  Você discordou da questão prejudicial: ajuste a conclusão sobre o tema nas questões em que discorda da IA.
                </p>
              )}
            </div>
            <div className="min-w-[13rem]">
              <p className="num text-sm text-tinta">
                {feitas} de {chaves.length} conclusões conferidas ou alteradas
              </p>
              <div className="mt-1.5 h-1.5 bg-sup2" aria-hidden>
                <div
                  className="h-full bg-ok-barra transition-[width] duration-300"
                  style={{
                    width: `${(feitas / Math.max(1, chaves.length)) * 100}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {passo === 'conferencia' && r.requisitos && (verificador || r.verificacao || r.aguardando?.etapa === 'verificacao') && (
            <Folha className="p-5" aria-live="polite" aria-labelledby="ver-titulo">
              <h3 id="ver-titulo" className="flex items-center gap-2 text-[15px] font-semibold text-tinta">
                <ShieldCheck aria-hidden className="size-4 text-toga" /> Verificação independente dos demais requisitos
              </h3>
              {verificacao.erro ? (
                <>
                  <p className="mt-2 text-sm text-obice">{verificacao.erro}</p>
                  {verificador && (
                    <Botao
                      className="mt-3"
                      tamanho="sm"
                      onClick={onVerificar}
                      disabled={semArquivos}
                      title={semArquivos ? 'Os arquivos não estão neste navegador: escolha-os em “Ver peças”' : undefined}
                    >
                      <RotateCcw className="size-3.5" /> Tentar de novo
                    </Botao>
                  )}
                </>
              ) : interrompido('verificacao') ? (
                <>
                  <p className="mt-2 text-sm text-atencao">
                    A verificação foi enviada em {dataHora(r.aguardando!.desde)}, mas o retorno não chegou (a página foi fechada antes).
                  </p>
                  {verificador && !semArquivos && (
                    <Botao className="mt-3" tamanho="sm" onClick={onVerificar}>
                      <RotateCcw className="size-3.5" /> Verificar de novo
                    </Botao>
                  )}
                </>
              ) : r.verificacao ? (
                <p className="mt-2 max-w-[75ch] text-sm text-tinta-2">
                  {r.verificacao.motor.modelo} conferiu as respostas do analista: <span className="text-ok">{contagem('confirma')} confirmadas</span>,{' '}
                  <span className={contagem('diverge') ? 'font-medium text-atencao' : ''}>
                    {contagem('diverge')} {contagem('diverge') === 1 ? 'divergência' : 'divergências'}
                  </span>{' '}
                  e {contagem('incerto')} sem conclusão. As divergências aparecem destacadas em cada questão; a decisão é sua.
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-tinta-2">As respostas do analista ainda não foram conferidas pelo verificador ({verificador}).</p>
                  <Botao
                    tamanho="sm"
                    onClick={onVerificar}
                    disabled={semArquivos}
                    title={semArquivos ? 'Os arquivos não estão neste navegador: escolha-os em “Ver peças”' : undefined}
                  >
                    Verificar agora
                  </Botao>
                </div>
              )}
            </Folha>
          )}

          {passo === 'conferencia' && r.requisitos && !r.aprovacao && (r.revisao || r.questoes.some((q) => tarefaDaRevisao(r, q))) && (
            <Folha className="p-5" aria-live="polite" aria-labelledby="rev-titulo">
              <h3 id="rev-titulo" className="flex items-center gap-2 text-[15px] font-semibold text-tinta">
                <ShieldAlert aria-hidden className="size-4 text-toga" /> Revisão contrária do resultado
              </h3>
              <p className="mt-1 max-w-[75ch] text-[13px] text-tinta-3">
                Chamada separada, que tenta derrubar o resultado: procura o óbice mais forte onde se propõe admitir e a razão para afastar cada óbice onde se propõe barrar. Só pesa o que tiver trecho da peça ou fonte.
              </p>
              {revisao.erro && <p className="mt-2 text-sm text-obice">{revisao.erro}</p>}
              {interrompido('revisao') && <p className="mt-2 text-sm text-atencao">A revisão foi enviada em {dataHora(r.aguardando!.desde)}, mas o retorno não chegou.</p>}
              {r.revisao && (
                <p className="mt-2 max-w-[75ch] text-sm text-tinta-2">
                  {r.revisao.motor.modelo}, em {dataHora(r.revisao.em)}: {resumoRevisao}
                </p>
              )}
              {semRevisao.length > 0 && (
                <p className="mt-2 max-w-[75ch] text-sm text-atencao">
                  Falta rever {semRevisao.length === 1 ? 'a questão' : 'as questões'} {semRevisao.join(', ')} antes de sugerir a admissão{r.revisao ? ' (o resultado mudou ou a revisão não respondeu)' : ''}.
                </p>
              )}
              {(semRevisao.length > 0 || revisao.erro || !r.revisao) && (
                <Botao className="mt-3" tamanho="sm" onClick={onRevisar} disabled={semArquivos} title={semArquivos ? 'Os arquivos não estão neste navegador: escolha-os em “Ver peças”' : undefined}>
                  <RotateCcw className="size-3.5" /> Fazer a revisão ({revisor})
                </Botao>
              )}
            </Folha>
          )}

          <Folha className="p-6" aria-labelledby="dados-titulo">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h3 id="dados-titulo" className="text-[17px] font-semibold text-tinta">
                Dados do processo
              </h3>
              <Conferido marcado={Boolean(r.conferidos.dados)} quem={r.conferidos.dados} onMarcar={(v) => conferir('dados', v)} />
            </div>
            <div className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {CAMPOS_DADOS_TELA.map((c) => (
                <div key={c.k} className={`min-w-0 ${c.largura ?? ''}`}>
                  <label htmlFor={`d-${c.k}`} className="mb-1 block text-[13px] font-medium text-tinta-3">
                    {c.rotulo}
                  </label>
                  {c.tipo === 'select' ? (
                    <Selecao id={`d-${c.k}`} valor={r.dados[c.k]} opcoes={c.opcoes!} onChange={(v) => mudarDados(c.k, v)} />
                  ) : c.tipo === 'area' ? (
                    <textarea
                      id={`d-${c.k}`}
                      value={r.dados[c.k]}
                      rows={4}
                      onChange={(e) => mudarDados(c.k, e.target.value)}
                      className={`${campoArea} text-[14px]`}
                    />
                  ) : DATAS.has(c.k) ? (
                    <CampoData id={`d-${c.k}`} valor={r.dados[c.k]} onChange={(v) => mudarDados(c.k, v)} />
                  ) : (
                    <input id={`d-${c.k}`} value={r.dados[c.k]} onChange={(e) => mudarDados(c.k, e.target.value)} className={campo} />
                  )}
                  {r.informados?.includes(c.k) && r.dados[c.k] === r.ia.dados[c.k] ? (
                    r.dados[c.k].trim() ? (
                      <span className="mt-1 block text-[12px] text-tinta-3">Lido das peças ou preenchido por você, sem IA.</span>
                    ) : c.k === 'embargos' ? (
                      r.documentos.some((d) => d.tipo === 'acordao_embargos') && <span className="mt-1 block text-[12px] text-atencao">Há acórdão de embargos juntado, mas o resultado não foi identificado: escolha-o.</span>
                    ) : (
                      <span className="mt-1 block text-[12px] text-atencao">Não localizado nas peças: preencha, se for o caso.</span>
                    )
                  ) : null}
                  <Corrigido semIa={r.informados?.includes(c.k)} ia={DATAS.has(c.k) ? dataBr(r.ia.dados[c.k]) : r.ia.dados[c.k]} atual={DATAS.has(c.k) ? dataBr(r.dados[c.k]) : r.dados[c.k]} rotulos={c.opcoes} />
                  {c.k === 'decisao' && (
                    <>
                      {r.dados.decisaoJustificativa && <p className="mt-1.5 text-[13px] text-tinta-2">{r.dados.decisaoJustificativa}</p>}
                      <Trecho texto={r.dados.decisaoTrecho} chave="dados.decisao" naoAchado={semTrecho.has('dados.decisao')} />
                    </>
                  )}
                  {c.k === 'topicoRelevancia' && (
                    <>
                      <p className={`mt-1.5 text-[13px] ${rel.exige === null || (rel.exige && r.dados.topicoRelevancia.trim() !== 'sim') ? 'text-atencao' : 'text-tinta-2'}`}>
                        {rel.motivo}
                        {rel.falta && r.decisaoPrejudicial === 'discordo' && ' Você discordou da inadmissão por esse motivo.'}
                      </p>
                      <Trecho texto={r.dados.topicoRelevanciaTrecho} chave="dados.topicoRelevancia" />
                    </>
                  )}
                </div>
              ))}
            </div>
          </Folha>

          <PrecedentesCitados citados={r.citados} questoes={r.questoes} />

          {questoes.map((q) => {
            const req = reqs.get(q.numero);
            const des = desfechoNoExame(r, q);
            const situacoes = new Map(situacaoRequisitos(r, q).map((s) => [s.conclusao, s]));
            const arrastada = des === 'INADMITIR' && r.questoes.some((x) => desfechoNoExame(r, x) === 'ADMITIR');
            const obs = obicesDaQuestao(q, req, r.dados);
            const temRequisitos = Boolean(req);
            const conclusoes: Conclusao[] = ['tema', ...(req ? CONCLUSOES_REQUISITOS.filter((c) => (c === 'norma' ? req.norma.trim() : c === 'objeto' ? req.objeto?.trim() || !r.aprovacao : true)) : [])];
            return (
              <Folha key={q.numero} className="overflow-hidden" aria-labelledby={`q-${q.numero}`}>
                <header className="border-b border-linha px-6 py-5">
                  <div className="flex flex-col-reverse items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                    <div className="w-full min-w-0 sm:flex-1">
                      <p className="text-[13px] text-tinta-3">Questão {q.numero}</p>
                      <input
                        id={`q-${q.numero}`}
                        aria-label={`Título da questão ${q.numero}`}
                        value={q.titulo}
                        onChange={(e) => mudarQuestao(q.numero, { titulo: e.target.value })}
                        className="-ml-2 mt-0.5 h-9 w-full border border-transparent bg-transparent px-2 text-[18px] font-semibold text-tinta hover:border-linha-forte focus:border-linha-forte focus:bg-folha focus:outline-none"
                      />
                    </div>
                    <Marca tom={arrastada ? 'neutro' : (TOM_DESFECHO[des] ?? 'neutro')}>
                      {des === 'ADMITIR'
                        ? obs.length
                          ? 'Admissível pela alínea "a"'
                          : 'Admissível'
                        : des === 'NEGAR_SEGUIMENTO'
                          ? 'Negar seguimento (tema)'
                          : des === 'PREJUDICADA'
                            ? 'Perda de objeto'
                          : des === 'NAO_EXAMINADA'
                            ? 'Exame incompleto'
                          : des === 'VERIFICAR'
                            ? 'Exige verificação humana'
                          : `${arrastada ? 'Segue por arrastamento, apesar de' : 'Inadmissível'}: ${obs.map((o) => o.fundamento).join('; ')}`}
                    </Marca>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor={`q-${q.numero}-arg`} className="mb-1 block text-[13px] font-medium text-tinta-3">
                        Ao argumento de que…
                      </label>
                      <textarea
                        id={`q-${q.numero}-arg`}
                        rows={2}
                        value={q.argumento}
                        onChange={(e) => mudarQuestao(q.numero, { argumento: e.target.value })}
                        className={`${campoArea} text-[14px]`}
                      />
                    </div>
                    <div>
                      <label htmlFor={`q-${q.numero}-disp`} className="mb-1 block text-[13px] font-medium text-tinta-3">
                        Artigos tidos por violados
                      </label>
                      <textarea
                        id={`q-${q.numero}-disp`}
                        rows={2}
                        value={q.dispositivos}
                        onChange={(e) =>
                          mudarQuestao(q.numero, {
                            dispositivos: e.target.value,
                          })
                        }
                        className={`${campoArea} text-[14px]`}
                      />
                    </div>
                  </div>
                  <Trecho texto={q.argumentoTrecho} chave={`q${q.numero}.argumento`} naoAchado={semTrecho.has(`q${q.numero}.argumento`)} />
                </header>
                <ul className="divide-y divide-linha">
                  {conclusoes.map((c) => {
                    const chave = `q${q.numero}.${c}`;
                    const def = CONCLUSOES[c];
                    const origem = c === 'tema' ? (q as Record<string, string>) : (req as unknown as Record<string, string>);
                    const ia =
                      c === 'tema'
                        ? (iaQ.get(q.numero) as Record<string, string> | undefined)
                        : (iaR.get(q.numero) as unknown as Record<string, string> | undefined);
                    const valor = origem[c] ?? '';
                    const muda = (patch: Record<string, string>) => (c === 'tema' ? mudarQuestao(q.numero, patch) : mudarReq(q.numero, patch));
                    return (
                      <li key={c} className={`px-6 py-4 ${r.conferidos[chave] ? 'bg-ok-fundo/30' : ''}`}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <label htmlFor={`${chave}-v`} className="block text-[14px] font-semibold text-tinta">
                              {def.rotulo}
                            </label>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                              <Selecao id={`${chave}-v`} valor={valor} opcoes={def.valores as Record<string, string>} onChange={(v) => muda({ [c]: v })} />
                              {ia && <Corrigido ia={ia[c] ?? ''} atual={valor} rotulos={def.valores as Record<string, string>} />}
                            </div>
                          </div>
                          <Conferido marcado={Boolean(r.conferidos[chave])} quem={r.conferidos[chave]} onMarcar={(v) => conferir(chave, v)} />
                        </div>
                        <p className="mt-2 max-w-[75ch] text-[13px] italic text-tinta-3">{PERGUNTAS[c]}</p>
                        <NotaSituacao
                          s={situacoes.get(c)}
                          fonte={c === 'tema' && r.baseTemasEm ? `base de temas do STJ, versão de ${dataBr(r.baseTemasEm)}` : c === 'jurisprudencia' && r.baseJurisEm ? `base de acórdãos do STJ, versão de ${dataBr(r.baseJurisEm)}` : undefined}
                        />
                        {semResposta.has(chave) && (
                          <p className="mt-2 text-[13px] font-medium text-atencao">
                            {valor === NAO_VERIFICADO ? 'A IA não conseguiu verificar este ponto.' : 'A IA não deu resposta válida neste ponto.'} Escolha um valor: marcar como conferido não basta.
                          </p>
                        )}
                        {(origem[`${c}Justificativa`] ?? '').trim() && (
                          <p className="mt-2 max-w-[75ch] text-[14px] leading-snug text-tinta-2">{origem[`${c}Justificativa`]}</p>
                        )}
                        {c === 'omissao' ? (
                          valor && req && <Comparacao q={q} req={req} semTrecho={semTrecho} />
                        ) : c === 'fundamentos' && lerFundamentos(req?.fundamentosTabela).length > 0 ? (
                          <TabelaFundamentos numero={q.numero} tabela={req!.fundamentosTabela} semTrecho={semTrecho} />
                        ) : (
                          <Trecho texto={origem[`${c}Trecho`]} chave={chave} naoAchado={semTrecho.has(chave)} rotulo={c === 'fatos' && origem.fatosRecursoTrecho?.trim() ? 'Do acórdão' : undefined} />
                        )}
                        {c === 'fatos' && <Trecho texto={origem.fatosRecursoTrecho} chave={`q${q.numero}.fatosRecurso`} naoAchado={semTrecho.has(`q${q.numero}.fatosRecurso`)} rotulo="Das razões recursais (o que exigiria nova valoração)" />}
                        {c === 'tema' && q.temaRessalva?.trim() && (
                          <p className="mt-2 max-w-[75ch] border-l-2 border-atencao-barra pl-3 text-[13px] text-tinta-2">
                            <span className="font-medium text-atencao">Ressalva da IA (não vai para a minuta):</span> {q.temaRessalva}
                          </p>
                        )}
                        {c === 'tema' && (
                          <NotaBaseTema
                            item={temaBaseAtual(r, q)}
                            em={r.baseTemasEm}
                            temTema={valor !== 'nao' && Boolean(numeroDoTema(q.temaNum))}
                            stj={tribunalTema(q) === 'STJ'}
                            onConferir={() => conferirTema(q)}
                          />
                        )}
                        {c === 'jurisprudencia' && (
                          <>
                            <NotaPesquisa p={r.pesquisaStj} numero={q.numero} />
                            <AcordaosStj lista={r.acordaosStj?.[q.numero]} em={r.baseJurisEm} />
                            <AcordaosStj lista={r.acordaosStj?.[CHAVE_CITADOS]} em={r.baseJurisEm} titulo="julgado(s) do STJ citados nas peças e localizados na base" />
                          </>
                        )}
                        {c !== 'tema' && (
                          <NotaVerificador
                            item={ver.get(`${q.numero}.${c}`)}
                            valor={valor}
                            rotulos={def.valores as Record<string, string>}
                            onUsar={(v) => muda({ [c]: v })}
                            naoAchado={semTrecho.has(`v${q.numero}.${c}`)}
                          />
                        )}
                        <NotaRevisao
                          item={revisoes.get(`${q.numero}.${c}`)}
                          semProva={revisoes.has(`${q.numero}.${c}`) ? semProva(r, revisoes.get(`${q.numero}.${c}`)!) : ''}
                          naoAchado={semTrecho.has(`r${q.numero}.${c}`)}
                          rotulos={def.valores as Record<string, string>}
                          valor={valor}
                          onUsar={(v) => muda({ [c]: v })}
                        />
                        {c === 'divergencia' && req && cotejoIncompleto(req) && (
                          <p className="mt-2 text-[13px] font-medium text-atencao">
                            Marcada com cotejo analítico, mas falta indicar o paradigma, a semelhança de fatos ou as soluções opostas. Se o recurso não fez essa comparação, use “Sem cotejo analítico”.
                          </p>
                        )}
                        {(EXTRAS[c] ?? []).length > 0 && (c !== 'divergencia' || valor !== 'nao') && (
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {EXTRAS[c]!.map((x) => (
                              <div key={x.k} className="min-w-0">
                                <label htmlFor={`${chave}-${x.k}`} className="mb-1 block text-[12px] font-medium text-tinta-3">
                                  {x.rotulo}
                                </label>
                                {x.area ? (
                                  <textarea id={`${chave}-${x.k}`} rows={3} value={origem[x.k] ?? ''} onChange={(e) => muda({ [x.k]: e.target.value })} className={`${campoArea} text-[13px]`} />
                                ) : (
                                  <input
                                    id={`${chave}-${x.k}`}
                                    value={origem[x.k] ?? ''}
                                    onChange={(e) => muda({ [x.k]: e.target.value })}
                                    className={`${campo} text-[13px]`}
                                  />
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {(des === 'ADMITIR' || semResposta.has(`q${q.numero}.motivo`) || (des === 'VERIFICAR' && !obs.length)) && req && (
                  <div className="border-t border-linha bg-ok-fundo/30 px-6 py-4">
                    <label htmlFor={`q-${q.numero}-motivo`} className="block text-[14px] font-semibold text-tinta">
                      Por que admitir
                    </label>
                    <p className="mt-0.5 text-[13px] text-tinta-3">Fundamentos do caso, usados na minuta: a questão de direito, o que o acórdão decidiu e por que a violação alegada é plausível.</p>
                    <textarea
                      id={`q-${q.numero}-motivo`}
                      rows={4}
                      value={req.motivoAdmissao}
                      onChange={(e) => mudarReq(q.numero, { motivoAdmissao: e.target.value })}
                      className={`${campoArea} mt-2 text-[14px]`}
                    />
                    {!req.motivoAdmissao.trim() && <p className="mt-1.5 text-[13px] text-atencao">Sem o motivo específico do caso, a questão não está pronta para ser admitida.</p>}
                  </div>
                )}
                {contradicoesConfirmadas(r, q).length > 0 && (
                  <div className="border-t border-linha bg-atencao-fundo px-6 py-4 text-[13px] text-tinta-2">
                    <p className="text-[14px] font-semibold text-atencao">Contradições entre as respostas</p>
                    <ul className="mt-1 max-w-[80ch] space-y-1.5">
                      {contradicoesConfirmadas(r, q).map((c, i) => (
                        <li key={i}>
                          <span className="font-medium text-tinta">{CONCLUSOES[c.conclusao].rotulo}:</span> “{c.frase}”{c.outraFrase ? <> × <span className="font-medium text-tinta">{c.outra === 'motivo' ? 'Por que admitir' : c.outra === 'resultado' ? 'Resultado' : CONCLUSOES[c.outra].rotulo}:</span> “{c.outraFrase}”</> : c.outra === 'resultado' ? ' × o resultado proposto' : ' × o valor escolhido'}. {c.justificativa}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {faltaRevisao({ ...r, conferidos: {} }, q) && passo === 'conferencia' && (
                  <div className="flex flex-wrap items-start justify-between gap-3 border-t border-linha bg-atencao-fundo px-6 py-4">
                    <p className="max-w-[65ch] text-[14px] text-tinta">
                      <span className="font-semibold text-atencao">Falta a revisão contrária.</span> Faça a revisão, no alto da conferência, ou marque que você mesmo procurou o óbice mais forte e ele não incide.
                    </p>
                    <Conferido marcado={Boolean(r.conferidos[`q${q.numero}.revisao`])} quem={r.conferidos[`q${q.numero}.revisao`]} onMarcar={(v) => conferir(`q${q.numero}.revisao`, v)} />
                  </div>
                )}
                {sustenta === q.numero && (
                  <div className="flex flex-wrap items-start justify-between gap-3 border-t border-linha bg-atencao-fundo px-6 py-4">
                    <p className="max-w-[65ch] text-[14px] text-tinta">
                      <span className="font-semibold text-atencao">Conferência reforçada.</span> Só esta questão sustenta a subida das demais, que têm óbice. Reveja todos os requisitos dela antes de marcar.
                    </p>
                    <Conferido marcado={Boolean(r.conferidos[`q${q.numero}.sustenta`])} quem={r.conferidos[`q${q.numero}.sustenta`]} onMarcar={(v) => conferir(`q${q.numero}.sustenta`, v)} />
                  </div>
                )}
                {!temRequisitos && des !== 'NEGAR_SEGUIMENTO' && passo === 'conferencia' && (
                  <p className="border-t border-linha px-6 py-3 text-[13px] text-tinta-3">Os demais requisitos desta questão não foram examinados.</p>
                )}
              </Folha>
            );
          })}
        </>
      )}

      {(passo === 'conferencia' || passo === 'minuta') && (
        <Folha aria-labelledby="minuta-titulo" className="p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <TituloSecao id="minuta-titulo">Minuta</TituloSecao>
              <p className="mt-1 text-[13px] text-tinta-3">
                {r.minutaEditada !== undefined
                  ? 'Editada por você. As correções feitas depois na conferência não entram até você gerar a minuta de novo.'
                  : minutaLiberada
                    ? 'Redigida pelo sistema a partir das conclusões acima, no padrão do manual de redação da 1ª Vice-Presidência. Você pode editar o texto.'
                    : 'Aguardando a conferência das conclusões acima.'}
              </p>
            </div>
            {minutaLiberada && (
              <div className="flex flex-wrap gap-1.5">
                {r.minutaEditada !== undefined && (
                  <Botao
                    tamanho="sm"
                    variante="discreto"
                    onClick={() => onChange({ ...r, minutaEditada: undefined })}
                    title="Descartar a edição e gerar de novo a partir das conclusões"
                  >
                    <RotateCcw className="size-3.5" /> Gerar de novo
                  </Botao>
                )}
                <Botao tamanho="sm" onClick={copiar}>
                  {copiado ? <Check className="size-4 text-ok" /> : <Copy className="size-3.5" />}
                  {copiado ? 'Copiada' : 'Copiar'}
                </Botao>
                <Botao tamanho="sm" variante="primario" onClick={() => onWord(minuta)}>
                  <FileDown className="size-4" /> Baixar em Word
                </Botao>
              </div>
            )}
          </div>
          {!minutaLiberada ? (
            <div className="mt-4 border-l-2 border-atencao-barra bg-atencao-fundo px-4 py-3 text-[14px] text-tinta-2" role="status">
              <p className="font-medium text-tinta">
                A minuta é gerada quando todas as conclusões estiverem conferidas ou alteradas.{' '}
                {pendentes.length === 1 ? 'Falta 1' : `Faltam ${pendentes.length}`}:
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[13px]">
                {pendentes.slice(0, 8).map((k) => (
                  <li key={k}>{rotuloChave(k)}</li>
                ))}
                {pendentes.length > 8 && <li>e mais {pendentes.length - 8}.</li>}
              </ul>
            </div>
          ) : (
            <textarea
              aria-label="Texto da minuta"
              value={minuta}
              onChange={(e) => onChange({ ...r, minutaEditada: e.target.value })}
              rows={Math.min(40, Math.max(16, minuta.split('\n').length + 6))}
              className={`${campoArea} mt-5 text-[15px] leading-[1.7]`}
            />
          )}
          {r.decisaoPrejudicial === 'concordo' && (
            <p className="mt-3 text-[13px] text-tinta-3">
              Você concordou com a questão prejudicial.{' '}
              <button
                type="button"
                className="font-medium text-toga underline-offset-2 hover:underline"
                onClick={() =>
                  onChange({
                    ...r,
                    decisaoPrejudicial: undefined,
                    minutaEditada: undefined,
                  })
                }
              >
                Voltar à questão prejudicial
              </button>
            </p>
          )}
        </Folha>
      )}

      {aprovacao && passo !== 'prejudicial' && passo !== 'requisitos' && <AprovarAnalise dados={r} {...aprovacao} />}

      {onCasoAvaliacao && (passo === 'conferencia' || passo === 'minuta') && <GuardarCaso impedimento={impedimentoGabarito(r)} semArquivos={semArquivos} documentos={r.documentos.map((d) => d.nome)} onGuardar={onCasoAvaliacao} />}

      {reprocessar && (
        <Reprocessar
          key={r.meta.geradoEm}
          r={r}
          semArquivos={semArquivos}
          soRequisitos={Boolean(r.requisitos) && passo === 'conferencia'}
          impedimento={reprocessar.impedimento}
          erro={reprocessar.erro ?? (r.requisitos ? requisitos.erro : undefined)}
          onReprocessar={reprocessar.onReprocessar}
        />
      )}

      {r.log.length > 0 && (
        <details className="border border-linha bg-folha px-5 py-3 text-[13px]">
          <summary className="cursor-pointer font-medium text-toga">Registro técnico das etapas</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left">
              <thead className="text-tinta-3">
                <tr>
                  {['Etapa', 'Início', 'Duração', 'Modelo', 'Tokens (entrada / saída)', 'Custo', 'Situação'].map((h) => (
                    <th key={h} className="border-b border-linha-forte py-1.5 pr-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="num text-tinta-2">
                {r.log.map((l, i) => (
                  <tr key={i} className="border-b border-linha align-top">
                    <td className="py-1.5 pr-3">{l.etapa}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{new Date(l.inicio).toLocaleTimeString('pt-BR')}</td>
                    <td className="py-1.5 pr-3">{l.segundos} s</td>
                    <td className="py-1.5 pr-3">{l.modelo}</td>
                    <td className="py-1.5 pr-3">
                      {l.entrada.toLocaleString('pt-BR')} / {l.saida.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{l.usd === null ? '–' : formatarUsd(l.usd)}</td>
                    <td className={`py-1.5 pr-3 ${l.ok && !l.detalhe ? 'text-ok' : 'text-atencao'}`}>
                      {l.ok ? (l.detalhe ? l.detalhe : 'ok') : `falhou: ${l.detalhe}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-tinta-3">Documentos enviados: {r.documentos.map((d) => `${d.nome} (${d.tipo.replace(/_/g, ' ')})`).join('; ')}.</p>
            {r.dados.documentosLidos && <p className="mt-1 text-tinta-3">Lidos, segundo a IA: {r.dados.documentosLidos}.</p>}
          </div>
        </details>
      )}
    </div>
    </AbrirTrecho.Provider>
    </FonteTrecho.Provider>
  );
};
