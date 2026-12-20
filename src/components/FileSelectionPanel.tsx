/**
 * Transparent File Selection sheet displayed BEFORE the guide is written.
 * Styled as a drafting schedule listing files to read, left out, or skipped.
 */

import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, FolderOpen } from 'lucide-react';
import type { ExplanationLevel, SelectionPreview } from '../types';
import { HandFileIcon, HandFolderIcon } from './FieldIcons';

interface FileSelectionPanelProps {
  preview: SelectionPreview;
  explanationLevel: ExplanationLevel;
  onChangeLevel: (level: ExplanationLevel) => void;
  onSelectFolder: (folder: string | undefined) => void;
  onGenerate: (selectedPaths: string[]) => void;
  onBack: () => void;
  isLoadingFolder?: boolean;
}

type SelectionTab = 'included' | 'leftout' | 'skipped';

export function FileSelectionPanel({
  preview,
  explanationLevel,
  onChangeLevel,
  onSelectFolder,
  onGenerate,
  onBack,
  isLoadingFolder = false,
}: FileSelectionPanelProps) {
  const [selected, setSelected] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const c of preview.candidates) {
      if (c.selectedByDefault) initial.add(c.path);
    }
    return initial;
  });
  const [tab, setTab] = useState<SelectionTab>('included');

  const tokensUsed = useMemo(() => {
    let total = 0;
    for (const c of preview.candidates) {
      if (selected.has(c.path)) total += c.estimatedTokens;
    }
    return total;
  }, [preview.candidates, selected]);

  const budgetPct = Math.min(100, Math.round((tokensUsed / preview.tokenBudget) * 100));
  const overBudget = tokensUsed > preview.tokenBudget;

  const toggleFile = (filePath: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const includedFiles = preview.candidates.filter((c) => selected.has(c.path));
  const leftOutFiles = preview.candidates.filter((c) => !selected.has(c.path));

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 sm:py-10">
      <div className="drawing-sheet atlas-reveal relative p-5 sm:p-8">
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px h-3 w-3 border-t-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px h-3 w-3 border-t-2 border-r-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-ink" />

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 label-caps text-xs text-muted transition-colors hover:text-ink cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Choose a different repository</span>
        </button>

        <div className="mt-4 flex flex-col gap-4 border-b border-ink pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-vermilion">
              PRE-FLIGHT FILE SCHEDULE
            </p>
            <h1 className="mt-1 heading-block text-2xl sm:text-3xl text-ink">
              Review files before reading
            </h1>
            <p className="mt-1.5 font-mono text-xs text-muted">
              {preview.repo.fullName} · branch {preview.repo.defaultBranch} · commit{' '}
              {preview.repo.latestCommitSha ? preview.repo.latestCommitSha.slice(0, 7) : 'latest'}
              {preview.repo.selectedSubfolder ? ` · folder ${preview.repo.selectedSubfolder}/` : ''}
            </p>
          </div>

          <div className="flex items-center border border-ink self-start sm:self-auto shrink-0">
            {(['beginner', 'experienced'] as ExplanationLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChangeLevel(lvl)}
                className={`px-3 py-1.5 label-caps text-[11px] transition-colors whitespace-nowrap cursor-pointer ${
                  explanationLevel === lvl
                    ? 'bg-ink text-paper'
                    : 'bg-paper text-muted hover:text-ink'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Very large repository warning & folder picker */}
        {(preview.repo.isVeryLarge || preview.repo.selectedSubfolder) && (
          <div className="mt-5 border border-ink bg-surface px-4 py-4">
            <div className="flex items-start gap-2.5">
              <FolderOpen className="mt-0.5 h-4 w-4 text-ink shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">
                  {preview.repo.selectedSubfolder
                    ? `Focused on folder "${preview.repo.selectedSubfolder}/"`
                    : `Large repository (${preview.totalTreeEntries.toLocaleString()} files).`}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  For clearer drawings on large projects, pick a single folder to inspect (root README and config stay included).
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {preview.repo.selectedSubfolder && (
                    <button
                      type="button"
                      disabled={isLoadingFolder}
                      onClick={() => onSelectFolder(undefined)}
                      className="border border-ink bg-sheet px-2.5 py-1 label-caps text-[11px] text-ink hover:bg-ink hover:text-paper disabled:opacity-50 cursor-pointer"
                    >
                      Whole repo
                    </button>
                  )}
                  {preview.availableFolders.map((folder) => {
                    const active = preview.repo.selectedSubfolder === folder;
                    return (
                      <button
                        key={folder}
                        type="button"
                        disabled={isLoadingFolder}
                        onClick={() => onSelectFolder(folder)}
                        className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-xs transition-colors disabled:opacity-50 cursor-pointer ${
                          active
                            ? 'border-ink bg-ink text-paper'
                            : 'border-rule-strong bg-paper text-ink hover:border-vermilion'
                        }`}
                      >
                        <HandFolderIcon className="h-3 w-3" />
                        <span>{folder}/</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Token budget bar (hatched fill) */}
        <div className="mt-5 border border-rule bg-paper px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-ink">
              BUDGET:{' '}
              <span className={`font-semibold tabular-nums ${overBudget ? 'text-vermilion' : 'text-pencil-green'}`}>
                ~{tokensUsed.toLocaleString()}
              </span>{' '}
              <span className="text-muted tabular-nums">
                / {preview.tokenBudget.toLocaleString()} tok ({selected.size} files)
              </span>
            </span>
            {overBudget && (
              <span className="font-mono text-[11px] text-vermilion">
                Above target budget — multi-batch read enabled
              </span>
            )}
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden border border-rule bg-sheet">
            <div
              className={`h-full transition-all duration-200 ${overBudget ? 'hatch-vermilion' : 'hatch-green'}`}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
        </div>

        {/* Filter tabs */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
          <div className="flex flex-wrap items-center">
            {(
              [
                { id: 'included', label: `Will read (${includedFiles.length})` },
                { id: 'leftout', label: `Not selected (${leftOutFiles.length})` },
                { id: 'skipped', label: `Skipped (${preview.skippedFiles.length})` },
              ] as Array<{ id: SelectionTab; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`border border-r-0 last:border-r border-ink px-3 py-1.5 label-caps text-[11px] transition-colors whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'bg-ink text-paper'
                    : 'bg-paper text-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setSelected(new Set(preview.candidates.map((c) => c.path)))}
              className="label-caps text-[11px] text-muted underline-offset-4 hover:text-ink hover:underline cursor-pointer"
            >
              Select all
            </button>
            <span aria-hidden="true" className="text-muted">/</span>
            <button
              type="button"
              onClick={() => {
                const defaults = new Set<string>();
                for (const c of preview.candidates) {
                  if (c.selectedByDefault) defaults.add(c.path);
                }
                setSelected(defaults);
              }}
              className="label-caps text-[11px] text-muted underline-offset-4 hover:text-ink hover:underline cursor-pointer"
            >
              Reset recommended
            </button>
          </div>
        </div>

        {/* File list */}
        <div className="atlas-scroll mt-2 max-h-80 overflow-y-auto pr-1">
          {tab === 'included' &&
            (includedFiles.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">
                No files selected. Switch to &ldquo;Not selected&rdquo; to add files back.
              </p>
            ) : (
              <ul className="divide-y divide-rule">
                {includedFiles.map((file) => (
                  <li key={file.path} className="flex items-start justify-between gap-3 py-2.5">
                    <label className="flex min-w-0 flex-1 items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.has(file.path)}
                        onChange={() => toggleFile(file.path)}
                        className="mt-1 h-3.5 w-3.5 accent-pencil-green shrink-0 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <HandFileIcon className="h-3 w-3 text-pencil-green shrink-0" />
                          <span className="font-mono text-xs font-medium text-ink break-all">
                            {file.path}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">{file.rankReason}</p>
                      </div>
                    </label>
                    <span className="font-mono text-[11px] text-muted tabular-nums whitespace-nowrap shrink-0">
                      {file.lineCount}L · ~{file.estimatedTokens.toLocaleString()} tok
                    </span>
                  </li>
                ))}
              </ul>
            ))}

          {tab === 'leftout' &&
            (leftOutFiles.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">
                All eligible text files are currently selected to be read.
              </p>
            ) : (
              <ul className="divide-y divide-rule">
                {leftOutFiles.map((file) => (
                  <li key={file.path} className="flex items-start justify-between gap-3 py-2.5">
                    <label className="flex min-w-0 flex-1 items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.has(file.path)}
                        onChange={() => toggleFile(file.path)}
                        className="mt-1 h-3.5 w-3.5 accent-pencil-green shrink-0 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <span className="font-mono text-xs text-ink break-all">{file.path}</span>
                        <p className="mt-0.5 text-xs text-muted">{file.bucketReason}</p>
                      </div>
                    </label>
                    <span className="font-mono text-[11px] text-muted tabular-nums whitespace-nowrap shrink-0">
                      {file.lineCount}L · ~{file.estimatedTokens.toLocaleString()} tok
                    </span>
                  </li>
                ))}
              </ul>
            ))}

          {tab === 'skipped' &&
            (preview.skippedFiles.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">No files were skipped.</p>
            ) : (
              <ul className="divide-y divide-rule">
                {preview.skippedFiles.map((file) => (
                  <li
                    key={file.path}
                    className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between"
                  >
                    <span className="font-mono text-xs text-ink break-all">{file.path}</span>
                    <span className="text-xs text-muted sm:text-right">{file.reason}</span>
                  </li>
                ))}
              </ul>
            ))}
        </div>

        {/* Footer CTA */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-5">
          <p className="text-xs text-muted">
            Checking or unchecking files defines the exact scope of the drawing sheet.
          </p>
          <button
            type="button"
            disabled={selected.size === 0 || isLoadingFolder}
            onClick={() => onGenerate(Array.from(selected))}
            className="inline-flex items-center gap-2 border border-ink bg-ink px-6 py-2.5 text-xs label-caps text-paper transition-colors hover:bg-vermilion hover:border-vermilion disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <span>Generate guide ({selected.size} files)</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
