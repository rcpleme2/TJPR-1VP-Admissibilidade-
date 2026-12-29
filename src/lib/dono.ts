/**
 * De quem são os dados guardados neste navegador. Quando entra outra conta, o que era da anterior (chaves de API,
 * instruções, prompts editados e a pasta do Copilot) é apagado, e a página deve ser recarregada para esvaziar a memória.
 */
import { apagarDadosDaConta } from './storage';
import { esquecerPasta } from './filaCopilot';
import { guardarChavesNaExtensao } from './extensao';

const K_DONO = 'tjpr1vp:dono';

/** true = a conta mudou e os dados da anterior foram apagados: recarregar a página antes de continuar. */
export async function trocarDono(id: string): Promise<boolean> {
  let anterior: string | null;
  try {
    anterior = localStorage.getItem(K_DONO);
    localStorage.setItem(K_DONO, id);
  } catch {
    return false; // sem armazenamento, não há nada guardado de ninguém
  }
  if (!anterior || anterior === id) return false;
  apagarDadosDaConta();
  guardarChavesNaExtensao(null);
  await esquecerPasta().catch(() => undefined);
  return true;
}
