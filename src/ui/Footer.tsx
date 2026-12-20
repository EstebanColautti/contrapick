import { useState } from 'react';
import { LEGAL, UI } from '../i18n/es';

// El aviso de Riot queda a un clic en todas las pantallas menos la selección, que tiene 30 s.
export function Footer() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="footer">
      <button type="button" className="legal-toggle" aria-expanded={open} aria-controls="legal" onClick={() => setOpen(!open)}>
        {UI.legal}
      </button>
      {open && (
        <div id="legal" className="legal" lang="en">
          {LEGAL.map((text) => <p key={text}>{text}</p>)}
        </div>
      )}
    </footer>
  );
}
