import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const CHECK_MS = 250;

export function useCountdown(
  totalMs: number,
  onSecond: (left: number) => void,
  onExpire: () => void,
): { leftMs: number; stop(): void } {
  const [leftMs, setLeftMs] = useState(totalMs);
  const start = useRef<number | null>(null);
  const lastSecond = useRef(Math.ceil(totalMs / 1000));
  const stopped = useRef(false);
  const callbacks = useRef({ onSecond, onExpire });
  useLayoutEffect(() => {
    callbacks.current = { onSecond, onExpire };
  });

  useEffect(() => {
    // Los refs sobreviven al doble montaje de StrictMode: el reloj sigue desde el mismo inicio.
    const startedAt = (start.current ??= performance.now());
    const id = setInterval(() => {
      if (stopped.current) return;
      const left = Math.max(0, totalMs - (performance.now() - startedAt));
      setLeftMs(left);
      const second = Math.ceil(left / 1000);
      if (second !== lastSecond.current) {
        lastSecond.current = second;
        callbacks.current.onSecond(second);
      }
      if (left === 0) {
        stopped.current = true;
        callbacks.current.onExpire();
      }
    }, CHECK_MS);
    return () => clearInterval(id);
  }, [totalMs]);

  const stop = useCallback(() => {
    stopped.current = true;
  }, []);

  return { leftMs, stop };
}
