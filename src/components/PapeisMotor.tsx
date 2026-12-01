import React, { useEffect, useState } from 'react';
import { FolderOpen, FolderX } from 'lucide-react';
import type { ConfigMotor, MotorPapel } from '../lib/storage';
import { copilotDisponivel, escolherPasta, esquecerPasta, pastaSalva, temPermissao } from '../lib/filaCopilot';
import { Ajuda, Botao, campo, Rotulo } from './ui';

interface Props {
  config: ConfigMotor;
  onConfig: (c: ConfigMotor) => void;
  onPasta?: (h: FileSystemDirectoryHandle | null) => void;
}

export const NOME_MOTOR_PAPEL: Record<MotorPapel, string> = { claude: 'Claude', gemini: 'Gemini', gpt: 'GPT', copilot: 'Copilot (pasta do OneDrive)' };
const OPCOES: MotorPapel[] = ['claude', 'gemini', 'gpt', 'copilot'];

/** Quem faz cada papel do agente e, quando o Copilot entra, a pasta sincronizada do OneDrive. */
export const PapeisMotor: React.FC<Props> = ({ config, onConfig, onPasta }) => {
  const usaCopilot = config.papeis.analista === 'copilot' || config.papeis.verificador === 'copilot';
  const [pasta, setPasta] = useState<{ nome: string; ok: boolean } | null>(null);
  const [erro, setErro] = useState<string>();
  const disponivel = copilotDisponivel();

  useEffect(() => {
    if (!usaCopilot) return;
    pastaSalva().then(async (h) => setPasta(h ? { nome: h.name, ok: await temPermissao(h) } : null));
  }, [usaCopilot]);

  const mudar = (papel: 'analista' | 'verificador', m: MotorPapel) =>
    onConfig({ ...config, papeis: { ...config.papeis, [papel]: m }, ...(m !== 'copilot' ? { provider: m } : {}) });

  const escolher = async () => {
    setErro(undefined);
    try {
      const h = await escolherPasta();
      setPasta({ nome: h.name, ok: true });
      onPasta?.(h);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErro((e as Error).message);
    }
  };
  const liberar = async () => {
    const h = await pastaSalva();
    if (h && (await temPermissao(h, true))) {
      setPasta({ nome: h.name, ok: true });
      onPasta?.(h);
    }
  };

  return (
    <div className="space-y-4 border-b border-linha pb-5">
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-tinta-2">Quem faz cada papel</p>
        <div className="grid grid-cols-2 gap-3">
          {(['analista', 'verificador'] as const).map((papel) => (
            <div key={papel}>
              <Rotulo htmlFor={`papel-${papel}`}>{papel === 'analista' ? 'Analista' : 'Verificador'}</Rotulo>
              <select id={`papel-${papel}`} className={campo} value={config.papeis[papel]} onChange={(e) => mudar(papel, e.target.value as MotorPapel)}>
                {OPCOES.map((o) => (
                  <option key={o} value={o}>
                    {NOME_MOTOR_PAPEL[o]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <Ajuda>
          Os papéis podem ser de motores diferentes: um verificador de outro fornecedor tende a não repetir os mesmos erros do analista. A pesquisa nas fontes oficiais pela API só existe no
          Claude; o Copilot pesquisa pelo próprio agente.
        </Ajuda>
      </div>

      {usaCopilot && (
        <div className="rounded-md border border-linha-forte bg-folha p-3 text-[13px] text-tinta-2">
          <p className="font-medium text-tinta">Pasta do Copilot no OneDrive</p>
          {!disponivel ? (
            <p className="mt-1 text-atencao">
              Este navegador (ou o painel lateral da extensão) não permite acessar pastas do computador. Use o sistema numa aba comum do Chrome ou do Edge para exames com o Copilot.
            </p>
          ) : (
            <>
              <p className="mt-1">
                O sistema grava os pedidos em <span className="num">entrada/</span> e lê as respostas em <span className="num">saida/</span>, dentro da pasta escolhida, que deve estar sincronizada com o
                OneDrive em que roda o fluxo do Copilot Studio (veja o guia em docs/copilot-studio.md).
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {pasta ? (
                  <span className="num text-tinta">
                    {pasta.nome}
                    {!pasta.ok && <span className="text-atencao"> (sem permissão nesta sessão)</span>}
                  </span>
                ) : (
                  <span className="text-atencao">Nenhuma pasta escolhida.</span>
                )}
                <Botao tamanho="sm" onClick={escolher}>
                  <FolderOpen className="size-3.5" />
                  {pasta ? 'Trocar pasta' : 'Escolher pasta'}
                </Botao>
                {pasta && !pasta.ok && (
                  <Botao tamanho="sm" onClick={liberar}>
                    Permitir acesso
                  </Botao>
                )}
                {pasta && (
                  <Botao
                    tamanho="sm"
                    variante="discreto"
                    onClick={async () => {
                      await esquecerPasta();
                      setPasta(null);
                      onPasta?.(null);
                    }}
                  >
                    <FolderX className="size-3.5" />
                    Esquecer
                  </Botao>
                )}
              </div>
              {erro && <Ajuda className="text-obice">{erro}</Ajuda>}
              <p className="mt-2 text-tinta-3">
                Com o Copilot, o exame segue em segundo plano: o sistema confere a pasta a cada 20 segundos enquanto estiver aberto e avisa quando o resultado estiver pronto. Sem dados de uso, o custo
                da etapa do Copilot não é calculado.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
