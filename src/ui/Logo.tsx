// Una C cuadrada con la esquina cortada; su abertura la cierra un bloque dorado: el último pick.
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg className="logo" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <path fill="currentColor" d="M2 2h24v8h-7V9H9v14h10v-1h7v4l-6 6H2z" />
      <path className="logo-pick" d="M21 12h9v8l-3 3h-6z" />
    </svg>
  );
}
