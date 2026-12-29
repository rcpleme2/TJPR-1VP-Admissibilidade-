/**
 * Fila do lote por pasta: envia cada processo ao Claude em lote, consulta os resultados e grava os registros.
 *   inicio (triagem) → registro criado → requisitos → registro atualizado
 * A lista fica gravada neste navegador (só número, nomes dos arquivos e andamento). As peças ficam só na memória da
 * página: se ela for recarregada, os envios que faltam esperam a pessoa escolher a pasta de novo.
 */
import { comRequisitos, ehAssistente, passoAtual, questoesParaRequisitos, resultadoInicial, type ResultadoAssistente } from '../../shared/assistente';
import { dadosDasPecas, extrairDadosBasicos } from '../../shared/dadosBasicos';
import { comNumero, soDigitos, validarCNJ, type Caso, type RegistroDados } from '../../shared/registro';
import { numerosCnj } from '../../shared/lotePasta';
import type { UploadedFileItem } from '../types/admissibility';
import type { RespostaPasta, SituacaoPasta } from './api';

export interface ProcessoNaFila {
  id: string;
  numero: string;
  /** Nome da pasta (ou o que identifica o processo na lista). */
  nome: string;
  /** Grupo do processo na pasta lida, para reconhecê-lo se a pasta for escolhida de novo. */
  chave: string;
  documentos: ResultadoAssistente['documentos'];
  restrito: boolean;
  etapa: 'inicio' | 'requisitos';
  /** enviar: falta o envio da etapa; aguardando: lote no fornecedor; decidir: há questão prejudicial; gravar: falta um número válido. */
  situacao: 'enviar' | 'aguardando' | 'decidir' | 'gravar' | 'pronto' | 'erro';
  loteId?: string;
  numeros?: string[];
  casoId?: string;
  mensagem?: string;
  em: string;
}
export interface EstadoFila {
  processos: ProcessoNaFila[];
  /** Envios parados (limite, chave, conexão), com o motivo; a pessoa retoma. */
  pausa?: string;
}

export interface ServicosFila {
  enviar: (etapa: 'inicio' | 'requisitos', files: UploadedFileItem[], questoes?: ResultadoAssistente['questoes']) => Promise<RespostaPasta>;
  consultar: (lotes: Array<{ lote: string; numeros: string[] }>) => Promise<SituacaoPasta[]>;
  cancelar: (lote: string) => Promise<void>;
  criarCaso: (dados: RegistroDados, restrito: boolean) => Promise<Caso>;
  obterCaso: (id: string) => Promise<Caso>;
  atualizarCaso: (id: string, versao: number, dados: RegistroDados) => Promise<Caso>;
  /** Guarda as peças do registro neste navegador, para a conferência. */
  guardarPecas: (casoId: string, files: UploadedFileItem[]) => void;
  /** O registro está aberto na tela? (a tela cuida dele; a fila espera) */
  naTela: (casoId: string) => boolean;
  aoMudarRegistros: () => void;
  ler: () => string | null;
  gravar: (v: string) => void;
}

const CONSULTA_MS = 60_000;
const POR_CONSULTA = 20;
export const emCurso = (p: ProcessoNaFila) => p.situacao === 'enviar' || p.situacao === 'aguardando';

/** Erro que é só deste processo; limite e chave param a fila inteira. */
const soDoProcesso = (e: unknown) => {
  const x = e as { status?: number; codigo?: string };
  return (x.status === 400 && !x.codigo) || x.status === 413;
};

export function criarFila(servicos: ServicosFila) {
  // encerrada (a pessoa saiu): nada mais é enviado nem gravado, nem por uma passada já em curso
  let parada = false;
  const seAtiva = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A): R => {
    if (parada) throw Object.assign(new Error('A fila foi encerrada.'), { status: 401 });
    return f(...a);
  };
  const s: ServicosFila = {
    ...servicos,
    enviar: seAtiva((...a: Parameters<ServicosFila['enviar']>) => servicos.enviar(...a)),
    consultar: seAtiva((...a: Parameters<ServicosFila['consultar']>) => servicos.consultar(...a)),
    criarCaso: seAtiva((...a: Parameters<ServicosFila['criarCaso']>) => servicos.criarCaso(...a)),
    atualizarCaso: seAtiva((...a: Parameters<ServicosFila['atualizarCaso']>) => servicos.atualizarCaso(...a)),
    gravar: (v) => void (parada || servicos.gravar(v)),
  };
  const pecas = new Map<string, UploadedFileItem[]>();
  const ouvintes = new Set<() => void>();
  let rodando = false;
  let ultimaConsulta = 0;
  let falhasSeguidas = 0;
  let memoria = '';
  let estado: EstadoFila = { processos: [] };

  /** O que está gravado vale mais que a memória: outra aba pode ter avançado a fila. */
  const reler = () => {
    const bruto = s.ler() ?? memoria;
    if (bruto === memoria) return estado;
    memoria = bruto;
    try {
      const v = JSON.parse(bruto) as EstadoFila;
      estado = Array.isArray(v?.processos) ? v : { processos: [] };
    } catch {
      estado = { processos: [] };
    }
    return estado;
  };
  const guardar = (e: EstadoFila) => {
    estado = e;
    memoria = JSON.stringify(e);
    s.gravar(memoria);
    ouvintes.forEach((f) => f());
  };
  const achar = (id: string) => reler().processos.find((p) => p.id === id);
  const mudar = (id: string, patch: Partial<ProcessoNaFila>) => {
    const e = reler();
    guardar({ ...e, processos: e.processos.map((p) => (p.id === id ? { ...p, mensagem: undefined, ...patch } : p)) });
  };
  const pausar = (pausa: string | undefined) => guardar({ ...reler(), pausa });

  const dadosDe = (c: Caso): ResultadoAssistente => {
    if (!ehAssistente(c.dados)) throw Object.assign(new Error('O registro mudou de formato.'), { status: 400 });
    return c.dados;
  };

  /** Resultado da triagem: cria o registro e define o próximo passo. */
  async function gravarInicio(p: ProcessoNaFila, r: Extract<SituacaoPasta, { situacao: 'pronto' }>) {
    const resp = r.resultado as Omit<Parameters<typeof resultadoInicial>[0], 'dados'>;
    const files = pecas.get(p.id);
    const lidas = p.documentos.map((d) => ({ papel: d.tipo, nome: d.nome, texto: files?.find((f) => f.name.slice(0, 300) === d.nome)?.textPreview ?? '' }));
    let dados = resultadoInicial({ ...resp, dados: dadosDasPecas(lidas, extrairDadosBasicos(lidas)) }, p.documentos);
    // vale sempre o número da pasta: o lido nas peças costuma ser o do processo principal (apelação, agravo)
    if (!validarCNJ(p.numero).valido) return mudar(p.id, { situacao: 'gravar', mensagem: 'O nome da pasta não traz o número do recurso. Informe-o para gravar o registro.' });
    dados = comNumero(dados, p.numero) as ResultadoAssistente;
    dados = { ...dados, ia: { ...dados.ia, dados: { ...dados.ia.dados, autos: p.numero } } };
    const c = await s.criarCaso(dados, p.restrito);
    if (files) s.guardarPecas(c.id, files);
    const passo = passoAtual(dados);
    mudar(p.id, {
      casoId: c.id,
      loteId: undefined,
      etapa: passo === 'requisitos' ? 'requisitos' : 'inicio',
      situacao: passo === 'requisitos' ? 'enviar' : passo === 'prejudicial' ? 'decidir' : 'pronto',
    });
    s.aoMudarRegistros();
  }

  /** Resultado do pedido 3: grava no registro, salvo se alguém já o completou. */
  async function gravarRequisitos(p: ProcessoNaFila, r: Extract<SituacaoPasta, { situacao: 'pronto' }>) {
    const c = await s.obterCaso(p.casoId!);
    const d = dadosDe(c);
    if (!d.requisitos && (!d.aguardando || d.aguardando.loteId === p.loteId)) {
      await s.atualizarCaso(c.id, c.versao, comRequisitos(d, r.resultado as Parameters<typeof comRequisitos>[1]));
      s.aoMudarRegistros();
    }
    mudar(p.id, { situacao: 'pronto', loteId: undefined });
  }

  async function consultar() {
    ultimaConsulta = Date.now();
    const lista = reler().processos.filter((p) => p.situacao === 'aguardando' && p.loteId && !(p.casoId && s.naTela(p.casoId)));
    for (let i = 0; i < lista.length; i += POR_CONSULTA) {
      const parte = lista.slice(i, i + POR_CONSULTA);
      let resp: SituacaoPasta[];
      try {
        resp = await s.consultar(parte.map((p) => ({ lote: p.loteId!, numeros: p.numeros ?? [] })));
      } catch (e) {
        for (const p of parte) mudar(p.id, { mensagem: `Não foi possível consultar agora: ${(e as Error).message}` });
        return;
      }
      for (const r of resp) {
        const p = reler().processos.find((x) => x.loteId === r.lote && x.situacao === 'aguardando');
        if (!p) continue;
        try {
          if (r.situacao === 'processando') {
            if (p.mensagem) mudar(p.id, {});
          } else if (r.situacao === 'erro') mudar(p.id, { mensagem: r.error });
          else if (r.situacao === 'falhou') mudar(p.id, { situacao: 'erro', loteId: undefined, mensagem: r.error });
          else await (p.etapa === 'inicio' ? gravarInicio(p, r) : gravarRequisitos(p, r));
        } catch (e) {
          // o resultado continua no fornecedor: tenta gravar de novo na próxima consulta
          mudar(p.id, { mensagem: `Não foi possível gravar o registro: ${(e as Error).message}` });
        }
      }
    }
  }

  async function enviar(p: ProcessoNaFila) {
    const files = pecas.get(p.id)!;
    let r: RespostaPasta;
    let numeros: string[] | undefined;
    try {
      if (p.etapa === 'inicio') r = await s.enviar('inicio', files);
      else {
        const d = dadosDe(await s.obterCaso(p.casoId!));
        if (d.requisitos) return mudar(p.id, { situacao: 'pronto' });
        const qs = questoesParaRequisitos(d.questoes, d.decisaoPrejudicial === 'discordo');
        numeros = qs.map((q) => q.numero);
        r = await s.enviar('requisitos', files, qs);
      }
    } catch (e) {
      if (soDoProcesso(e)) return mudar(p.id, { situacao: 'erro', mensagem: (e as Error).message });
      // falha do servidor ou da conexão: o processo fica com erro e os outros seguem; duas em sequência param a fila
      const status = (e as { status?: number }).status ?? 0;
      if ((status === 0 || status >= 500) && ++falhasSeguidas < 2) return mudar(p.id, { situacao: 'erro', mensagem: (e as Error).message });
      falhasSeguidas = 0;
      return pausar((e as Error).message);
    }
    falhasSeguidas = 0;
    // tirado da lista durante o envio
    if (!achar(p.id)) return s.cancelar(r.id);
    mudar(p.id, { situacao: 'aguardando', loteId: r.id, numeros, em: new Date().toISOString() });
    if (p.etapa === 'requisitos') {
      // o registro também guarda o lote: aberto na tela, ele mesmo busca o resultado
      for (let i = 0; i < 3; i++) {
        try {
          const c = await s.obterCaso(p.casoId!);
          const d = dadosDe(c);
          await s.atualizarCaso(c.id, c.versao, {
            ...d,
            aguardando: { etapa: 'requisitos', desde: new Date().toISOString(), lote: true, loteId: r.id, numeros },
            ...(r.baseJurisEm ? { acordaosStj: r.acordaosStj ?? {}, baseJurisEm: r.baseJurisEm, pesquisaStj: r.pesquisaStj } : {}),
          });
          break;
        } catch {
          /* conflito ou queda: tenta de novo; sem isso, o resultado ainda é gravado pela fila */
        }
      }
    }
  }

  const proximo = () => {
    const e = reler();
    return e.pausa ? undefined : e.processos.find((p) => p.situacao === 'enviar' && pecas.has(p.id) && !(p.casoId && s.naTela(p.casoId)));
  };

  async function passada() {
    await consultar();
    for (let p = proximo(); p; p = proximo()) {
      await enviar(p);
      if (Date.now() - ultimaConsulta > CONSULTA_MS) await consultar();
    }
  }

  /** Consulta os lotes e faz os envios que faltam. Só uma aba por vez trabalha na fila. */
  async function rodar() {
    if (rodando || parada) return;
    rodando = true;
    try {
      const travas = globalThis.navigator?.locks;
      if (travas) await travas.request('tjpr-fila-lote', { ifAvailable: true }, async (t) => (t ? passada() : undefined));
      else await passada();
    } finally {
      rodando = false;
    }
  }

  return {
    estado: reler,
    assinar: (f: () => void) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    /** Outra aba gravou a fila. */
    sincronizar: () => {
      reler();
      ouvintes.forEach((f) => f());
    },
    rodar,
    ligar: () => void (parada = false),
    parar: () => void (parada = true),
    pecas: (id: string) => pecas.get(id),
    incluir(novos: Array<{ chave: string; numero: string; nome: string; files: UploadedFileItem[] }>, restrito: boolean) {
      const processos = novos.map(({ chave, numero, nome, files }): ProcessoNaFila => {
        const id = crypto.randomUUID();
        pecas.set(id, files);
        return { id, chave, numero, nome, restrito, etapa: 'inicio', situacao: 'enviar', em: new Date().toISOString(), documentos: files.map((f) => ({ nome: f.name.slice(0, 300), tipo: f.role, ...(f.paginas ? { paginas: f.paginas } : {}) })) };
      });
      guardar({ processos: [...reler().processos, ...processos] });
      void rodar();
    },
    /** Pasta lida de novo: devolve as peças aos processos da fila. Devolve as chaves dos que ainda estão em andamento. */
    religar(grupos: Array<{ chave: string; numero: string; files: UploadedFileItem[] }>): string[] {
      const usados: string[] = [];
      for (const p of reler().processos) {
        const g = grupos.find((x) => (x.chave === p.chave || (x.numero && soDigitos(x.numero) === soDigitos(p.numero))) && p.documentos.every((d) => x.files.some((f) => f.name.slice(0, 300) === d.nome)));
        if (!g) continue;
        if (!pecas.has(p.id)) pecas.set(p.id, p.documentos.map((d) => ({ ...g.files.find((f) => f.name.slice(0, 300) === d.nome)!, role: d.tipo as UploadedFileItem['role'] })));
        if (p.casoId) s.guardarPecas(p.casoId, pecas.get(p.id)!);
        if (p.situacao !== 'pronto' && p.situacao !== 'decidir') usados.push(g.chave);
      }
      ouvintes.forEach((f) => f());
      void rodar();
      return usados;
    },
    retomar() {
      pausar(undefined);
      void rodar();
    },
    repetir(id: string) {
      mudar(id, { situacao: 'enviar', loteId: undefined });
      void rodar();
    },
    informarNumero(id: string, numero: string) {
      mudar(id, { numero: numerosCnj(numero)[0] ?? numero, situacao: 'aguardando' });
      void rodar();
    },
    tirar(ids: string[]) {
      const fora = new Set(ids);
      const e = reler();
      // sem registro, ninguém mais buscaria o resultado: cancela. Com registro, ele mesmo busca ao ser aberto
      for (const p of e.processos) if (fora.has(p.id) && p.situacao === 'aguardando' && p.loteId && !p.casoId) void s.cancelar(p.loteId);
      ids.forEach((id) => pecas.delete(id));
      guardar({ ...e, processos: e.processos.filter((p) => !fora.has(p.id)) });
    },
  };
}
export type FilaLote = ReturnType<typeof criarFila>;
