import { useState } from 'react';

/** Valor local que sigue a una prop (deslizadores que muestran el valor del objeto seleccionado). */
export function useSynced<T>(value: T): [T, (v: T) => void] {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setV(value);
  }
  return [v, setV];
}
