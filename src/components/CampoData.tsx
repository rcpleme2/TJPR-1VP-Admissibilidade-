import React, { useEffect, useState } from 'react';
import { dataBr, paraIso } from '../../shared/datas';
import { campo } from './ui';

/** Data digitada em DD/MM/AAAA e guardada em AAAA-MM-DD; passa adiante ao sair do campo. */
export const CampoData: React.FC<{ id: string; valor: string; onChange: (v: string) => void; invalida?: boolean }> = ({ id, valor, onChange, invalida }) => {
  const [texto, setTexto] = useState(dataBr(valor));
  useEffect(() => setTexto(dataBr(valor)), [valor]);
  return (
    <input
      id={id}
      value={texto}
      placeholder="DD/MM/AAAA"
      inputMode="numeric"
      aria-invalid={invalida || undefined}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        const v = paraIso(texto);
        if (v !== valor) onChange(v);
        else setTexto(dataBr(valor));
      }}
      className={`${campo} num`}
    />
  );
};
