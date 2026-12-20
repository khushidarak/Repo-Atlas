/**
 * Signature rubber-stamp revision badge:
 *   CHECKED · N CITATIONS · M REMOVED
 * Slightly rotated with a double uneven ink border; pencil-green when clean,
 * vermilion when items were removed by verification.
 */

import type { CSSProperties } from 'react';

interface RevisionStampProps {
  verifiedCount: number;
  removedCount: number;
  label?: string;
  compact?: boolean;
  rotateDeg?: number;
  className?: string;
}

export function RevisionStamp({
  verifiedCount,
  removedCount,
  label = 'CHECKED',
  compact = false,
  rotateDeg = -2.2,
  className = '',
}: RevisionStampProps) {
  const hasRemoved = removedCount > 0;
  const colorClass = hasRemoved ? 'text-vermilion' : 'text-pencil-green';

  return (
    <span
      className={`revision-stamp stamp-enter ${colorClass} ${
        compact ? 'text-[10.5px] px-2 py-0.5 leading-tight' : 'text-xs sm:text-[13px] px-3 py-1.5 leading-tight'
      } ${className}`}
      style={
        {
          '--stamp-rot': `${rotateDeg}deg`,
          transform: `rotate(${rotateDeg}deg)`,
        } as CSSProperties
      }
      aria-label={`${label}: ${verifiedCount} citations, ${removedCount} removed`}
    >
      <span>{label}</span>
      <span aria-hidden="true">·</span>
      <span className="font-mono tabular-nums font-semibold">
        {verifiedCount} {verifiedCount === 1 ? 'CITATION' : 'CITATIONS'}
      </span>
      <span aria-hidden="true">·</span>
      <span className="font-mono tabular-nums font-semibold">
        {removedCount} REMOVED
      </span>
    </span>
  );
}
