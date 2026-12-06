/**
 * Base de enunciados da 1ª VP (grupos, enunciados e decisões), compartilhada pela equipe. Fica num único arquivo do
 * armazenamento (Firestore em produção), com número de versão; as alterações passam por uma fila, para duas
 * gravações simultâneas nesta instância não se sobreporem.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  aplicarImportacao,
  BASE_VAZIA,
  DecisaoSchema,
  EnunciadoSchema,
  GrupoSchema,
  validarImportacao,
  type BaseEnunciados,
} from '../shared/enunciados';
import type { Store } from './store/types';

const ARQUIVO = 'enunciados-1vp.json';

export function criarRotasEnunciados(store: Store) {
  let cache: BaseEnunciados | null = null;
  let fila: Promise<unknown> = Promise.resolve();

  async function ler(): Promise<BaseEnunciados> {
    if (cache) return cache;
    const g = await store.arquivos.ler(ARQUIVO);
    cache = g ? { ...BASE_VAZIA, ...(JSON.parse(g.dados.toString('utf8')) as BaseEnunciados) } : { ...BASE_VAZIA };
    return cache;
  }

  /** Lê, altera e grava em sequência; `mudar` devolve a nova base ou lança um erro com status. */
  function alterar(req: Request, mudar: (b: BaseEnunciados) => Omit<BaseEnunciados, 'versao'>): Promise<BaseEnunciados> {
    const p = fila.then(async () => {
      cache = null; // outra instância pode ter gravado
      const atual = await ler();
      const nova: BaseEnunciados = { ...mudar(atual), versao: atual.versao + 1, atualizadoEm: new Date().toISOString(), atualizadoPor: { id: req.usuario!.id, nome: req.usuario!.nome } };
      await store.arquivos.gravar(ARQUIVO, Buffer.from(JSON.stringify(nova)), nova.atualizadoEm!);
      cache = nova;
      return nova;
    });
    fila = p.catch(() => {});
    return p;
  }

  class Recusa extends Error {
    constructor(
      message: string,
      public status = 400,
    ) {
      super(message);
    }
  }
  const responderErro = (res: import('express').Response, e: unknown) =>
    e instanceof Recusa ? res.status(e.status).json({ error: e.message }) : res.status(500).json({ error: 'Não foi possível gravar a base de enunciados.' });

  const r = Router();

  r.get('/', async (_req, res) => res.json({ base: await ler() }));

  /** Importação: valida tudo (formato e relações) antes de gravar; nada é gravado se houver erro. */
  r.post('/importar', async (req, res) => {
    const p = z.object({ dados: z.unknown(), modo: z.enum(['mesclar', 'substituir']) }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Requisição inválida.' });
    if (p.data.modo === 'substituir' && req.usuario!.papel !== 'admin') return res.status(403).json({ error: 'Apenas administradores substituem a base inteira.' });
    try {
      let relatorio: ReturnType<typeof validarImportacao> | null = null;
      const base = await alterar(req, (atual) => {
        relatorio = validarImportacao(p.data.dados, p.data.modo === 'mesclar' ? atual : null);
        if (!relatorio.ok) throw new Recusa('O arquivo tem erros; nada foi importado.', 422);
        return aplicarImportacao(atual, relatorio, p.data.modo);
      });
      res.json({ base, relatorio: { erros: [], avisos: relatorio!.avisos } });
    } catch (e) {
      if (e instanceof Recusa && e.status === 422) {
        const rel = validarImportacao(p.data.dados, p.data.modo === 'mesclar' ? await ler() : null);
        return res.status(422).json({ error: e.message, relatorio: { erros: rel.erros, avisos: rel.avisos } });
      }
      responderErro(res, e);
    }
  });

  const TIPOS = { grupos: GrupoSchema, enunciados: EnunciadoSchema, decisoes: DecisaoSchema } as const;
  type Tipo = keyof typeof TIPOS;
  const tipoValido = (t: string): t is Tipo => t in TIPOS;

  /** Cria ou altera um item (o id vem no corpo; `idAnterior` permite renomear, atualizando as relações). */
  r.put('/:tipo', async (req, res) => {
    const tipo = req.params.tipo;
    if (!tipoValido(tipo)) return res.status(404).json({ error: 'Tipo desconhecido.' });
    const item = TIPOS[tipo].safeParse(req.body?.item);
    if (!item.success) return res.status(400).json({ error: `${item.error.issues[0]?.path.join('.') || 'item'}: ${item.error.issues[0]?.message}` });
    const anterior = typeof req.body?.idAnterior === 'string' ? req.body.idAnterior : item.data.id;
    try {
      const base = await alterar(req, (b) => {
        const lista = b[tipo] as Array<{ id: string }>;
        if (anterior !== item.data.id && lista.some((x) => x.id === item.data.id)) throw new Recusa(`Já existe ${tipo === 'grupos' ? 'grupo' : tipo === 'enunciados' ? 'enunciado' : 'decisão'} com o id ${item.data.id}.`, 409);
        if (tipo !== 'grupos' && !b.grupos.some((g) => g.id === (item.data as { grupo_id: string }).grupo_id)) throw new Recusa('O grupo indicado não existe.');
        if (tipo === 'decisoes') {
          const faltam = (item.data as { enunciados_ids: string[] }).enunciados_ids.filter((x) => !b.enunciados.some((e) => e.id === x));
          if (faltam.length) throw new Recusa(`Enunciado(s) inexistente(s): ${faltam.join(', ')}.`);
        }
        const nova = { ...b, [tipo]: [...lista.filter((x) => x.id !== anterior), item.data] } as BaseEnunciados;
        // renomear: as relações passam para o novo id
        if (anterior !== item.data.id) {
          if (tipo === 'grupos') {
            nova.enunciados = nova.enunciados.map((e) => (e.grupo_id === anterior ? { ...e, grupo_id: item.data.id } : e));
            nova.decisoes = nova.decisoes.map((d) => (d.grupo_id === anterior ? { ...d, grupo_id: item.data.id } : d));
          }
          if (tipo === 'enunciados') nova.decisoes = nova.decisoes.map((d) => ({ ...d, enunciados_ids: d.enunciados_ids.map((x) => (x === anterior ? item.data.id : x)) }));
        }
        return nova;
      });
      res.json({ base });
    } catch (e) {
      responderErro(res, e);
    }
  });

  r.delete('/:tipo/:id', async (req, res) => {
    const { tipo, id } = req.params;
    if (!tipoValido(tipo)) return res.status(404).json({ error: 'Tipo desconhecido.' });
    if (tipo !== 'decisoes' && req.usuario!.papel !== 'admin') return res.status(403).json({ error: 'Apenas administradores excluem grupos e enunciados.' });
    try {
      const base = await alterar(req, (b) => {
        if (!(b[tipo] as Array<{ id: string }>).some((x) => x.id === id)) throw new Recusa('Item não encontrado.', 404);
        if (tipo === 'grupos') {
          const e = b.enunciados.filter((x) => x.grupo_id === id).length;
          const d = b.decisoes.filter((x) => x.grupo_id === id).length;
          if (e || d) throw new Recusa(`O grupo tem ${e} enunciado(s) e ${d} decisão(ões). Mova-os para outro grupo ou exclua-os antes.`, 409);
          return { ...b, grupos: b.grupos.filter((x) => x.id !== id) };
        }
        if (tipo === 'enunciados') {
          // as decisões continuam, só deixam de apontar para o enunciado excluído
          return { ...b, enunciados: b.enunciados.filter((x) => x.id !== id), decisoes: b.decisoes.map((d) => ({ ...d, enunciados_ids: d.enunciados_ids.filter((x) => x !== id) })) };
        }
        return { ...b, decisoes: b.decisoes.filter((x) => x.id !== id) };
      });
      res.json({ base });
    } catch (e) {
      responderErro(res, e);
    }
  });

  return { rotas: r, ler };
}
