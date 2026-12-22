/**
 * O Express 4 não acompanha a promessa das rotas assíncronas: um erro do banco virava rejeição não tratada e derrubava o
 * processo, com os exames dos outros usuários em curso. Aqui a promessa rejeitada passa ao tratador de erros da rota.
 * Importar antes de criar as rotas. (No Express 5 isto é nativo e este arquivo pode sair.)
 */
import { createRequire } from 'node:module';
import type { NextFunction, Request, Response } from 'express';

const Layer = createRequire(import.meta.url)('express/lib/router/layer.js') as {
  prototype: { handle: (req: Request, res: Response, next: NextFunction) => unknown; handle_request: (req: Request, res: Response, next: NextFunction) => void };
};

Layer.prototype.handle_request = function (req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next(); // tratador de erro: não atende requisições
  try {
    const r = fn(req, res, next) as { catch?: (f: (e: unknown) => void) => unknown } | undefined;
    if (r && typeof r.catch === 'function') r.catch((e) => next(e ?? new Error('Erro na rota.')));
  } catch (e) {
    next(e);
  }
};
