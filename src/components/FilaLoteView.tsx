import React, { useState } from 'react';
import { validarCNJ } from '../../shared/registro';
import { dataHoraBr } from '../../shared/datas';
import { emCurso, type EstadoFila, type FilaLote, type ProcessoNaFila } from '../lib/filaLote';
import { Botao, Marca, Nota } from './ui';

function rotulo(p: ProcessoNaFila, temPecas: boolean): [string, React.ComponentProps<typeof Marca>['tom']] {
  if (p.situacao === 'pronto') return ['Pronto para conferir', 'ok'];
  if (p.situacao === 'decidir') return ['Questão prejudicial', 'atencao'];
  if (p.situacao === 'gravar') return ['Falta o número', 'atencao'];
  if (p.situacao === 'erro') return ['Não concluído', 'obice'];
  const pedido = p.etapa === 'inicio' ? 'triagem' : 'requisitos';
  if (p.situacao === 'aguardando') return [`Em processamento: ${pedido}`, 'neutro'];
  return temPecas ? [`Na fila: ${pedido}`, 'neutro'] : ['Faltam as peças', 'atencao'];
}

/** Processos enviados pelo lote por pasta, com o andamento de cada um. */
export const FilaLoteView: React.FC<{ fila: FilaLote; estado: EstadoFila; onAbrir: (p: ProcessoNaFila) => void }> = ({ fila, estado, onAbrir }) => {
  const [numeros, setNumeros] = useState<Record<string, string>>({});
  const { processos, pausa } = estado;
  if (!processos.length) return null;
  const andando = processos.filter(emCurso).length;
  const prontos = processos.filter((p) => p.situacao === 'pronto');
  const comErro = processos.filter((p) => p.situacao === 'erro');
  // as peças ainda serão enviadas em alguma etapa
  const pedePecas = processos.filter((p) => p.situacao === 'enviar' || (p.etapa === 'inicio' && p.situacao === 'aguardando'));
  const usaPecas = pedePecas.length > 0;
  const semPecas = pedePecas.some((p) => !fila.pecas(p.id));
  const tirar = (p: ProcessoNaFila) => {
    if (emCurso(p) && !p.casoId && !window.confirm(`Tirar ${p.numero || p.nome} da lista? O exame deste processo será cancelado.`)) return;
    fila.tirar([p.id]);
  };

  return (
    <section aria-label="Processos enviados" className="border border-linha bg-folha px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-[15px] font-semibold text-tinta">Processos enviados</h2>
        <p className="text-[13px] text-tinta-3" aria-live="polite">
          {andando ? `${andando} em andamento, ` : ''}
          {prontos.length} de {processos.length} {prontos.length === 1 ? 'pronto' : 'prontos'}
        </p>
      </div>
      {andando > 0 && (
        <p className="mt-1 text-[13px] text-tinta-3">O resultado costuma sair em menos de 1 hora e pode levar até 24 horas.</p>
      )}
      {usaPecas && !semPecas && (
        <Nota tom="atencao" className="mt-3">
          <strong className="block font-semibold text-tinta">Permaneça nesta página até o fim do processamento.</strong>
          Não feche nem recarregue a página: as peças ficam só nela e ainda serão usadas no exame dos requisitos. Mantenha também a pasta no mesmo lugar do computador, para o caso de ser preciso escolhê-la de novo.
        </Nota>
      )}
      {andando > 0 && !usaPecas && <Nota className="mt-3">Todas as peças já foram enviadas. Se a página for fechada, o resultado é buscado quando ela for aberta de novo.</Nota>}
      {pausa && (
        <Nota tom="obice" role="alert" className="mt-3">
          Envios parados: {pausa}{' '}
          <button type="button" className="font-medium underline underline-offset-2" onClick={fila.retomar}>
            Retomar envios
          </button>
        </Nota>
      )}
      {semPecas && (
        <Nota tom="atencao" className="mt-3">
          A página foi recarregada e as peças saíram da memória. Escolha a mesma pasta de novo para o exame continuar.
        </Nota>
      )}
      <ul className="mt-2 divide-y divide-linha">
        {processos.map((p) => {
          const temPecas = Boolean(fila.pecas(p.id));
          const [texto, tom] = rotulo(p, temPecas);
          const numero = numeros[p.id] ?? '';
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-[13px]">
              <div className="min-w-[13rem] flex-1 basis-[13rem]">
                <p className="num font-medium text-tinta">{p.numero || p.nome}</p>
                <p className="text-tinta-3">
                  {p.situacao === 'aguardando' ? `Enviado em ${dataHoraBr(p.em)}` : ''}
                  {p.restrito ? `${p.situacao === 'aguardando' ? ', ' : ''}acesso restrito` : ''}
                </p>
                {p.aviso && <p className="text-atencao">{p.aviso}</p>}
                {p.mensagem && <p className={p.situacao === 'erro' ? 'text-obice' : 'text-atencao'}>{p.mensagem}</p>}
              </div>
              <Marca tom={tom}>{texto}</Marca>
              {p.situacao === 'gravar' && (
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (validarCNJ(numero).valido) fila.informarNumero(p.id, numero.trim());
                  }}
                >
                  <input
                    aria-label={`Número do processo de ${p.nome}`}
                    placeholder="0000000-00.0000.8.16.0000"
                    className="num h-8 w-56 rounded-md border border-linha-forte bg-folha px-2"
                    value={numero}
                    onChange={(e) => setNumeros((n) => ({ ...n, [p.id]: e.target.value }))}
                  />
                  <Botao tamanho="sm" type="submit" disabled={!validarCNJ(numero).valido}>
                    Gravar
                  </Botao>
                </form>
              )}
              {p.situacao === 'erro' && (
                <Botao tamanho="sm" disabled={!temPecas} title={temPecas ? undefined : 'Escolha a pasta de novo'} onClick={() => fila.repetir(p.id)}>
                  Enviar de novo
                </Botao>
              )}
              {p.casoId && (
                <Botao tamanho="sm" variante={p.situacao === 'pronto' || p.situacao === 'decidir' ? 'primario' : 'secundario'} onClick={() => onAbrir(p)}>
                  Abrir
                </Botao>
              )}
              <button type="button" onClick={() => tirar(p)} className="text-tinta-3 underline-offset-2 hover:text-tinta hover:underline">
                Tirar da lista
              </button>
            </li>
          );
        })}
      </ul>
      {comErro.length > 1 && (
        <button type="button" onClick={() => fila.tirar(comErro.map((p) => p.id))} className="mr-5 mt-2 text-[13px] text-obice hover:underline">
          Tirar da lista os {comErro.length} não concluídos
        </button>
      )}
      {prontos.length > 1 && (
        <button type="button" onClick={() => fila.tirar(prontos.map((p) => p.id))} className="mt-2 text-[13px] text-toga hover:underline">
          Tirar da lista os {prontos.length} prontos (os registros continuam gravados)
        </button>
      )}
    </section>
  );
};
