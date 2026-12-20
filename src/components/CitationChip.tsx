/**
 * Vermilion drafting citation callout with a crisp horizontal leader-line tick.
 * Clicking opens the referenced file lines inside the detail sheet drawer.
 */

interface CitationChipProps {
  filePath: string;
  lineStart: number;
  lineEnd: number;
  onOpen: (filePath: string, lineStart: number, lineEnd: number) => void;
  compact?: boolean;
  index?: number;
}

export function CitationChip({
  filePath,
  lineStart,
  lineEnd,
  onOpen,
  compact = false,
  index,
}: CitationChipProps) {
  const lineLabel =
    lineStart === lineEnd ? `L${lineStart}` : `L${lineStart}–${lineEnd}`;

  return (
    <button
      type="button"
      onClick={() => onOpen(filePath, lineStart, lineEnd)}
      className={`group inline-flex max-w-full items-center gap-0 font-mono text-vermilion transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vermilion cursor-pointer ${
        compact ? 'text-[10.5px]' : 'text-[11px]'
      }`}
      title={`Open ${filePath} (${lineLabel})`}
    >
      {/* Vermilion leader line dot + stem */}
      <span className="inline-flex items-center shrink-0" aria-hidden="true">
        <span className="h-1.5 w-1.5 bg-vermilion" />
        <span className="h-px w-3 bg-vermilion group-hover:w-4 transition-all" />
      </span>

      <span
        className={`inline-flex items-center gap-1.5 border border-vermilion bg-vermilion-bg group-hover:bg-vermilion-hover truncate whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'
        }`}
      >
        {typeof index === 'number' && (
          <span className="font-semibold border-r border-vermilion/40 pr-1.5 tabular-nums">
            {index}
          </span>
        )}
        <span className="truncate">
          {filePath}:{lineLabel}
        </span>
      </span>
    </button>
  );
}
