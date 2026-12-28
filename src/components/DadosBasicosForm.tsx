import React from 'react';
import { type CampoBasico, type DadosBasicos } from '../../shared/assistente';
import { validarCNJ } from '../../shared/registro';
import { CampoData } from './CampoData';
import { campo } from './ui';

const ROTULOS: Record<CampoBasico, string> = {
  autos: 'Número do processo (acórdão recorrido)',
  recorrente: 'Recorrente',
  recorrido: 'Recorrido',
  recursoExtraordinario: 'Há recurso extraordinário concomitante?',
  dataAcordao: 'Julgamento do acórdão recorrido',
  publicacaoAcordao: 'Publicação do acórdão recorrido no DJEN',
  publicacaoEmbargos: 'Publicação do acórdão dos embargos no DJEN',
};
const DATAS: CampoBasico[] = ['dataAcordao', 'publicacaoAcordao', 'publicacaoEmbargos'];

/** O que impede o envio nos campos preenchidos (vazio é permitido: a pessoa completa na conferência). */
export function problemasDosBasicos(d: DadosBasicos): string[] {
  const hoje = new Date().toISOString().slice(0, 10);
  const ruins = DATAS.filter((c) => d[c] && !(/^\d{4}-\d{2}-\d{2}$/.test(d[c]!) && d[c]! <= hoje));
  const antes = (c: CampoBasico) => Boolean(!ruins.length && d[c] && d.dataAcordao && d[c]! < d.dataAcordao);
  return [
    ...ruins.map((c) => `Corrigir a data em "${ROTULOS[c]}"`),
    ...(['publicacaoAcordao', 'publicacaoEmbargos'] as const).filter(antes).map((c) => `Conferir as datas: "${ROTULOS[c]}" é anterior ao julgamento`),
    ...(d.autos && !validarCNJ(d.autos).valido ? ['Corrigir o número do processo'] : []),
  ];
}

/** Dados do processo no painel de juntada: os que o sistema leu das peças, sem IA, e as publicações no DJE. */
export const DadosBasicosForm: React.FC<{ valores: DadosBasicos; lidos: DadosBasicos; campos: CampoBasico[]; onChange: (c: CampoBasico, v: string) => void }> = ({ valores, lidos, campos, onChange }) => (
  <section aria-labelledby="basicos-titulo" className="mt-6 border border-linha bg-folha px-5 py-4">
    <h2 id="basicos-titulo" className="text-[15px] font-semibold text-tinta">
      Dados do processo
    </h2>
    <p className="mt-0.5 text-[13px] text-tinta-3">Lidos das peças neste navegador, sem IA. Confira, complete o que faltar e, juntado o acórdão, informe a publicação no DJEN. Digite só os números das datas: as barras entram sozinhas. Os demais dados (órgão, alíneas, ementa, embargos) aparecem na conferência.</p>
    <div className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {campos.map((c) => {
        const v = valores[c] ?? '';
        const nota = c === 'recursoExtraordinario' ? 'Se houver, marque “Sim”: a Súmula 126/STJ deixa de ser óbice.' : v && v === lidos[c] ? 'Lido das peças.' : !v && campos.includes('dataAcordao') && !c.startsWith('publicacao') ? 'Não localizado nas peças: preencha.' : '';
        return (
          <div key={c} className="min-w-0">
            <label htmlFor={`b-${c}`} className="mb-1 block text-[13px] font-medium text-tinta-3">
              {ROTULOS[c]}
            </label>
            {c === 'recursoExtraordinario' ? (
              <select id={`b-${c}`} value={v} onChange={(e) => onChange(c, e.target.value)} className={campo}>
                <option value="nao">Não</option>
                <option value="sim">Sim</option>
              </select>
            ) : DATAS.includes(c) ? (
              <CampoData id={`b-${c}`} valor={v} invalida={problemasDosBasicos({ [c]: v }).length > 0} onChange={(x) => onChange(c, x)} />
            ) : (
              <input id={`b-${c}`} value={v} onChange={(e) => onChange(c, e.target.value)} className={`${campo} ${c === 'autos' ? 'num' : ''}`} />
            )}
            {nota && <p className="mt-1 text-[12px] text-tinta-3">{nota}</p>}
          </div>
        );
      })}
    </div>
  </section>
);
