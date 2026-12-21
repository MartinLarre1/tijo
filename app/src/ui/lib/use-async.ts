import { useCallback, useEffect, useState } from 'react';

type Result<T> = { key: number; data?: T; error: Error | null };

/**
 * Carga datos asíncronos. `load` debe ser estable (envuélvela en `useCallback`): cuando cambia, se
 * vuelve a cargar. `reload()` fuerza una nueva carga. Mientras recarga conserva los datos anteriores.
 */
export function useAsync<T>(load: () => Promise<T>): {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
} {
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<Result<T>>({ key: -1, error: null });

  useEffect(() => {
    let cancelled = false;
    load().then(
      (data) => {
        if (!cancelled) setResult({ key: tick, data, error: null });
      },
      (error: unknown) => {
        if (cancelled) return;
        const failure = error instanceof Error ? error : new Error(String(error));
        setResult((previous) => ({ key: tick, data: previous.data, error: failure }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [load, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  // "Cargando" se deduce (no se guarda en estado): hay una petición más nueva que el último resultado.
  return { data: result.data, error: result.error, loading: result.key !== tick, reload };
}
