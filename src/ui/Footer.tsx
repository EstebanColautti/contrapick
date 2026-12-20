import { LEGAL } from '../i18n/es';

export function Footer() {
  return (
    <footer className="footer" lang="en">
      {LEGAL.map((text) => <p key={text}>{text}</p>)}
    </footer>
  );
}
