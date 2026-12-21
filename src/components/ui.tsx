import React, { useEffect, useId } from 'react';
import { CircleAlert, CircleCheck, CircleMinus, Clock, X } from 'lucide-react';

/* Primitivos visuais compartilhados (design "Petróleo suave"): cantos retos, uma cor de ação (acento),
   status sempre com ícone e texto. */

type Variante = 'primario' | 'secundario' | 'discreto' | 'perigo';

const VARIANTES: Record<Variante, string> = {
  primario: 'bg-acento text-white border border-acento hover:bg-toga hover:border-toga',
  secundario: 'bg-folha text-tinta border border-linha-forte hover:bg-sup2',
  discreto: 'text-tinta-2 hover:text-tinta hover:bg-tinta/[0.05]',
  perigo: 'text-obice hover:bg-obice-fundo',
};

export const botao = (variante: Variante = 'secundario', tamanho: 'sm' | 'md' = 'md') =>
  `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
    tamanho === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-[38px] px-4 text-sm'
  } ${VARIANTES[variante]}`;

type BotaoProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tamanho?: 'sm' | 'md' };

export const Botao: React.FC<BotaoProps> = ({ variante, tamanho, className = '', type = 'button', ...p }) => (
  <button type={type} className={`${botao(variante, tamanho)} ${className}`} {...p} />
);

const BASE_CAMPO =
  'w-full rounded-md border border-linha-forte bg-folha text-sm text-tinta placeholder:text-tinta-3/80 transition-colors focus:outline-2 focus:outline-offset-2 focus:outline-acento disabled:bg-papel disabled:text-tinta-3';

export const campo = `${BASE_CAMPO} h-[38px] px-3`;
export const campoArea = `${BASE_CAMPO} px-3 py-2 leading-relaxed`;
export const campoSelect = `${BASE_CAMPO} h-[38px] pl-2.5 pr-8`;

export const Rotulo: React.FC<{ htmlFor?: string; children: React.ReactNode; dica?: string }> = ({ htmlFor, children, dica }) => (
  <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px] font-medium text-tinta-2">
    <span>{children}</span>
    {dica && <span className="font-normal text-tinta-3">{dica}</span>}
  </label>
);

export const Ajuda: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <p className={`mt-1.5 text-[13px] leading-snug text-tinta-3 ${className}`}>{children}</p>
);

export type Tom = 'ok' | 'atencao' | 'obice' | 'neutro';
export const COR_SELO: Record<Tom | 'ardosia', string> = {
  ok: 'text-ok bg-ok-fundo border-ok-barra/55',
  atencao: 'text-atencao bg-atencao-fundo border-atencao-barra/55',
  obice: 'text-obice bg-obice-fundo border-obice-barra/55',
  neutro: 'text-tinta-3 bg-neutro-fundo border-neutro-barra/80',
  ardosia: 'text-ardosia bg-ardosia-fundo border-ardosia-barra/55',
};
const ICONE_TOM = { ok: CircleCheck, atencao: Clock, obice: CircleAlert, neutro: CircleMinus };

/** Selo de status: ícone + texto na família de cor do tom (a cor nunca aparece sozinha). */
export const Marca: React.FC<{ tom: Tom; children: React.ReactNode; className?: string; icone?: React.ComponentType<{ className?: string }> }> = ({
  tom,
  children,
  className = '',
  icone,
}) => {
  const Icone = icone ?? ICONE_TOM[tom];
  return (
    <span className={`inline-flex items-center gap-[5px] rounded-[2px] border px-2 py-px text-[12px] font-medium leading-5 ${COR_SELO[tom]} ${className}`}>
      <Icone aria-hidden className="size-[13px] shrink-0" />
      {children}
    </span>
  );
};

/** Aviso de linha: régua lateral, sem caixa colorida. */
export const Nota: React.FC<{ tom?: Tom; children: React.ReactNode; className?: string; role?: string }> = ({ tom = 'neutro', children, className = '', role }) => {
  const regua = { ok: 'border-ok-barra', atencao: 'border-atencao-barra', obice: 'border-obice', neutro: 'border-linha-forte' }[tom];
  return (
    <div role={role} className={`border-l-2 ${regua} bg-bege px-3.5 py-2.5 text-sm text-tinta-2 ${className}`}>
      {children}
    </div>
  );
};

export const Folha: React.FC<React.HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'article' }> = ({ as: Tag = 'section', className = '', ...p }) => (
  <Tag className={`border border-t-[3px] border-linha border-t-acento bg-folha shadow-[0_1px_2px_rgba(35,52,59,0.05)] ${className}`} {...p} />
);

export const TituloSecao: React.FC<{ children: React.ReactNode; id?: string; className?: string; as?: 'h2' | 'h3' }> = ({ children, id, className = '', as: Tag = 'h2' }) => (
  <Tag id={id} className={`text-[19px] font-semibold leading-tight tracking-[-0.01em] text-tinta ${className}`}>
    {children}
  </Tag>
);

/** Abas sublinhadas, usadas no resultado, no checklist e no guia. */
export function Abas<T extends string>({
  itens,
  ativa,
  onChange,
  rotulo,
  className = '',
  quebrar = false,
}: {
  itens: Array<{ id: T; rotulo: React.ReactNode; contagem?: number; alerta?: boolean }>;
  ativa: T;
  onChange: (id: T) => void;
  rotulo: string;
  className?: string;
  /** Quebra em mais de uma linha quando não couber (em vez de deslizar): todas as abas ficam visíveis. */
  quebrar?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={rotulo}
      // rolagem só na horizontal e sem barra visível (em telas estreitas as abas deslizam)
      className={`flex min-w-0 ${quebrar ? 'flex-wrap gap-x-5' : 'gap-6 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'} ${className}`}
      onKeyDown={(e) => {
        const passo = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!passo) return;
        e.preventDefault();
        const i = itens.findIndex((a) => a.id === ativa);
        const prox = itens[(i + passo + itens.length) % itens.length]!;
        onChange(prox.id);
        (e.currentTarget.querySelector(`[data-aba="${prox.id}"]`) as HTMLElement | null)?.focus();
      }}
    >
      {itens.map((a) => (
        <button
          key={a.id}
          role="tab"
          type="button"
          data-aba={a.id}
          tabIndex={ativa === a.id ? 0 : -1}
          aria-selected={ativa === a.id}
          onClick={() => onChange(a.id)}
          className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 py-3 text-sm transition-colors ${
            ativa === a.id ? 'border-acento font-medium text-toga' : 'border-transparent text-tinta-3 hover:text-tinta'
          }`}
        >
          {a.rotulo}
          {a.contagem !== undefined && (
            <span className={`num text-[13px] ${a.alerta ? 'font-semibold text-obice' : 'text-tinta-3'}`}>{a.contagem}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export const Modal: React.FC<{
  titulo: string;
  subtitulo?: React.ReactNode;
  onClose: () => void;
  largura?: string;
  rodape?: React.ReactNode;
  cabecalhoExtra?: React.ReactNode;
  children: React.ReactNode;
}> = ({ titulo, subtitulo, onClose, largura = 'max-w-lg', rodape, cabecalhoExtra, children }) => {
  const id = useId();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={id}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(35,52,59,0.28)] p-4 sm:items-center"
    >
      <div className={`my-auto flex max-h-[90vh] w-full ${largura} flex-col border-t-[3px] border-acento bg-folha shadow-[0_16px_48px_-20px_rgba(35,52,59,0.35)]`}>
        <header className="flex items-start justify-between gap-4 px-6 pt-5">
          <div className="min-w-0">
            <h2 id={id} className="text-[20px] font-semibold leading-tight tracking-[-0.01em] text-tinta">
              {titulo}
            </h2>
            {subtitulo && <p className="mt-1 text-[13px] text-tinta-3">{subtitulo}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="-mr-2 rounded-md p-1.5 text-tinta-3 hover:bg-papel hover:text-tinta">
            <X className="size-5" />
          </button>
        </header>
        {cabecalhoExtra && <div className="border-b border-linha px-6">{cabecalhoExtra}</div>}
        <div className={`overflow-y-auto px-6 pb-6 ${cabecalhoExtra ? 'pt-5' : 'pt-4'}`}>{children}</div>
        {rodape && <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">{rodape}</footer>}
      </div>
    </div>
  );
};

export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
