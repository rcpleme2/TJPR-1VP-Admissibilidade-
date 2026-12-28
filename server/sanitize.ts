import { detectarInjecao, type AlertaInjecao } from '../shared/injecao';

/**
 * Mitigação (PARCIAL) de prompt injection em texto fornecido pelo usuário: aponta instruções à IA (shared/injecao.ts)
 * e neutraliza delimitadores e caracteres invisíveis. PDFs enviados no original (escaneados) não são inspecionados
 * aqui: o modelo é instruído a reportá-los em "alertasManipulacao".
 * A defesa real é arquitetural: delimitadores, instrução de sistema, validação de schema
 * na saída e revisão humana obrigatória da minuta.
 */

export function sanitizeUntrustedInput(raw: string, documento?: string): { sanitized: string; alertas: AlertaInjecao[] } {
  if (!raw) return { sanitized: '', alertas: [] };
  const bruto = String(raw);
  // a detecção vê o texto original (ela própria ignora os invisíveis e avisa que existem)
  const alertas = detectarInjecao(bruto, documento);
  // caracteres invisíveis, de controle e de direção saem ANTES: senão, um delimitador partido por eles passaria
  let text = bruto.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '');

  // impede que o conteúdo "feche" as tags de delimitação ou imite marcadores de sistema
  // (repetições limitadas: sem sobreposição que faça o motor voltar atrás em textos longos)
  text = text
    .replace(/<\s{0,20}\/?\s{0,20}UNTRUSTED_[^<>]{0,300}>?/gi, '[DELIMITADOR_REMOVIDO]')
    .replace(/\[SYSTEM\]/gi, '[TEXTO]')
    .replace(/\[AI_STUDIO_METADATA[^[\]]{0,500}\]/gi, '[TEXTO]');

  return { sanitized: text, alertas };
}

/** Remove segredos que possam aparecer em mensagens de erro de provedores. */
export function redigirSegredos(msg: string): string {
  return msg
    .replace(/AIza[0-9A-Za-z_\-]{20,}/g, '[chave]')
    .replace(/sk-[A-Za-z0-9_\-]{16,}/g, '[chave]')
    .replace(/(api[_-]?key["':= ]+)[^\s"']{8,}/gi, '$1[chave]')
    .slice(0, 300);
}
