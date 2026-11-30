/**
 * Especificação do agente (server/agente/especificacao.md): prompts do analista e do verificador e o schema JSON,
 * recortados pelos marcadores do próprio documento. Para atualizar o agente (lei nova, emenda regimental, tema
 * julgado), edite o documento: o servidor o relê a cada inicialização.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Especificacao {
  analista: string;
  verificador: string;
  /** O JSON Schema completo (com $defs analise e verificacao). */
  schema: Record<string, unknown>;
  /** Texto do schema como está no documento (anexado aos prompts). */
  schemaTexto: string;
}

const aqui = path.dirname(fileURLToPath(import.meta.url));

/** Recorta o texto entre <<<INICIO_X>>> e <<<FIM_X>>>. */
export function recortar(doc: string, nome: string): string {
  const ini = doc.indexOf(`<<<INICIO_${nome}>>>`);
  const fim = doc.indexOf(`<<<FIM_${nome}>>>`);
  if (ini < 0 || fim < 0 || fim < ini) throw new Error(`Marcador ${nome} não encontrado na especificação do agente.`);
  return doc.slice(ini + `<<<INICIO_${nome}>>>`.length, fim).trim();
}

export function lerEspecificacao(doc: string): Especificacao {
  const analista = recortar(doc, 'PROMPT_ANALISTA');
  const verificador = recortar(doc, 'PROMPT_VERIFICADOR');
  const bloco = recortar(doc, 'SCHEMA');
  const m = bloco.match(/```json\s*([\s\S]*?)```/);
  const schemaTexto = (m ? m[1] : bloco).trim();
  const schema = JSON.parse(schemaTexto) as Record<string, unknown>;
  const defs = (schema.$defs ?? {}) as Record<string, unknown>;
  if (!defs.analise || !defs.verificacao) throw new Error('O schema da especificação precisa definir "analise" e "verificacao".');
  return { analista, verificador, schema, schemaTexto };
}

let cache: Especificacao | null = null;

/** Em produção o arquivo fica em server/agente (copiado pelo Dockerfile); em desenvolvimento, ao lado deste módulo. */
export function especificacao(): Especificacao {
  if (cache) return cache;
  const candidatos = [path.resolve(aqui, 'especificacao.md'), path.resolve(aqui, '../server/agente/especificacao.md'), path.resolve(process.cwd(), 'server/agente/especificacao.md')];
  for (const c of candidatos) {
    try {
      cache = lerEspecificacao(readFileSync(c, 'utf8'));
      return cache;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  throw new Error('Especificação do agente (server/agente/especificacao.md) não encontrada.');
}
