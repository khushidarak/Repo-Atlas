/**
 * Crisp geometric single-line drafting marks tailored for Repo Atlas:
 * crosshair logo, square plan nodes, and minimal leader pin.
 */

export function CompassLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="3" width="22" height="22" />
      <circle cx="14" cy="14" r="6" />
      <path d="M14 1v5M14 22v5M1 14h5M22 14h5" />
      <path d="M14 11v6M11 14h6" />
    </svg>
  );
}

export function HandFolderIcon({ open = false, className = 'w-3.5 h-3.5' }: { open?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <rect x="2.5" y="2.5" width="11" height="11" />
      {open ? (
        <path d="M5 8h6" />
      ) : (
        <path d="M5 8h6M8 5v6" />
      )}
    </svg>
  );
}

export function HandFileIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="8" height="8" fill="currentColor" />
    </svg>
  );
}

export function HandPinIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <circle cx="4" cy="8" r="2" fill="currentColor" />
      <path d="M6 8h8" />
      <path d="M11 5l3 3-3 3" />
    </svg>
  );
}
