import { PRODUCT, UI } from '../i18n/es';
import { Legal } from './Legal';
import { Logo } from './Logo';

// La demo publicada usa datos inventados (ver .github/workflows/demo.yml).
const DEMO = import.meta.env.VITE_DEMO === 'true';

export type Mode = 'play' | 'custom' | 'pool';

/** Barra fija: el logo vuelve al inicio y cada modo se abre desde cualquier pantalla. */
export function TopBar({ mode, onGo }: { mode: Mode | null; onGo: (mode: Mode | 'home') => void }) {
  const modes: [Mode, string][] = [['play', UI.nav.play], ['custom', UI.nav.custom], ['pool', UI.myPool]];
  return (
    <header className="topbar">
      <a
        className="topbar-home"
        href="./"
        aria-label={UI.nav.home}
        onClick={(e) => {
          e.preventDefault();
          onGo('home');
        }}
      >
        <Logo size={26} />
        <span>{PRODUCT}</span>
      </a>
      <nav aria-label={UI.nav.label}>
        <ul>
          {modes.map(([m, label]) => (
            <li key={m}>
              <button type="button" aria-current={mode === m ? 'page' : undefined} onClick={() => onGo(m)}>
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {DEMO && <p className="demo-badge" title={UI.demo.detail}>{UI.demo.badge}</p>}
      <Legal />
    </header>
  );
}
