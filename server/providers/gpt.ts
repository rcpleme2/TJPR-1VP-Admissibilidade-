import { postJson } from './http';
import { ProviderError, type EntradaProvedor, type Provedorlike } from './types';

export const gpt: Provedorlike = {
  id: 'gpt',
  async executar({ apiKey, model, system, partes, jsonSchema, signal, aoUsar }: EntradaProvedor) {
    const content = partes.map((p) =>
      p.kind === 'text'
        ? { type: 'text', text: p.text }
        : { type: 'file', file: { filename: p.name, file_data: `data:application/pdf;base64,${p.base64}` } },
    );
    const data = await postJson(
      'gpt',
      'https://api.openai.com/v1/chat/completions',
      { authorization: `Bearer ${apiKey}` },
      {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        response_format: jsonSchema ? { type: 'json_schema', json_schema: { name: 'analise_admissibilidade', strict: false, schema: jsonSchema } } : { type: 'json_object' },
      },
      signal,
    );
    const us = data?.usage;
    if (us) {
      const cache = us.prompt_tokens_details?.cached_tokens ?? 0;
      aoUsar?.({ entrada: (us.prompt_tokens ?? 0) - cache, saida: us.completion_tokens ?? 0, cacheLido: cache });
    }
    const choice = data?.choices?.[0];
    if (choice?.message?.refusal) throw new ProviderError('GPT: o modelo recusou a solicitação.', 502, false);
    if (choice?.finish_reason === 'length') throw new ProviderError('GPT: resposta truncada por limite de tokens.', 502, false);
    const texto = choice?.message?.content;
    if (!texto) throw new ProviderError('GPT: resposta vazia.', 502, false);
    return texto;
  },
};
