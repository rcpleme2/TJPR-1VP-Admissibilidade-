import React from 'react';
import { BookOpen, ExternalLink, LogOut, PanelRight, Scale, Search, Settings, Library } from 'lucide-react';
import { abrirEmJanela, origemDaExtensao, URL_EXTENSAO, useModoExtensao, VERSAO_EXTENSAO } from '../lib/extensao';

/** Dentro do painel da extensão, o link para baixá-la não faz sentido. */
const dentroDaExtensao = typeof window !== 'undefined' && Boolean(origemDaExtensao());

interface HeaderProps {
  onOpenGuide: () => void;
  onOpenConsulta: () => void;
  onOpenBanco?: () => void;
  onOpenConfig: () => void;
  onHome: () => void;
  usuarioNome?: string;
  onConta?: () => void;
  onLogout?: () => void;
}

const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

const link = 'inline-flex h-9 items-center gap-2 px-2 sm:px-2.5 text-sm text-[#CFE0E4] transition-colors hover:bg-white/[0.08] hover:text-white';

/** No painel lateral da extensão: botão para passar o sistema para uma janela própria. */
const BotaoJanela: React.FC = () =>
  useModoExtensao() === 'painel' ? (
    <button type="button" onClick={abrirEmJanela} className={link} aria-label="Abrir em janela separada" title="Abrir em janela separada (o painel lateral fecha)">
      <ExternalLink className="size-4" />
    </button>
  ) : null;

export const Header: React.FC<HeaderProps> = ({ onOpenGuide, onOpenConsulta, onOpenBanco, onOpenConfig, onHome, usuarioNome, onConta, onLogout }) => (
  <header className="border-b-[3px] border-ouro bg-gradient-to-b from-toga to-toga-escuro text-white">
    <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8">
      <button type="button" onClick={onHome} className="flex min-w-0 items-center gap-3 text-left focus-visible:outline-white" title="Voltar ao início">
        <span aria-hidden className="hidden size-10 shrink-0 items-center justify-center border border-white/50 text-ouro min-[420px]:flex">
          <Scale className="size-5" strokeWidth={1.6} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[18px] font-semibold leading-tight tracking-[-0.01em] sm:text-[20px]">
            Admissibilidade<span className="hidden sm:inline"> recursal</span>
          </span>
          <span className="hidden truncate text-[13px] text-[#D3E2E6] sm:block">1ª Vice-Presidência do TJPR</span>
        </span>
      </button>

      <nav className="flex shrink-0 items-center gap-0.5" aria-label="Principal">
        <button type="button" onClick={onOpenGuide} className={link} aria-label="Orientações técnicas">
          <BookOpen className="size-4" />
          <span className="hidden sm:inline">Orientações</span>
        </button>
        <button type="button" onClick={onOpenConsulta} className={link} aria-label="Consultar súmulas">
          <Search className="size-4" />
          <span className="hidden sm:inline">Súmulas</span>
        </button>
        {onOpenBanco && (
          <button type="button" onClick={onOpenBanco} className={link} aria-label="Banco de decisões">
            <Library className="size-4" />
            <span className="hidden sm:inline">Decisões</span>
          </button>
        )}
        {!dentroDaExtensao && (
        <a href={URL_EXTENSAO} download className={link} aria-label="Baixar a extensão do Chrome" title={`Baixar a extensão do Chrome${VERSAO_EXTENSAO ? `, versão ${VERSAO_EXTENSAO}` : ''}`}>
          <PanelRight className="size-4" />
          <span className="hidden sm:inline">Extensão</span>
        </a>
        )}
        <BotaoJanela />
        <button type="button" onClick={onOpenConfig} className={link} aria-label="Configurações" title="Configurações">
          <Settings className="size-4" />
        </button>

        {usuarioNome && (
          <div className="ml-1 flex items-center gap-0.5 border-l border-white/20 pl-2 sm:ml-2 sm:pl-3">
            <button type="button" onClick={onConta} className={`${link} pl-1`} title="Conta e usuários">
              <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-white/[0.16] text-[11px] font-semibold text-white">
                {iniciais(usuarioNome)}
              </span>
              <span className="hidden max-w-[9rem] truncate lg:inline">{usuarioNome}</span>
            </button>
            <button type="button" onClick={onLogout} aria-label="Sair" title="Sair" className={`${link} px-2`}>
              <LogOut className="size-4" />
            </button>
          </div>
        )}
      </nav>
    </div>
  </header>
);
