import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triagem-'));
const arq = path.join(dir, 'temas.csv');
fs.writeFileSync(
  arq,
  [
    'sequencialPrecedente,tipoPrecedente,numeroPrecedente,situacao,informacoesComplementares,questaoSubmetidaAJulgamento,teseFirmada,orgaoJulgador,Assuntos,referenciaLegislativa',
    '1,Tema,1300,Afetado,"","Definir se é válida a cobrança de tarifa de cadastro em contratos bancários.","",S2,"",""',
    '130,Tema,1169,Trânsito em Julgado,"","Definir se a liquidação prévia do julgado é requisito indispensável para o ajuizamento de ação de cumprimento de sentença coletiva.","A liquidação prévia depende de análise concreta do juiz.",S1,"",""',
    // a base exige ao menos 100 temas
    ...Array.from({ length: 120 }, (_, i) => `${i + 2},Tema,${i + 2},Trânsito em Julgado,"","Assunto genérico número ${i + 2} sobre prazo de prescrição.","Tese ${i + 2}.",S1,"",""`),
  ].join('\n'),
);
process.env.STJ_TEMAS_ARQUIVO = arq;
process.env.ANTHROPIC_MODEL = 'claude-sonnet-5-5';

describe('triagem com a base de temas do STJ', () => {
  it('não pesquisa na web, envia os candidatos e confere o tema na base', async () => {
    const { iniciarExame } = await import('../server/assistente');
    const pesquisas: Record<string, number> = {};
    const textos: string[] = [];
    const chamar = async (_m: unknown, _s: string, partes: Array<{ kind: string; text?: string }>, pq: { buscas: number; paginas: number }) => {
      const ultimo = partes[partes.length - 1].text ?? '';
      expect(ultimo).toMatch(/triagem/);
      pesquisas.triagem = pq.buscas + pq.paginas;
      textos.push(partes.map((p) => p.text ?? '').join(''));
      return JSON.stringify({ itens: [{ titulo: 'Tarifa de cadastro', argumento: 'a tarifa é válida', tema: 'conforme', temaNum: '1300', temaTribunal: 'STJ', temaTese: 'tese inventada' }] });
    };
    const texto = 'Recurso especial. Pede a suspensão pelo Tema 1.300/STJ e pelo IRDR 99 do TJPR. A cobrança de tarifa de cadastro em contratos bancários é válida. '.repeat(5);
    const r = await iniciarExame(
      { provider: 'claude', instrucoes: '', files: [{ name: 'recurso.txt', role: 'recurso_especial', mimeType: 'text/plain', textPreview: texto }] } as never,
      'sk-ant-teste',
      () => {},
      undefined,
      chamar as never,
    );
    expect(pesquisas.triagem).toBe(0);
    expect(textos.some((t) => /Tema repetitivo 1300\/STJ/.test(t) && /Não há pesquisa na web/.test(t))).toBe(true);
    expect(r.questoes[0].temaTese).toMatch(/tarifa de cadastro/);
    expect(r.temasBase[0].aviso).toMatch(/ainda não foi julgado/);
    expect(r.baseTemasEm).toBeTruthy();
    // precedentes citados: extraídos e conferidos por código, e enviados à IA com a situação oficial
    expect(r.citados!.itens.map((t) => [t.rotulo, t.encontrado, t.fase])).toEqual([['Tema 1.300/STJ', true, 'pendente'], ['IRDR 99/TJPR', null, '']]);
    expect(textos[0]).toMatch(/PRECEDENTES QUALIFICADOS CITADOS[\s\S]*Tema 1\.300\/STJ\. Citado em: recurso especial\. Situação: Afetado/);
  });
  it('questão tratada só num trecho do recurso também traz o tema dela', async () => {
    const { candidatosStj } = await import('../server/analyze');
    const { baseStj } = await import('../server/temasStj');
    // o recurso fala quase só de prescrição (120 temas parecidos); a liquidação prévia ocupa um tópico curto
    const muito = 'O prazo de prescrição do assunto genérico foi mal contado, e o prazo de prescrição não correu. '.repeat(150);
    const topico = 'Da liquidação prévia. O cumprimento individual da sentença coletiva exige liquidação prévia do julgado, requisito indispensável para o ajuizamento. '.repeat(4);
    const l = candidatosStj({ files: [{ name: 'r', role: 'recurso_especial', mimeType: 'text/plain', textPreview: muito + topico + muito }] } as never, (await baseStj())!.indice);
    expect(l.length).toBeLessThanOrEqual(40);
    expect(l.map((t) => t.numero)).toContain('1169');
  });
});
