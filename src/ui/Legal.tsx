import { useEffect, useRef, useState } from 'react';
import { LEGAL, UI } from '../i18n/es';

// El aviso de Riot, a un clic desde la barra en todas las pantallas.
export function Legal() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [open]);
  return (
    <div className="legal-wrap" ref={root}>
      <button
        type="button"
        className="legal-toggle"
        aria-label={UI.legal}
        title={UI.legal}
        aria-expanded={open}
        aria-controls="legal"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12 10.5v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="7.4" r="1.2" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div id="legal" className="legal" lang="en">
          {LEGAL.map((text) => <p key={text}>{text}</p>)}
        </div>
      )}
    </div>
  );
}
