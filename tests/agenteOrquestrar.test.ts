import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { executarAgente, extrairJson, numerarDocumentos, type Chamar } from '../server/agente/orquestrar';
import type { AnalyzeRequest } from '../shared/schema';

process.env.STJ_TEMAS_ARQUIVO = '/nao/existe'; // sem a base do STJ neste teste
const caso = JSON.parse(readFileSync('server/fixtures/caso-exemplo-v2.json', 'utf8'));
const PAPEL: Record<string, AnalyzeRequest['files'][number]['role']> = { acordao: 'acordao', acordao_embargos: 'acordao_embargos', recurso_especial: 'recurso_especial', recurso_extraordinario: 'recurso_extraordinario', contrarrazoes: 'contrarrazoes' };
const req = (): AnalyzeRequest =>
  ({
    provider: 'gemini',
    model: 'modelo-teste',
    appealType: 'auto',
    notes: '',
    // fora de ordem, para conferir a numeração DOC-n
    files: [...caso.documentos].reverse().map((d: { nome: string; papel: string; texto: string }) => ({ name: d.nome, role: PAPEL[d.papel], mimeType: 'text/plain', textPreview: d.texto })),
  }) as AnalyzeRequest;

describe('orquestração do agente', () => {
  it('numera os documentos na ordem da especificação', () => {
    expect(numerarDocumentos(req().files).map((d) => `${d.id}:${d.papel}`)).toEqual(['DOC-1:acordao', 'DOC-2:acordao_embargos', 'DOC-3:recurso_especial', 'DOC-4:recurso_extraordinario', 'DOC-5:contrarrazoes']);
  });

  it('extrai o JSON mesmo com cerca de código ou texto em volta', () => {
    expect(extrairJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extrairJson('Segue: {"a":2} fim')).toEqual({ a: 2 });
  });

  it('analista → checagens → verificador sem a minuta → consolidação; corrige resposta fora do schema', async () => {
    const chamadas: Array<{ system: string; texto: string; buscas: number }> = [];
    let n = 0;
    const chamar: Chamar = async (_m, system, partes, pesquisa) => {
      chamadas.push({ system, texto: partes.map((p) => (p.kind === 'text' ? p.text : '[pdf]')).join('\n'), buscas: pesquisa.buscas });
      n++;
      if (n === 1) return '{"escopo_invalido": false}'; // falta quase tudo: volta para correção
      if (n === 2) return '```json\n' + JSON.stringify(caso.analise) + '\n```';
      return JSON.stringify(caso.verificacao);
    };
    const etapas: string[] = [];
    const r = await executarAgente(req(), 'chave-teste-123', (m) => etapas.push(m), undefined, chamar);
    expect(chamadas).toHaveLength(3);
    expect(chamadas[0].system).toMatch(/AGENTE ANALISTA/);
    expect(chamadas[0].system).toMatch(/NÃO HÁ PESQUISA NA WEB/); // Gemini: sem ferramentas
    expect(chamadas[1].texto).toMatch(/RESPOSTA ANTERIOR FOI REJEITADA/);
    expect(chamadas[2].system).toMatch(/AGENTE VERIFICADOR/);
    expect(chamadas[2].texto).toMatch(/AFIRMAÇÕES E QUADRO DE CAPÍTULOS/);
    expect(chamadas[2].texto).not.toMatch(/Publique-se|fundamentacao|"checklist"/); // nada da minuta, checklist ou fundamentações
    expect(r.data.versao).toBe(2);
    expect(r.data.documentos[0]).toMatchObject({ id: 'DOC-1', papel: 'acordao' });
    expect(r.data.consolidacao.recursos.map((x) => x.providencia)).toEqual(['ADMITIR_COM_NEGATIVA_PARCIAL', 'NEGAR_SEGUIMENTO']);
    expect(etapas.join(' ')).toMatch(/Verificador independente/);
  });

  it('se o verificador falhar, segue sem confirmação e a consolidação bloqueia', async () => {
    let n = 0;
    const chamar: Chamar = async () => {
      n++;
      if (n === 1) return JSON.stringify(caso.analise);
      return 'não é json';
    };
    const r = await executarAgente(req(), 'chave-teste-123', () => {}, undefined, chamar);
    expect(r.data.verificacao).toBeNull();
    expect(r.data.consolidacao.situacao).toBe('BLOQUEADO');
  });
});
