import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import type { ExameCopilot } from '../lib/filaCopilot';
import { Botao } from './ui';
import { NOME_MOTOR_PAPEL } from './PapeisMotor';
import type { MotorPapel } from '../lib/storage';

interface Props {
  exames: ExameCopilot[];
  semPermissao: boolean;
  onPermitir: () => void;
  onAbrir: (e: ExameCopilot) => void;
  onRepetir: (e: ExameCopilot) => void;
  onRemover: (e: ExameCopilot) => void;
}

const ETAPA: Record<ExameCopilot['etapa'], string> = {
  analista: 'Analista',
  verificador: 'Verificador',
  consolidacao: 'Consolidação',
  pronto: 'Pronto',
  erro: 'Falhou',
};

/** Exames com o Copilot em andamento neste navegador. */
export const FilaCopilotView: React.FC<Props> = ({ exames, semPermissao, onPermitir, onAbrir, onRepetir, onRemover }) => {
  if (!exames.length) return null;
  return (
    <section aria-label="Exames em andamento" className="mb-6 rounded-lg border border-linha-forte bg-folha">
      <header className="flex flex-wrap items-center gap-2 border-b border-linha px-4 py-2.5">
        <h2 className="text-sm font-semibold text-tinta">Exames em andamento</h2>
        <span className="text-[13px] text-tinta-3">conferidos a cada 20 segundos enquanto esta página estiver aberta</span>
        {semPermissao && (
          <Botao tamanho="sm" variante="primario" className="ml-auto" onClick={onPermitir}>
            Permitir acesso à pasta do OneDrive
          </Botao>
        )}
      </header>
      <ul className="divide-y divide-linha">
        {exames.map((e) => (
          <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
            <span className="mt-0.5">
              {e.etapa === 'pronto' ? (
                <CheckCircle2 className="size-4 text-ok" />
              ) : e.etapa === 'erro' ? (
                <AlertTriangle className="size-4 text-obice" />
              ) : (
                <Loader2 className="size-4 animate-spin text-tinta-3" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-tinta">{e.titulo}</p>
              <p className="text-[13px] text-tinta-3">
                {ETAPA[e.etapa]} · analista {NOME_MOTOR_PAPEL[e.papeis.analista as MotorPapel] ?? e.papeis.analista}, verificador{' '}
                {NOME_MOTOR_PAPEL[e.papeis.verificador as MotorPapel] ?? e.papeis.verificador} · <span className="num">{e.id}</span>
              </p>
              {e.mensagem && <p className={`mt-0.5 text-[13px] ${e.etapa === 'erro' ? 'text-obice' : 'text-tinta-2'}`}>{e.mensagem}</p>}
              {e.alertas?.map((a) => (
                <p key={a} className="mt-0.5 text-[13px] text-atencao">
                  {a}
                </p>
              ))}
            </div>
            <div className="flex gap-1.5">
              {e.etapa === 'pronto' && (
                <Botao tamanho="sm" variante="primario" onClick={() => onAbrir(e)}>
                  Abrir resultado
                </Botao>
              )}
              {e.etapa === 'erro' && (
                <Botao tamanho="sm" onClick={() => onRepetir(e)}>
                  <RotateCcw className="size-3.5" />
                  Tentar de novo
                </Botao>
              )}
              <Botao
                tamanho="sm"
                variante="discreto"
                aria-label="Remover da lista"
                title={e.etapa === 'pronto' ? 'Descartar este resultado' : 'Cancelar este exame'}
                onClick={() => (e.etapa === 'pronto' || window.confirm('Cancelar este exame? Os pedidos na pasta do OneDrive são apagados.')) && onRemover(e)}
              >
                <Trash2 className="size-3.5" />
              </Botao>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
