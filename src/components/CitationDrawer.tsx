/**
 * Detail Sheet drawer: opens as a side panel on desktop and a bottom sheet on mobile.
 * - Cited lines are marked with a crisp vermilion red bracket along the left margin.
 * - Feature 1 ("Explain this line"): every code line is clickable and opens a verified
 *   plain-English explanation panel (docked inside on desktop, bottom sheet on mobile).
 * - Blank or punctuation-only lines show "Nothing to explain here" without calling the API.
 * - Explanations are cached in localStorage by (repo, commit SHA, file path, line number).
 */

import { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, RotateCcw, X } from 'lucide-react';
import type { ExplanationLevel, FileSummary, LineExplanationResult, RepoMetadata } from '../types';
import { loadCachedLineExplanation, saveCachedLineExplanation } from '../utils/cache';
import { HandFileIcon } from './FieldIcons';

export interface ActiveCitation {
  filePath: string;
  lineStart: number;
  lineEnd: number;
}

interface CitationDrawerProps {
  citation: ActiveCitation | null;
  files: Record<string, { path: string; content: string; lineCount: number }>;
  summaries: FileSummary[];
  repo: RepoMetadata;
  explanationLevel: ExplanationLevel;
  onRecordLineStat?: (repoFullName: string, verified: boolean) => void;
  onClose: () => void;
}

/**
 * Client-side mirror of server blank/punctuation guard so clicking braces or
 * empty lines responds instantaneously with zero API requests.
 */
function isBlankOrPunctuation(line: string): boolean {
  return !/[A-Za-z0-9]/.test(line ?? '');
}

export function CitationDrawer({
  citation,
  files,
  summaries,
  repo,
  explanationLevel,
  onRecordLineStat,
  onClose,
}: CitationDrawerProps) {
  const firstHighlightedRef = useRef<HTMLTableRowElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [lineResult, setLineResult] = useState<LineExplanationResult | null>(null);
  const [lineLoading, setLineLoading] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  useEffect(() => {
    if (!citation) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedLine !== null) {
          setSelectedLine(null);
          setLineResult(null);
          setLineError(null);
          abortRef.current?.abort();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [citation, selectedLine, onClose]);

  useEffect(() => {
    // Reset line explanation when switching to a different file citation
    abortRef.current?.abort();
    setSelectedLine(null);
    setLineResult(null);
    setLineError(null);
    setLineLoading(false);

    if (citation && firstHighlightedRef.current) {
      firstHighlightedRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [citation]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!citation) return null;

  const file = files[citation.filePath];
  const summary = summaries.find((s) => s.path === citation.filePath);
  const lines = file ? file.content.split(/\r?\n/) : [];
  const hasRange = citation.lineStart > 0 && citation.lineEnd >= citation.lineStart;
  const lineLabel =
    citation.lineStart === citation.lineEnd
      ? `L${citation.lineStart}`
      : `L${citation.lineStart}–${citation.lineEnd}`;

  const githubUrl = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/blob/${encodeURIComponent(repo.defaultBranch)}/${citation.filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}${hasRange ? `#L${citation.lineStart}-L${citation.lineEnd}` : ''}`;

  const handleExplainLine = async (lineNumber: number, bypassCache = false) => {
    if (!file) return;
    const rawLine = lines[lineNumber - 1] ?? '';

    abortRef.current?.abort();
    setSelectedLine(lineNumber);
    setLineError(null);

    // 1. Blank or punctuation-only line: show immediately without calling the model
    if (isBlankOrPunctuation(rawLine)) {
      setLineLoading(false);
      setLineResult({
        status: 'empty',
        verified: false,
        lineNumber,
        quote: rawLine,
        explanation: '',
        message: 'Nothing to explain here',
      });
      return;
    }

    // 2. Check localStorage cache keyed by (repo, commit SHA, file path, line number)
    if (!bypassCache) {
      const cached = loadCachedLineExplanation(
        repo.fullName,
        repo.latestCommitSha,
        citation.filePath,
        lineNumber
      );
      if (cached) {
        setLineLoading(false);
        setLineResult(cached);
        return;
      }
    }

    // 3. Call server-side Gemini endpoint with AbortController so rapid clicks never stick
    const controller = new AbortController();
    abortRef.current = controller;
    setLineResult(null);
    setLineLoading(true);

    try {
      const res = await fetch('/api/explain-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          repoName: repo.fullName,
          filePath: citation.filePath,
          fileContent: file.content,
          lineNumber,
          explanationLevel,
        }),
      });

      const payload = (await res.json()) as LineExplanationResult & { error?: string };
      if (!res.ok || payload.error) {
        setLineError(payload.error || 'Could not explain this line right now. Please try again.');
        return;
      }

      setLineResult(payload);

      // Cache verified and unverified results (never cache empty/transient errors)
      if (payload.status === 'verified' || payload.status === 'unverified') {
        saveCachedLineExplanation(
          repo.fullName,
          repo.latestCommitSha,
          citation.filePath,
          lineNumber,
          payload
        );
        onRecordLineStat?.(repo.fullName, payload.status === 'verified');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setLineError('Connection was interrupted while explaining this line. Click Retry.');
    } finally {
      if (abortRef.current === controller) {
        setLineLoading(false);
      }
    }
  };

  const closeLinePanel = () => {
    abortRef.current?.abort();
    setSelectedLine(null);
    setLineResult(null);
    setLineError(null);
    setLineLoading(false);
  };

  const renderExplainBody = () => {
    if (lineLoading) {
      return (
        <div className="py-3 font-mono text-xs text-muted">
          Checking line {selectedLine} against {citation.filePath}...
        </div>
      );
    }

    if (lineError) {
      return (
        <div className="space-y-2.5 border border-vermilion bg-vermilion-bg p-3 text-xs">
          <p className="text-vermilion">{lineError}</p>
          {selectedLine !== null && (
            <button
              type="button"
              onClick={() => handleExplainLine(selectedLine, true)}
              className="inline-flex items-center gap-1.5 border border-vermilion bg-sheet px-2.5 py-1 label-caps text-[10.5px] text-vermilion hover:bg-vermilion hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      );
    }

    if (!lineResult) return null;

    if (lineResult.status === 'empty') {
      return (
        <div className="space-y-2 py-1">
          <p className="text-sm text-muted">Nothing to explain here</p>
          <p className="font-mono text-[11px] text-muted/80">
            Line {lineResult.lineNumber} is blank or contains only punctuation.
          </p>
        </div>
      );
    }

    if (lineResult.status === 'unverified') {
      return (
        <div className="space-y-2 border border-vermilion bg-vermilion-bg p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-vermilion px-1.5 py-0.5 label-caps text-[10px] text-vermilion">
              not verified
            </span>
            <span className="font-mono text-[11px] text-muted">
              Line {lineResult.lineNumber}
            </span>
          </div>
          <p className="font-hand text-base text-vermilion leading-snug">
            removed: quote did not match source file
          </p>
        </div>
      );
    }

    // Verified explanation
    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 border border-pencil-green bg-pencil-green-bg px-1.5 py-0.5 label-caps text-[10px] text-pencil-green">
            <Check className="h-3 w-3" aria-hidden="true" />
            <span>verified</span>
          </span>
          <span className="font-mono text-[11px] text-ink font-medium">
            Line {lineResult.lineNumber}
          </span>
          {lineResult.functionContext && (
            <span className="font-mono text-[11px] text-muted">
              · in <span className="text-ink">{lineResult.functionContext}</span>
            </span>
          )}
          {lineResult.fromCache && (
            <span className="font-hand text-[15px] text-muted ml-auto">cached</span>
          )}
        </div>

        {/* Exact quoted line */}
        <pre className="overflow-x-auto border border-rule-strong bg-paper px-3 py-2 font-mono text-[12px] text-ink">
          <code>
            <span className="select-none text-vermilion mr-2">{lineResult.lineNumber}:</span>
            {lineResult.quote}
          </code>
        </pre>

        {/* Plain-English explanation */}
        <p className="text-sm leading-relaxed text-ink">
          {lineResult.explanation}
        </p>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail sheet for ${citation.filePath}`}
    >
      {/* Flat dim backdrop (no blur) */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close detail sheet"
        className="absolute inset-0 bg-ink/40 dark:bg-black/60 cursor-pointer"
      />

      {/* Detail sheet: bottom sheet on mobile, right panel on desktop */}
      <div className="drawer-up md:drawer-right relative z-10 flex h-[82vh] w-full flex-col border-t-2 border-ink bg-sheet md:h-full md:w-[min(700px,56vw)] md:border-l-2 md:border-t-0">
        {/* Mobile grab bar */}
        <div className="flex justify-center pt-2 pb-1 md:hidden" aria-hidden="true">
          <div className="h-0.5 w-10 bg-ink" />
        </div>

        {/* Detail sheet title bar */}
        <div className="flex items-start justify-between gap-4 border-b border-ink bg-paper px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="label-caps text-[10px] text-vermilion tracking-[0.12em]">
              DETAIL SHEET · {repo.owner}/{repo.repo}
            </div>
            <div className="mt-1 flex items-center gap-2 text-pencil-green">
              <HandFileIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-mono text-sm font-medium text-ink">
                {citation.filePath}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted">
              {hasRange && (
                <span className="text-vermilion font-medium">
                  [ {lineLabel} ]
                </span>
              )}
              {file && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{file.lineCount} lines</span>
                </>
              )}
              {summary?.role && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{summary.role}</span>
                </>
              )}
              {file && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-ink">Click any line to explain</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 border border-ink bg-sheet px-2.5 py-1.5 text-[11px] label-caps text-ink transition-colors hover:bg-surface whitespace-nowrap shrink-0"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center border border-ink bg-sheet text-ink transition-colors hover:bg-vermilion hover:border-vermilion hover:text-white focus-visible:outline-2 focus-visible:outline-vermilion cursor-pointer"
              aria-label="Close detail sheet"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary annotation */}
        {summary && (
          <div className="border-b border-rule bg-surface px-5 py-2.5 text-xs leading-relaxed text-ink">
            <span className="label-caps text-[10px] text-muted mr-2">Note</span>
            {summary.summary}
          </div>
        )}

        {/* Code sheet with vermilion red margin bracket & clickable lines */}
        <div className="atlas-scroll flex-1 overflow-auto bg-paper py-3 font-mono text-[12.5px] leading-relaxed">
          {!file ? (
            <div className="px-6 py-10 text-center font-body text-sm text-muted">
              This file was not loaded into the reading budget, so its source lines cannot be displayed here.
              Use the GitHub link above to inspect it directly.
            </div>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((line, index) => {
                  const lineNum = index + 1;
                  const isHighlighted =
                    hasRange && lineNum >= citation.lineStart && lineNum <= citation.lineEnd;
                  const isFirstHighlighted = isHighlighted && lineNum === citation.lineStart;
                  const isLastHighlighted = isHighlighted && lineNum === citation.lineEnd;
                  const isSelectedLine = selectedLine === lineNum;

                  const bracketClasses = isHighlighted
                    ? `code-bracket-cell ${isFirstHighlighted ? 'code-bracket-start' : ''} ${isLastHighlighted ? 'code-bracket-end' : ''}`
                    : '';

                  return (
                    <tr
                      key={lineNum}
                      ref={isFirstHighlighted ? firstHighlightedRef : null}
                      onClick={() => handleExplainLine(lineNum)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleExplainLine(lineNum);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      aria-label={`Explain line ${lineNum}`}
                      aria-pressed={isSelectedLine}
                      className={`cursor-pointer transition-colors focus-visible:outline-1 focus-visible:outline-inset focus-visible:outline-vermilion ${
                        isSelectedLine
                          ? 'bg-pencil-green-bg'
                          : isHighlighted
                          ? 'code-line-cited hover:bg-vermilion-hover'
                          : 'hover:bg-surface'
                      }`}
                    >
                      <td
                        className={`w-14 select-none pl-4 pr-3 py-0.5 text-right align-top text-[11px] tabular-nums ${bracketClasses} ${
                          isSelectedLine
                            ? 'font-bold text-pencil-green'
                            : isHighlighted
                            ? 'font-semibold text-vermilion'
                            : 'text-muted/70'
                        }`}
                      >
                        {lineNum}
                      </td>
                      <td className="whitespace-pre pr-5 py-0.5 text-ink">
                        {line || ' '}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Desktop docked Line Explanation panel (hidden on mobile where bottom sheet renders) */}
        {selectedLine !== null && (
          <div className="hidden md:block border-t-2 border-ink bg-sheet px-5 py-4 max-h-[38%] overflow-y-auto atlas-scroll">
            <div className="flex items-center justify-between gap-3 border-b border-rule pb-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="label-caps text-xs text-ink">Explain Line {selectedLine}</span>
                <span className="font-mono text-[10.5px] text-muted truncate max-w-[300px]">
                  {citation.filePath}
                </span>
              </div>
              <button
                type="button"
                onClick={closeLinePanel}
                aria-label="Close line explanation"
                className="inline-flex h-6 w-6 items-center justify-center border border-rule-strong bg-paper text-ink hover:border-vermilion hover:text-vermilion cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {renderExplainBody()}
          </div>
        )}
      </div>

      {/* Mobile Bottom Sheet for Line Explanation */}
      {selectedLine !== null && (
        <div
          className="md:hidden fixed inset-x-0 bottom-0 z-[60] max-h-[58vh] flex flex-col border-t-2 border-ink bg-sheet drawer-up"
          role="region"
          aria-label={`Explanation for line ${selectedLine}`}
        >
          <div className="flex justify-center pt-2 pb-1" aria-hidden="true">
            <div className="h-0.5 w-10 bg-ink" />
          </div>
          <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2.5">
            <span className="label-caps text-xs text-ink">Explain Line {selectedLine}</span>
            <button
              type="button"
              onClick={closeLinePanel}
              aria-label="Close line explanation"
              className="inline-flex h-7 w-7 items-center justify-center border border-ink bg-paper text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="atlas-scroll overflow-y-auto px-4 py-3.5">
            {renderExplainBody()}
          </div>
        </div>
      )}
    </div>
  );
}
