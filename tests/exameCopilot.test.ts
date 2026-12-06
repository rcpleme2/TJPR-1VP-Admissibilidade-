import { describe, expect, it } from 'vitest';
import { erroDoFluxo } from '../src/lib/exameCopilot';

describe('resposta do fluxo do Copilot', () => {
  it('reconhece o aviso de falha gravado pelo fluxo e ignora respostas normais', () => {
    expect(erroDoFluxo('{"erro": "tempo esgotado no agente"}')).toBe('tempo esgotado no agente');
    expect(erroDoFluxo('{"escopo_invalido": false, "recursos": []}')).toBeNull();
    expect(erroDoFluxo('texto livre')).toBeNull();
  });
});
