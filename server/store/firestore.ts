import crypto from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { chaveBase } from '../../shared/precedentes';
import { casoDaPessoa, chaveUnica, type AcessoRegistrado, type Caso, type CasoResumo, type EntradaHistorico, type RegistroDados } from '../../shared/registro';
import type { Decisao } from '../../shared/decisoes';
import type { Alteracao } from '../../shared/trilha';
import { MAX_HISTORICO, resumoDe, type EntradaBaseNuvem, type Store, type Usuario } from './types';

const soDigitos = (s: string) => s.replace(/\D/g, '');
const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 40);
const pad = (n: number) => String(n).padStart(6, '0');

/**
 * Persistência no Firestore (modo nativo). Cada registro é um documento com os metadados indexáveis
 * e os dados extraídos serializados em `dadosJson` (campo SEM índice: ver scripts/deploy-cloudrun.sh).
 *  usuarios/{id}            emails/{email}      (trava de unicidade)
 *  casos/{id}               numeros/{digitos}   (trava: um registro por recurso; o 2º do processo usa {digitos}-r2)
 *  casos/{id}/acessos/{auto}  (quem abriu o registro e quando)
 *  casos/{id}/historico/{versão com 6 dígitos}  base/{hash da chave}
 *  decisoes/{id do registro}  (banco de decisões aprovadas; conteúdo em `dadosJson`, sem índice)
 *  arquivos/{nome} e arquivos/{nome}/partes/{6 dígitos}  (cópia da base de temas do STJ)
 *  pecas/{id do registro} e pecas/{id}/pedacos/{6 dígitos}  (texto anonimizado das peças, compactado, com validade em `expiraEm`)
 *  sistema/{nome}  (configuração pequena, ex.: chave geral cifrada e consumo do mês; conteúdo em `dadosJson`, sem índice)
 */
/**
 * Id do documento de um arquivo: o Firestore lê "/" como separador de coleção e documento, então "juris-stj/indice.json.gz"
 * vira "juris-stj__indice.json.gz". Nomes sem barra (ex.: "temas-stj.csv.gz") não mudam.
 */
export const idArquivo = (nome: string) => nome.replace(/\//g, '__');

const CAMPOS_RESUMO: Array<keyof CasoResumo> = ['id', 'numeroProcesso', 'materia', 'status', 'versao', 'criadoPor', 'criadoEm', 'atualizadoPor', 'atualizadoEm', 'recurso', 'acesso', 'processando'];

export async function criarStoreFirestore(projectId?: string): Promise<Store> {
  const { Firestore, Timestamp } = await import('@google-cloud/firestore');
  const db: Firestore = new Firestore({ projectId, ignoreUndefinedProperties: true });

  const paraCaso = (d: FirebaseFirestore.DocumentData): Caso => {
    const { dadosJson, numeroNormalizado: _n, ...resto } = d;
    return { ...(resto as CasoResumo), dados: JSON.parse(dadosJson) as RegistroDados };
  };
  const paraResumo = (d: FirebaseFirestore.DocumentData): CasoResumo => {
    const { dadosJson: _j, numeroNormalizado: _n, ...resto } = d;
    return resto as CasoResumo;
  };
  const gravavel = (c: Caso) => ({ ...resumoDe(c), numeroNormalizado: soDigitos(c.numeroProcesso), dadosJson: JSON.stringify(c.dados) });
  const histDoc = (c: Caso, resumo: string[], alteracoes?: Alteracao[]) => ({ versao: c.versao, por: c.atualizadoPor, em: c.atualizadoEm, resumo, ...(alteracoes?.length ? { alteracoes } : {}), dadosJson: JSON.stringify(c.dados) });

  const PARTE = 900 * 1024;
  const apagarPecas = async (ref: FirebaseFirestore.DocumentReference) => void (await db.recursiveDelete(ref));

  /** `doc()` aceita caminhos: um id com "/" abriria um subdocumento (ex.: o histórico de um registro restrito). */
  const idValido = (id: string) => /^[\w-]{1,128}$/.test(id);

  return {
    usuarios: {
      async contar() {
        const r = await db.collection('usuarios').count().get();
        return r.data().count;
      },
      async porId(id) {
        const d = await db.collection('usuarios').doc(id).get();
        return d.exists ? (d.data() as Usuario) : null;
      },
      async porEmail(email) {
        const q = await db.collection('usuarios').where('email', '==', email).limit(1).get();
        return q.empty ? null : (q.docs[0].data() as Usuario);
      },
      async listar() {
        const q = await db.collection('usuarios').get();
        return q.docs.map((d) => d.data() as Usuario).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      },
      async criar(u) {
        return db.runTransaction(async (tx) => {
          const trava = db.collection('emails').doc(hash(u.email));
          if ((await tx.get(trava)).exists) return { ok: false as const, motivo: 'email_duplicado' as const };
          tx.set(trava, { userId: u.id });
          tx.set(db.collection('usuarios').doc(u.id), u);
          return { ok: true as const };
        });
      },
      async atualizar(id, patch) {
        const ref = db.collection('usuarios').doc(id);
        return db.runTransaction(async (tx) => {
          const d = await tx.get(ref);
          if (!d.exists) return null;
          const novo = { ...(d.data() as Usuario), ...patch, atualizadoEm: new Date().toISOString() };
          tx.set(ref, novo);
          return novo;
        });
      },
    },
    casos: {
      async listar(limite) {
        // só os metadados: sem isto, cada linha da lista traria o exame inteiro
        const q = await db.collection('casos').orderBy('atualizadoEm', 'desc').select(...CAMPOS_RESUMO).limit(limite).get();
        return q.docs.map((d) => paraResumo(d.data()));
      },
      async listarDaPessoa(id) {
        // sem orderBy: filtro e ordem juntos exigiriam um índice composto no Firestore
        const col = db.collection('casos').select(...CAMPOS_RESUMO);
        const [dela, abertos] = await Promise.all([col.where('criadoPor.id', '==', id).get(), col.where('acesso.autorizados', 'array-contains', id).get()]);
        const todos = new Map([...dela.docs, ...abertos.docs].map((d) => [d.id, paraResumo(d.data())]));
        return [...todos.values()].filter((c) => casoDaPessoa(c, id)).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
      },
      async obter(id) {
        if (!idValido(id)) return null;
        const d = await db.collection('casos').doc(id).get();
        return d.exists ? paraCaso(d.data()!) : null;
      },
      async criar(caso) {
        const num = chaveUnica(caso);
        return db.runTransaction(async (tx) => {
          const trava = db.collection('numeros').doc(num);
          const t = await tx.get(trava);
          if (t.exists) {
            const ex = await tx.get(db.collection('casos').doc(t.data()!.casoId));
            if (ex.exists) return { ok: false as const, motivo: 'numero_duplicado' as const, existente: paraResumo(ex.data()!) };
          }
          tx.set(trava, { casoId: caso.id });
          tx.set(db.collection('casos').doc(caso.id), gravavel(caso));
          tx.set(db.collection('casos').doc(caso.id).collection('historico').doc(pad(caso.versao)), histDoc(caso, ['Registro criado']));
          return { ok: true as const, caso };
        });
      },
      async atualizar(id, baseVersao, montar) {
        const ref = db.collection('casos').doc(id);
        return db.runTransaction(async (tx) => {
          const d = await tx.get(ref);
          if (!d.exists) return { ok: false as const, motivo: 'nao_encontrado' as const };
          const atual = paraCaso(d.data()!);
          if (atual.versao !== baseVersao) return { ok: false as const, motivo: 'conflito' as const, atual: resumoDe(atual) };
          const m = montar(atual);
          if (!m) return { ok: true as const, caso: atual };
          const velho = chaveUnica(atual);
          const novo = chaveUnica(m.caso);
          if (novo !== velho) {
            const trava = db.collection('numeros').doc(novo);
            const t = await tx.get(trava);
            if (t.exists && t.data()!.casoId !== id) {
              const ex = await tx.get(db.collection('casos').doc(t.data()!.casoId));
              if (ex.exists) return { ok: false as const, motivo: 'numero_duplicado' as const, existente: paraResumo(ex.data()!) };
            }
            tx.set(trava, { casoId: id });
            tx.delete(db.collection('numeros').doc(velho));
          }
          tx.set(ref, gravavel(m.caso));
          tx.set(ref.collection('historico').doc(pad(m.caso.versao)), histDoc(m.caso, m.resumo, m.alteracoes));
          if (m.caso.versao > MAX_HISTORICO) tx.delete(ref.collection('historico').doc(pad(m.caso.versao - MAX_HISTORICO)));
          return { ok: true as const, caso: m.caso };
        });
      },
      async excluir(id) {
        if (!idValido(id)) return false;
        const ref = db.collection('casos').doc(id);
        const d = await ref.get();
        if (!d.exists) return false;
        const num = d.data()!.numeroProcesso ? chaveUnica(d.data() as CasoResumo) : '';
        await db.recursiveDelete(ref);
        // só libera o número se ele ainda aponta para este registro
        if (num) {
          const trava = db.collection('numeros').doc(num);
          await db.runTransaction(async (tx) => {
            const t = await tx.get(trava);
            if (t.exists && t.data()!.casoId === id) tx.delete(trava);
          });
        }
        return true;
      },
      async historico(id) {
        const q = await db.collection('casos').doc(id).collection('historico').orderBy('versao', 'desc').limit(MAX_HISTORICO).get();
        return q.docs.map((d) => {
          const { dadosJson: _j, ...h } = d.data();
          return h as EntradaHistorico;
        });
      },
      async versao(id, versao) {
        const d = await db.collection('casos').doc(id).collection('historico').doc(pad(versao)).get();
        return d.exists ? (JSON.parse(d.data()!.dadosJson) as RegistroDados) : null;
      },
      async definirAcesso(id, acesso) {
        const ref = db.collection('casos').doc(id);
        return db.runTransaction(async (tx) => {
          if (!(await tx.get(ref)).exists) return false;
          tx.update(ref, { acesso });
          return true;
        });
      },
      async registrarAcesso(id, a) {
        await db.collection('casos').doc(id).collection('acessos').add(a);
      },
      async acessos(id, limite) {
        const q = await db.collection('casos').doc(id).collection('acessos').orderBy('em', 'desc').limit(limite).get();
        return q.docs.map((d) => d.data() as AcessoRegistrado);
      },
    },
    // arquivos/{nome} guarda os metadados; arquivos/{nome}/partes/{i} os bytes, em partes de até 900 KB
    // (limite de 1 MiB por documento). Tudo é gravado num único lote, para nunca misturar versões.
    arquivos: {
      async ler(nome) {
        const ref = db.collection('arquivos').doc(idArquivo(nome));
        const meta = await ref.get();
        if (!meta.exists) return null;
        const { em, partes } = meta.data() as { em: string; partes: number };
        const docs = await ref.collection('partes').get();
        const porId = new Map(docs.docs.map((d) => [d.id, d.data().dados as Buffer]));
        const pedacos: Buffer[] = [];
        for (let i = 0; i < partes; i++) {
          const p = porId.get(pad(i));
          if (!p) return null;
          pedacos.push(Buffer.from(p));
        }
        return { dados: Buffer.concat(pedacos), em };
      },
      async gravar(nome, dados, em) {
        const ref = db.collection('arquivos').doc(idArquivo(nome));
        const n = Math.max(1, Math.ceil(dados.length / PARTE));
        const existentes = await ref.collection('partes').get();
        const lote = db.batch();
        for (let i = 0; i < n; i++) lote.set(ref.collection('partes').doc(pad(i)), { dados: dados.subarray(i * PARTE, (i + 1) * PARTE) });
        existentes.docs.filter((d) => Number(d.id) >= n).forEach((d) => lote.delete(d.ref));
        lote.set(ref, { em, partes: n, tamanho: dados.length });
        await lote.commit();
      },
    },
    // cada pedaço leva o próprio `expiraEm`, para aceitar uma política de TTL do banco, se um dia for ligada
    pecas: {
      async ler(id, agora = new Date()) {
        const ref = db.collection('pecas').doc(id);
        const meta = await ref.get();
        if (!meta.exists) return null;
        const { em, expiraEm, partes } = meta.data() as { em: string; expiraEm: FirebaseFirestore.Timestamp; partes: number };
        if (expiraEm.toMillis() <= agora.getTime()) return null;
        const docs = await ref.collection('pedacos').get();
        // conta só os pedaços desta gravação; faltando algum, é como se não houvesse nada
        const daqui = docs.docs.filter((d) => d.data().em === em);
        if (daqui.length !== partes) return null;
        return { dados: Buffer.concat(daqui.map((d) => Buffer.from(d.data().dados as Buffer))), em, expiraEm: expiraEm.toDate().toISOString() };
      },
      async gravar(id, p) {
        const ref = db.collection('pecas').doc(id);
        const n = Math.max(1, Math.ceil(p.dados.length / PARTE));
        const expiraEm = Timestamp.fromDate(new Date(p.expiraEm));
        const antigos = await ref.collection('pedacos').listDocuments();
        const lote = db.batch();
        for (let i = 0; i < n; i++) lote.set(ref.collection('pedacos').doc(pad(i)), { dados: p.dados.subarray(i * PARTE, (i + 1) * PARTE), em: p.em, expiraEm });
        antigos.filter((d) => Number(d.id) >= n).forEach((d) => lote.delete(d));
        lote.set(ref, { em: p.em, expiraEm, partes: n, tamanho: p.dados.length });
        await lote.commit();
      },
      excluir: (id) => apagarPecas(db.collection('pecas').doc(id)),
      async limpar(agora = new Date()) {
        const q = await db.collection('pecas').where('expiraEm', '<=', Timestamp.fromDate(agora)).select().limit(200).get();
        for (const d of q.docs) await apagarPecas(d.ref);
        return q.size;
      },
    },
    async espaco() {
      const somar = async (colecao: string) => {
        const q = await db.collection(colecao).select('tamanho').get();
        return { itens: q.size, bytes: q.docs.reduce((t, d) => t + (Number(d.data().tamanho) || 0), 0) };
      };
      const [pecas, bases] = await Promise.all([somar('pecas'), somar('arquivos')]);
      return { pecas, bases };
    },
    sistema: {
      async ler(nome) {
        const d = await db.collection('sistema').doc(nome).get();
        return d.exists ? JSON.parse((d.data() as { dadosJson: string }).dadosJson) : null;
      },
      async alterar(nome, f) {
        const ref = db.collection('sistema').doc(nome);
        return db.runTransaction(async (tx) => {
          const d = await tx.get(ref);
          const r = f(d.exists ? JSON.parse((d.data() as { dadosJson: string }).dadosJson) : null);
          if (r.valor !== undefined) tx.set(ref, { dadosJson: JSON.stringify(r.valor) });
          return r.resultado;
        });
      },
    },
    decisoes: {
      async listar() {
        const q = await db.collection('decisoes').get();
        return q.docs.map((d) => JSON.parse(d.data().dadosJson) as Decisao);
      },
      async obter(id) {
        if (!idValido(id)) return null;
        const d = await db.collection('decisoes').doc(id).get();
        return d.exists ? (JSON.parse(d.data()!.dadosJson) as Decisao) : null;
      },
      async salvar(d) {
        await db.collection('decisoes').doc(d.id).set({ id: d.id, aprovadoEm: d.aprovadoEm, dadosJson: JSON.stringify(d) });
      },
      async atualizar(d) {
        const ref = db.collection('decisoes').doc(d.id);
        return db.runTransaction(async (tx) => {
          if (!(await tx.get(ref)).exists) return false;
          tx.set(ref, { id: d.id, aprovadoEm: d.aprovadoEm, dadosJson: JSON.stringify(d) });
          return true;
        });
      },
      async excluir(id) {
        if (!idValido(id)) return false;
        const ref = db.collection('decisoes').doc(id);
        if (!(await ref.get()).exists) return false;
        await ref.delete();
        return true;
      },
    },
    base: {
      async listar() {
        const q = await db.collection('base').get();
        return q.docs.map((d) => d.data() as EntradaBaseNuvem);
      },
      async salvar(e) {
        await db.collection('base').doc(hash(chaveBase(e))).set(e);
      },
      async excluir(chave) {
        await db.collection('base').doc(hash(chave)).delete();
      },
    },
  };
}
