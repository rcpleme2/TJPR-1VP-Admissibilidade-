import { beforeEach, describe, expect, it } from 'vitest';
import { exemploAssistente } from '../server/exemploAssistente';
import type { ResultadoAssistente } from '../shared/assistente';
import type { Caso, RegistroDados } from '../shared/registro';
import type { SituacaoPasta } from '../src/lib/api';
import { criarFila, type ServicosFila } from '../src/lib/filaLote';

const ex = exemploAssistente();
const N1 = '0004521-56.2022.8.16.0014';
const files = (n = 'a') => [
  { id: '1', name: `acordao-${n}.md`, size: 1, role: 'acordao' as const, label: '', modo: 'texto' as const, textPreview: 'Acórdão' },
  { id: '2', name: `recurso-${n}.md`, size: 1, role: 'recurso_especial' as const, label: '', modo: 'texto' as const, textPreview: 'Recurso' },
];
const doInicio = (dados = ex.dados) => ({ dados, questoes: ex.questoes, log: [], motor: { provedor: 'claude', modelo: 'm' }, temasBase: [] });
const espera = () => new Promise((ok) => setTimeout(ok, 20));

describe('fila do lote por pasta', () => {
  let gravado: string | null;
  let casos: Map<string, Caso>;
  let enviados: string[];
  let cancelados: string[];
  let resposta: (lote: string) => Omit<SituacaoPasta, 'lote'>;
  let falhaEnvio: (() => Error) | null;
  let aberto: string | null;
  let restritos: boolean[];
  let n: number;
  let guardadas: Array<[string, number]>;
  const servicos = (): ServicosFila => ({
    enviar: async (etapa) => {
      if (falhaEnvio) throw falhaEnvio();
      enviados.push(etapa);
      return { id: `msgbatch_lote0000${++n}` };
    },
    consultar: async (l) => l.map((x) => ({ lote: x.lote, ...resposta(x.lote) }) as SituacaoPasta),
    cancelar: async (l) => void cancelados.push(l),
    criarCaso: async (dados, restrito) => {
      restritos.push(restrito);
      const c = { id: `c${casos.size + 1}`, versao: 1, dados } as unknown as Caso;
      casos.set(c.id, c);
      return c;
    },
    obterCaso: async (id) => casos.get(id)!,
    atualizarCaso: async (id, versao, dados: RegistroDados) => {
      if (casos.get(id)!.versao !== versao) throw new Error('conflito');
      const c = { ...casos.get(id)!, versao: versao + 1, dados };
      casos.set(id, c);
      return c;
    },
    guardarPecas: (id, f) => void guardadas.push([id, f.length]),
    naTela: (id) => id === aberto,
    aoMudarRegistros: () => undefined,
    ler: () => gravado,
    gravar: (v) => void (gravado = v),
  });
  beforeEach(() => {
    gravado = null;
    casos = new Map();
    enviados = [];
    cancelados = [];
    resposta = () => ({ situacao: 'processando' });
    falhaEnvio = null;
    aberto = null;
    restritos = [];
    n = 0;
    guardadas = [];
  });
  const um = (nome = 'a', numero = N1) => ({ chave: `pasta:${nome}`, numero, nome, files: files(nome) });
  const dadosDoCaso = (id = 'c1') => casos.get(id)!.dados as ResultadoAssistente;

  it('percorre início, registro, requisitos e resultado final', async () => {
    const f = criarFila(servicos());
    f.incluir([um()], true);
    await espera();
    expect(f.estado().processos[0]).toMatchObject({ situacao: 'aguardando', etapa: 'inicio' });
    resposta = () => ({ situacao: 'pronto', resultado: doInicio() });
    await f.rodar();
    expect(enviados).toEqual(['inicio', 'requisitos']);
    expect(guardadas).toEqual([['c1', 2]]);
    expect(restritos).toEqual([true]);
    expect(dadosDoCaso().aguardando).toMatchObject({ etapa: 'requisitos', loteId: 'msgbatch_lote00002', numeros: ['1', '2', '3'] });
    resposta = () => ({ situacao: 'pronto', resultado: { requisitos: ex.requisitos, log: [] } });
    await f.rodar();
    expect(f.estado().processos[0].situacao).toBe('pronto');
    // o número é o da pasta, não o que a IA leu nas peças, e não conta como correção da pessoa
    expect([dadosDoCaso().dados.autos, dadosDoCaso().ia.dados.autos]).toEqual([N1, N1]);
    expect(dadosDoCaso().requisitos).toHaveLength(3);
    expect(dadosDoCaso().aguardando).toBeUndefined();
    // as peças nunca vão para o armazenamento
    expect(gravado).not.toContain('textPreview');
  });

  it('questão prejudicial: espera a decisão da pessoa, sem o segundo envio', async () => {
    const f = criarFila(servicos());
    f.incluir([um()], false);
    await espera();
    resposta = () => ({ situacao: 'pronto', resultado: { ...doInicio(), questoes: ex.questoes.map((q) => ({ ...q, tema: 'afetado', temaNum: '1000' })) } });
    await f.rodar();
    expect(f.estado().processos[0].situacao).toBe('decidir');
    expect(enviados).toEqual(['inicio']);
  });

  it('página recarregada: o segundo envio espera a pasta ser escolhida de novo', async () => {
    const antes = criarFila(servicos());
    antes.incluir([um()], false);
    await espera();
    const f = criarFila(servicos());
    resposta = () => ({ situacao: 'pronto', resultado: doInicio() });
    await f.rodar();
    expect(f.estado().processos[0]).toMatchObject({ situacao: 'enviar', etapa: 'requisitos', casoId: 'c1' });
    expect(enviados).toEqual(['inicio']);
    resposta = () => ({ situacao: 'processando' });
    expect(f.religar([um('outro', '0000001-02.2022.8.16.0014')])).toEqual([]);
    expect(f.religar([um()])).toEqual(['pasta:a']);
    await espera();
    expect(enviados).toEqual(['inicio', 'requisitos']);
  });

  it('limite ou chave param a fila; erro de um processo não atinge os outros', async () => {
    const f = criarFila(servicos());
    falhaEnvio = () => Object.assign(new Error('limite atingido'), { status: 429 });
    f.incluir([um('a'), um('b', '')], false);
    await espera();
    expect(f.estado()).toMatchObject({ pausa: 'limite atingido', processos: [{ situacao: 'enviar' }, { situacao: 'enviar' }] });
    let vez = 0;
    const s = servicos();
    falhaEnvio = null;
    const enviar = s.enviar;
    s.enviar = (...a) => (vez++ ? enviar(...a) : Promise.reject(Object.assign(new Error('arquivo recusado'), { status: 400 })));
    const g = criarFila(s);
    g.religar([um('a'), um('b', '')]);
    g.retomar();
    await espera();
    expect(g.estado().pausa).toBeUndefined();
    expect(g.estado().processos.map((p) => p.situacao)).toEqual(['erro', 'aguardando']);
  });

  it('falha do servidor num processo não impede os outros; em sequência, para a fila', async () => {
    const s = servicos();
    const enviar = s.enviar;
    let vez = 0;
    s.enviar = (...a) => (vez++ ? enviar(...a) : Promise.reject(Object.assign(new Error('indisponível'), { status: 502 })));
    const f = criarFila(s);
    f.incluir([um('a'), um('b')], false);
    await espera();
    expect(f.estado().processos.map((p) => p.situacao)).toEqual(['erro', 'aguardando']);
    s.enviar = () => Promise.reject(new Error('sem conexão'));
    f.incluir([um('c'), um('d'), um('e')], false);
    await espera();
    expect(f.estado().processos.slice(2).map((p) => p.situacao)).toEqual(['erro', 'enviar', 'enviar']);
    expect(f.estado().pausa).toBe('sem conexão');
  });

  it('registro aberto na tela fica por conta da tela, e o que ela gravou não é sobrescrito', async () => {
    const f = criarFila(servicos());
    f.incluir([um()], false);
    await espera();
    resposta = () => ({ situacao: 'pronto', resultado: doInicio() });
    await f.rodar();
    aberto = 'c1';
    resposta = () => ({ situacao: 'pronto', resultado: { requisitos: [], log: [] } });
    await f.rodar();
    expect(f.estado().processos[0].situacao).toBe('aguardando');
    casos.set('c1', { ...casos.get('c1')!, versao: 9, dados: { ...dadosDoCaso(), aguardando: undefined, requisitos: ex.requisitos } });
    aberto = null;
    await f.rodar();
    expect(f.estado().processos[0].situacao).toBe('pronto');
    expect(dadosDoCaso().requisitos).toHaveLength(3);
    expect(casos.get('c1')!.versao).toBe(9);
  });

  it('sem número válido, pede o número e não perde o resultado', async () => {
    const f = criarFila(servicos());
    f.incluir([um('a', '')], false);
    await espera();
    resposta = (l) => (l.endsWith('1') ? { situacao: 'pronto', resultado: doInicio({ ...ex.dados, autos: '0000001-02.2022.8.16.0014' }) } : { situacao: 'processando' });
    await f.rodar();
    const p = f.estado().processos[0];
    expect(p.situacao).toBe('gravar');
    f.informarNumero(p.id, N1.replace(/\D/g, ''));
    await espera();
    expect(dadosDoCaso().dados.autos).toBe(N1);
    expect(f.estado().processos[0].etapa).toBe('requisitos');
  });

  it('tirar da lista cancela o lote só quando ainda não há registro', async () => {
    const f = criarFila(servicos());
    f.incluir([um()], false);
    await espera();
    f.tirar([f.estado().processos[0].id]);
    expect(cancelados).toEqual(['msgbatch_lote00001']);
    expect(f.estado().processos).toEqual([]);
  });
});
