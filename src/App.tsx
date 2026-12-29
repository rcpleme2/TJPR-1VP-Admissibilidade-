import { definirSumulasStj, sumulasStj } from '../shared/sumulasStj';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { DocumentUploadSection } from './components/DocumentUploadSection';
import { avisosSobrestamento, obterSobrestamento } from '../shared/sobrestamento';
import { EngineSettings, nomeMotor } from './components/EngineSettings';
import { ConfiguracoesModal } from './components/ConfiguracoesModal';
import { ENTRADAS_VAZIAS } from './components/PrazoForm';
import { AssistenteView } from './components/AssistenteView';
import { problemasDosBasicos } from './components/DadosBasicosForm';
import { dadosDasPecas, extrairDadosBasicos } from '../shared/dadosBasicos';
import { ListaAnalises } from './components/ListaAnalises';
import { ProcessandoExame } from './components/ProcessandoExame';
import { recursoExtraordinarioDe, camposBasicosDe, comRequisitos, faltamRequisitos, normalizarRevisao, passoAtual, tarefasDaRevisao, type ItemRevisaoIa, questoesParaRequisitos, resultadoInicial, type CampoBasico, type DadosBasicos, type ItemVerificacao, type LogEtapa, type Requisitos, type ResultadoAssistente } from '../shared/assistente';
import {
  AdmissibilityAnalysisResult,
  ChecklistStatus,
  CitacaoPrecedente,
  EntradasPrazo,
  MinutaDecisao1VP,
  Provedor,
  UploadedFileItem,
} from './types/admissibility';
import { verificarResultado } from '../shared/precedentes';
import { verificarPrazos } from '../shared/prazos';
import { LIMITES } from '../shared/schema';
import type { EntradaBase } from '../shared/precedentesBase';
import { assistente as apiAssistente, ErroLote, type ResultadoLote, type ParametrosAssistente, buscarConfig, buscarInstrucoesPadrao, carregarExemplo, montarPedido, type ConfigServidor } from './lib/api';
import { PapeisMotor, NOME_MOTOR_PAPEL } from './components/PapeisMotor';
import { FilaCopilotView } from './components/FilaCopilotView';
import { copilotDisponivel, listarExames, novoId, pastaSalva, removerExame, salvarExame, type ExameCopilot, type PastaCopilot } from './lib/filaCopilot';
import { avancarTudo, SemAcessoPasta } from './lib/exameCopilot';
import { baixarMinutaWord, baixarTextoWord } from './lib/exportWord';
import { trocarDono } from './lib/dono';
import { apagarDadosLocais, comPreferencias, lerChaves, lerConfig, lerInstrucoes, lerPrompts, preferenciasDe, salvarPrompts, salvarChaves, salvarConfig, salvarInstrucoes, type ConfigMotor } from './lib/storage';
import { chavesDaExtensao, guardarChavesNaExtensao } from './lib/extensao';
import { ErroApi, nuvem, type PecaNoServidor, type SituacaoChaveGeral, type UsuarioNuvem } from './lib/nuvem';
import { impedimentoAprovacao } from '../shared/decisoes';
import { comNumero, ehAgente, ehAssistente, numeroDe, type AcessoCaso, type Caso, type CasoResumo, type RegistroDados, type StatusCaso } from '../shared/registro';
import { semMarcadores, type ResultadoAgente } from '../shared/agente';
import { consolidar } from '../shared/agenteChecagens';
import { detectarInjecao } from '../shared/injecao';
import { useFilaLote } from './lib/useFilaLote';
import type { ProcessoNaFila } from './lib/filaLote';
import { origensDosTrechos, trechosNaoAchados } from '../shared/trechos';
import { mesmoArquivo, mapaVazio, montarEnvio, enviadaComoImagem, restaurarResposta, SEM_ESCOLHAS, textosCanonicos, type EnvioAnonimo, type MapaExame } from './lib/envioAnonimo';
import { apagarMapasDoCaso, definirUsuarioDosMapas, juntarMapa, lerMapa, mapaCarregado, mapasNaoGuardados, salvarMapa } from './lib/mapaNomes';
import { comMarcasDoRegistro, criarVolta, temMarca } from '../shared/anonimizacao';
import { PreviaAnonimizacao } from './components/PreviaAnonimizacao';
import { apagarPecas, guardarPecas, lerPecasGuardadas, limparPecasAntigas } from './lib/pecasLocais';
import { estimarCusto, formatarUsd, tokensDeTexto, TOKENS_POR_PAGINA_PDF } from '../shared/custos';
import { LoginView } from './components/LoginView';
import { AlertasSeguranca } from './components/AlertasSeguranca';
import { type Nivel, nivelDoValor, ROTULO_NIVEL } from '../shared/modelos';
import type { AlertaInjecao } from '../shared/injecao';
import { CasoCabecalho, type EstadoSalvamento } from './components/CasoCabecalho';
import { Abas, Botao, Nota } from './components/ui';
import { ContaModal } from './components/ContaModal';

// Telas e janelas usadas de vez em quando (ou só em registros antigos) carregam sob demanda: a página abre mais leve.
const DashboardOverview = lazy(() => import('./components/DashboardOverview').then((m) => ({ default: m.DashboardOverview })));
const ChecklistView = lazy(() => import('./components/ChecklistView').then((m) => ({ default: m.ChecklistView })));
const PrecedentsView = lazy(() => import('./components/PrecedentsView').then((m) => ({ default: m.PrecedentsView })));
const SobrestamentoView = lazy(() => import('./components/SobrestamentoView').then((m) => ({ default: m.SobrestamentoView })));
const LoteView = lazy(() => import('./components/LoteView').then((m) => ({ default: m.LoteView })));
const PesquisaView = lazy(() => import('./components/PesquisaView').then((m) => ({ default: m.PesquisaView })));
const TechnicalGuideModal = lazy(() => import('./components/TechnicalGuideModal').then((m) => ({ default: m.TechnicalGuideModal })));
const PDFExportModal = lazy(() => import('./components/PDFExportModal').then((m) => ({ default: m.PDFExportModal })));
const ResultadoAgenteView = lazy(() => import('./components/ResultadoAgenteView').then((m) => ({ default: m.ResultadoAgenteView })));
const PromptsModal = lazy(() => import('./components/PromptsModal').then((m) => ({ default: m.PromptsModal })));
const RelatorioDivergenciasModal = lazy(() => import('./components/RelatorioDivergenciasModal').then((m) => ({ default: m.RelatorioDivergenciasModal })));
const BancoDecisoesView = lazy(() => import('./components/BancoDecisoesView').then((m) => ({ default: m.BancoDecisoesView })));
const DuplicadoModal = lazy(() => import('./components/DuplicadoModal').then((m) => ({ default: m.DuplicadoModal })));
const AcessoModal = lazy(() => import('./components/AcessoModal').then((m) => ({ default: m.AcessoModal })));
const AvaliacaoModal = lazy(() => import('./components/AvaliacaoModal').then((m) => ({ default: m.AvaliacaoModal })));
const HistoricoModal = lazy(() => import('./components/HistoricoModal').then((m) => ({ default: m.HistoricoModal })));

/** Enquanto uma tela carregada sob demanda chega. */
const Carregando = () => (
  <p role="status" className="py-16 text-center text-sm text-tinta-3">
    Carregando…
  </p>
);
import { ArrowLeft, Download, Plus, X } from 'lucide-react';
import { LOTE_POR_PASTA } from '../shared/regras';

type Aba = 'dashboard' | 'checklist' | 'precedentes';
/** O agente faz duas chamadas, com pesquisa nas fontes oficiais: pode levar vários minutos. */
const TIMEOUT_CLIENTE_MS = 45 * 60_000;

type EtapaPedido = 'requisitos' | 'verificacao' | 'revisao';

export default function App() {
  const [files, setFiles] = useState<UploadedFileItem[]>([]);
  const [notes, setNotes] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [stage, setStage] = useState('');
  const [analysisResult, setAnalysisResult] = useState<RegistroDados | null>(null);
  const [securityWarnings, setSecurityWarnings] = useState<AlertaInjecao[]>([]);
  const [activeTab, setActiveTab] = useState<Aba>('dashboard');
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [consultaAberta, setConsultaAberta] = useState(false);
  const [bancoAberto, setBancoAberto] = useState(false);
  /** Lote por pasta: null até ser aberto; depois fica montado (escondido), para não perder a leitura da pasta. */
  const [loteAberto, setLoteAberto] = useState<boolean | null>(null);
  /** De onde o registro na tela foi aberto, para o botão Voltar. */
  const [origemRegistro, setOrigemRegistro] = useState<'inicio' | 'banco' | 'lote'>('inicio');
  /** A pesquisa ou o banco de decisões foi aberto a partir do lote. */
  const [saiuDoLote, setSaiuDoLote] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [servidor, setServidor] = useState<ConfigServidor | null>(null);
  const [config, setConfig] = useState<ConfigMotor>(lerConfig);
  const [chaves, setChaves] = useState<Partial<Record<Provedor, string>>>(lerChaves);
  const [configAberta, setConfigAberta] = useState(false);
  // a chave geral e os níveis permitidos podem mudar a qualquer momento (administrador): relê ao abrir as configurações
  useEffect(() => {
    if (configAberta) buscarConfig().then((c) => c && setServidor(c));
  }, [configAberta]);
  const [instrucoes, setInstrucoes] = useState(lerInstrucoes);
  const [prompts, setPrompts] = useState(lerPrompts);
  const [promptsAberto, setPromptsAberto] = useState(false);
  const [relatorioAberto, setRelatorioAberto] = useState(false);
  const [avaliacaoAberta, setAvaliacaoAberta] = useState(false);
  const [reqEstado, setReqEstado] = useState<{ andamento?: string; erro?: string }>({});
  const reqAbortRef = useRef<AbortController | null>(null);
  /** Verificação do pedido 3 (motor do verificador). */
  const [verEstado, setVerEstado] = useState<{ andamento?: string; erro?: string }>({});
  const verAbortRef = useRef<AbortController | null>(null);
  /** Revisão contrária do resultado proposto. */
  const [revEstado, setRevEstado] = useState<{ andamento?: string; erro?: string }>({});
  const revAbortRef = useRef<AbortController | null>(null);
  /** Pedido do assistente em curso nesta tela (enquanto houver, não se consulta o lote gravado). */
  const [pedidoAtivo, setPedidoAtivo] = useState<EtapaPedido | null>(null);
  /** Exame iniciado e ainda sem resultado: a tela já é a de processamento. */
  const [iniciando, setIniciando] = useState<'preparo' | 'inicio' | null>(null);
  const [instrucoesPadrao, setInstrucoesPadrao] = useState<string>();
  const [baseCustom, setBaseCustom] = useState<EntradaBase[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const alertaRef = useRef<HTMLDivElement | null>(null);

  // --- sessão e registros na nuvem ---------------------------------------------------------------
  const [usuario, setUsuario] = useState<UsuarioNuvem | null>(null);
  // consumo da chave geral no cabeçalho: relido ao entrar, ao fim de cada análise e ao fechar as configurações
  const [usoGeral, setUsoGeral] = useState<SituacaoChaveGeral | null>(null);
  const [usoVersao, setUsoVersao] = useState(0);
  const temChaveGeral = Boolean(servidor?.serverKeys.length);
  useEffect(() => {
    if (!usuario || !temChaveGeral) return setUsoGeral(null);
    if (isAnalyzing || configAberta) return;
    nuvem.chaveGeral.situacao().then(setUsoGeral, () => setUsoGeral(null));
  }, [usuario, temChaveGeral, isAnalyzing, configAberta, usoVersao]);
  // súmulas do STJ atualizadas pelo administrador depois da publicação do sistema
  useEffect(() => {
    if (!usuario) return;
    nuvem.sumulasStj(sumulasStj().em).then(
      (r) => r.sumulas && definirSumulasStj(r.sumulas, r.em),
      () => undefined,
    );
  }, [usuario]);
  const [autenticando, setAutenticando] = useState(true);
  const [avisosBases, setAvisosBases] = useState<string[]>([]);
  useEffect(() => {
    if (!usuario || configAberta) return;
    nuvem.basesStj.avisos().then(setAvisosBases, () => setAvisosBases([]));
  }, [usuario, configAberta]);
  const [contaAberta, setContaAberta] = useState(false);
  const [histAberto, setHistAberto] = useState(false);
  const [casos, setCasos] = useState<CasoResumo[]>([]);
  const [limiteCasos, setLimiteCasos] = useState(200);
  const [temMaisCasos, setTemMaisCasos] = useState(false);
  /** Já há registro do processo: a pessoa escolhe o que fazer com a análise nova. */
  const [duplicado, setDuplicado] = useState<{ dados: RegistroDados; existente?: CasoResumo; restritoDe?: string } | null>(null);
  const [acessoAberto, setAcessoAberto] = useState(false);
  const [buscaCasos, setBuscaCasos] = useState('');
  /** Só o administrador: análises de um usuário (vazio = de todos). */
  const [filtroUsuario, setFiltroUsuario] = useState('');
  const [usuariosLista, setUsuariosLista] = useState<Array<{ id: string; nome: string }>>([]);
  const [registro, setRegistro] = useState<{ id: string; versao: number; status: StatusCaso; atualizadoPor: string; atualizadoEm: string; incluirNoBanco?: boolean; criadoPorId: string; recurso?: number; acesso?: AcessoCaso } | null>(null);
  const [salvamento, setSalvamento] = useState<{ estado: EstadoSalvamento; mensagem?: string; conflito?: { versao: number; por: string; em: string } }>({ estado: 'novo' });
  const baselineRef = useRef('');
  const statusGravadoRef = useRef<StatusCaso>('em_analise');
  const salvandoRef = useRef(false);
  const pendenteRef = useRef(false);
  const resultRef = useRef<RegistroDados | null>(null);
  const registroRef = useRef(registro);
  const salvamentoRef = useRef(salvamento);
  resultRef.current = analysisResult;
  registroRef.current = registro;
  salvamentoRef.current = salvamento;

  useEffect(() => {
    buscarConfig().then(setServidor);
  }, []);

  // A mensagem de erro fica no topo da página: traz para a vista quem está no rodapé do formulário.
  useEffect(() => {
    if (errorMessage) alertaRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [errorMessage]);
  useEffect(() => salvarConfig(config), [config]);
  useEffect(() => salvarInstrucoes(instrucoes), [instrucoes]);
  useEffect(() => salvarChaves(chaves, config.lembrarChaves), [chaves, config.lembrarChaves]);

  // Chaves lembradas: também no armazenamento local da extensão, para valerem no site e no painel (nunca no servidor).
  const chavesProntasRef = useRef(false);
  useEffect(() => {
    chavesDaExtensao()
      .then((c) => {
        if (c && Object.keys(c).length) setChaves((atual) => ({ ...c, ...Object.fromEntries(Object.entries(atual).filter(([, v]) => v)) }));
      })
      .finally(() => (chavesProntasRef.current = true));
  }, []);
  useEffect(() => {
    if (!chavesProntasRef.current) return;
    const t = setTimeout(() => guardarChavesNaExtensao(config.lembrarChaves ? (chaves as Record<string, string>) : null), 500);
    return () => clearTimeout(t);
  }, [chaves, config.lembrarChaves, usuario?.id]);

  useEffect(() => {
    nuvem
      .me()
      .then(async (u) => {
        if (u && (await trocarDono(u.id))) return window.location.reload();
        setUsuario(u);
      })
      .catch(() => setUsuario(null))
      .finally(() => setAutenticando(false));
  }, []);

  const sessaoExpirada = (e: unknown) => {
    if (e instanceof ErroApi && e.status === 401) setUsuario(null);
  };

  const atualizarLista = useCallback(
    (busca = buscaCasos) =>
      nuvem.casos
        .listar(busca, limiteCasos, filtroUsuario)
        .then((x) => {
          setCasos(x.casos);
          setTemMaisCasos(x.temMais);
        })
        .catch(sessaoExpirada),
    [buscaCasos, limiteCasos, filtroUsuario],
  );
  useEffect(() => {
    if (!usuario) return;
    const t = setTimeout(() => atualizarLista(buscaCasos), 300);
    return () => clearTimeout(t);
  }, [usuario, buscaCasos, atualizarLista]);
  const ehAdmin = usuario?.papel === 'admin';
  useEffect(() => {
    setFiltroUsuario('');
    if (!ehAdmin) return setUsuariosLista([]);
    nuvem.usuarios.listar().then(
      (l) => setUsuariosLista(l.map((u) => ({ id: u.id, nome: u.nome })).sort((a, b) => a.nome.localeCompare(b.nome))),
      () => {},
    );
  }, [ehAdmin, usuario?.id]);

  // Preferências na conta: as mesmas no site e na extensão (o Chrome pode separar o armazenamento dos dois).
  const prefsRef = useRef('');
  const [prefsCarregadas, setPrefsCarregadas] = useState(false);
  useEffect(() => {
    if (!usuario) return;
    setPrefsCarregadas(false);
    nuvem.preferencias
      .ler()
      .then((p) => {
        if (p) {
          setConfig((c) => comPreferencias(c, p));
          if (typeof p.instrucoes === 'string') setInstrucoes(p.instrucoes);
          prefsRef.current = ''; // a primeira passada depois de carregar só registra o estado
        } else prefsRef.current = '-'; // nada na conta ainda: a configuração deste navegador vai para lá
        setPrefsCarregadas(true);
      })
      .catch(sessaoExpirada);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario?.id]);
  const prefsAtuais = JSON.stringify(preferenciasDe(config, instrucoes));
  useEffect(() => {
    if (!usuario || !prefsCarregadas) return;
    if (prefsRef.current === '') {
      prefsRef.current = prefsAtuais;
      return;
    }
    if (prefsRef.current === prefsAtuais) return;
    const t = setTimeout(() => {
      nuvem.preferencias
        .gravar(JSON.parse(prefsAtuais))
        .then(() => (prefsRef.current = prefsAtuais))
        .catch(sessaoExpirada);
    }, 800);
    return () => clearTimeout(t);
  }, [prefsAtuais, prefsCarregadas, usuario]);

  useEffect(() => {
    if (!usuario) return;
    nuvem.base.listar().then(setBaseCustom).catch(sessaoExpirada);
    buscarInstrucoesPadrao().then(setInstrucoesPadrao).catch(() => {});
  }, [usuario]);

  /** Base compartilhada: grava na nuvem só o que foi incluído/alterado (sem apagar o que outros cadastraram). */
  const handleBaseChange = async (nova: EntradaBase[]) => {
    const chave = (e: EntradaBase) => `${e.tipo}|${e.tribunal}|${e.numero}`;
    const forma = (e?: EntradaBase) => (e ? JSON.stringify([e.enunciado, e.situacao, e.palavrasChave]) : '');
    const antigas = new Map(baseCustom.map((e) => [chave(e), e]));
    const mudadas = nova.filter((e) => forma(e) !== forma(antigas.get(chave(e))));
    if (mudadas.length === 0) return;
    try {
      setBaseCustom(await nuvem.base.salvar(mudadas));
    } catch (e) {
      sessaoExpirada(e);
      setErrorMessage('Não foi possível gravar a base de precedentes: ' + (e as Error).message);
    }
  };

  /** O exame na tela ainda é este? (a pessoa pode ter aberto outro registro enquanto o pedido corria) */
  const naTela = (geradoEm: string) => {
    const r = resultRef.current;
    return Boolean(r && ehAssistente(r) && r.meta.geradoEm === geradoEm);
  };
  /** Troca de registro: o pedido em curso fica para trás (o lote já criado continua no fornecedor). */
  const largarPedidos = () => {
    reqAbortRef.current?.abort();
    verAbortRef.current?.abort();
    revAbortRef.current?.abort();
    abortRef.current?.abort();
    setReproc(null);
    setReqEstado({});
    setVerEstado({});
    setRevEstado({});
  };

  const adotarCaso = (c: Caso, trocarAba = true, enviado?: RegistroDados) => {
    setConsultaAberta(false);
    setLoteAberto((v) => v && false);
    setBancoAberto(false);
    // o mesmo exame pode ter avançado na tela enquanto era gravado (ex.: o pedido 3 já saiu): vale a tela, e o autosave grava
    const tela = resultRef.current;
    const recemCriado = Boolean(enviado && tela !== enviado && ehAssistente(c.dados) && naTela(c.dados.meta.geradoEm));
    if (!recemCriado) {
      if (ehAssistente(c.dados) ? !naTela(c.dados.meta.geradoEm) : Boolean(tela)) largarPedidos();
      setAnalysisResult(c.dados);
    }
    baselineRef.current = JSON.stringify(c.dados);
    statusGravadoRef.current = c.status;
    setRegistro({ id: c.id, versao: c.versao, status: c.status, atualizadoPor: c.atualizadoPor.nome, atualizadoEm: c.atualizadoEm, criadoPorId: c.criadoPor.id, recurso: c.recurso, acesso: c.acesso });
    setSalvamento({ estado: 'salvo' });
    if (trocarAba) setActiveTab('dashboard');
  };

  const tratarErroGravacao = (e: unknown) => {
    sessaoExpirada(e);
    if (e instanceof ErroApi) {
      if (e.codigo === 'conflito') {
        const a = e.extra?.atual as CasoResumo;
        return setSalvamento({ estado: 'conflito', conflito: { versao: a.versao, por: a.atualizadoPor.nome, em: a.atualizadoEm } });
      }
      if (e.codigo === 'numero_invalido') return setSalvamento({ estado: 'numero_invalido', mensagem: e.message });
      return setSalvamento({ estado: 'erro', mensagem: e.message });
    }
    setSalvamento({ estado: 'erro', mensagem: 'Sem conexão com o servidor.' });
  };

  /** Atualiza o registro existente (controle de versão otimista). */
  const gravar = async (versaoBase?: number) => {
    const r = registroRef.current;
    const dados = resultRef.current;
    if (!r || !dados) return;
    if (salvandoRef.current) {
      pendenteRef.current = true;
      return;
    }
    salvandoRef.current = true;
    setSalvamento((s) => ({ ...s, estado: 'salvando', conflito: undefined }));
    const enviado = JSON.stringify(dados);
    try {
      const c = await nuvem.casos.atualizar(r.id, versaoBase ?? r.versao, dados, r.status, r.status === 'concluido' && statusGravadoRef.current !== 'concluido' ? r.incluirNoBanco : undefined);
      baselineRef.current = enviado;
      statusGravadoRef.current = r.status;
      setRegistro((atual) => (atual ? { ...atual, versao: c.versao, atualizadoPor: c.atualizadoPor.nome, atualizadoEm: c.atualizadoEm } : atual));
      setSalvamento({ estado: 'salvo' });
      atualizarLista();
    } catch (e) {
      tratarErroGravacao(e);
    } finally {
      salvandoRef.current = false;
      if (pendenteRef.current) {
        pendenteRef.current = false;
        gravar();
      }
    }
  };

  /** Cria o registro a partir de uma análise nova: só os dados extraídos/calculados, nunca os arquivos. */
  const criarRegistro = async (dados: RegistroDados) => {
    setSalvamento({ estado: 'salvando' });
    try {
      adotarCaso(await nuvem.casos.criar(dados), false, dados);
      atualizarLista();
    } catch (e) {
      if (e instanceof ErroApi && e.codigo === 'numero_duplicado') {
        setRegistro(null);
        setSalvamento({ estado: 'novo' });
        setDuplicado({ dados, existente: e.extra?.existente as CasoResumo | undefined, restritoDe: e.extra?.restritoDe as string | undefined });
        return;
      }
      setRegistro(null);
      tratarErroGravacao(e);
    }
  };

  /** Escolha da pessoa quando já existe registro do processo. */
  const resolverDuplicado = async (escolha: 'outro' | 'substituir' | 'abrir') => {
    if (!duplicado) return;
    const { existente } = duplicado;
    // a tela pode ter mudado enquanto o aviso estava aberto (ex.: o pedido 3 chegou): vale o que está nela
    const dados = resultRef.current ?? duplicado.dados;
    setDuplicado(null);
    setSalvamento({ estado: 'salvando' });
    try {
      if (escolha === 'outro') adotarCaso(await nuvem.casos.criar(dados, true), false, dados);
      else if (existente && escolha === 'substituir') adotarCaso(await nuvem.casos.atualizar(existente.id, existente.versao, dados), false, dados);
      else if (existente) await abrirCasoDaLista(existente.id);
      atualizarLista();
    } catch (e) {
      tratarErroGravacao(e);
    }
  };

  // Autosave: grava as edições do assessor (com pequena espera) quando há mudança em relação ao último gravado.
  useEffect(() => {
    if (!analysisResult || !registro || analysisResult.meta?.provedor === 'exemplo') return;
    if (salvamentoRef.current.estado === 'conflito') return;
    if (JSON.stringify(analysisResult) === baselineRef.current && registro.status === statusGravadoRef.current) return;
    const t = setTimeout(() => gravar(), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisResult, registro?.status]);

  // Avisa antes de fechar a aba com alterações ainda não gravadas na nuvem.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      const dados = resultRef.current;
      if (!dados || dados.meta?.provedor === 'exemplo') return;
      const pendente = !registroRef.current || JSON.stringify(dados) !== baselineRef.current || ['salvando', 'erro', 'conflito'].includes(salvamentoRef.current.estado);
      if (pendente) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  // Análises no formato anterior (antes do agente): telas e cálculos próprios.
  const v1 = analysisResult && !ehAgente(analysisResult) && !ehAssistente(analysisResult) ? analysisResult : null;
  const assist = analysisResult && ehAssistente(analysisResult) ? analysisResult : null;
  const agente = analysisResult && ehAgente(analysisResult) ? analysisResult : null;
  /** Registro com marcas aberto onde os nomes não estão guardados. */
  const nomesAusentes = Boolean(assist?.anonimizacao && temMarca(`${assist.dados.recorrente} ${assist.dados.recorrido}`));

  // Reverificação automática dos precedentes quando a minuta/checklist/base mudam (formato anterior).
  const texto = v1 ? JSON.stringify([v1.minutaDecisao1VP, v1.checklistSecoes.map((s) => s.itens.map((i) => [i.analiseTecnica, i.fundamentoLegal]))]) : '';
  const precedentesRef = useRef<CitacaoPrecedente[] | undefined>(undefined);
  precedentesRef.current = v1?.precedentes;
  const reverificar = useCallback(() => {
    setAnalysisResult((prev) =>
      prev && !ehAgente(prev) && !ehAssistente(prev) ? { ...prev, precedentes: verificarResultado(prev, { baseCustom, anteriores: precedentesRef.current }) } : prev,
    );
  }, [baseCustom]);
  useEffect(() => {
    if (!texto) return;
    const t = setTimeout(reverificar, 900);
    return () => clearTimeout(t);
  }, [texto, reverificar]);

  // --- anonimização do envio (exame individual) ---
  definirUsuarioDosMapas(usuario?.id);
  const [conferencia, setConferencia] = useState<{ files: UploadedFileItem[]; notes: string; antes: MapaExame | null; concluir: (e: EnvioAnonimo | null) => void } | null>(null);
  /** Peças sem os dados das pessoas. Com dúvida ou peça sem texto, abre a conferência e espera; null = a pessoa desistiu. */
  const prepararEnvio = async (instrucoes: string, exame?: string): Promise<EnvioAnonimo | null> => {
    // deixa a tela mostrar o andamento antes do cálculo
    await new Promise((ok) => setTimeout(ok, 30));
    const r = resultRef.current;
    let antes: MapaExame | null = null;
    if (exame && doExame(r, exame)) {
      const m = (await lerMapa(exame)) ?? mapaVazio();
      // as peças vindas do servidor sem o mapa dos nomes trazem marcas no próprio texto
      antes = { ...m, entradas: comMarcasDoRegistro([r, files.map((f) => f.textPreview ?? '')], m.entradas) };
    }
    const { envio, suspeitas } = montarEnvio(files, instrucoes, antes?.escolhas ?? SEM_ESCOLHAS, antes);
    const novas = files.filter((f) => enviadaComoImagem(f) && !antes?.escaneados.includes(f.name));
    if (!suspeitas.length && !novas.length) return envio;
    return new Promise((concluir) => setConferencia({ files, notes: instrucoes, antes, concluir: (e) => (setConferencia(null), concluir(e)) }));
  };
  const CONFERENCIA_CANCELADA = 'Nada foi enviado: a conferência da anonimização foi fechada sem concluir.';

  /** Os arquivos na tela são as peças deste exame? */
  const [pecasNaoGuardadas, setPecasNaoGuardadas] = useState(false);
  /** Registro cujas peças já estão guardadas neste navegador. */
  const pecasGuardadasRef = useRef('');
  const pecasDoExame = (r: Pick<ResultadoAssistente, 'documentos'>) => {
    const nomes = new Set(files.map((f) => f.name.slice(0, 300)));
    return files.length > 0 && r.documentos.length === files.length && r.documentos.every((d) => nomes.has(d.nome));
  };

  /** Peças do exame com conteúdo para enviar à IA (a digitalizada que veio do servidor não tem texto nem arquivo). */
  const pecasProntas = (r: Pick<ResultadoAssistente, 'documentos'>) => pecasDoExame(r) && files.every((f) => f.textPreview?.trim() || enviadaComoImagem(f));

  // --- texto anonimizado das peças no servidor, por 20 dias ---
  /** As peças na tela vieram do servidor: até quando ficam lá. */
  const [pecasDoServidor, setPecasDoServidor] = useState('');
  /** Texto que acabou de ser enviado à IA, à espera do registro na nuvem. Só o processamento grava: abrir o registro não renova o prazo. */
  const [pecasAGravar, setPecasAGravar] = useState<{ exame: string; pecas: PecaNoServidor[] } | null>(null);
  const enfileirarPecas = (exame: string, e: EnvioAnonimo) => setPecasAGravar({ exame, pecas: e.files.map((f) => ({ texto: f.textPreview ?? '', ...(f.paginas ? { paginas: f.paginas } : {}) })) });
  useEffect(() => {
    if (!pecasAGravar || !registro || !assist?.anonimizacao || assist.meta.geradoEm !== pecasAGravar.exame || assist.documentos.length !== pecasAGravar.pecas.length) return;
    let vale = true;
    nuvem.casos.guardarPecas(registro.id, pecasAGravar.pecas).then(
      () => vale && setPecasAGravar(null),
      // registro ainda sem a marca de anonimizado: tenta de novo na próxima gravação; os demais erros não impedem o exame
      (err) => vale && !(err instanceof ErroApi && err.status === 400) && setPecasAGravar(null),
    );
    return () => void (vale = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pecasAGravar, registro?.id, registro?.versao, assist?.meta.geradoEm, Boolean(assist?.anonimizacao)]);
  /** Peças do servidor, com os nomes se o mapa estiver neste navegador (senão, com as marcas). */
  const buscarPecasNoServidor = async (id: string, r: RegistroDados): Promise<UploadedFileItem[]> => {
    if (!ehAssistente(r) || !r.anonimizacao) return [];
    const g = await nuvem.casos.pecas(id).catch(() => null);
    if (!g?.pecas || g.pecas.length !== r.documentos.length) return [];
    const volta = criarVolta((await lerMapa(r.meta.geradoEm))?.entradas ?? []);
    setPecasDoServidor(g.expiraEm ?? '');
    return g.pecas.map((p, i) => {
      const texto = volta(p.texto);
      const { nome, tipo } = r.documentos[i];
      return { id: crypto.randomUUID(), name: nome, size: texto.length, role: tipo as UploadedFileItem['role'], label: nome.replace(/\.[^/.]+$/, ''), modo: 'texto' as const, textPreview: texto, caracteres: texto.length, ...(p.paginas ? { paginas: p.paginas } : {}) };
    });
  };

  /** Lê de novo as peças do exame, escolhidas pela pessoa no computador. */
  const relerPecas = async (r: ResultadoAssistente, escolhidos: File[]) => {
    const achar = (nome: string) => escolhidos.find((f) => f.name.slice(0, 300) === nome) ?? escolhidos.find((f) => mesmoArquivo(nome, f.name.slice(0, 300)));
    const faltam = r.documentos.filter((d) => !achar(d.nome));
    if (faltam.length) throw new Error(`Faltam peças deste exame (o nome do arquivo deve ser o mesmo): ${faltam.map((d) => d.nome).join('; ')}.`);
    const { relerPeca } = await import('./lib/avaliacao');
    return Promise.all(r.documentos.map((d) => relerPeca(achar(d.nome)!, d.tipo as UploadedFileItem['role'])));
  };
  const escolherPecas = async (escolhidos: File[]) => {
    if (!assist) return;
    const pecas = await relerPecas(assist, escolhidos);
    const exame = assist.meta.geradoEm;
    if (!naTela(exame)) return;
    pecasGuardadasRef.current = '';
    if (assist.anonimizacao && nomesAusentes) {
      // outro computador: as mesmas peças geram as mesmas marcas, e os nomes voltam
      const { envio } = montarEnvio(pecas, '', SEM_ESCOLHAS);
      if (envio.mapa.resumo === assist.anonimizacao.resumo) {
        await salvarMapa(exame, envio.mapa, registro?.id);
        setAnalysisResult((prev) => (doExame(prev, exame) ? { ...restaurarResposta(prev, { mapa: { ...envio.mapa, escaneados: [] } }), documentos: prev.documentos.map((d, i) => ({ ...d, nome: pecas[i].name.slice(0, 300) })) } : prev));
      } else setErrorMessage('As peças foram abertas, mas os nomes não puderam ser refeitos com segurança (houve escolhas na conferência ou o texto das peças mudou). Preencha os campos Recorrente e Recorrido.');
    }
    setPecasDoServidor('');
    setFiles(pecas);
  };
  const apagarPecasDaqui = async () => {
    if (!usuario || !registro) return;
    await apagarPecas(usuario.id, registro.id);
    setFiles([]);
  };
  // As peças ficam neste navegador, para conferir o texto depois.
  useEffect(() => {
    if (!usuario || !registro || !assist || assist.meta?.provedor === 'exemplo' || pecasGuardadasRef.current === registro.id || !pecasDoExame(assist)) return;
    pecasGuardadasRef.current = registro.id;
    setPecasNaoGuardadas(false);
    void guardarPecas(usuario.id, registro.id, files).then((ok) => setPecasNaoGuardadas(!ok));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario?.id, registro?.id, assist?.documentos, files]);
  useEffect(() => void limparPecasAntigas(), []);

  const guardarCasoAvaliacao = async (escolhidos: File[] | null) => {
    if (!assist) return;
    let pecas = files;
    if (escolhidos) pecas = await relerPecas(assist, escolhidos);
    else if (!pecasProntas(assist)) throw new Error('Os arquivos na tela não são as peças deste exame. Abra o registro de novo pela lista e escolha as peças.');
    const { baixarCaso } = await import('./lib/avaliacao');
    await baixarCaso(assist, pecas);
  };

  // Trechos citados pela IA: confere no navegador se aparecem no texto das peças (só quando todas têm texto e são deste exame).
  useEffect(() => {
    // a análise aprovada não muda; peça sem texto (escaneada) fica com a página informada pela IA
    if (!assist || assist.aprovacao || !pecasDoExame(assist) || files.some((f) => f.extraindo)) return;
    const textos = assist.anonimizacao ? textosCanonicos(files, mapaCarregado(assist.meta.geradoEm) ?? mapaVazio()) : files.map((f) => f.textPreview ?? '');
    const todas = files.every((f) => f.textPreview?.trim());
    const faltam = todas ? trechosNaoAchados(assist, textos) : assist.trechosNaoAchados;
    const origens = origensDosTrechos(
      assist,
      files.map((f, i) => ({ doc: assist.documentos.findIndex((d) => d.nome === f.name.slice(0, 300)), tipo: f.role, texto: textos[i] })),
    );
    if (JSON.stringify([faltam, origens]) === JSON.stringify([assist.trechosNaoAchados, assist.origens])) return;
    setAnalysisResult((prev) => (prev && ehAssistente(prev) && prev.ia === assist.ia ? { ...prev, ...(faltam ? { trechosNaoAchados: faltam } : {}), origens } : prev));
  }, [assist?.ia, assist?.verificacao, assist?.documentos, files]);

  // --- dados do processo no painel de juntada: lidos das peças pelo sistema, com as correções da pessoa ---
  const [basicosCorrigidos, setBasicosCorrigidos] = useState<DadosBasicos>({});
  const semResultado = !analysisResult;
  const basicosLidos = useMemo(() => (semResultado ? extrairDadosBasicos(files.filter((f) => !f.extraindo).map((f) => ({ papel: f.role, texto: f.textPreview ?? '' }))) : {}), [files, semResultado]);
  // só o que está na tela vale: a publicação do acórdão recorrido sai quando se junta o dos embargos
  const camposNaTela = camposBasicosDe(files.map((f) => f.role));
  const basicos: DadosBasicos = Object.fromEntries(Object.entries({ recursoExtraordinario: 'nao', ...basicosLidos, ...basicosCorrigidos }).filter(([c]) => camposNaTela.includes(c as CampoBasico)));
  useEffect(() => {
    // outro exame: as correções eram das peças retiradas
    if (!files.length) setBasicosCorrigidos({});
  }, [files.length]);

  const [exames, setExames] = useState<ExameCopilot[]>([]);
  const [pastaCopilot, setPastaCopilot] = useState<PastaCopilot | null>(null);
  const [semPermissao, setSemPermissao] = useState(false);
  const papeis = config.papeis;
  const usaCopilot = papeis.analista === 'copilot' || papeis.verificador === 'copilot';
  const semVerificador = papeis.verificador === 'nenhum';
  const provedoresApi = [...new Set([papeis.analista, papeis.verificador].filter((x): x is Provedor => x !== 'copilot' && x !== 'nenhum'))];
  // motor principal pela API (o analista, ou o verificador quando o analista é o Copilot)
  const provider: Provedor = papeis.analista !== 'copilot' ? papeis.analista : provedoresApi[0] ?? config.provider;
  const usaServidor = (p: Provedor) => Boolean(servidor?.serverKeys.includes(p) && config.usarChaveDoServidor);
  const chaveDe = (p: Provedor) => (usaServidor(p) ? undefined : chaves[p]);
  const semChave = provedoresApi.filter((p) => !usaServidor(p) && !chaves[p]);
  const temChave = semChave.length === 0;
  const bytesPdf = files.filter((f) => f.modo === 'pdf').reduce((t, f) => t + f.size, 0);
  const extraindo = files.some((f) => f.extraindo);
  const temAcordao = files.some((f) => f.role === 'acordao' || f.role === 'acordao_embargos');
  const temRecurso = files.some((f) => f.role === 'recurso_especial');
  // o assistente usa só o motor do analista, pela API
  const analistaCopilot = papeis.analista === 'copilot';
  const semChaveAnalista = !analistaCopilot && !usaServidor(provider) && !chaves[provider];
  const pendencias = [
    !temAcordao && 'Anexar o acórdão recorrido',
    !temRecurso && 'Anexar o recurso especial',
    analistaCopilot && 'Escolher Claude, Gemini ou GPT como motor do analista nas configurações (o assistente usa a API)',
    semChaveAnalista && `Configurar a chave de API do ${nomeMotor(provider).nome}`,
    extraindo && 'Aguardar a leitura dos PDFs',
    assist && files.some((f) => !f.extraindo && !f.textPreview?.trim() && !enviadaComoImagem(f)) && 'Escolher de novo os arquivos em “Ver peças”: há peça digitalizada, que não fica guardada no servidor',
    ...(analysisResult ? [] : problemasDosBasicos(basicos)),
    bytesPdf > LIMITES.maxBytesTotal &&
      `Reduzir os PDFs enviados como arquivo: somam ${(bytesPdf / 1048576).toFixed(0)} MB (limite de ${(LIMITES.maxBytesTotal / 1048576).toFixed(0)} MB). Envie como texto os que têm camada de texto.`,
  ].filter((x): x is string => Boolean(x));
  const faltando = pendencias[0] ?? '';

  // estimativa de custo do exame, com o modelo que o nível escolhido vai usar em cada papel feito pela API
  const modeloDe = (p: Provedor, nivel?: Nivel | '') => {
    const n = nivel || (nivelDoValor(config.model[p]) ?? 'intermediario');
    return config.niveis?.[p]?.[n]?.id ?? servidor?.modelosReserva?.[p]?.[n];
  };
  const tokensPecas = files.reduce((t, f) => t + (f.modo === 'pdf' ? (f.paginas ?? 20) * TOKENS_POR_PAGINA_PDF : tokensDeTexto(f.caracteres ?? 0)), 0);
  const partesEst = (['analista', 'verificador'] as const)
    .map((papel) => ({ papel, m: papeis[papel] }))
    .filter((x): x is { papel: 'analista' | 'verificador'; m: Provedor } => x.m !== 'copilot' && x.m !== 'nenhum')
    .map(({ papel, m }) => ({ modelo: modeloDe(m), est: modeloDe(m) ? estimarCusto(modeloDe(m)!, tokensPecas, m === 'claude', { [papel]: true }) : null }));
  const semPreco = partesEst.find((x) => !x.est);
  const est = partesEst.length && !semPreco ? partesEst.reduce((t, x) => ({ minimo: t.minimo + x.est!.minimo, maximo: t.maximo + x.est!.maximo }), { minimo: 0, maximo: 0 }) : null;
  const modelosEst = [...new Set(partesEst.map((x) => x.modelo))].join(' + ');
  const textoEstimativa = !files.length
    ? undefined
    : !partesEst.length
      ? 'Exame pelo Copilot: sem custo de API.'
      : est
        ? `Estimativa: ${formatarUsd(est.minimo)} a ${formatarUsd(est.maximo)} por exame (${modelosEst}, ~${Math.round(tokensPecas / 1000)} mil tokens de peças)${usaCopilot ? '; a etapa do Copilot não é medida' : ''}.`
        : semPreco?.modelo
          ? `Sem preço cadastrado para ${semPreco.modelo}: o custo aparecerá em tokens.`
          : undefined;

  const handleAddFile = (fileItem: UploadedFileItem) => {
    // o assistente examina só o recurso especial: outros tipos entram como "Outros" (a pessoa pode mudar)
    if (fileItem.role === 'recurso_extraordinario' || fileItem.role === 'guia_preparo') fileItem = { ...fileItem, role: 'outro' };
    setFiles((prev) => [...prev, fileItem]);
    setErrorMessage(null);
  };
  const handleRemoveFile = (id: string) => setFiles((prev) => prev.filter((f) => f.id !== id));
  const handleUpdateFile = (id: string, patch: Partial<UploadedFileItem>) =>
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const handleUpdateRole = (id: string, role: UploadedFileItem['role']) =>
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, role, avisoClassificacao: undefined } : f)));

  const abrirResultado = (data: RegistroDados) => {
    resultRef.current = data;
    registroRef.current = null;
    setConsultaAberta(false);
    setLoteAberto((v) => v && false);
    setBancoAberto(false);
    setAnalysisResult(data);
    setRegistro(null);
    setSalvamento({ estado: data.meta?.provedor === 'exemplo' ? 'exemplo' : 'novo' });
    setActiveTab('dashboard');
  };

  const handleLoadSample = async () => {
    try {
      setIsAnalyzing(true);
      setErrorMessage(null);
      setSecurityWarnings([]);
      abrirResultado(await carregarExemplo());
    } catch (err) {
      setErrorMessage('Erro ao carregar exemplo de teste: ' + (err as Error).message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const rotuloPapel = (m: (typeof papeis)['verificador']) =>
    m === 'nenhum' ? 'nenhum' : m === 'copilot' ? 'Copilot' : `${nomeMotor(m).nome}, nível ${ROTULO_NIVEL[nivelDoValor(config.model[m]) ?? 'intermediario'].toLowerCase()}`;
  const descreverPapeis = () =>
    semVerificador ? `só o analista (${rotuloPapel(papeis.analista)})` : papeis.analista === papeis.verificador ? rotuloPapel(papeis.analista) : `analista ${rotuloPapel(papeis.analista)}; verificador ${rotuloPapel(papeis.verificador)}`;
  const nivelDe = (p: Provedor) => config.model[p] || undefined;
  /** Nível de cada etapa do assistente, quando diferente do nível geral. */
  const modelosEtapas = () => Object.fromEntries(Object.entries(config.etapas ?? {}).filter(([, n]) => n).map(([e, n]) => [e, `nivel:${n}`])) as ParametrosAssistente['modelos'];

  // verificador do pedido 3: o motor escolhido para o papel, se for pela API (o Copilot não entra no assistente)
  const verificadorApi: Provedor | null = papeis.verificador !== 'copilot' && papeis.verificador !== 'nenhum' ? papeis.verificador : null;
  const doExame = (r: RegistroDados | null, exame: string): r is ResultadoAssistente => Boolean(r && ehAssistente(r) && r.meta.geradoEm === exame);
  const emLote = (p: Provedor) => p === 'claude' && config.loteClaude;
  const marcarAguardando = (exame: string, etapa: EtapaPedido | null, lote = false) =>
    setAnalysisResult((prev) =>
      doExame(prev, exame) ? (etapa ? { ...prev, aguardando: { etapa, desde: new Date().toISOString(), ...(lote ? { lote } : {}) } } : { ...prev, aguardando: undefined }) : prev,
    );

  /** Grava no exame o número do lote (Claude), para buscar o resultado mesmo que a página feche. */
  const registrarLote = (exame: string, etapa: EtapaPedido, id: string, numeros: string[]) =>
    setAnalysisResult((prev) =>
      doExame(prev, exame) && prev.aguardando?.etapa === etapa ? { ...prev, aguardando: { ...prev.aguardando, lote: true, loteId: id, numeros } } : prev,
    );
  /** Queda de conexão com um lote já criado: o lote segue no fornecedor e o resultado é buscado pela consulta. */
  const continuaNoLote = (e: Error, lote: string | null) => Boolean(lote) && e.name !== 'AbortError' && e.name !== 'ErroServidor';

  /** Aplica o resultado do pedido 3 (direto ou de um lote retomado). */
  const aplicarRequisitos = (exame: string, resp: Parameters<typeof comRequisitos>[1]) => setAnalysisResult((prev) => (doExame(prev, exame) ? comRequisitos(prev, resp) : prev));
  const aplicarVerificacao = (exame: string, resp: { itens: ItemVerificacao[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }) =>
    setAnalysisResult((prev) =>
      doExame(prev, exame)
        ? { ...prev, verificacao: { motor: resp.motor, em: new Date().toISOString(), itens: resp.itens }, aguardando: undefined, log: [...prev.log, ...resp.log].slice(-40) }
        : prev,
    );

  const aplicarRevisao = (exame: string, resp: { itens: ItemRevisaoIa[]; log: LogEtapa[]; motor: { provedor: string; modelo: string } }) =>
    setAnalysisResult((prev) =>
      doExame(prev, exame)
        ? { ...prev, revisao: { motor: resp.motor, em: new Date().toISOString(), ...normalizarRevisao(resp.itens, tarefasDaRevisao(prev)) }, aguardando: undefined, log: [...prev.log, ...resp.log].slice(-40) }
        : prev,
    );

  /**
   * Envio anonimizado de um exame já aberto. Exame feito sem anonimização (lote, registro antigo) passa a ser gravado
   * com marcas a partir daqui.
   */
  const anonimizarExame = async (exame: string, instrucoes: string, avisar: (e: { erro: string }) => void): Promise<EnvioAnonimo | null> => {
    try {
      const e = await prepararEnvio(instrucoes, exame);
      if (!naTela(exame)) return null;
      if (!e) {
        avisar({ erro: CONFERENCIA_CANCELADA });
        return null;
      }
      await salvarMapa(exame, e.mapa, registroRef.current?.id);
      setAnalysisResult((prev) => (doExame(prev, exame) && !prev.anonimizacao ? { ...prev, anonimizacao: { resumo: e.mapa.resumo } } : prev));
      return e;
    } catch (err) {
      if (naTela(exame)) avisar({ erro: 'Falha na anonimização, nada foi enviado: ' + (err as Error).message });
      return null;
    }
  };

  /** Pedido de conferência (verificação ou revisão contrária) sobre as respostas do exame. Devolve se foi até o fim ou se a pessoa o dispensou. */
  const pedirConferencia = async <T extends { log: LogEtapa[] }>(
    etapa: 'verificacao' | 'revisao',
    motor: Provedor,
    r: Pick<ResultadoAssistente, 'meta' | 'instrucoes' | 'dados'>,
    corpo: Required<Pick<ParametrosAssistente, 'questoes' | 'requisitos'>> & Pick<ParametrosAssistente, 'tarefas'>,
    chamar: (p: ParametrosAssistente) => Promise<T>,
    aplicar: (resp: T) => void,
  ): Promise<'feita' | 'dispensada' | 'falhou'> => {
    const exame = r.meta.geradoEm;
    const [nome, definir, ref] = etapa === 'verificacao' ? (['Verificação', setVerEstado, verAbortRef] as const) : (['Revisão contrária', setRevEstado, revAbortRef] as const);
    if (!usaServidor(motor) && !chaves[motor]) {
      definir({ erro: `${nome}: configure a chave do ${nomeMotor(motor).nome} para conferir os demais requisitos.` });
      return 'falhou';
    }
    const controller = new AbortController();
    ref.current = controller;
    definir({ andamento: `${nome}: enviando…` });
    setPedidoAtivo(etapa);
    const anonimo = await anonimizarExame(exame, r.instrucoes ?? '', definir);
    if (!anonimo || controller.signal.aborted) {
      ref.current = null;
      setPedidoAtivo(null);
      return 'dispensada';
    }
    marcarAguardando(exame, etapa, emLote(motor));
    let lote: string | null = null;
    try {
      const resp = await chamar({
        provider: motor,
        model: nivelDe(motor),
        modelos: modelosEtapas(),
        apiKey: chaveDe(motor),
        files,
        instrucoes: r.instrucoes ?? '',
        recursoExtraordinario: recursoExtraordinarioDe(r.dados),
        prompts,
        ...corpo,
        anonimo,
        lote: config.loteClaude,
        signal: controller.signal,
        onStage: (m) => naTela(exame) && definir({ andamento: m }),
        onLote: (id) => {
          lote = id;
          registrarLote(exame, etapa, id, corpo.questoes.map((q) => q.numero));
        },
      });
      await juntarMapa(exame, anonimo.mapa);
      aplicar(resp);
      if (naTela(exame)) definir({});
      return 'feita';
    } catch (err) {
      const e = err as Error;
      if (!naTela(exame)) return 'falhou';
      if (continuaNoLote(e, lote)) {
        definir({});
        return 'dispensada';
      }
      marcarAguardando(exame, null);
      definir({ erro: e.name === 'AbortError' ? `${nome} cancelada.` : e.message });
      return e.name === 'AbortError' ? 'dispensada' : 'falhou';
    } finally {
      ref.current = null;
      setPedidoAtivo(null);
      setUsoVersao((v) => v + 1);
    }
  };

  /** Verificação independente do pedido 3: o verificador confere as respostas do analista (não as correções da pessoa). */
  const rodarVerificacao = async (r: Pick<ResultadoAssistente, 'questoes' | 'meta' | 'documentos' | 'instrucoes' | 'dados'>, reqs: Requisitos[]) => {
    if (!verificadorApi || !reqs.length) return 'feita';
    if (!pecasProntas(r)) {
      setVerEstado({});
      setRevEstado({});
      return 'falhou';
    }
    const nums = new Set(reqs.map((x) => x.numero));
    return pedirConferencia('verificacao', verificadorApi, r, { questoes: r.questoes.filter((q) => nums.has(q.numero)), requisitos: reqs }, apiAssistente.verificacao, (resp) => aplicarVerificacao(r.meta.geradoEm, resp));
  };

  /**
   * Revisão contrária do resultado atual, com as correções da pessoa. É obrigatória antes de sugerir a admissão: sem
   * verificador configurado, quem a faz é o motor do analista, em chamada separada.
   */
  const revisor: Provedor = verificadorApi ?? provider;
  const rodarRevisao = async (r: ResultadoAssistente) => {
    const tarefas = tarefasDaRevisao(r);
    if (!tarefas.length) return;
    if (!pecasProntas(r)) return setRevEstado({});
    const nums = new Set(tarefas.map((t) => t.numero));
    await pedirConferencia(
      'revisao',
      revisor,
      r,
      { questoes: r.questoes.filter((q) => nums.has(q.numero)), requisitos: (r.requisitos ?? []).filter((x) => nums.has(x.numero.trim())), tarefas },
      apiAssistente.revisao,
      (resp) => aplicarRevisao(r.meta.geradoEm, resp),
    );
  };
  /** Depois do pedido 3: verificação e, em seguida, a revisão contrária. Se a pessoa dispensar a primeira, quer ver o resultado. */
  const conferirRespostas = async (r: ResultadoAssistente, reqs: Requisitos[]) => {
    if ((await rodarVerificacao(r, reqs)) !== 'dispensada' && naTela(r.meta.geradoEm)) await rodarRevisao({ ...r, requisitos: reqs });
  };

  /** Pedido 3 (demais requisitos), para as questões sem tema "conforme" (ou todas, se a pessoa discordou da prejudicial). */
  const rodarRequisitos = async (r: ResultadoAssistente) => {
    const exame = r.meta.geradoEm;
    const qs = questoesParaRequisitos(r.questoes, r.decisaoPrejudicial === 'discordo');
    if (!qs.length) return;
    if (!pecasProntas(r)) return setReqEstado({});
    const controller = new AbortController();
    reqAbortRef.current = controller;
    setReqEstado({ andamento: 'Examinando os demais requisitos…' });
    setVerEstado({});
    setRevEstado({});
    setPedidoAtivo('requisitos');
    const anonimo = await anonimizarExame(exame, r.instrucoes ?? '', setReqEstado);
    if (!anonimo || controller.signal.aborted) {
      reqAbortRef.current = null;
      return setPedidoAtivo(null);
    }
    marcarAguardando(exame, 'requisitos', emLote(provider));
    let concluido: Requisitos[] | null = null;
    let lote: string | null = null;
    try {
      const resp = await apiAssistente.requisitos({
        provider,
        model: nivelDe(provider),
        modelos: modelosEtapas(),
        apiKey: chaveDe(provider),
        files,
        instrucoes: r.instrucoes ?? '',
        recursoExtraordinario: recursoExtraordinarioDe(r.dados),
        prompts,
        questoes: qs,
        anonimo,
        lote: config.loteClaude,
        signal: controller.signal,
        onStage: (m) => naTela(exame) && setReqEstado({ andamento: m }),
        onLote: (id) => {
          lote = id;
          registrarLote(exame, 'requisitos', id, qs.map((q) => q.numero));
        },
      });
      await juntarMapa(exame, anonimo.mapa);
      aplicarRequisitos(exame, resp);
      // exame que só agora passou a ser anonimizado
      if (naTela(exame) && !r.anonimizacao) enfileirarPecas(exame, anonimo);
      if (naTela(exame)) setReqEstado({});
      concluido = resp.requisitos;
    } catch (err) {
      const e = err as Error;
      if (!naTela(exame)) return;
      if (continuaNoLote(e, lote)) setReqEstado({});
      else {
        marcarAguardando(exame, null);
        setReqEstado({ erro: e.name === 'AbortError' ? 'Exame cancelado.' : e.message });
      }
    } finally {
      reqAbortRef.current = null;
      setPedidoAtivo(null);
      setUsoVersao((v) => v + 1);
    }
    // a tela segue em espera até o fim da verificação
    if (concluido && naTela(exame)) await conferirRespostas(r, concluido);
  };

  // Lote gravado no exame e nada em curso nesta tela (a página foi fechada, recarregada ou a conexão caiu): consulta o
  // lote no fornecedor agora e a cada minuto, até o resultado chegar ou o lote falhar de vez.
  const estadoDe = { requisitos: [reqEstado, setReqEstado], verificacao: [verEstado, setVerEstado], revisao: [revEstado, setRevEstado] } as const;
  const loteGravado = assist?.aguardando?.loteId ?? null;
  useEffect(() => {
    const ag = assist?.aguardando;
    if (!assist || !ag?.loteId || pedidoAtivo) return;
    const exame = assist.meta.geradoEm;
    const definir = estadoDe[ag.etapa][1];
    const nome = { requisitos: 'Demais requisitos', verificacao: 'Verificação', revisao: 'Revisão contrária' }[ag.etapa];
    let parar = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const aplicar = (r: Extract<ResultadoLote, { pronto: true }>) => {
      if (r.etapa === 'requisitos') {
        aplicarRequisitos(exame, r);
        setReqEstado({});
        // com os arquivos ainda na tela, a verificação segue; sem eles, fica o botão "Verificar agora" desabilitado
        if (pecasProntas(assist)) void conferirRespostas(assist, r.requisitos);
      } else if (r.etapa === 'revisao') {
        aplicarRevisao(exame, r);
        setRevEstado({});
      } else {
        aplicarVerificacao(exame, r);
        setVerEstado({});
        if (pecasProntas(assist)) void rodarRevisao(assist);
      }
      setUsoVersao((v) => v + 1);
    };
    const consultar = async () => {
      try {
        const mapa = assist.anonimizacao ? await lerMapa(exame) : undefined;
        const r = await apiAssistente.lote(ag.loteId!, ag.numeros ?? [], chaveDe('claude'), mapa);
        if (mapa) await salvarMapa(exame, mapa);
        if (parar) return;
        if (r.pronto) return aplicar(r);
        definir({ andamento: `${nome}: aguardando o envio em lote (última consulta às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}; nova consulta a cada minuto).` });
      } catch (err) {
        if (parar) return;
        if (err instanceof ErroLote && err.definitivo) {
          marcarAguardando(exame, null);
          definir({ erro: err.message });
          return;
        }
        definir({ andamento: `${nome}: não foi possível consultar o lote agora (${(err as Error).message}); nova tentativa em 1 minuto.` });
      }
      t = setTimeout(consultar, 60_000);
    };
    definir({ andamento: `${nome}: consultando o envio em lote…` });
    void consultar();
    return () => {
      parar = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loteGravado, pedidoAtivo, registro?.id]);

  // lote por pasta: a fila anda em qualquer tela; o registro aberto na tela fica por conta da própria tela
  const filaLote = useFilaLote({
    usuarioId: usuario?.id,
    chave: () => chaveDe('claude'),
    parametros: () => ({ model: nivelDe('claude'), modelos: modelosEtapas(), prompts }),
    naTela: (id) => registroRef.current?.id === id && Boolean(resultRef.current),
    aoMudarRegistros: () => {
      atualizarLista();
      setUsoVersao((v) => v + 1);
    },
  });
  /** Abre um registro do lote com as peças dele, se ainda estiverem na memória (para discordar da prejudicial ou verificar). */
  const abrirDoLote = async (p: ProcessoNaFila) => {
    if (!p.casoId) return;
    const pecas = filaLote.pecas(p.id) ?? [];
    if (!(await abrirCasoDaLista(p.casoId, 'lote', pecas))) return;
    window.scrollTo({ top: 0 });
  };

  /** Etapa em curso (nesta tela ou no lote gravado): enquanto houver, a tela fica em espera e não mostra resultado parcial. */
  const emProcesso: EtapaPedido | null = !assist
    ? null
    : (pedidoAtivo ?? (assist.aguardando?.loteId ? assist.aguardando.etapa : reqEstado.andamento ? 'requisitos' : verEstado.andamento ? 'verificacao' : revEstado.andamento ? 'revisao' : null));

  /** Cancelar na tela: cancela também o lote no fornecedor (antes de fechar a conexão, para o servidor não o manter). */
  const cancelarEtapa = async (etapa: EtapaPedido) => {
    const ag = assist?.aguardando;
    if (ag?.etapa === etapa && ag.loteId) await apiAssistente.cancelarLote(ag.loteId, chaveDe('claude'));
    const ref = { requisitos: reqAbortRef, verificacao: verAbortRef, revisao: revAbortRef }[etapa];
    if (ref.current) ref.current.abort();
    else {
      // só a consulta do lote estava em curso
      if (assist) marcarAguardando(assist.meta.geradoEm, null);
      estadoDe[etapa][1]({ erro: { requisitos: 'Exame cancelado.', verificacao: 'Verificação cancelada.', revisao: 'Revisão contrária cancelada.' }[etapa] });
    }
  };

  /** Alteração feita pela pessoa: depois de aprovada, a análise volta a "Em análise". */
  const editarAssistente = (n: ResultadoAssistente) => {
    if (!n.aprovacao) return setAnalysisResult(n);
    setAnalysisResult({ ...n, aprovacao: undefined });
    setRegistro((r) => (r ? { ...r, status: 'em_analise', incluirNoBanco: undefined } : r));
  };
  /** Situação do registro. Concluir um exame todo conferido é aprová-lo; sair de "Concluído" retira a aprovação. */
  const mudarStatus = (st: StatusCaso, incluirNoBanco?: boolean) => {
    if (!registro) return;
    setRegistro({ ...registro, status: st, incluirNoBanco });
    if (assist)
      setAnalysisResult({ ...assist, aprovacao: st === 'concluido' && !impedimentoAprovacao(assist) ? { por: usuario?.nome || 'Assessor', em: new Date().toISOString() } : undefined });
  };

  const decidirPrejudicial = (d: 'concordo' | 'discordo') => {
    if (!assist) return;
    const novo: ResultadoAssistente = { ...assist, decisaoPrejudicial: d, minutaEditada: undefined };
    setAnalysisResult(novo);
    if (d === 'discordo' && faltamRequisitos(novo)) rodarRequisitos(novo);
  };

  // --- reprocessar o registro aberto, com novas orientações ---
  const [reproc, setReproc] = useState<{ exame: string; andamento?: string; erro?: string } | null>(null);
  const reprocessar = async (instrucoes: string, tudo: boolean) => {
    if (!assist || pedidoAtivo) return;
    const base = assist;
    const exame = base.meta.geradoEm;
    if (faltando) return setReproc({ exame, erro: `${faltando}.` });
    setReproc(null);
    if (!tudo) {
      // o exame só muda quando a resposta chega (comRequisitos); se falhar, fica como estava
      const novo: ResultadoAssistente = { ...base, instrucoes: instrucoes || undefined };
      setAnalysisResult(novo);
      return rodarRequisitos(novo);
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_CLIENTE_MS);
    setReqEstado({});
    setVerEstado({});
    setRevEstado({});
    setReproc({ exame, andamento: 'Retirando nomes e documentos das peças…' });
    try {
      const anonimo = await prepararEnvio(instrucoes, exame);
      if (!naTela(exame)) return;
      if (!anonimo) return setReproc({ exame, erro: CONFERENCIA_CANCELADA });
      const r = await apiAssistente.inicio({
        provider,
        model: nivelDe(provider),
        modelos: modelosEtapas(),
        apiKey: chaveDe(provider),
        files,
        instrucoes,
        prompts,
        anonimo,
        signal: controller.signal,
        onStage: (m) => naTela(exame) && setReproc({ exame, andamento: m }),
      });
      if (!naTela(exame)) return;
      // os dados do processo não vêm da IA: continuam os da tela, com as correções da pessoa
      const data: ResultadoAssistente = { ...resultadoInicial({ ...r, dados: base.dados }, base.documentos, instrucoes), anonimizacao: { resumo: anonimo.mapa.resumo } };
      await salvarMapa(data.meta.geradoEm, anonimo.mapa, registroRef.current?.id);
      enfileirarPecas(data.meta.geradoEm, anonimo);
      setSecurityWarnings(r.avisosSeguranca ?? []);
      resultRef.current = data;
      setAnalysisResult(data);
      setReproc(null);
      if (passoAtual(data) === 'requisitos') void rodarRequisitos(data);
    } catch (err) {
      const e = err as Error;
      const tempo = e.name === 'TimeoutError' || controller.signal.reason?.name === 'TimeoutError';
      if (naTela(exame)) setReproc({ exame, erro: tempo ? 'O reprocessamento excedeu o tempo limite.' : e.name === 'AbortError' ? 'Reprocessamento cancelado.' : e.message });
    } finally {
      clearTimeout(timeoutId);
      if (abortRef.current === controller) abortRef.current = null;
      setUsoVersao((v) => v + 1);
    }
  };
  const reprocDaTela = assist && reproc?.exame === assist.meta.geradoEm ? reproc : null;

  /** Dados do processo, sem IA: lidos do texto já sem os nomes (que voltam aqui, neste navegador) e completados com os do painel. */
  const dadosDoEnvio = (anonimo: EnvioAnonimo, informados: DadosBasicos) => {
    const pecas = anonimo.files.map((f) => ({ papel: f.role, nome: f.name, texto: f.textPreview ?? '' }));
    return dadosDasPecas([], { ...restaurarResposta(dadosDasPecas(pecas), anonimo), ...informados });
  };

  const handleAnalyze = async () => {
    if (faltando) return setErrorMessage(faltando);
    setErrorMessage(null);
    setIsAnalyzing(true);
    setIniciando('preparo');
    window.scrollTo({ top: 0 });
    setStage('Retirando nomes e documentos das peças…');
    const controller = new AbortController();
    abortRef.current = controller;
    let anonimo: EnvioAnonimo | null = null;
    try {
      anonimo = await prepararEnvio(notes);
      if (controller.signal.aborted) {
        anonimo = null;
        setErrorMessage('Análise cancelada.');
      } else if (!anonimo) setErrorMessage(CONFERENCIA_CANCELADA);
    } catch (err) {
      setErrorMessage('Falha na anonimização, nada foi enviado: ' + (err as Error).message);
    }
    if (!anonimo) {
      abortRef.current = null;
      setIsAnalyzing(false);
      setIniciando(null);
      return setStage('');
    }
    setIniciando('inicio');
    const timeoutId = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_CLIENTE_MS);
    try {
      setErrorMessage(null);
      setSecurityWarnings([]);
      setReqEstado({});
      setStage('Enviando os documentos…');
      setVerEstado({});
      setRevEstado({});
      const r = await apiAssistente.inicio({
        provider,
        model: nivelDe(provider),
        modelos: modelosEtapas(),
        apiKey: chaveDe(provider),
        files,
        instrucoes: notes,
        recursoExtraordinario: recursoExtraordinarioDe(basicos),
        prompts,
        anonimo,
        signal: controller.signal,
        onStage: setStage,
      });
      const data = {
        ...resultadoInicial(
          { ...r, dados: dadosDoEnvio(anonimo, basicos) },
          files.map((f) => ({ nome: f.name.slice(0, 300), tipo: f.role, ...(f.paginas ? { paginas: f.paginas } : {}) })),
          notes,
        ),
        anonimizacao: { resumo: anonimo.mapa.resumo },
      };
      await salvarMapa(data.meta.geradoEm, anonimo.mapa);
      enfileirarPecas(data.meta.geradoEm, anonimo);
      setSecurityWarnings(r.avisosSeguranca ?? []);
      abrirResultado(data);
      criarRegistro(data);
      if (passoAtual(data) === 'requisitos') rodarRequisitos(data);
    } catch (err) {
      const e = err as Error;
      if (e.name === 'TimeoutError' || controller.signal.reason?.name === 'TimeoutError') setErrorMessage('A análise excedeu o tempo limite. Envie menos peças ou arquivos menores.');
      else if (e.name === 'AbortError') setErrorMessage('Análise cancelada.');
      else setErrorMessage('Falha no processamento: ' + e.message);
    } finally {
      clearTimeout(timeoutId);
      abortRef.current = null;
      setIsAnalyzing(false);
      setStage('');
      setIniciando(null);
    }
  };

  // --- exames com o Copilot (fila na pasta do OneDrive) --------------------------------------------
  const processandoRef = useRef(false);
  const chaveRef = useRef(chaveDe);
  chaveRef.current = chaveDe;

  useEffect(() => {
    listarExames().then(setExames);
    pastaSalva().then(setPastaCopilot);
  }, []);

  const guardarExame = async (e: ExameCopilot) => {
    await salvarExame(e).catch(() => {});
    setExames((l) => (l.some((x) => x.id === e.id) ? l.map((x) => (x.id === e.id ? e : x)) : [...l, e]));
  };

  const processarFila = useCallback(async () => {
    if (processandoRef.current) return;
    processandoRef.current = true;
    try {
      const pasta = pastaCopilot;
      setSemPermissao(Boolean(pasta) && !(await pasta!.permitido().catch(() => false)));
      for (const e of await listarExames()) {
        if (e.etapa === 'pronto' || e.etapa === 'erro') continue;
        try {
          await avancarTudo(e, { pasta, chave: (p) => chaveRef.current(p), onStage: () => {} }, guardarExame);
        } catch (err) {
          if (err instanceof SemAcessoPasta) {
            setSemPermissao(true);
            await guardarExame({ ...e, mensagem: err.message });
          } else await guardarExame({ ...e, etapa: 'erro', mensagem: `Falha: ${(err as Error).message}` });
        }
      }
    } finally {
      processandoRef.current = false;
    }
  }, [pastaCopilot]);

  const haPendentes = exames.some((e) => e.etapa !== 'pronto' && e.etapa !== 'erro');
  useEffect(() => {
    if (!haPendentes || !usuario) return;
    processarFila();
    const t = setInterval(processarFila, 20_000);
    return () => clearInterval(t);
  }, [haPendentes, usuario, processarFila]);

  const enfileirarCopilot = async () => {
    try {
      setIsAnalyzing(true);
      setErrorMessage(null);
      setStage('Preparando o pedido…');
      const pedido = await montarPedido({ provider, model: nivelDe(provider), files, appealType: 'auto', notes, instrucoes, lote: config.loteClaude, prazo: ENTRADAS_VAZIAS });
      const principal = files.find((f) => f.role === 'recurso_especial' || f.role === 'recurso_extraordinario') ?? files[0];
      const e: ExameCopilot = {
        id: novoId(),
        titulo: principal?.name ?? 'Exame',
        criadoEm: new Date().toISOString(),
        inicio: Date.now(),
        pedido,
        papeis: { ...papeis },
        modelos: {
          analista: papeis.analista !== 'copilot' ? nivelDe(papeis.analista) : undefined,
          verificador: papeis.verificador !== 'copilot' && papeis.verificador !== 'nenhum' ? nivelDe(papeis.verificador) : undefined,
        },
        etapa: 'analista',
        tentativa: 0,
        custos: [],
        motores: {},
        mensagem: 'Na fila.',
      };
      await guardarExame(e);
      setFiles([]);
      setNotes('');
      processarFila();
    } catch (err) {
      setErrorMessage('Não foi possível enfileirar o exame: ' + (err as Error).message);
    } finally {
      setIsAnalyzing(false);
      setStage('');
    }
  };

  const permitirPasta = async () => {
    const h = pastaCopilot ?? (await pastaSalva());
    if (h && (await h.permitido(true).catch(() => false))) {
      setPastaCopilot(h);
      setSemPermissao(false);
      setTimeout(processarFila, 0);
    }
  };

  const abrirExame = async (e: ExameCopilot) => {
    if (!e.resultado) return;
    setSecurityWarnings((e.avisos ?? []) as AlertaInjecao[]);
    abrirResultado(e.resultado as RegistroDados);
    criarRegistro(e.resultado as RegistroDados);
    await removerExame(e.id).catch(() => {});
    setExames((l) => l.filter((x) => x.id !== e.id));
  };
  const repetirExame = (e: ExameCopilot) => {
    const etapa = !e.analise ? 'analista' : e.verificacao === undefined ? 'verificador' : 'consolidacao';
    guardarExame({ ...e, etapa, aguardando: undefined, tamanhoVisto: undefined, tentativa: 0, mensagem: 'Na fila.' }).then(() => processarFila());
  };
  const removerDaFila = async (e: ExameCopilot) => {
    if (pastaCopilot && (await pastaCopilot.permitido().catch(() => false))) await pastaCopilot.limpar(e.id).catch(() => {});
    await removerExame(e.id).catch(() => {});
    setExames((l) => l.filter((x) => x.id !== e.id));
  };

  const updateResult = (fn: (r: AdmissibilityAnalysisResult) => AdmissibilityAnalysisResult) =>
    setAnalysisResult((prev) => (prev && !ehAgente(prev) && !ehAssistente(prev) ? fn(prev) : prev));
  const updateAgente = (fn: (r: ResultadoAgente) => ResultadoAgente) => setAnalysisResult((prev) => (prev && ehAgente(prev) ? fn(prev) : prev));

  const atualizarPrazo = (e: EntradasPrazo) =>
    updateResult((r) => ({ ...r, entradasPrazo: e, verificacoes: verificarPrazos(r, e) }));

  const mapItem = (sectionCode: string, itemId: string, patch: Partial<{ status: ChecklistStatus; observacaoAssessor: string }>) =>
    updateResult((r) => ({
      ...r,
      checklistSecoes: r.checklistSecoes.map((sec) =>
        sec.secaoCodigo !== sectionCode ? sec : { ...sec, itens: sec.itens.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) },
      ),
    }));

  const handleReset = () => {
    largarPedidos();
    resultRef.current = null;
    setAnalysisResult(null);
    setFiles([]);
    setNotes('');
    setErrorMessage(null);
    setSecurityWarnings([]);
    setRegistro(null);
    setOrigemRegistro('inicio');
    pecasGuardadasRef.current = '';
    setPecasDoServidor('');
    setPecasNaoGuardadas(false);
    setDuplicado(null);
    setAcessoAberto(false);
    setSalvamento({ estado: 'novo' });
    baselineRef.current = '';
    atualizarLista();
  };

  /** Volta à tela de onde o registro foi aberto (lista, lote ou banco de decisões), depois de gravar as alterações. */
  const voltarDoRegistro = async () => {
    const dados = resultRef.current;
    const aberto = registroRef.current?.id;
    const porGravar = () => JSON.stringify(resultRef.current) !== baselineRef.current || registroRef.current?.status !== statusGravadoRef.current;
    if ((pedidoAtivo || reprocDaTela?.andamento) && !assist?.aguardando?.loteId && !window.confirm('Há um pedido à IA em andamento, que será cancelado. Voltar assim mesmo?')) return;
    if (dados && dados.meta?.provedor !== 'exemplo') {
      if (aberto && salvamentoRef.current.estado !== 'conflito') {
        for (let i = 0; i < 50 && salvandoRef.current; i++) await new Promise((ok) => setTimeout(ok, 200));
        if (porGravar()) await gravar();
      }
      // trocou de tela enquanto gravava
      if (registroRef.current?.id !== aberto) return;
      if ((!aberto || porGravar()) && !window.confirm('Há alterações que não foram gravadas e serão perdidas. Voltar assim mesmo?')) return;
    }
    const origem = origemRegistro;
    handleReset();
    if (origem === 'lote') setLoteAberto(true);
    if (origem === 'banco') setBancoAberto(true);
    window.scrollTo({ top: 0 });
  };
  /** Fecha a pesquisa ou o banco de decisões: volta ao lote, se foi de lá que a pessoa saiu. */
  const fecharTela = () => {
    setConsultaAberta(false);
    setBancoAberto(false);
    if (saiuDoLote) setLoteAberto(true);
  };

  const alterarNumero = (n: string) => {
    if (!analysisResult) return;
    const novo = comNumero(analysisResult, n);
    setAnalysisResult(novo);
    if (!registro && novo.meta?.provedor !== 'exemplo') criarRegistro(novo);
  };

  const carregarDaNuvem = async () => {
    if (!registro) return;
    try {
      adotarCaso(await nuvem.casos.obter(registro.id), false);
    } catch (e) {
      tratarErroGravacao(e);
    }
  };

  const restaurarVersao = async (v: number) => {
    if (!registro) return;
    try {
      const dados = await nuvem.casos.versao(registro.id, v);
      setAnalysisResult(dados); // vira edição local; o autosave grava como nova versão
      setHistAberto(false);
    } catch (e) {
      tratarErroGravacao(e);
    }
  };

  const abrirCasoDaLista = async (id: string, origem: 'inicio' | 'banco' | 'lote' = 'inicio', pecas: UploadedFileItem[] = []) => {
    try {
      const c = await nuvem.casos.obter(id);
      // as peças na tela são de outro exame, ainda que com os mesmos nomes de arquivo: valem só as deste registro
      const daqui = pecas.length ? pecas : usuario ? await lerPecasGuardadas(usuario.id, id) : [];
      setPecasDoServidor('');
      const doCaso = daqui.length ? daqui : await buscarPecasNoServidor(id, c.dados);
      adotarCaso(c);
      setOrigemRegistro(origem);
      pecasGuardadasRef.current = doCaso.length && !pecas.length ? id : '';
      setPecasNaoGuardadas(false);
      setFiles(doCaso);
      setNotes('');
      setSecurityWarnings(doCaso.flatMap((f) => (f.textPreview ? detectarInjecao(f.textPreview, f.name) : [])));
      return true;
    } catch (e) {
      sessaoExpirada(e);
      setErrorMessage('Não foi possível abrir o registro: ' + (e as Error).message);
    }
  };

  const excluirCaso = async (c: CasoResumo) => {
    if (!window.confirm(`Excluir definitivamente o registro ${c.numeroProcesso}, com todo o histórico?`)) return;
    try {
      await nuvem.casos.excluir(c.id);
      if (usuario) void apagarPecas(usuario.id, c.id).catch(() => {});
      void apagarMapasDoCaso(c.id);
      if (registro?.id === c.id) handleReset();
      atualizarLista();
    } catch (e) {
      sessaoExpirada(e);
      setErrorMessage('Não foi possível excluir: ' + (e as Error).message);
    }
  };

  const sair = async () => {
    try {
      await nuvem.logout();
    } catch (e) {
      // sessão já encerrada é saída feita; qualquer outra falha deixa a sessão aberta no servidor
      if (!(e instanceof ErroApi && e.status === 401)) return setErrorMessage('Não foi possível sair: a sessão continua aberta. Tente de novo.');
    }
    guardarChavesNaExtensao(null);
    if (!config.lembrarChaves) setChaves({});
    handleReset();
    setUsuario(null);
  };

  const alertasPrecedentes = useMemo(
    () =>
      (v1?.precedentes ?? []).filter(
        (c) => ['inexistente', 'cancelada_ou_superada'].includes(c.verificacao.status) && c.conferencia.situacao === 'pendente',
      ).length,
    [v1?.precedentes],
  );

  const avisosSob = useMemo(() => (v1 ? avisosSobrestamento(v1) : []), [v1]);

  const abas: Array<{ id: Aba; rotulo: string; contagem?: number; alerta?: boolean }> = [
    { id: 'dashboard', rotulo: 'Diagnóstico' },
    { id: 'checklist', rotulo: 'Requisitos', contagem: avisosSob.length || undefined, alerta: avisosSob.length > 0 },
    { id: 'precedentes', rotulo: 'Precedentes', contagem: alertasPrecedentes || undefined, alerta: alertasPrecedentes > 0 },
  ];

  const botaoVoltar = (
    <button type="button" onClick={() => void voltarDoRegistro()} className="-ml-1 mb-4 inline-flex items-center gap-1.5 rounded px-1 text-[13px] text-tinta-3 hover:text-tinta">
      <ArrowLeft className="size-3.5" /> {origemRegistro === 'lote' ? 'Voltar ao lote' : origemRegistro === 'banco' ? 'Voltar às decisões' : 'Voltar'}
    </button>
  );

  if (autenticando) return <div className="min-h-screen" aria-busy="true" />;
  // outra conta neste navegador: apaga o que era da anterior e recomeça com a memória vazia
  const entrar = async (u: UsuarioNuvem) => {
    if (await trocarDono(u.id)) return window.location.reload();
    setUsuario(u);
  };
  if (!usuario) return <LoginView onLogin={(u) => void entrar(u)} />;

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        onOpenGuide={() => setIsGuideOpen(true)}
        onOpenConsulta={() => {
          setSaiuDoLote((v) => Boolean(loteAberto) || (v && bancoAberto));
          setBancoAberto(false);
          setConsultaAberta(true);
          setLoteAberto((v) => v && false);
        }}
        onOpenBanco={
          usuario
            ? () => {
                setSaiuDoLote((v) => Boolean(loteAberto) || (v && consultaAberta));
                setConsultaAberta(false);
                setLoteAberto((v) => v && false);
                setBancoAberto(true);
                window.scrollTo({ top: 0 });
              }
            : undefined
        }
        onOpenConfig={() => setConfigAberta(true)}
        usoChaveGeral={usoGeral}
        onHome={() => {
          setConsultaAberta(false);
          setLoteAberto((v) => v && false);
          setBancoAberto(false);
        }}
        usuarioNome={usuario?.nome}
        onConta={() => setContaAberta(true)}
        onLogout={sair}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-10 sm:px-8">
        {errorMessage && (
          <div ref={alertaRef} role="alert" className="mb-8 flex scroll-mt-4 items-start justify-between gap-4 border-l-2 border-obice bg-folha py-3 pl-4 pr-2 text-sm text-tinta">
            <span>{errorMessage}</span>
            <button type="button" onClick={() => setErrorMessage(null)} aria-label="Dispensar mensagem" className="rounded p-0.5 text-tinta-3 hover:text-tinta">
              <X className="size-4" />
            </button>
          </div>
        )}

        {!consultaAberta && !bancoAberto && !loteAberto && analysisResult && <AlertasSeguranca doSistema={assist?.dados.alertaDescricao.trim() ? [] : securityWarnings} daIA={v1?.alertasManipulacao} />}

        <Suspense fallback={<Carregando />}>
        {loteAberto !== null && (
          <div hidden={!loteAberto}>
            <LoteView
              onClose={() => setLoteAberto(false)}
              fila={filaLote}
              onAbrir={(p) => void abrirDoLote(p)}
              semChave={!usaServidor('claude') && !chaves.claude}
              onConfigurar={() => setConfigAberta(true)}
              modelos={{ triagem: modeloDe('claude', config.etapas?.triagem), requisitos: modeloDe('claude', config.etapas?.requisitos), revisao: modeloDe('claude', config.etapas?.revisao) }}
            />
          </div>
        )}
        {loteAberto ? null : bancoAberto ? (
          <BancoDecisoesView usuario={usuario ? { id: usuario.id, papel: usuario.papel } : null} onAbrirCaso={(id) => abrirCasoDaLista(id, 'banco')} onClose={fecharTela} />
        ) : consultaAberta ? (
          <PesquisaView baseCustom={baseCustom} onBaseChange={handleBaseChange} onClose={fecharTela} />
        ) : iniciando ? (
          <ProcessandoExame
            dados={null}
            numero={basicos.autos}
            etapa={iniciando}
            andamento={stage}
            verificador={verificadorApi ? nomeMotor(verificadorApi).nome : null}
            onCancelar={() => {
              abortRef.current?.abort();
              setStage('Cancelando…');
            }}
            onNovoExame={handleReset}
          />
        ) : !analysisResult ? (
          <>
          {avisosBases.length > 0 && (
            <p className="mb-6 border-l-2 border-atencao-barra bg-atencao-fundo px-3.5 py-2 text-[13px] text-tinta-2">
              {avisosBases.join(' ')}{' '}
              {usuario.papel === 'admin' ? (
                <button type="button" onClick={() => setConfigAberta(true)} className="font-medium text-toga underline-offset-2 hover:underline">
                  Atualizar em Configurações, Bases do STJ
                </button>
              ) : (
                'Avise o administrador.'
              )}
            </p>
          )}
          <FilaCopilotView exames={exames} semPermissao={semPermissao} onPermitir={permitirPasta} onAbrir={abrirExame} onRepetir={repetirExame} onRemover={removerDaFila} />
          <DocumentUploadSection
            files={files}
            onAddFile={handleAddFile}
            onRemoveFile={handleRemoveFile}
            onUpdateRole={handleUpdateRole}
            onUpdateFile={handleUpdateFile}
            notes={notes}
            setNotes={setNotes}
            onAnalyze={handleAnalyze}
            isAnalyzing={isAnalyzing}
            onLoadSample={handleLoadSample}
            onError={setErrorMessage}
            stageMessage={stage}
            onCancel={() => abortRef.current?.abort()}
            canAnalyze={!faltando}
            basicos={basicos}
            basicosLidos={basicosLidos}
            onBasico={(c, v) => setBasicosCorrigidos((d) => ({ ...d, [c]: v }))}
            pendencias={pendencias}
            motor={{ nome: descreverPapeis(), pronto: temChave && (!usaCopilot || Boolean(pastaCopilot)), pesquisa: papeis.analista === 'claude' || papeis.analista === 'copilot', estimativa: textoEstimativa }}
            onConfigurar={() => setConfigAberta(true)}
            onPrompts={() => setPromptsAberto(true)}
            loteEmCurso={filaLote.estado().processos.length}
            onLote={!LOTE_POR_PASTA && !filaLote.estado().processos.length ? undefined : () => {
              setErrorMessage(null);
              setLoteAberto(true);
              window.scrollTo({ top: 0 });
            }}
            promptsAlterados={Object.keys(prompts).length}
          >
            <ListaAnalises
              casos={casos}
              admin={Boolean(ehAdmin)}
              usuarioId={usuario.id}
              usuarios={usuariosLista}
              filtroUsuario={filtroUsuario}
              onFiltroUsuario={(id) => {
                setFiltroUsuario(id);
                setLimiteCasos(200);
              }}
              busca={buscaCasos}
              onBusca={(b) => {
                setBuscaCasos(b);
                setLimiteCasos(200);
              }}
              onAbrir={(id) => void abrirCasoDaLista(id)}
              onExcluir={excluirCaso}
              podeExcluir={(c) => ehAdmin || c.criadoPor.id === usuario.id}
              onMais={temMaisCasos ? () => setLimiteCasos((n) => n + 300) : undefined}
              onRelatorio={() => setRelatorioAberto(true)}
            />
          </DocumentUploadSection>
          </>
        ) : assist && reprocDaTela?.andamento ? (
          <>
            {botaoVoltar}
            <ProcessandoExame
              dados={assist}
              etapa="inicio"
              andamento={reprocDaTela.andamento}
              verificador={verificadorApi ? nomeMotor(verificadorApi).nome : null}
              onCancelar={() => abortRef.current?.abort()}
              onNovoExame={handleReset}
            />
          </>
        ) : assist && emProcesso ? (
          <>
          {botaoVoltar}
          <ProcessandoExame
            dados={assist}
            etapa={emProcesso}
            andamento={estadoDe[emProcesso][0].andamento}
            verificador={verificadorApi ? nomeMotor(verificadorApi).nome : null}
            onCancelar={() => void cancelarEtapa(emProcesso)}
            onNovoExame={handleReset}
          />
          </>
        ) : (
          <div>
            {botaoVoltar}
            <CasoCabecalho
              dados={analysisResult}
              estado={analysisResult.meta?.provedor === 'exemplo' ? 'exemplo' : salvamento.estado}
              onNumero={alterarNumero}
              versao={registro?.versao}
              atualizadoPor={registro?.atualizadoPor}
              atualizadoEm={registro?.atualizadoEm}
              status={registro?.status ?? 'em_analise'}
              onStatus={mudarStatus}
              casoId={registro?.id}
              mensagem={salvamento.mensagem}
              onRetry={() => (registro ? gravar() : criarRegistro(analysisResult))}
              onHistorico={() => setHistAberto(true)}
              recurso={registro?.recurso}
              restrito={registro?.acesso?.restrito}
              onAcesso={registro && (usuario.papel === 'admin' || registro.criadoPorId === usuario.id) ? () => setAcessoAberto(true) : undefined}
              conflito={salvamento.conflito}
              onCarregarNuvem={carregarDaNuvem}
              onSobrescrever={() => gravar(salvamento.conflito?.versao)}
            />

            {assist && nomesAusentes && (
              <Nota tom="atencao" className="my-4">
                <strong className="font-semibold text-tinta">Os nomes das partes não estão neste navegador.</strong> Eles ficam guardados só onde o exame foi feito. Use “Ver peças” para escolher os mesmos arquivos e refazê-los, ou preencha os campos Recorrente e Recorrido.
              </Nota>
            )}
            {assist?.anonimizacao && !nomesAusentes && mapasNaoGuardados() && (
              <Nota tom="atencao" className="my-4">
                Este navegador não conseguiu guardar os nomes retirados do envio. Se a página for fechada, o registro mostrará as marcas: exporte a minuta antes de sair.
              </Nota>
            )}
            {assist ? (
              <AssistenteView
                dados={assist}
                usuarioNome={usuario?.nome}
                onChange={editarAssistente}
                onPrejudicial={decidirPrejudicial}
                requisitos={reqEstado}
                onRepetirRequisitos={() => rodarRequisitos(assist)}
                verificacao={verEstado}
                verificador={verificadorApi ? nomeMotor(verificadorApi).nome : null}
                revisao={revEstado}
                revisor={nomeMotor(revisor).nome}
                onRevisar={() => void rodarRevisao(assist)}
                onVerificar={() => rodarVerificacao(assist, assist.ia.requisitos ?? assist.requisitos ?? [])}
                semArquivos={!pecasProntas(assist)}
                pecas={assist.meta?.provedor === 'exemplo' ? undefined : { files: pecasDoExame(assist) ? files : null, naoGuardadas: pecasNaoGuardadas, doServidor: pecasDoServidor || undefined, semNomes: nomesAusentes, onEscolher: escolherPecas, onApagar: apagarPecasDaqui }}
                onWord={(t) => baixarTextoWord(t, numeroDe(assist))}
                onNovoExame={handleReset}
                onCasoAvaliacao={assist.meta?.provedor === 'exemplo' ? undefined : guardarCasoAvaliacao}
                reprocessar={
                  assist.meta?.provedor === 'exemplo'
                    ? undefined
                    : { erro: reprocDaTela?.erro, impedimento: registro?.status === 'concluido' ? 'O exame está concluído. Reabra-o para reprocessar.' : undefined, onReprocessar: (t, tudo) => void reprocessar(t, tudo) }
                }
                aprovacao={
                  assist.meta?.provedor === 'exemplo'
                    ? undefined
                    : {
                        registro: registro ? { id: registro.id, versao: registro.versao, status: registro.status, restrito: registro.acesso?.restrito } : null,
                        onAprovar: (incluir) => mudarStatus('concluido', incluir),
                        onReabrir: () => mudarStatus('em_analise'),
                      }
                }
              />
            ) : agente ? (
              <ResultadoAgenteView
                dados={agente}
                usuarioNome={usuario?.nome}
                onResolucoes={(res) => updateAgente((r) => ({ ...r, resolucoes: res, consolidacao: consolidar(r.analise, r.checagens, r.verificacao, res, { semVerificador: r.semVerificador }) }))}
                onMinuta={(t) => updateAgente((r) => ({ ...r, minutaEditada: t }))}
                onExportarPdf={() => setIsPdfModalOpen(true)}
                onWord={() => baixarTextoWord(semMarcadores(agente.minutaEditada ?? agente.consolidacao.minuta), numeroDe(agente), agente.analise.minuta.ementa)}
                onNovoExame={handleReset}
              />
            ) : (
              <>
            <div className="sticky top-0 z-30 -mx-4 mb-8 mt-4 border-b border-linha bg-papel/95 px-4 backdrop-blur-sm sm:-mx-8 sm:px-8">
              <div className="flex items-center justify-between gap-4">
                <Abas rotulo="Seções da análise" itens={abas} ativa={activeTab} onChange={setActiveTab} />
                <div className="flex shrink-0 items-center gap-1">
                  <Botao tamanho="sm" variante="discreto" onClick={() => setIsPdfModalOpen(true)}>
                    <Download className="size-4" />
                    <span className="hidden sm:inline">Exportar</span>
                  </Botao>
                  <Botao tamanho="sm" variante="discreto" onClick={handleReset} title="Começar outro exame (este fica gravado nos registros)">
                    <Plus className="size-4" />
                    <span className="hidden sm:inline">Novo exame</span>
                  </Botao>
                </div>
              </div>
            </div>

            <div role="tabpanel">
              {activeTab === 'dashboard' && (
                <DashboardOverview
                  data={v1!}
                  onChangePrazo={atualizarPrazo}
                  onNavigateToChecklist={() => setActiveTab('checklist')}
                  onNavigateToSobrestamento={() => setActiveTab('checklist')}
                  onChangePreparo={(preparo) => updateResult((r) => ({ ...r, preparo }))}
                  onChangeMinuta={(m: MinutaDecisao1VP) => updateResult((r) => ({ ...r, minutaDecisao1VP: m }))}
                  onDownloadPDF={() => setIsPdfModalOpen(true)}
                  onDownloadWord={() => baixarMinutaWord(v1!.minutaDecisao1VP, v1!.processo.numero)}
                />
              )}


              {activeTab === 'checklist' && (
                <ChecklistView
                  preliminar={
                    <SobrestamentoView
                      valor={obterSobrestamento(v1!)}
                      avisos={avisosSob}
                      usuarioNome={usuario?.nome}
                      onChange={(sob) => updateResult((r) => ({ ...r, sobrestamento: sob }))}
                    />
                  }
                  sections={v1!.checklistSecoes}
                  onUpdateItemStatus={(sec, id, status) => mapItem(sec, id, { status })}
                  onUpdateItemNote={(sec, id, note) => mapItem(sec, id, { observacaoAssessor: note })}
                />
              )}

              {activeTab === 'precedentes' && (
                <PrecedentsView
                  citacoes={v1!.precedentes ?? []}
                  baseCustom={baseCustom}
                  onChange={(c) => updateResult((r) => ({ ...r, precedentes: c }))}
                  onReverificar={reverificar}
                  onBaseChange={handleBaseChange}
                />
              )}
            </div>
              </>
            )}
          </div>
        )}
        </Suspense>
      </main>

      {configAberta && (
        <ConfiguracoesModal
          onClose={() => setConfigAberta(false)}
          onEsquecerChaves={() => {
            apagarDadosLocais();
            guardarChavesNaExtensao(null);
            setChaves({});
            // a configuração do motor continua (ela fica também na conta); só as chaves são esquecidas
            setConfig((c) => ({ ...c, lembrarChaves: false }));
          }}
          motor={
            <>
              <PapeisMotor config={config} onConfig={setConfig} onPasta={setPastaCopilot} />
              {provedoresApi.length > 0 && (
                <EngineSettings
                  config={config}
                  onConfig={setConfig}
                  chaves={chaves}
                  onChaves={setChaves}
                  servidor={servidor}
                  admin={usuario?.papel === 'admin'}
                  papeis={provedoresApi.map((x) => ({ provedor: x, papel: papeis.analista === x && papeis.verificador === x ? 'analista e verificador' : papeis.analista === x ? 'analista' : 'verificador' }))}
                />
              )}
            </>
          }
          instrucoes={instrucoes}
          instrucoesPadrao={instrucoesPadrao}
          onInstrucoes={setInstrucoes}
          admin={usuario?.papel === 'admin'}
          onPoliticaAlterada={() => buscarConfig().then(setServidor)}
        />
      )}

      <Suspense fallback={null}>
      {relatorioAberto && (
        <RelatorioDivergenciasModal
          onClose={() => setRelatorioAberto(false)}
          onAvaliar={() => {
            setRelatorioAberto(false);
            setAvaliacaoAberta(true);
          }}
          onAbrirCaso={(id) => {
            setRelatorioAberto(false);
            abrirCasoDaLista(id);
          }}
        />
      )}
      {avaliacaoAberta && (
        <AvaliacaoModal
          onClose={() => {
            setAvaliacaoAberta(false);
            setUsoVersao((v) => v + 1);
          }}
          impedimento={analistaCopilot ? 'Escolha Claude, Gemini ou GPT como motor do analista nas configurações.' : semChaveAnalista ? `Configure a chave de API do ${nomeMotor(provider).nome}.` : ''}
          descricao={`${nomeMotor(provider).nome}, ${Object.keys(prompts).length ? 'prompts editados' : 'prompts padrão'}`}
          modeloEstimativa={modeloDe(provider)}
          parametros={{ provider, model: nivelDe(provider), modelos: modelosEtapas(), apiKey: chaveDe(provider), prompts, lote: config.loteClaude }}
        />
      )}
      {promptsAberto && (
        <PromptsModal
          valor={prompts}
          onClose={() => setPromptsAberto(false)}
          onSalvar={(p) => {
            setPrompts(p);
            salvarPrompts(p);
          }}
        />
      )}
      {contaAberta && <ContaModal usuario={usuario} onClose={() => setContaAberta(false)} />}
      {conferencia && (
        <PreviaAnonimizacao
          files={conferencia.files}
          notes={conferencia.notes}
          onClose={() => conferencia.concluir(null)}
          onEnviar={(escolhas) => conferencia.concluir(montarEnvio(conferencia.files, conferencia.notes, escolhas, conferencia.antes).envio)}
          escolhasIniciais={conferencia.antes?.escolhas}
        />
      )}
      {duplicado && <DuplicadoModal existente={duplicado.existente} restritoDe={duplicado.restritoDe} onEscolha={resolverDuplicado} onClose={() => setDuplicado(null)} />}
      {acessoAberto && registro && (
        <AcessoModal
          casoId={registro.id}
          autorId={registro.criadoPorId}
          acesso={registro.acesso}
          onSalvo={(acesso) => {
            setRegistro((x) => (x ? { ...x, acesso } : x));
            atualizarLista();
          }}
          onClose={() => setAcessoAberto(false)}
        />
      )}
      {histAberto && registro && <HistoricoModal casoId={registro.id} versaoAtual={registro.versao} onClose={() => setHistAberto(false)} onRestaurar={restaurarVersao} />}
      {isGuideOpen && <TechnicalGuideModal isOpen onClose={() => setIsGuideOpen(false)} />}
      {analysisResult && isPdfModalOpen && <PDFExportModal isOpen onClose={() => setIsPdfModalOpen(false)} data={analysisResult} responsavel={usuario?.nome} />}
      </Suspense>

      <footer className="border-t-[3px] border-ouro bg-toga-escuro text-[13px] text-[#D3E2E6]">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-4 sm:px-8">
          <span>Tribunal de Justiça do Estado do Paraná, 1ª Vice-Presidência</span>
          <span>Rascunho gerado com IA: confira os autos antes de usar.</span>
        </div>
      </footer>
    </div>
  );
}
