/**
 * Ruler-style drafting progress bar shown while Repo Atlas inspects and draws a repo.
 * Fills left to right with crisp ruler tick marks and uppercase step indicators.
 */

import { Check } from 'lucide-react';
import { CompassLogo } from './FieldIcons';

export type LoadingStepId = 'fetching' | 'selecting' | 'reading' | 'writing' | 'checking';

const ORDERED_STEPS: Array<{ id: LoadingStepId; short: string; label: string; detail: string }> = [
  { id: 'fetching', short: 'Fetch', label: 'Fetching repository files', detail: 'Reading public metadata and file tree.' },
  { id: 'selecting', short: 'Select', label: 'Choosing important files', detail: 'Skipping binaries, locks, and noise.' },
  { id: 'reading', short: 'Read', label: 'Reading selected files', detail: 'Extracting grounded summaries in batches.' },
  { id: 'writing', short: 'Draft', label: 'Drafting the guide sheet', detail: 'Building explanations and architecture layers.' },
  { id: 'checking', short: 'Verify', label: 'Checking citations & arrows', detail: 'Confirming every path, line, and connection.' },
];

interface LoadingTrailProps {
  repoInput: string;
  currentStep: LoadingStepId;
  message: string;
  completedFiles?: number;
  totalFiles?: number;
}

export function LoadingTrail({
  repoInput,
  currentStep,
  message,
  completedFiles,
  totalFiles,
}: LoadingTrailProps) {
  const activeIdx = Math.max(0, ORDERED_STEPS.findIndex((s) => s.id === currentStep));
  const progressRatio =
    totalFiles && currentStep === 'reading'
      ? Math.min(0.76, 0.48 + ((completedFiles ?? 0) / Math.max(1, totalFiles)) * 0.28)
      : Math.min(0.96, (activeIdx + 0.35) / ORDERED_STEPS.length);
  const progressPct = Math.round(progressRatio * 100);

  return (
    <section className="mx-auto max-w-3xl px-4 py-14 sm:py-24">
      <div className="drawing-sheet atlas-reveal relative p-6 sm:p-10">
        {/* Corner ticks */}
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px h-3 w-3 border-t-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px h-3 w-3 border-t-2 border-r-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-ink" />

        <div className="flex items-center justify-between gap-4 border-b border-ink pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <CompassLogo className="h-6 w-6 text-ink shrink-0" />
            <div className="min-w-0">
              <h1 className="heading-block text-2xl sm:text-3xl text-ink">
                Drafting sheet
              </h1>
              <p className="mt-0.5 truncate font-mono text-xs text-muted">
                {repoInput}
              </p>
            </div>
          </div>
          <span className="font-mono text-xl font-semibold text-vermilion tabular-nums shrink-0">
            {progressPct}%
          </span>
        </div>

        {/* Ruler-style progress bar filling left to right with tick marks */}
        <div className="mt-8" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="flex justify-between font-mono text-[9.5px] text-muted mb-1 select-none" aria-hidden="true">
            <span>0</span>
            <span>20</span>
            <span>40</span>
            <span>60</span>
            <span>80</span>
            <span>100</span>
          </div>
          <div className="relative h-8 w-full border border-ink bg-paper overflow-hidden">
            {/* Filled bar */}
            <div
              className="absolute inset-y-0 left-0 bg-pencil-green-bg border-r-2 border-vermilion transition-all duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
            {/* Tick marks overlay */}
            <div className="ruler-ticks absolute inset-0 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        {/* Step index strip */}
        <ol className="mt-5 grid grid-cols-5 border border-rule divide-x divide-rule">
          {ORDERED_STEPS.map((step, idx) => {
            const isDone = idx < activeIdx;
            const isActive = idx === activeIdx;
            return (
              <li
                key={step.id}
                className={`px-2 py-2 text-center transition-colors ${
                  isDone
                    ? 'bg-pencil-green-bg text-pencil-green'
                    : isActive
                    ? 'bg-vermilion-bg text-vermilion'
                    : 'bg-paper text-muted'
                }`}
              >
                <div className="flex items-center justify-center gap-1 font-mono text-[10px]">
                  {isDone ? (
                    <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <span>{String(idx + 1).padStart(2, '0')}</span>
                  )}
                </div>
                <div className="mt-0.5 label-caps text-[10.5px]">{step.short}</div>
              </li>
            );
          })}
        </ol>

        {/* Live status message */}
        <p className="mt-6 font-mono text-xs text-ink border-l-2 border-vermilion pl-3 py-1" aria-live="polite">
          {message || 'Preparing drawing sheet...'}
        </p>

        {/* Checklist */}
        <ul className="mt-6 divide-y divide-rule border-t border-rule text-xs">
          {ORDERED_STEPS.map((step, idx) => {
            const isDone = idx < activeIdx;
            const isActive = idx === activeIdx;
            return (
              <li
                key={`${step.id}-detail`}
                className={`flex items-baseline justify-between gap-4 py-2.5 ${
                  isActive ? 'text-ink font-medium' : isDone ? 'text-pencil-green' : 'text-muted/60'
                }`}
              >
                <span>
                  {isDone ? '✓ ' : isActive ? '▸ ' : '· '}
                  {step.label}
                  {isActive && step.id === 'reading' && totalFiles
                    ? ` (${completedFiles ?? 0}/${totalFiles})`
                    : ''}
                </span>
                <span className="hidden sm:inline text-right text-muted">{step.detail}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
