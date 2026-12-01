import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnaliseSchema, VerificacaoSchema, type Analise } from '../shared/agente';
import { checarPorCodigo, consolidar, normalizar } from '../shared/agenteChecagens';
import { lerEspecificacao } from '../server/agente/especificacao';

const caso = JSON.parse(readFileSync('server/fixtures/caso-exemplo-v2.json', 'utf8'));
const analise = (): Analise => AnaliseSchema.parse(structuredClone(caso.analise));
const verificacao = () => VerificacaoSchema.parse(structuredClone(caso.verificacao));

describe('especificação do agente', () => {
  it('recorta os prompts e o schema pelos marcadores', () => {
    const e = lerEspecificacao(readFileSync('server/agente/especificacao.md', 'utf8'));
    expect(e.analista).toMatch(/AGENTE ANALISTA/);
    expect(e.analista).not.toMatch(/<<<|AGENTE VERIFICADOR/);
    expect(e.verificador).toMatch(/AGENTE VERIFICADOR/);
    expect(Object.keys(e.schema.$defs as object)).toEqual(expect.arrayContaining(['analise', 'verificacao']));
  });
});

describe('etapa 2: checagens por código', () => {
  it('normaliza aspas, espaços, maiúsculas e hifenização', () => {
    expect(normalizar('“Fortui-\nto  Interno”')).toBe('"fortuito interno"');
  });

  it('não confere trechos dos autos por código: a afirmação dos autos depende só do verificador', () => {
    const a = analise();
    a.afirmacoes[0].autos!.trecho_literal = 'trecho que não está em documento algum';
    const ch = checarPorCodigo(a);
    expect(ch.afirmacoes.A001).toEqual({});
    const v = verificacao();
    expect(consolidar(a, ch, v).afirmacoes.A001.utilizavel).toBe(true); // verificador confirmou
    v.afirmacoes.find((x) => x.id === 'A001')!.status = 'NAO_LOCALIZADO';
    expect(consolidar(a, ch, v).afirmacoes.A001).toMatchObject({ utilizavel: false, destaque: 'removida' });
  });

  it('caso de exemplo: domínios são oficiais e não há incoerência estrutural', () => {
    const ch = checarPorCodigo(analise());
    const falhas = Object.entries(ch.afirmacoes).filter(([, c]) => c.dominio === 'fonte_nao_oficial' || c.dominio === 'sem_url');
    expect(falhas).toEqual([]);
    expect(ch.marcadoresInexistentes).toEqual([]);
    expect(ch.incoerenciasEstruturais).toEqual([]);
  });

  it('aponta fonte não oficial, marcador inexistente e regras estruturais violadas', () => {
    const a = analise();
    a.afirmacoes[3].web!.url = 'https://www.jusbrasil.com.br/tema-466';
    a.minuta.texto += ' Conforme a Súmula 83 do STJ. Ver ainda [#A999].';
    a.recursos[0].providencia = 'INADMITIR';
    a.recursos[0].requisitos_globais!.topico_relevancia = 'NAO_EXIGIVEL';
    const ch = checarPorCodigo(a);
    expect(ch.afirmacoes.A004.dominio).toBe('fonte_nao_oficial');
    expect(ch.marcadoresInexistentes).toEqual(['A999']);
    expect(ch.citacoesSemMarcador.join(' ')).toMatch(/Súmula 83/);
    const regras = ch.incoerenciasEstruturais.map((x) => x.regra).join(' | ');
    expect(regras).toMatch(/Inadmissão com o capítulo RESP-1-C2 como ADMISSIVEL/);
    expect(regras).toMatch(/tópico de relevância é exigível/);
  });
});

describe('etapa 4: consolidação', () => {
  it('caso de exemplo: providências mantidas e a afirmação não confirmada fica destacada na minuta', () => {
    const a = analise();
    const c = consolidar(a, checarPorCodigo(a), verificacao());
    expect(c.recursos.map((r) => r.providencia)).toEqual(['ADMITIR_COM_NEGATIVA_PARCIAL', 'NEGAR_SEGUIMENTO']);
    expect(c.afirmacoes.A012).toMatchObject({ utilizavel: false, destaque: 'nao_confirmada' });
    expect(c.afirmacoes.A007.utilizavel).toBe(true);
    expect(c.minuta).toMatch(/⚠ \[NÃO CONFIRMADO: .*\] .*\[#A012\]\. \[\/\]/);
    expect(c.situacao).toBe('REVISAO_COM_DESTAQUES');
  });

  it('afirmação divergente: sai da minuta; a negativa sem tese confirmada vira pendente e o recurso, indefinido', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes.find((x) => x.id === 'A010')!.status = 'DIVERGENTE';
    const c = consolidar(a, checarPorCodigo(a), v);
    expect(c.minuta).toMatch(/⚠ \[REMOVIDO: divergente.* — A010\]/);
    expect(c.minuta).not.toMatch(/Tema 660\/STF\) \[#A010\]/);
    const re = c.recursos.find((r) => r.recurso_id === 'RE-1')!;
    expect(re.capitulos[0].resultado).toBe('PENDENTE');
    expect(re.providencia).toBe('INDEFINIDO');
    expect(c.situacao).toBe('BLOQUEADO');
  });

  it('admissão: se o capítulo justificador perde afirmação essencial e não há outro, fica indefinido', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes.find((x) => x.id === 'A006')!.status = 'NAO_LOCALIZADO';
    const c = consolidar(a, checarPorCodigo(a), v);
    expect(c.recursos[0].providencia).toBe('INDEFINIDO');
    expect(c.destaques.map((d) => d.texto).join(' ')).toMatch(/perdeu afirmação essencial/);
  });

  it('inadmissão: capítulo sem óbice confirmado vira pendente; sem verificador, nada é utilizável', () => {
    const a = analise();
    a.recursos[0].providencia = 'INADMITIR_E_NEGAR_SEGUIMENTO';
    a.recursos[0].capitulo_que_justifica_admissao = null;
    a.recursos[0].capitulos[1].resultado = 'INADMISSIVEL';
    a.recursos[0].capitulos[1].obices = [{ descricao: 'Súmula 7/STJ', fundamento_legal: null, afirmacoes_ids: ['A012'] }];
    a.recursos[0].capitulos[2].resultado = 'INADMISSIVEL';
    a.recursos[0].capitulos[2].obices = [{ descricao: 'Súmula 7/STJ', fundamento_legal: null, afirmacoes_ids: ['A011'] }];
    const c = consolidar(a, checarPorCodigo(a), verificacao());
    const resp = c.recursos[0];
    expect(resp.capitulos.find((x) => x.id === 'RESP-1-C2')!.resultado).toBe('PENDENTE');
    expect(resp.providencia).toBe('INDEFINIDO');
    expect(c.destaques.map((d) => d.texto).join(' ')).toMatch(/RESP-1-C2: sem óbice confirmado/);
    const semVerif = consolidar(analise(), checarPorCodigo(analise()), null);
    expect(Object.values(semVerif.afirmacoes).every((x) => !x.utilizavel)).toBe(true);
    expect(semVerif.situacao).toBe('BLOQUEADO');
  });

  it('tema do STJ confirmado pela base oficial vale mesmo sem confirmação do verificador', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes = v.afirmacoes.filter((x) => x.id !== 'A004');
    const ch = checarPorCodigo(a, (url, trecho) => url.includes('cod_tema_inicial=466') && trecho.includes('fortuito interno'));
    expect(ch.afirmacoes.A004.baseStj).toBe(true);
    expect(consolidar(a, ch, v).afirmacoes.A004.utilizavel).toBe(true);
  });
});

describe('registro no formato do agente', () => {
  it('é aceito pelo schema de registros, tem número e matéria, e o servidor refaz a consolidação', async () => {
    const { RegistroNovoSchema, numeroDe, materiaDe, ehAgente, resumirAlteracoes } = await import('../shared/registro');
    const { canonizar } = await import('../server/casos');
    const a = analise();
    const ch = checarPorCodigo(a);
    const dados = { versao: 2 as const, documentos: [], analise: a, verificacao: verificacao(), checagens: ch, consolidacao: consolidar(a, ch, verificacao()), pesquisaWeb: true, meta: { provedor: 'claude', modelo: 'claude-opus-5-5', geradoEm: 'x' } };
    // um cliente adulterado manda a consolidação "pronta": o servidor a recalcula
    const adulterado = { ...dados, consolidacao: { ...dados.consolidacao, situacao: 'PRONTO_PARA_REVISAO' as const, destaques: [] } };
    const p = RegistroNovoSchema.parse({ dados: adulterado });
    expect(ehAgente(p.dados)).toBe(true);
    expect(numeroDe(p.dados)).toBe('0014298-70.2023.8.16.0001');
    expect(materiaDe(p.dados)).toMatch(/Recurso especial: admitir/);
    // registro antigo com conferência literal "falhou": o servidor a ignora
    if (ehAgente(p.dados)) p.dados.checagens.afirmacoes.A003 = { literal: 'literal_falhou' };
    const c = canonizar(p.dados, []);
    expect(ehAgente(c) && c.consolidacao.afirmacoes.A003.utilizavel).toBe(true);
    expect(ehAgente(c) && c.consolidacao.situacao).toBe('REVISAO_COM_DESTAQUES');
    expect(resumirAlteracoes(p.dados, { ...p.dados, minutaEditada: 'x' } as never)).toEqual(['Minuta editada']);
  });
});

describe('os dois resultados e as resoluções manuais', () => {
  const RES = () => ({ afirmacoes: {}, inconsistencias: {}, providencias: {} }) as import('../shared/agente').Resolucoes;
  const quem = { por: 'Ana', em: '2026-12-01T10:00:00Z' };

  it('guarda a proposta do analista, a consolidada e a final', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes.find((x) => x.id === 'A010')!.status = 'DIVERGENTE';
    const c = consolidar(a, checarPorCodigo(a), v);
    const re = c.recursos.find((r) => r.recurso_id === 'RE-1')!;
    expect(re).toMatchObject({ providenciaOriginal: 'NEGAR_SEGUIMENTO', providenciaConsolidada: 'INDEFINIDO', providencia: 'INDEFINIDO', classificacaoVerificador: 'SUSTENTADA' });
  });

  it('afirmação confirmada manualmente volta a sustentar o capítulo e sai da minuta marcada', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes.find((x) => x.id === 'A010')!.status = 'NAO_LOCALIZADO';
    const ch = checarPorCodigo(a);
    expect(consolidar(a, ch, v).situacao).toBe('BLOQUEADO');
    const res = RES();
    res.afirmacoes.A010 = { decisao: 'confirmar', nota: 'conferi no portal do STF', ...quem };
    res.afirmacoes.A012 = { decisao: 'confirmar', nota: '', ...quem };
    const c = consolidar(a, ch, v, res);
    expect(c.afirmacoes.A010).toMatchObject({ utilizavel: true, manual: true });
    expect(c.recursos.find((r) => r.recurso_id === 'RE-1')!.providencia).toBe('NEGAR_SEGUIMENTO');
    expect(c.minuta).not.toMatch(/⚠/);
    expect(c.destaques.filter((d) => !d.resolvido)).toEqual([]);
    expect(c.destaques.find((d) => d.chave === 'afirmacao:A010')).toMatchObject({ resolvido: true });
    expect(c.situacao).toBe('PRONTO_PARA_REVISAO');
  });

  it('afirmação descartada manualmente sai da minuta', () => {
    const a = analise();
    const res = RES();
    res.afirmacoes.A001 = { decisao: 'descartar', nota: 'data errada', ...quem };
    const c = consolidar(a, checarPorCodigo(a), verificacao(), res);
    expect(c.afirmacoes.A001).toMatchObject({ utilizavel: false, destaque: 'removida', manual: true });
    expect(c.minuta).toMatch(/⚠ \[REMOVIDO: descartada manualmente por Ana: data errada — A001\]/);
  });

  it('incoerência estrutural e providência não sustentada podem ser marcadas como resolvidas', () => {
    const a = analise();
    a.recursos[0].requisitos_globais!.topico_relevancia = 'NAO_EXIGIVEL';
    const v = verificacao();
    v.providencias[1].classificacao = 'NAO_SUSTENTADA';
    const ch = checarPorCodigo(a);
    const antes = consolidar(a, ch, v);
    expect(antes.recursos.map((r) => r.providencia)).toEqual(['INDEFINIDO', 'INDEFINIDO']);
    const res = RES();
    for (const d of antes.destaques.filter((x) => x.tipo === 'estrutural' || x.tipo === 'classificacao')) res.inconsistencias[d.chave] = { nota: 'conferido', ...quem };
    const depois = consolidar(a, ch, v, res);
    expect(depois.recursos.map((r) => r.providencia)).toEqual(['ADMITIR_COM_NEGATIVA_PARCIAL', 'NEGAR_SEGUIMENTO']);
  });

  it('providência definida manualmente prevalece e cobre as pendências do recurso', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes.find((x) => x.id === 'A010')!.status = 'DIVERGENTE';
    const res = RES();
    res.providencias['RE-1'] = { providencia: 'INADMITIR', nota: 'Súmula 279/STF', ...quem };
    const c = consolidar(a, checarPorCodigo(a), v, res);
    const re = c.recursos.find((r) => r.recurso_id === 'RE-1')!;
    expect(re).toMatchObject({ providencia: 'INADMITIR', providenciaConsolidada: 'INDEFINIDO', manual: true });
    expect(c.destaques.find((d) => d.chave === 'capitulo:RE-1:RE-1-C1')?.resolvido).toBe(true);
    expect(c.situacao).not.toBe('BLOQUEADO');
  });

  it('registros antigos com destaques em texto continuam válidos', async () => {
    const { ConsolidacaoSchema } = await import('../shared/agente');
    const a = analise();
    const c = consolidar(a, checarPorCodigo(a), verificacao());
    const antigo = ConsolidacaoSchema.parse({ ...c, destaques: ['texto antigo'] });
    expect(antigo.destaques[0]).toMatchObject({ tipo: 'outro', texto: 'texto antigo', resolvido: false });
  });
});
