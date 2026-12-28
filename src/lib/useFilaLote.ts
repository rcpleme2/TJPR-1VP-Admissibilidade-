import { useEffect, useMemo, useRef, useState } from 'react';
import type { Provedor } from '../types/admissibility';
import { assistente, type ParametrosAssistente } from './api';
import { criarFila, emCurso, type FilaLote } from './filaLote';
import { nuvem } from './nuvem';
import { guardarPecas } from './pecasLocais';

interface Opcoes {
  usuarioId?: string;
  chave: () => string | undefined;
  /** Níveis e prompts em vigor na hora de cada envio. */
  parametros: () => Pick<ParametrosAssistente, 'model' | 'modelos' | 'prompts'>;
  naTela: (casoId: string) => boolean;
  aoMudarRegistros: () => void;
}

/** Fila do lote por pasta: vive enquanto a página está aberta, em qualquer tela. */
export function useFilaLote(o: Opcoes): FilaLote {
  const op = useRef(o);
  op.current = o;
  const [, atualizar] = useState(0);
  const chaveLocal = `tjpr-fila-lote-${o.usuarioId ?? ''}`;
  const fila = useMemo(
    () =>
      criarFila({
        enviar: (etapa, files, questoes) => assistente.enviarPasta(etapa, { provider: 'claude' as Provedor, ...op.current.parametros(), apiKey: op.current.chave(), files, instrucoes: '', questoes }),
        consultar: (lotes) => assistente.consultarPasta(lotes, op.current.chave()),
        cancelar: (lote) => assistente.cancelarLote(lote, op.current.chave()),
        // sempre como outro recurso, se o número já tiver registro: a pessoa foi avisada na lista
        criarCaso: (dados, restrito) => nuvem.casos.criar(dados, true, restrito),
        obterCaso: nuvem.casos.obter,
        atualizarCaso: nuvem.casos.atualizar,
        guardarPecas: (id, files) => void (op.current.usuarioId && guardarPecas(op.current.usuarioId, id, files)),
        naTela: (id) => op.current.naTela(id),
        aoMudarRegistros: () => op.current.aoMudarRegistros(),
        ler: () => {
          try {
            return localStorage.getItem(chaveLocal);
          } catch {
            return null;
          }
        },
        gravar: (v) => {
          try {
            localStorage.setItem(chaveLocal, v);
          } catch {
            /* sem armazenamento: a fila vale só enquanto a página estiver aberta */
          }
        },
      }),
    [chaveLocal],
  );
  useEffect(() => fila.assinar(() => atualizar((n) => n + 1)), [fila]);
  useEffect(() => {
    fila.ligar();
    return () => fila.parar();
  }, [fila]);

  const ativa = Boolean(o.usuarioId) && fila.estado().processos.some(emCurso);
  useEffect(() => {
    if (!ativa) return;
    void fila.rodar();
    const t = setInterval(() => void fila.rodar(), 60_000);
    return () => clearInterval(t);
  }, [ativa, fila]);

  useEffect(() => {
    const outraAba = (e: StorageEvent) => e.key === chaveLocal && fila.sincronizar();
    // as peças ainda serão usadas: avisa antes de fechar a página
    const aoSair = (e: BeforeUnloadEvent) => {
      if (fila.estado().processos.some((p) => fila.pecas(p.id) && (p.situacao === 'enviar' || (p.situacao === 'aguardando' && p.etapa === 'inicio')))) e.preventDefault();
    };
    window.addEventListener('storage', outraAba);
    window.addEventListener('beforeunload', aoSair);
    return () => {
      window.removeEventListener('storage', outraAba);
      window.removeEventListener('beforeunload', aoSair);
    };
  }, [fila, chaveLocal]);
  return fila;
}
