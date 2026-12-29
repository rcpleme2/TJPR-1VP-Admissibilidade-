import type { EntradaBase } from '../../shared/precedentesBase';
import type { Decisao } from '../../shared/decisoes';
import type { Alteracao } from '../../shared/trilha';
import type { AcessoCaso, AcessoRegistrado, Autor, Caso, CasoResumo, EntradaHistorico, RegistroDados } from '../../shared/registro';

export type Papel = 'admin' | 'assessor';

export interface Usuario {
  id: string;
  email: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
  senhaHash: string;
  /** Sobe a cada saída da conta, para encerrar os tokens já emitidos. */
  sessao?: number;
  criadoEm: string;
  atualizadoEm: string;
}
export type UsuarioPublico = Omit<Usuario, 'senhaHash' | 'sessao'>;

export interface EntradaBaseNuvem extends EntradaBase {
  atualizadoPor: Autor;
  atualizadoEm: string;
}

export type ResultadoCriar = { ok: true; caso: Caso } | { ok: false; motivo: 'numero_duplicado'; existente: CasoResumo };

export type ResultadoAtualizar =
  | { ok: true; caso: Caso }
  | { ok: false; motivo: 'nao_encontrado' }
  | { ok: false; motivo: 'conflito'; atual: CasoResumo }
  | { ok: false; motivo: 'numero_duplicado'; existente: CasoResumo };

export interface Montagem {
  caso: Caso;
  /** Resumo gravado no histórico; a versão anterior (snapshot) também é preservada. */
  resumo: string[];
  alteracoes?: Alteracao[];
}

export interface PecasGuardadas {
  dados: Buffer;
  em: string;
  expiraEm: string;
}

export interface Store {
  usuarios: {
    contar(): Promise<number>;
    porId(id: string): Promise<Usuario | null>;
    porEmail(email: string): Promise<Usuario | null>;
    listar(): Promise<Usuario[]>;
    criar(u: Usuario): Promise<{ ok: true } | { ok: false; motivo: 'email_duplicado' }>;
    atualizar(id: string, patch: Partial<Omit<Usuario, 'id' | 'email'>>): Promise<Usuario | null>;
  };
  casos: {
    listar(limite: number): Promise<CasoResumo[]>;
    /** Registros da pessoa e os restritos em que ela foi autorizada, do mais recente para o mais antigo. */
    listarDaPessoa(id: string): Promise<CasoResumo[]>;
    obter(id: string): Promise<Caso | null>;
    /** Cria de forma atômica garantindo um único registro por recurso (chaveUnica). */
    criar(caso: Caso): Promise<ResultadoCriar>;
    /**
     * Atualização com controle de concorrência otimista: só aplica se a versão gravada for `baseVersao`.
     * `montar` recebe o registro atual e devolve o novo (versão = atual + 1). Grava também o snapshot anterior no histórico.
     */
    atualizar(id: string, baseVersao: number, montar: (atual: Caso) => Montagem | null): Promise<ResultadoAtualizar>;
    excluir(id: string): Promise<boolean>;
    historico(id: string): Promise<EntradaHistorico[]>;
    versao(id: string, versao: number): Promise<RegistroDados | null>;
    /** Muda quem pode abrir o registro, sem criar versão. */
    definirAcesso(id: string, acesso: AcessoCaso): Promise<boolean>;
    registrarAcesso(id: string, a: AcessoRegistrado): Promise<void>;
    /** Consultas ao registro, da mais recente para a mais antiga. */
    acessos(id: string, limite: number): Promise<AcessoRegistrado[]>;
  };
  /** Arquivos grandes do sistema (ex.: cópia da base de temas do STJ), guardados entre reinícios. */
  arquivos: {
    ler(nome: string): Promise<{ dados: Buffer; em: string } | null>;
    gravar(nome: string, dados: Buffer, em: string): Promise<void>;
  };
  /**
   * Texto sem os dados das pessoas das peças de cada exame (id = id do registro), compactado. Expira sozinho: `ler` não
   * devolve o que venceu, `limpar` apaga.
   */
  pecas: {
    ler(id: string, agora?: Date): Promise<PecasGuardadas | null>;
    gravar(id: string, p: PecasGuardadas): Promise<void>;
    excluir(id: string): Promise<void>;
    limpar(agora?: Date): Promise<number>;
  };
  /** Espaço ocupado pelos arquivos guardados (bytes gravados). */
  espaco(): Promise<{ pecas: { itens: number; bytes: number }; bases: { itens: number; bytes: number } }>;
  /** Banco de decisões aprovadas (id = id do registro de origem). */
  decisoes: {
    listar(): Promise<Decisao[]>;
    obter(id: string): Promise<Decisao | null>;
    salvar(d: Decisao): Promise<void>;
    /** Regrava só se a decisão ainda existe (uma restrição concorrente a remove do banco). */
    atualizar(d: Decisao): Promise<boolean>;
    excluir(id: string): Promise<boolean>;
  };
  /** Documentos pequenos de configuração do sistema (ex.: chave geral cifrada e consumo do mês), com alteração atômica. */
  sistema: {
    ler(nome: string): Promise<unknown | null>;
    /** Lê, aplica `f` e grava `valor` (se definido) numa única transação; devolve `resultado`. */
    alterar<R>(nome: string, f: (atual: unknown | null) => { valor?: unknown; resultado: R }): Promise<R>;
  };
  base: {
    listar(): Promise<EntradaBaseNuvem[]>;
    salvar(e: EntradaBaseNuvem): Promise<void>;
    excluir(chave: string): Promise<void>;
  };
}

export const MAX_HISTORICO = 50;

export const resumoDe = (c: Caso): CasoResumo => {
  const { dados: _dados, ...resumo } = c;
  return resumo;
};
