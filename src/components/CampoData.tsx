import React, { useEffect, useState } from 'react';
import { dataBr, mascaraData, paraIso } from '../../shared/datas';
import { campo } from './ui';

/** Data digitada em DD/MM/AAAA (as barras entram sozinhas) e guardada em AAAA-MM-DD; passa adiante quando fica completa ou ao sair do campo. */
export const CampoData: React.FC<{ id: string; valor: string; onChange: (v: string) => void; invalida?: boolean }> = ({ id, valor, onChange, invalida }) => {
  const [texto, setTexto] = useState(dataBr(valor));
  useEffect(() => setTexto(dataBr(valor)), [valor]);
  return (
    <input
      id={id}
      value={texto}
      placeholder="DD/MM/AAAA"
      inputMode="numeric"
      autoComplete="off"
      aria-invalid={invalida || undefined}
      onChange={(e) => {
        const { value, selectionStart } = e.target;
        // correção no meio do texto: não mexe no que a pessoa está editando (o campo se ajeita ao sair)
        const t = selectionStart === null || selectionStart >= value.length ? mascaraData(value, texto) : value;
        setTexto(t);
        const v = paraIso(t);
        if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v !== valor) onChange(v);
      }}
      onBlur={() => {
        const lida = paraIso(texto);
        const v = /^\d{4}-/.test(lida) ? lida : paraIso(mascaraData(texto));
        if (v !== valor) onChange(v);
        else setTexto(dataBr(valor));
      }}
      className={`${campo} num`}
    />
  );
};
