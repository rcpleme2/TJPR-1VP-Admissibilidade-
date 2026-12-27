import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, FolderX, Loader2, PlugZap } from 'lucide-react';
import type { ConfigMotor, MotorPapel } from '../lib/storage';
import { copilotDisponivel, escolherPasta, esquecerPasta, pastaSalva, type PastaCopilot } from '../lib/filaCopilot';
import { Ajuda, Botao, campo, Rotulo } from './ui';

interface Props {
  config: ConfigMotor;
  onConfig: (c: ConfigMotor) => void;
  onPasta?: (h: PastaCopilot | null) => void;
}

export const NOME_MOTOR_PAPEL: Record<MotorPapel | 'nenhum', string> = { claude: 'Claude', gemini: 'Gemini', gpt: 'GPT', copilot: 'Copilot (pasta do OneDrive)', nenhum: 'Nenhum (só o analista)' };
const OPCOES: MotorPapel[] = ['claude', 'gemini', 'gpt', 'copilot'];

/** Quem faz cada papel do agente e, quando o Copilot entra, a pasta sincronizada do OneDrive. */
export const PapeisMotor: React.FC<Props> = ({ config, onConfig, onPasta }) => {
  const usaCopilot = config.papeis.analista === 'copilot' || config.papeis.verificador === 'copilot';
  const [pasta, setPasta] = useState<{ nome: string; ok: boolean } | null>(null);
  const [erro, setErro] = useState<string>();
  const [teste, setTeste] = useState<{ estado: 'aguardando' | 'ok' | 'falha'; texto: string } | null>(null);
  const testeRef = useRef(0);
  useEffect(() => () => void (testeRef.current = -1), []);

  /**
   * Grava entrada/teste-<id>.md com um pedido mínimo e espera saida/teste-<id>.json por até 15 minutos: mostra se o
   * fluxo do Copilot está disparando, sem gastar um exame de verdade.
   */
  const testar = async () => {
    const h = await pastaSalva();
    if (!h || !(await h.permitido(true).catch(() => false))) return setTeste({ estado: 'falha', texto: 'Sem acesso à pasta.' });
    const meu = ++testeRef.current;
    const id = `teste-${Date.now().toString(36)}`;
    const inicio = Date.now();
    try {
      await h.gravar(
        `${id}.md`,
        `# Pedido ${id}\n\nTeste de conexão do sistema de admissibilidade. Não há autos nem análise a fazer.\nResponda somente com este JSON, sem nada antes ou depois: {"teste": "ok"}\n`,
      );
    } catch (e) {
      return setTeste({ estado: 'falha', texto: `Não foi possível gravar na pasta: ${(e as Error).message}` });
    }
    while (testeRef.current === meu) {
      const min = Math.floor((Date.now() - inicio) / 60_000);
      setTeste({ estado: 'aguardando', texto: `Pedido ${id}.md gravado em entrada/. Aguardando ${id}.json em saida/ (${min} min)…` });
      const r = await h.ler(`${id}.json`).catch(() => null);
      if (r !== null) {
        await h.limpar(id).catch(() => {});
        const seg = Math.round((Date.now() - inicio) / 1000);
        const okJson = /"teste"\s*:\s*"ok"/.test(r);
        return setTeste({
          estado: okJson ? 'ok' : 'falha',
          texto: okJson ? `O fluxo respondeu em ${seg < 120 ? `${seg} s` : `${Math.round(seg / 60)} min`}. A integração está funcionando.` : `O fluxo respondeu, mas fora do formato pedido: ${r.slice(0, 200)}`,
        });
      }
      if (Date.now() - inicio > 15 * 60_000) {
        return setTeste({
          estado: 'falha',
          texto: `Sem resposta em 15 minutos. Confira no OneDrive pela web se ${id}.md chegou em entrada/ e, no Power Automate, o histórico de execuções do fluxo (veja "Quando o fluxo não roda" no guia).`,
        });
      }
      await new Promise((ok) => setTimeout(ok, 10_000));
    }
  };
  const disponivel = copilotDisponivel();

  useEffect(() => {
    if (!usaCopilot) return;
    pastaSalva().then(async (h) => setPasta(h ? { nome: h.nome, ok: await h.permitido().catch(() => false) } : null));
  }, [usaCopilot]);

  const mudar = (papel: 'analista' | 'verificador', m: MotorPapel | 'nenhum') =>
    onConfig({ ...config, papeis: { ...config.papeis, [papel]: m }, ...(m !== 'copilot' && m !== 'nenhum' ? { provider: m } : {}) });

  const escolher = async () => {
    setErro(undefined);
    try {
      const h = await escolherPasta();
      setPasta({ nome: h.nome, ok: true });
      onPasta?.(h);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErro((e as Error).message);
    }
  };
  const liberar = async () => {
    const h = await pastaSalva();
    if (h && (await h.permitido(true).catch(() => false))) {
      setPasta({ nome: h.nome, ok: true });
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
                {(papel === 'verificador' ? [...OPCOES, 'nenhum' as const] : OPCOES).map((o) => (
                  <option key={o} value={o}>
                    {NOME_MOTOR_PAPEL[o]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <Ajuda>
          No assistente, o analista faz a triagem e o exame dos demais requisitos, e o verificador confere só estes; a triagem não passa por ele. Os dados do processo são lidos das peças, sem IA.
          Os papéis podem ser de motores diferentes: um verificador de outro fornecedor tende a não repetir os mesmos erros do analista. Com o Copilot como verificador, o assistente não faz
          essa conferência (o Copilot só atende a fila de exames pela pasta). A pesquisa nas fontes oficiais pela API só existe no Claude; o Copilot pesquisa pelo próprio agente.
        </Ajuda>
        {config.papeis.verificador === 'nenhum' && (
          <Ajuda className="text-atencao">
            Sem verificador o exame sai mais rápido e mais barato, mas nenhuma afirmação é conferida de forma independente: o resultado vem com um destaque pedindo que você confira as fontes antes
            de assinar.
          </Ajuda>
        )}
      </div>

      {usaCopilot && (
        <div className="rounded-md border border-linha-forte bg-folha p-3 text-[13px] text-tinta-2">
          <p className="font-medium text-tinta">Pasta do Copilot no OneDrive</p>
          {!disponivel ? (
            <p className="mt-1 text-atencao">
              Este navegador não permite acessar pastas do computador. Use o sistema numa aba comum do Chrome ou do Edge, ou pela extensão do Chrome (versão 1.4.0 ou mais nova).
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
              {pasta && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Botao tamanho="sm" onClick={testar} disabled={teste?.estado === 'aguardando'}>
                    {teste?.estado === 'aguardando' ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />}
                    Testar o fluxo do Copilot
                  </Botao>
                  {teste?.estado === 'aguardando' && (
                    <Botao tamanho="sm" variante="discreto" onClick={() => (testeRef.current++, setTeste(null))}>
                      Parar
                    </Botao>
                  )}
                </div>
              )}
              {teste && <Ajuda className={teste.estado === 'ok' ? 'text-ok' : teste.estado === 'falha' ? 'text-obice' : ''}>{teste.texto}</Ajuda>}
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
