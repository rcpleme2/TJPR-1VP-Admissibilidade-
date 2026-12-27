// Copia todos os documentos (com subcoleções) de um banco Firestore para outro do mesmo projeto e confere um a um.
// Só lê a origem. Uso: node scripts/copiar-banco.mjs <projeto> <banco de origem> <banco de destino>
import { isDeepStrictEqual } from 'node:util';
import { Firestore } from '@google-cloud/firestore';

const [projectId, origem, destino] = process.argv.slice(2);
if (!projectId || !origem || !destino || origem === destino) {
  console.error('Uso: node scripts/copiar-banco.mjs <projeto> <banco de origem> <banco de destino>');
  process.exit(2);
}
const de = new Firestore({ projectId, databaseId: origem });
const para = new Firestore({ projectId, databaseId: destino });
const LOTE = 8; // documentos de até 1 MB

/** Percorre os documentos aos poucos, inclusive os que só existem como pai de subcoleção. */
async function percorrer(db, fn) {
  const pilha = await db.listCollections();
  while (pilha.length) {
    const refs = await pilha.pop().listDocuments();
    for (let i = 0; i < refs.length; i += LOTE) {
      const grupo = refs.slice(i, i + LOTE);
      const docs = (await db.getAll(...grupo)).filter((d) => d.exists);
      if (docs.length) await fn(docs);
      for (const l of await Promise.all(grupo.map((r) => r.listCollections()))) pilha.push(...l);
    }
  }
}

if ((await para.listCollections()).length) {
  console.log('O banco de destino já tem dados de uma tentativa anterior: eles serão substituídos.');
  for (const c of await para.listCollections()) await para.recursiveDelete(c);
}

let copiados = 0;
await percorrer(de, async (docs) => {
  await Promise.all(docs.map((d) => para.doc(d.ref.path).set(d.data())));
  copiados += docs.length;
  process.stdout.write(`\rCopiados: ${copiados}`);
});
console.log();
if (!copiados) {
  console.error('O banco de origem está vazio ou não pôde ser lido: nada a mudar.');
  process.exit(1);
}

let iguais = 0;
const diferentes = [];
await percorrer(de, async (docs) => {
  const la = await para.getAll(...docs.map((d) => para.doc(d.ref.path)));
  docs.forEach((d, i) => (isDeepStrictEqual(d.data(), la[i].data()) ? iguais++ : diferentes.push(d.ref.path)));
});
let noDestino = 0;
await percorrer(para, async (docs) => void (noDestino += docs.length));

if (diferentes.length || iguais !== noDestino) {
  // só o caminho até a coleção: o identificador pode ser número de processo
  console.error(`A cópia não confere: ${iguais} iguais, ${diferentes.length} diferentes, ${noDestino} no destino. Coleções: ${[...new Set(diferentes.map((p) => p.split('/')[0]))].join(', ')}`);
  process.exit(1);
}
console.log(`Conferido: ${iguais} documentos iguais nos dois bancos.`);
