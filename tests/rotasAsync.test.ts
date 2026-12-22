import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { createApp } from '../server/index';
import { criarSessao, hashSenha } from '../server/auth';
import { criarStoreMemoria } from '../server/store/memory';

it('erro do banco atinge só o pedido: responde 500 e o servidor segue atendendo', async () => {
  const store = criarStoreMemoria();
  const senhaHash = await hashSenha('senha-de-teste-1');
  const agora = new Date().toISOString();
  await store.usuarios.criar({ id: 'u1', email: 'a@b.br', nome: 'Teste', papel: 'admin', ativo: true, senhaHash, criadoEm: agora, atualizadoEm: agora });
  store.casos.listar = async () => {
    throw new Error('banco indisponível');
  };
  const srv = createApp(store).listen(0, '127.0.0.1');
  await new Promise((ok) => srv.once('listening', ok));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const headers = { cookie: `sid=${criarSessao('u1', senhaHash)}` };
  const r = await fetch(`${url}/api/casos`, { headers });
  expect(r.status).toBe(500);
  expect(JSON.stringify(await r.json())).not.toContain('banco indisponível');
  expect((await fetch(`${url}/api/health`)).status).toBe(200);
  srv.close();
});
