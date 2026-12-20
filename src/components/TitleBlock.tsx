/**
 * Engineering drawing Title Block table used on the bottom-right corner of the
 * Landing sheet and at the top of every Guide sheet (always showing owner/repo).
 */

interface TitleBlockProps {
  title: string;
  owner?: string;
  repoName?: string;
  scale?: string;
  revision?: string;
  date?: string;
  sheet?: string;
  branch?: string;
  className?: string;
}

export function TitleBlock({
  title,
  owner,
  repoName,
  scale = '1 : repo',
  revision = 'v2.0',
  date,
  sheet = '00 / 08',
  branch,
  className = '',
}: TitleBlockProps) {
  const displayDate =
    date ||
    new Date().toISOString().slice(0, 10);

  return (
    <div
      className={`border border-ink bg-sheet text-ink font-mono text-[11px] leading-tight select-none ${className}`}
      aria-label="Drawing title block"
    >
      {/* Top title row */}
      <div className="border-b border-ink px-3 py-2">
        <div className="text-[9px] uppercase tracking-[0.12em] text-muted">
          {owner && repoName ? 'SUBJECT / REPOSITORY' : 'DRAWING TITLE'}
        </div>
        <div className="mt-0.5 font-display text-lg font-bold uppercase tracking-[0.07em] text-ink break-words">
          {owner && repoName ? `${owner}/${repoName}` : title}
        </div>
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 divide-x divide-ink border-b border-ink">
        <div className="px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-[0.12em] text-muted">
            {owner ? 'OWNER' : 'DRAFTING TOOL'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-ink font-medium">
            {owner || 'REPO ATLAS'}
          </div>
        </div>
        <div className="px-3 py-1.5">
          <div className="text-[9px] uppercase tracking-[0.12em] text-muted">
            {repoName ? 'NAME' : 'SCALE'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-ink font-medium">
            {repoName || scale}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 divide-x divide-ink">
        <div className="px-2.5 py-1.5">
          <div className="text-[9px] uppercase tracking-[0.12em] text-muted">
            {branch ? 'REF' : 'REV'}
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-ink tabular-nums">
            {branch || revision}
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[9px] uppercase tracking-[0.12em] text-muted">
            {owner && repoName ? 'SCALE' : 'SHEET'}
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-ink tabular-nums">
            {owner && repoName ? scale : sheet}
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[9px] uppercase tracking-[0.12em] text-muted">DATE</div>
          <div className="mt-0.5 truncate text-[10.5px] text-ink tabular-nums">
            {displayDate}
          </div>
        </div>
      </div>
    </div>
  );
}
