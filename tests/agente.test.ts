import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnaliseSchema, VerificacaoSchema, type Analise } from '../shared/agente';
import { checarLiteral, checarPorCodigo, consolidar, normalizar, paginasDoTexto, type DocumentoTexto } from '../shared/agenteChecagens';
import { lerEspecificacao } from '../server/agente/especificacao';

const caso = JSON.parse(readFileSync('server/fixtures/caso-exemplo-v2.json', 'utf8'));
const docs: DocumentoTexto[] = caso.documentos.map((d: { id: string; nome: string; papel: string; texto: string }) => ({ ...d, paginas: paginasDoTexto(d.texto) }));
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

  it('confere o trecho literal na página indicada, em outra página e quando falha', () => {
    const af = (documento: string, localizacao: string, trecho_literal: string) => ({ id: 'A900', texto: 'x', tipo_origem: 'AUTOS' as const, autos: { documento, localizacao, trecho_literal } });
    expect(checarLiteral(af('DOC-1', 'p. 5', 'responde objetivamente pelo dano'), docs).literal).toBe('literal_ok');
    expect(checarLiteral(af('DOC-1', 'p. 2', 'responde objetivamente pelo dano'), docs).literal).toBe('literal_ok_outra_localizacao');
    expect(checarLiteral(af('acórdão dos embargos', '', 'Rejeito os embargos de declaração'), docs).literal).toBe('literal_ok');
    expect(checarLiteral(af('DOC-1', 'p. 5', 'o banco não teve culpa alguma'), docs).literal).toBe('literal_falhou');
    expect(checarLiteral(af('DOC-1', 'p. 6', 'aplica-se o prazo de cinco anos … afastada a incidência do prazo trienal'), docs).literal).toBe('literal_ok');
    const escaneado: DocumentoTexto = { id: 'DOC-9', nome: 'x.pdf', papel: 'outro', paginas: null };
    expect(checarLiteral(af('DOC-9', 'p. 1', 'qualquer coisa'), [...docs, escaneado]).literal).toBe('literal_nao_verificavel');
  });

  it('caso de exemplo: trechos conferem, domínios são oficiais e não há incoerência estrutural', () => {
    const ch = checarPorCodigo(analise(), docs);
    const falhas = Object.entries(ch.afirmacoes).filter(([, c]) => c.literal === 'literal_falhou' || c.dominio === 'fonte_nao_oficial');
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
    const ch = checarPorCodigo(a, docs);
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
    const c = consolidar(a, checarPorCodigo(a, docs), verificacao());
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
    const c = consolidar(a, checarPorCodigo(a, docs), v);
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
    const c = consolidar(a, checarPorCodigo(a, docs), v);
    expect(c.recursos[0].providencia).toBe('INDEFINIDO');
    expect(c.destaques.join(' ')).toMatch(/perdeu afirmação essencial/);
  });

  it('inadmissão: capítulo sem óbice confirmado vira pendente; sem verificador, nada é utilizável', () => {
    const a = analise();
    a.recursos[0].providencia = 'INADMITIR_E_NEGAR_SEGUIMENTO';
    a.recursos[0].capitulo_que_justifica_admissao = null;
    a.recursos[0].capitulos[1].resultado = 'INADMISSIVEL';
    a.recursos[0].capitulos[1].obices = [{ descricao: 'Súmula 7/STJ', fundamento_legal: null, afirmacoes_ids: ['A012'] }];
    a.recursos[0].capitulos[2].resultado = 'INADMISSIVEL';
    a.recursos[0].capitulos[2].obices = [{ descricao: 'Súmula 7/STJ', fundamento_legal: null, afirmacoes_ids: ['A011'] }];
    const c = consolidar(a, checarPorCodigo(a, docs), verificacao());
    const resp = c.recursos[0];
    expect(resp.capitulos.find((x) => x.id === 'RESP-1-C2')!.resultado).toBe('PENDENTE');
    expect(resp.providencia).toBe('INDEFINIDO');
    expect(c.destaques.join(' ')).toMatch(/RESP-1-C2: sem óbice confirmado/);
    const semVerif = consolidar(analise(), checarPorCodigo(analise(), docs), null);
    expect(Object.values(semVerif.afirmacoes).every((x) => !x.utilizavel)).toBe(true);
    expect(semVerif.situacao).toBe('BLOQUEADO');
  });

  it('tema do STJ confirmado pela base oficial vale mesmo sem confirmação do verificador', () => {
    const a = analise();
    const v = verificacao();
    v.afirmacoes = v.afirmacoes.filter((x) => x.id !== 'A004');
    const ch = checarPorCodigo(a, docs, (url, trecho) => url.includes('cod_tema_inicial=466') && trecho.includes('fortuito interno'));
    expect(ch.afirmacoes.A004.baseStj).toBe(true);
    expect(consolidar(a, ch, v).afirmacoes.A004.utilizavel).toBe(true);
  });
});

describe('registro no formato do agente', () => {
  it('é aceito pelo schema de registros, tem número e matéria, e o servidor refaz a consolidação', async () => {
    const { RegistroNovoSchema, numeroDe, materiaDe, ehAgente, resumirAlteracoes } = await import('../shared/registro');
    const { canonizar } = await import('../server/casos');
    const a = analise();
    const ch = checarPorCodigo(a, docs);
    const dados = { versao: 2 as const, documentos: [], analise: a, verificacao: verificacao(), checagens: ch, consolidacao: consolidar(a, ch, verificacao()), pesquisaWeb: true, meta: { provedor: 'claude', modelo: 'claude-opus-5-5', geradoEm: 'x' } };
    // um cliente adulterado manda a consolidação "pronta": o servidor a recalcula
    const adulterado = { ...dados, consolidacao: { ...dados.consolidacao, situacao: 'PRONTO_PARA_REVISAO' as const, destaques: [] } };
    const p = RegistroNovoSchema.parse({ dados: adulterado });
    expect(ehAgente(p.dados)).toBe(true);
    expect(numeroDe(p.dados)).toBe('0014298-70.2023.8.16.0001');
    expect(materiaDe(p.dados)).toMatch(/Recurso especial: admitir/);
    const c = canonizar(p.dados, []);
    expect(ehAgente(c) && c.consolidacao.situacao).toBe('REVISAO_COM_DESTAQUES');
    expect(resumirAlteracoes(p.dados, { ...p.dados, minutaEditada: 'x' } as never)).toEqual(['Minuta editada']);
  });
});
