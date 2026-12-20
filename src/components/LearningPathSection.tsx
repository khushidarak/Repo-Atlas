/**
 * Feature 2: Learning path with verified checkpoints.
 *
 * Turns the guide's reading path into numbered engineering-sheet steps:
 * - Each step names one file, explains why it comes next, and lists prerequisite
 *   concepts to understand first.
 * - Unlocked steps load 2 four-option multiple-choice questions generated from
 *   that file and verified on the server against exact file lines.
 * - Unsupported questions are dropped on the server and the removed count is
 *   displayed right on the step card.
 * - The next step unlocks only after all verified questions in the current step
 *   (both questions when both pass verification) are answered correctly.
 * - Wrong answers reveal the cited explanation and allow immediate retry.
 * - Progress persists in localStorage keyed by (repo.fullName, repo.latestCommitSha).
 * - "Start over" clears ONLY the current repository's saved progress.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  CheckpointQuestion,
  ExplanationLevel,
  LearningStepCheckpoints,
  ReadingPathStep,
  RepoMetadata,
} from '../types';
import {
  clearLearningProgress,
  loadLearningProgress,
  saveLearningProgress,
  type StoredLearningProgress,
} from '../utils/cache';
import { CitationChip } from './CitationChip';

interface LearningPathSectionProps {
  repo: RepoMetadata;
  steps: ReadingPathStep[];
  files: Record<string, { path: string; content: string; lineCount: number }>;
  explanationLevel: ExplanationLevel;
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
  onRecordCheckpointStat?: (
    repoFullName: string,
    verifiedAdded: number,
    removedAdded: number
  ) => void;
}

function emptyProgress(): StoredLearningProgress {
  return {
    checkpoints: {},
    solvedQuestionIds: {},
    unlockedStepCount: 1,
    lastSelected: {},
  };
}

/**
 * Look up a file case-insensitively in the fetched files dictionary so minor
 * path casing differences never break checkpoint loading.
 */
function findFetchedFile(
  files: Record<string, { path: string; content: string; lineCount: number }>,
  filePath: string
) {
  if (files[filePath]) return files[filePath];
  const lower = filePath.toLowerCase();
  for (const [key, val] of Object.entries(files)) {
    if (key.toLowerCase() === lower) return val;
  }
  return undefined;
}

export function LearningPathSection({
  repo,
  steps,
  files,
  explanationLevel,
  onOpenCitation,
  onRecordCheckpointStat,
}: LearningPathSectionProps) {
  const [progress, setProgress] = useState<StoredLearningProgress>(() =>
    loadLearningProgress(repo.fullName, repo.latestCommitSha)
  );
  const [loadingByFile, setLoadingByFile] = useState<Record<string, boolean>>({});
  const [errorByFile, setErrorByFile] = useState<Record<string, string>>({});
  const [expandedRemoved, setExpandedRemoved] = useState<Record<string, boolean>>({});

  // Track which files have already been auto-requested during this mount to prevent loops
  const autoRequestedRef = useRef<Set<string>>(new Set());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());

  // Keep latest progress available inside async callbacks without stale closures
  const progressRef = useRef(progress);
  progressRef.current = progress;

  // Cancel any pending checkpoint requests when unmounting
  useEffect(() => {
    const map = controllersRef.current;
    return () => {
      map.forEach((ctrl) => ctrl.abort());
      map.clear();
    };
  }, []);

  const persistProgress = useCallback(
    (updater: (prev: StoredLearningProgress) => StoredLearningProgress) => {
      setProgress((prev) => {
        const next = updater(prev);
        saveLearningProgress(repo.fullName, repo.latestCommitSha, next);
        return next;
      });
    },
    [repo.fullName, repo.latestCommitSha]
  );

  const fetchCheckpointsForStep = useCallback(
    async (step: ReadingPathStep) => {
      const targetFile = findFetchedFile(files, step.file_path);
      if (!targetFile) {
        setErrorByFile((prev) => ({
          ...prev,
          [step.file_path]: `Source file ${step.file_path} was not included in the fetched snapshot.`,
        }));
        return;
      }

      // Cancel any duplicate in-flight request for this step
      const existing = controllersRef.current.get(step.file_path);
      if (existing) existing.abort();
      const controller = new AbortController();
      controllersRef.current.set(step.file_path, controller);

      setLoadingByFile((prev) => ({ ...prev, [step.file_path]: true }));
      setErrorByFile((prev) => {
        const copy = { ...prev };
        delete copy[step.file_path];
        return copy;
      });

      try {
        const res = await fetch('/api/learning-path/checkpoints', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            repoName: repo.fullName,
            filePath: targetFile.path,
            fileContent: targetFile.content,
            reason: step.reason,
            explanationLevel,
          }),
        });

        const payload = (await res.json()) as LearningStepCheckpoints & { error?: string };
        if (controller.signal.aborted) return;

        if (!res.ok || payload.error) {
          setErrorByFile((prev) => ({
            ...prev,
            [step.file_path]:
              payload.error || 'Could not generate checkpoint questions right now. Please retry.',
          }));
          return;
        }

        const checkpoint: LearningStepCheckpoints = {
          file_path: step.file_path,
          concepts_first: Array.isArray(payload.concepts_first) ? payload.concepts_first : [],
          questions: Array.isArray(payload.questions) ? payload.questions : [],
          removedCount: Number(payload.removedCount) || 0,
          removedReasons: Array.isArray(payload.removedReasons) ? payload.removedReasons : [],
        };

        // Reset solved answers only if regenerating this specific step
        persistProgress((prev) => {
          const nextSolved = { ...prev.solvedQuestionIds };
          nextSolved[step.file_path] = [];
          const nextLastSelected = { ...(prev.lastSelected ?? {}) };
          for (const q of checkpoint.questions) {
            delete nextLastSelected[q.id];
          }
          return {
            ...prev,
            checkpoints: {
              ...prev.checkpoints,
              [step.file_path]: checkpoint,
            },
            solvedQuestionIds: nextSolved,
            lastSelected: nextLastSelected,
          };
        });

        // Report newly verified/removed checkpoint counts to the Accuracy sheet
        onRecordCheckpointStat?.(
          repo.fullName,
          checkpoint.questions.length,
          checkpoint.removedCount
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorByFile((prev) => ({
          ...prev,
          [step.file_path]: 'Connection interrupted while loading checkpoint questions. Please retry.',
        }));
      } finally {
        if (controllersRef.current.get(step.file_path) === controller) {
          controllersRef.current.delete(step.file_path);
        }
        setLoadingByFile((prev) => ({ ...prev, [step.file_path]: false }));
      }
    },
    [explanationLevel, files, onRecordCheckpointStat, persistProgress, repo.fullName]
  );

  // Auto-load checkpoints for the highest currently unlocked step if not cached yet
  useEffect(() => {
    if (steps.length === 0) return;
    const unlockedIdx = Math.min(steps.length - 1, Math.max(0, progress.unlockedStepCount - 1));
    const currentStep = steps[unlockedIdx];
    if (!currentStep) return;

    const alreadyCached = Boolean(progress.checkpoints[currentStep.file_path]);
    const isLoading = Boolean(loadingByFile[currentStep.file_path]);
    const alreadyTried = autoRequestedRef.current.has(currentStep.file_path);

    if (!alreadyCached && !isLoading && !alreadyTried) {
      autoRequestedRef.current.add(currentStep.file_path);
      void fetchCheckpointsForStep(currentStep);
    }
  }, [fetchCheckpointsForStep, loadingByFile, progress.checkpoints, progress.unlockedStepCount, steps]);

  const handleSelectOption = (
    stepIndex: number,
    step: ReadingPathStep,
    question: CheckpointQuestion,
    optionIdx: number
  ) => {
    const isCorrect = optionIdx === question.correctIndex;
    const cp = progressRef.current.checkpoints[step.file_path];
    const totalRequired = cp?.questions.length ?? 0;

    persistProgress((prev) => {
      const existingSolved = new Set(prev.solvedQuestionIds[step.file_path] ?? []);
      if (isCorrect) existingSolved.add(question.id);

      const solvedArr = Array.from(existingSolved);
      const stepComplete = totalRequired > 0 && solvedArr.length >= totalRequired;
      const nextUnlocked = stepComplete
        ? Math.max(prev.unlockedStepCount, Math.min(steps.length, stepIndex + 2))
        : prev.unlockedStepCount;

      return {
        ...prev,
        solvedQuestionIds: {
          ...prev.solvedQuestionIds,
          [step.file_path]: solvedArr,
        },
        unlockedStepCount: nextUnlocked,
        lastSelected: {
          ...(prev.lastSelected ?? {}),
          [question.id]: optionIdx,
        },
      };
    });
  };

  const handleRetryQuestion = (questionId: string) => {
    persistProgress((prev) => {
      const nextLast = { ...(prev.lastSelected ?? {}) };
      delete nextLast[questionId];
      return {
        ...prev,
        lastSelected: nextLast,
      };
    });
  };

  const handleStartOver = () => {
    // Abort active fetches cleanly
    controllersRef.current.forEach((ctrl) => ctrl.abort());
    controllersRef.current.clear();
    autoRequestedRef.current.clear();

    // Clear ONLY this repository's saved progress in localStorage
    clearLearningProgress(repo.fullName, repo.latestCommitSha);

    setLoadingByFile({});
    setErrorByFile({});
    setExpandedRemoved({});
    setProgress(emptyProgress());
  };

  // Compute completed steps strictly from verified checkpoint answers
  const completedStepCount = steps.filter((step) => {
    const cp = progress.checkpoints[step.file_path];
    if (!cp || cp.questions.length === 0) return false;
    const solved = progress.solvedQuestionIds[step.file_path] ?? [];
    return solved.length >= cp.questions.length;
  }).length;

  const progressPct = steps.length > 0 ? Math.round((completedStepCount / steps.length) * 100) : 0;

  if (steps.length === 0) {
    return (
      <p className="text-sm italic text-muted">
        No verified reading path steps remained after the citation check.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {/* Progress bar & Start over control */}
      <div className="border border-ink bg-paper p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="label-caps text-[10.5px] text-muted">Learning progress</p>
            <p className="mt-0.5 font-mono text-xs text-ink tabular-nums">
              {completedStepCount} / {steps.length} steps completed ({progressPct}%)
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartOver}
            className="inline-flex items-center gap-1.5 border border-rule-strong bg-sheet px-3 py-1.5 label-caps text-[10.5px] text-ink transition-colors hover:border-vermilion hover:text-vermilion cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Start over</span>
          </button>
        </div>

        <div
          className="mt-3 h-3 w-full overflow-hidden border border-ink bg-sheet"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Learning path progress"
        >
          <div
            className="h-full hatch-green transition-all duration-500 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <p className="mt-2 font-mono text-[10.5px] text-muted">
          Saved locally for {repo.fullName}@{repo.latestCommitSha ? repo.latestCommitSha.slice(0, 7) : 'head'}. Unlock each step by answering its checkpoint questions correctly.
        </p>
      </div>

      {/* Numbered step cards */}
      <ol className="space-y-4">
        {steps.map((step, index) => {
          const isUnlocked = index < progress.unlockedStepCount;
          const checkpoint = progress.checkpoints[step.file_path];
          const solvedIds = new Set(progress.solvedQuestionIds[step.file_path] ?? []);
          const totalQuestions = checkpoint?.questions.length ?? 0;
          const isComplete = totalQuestions > 0 && solvedIds.size >= totalQuestions;
          const isLoading = Boolean(loadingByFile[step.file_path]);
          const stepError = errorByFile[step.file_path];
          const showRemovedDetails = Boolean(expandedRemoved[step.file_path]);

          const concepts =
            checkpoint && checkpoint.concepts_first.length > 0
              ? checkpoint.concepts_first
              : step.concepts_first ?? [];

          return (
            <li
              key={`${step.order}-${step.file_path}`}
              className={`border transition-colors ${
                isComplete
                  ? 'border-pencil-green bg-sheet'
                  : isUnlocked
                    ? 'border-ink bg-paper'
                    : 'border-rule bg-paper/60 opacity-80'
              }`}
            >
              {/* Step header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        isComplete
                          ? 'text-pencil-green'
                          : isUnlocked
                            ? 'text-vermilion'
                            : 'text-muted'
                      }`}
                    >
                      STEP {String(step.order).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCitation(step.file_path, step.line_start, step.line_end)
                      }
                      className="font-mono text-sm font-medium text-pencil-green underline-offset-4 hover:underline cursor-pointer break-all text-left"
                    >
                      {step.file_path}
                    </button>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink">{step.reason}</p>
                </div>

                {/* Status badge */}
                <div className="shrink-0">
                  {isComplete ? (
                    <span className="inline-flex items-center gap-1 border border-pencil-green bg-pencil-green/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-pencil-green">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Completed</span>
                    </span>
                  ) : isUnlocked ? (
                    <span className="inline-flex items-center gap-1 border border-ink bg-sheet px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-ink">
                      <span>Active</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 border border-rule-strong bg-sheet px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Locked</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Body: concepts to understand first + citation + checkpoints */}
              <div className="px-4 py-4 sm:px-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CitationChip
                    filePath={step.file_path}
                    lineStart={step.line_start}
                    lineEnd={step.line_end}
                    index={step.order}
                    onOpen={onOpenCitation}
                    compact
                  />
                  {isUnlocked && checkpoint && !isLoading && (
                    <button
                      type="button"
                      onClick={() => void fetchCheckpointsForStep(step)}
                      className="inline-flex items-center gap-1 font-mono text-[10.5px] text-muted hover:text-ink cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Regenerate questions</span>
                    </button>
                  )}
                </div>

                {concepts.length > 0 && (
                  <div className="border border-dashed border-rule-strong bg-sheet p-3">
                    <p className="label-caps text-[10px] text-muted">
                      Concepts to understand first
                    </p>
                    <ul className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2 text-xs text-ink">
                      {concepts.map((concept, idx) => (
                        <li key={`${concept}-${idx}`} className="flex items-start gap-2">
                          <span className="font-mono text-[10px] text-vermilion pt-0.5 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="leading-snug">{concept}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Locked message */}
                {!isUnlocked && (
                  <p className="font-mono text-[11px] text-muted">
                    Complete Step {String(step.order - 1).padStart(2, '0')} checkpoint questions correctly to unlock this step.
                  </p>
                )}

                {/* Unlocked checkpoint area */}
                {isUnlocked && (
                  <div className="space-y-3 border-t border-rule pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="label-caps text-[10.5px] text-ink">
                        Checkpoint questions
                        {checkpoint && totalQuestions > 0 && (
                          <span className="ml-2 font-mono text-muted normal-case">
                            ({solvedIds.size}/{totalQuestions} solved)
                          </span>
                        )}
                      </span>

                      {checkpoint && checkpoint.removedCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRemoved((prev) => ({
                              ...prev,
                              [step.file_path]: !prev[step.file_path],
                            }))
                          }
                          className="inline-flex items-center gap-1 font-mono text-[10.5px] text-vermilion hover:underline cursor-pointer"
                        >
                          {showRemovedDetails ? (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>
                            {checkpoint.removedCount} removed by citation check
                          </span>
                        </button>
                      )}
                    </div>

                    {showRemovedDetails && checkpoint && checkpoint.removedReasons.length > 0 && (
                      <ul className="border border-vermilion/40 bg-vermilion-bg px-3 py-2 space-y-1 font-mono text-[10.5px] text-ink">
                        {checkpoint.removedReasons.map((reason, idx) => (
                          <li key={idx}>• {reason}</li>
                        ))}
                      </ul>
                    )}

                    {/* Loading state */}
                    {isLoading && (
                      <div className="border border-rule bg-sheet px-4 py-4 font-mono text-xs text-muted">
                        Generating and verifying 2 checkpoint questions for {step.file_path}...
                      </div>
                    )}

                    {/* Error state with Retry (never stuck loading) */}
                    {!isLoading && stepError && (
                      <div className="border border-vermilion bg-vermilion-bg px-4 py-3 space-y-2">
                        <p className="font-mono text-xs text-vermilion">{stepError}</p>
                        <button
                          type="button"
                          onClick={() => void fetchCheckpointsForStep(step)}
                          className="inline-flex items-center gap-1.5 border border-ink bg-paper px-3 py-1.5 label-caps text-[10.5px] text-ink hover:bg-ink hover:text-paper cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      </div>
                    )}

                    {/* Prompt to load if somehow missing and not loading/errored */}
                    {!isLoading && !stepError && !checkpoint && (
                      <button
                        type="button"
                        onClick={() => void fetchCheckpointsForStep(step)}
                        className="inline-flex items-center gap-1.5 border border-ink bg-ink px-4 py-2 label-caps text-[11px] text-paper hover:bg-vermilion hover:border-vermilion cursor-pointer"
                      >
                        <span>Load checkpoint questions</span>
                      </button>
                    )}

                    {/* All questions dropped by citation verification */}
                    {!isLoading && !stepError && checkpoint && checkpoint.questions.length === 0 && (
                      <div className="border border-vermilion/50 bg-vermilion-bg px-4 py-3 space-y-2">
                        <p className="text-xs text-ink">
                          All {checkpoint.removedCount} generated question{checkpoint.removedCount === 1 ? '' : 's'} were removed because their cited lines did not support the answers.
                        </p>
                        <button
                          type="button"
                          onClick={() => void fetchCheckpointsForStep(step)}
                          className="inline-flex items-center gap-1.5 border border-ink bg-paper px-3 py-1.5 label-caps text-[10.5px] text-ink hover:bg-ink hover:text-paper cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          <span>Regenerate questions</span>
                        </button>
                      </div>
                    )}

                    {/* Verified questions */}
                    {!isLoading && checkpoint && checkpoint.questions.length > 0 && (
                      <div className="space-y-4">
                        {checkpoint.questions.map((q, qIdx) => {
                          const isSolved = solvedIds.has(q.id);
                          const selected = progress.lastSelected?.[q.id];
                          const isWrong = selected !== undefined && selected !== q.correctIndex;

                          return (
                            <div
                              key={q.id}
                              className="border border-rule bg-sheet p-4 space-y-3"
                            >
                              <div className="flex items-start gap-2.5">
                                <span className="font-mono text-[11px] font-semibold text-vermilion pt-0.5 shrink-0">
                                  Q{qIdx + 1}
                                </span>
                                <p className="text-sm font-medium leading-snug text-ink">
                                  {q.question}
                                </p>
                              </div>

                              <div className="grid grid-cols-1 gap-2">
                                {q.options.map((opt, optIdx) => {
                                  const picked = selected === optIdx;
                                  const rightChoice = optIdx === q.correctIndex;

                                  let optionClass =
                                    'border-rule-strong bg-paper text-ink hover:border-ink';
                                  if (isSolved && rightChoice) {
                                    optionClass =
                                      'border-pencil-green bg-pencil-green/10 text-ink';
                                  } else if (isSolved) {
                                    optionClass = 'border-rule bg-paper text-muted opacity-70';
                                  } else if (picked && !rightChoice) {
                                    optionClass =
                                      'border-vermilion bg-vermilion-bg text-ink';
                                  }

                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      disabled={isSolved}
                                      onClick={() =>
                                        handleSelectOption(index, step, q, optIdx)
                                      }
                                      className={`flex items-start gap-2.5 border px-3 py-2 text-left text-xs leading-relaxed transition-colors cursor-pointer disabled:cursor-default ${optionClass}`}
                                    >
                                      <span className="font-mono text-[10.5px] font-semibold uppercase pt-0.5 shrink-0 text-muted">
                                        {String.fromCharCode(65 + optIdx)}
                                      </span>
                                      <span className="flex-1">{opt}</span>
                                      {isSolved && rightChoice && (
                                        <Check className="h-3.5 w-3.5 text-pencil-green shrink-0 mt-0.5" aria-hidden="true" />
                                      )}
                                      {!isSolved && picked && !rightChoice && (
                                        <X className="h-3.5 w-3.5 text-vermilion shrink-0 mt-0.5" aria-hidden="true" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Feedback shown on right or wrong answer */}
                              {(isSolved || isWrong) && (
                                <div
                                  className={`border-l-2 pl-3 py-1 space-y-2 ${
                                    isSolved
                                      ? 'border-l-pencil-green'
                                      : 'border-l-vermilion'
                                  }`}
                                >
                                  <p className="text-xs leading-relaxed text-ink">
                                    <span
                                      className={`font-mono text-[10px] font-semibold uppercase tracking-[0.08em] mr-2 ${
                                        isSolved ? 'text-pencil-green' : 'text-vermilion'
                                      }`}
                                    >
                                      {isSolved ? 'Correct' : 'Not quite'}
                                    </span>
                                    {q.explanation}
                                  </p>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <CitationChip
                                      filePath={q.file_path}
                                      lineStart={q.line_start}
                                      lineEnd={q.line_end}
                                      index={qIdx + 1}
                                      onOpen={onOpenCitation}
                                      compact
                                    />
                                    {isWrong && (
                                      <button
                                        type="button"
                                        onClick={() => handleRetryQuestion(q.id)}
                                        className="inline-flex items-center gap-1 border border-ink bg-paper px-2.5 py-1 label-caps text-[10px] text-ink hover:bg-ink hover:text-paper cursor-pointer"
                                      >
                                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                        <span>Retry</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
