/**
 * Transparency panel showing which files were read, left out (token budget),
 * skipped (binary / lock / build / too large), and any claims removed by verification.
 */

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { BudgetReport, CitationAudit } from '../types';

interface FileAuditPanelProps {
  budget: BudgetReport;
  audit: CitationAudit;
  onSelectFile: (filePath: string, lineStart: number, lineEnd: number) => void;
}

type AuditTab = 'read' | 'skipped' | 'leftout' | 'citations';

export function FileAuditPanel({ budget, audit, onSelectFile }: FileAuditPanelProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<AuditTab>('read');

  const budgetPct = Math.min(100, Math.round((budget.tokensUsed / budget.tokenBudget) * 100));

  return (
    <div className="border border-rule bg-paper">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-surface cursor-pointer"
        aria-expanded={open}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink">
            <span className="label-caps text-[11px]">Coverage &amp; Audit Log</span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              {budget.readCount} read / {budget.leftOutCount} left out / {budget.skippedCount} skipped
            </span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="font-mono text-[11px] tabular-nums">
              <span className="text-pencil-green">{audit.verifiedCount} verified</span>
              <span className="text-muted">, </span>
              <span className={audit.removedCount > 0 ? 'text-vermilion' : 'text-muted'}>
                {audit.removedCount} removed
              </span>
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[10.5px] text-muted">
            Budget: {budget.tokensUsed.toLocaleString()} / {budget.tokenBudget.toLocaleString()} tokens ({budgetPct}%)
          </p>
        </div>
        <span className="shrink-0 text-ink" aria-hidden="true">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <div className="border-t border-rule px-4 py-4">
          <div className="mb-4 flex flex-wrap items-center border-b border-ink pb-3">
            {(
              [
                { id: 'read', label: `Read (${budget.readCount})` },
                { id: 'skipped', label: `Skipped (${budget.skippedCount})` },
                { id: 'leftout', label: `Left out (${budget.leftOutCount})` },
                { id: 'citations', label: `Removed (${audit.removedCount})` },
              ] as Array<{ id: AuditTab; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`border border-r-0 last:border-r border-ink px-3 py-1 label-caps text-[10.5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id
                    ? 'bg-ink text-paper'
                    : 'bg-sheet text-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="atlas-scroll max-h-72 overflow-y-auto pr-1 text-sm">
            {tab === 'read' && (
              <ul className="divide-y divide-rule">
                {budget.readFilesMeta.map((file) => (
                  <li key={file.path} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-baseline sm:justify-between">
                    <button
                      type="button"
                      onClick={() => onSelectFile(file.path, 1, Math.min(20, file.lineCount))}
                      className="text-left font-mono text-xs text-pencil-green underline-offset-4 hover:underline cursor-pointer break-all"
                    >
                      {file.path}
                    </button>
                    <span className="text-xs text-muted sm:text-right">
                      {file.rankReason} ·{' '}
                      <span className="font-mono tabular-nums">
                        {file.lineCount}L, ~{file.estimatedTokens.toLocaleString()} tok
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {tab === 'skipped' &&
              (budget.skippedFiles.length === 0 ? (
                <p className="py-4 text-xs text-muted">No files were skipped in this repository.</p>
              ) : (
                <ul className="divide-y divide-rule">
                  {budget.skippedFiles.map((file) => (
                    <li key={file.path} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between">
                      <span className="font-mono text-xs text-ink break-all">{file.path}</span>
                      <span className="text-xs text-muted sm:text-right">{file.reason}</span>
                    </li>
                  ))}
                </ul>
              ))}

            {tab === 'leftout' &&
              (budget.leftOutFiles.length === 0 ? (
                <p className="py-4 text-xs text-muted">
                  Every eligible text file fit inside the reading token budget.
                </p>
              ) : (
                <ul className="divide-y divide-rule">
                  {budget.leftOutFiles.map((file) => (
                    <li key={file.path} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between">
                      <span className="font-mono text-xs text-ink break-all">{file.path}</span>
                      <span className="text-xs text-muted sm:text-right">{file.reason}</span>
                    </li>
                  ))}
                </ul>
              ))}

            {tab === 'citations' &&
              (audit.removedItems.length === 0 ? (
                <p className="py-4 text-xs text-pencil-green">
                  All {audit.totalClaims} citations matched real files and line ranges. Zero claims were removed.
                </p>
              ) : (
                <ul className="divide-y divide-rule">
                  {audit.removedItems.map((item, idx) => (
                    <li key={`${item.section}-${item.file_path}-${idx}`} className="py-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span className="label-caps text-[10.5px] text-ink">{item.section}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-vermilion">
                          {item.file_path || '(empty)'}
                          {item.line_start ? `: L${item.line_start}–${item.line_end}` : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink">{item.claim}</p>
                      <p className="mt-0.5 font-hand text-base text-vermilion leading-snug">
                        removed: {item.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
