import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UI } from '../i18n/es';

const OPEN_MS = 120; // cruzar el texto con el cursor no abre nada
const CLOSE_MS = 150; // tiempo para llegar del icono a la tarjeta
const GAP = 8;
const EDGE = 12;

/** Un icono que abre su ficha al pasar el cursor, con el teclado o al tocarlo. */
export function InfoButton<T>({ label, head, load, body, children }: {
  label: string;
  head: ReactNode;
  load: () => Promise<T>;
  body: (data: T) => ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const touched = useRef(false);
  const id = useId();

  const show = (to: boolean, wait = 0) => {
    clearTimeout(timer.current);
    if (wait) timer.current = window.setTimeout(() => setOpen(to), wait);
    else setOpen(to);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Debajo del icono si cabe; si no, del lado con más espacio.
  const place = () => {
    const [c, b] = [card.current, button.current];
    if (!c || !b) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const r = b.getBoundingClientRect();
    if (r.bottom < 0 || r.top > clientHeight) {
      setOpen(false);
      return;
    }
    c.style.maxHeight = '';
    const below = clientHeight - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const up = c.offsetHeight > below && above > below;
    c.style.maxHeight = `${up ? above : below}px`;
    c.style.top = `${up ? r.top - GAP - c.offsetHeight : r.bottom + GAP}px`;
    c.style.left = `${Math.max(EDGE, Math.min(r.left + r.width / 2 - c.offsetWidth / 2, clientWidth - EDGE - c.offsetWidth))}px`;
  };
  useLayoutEffect(place, [open, data, failed]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    load().then((d) => live && setData(d), () => live && setFailed(true));
    const outside = ({ target }: Event) => {
      if (!button.current?.contains(target as Node) && !card.current?.contains(target as Node)) setOpen(false);
    };
    const escape = ({ key }: KeyboardEvent) => { if (key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      live = false;
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  return (
    <span
      className="info"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(true, open ? 0 : OPEN_MS); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') show(false, CLOSE_MS); }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onPointerDown={(e) => { touched.current = e.pointerType !== 'mouse'; }}
        onClick={() => show(touched.current ? !open : true)}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(true); }}
        onBlur={(e) => { if (!card.current?.contains(e.relatedTarget)) show(false); }}
      >
        {children}
      </button>
      {open && createPortal(
        <div ref={card} id={id} className="info-card" role="tooltip" tabIndex={-1}>
          <div className="info-head">{head}</div>
          {data ? body(data) : <p className="info-wait">{failed ? UI.info.error : UI.info.loading}</p>}
        </div>,
        document.body,
      )}
    </span>
  );
}
