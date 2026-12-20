/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Moon, RotateCcw, Sun } from 'lucide-react';
import type {
  AnalysisResult,
  AnalyzeProgressEvent,
  BenchmarkRepoRun,
  CitationHistoryEntry,
  ExplanationLevel,
  RepoFeatureStats,
  RepoGuide,
  SelectionPreview,
} from './types';
import { APP_VERSION, EXAMPLE_REPOS } from './data/benchmark';
import {
  buildGuideCacheKey,
  clearAllFeatureStats,
  loadAllFeatureStats,
  loadCachedGuide,
  removeCachedGuide,
  saveAllFeatureStats,
  saveCachedGuide,
} from './utils/cache';
import { CompassLogo } from './components/FieldIcons';
import { LoadingTrail, type LoadingStepId } from './components/LoadingTrail';
import { FileSelectionPanel } from './components/FileSelectionPanel';
import { GuideView } from './components/GuideView';
import { CitationDrawer, type ActiveCitation } from './components/CitationDrawer';
import { HowItWorksPanel } from './components/HowItWorksPanel';
import { AccuracyView } from './components/AccuracyView';
import { TitleBlock } from './components/TitleBlock';

type ViewMode = 'landing' | 'selecting' | 'loading' | 'guide' | 'error' | 'accuracy';

const THEME_KEY = 'repo-atlas-theme-v3';
const BENCHMARK_KEY = 'repo-atlas-benchmark-runs';
const HISTORY_KEY = 'repo-atlas-citation-history';
const LAST_EVAL_DATE_KEY = 'repo-atlas-last-eval-date';

const PLACEHOLDER_EXAMPLES = [
  'github.com/developit/mitt',
  'github.com/pallets/itsdangerous',
  'github.com/lukeed/clsx',
  'github.com/kelseyhightower/envconfig',
];

const DRAWING_SPECS = [
  { code: 'A-01', title: 'Plain-English Guides', detail: 'Summary, setup steps, glossary, and reading path at two levels.' },
  { code: 'A-02', title: 'Checked Citations', detail: 'Every claim carries a leader line to real file paths and line bounds.' },
  { code: 'A-03', title: 'Orthogonal Diagrams', detail: 'Strict horizontal Architecture layers, Modules, and Flow views.' },
  { code: 'A-04', title: 'Measured Accuracy', detail: 'Evaluated on 10 public repositories with precision and recall.' },
];

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      // Light drafting paper (#EEF3F1) is the default; blueprint dark mode is toggled
      return saved === 'dark';
    } catch {
      return false;
    }
  });

  const [view, setView] = useState<ViewMode>('landing');
  const [repoInput, setRepoInput] = useState('');
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [lastAttemptedUrl, setLastAttemptedUrl] = useState('');
  const [selectionPreview, setSelectionPreview] = useState<SelectionPreview | null>(null);
  const [isLoadingFolder, setIsLoadingFolder] = useState(false);
  const [explanationLevel, setExplanationLevel] = useState<ExplanationLevel>('beginner');
  const [isSwitchingLevel, setIsSwitchingLevel] = useState(false);
  const [levelError, setLevelError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [activeCitation, setActiveCitation] = useState<ActiveCitation | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  const [loadingStep, setLoadingStep] = useState<LoadingStepId>('fetching');
  const [loadingMessage, setLoadingMessage] = useState('Connecting to GitHub...');
  const [completedFiles, setCompletedFiles] = useState<number | undefined>(undefined);
  const [totalFiles, setTotalFiles] = useState<number | undefined>(undefined);

  const [errorMessage, setErrorMessage] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const [benchmarkRuns, setBenchmarkRuns] = useState<Record<string, BenchmarkRepoRun>>(() =>
    readStoredJson<Record<string, BenchmarkRepoRun>>(BENCHMARK_KEY, {})
  );
  const [citationHistory, setCitationHistory] = useState<CitationHistoryEntry[]>(() =>
    readStoredJson<CitationHistoryEntry[]>(HISTORY_KEY, [])
  );
  const [lastEvaluationDate, setLastEvaluationDate] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(LAST_EVAL_DATE_KEY);
    } catch {
      return null;
    }
  });
  const [featureStats, setFeatureStats] = useState<Record<string, RepoFeatureStats>>(() =>
    loadAllFeatureStats()
  );

  // Track verified vs. removed line explanations per repository for the Accuracy sheet
  const recordLineStat = useCallback((repoFullName: string, verified: boolean) => {
    const key = repoFullName.toLowerCase();
    setFeatureStats((prev) => {
      const current: RepoFeatureStats = prev[key] ?? {
        lineVerified: 0,
        lineRemoved: 0,
        checkpointVerified: 0,
        checkpointRemoved: 0,
      };
      const next: Record<string, RepoFeatureStats> = {
        ...prev,
        [key]: {
          ...current,
          lineVerified: current.lineVerified + (verified ? 1 : 0),
          lineRemoved: current.lineRemoved + (verified ? 0 : 1),
        },
      };
      saveAllFeatureStats(next);
      return next;
    });
  }, []);

  // Track verified vs. removed checkpoint questions per repository for the Accuracy sheet
  const recordCheckpointStat = useCallback(
    (repoFullName: string, verifiedAdded: number, removedAdded: number) => {
      if (verifiedAdded <= 0 && removedAdded <= 0) return;
      const key = repoFullName.toLowerCase();
      setFeatureStats((prev) => {
        const current: RepoFeatureStats = prev[key] ?? {
          lineVerified: 0,
          lineRemoved: 0,
          checkpointVerified: 0,
          checkpointRemoved: 0,
        };
        const next: Record<string, RepoFeatureStats> = {
          ...prev,
          [key]: {
            ...current,
            checkpointVerified: current.checkpointVerified + verifiedAdded,
            checkpointRemoved: current.checkpointRemoved + removedAdded,
          },
        };
        saveAllFeatureStats(next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    if (view !== 'landing' || repoInput) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const timer = window.setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % PLACEHOLDER_EXAMPLES.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [view, repoInput]);

  const recordCitationHistory = (result: AnalysisResult) => {
    const entry: CitationHistoryEntry = {
      fullName: result.repo.fullName,
      analyzedAt: new Date().toISOString(),
      totalClaims: result.citationAudit.totalClaims,
      verifiedCount: result.citationAudit.verifiedCount,
      removedCount: result.citationAudit.removedCount,
      diagramTotalArrows: result.diagramAudit?.totalArrows ?? 0,
      diagramVerifiedCount: result.diagramAudit?.verifiedCount ?? 0,
      diagramRemovedCount: result.diagramAudit?.removedCount ?? 0,
      readFiles: result.budget.readCount,
      skippedFiles: result.budget.skippedCount,
      leftOutFiles: result.budget.leftOutCount,
    };
    setCitationHistory((prev) => {
      const next = [entry, ...prev].slice(0, 30);
      try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleSaveBenchmarkRun = (run: BenchmarkRepoRun, markFullEvalDate = false) => {
    setBenchmarkRuns((prev) => {
      const next = { ...prev, [run.fullName]: run };
      try {
        const light: Record<string, BenchmarkRepoRun> = {};
        for (const [k, v] of Object.entries(next)) {
          const { analysisSnapshot: _omit, ...rest } = v;
          light[k] = rest;
        }
        window.localStorage.setItem(BENCHMARK_KEY, JSON.stringify(light));
      } catch {
        // Ignore
      }
      return next;
    });

    if (markFullEvalDate) {
      const nowIso = new Date().toISOString();
      setLastEvaluationDate(nowIso);
      try {
        window.localStorage.setItem(LAST_EVAL_DATE_KEY, nowIso);
      } catch {
        // Ignore
      }
    }
  };

  const handleClearMetrics = () => {
    setBenchmarkRuns({});
    setCitationHistory([]);
    setLastEvaluationDate(null);
    setFeatureStats({});
    clearAllFeatureStats();
    try {
      window.localStorage.removeItem(BENCHMARK_KEY);
      window.localStorage.removeItem(HISTORY_KEY);
      window.localStorage.removeItem(LAST_EVAL_DATE_KEY);
    } catch {
      // Ignore
    }
  };

  const prepareExplore = async (rawUrl: string, subfolder?: string, skipCache = false) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setErrorCode('INVALID_URL');
      setErrorMessage('Please paste a public GitHub repository URL such as github.com/developit/mitt.');
      setView('error');
      return;
    }

    setLastAttemptedUrl(trimmed);
    setRepoInput(trimmed);
    setActiveCitation(null);
    setErrorCode(null);
    setLevelError(null);

    if (subfolder !== undefined || view === 'selecting') {
      setIsLoadingFolder(true);
    } else {
      setLoadingStep('fetching');
      setLoadingMessage('Inspecting repository tree and latest commit SHA...');
      setCompletedFiles(undefined);
      setTotalFiles(undefined);
      setView('loading');
    }

    try {
      const res = await fetch('/api/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, subfolder }),
      });
      const payload = (await res.json()) as SelectionPreview & {
        error?: string;
        errorCode?: string;
      };

      if (!res.ok || payload.error) {
        setErrorCode(payload.errorCode || 'NETWORK_ERROR');
        setErrorMessage(payload.error || 'Could not inspect this repository right now.');
        setView('error');
        return;
      }

      setSelectionPreview(payload);

      if (!skipCache && subfolder === undefined) {
        const cacheKey = buildGuideCacheKey(
          payload.repo.fullName,
          payload.repo.latestCommitSha,
          payload.repo.selectedSubfolder,
          explanationLevel
        );
        const cached = loadCachedGuide(cacheKey);
        if (cached) {
          setAnalysis(cached);
          setView('guide');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
      }

      setView('selecting');
    } catch {
      setErrorCode('NETWORK_ERROR');
      setErrorMessage('Could not reach the server right now. Check your connection and try again.');
      setView('error');
    } finally {
      setIsLoadingFolder(false);
    }
  };

  const generateGuide = async (
    url: string,
    selectedPaths?: string[],
    subfolder?: string,
    forceFresh = false,
    levelOverride?: ExplanationLevel
  ) => {
    const activeLevel = levelOverride ?? explanationLevel;
    setActiveCitation(null);
    setLevelError(null);
    setLoadingStep('fetching');
    setLoadingMessage('Preparing selected files...');
    setCompletedFiles(undefined);
    setTotalFiles(selectedPaths?.length);
    setView('loading');

    if (forceFresh && analysis) {
      const oldKey = buildGuideCacheKey(
        analysis.repo.fullName,
        analysis.repo.latestCommitSha,
        analysis.repo.selectedSubfolder,
        activeLevel
      );
      removeCachedGuide(oldKey);
    }

    try {
      const response = await fetch('/api/analyze/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          subfolder,
          selectedPaths,
          explanationLevel: activeLevel,
        }),
      });

      if (!response.ok || !response.body) {
        setErrorCode('NETWORK_ERROR');
        setErrorMessage('Could not connect to the Repo Atlas server. Please click Retry.');
        setView('error');
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          const event = JSON.parse(jsonStr) as AnalyzeProgressEvent;

          if (event.type === 'progress') {
            if (event.step) setLoadingStep(event.step);
            if (event.message) setLoadingMessage(event.message);
            if (typeof event.completed === 'number') setCompletedFiles(event.completed);
            if (typeof event.total === 'number') setTotalFiles(event.total);
          } else if (event.type === 'error') {
            setErrorCode(event.errorCode || 'GEMINI_ERROR');
            setErrorMessage(
              event.error || 'Something went wrong while reading this repository. Please try again.'
            );
            setView('error');
            return;
          } else if (event.type === 'complete' && event.data) {
            completed = true;
            const freshResult: AnalysisResult = { ...event.data, fromCache: false };
            setAnalysis(freshResult);
            recordCitationHistory(freshResult);

            const cacheKey = buildGuideCacheKey(
              freshResult.repo.fullName,
              freshResult.repo.latestCommitSha,
              freshResult.repo.selectedSubfolder,
              freshResult.explanationLevel
            );
            saveCachedGuide(cacheKey, freshResult);

            setView('guide');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      }

      if (!completed) {
        setErrorCode('NETWORK_ERROR');
        setErrorMessage('The reading connection ended before the guide finished. Please click Retry.');
        setView('error');
      }
    } catch {
      setErrorCode('NETWORK_ERROR');
      setErrorMessage('Could not reach the server right now. Check your connection and click Retry.');
      setView('error');
    }
  };

  const handleSwitchLevel = async (targetLevel: ExplanationLevel) => {
    if (!analysis || targetLevel === explanationLevel || isSwitchingLevel) return;

    const cachedKey = buildGuideCacheKey(
      analysis.repo.fullName,
      analysis.repo.latestCommitSha,
      analysis.repo.selectedSubfolder,
      targetLevel
    );
    const cached = loadCachedGuide(cachedKey);
    if (cached) {
      setExplanationLevel(targetLevel);
      setAnalysis(cached);
      return;
    }

    setIsSwitchingLevel(true);
    setLevelError(null);

    try {
      const res = await fetch('/api/guide/level', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoName: analysis.repo.fullName,
          guide: analysis.guide,
          targetLevel,
        }),
      });
      const payload = (await res.json()) as {
        guide?: RepoGuide;
        explanationLevel?: ExplanationLevel;
        error?: string;
      };
      if (!res.ok || !payload.guide) {
        setLevelError(payload.error || 'Could not rewrite the guide level right now.');
        return;
      }

      const updated: AnalysisResult = {
        ...analysis,
        guide: payload.guide,
        explanationLevel: targetLevel,
        fromCache: false,
      };
      setExplanationLevel(targetLevel);
      setAnalysis(updated);
      saveCachedGuide(cachedKey, updated);
    } catch {
      setLevelError('Connection interrupted while updating the reading level.');
    } finally {
      setIsSwitchingLevel(false);
    }
  };

  const handleOpenCitation = (filePath: string, lineStart: number, lineEnd: number) => {
    setActiveCitation({ filePath, lineStart, lineEnd });
  };

  const isGitHubRateLimit = errorCode === 'GITHUB_RATE_LIMITED';

  return (
    <div className="drafting-grid relative min-h-screen flex flex-col text-ink transition-colors duration-200 overflow-x-clip">
      {/* Top drafting sheet bar */}
      <header className="sticky top-0 z-30 border-b border-ink bg-paper">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setActiveCitation(null);
              setView(analysis ? 'guide' : 'landing');
            }}
            className="inline-flex items-center gap-2.5 text-ink whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-vermilion"
          >
            <CompassLogo className="h-5 w-5 text-ink shrink-0" />
            <span className="heading-block text-lg">Repo Atlas</span>
            <span className="hidden sm:inline font-mono text-[10px] text-muted border-l border-rule pl-2">
              REV {APP_VERSION}
            </span>
          </button>

          <nav className="flex items-center gap-4 sm:gap-6" aria-label="Primary navigation">
            <button
              type="button"
              onClick={() => {
                setActiveCitation(null);
                setView('landing');
              }}
              className={`label-caps text-xs whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                view === 'landing' || view === 'loading' || view === 'error' || view === 'selecting'
                  ? 'text-ink border-vermilion'
                  : 'text-muted border-transparent hover:text-ink'
              }`}
            >
              Explore
            </button>
            {analysis && (
              <button
                type="button"
                onClick={() => setView('guide')}
                className={`label-caps text-xs whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  view === 'guide'
                    ? 'text-ink border-vermilion'
                    : 'text-muted border-transparent hover:text-ink'
                }`}
              >
                Guide
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveCitation(null);
                setView('accuracy');
              }}
              className={`label-caps text-xs whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                view === 'accuracy'
                  ? 'text-ink border-vermilion'
                  : 'text-muted border-transparent hover:text-ink'
              }`}
            >
              Accuracy
            </button>
            <button
              type="button"
              onClick={() => setShowHowItWorks(true)}
              className="hidden sm:inline label-caps text-xs whitespace-nowrap shrink-0 text-muted hover:text-ink cursor-pointer"
            >
              Method
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to drafting paper light mode' : 'Switch to dark blueprint mode'}
            title={darkMode ? 'Drafting paper mode' : 'Blueprint mode'}
            className="inline-flex h-8 items-center gap-1.5 shrink-0 border border-ink bg-sheet px-2.5 text-[10.5px] label-caps text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-vermilion cursor-pointer"
          >
            {darkMode ? (
              <>
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Paper</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Blueprint</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main workspace */}
      <main className="flex-1">
        {view === 'landing' && (
          <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
            {/* Outer drafting sheet border with corner registration marks */}
            <div className="relative border border-ink bg-paper/75 p-5 sm:p-10 min-h-[calc(100vh-9.5rem)] flex flex-col justify-between">
              {/* Sheet crop marks */}
              <span aria-hidden="true" className="pointer-events-none absolute -top-2 -left-2 h-4 w-4 border-t-2 border-l-2 border-ink" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-2 -right-2 h-4 w-4 border-t-2 border-r-2 border-ink" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-2 -left-2 h-4 w-4 border-b-2 border-l-2 border-ink" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-2 -right-2 h-4 w-4 border-b-2 border-r-2 border-ink" />

              {/* Top sheet coordinate bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3 font-mono text-[10.5px] text-muted">
                <div className="flex items-center gap-3">
                  <span className="label-caps text-ink">SHEET 00 · INDEX</span>
                  <span aria-hidden="true">|</span>
                  <span>GRID 10MM</span>
                </div>
                <div className="flex items-center gap-3">
                  <span>PUBLIC REPOS ONLY</span>
                  <span aria-hidden="true">|</span>
                  <span className="text-pencil-green">EXACT OWNER/REPO CHECK</span>
                </div>
              </div>

              {/* Center drafting input rectangle with dimension-style tick marks */}
              <div className="my-10 sm:my-14 mx-auto w-full max-w-3xl">
                <div className="text-center mb-8">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                    Annotated Repository Drawing Sheet
                  </p>
                  <h1 className="mt-2 heading-block text-4xl sm:text-5xl text-ink leading-[1.05]">
                    Inspect any public GitHub repository
                  </h1>
                  <p className="mt-3 mx-auto max-w-xl text-[15px] leading-relaxed text-muted">
                    Paste a repository URL to generate a plain-English engineering guide with layered component diagrams and line-level citations verified directly against the source.
                  </p>
                </div>

                {/* Dimension line above input rectangle */}
                <div className="mb-1.5 flex items-center gap-2 font-mono text-[10px] text-muted select-none" aria-hidden="true">
                  <span className="h-2.5 w-px bg-ink" />
                  <span className="flex-1 border-t border-rule-strong" />
                  <span className="px-1 uppercase tracking-[0.1em]">github.com/owner/repo</span>
                  <span className="flex-1 border-t border-rule-strong" />
                  <span className="h-2.5 w-px bg-ink" />
                </div>

                {/* Large centered rectangular input with dimension-style edge tick marks */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    prepareExplore(repoInput);
                  }}
                  className="dim-frame p-2"
                >
                  {/* Edge tick marks */}
                  <span aria-hidden="true" className="pointer-events-none absolute top-0 left-1/4 h-2 w-px bg-rule-strong" />
                  <span aria-hidden="true" className="pointer-events-none absolute top-0 left-1/2 h-2.5 w-px bg-ink" />
                  <span aria-hidden="true" className="pointer-events-none absolute top-0 left-3/4 h-2 w-px bg-rule-strong" />
                  <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-1/4 h-2 w-px bg-rule-strong" />
                  <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-1/2 h-2.5 w-px bg-ink" />
                  <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-3/4 h-2 w-px bg-rule-strong" />
                  <span aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 h-px w-2 bg-ink" />
                  <span aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 h-px w-2 bg-ink" />

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="repo-url-input" className="sr-only">
                      Public GitHub repository URL
                    </label>
                    <input
                      id="repo-url-input"
                      type="text"
                      value={repoInput}
                      onChange={(e) => setRepoInput(e.target.value)}
                      placeholder={PLACEHOLDER_EXAMPLES[placeholderIdx]}
                      autoComplete="off"
                      spellCheck={false}
                      className="min-w-0 flex-1 bg-transparent px-4 py-3.5 font-mono text-sm text-ink placeholder:text-muted/75 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-2 border border-ink bg-ink px-6 py-3.5 text-xs label-caps text-paper transition-colors hover:bg-vermilion hover:border-vermilion whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Explore</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </form>

                {/* Subtle annotation & quick-reference example list */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-hand text-lg text-vermilion leading-none">
                    try a reference sheet →
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {EXAMPLE_REPOS.map((ex, idx) => (
                      <button
                        key={ex.fullName}
                        type="button"
                        onClick={() => prepareExplore(ex.url)}
                        className="group inline-flex items-center gap-2 border border-rule-strong bg-sheet px-3 py-1.5 text-left transition-colors hover:border-vermilion cursor-pointer"
                      >
                        <span className="font-mono text-[10px] text-muted">
                          R{idx + 1}
                        </span>
                        <span className="font-mono text-xs text-ink group-hover:text-vermilion transition-colors">
                          {ex.label}
                        </span>
                        <span className="font-mono text-[10px] text-muted">
                          {ex.language}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom band: Drafting specification notes + Title Block in bottom-right corner */}
              <div className="mt-8 grid grid-cols-1 gap-6 border-t border-rule pt-6 lg:grid-cols-[1fr_340px] lg:items-end">
                <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  {DRAWING_SPECS.map((spec) => (
                    <div key={spec.code} className="flex items-start gap-3">
                      <span className="font-mono text-[10.5px] font-medium text-vermilion pt-0.5 shrink-0">
                        {spec.code}
                      </span>
                      <div className="min-w-0">
                        <h2 className="label-caps text-xs text-ink">{spec.title}</h2>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted">{spec.detail}</p>
                      </div>
                    </div>
                  ))}
                  <div className="sm:col-span-2 pt-1 text-xs text-muted">
                    <button
                      type="button"
                      onClick={() => setView('accuracy')}
                      className="label-caps text-[11px] text-ink underline underline-offset-4 hover:text-vermilion cursor-pointer mr-5"
                    >
                      Open accuracy sheet
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowHowItWorks(true)}
                      className="label-caps text-[11px] text-muted underline underline-offset-4 hover:text-ink cursor-pointer"
                    >
                      Read verification notes
                    </button>
                  </div>
                </div>

                {/* Signature bottom-right Title Block */}
                <TitleBlock
                  title="Repo Atlas"
                  scale="1 : repo"
                  revision={`v${APP_VERSION}`}
                  sheet="00 / 08"
                  className="w-full"
                />
              </div>
            </div>
          </section>
        )}

        {view === 'selecting' && selectionPreview && (
          <FileSelectionPanel
            key={`${selectionPreview.repo.fullName}-${selectionPreview.repo.selectedSubfolder || 'root'}`}
            preview={selectionPreview}
            explanationLevel={explanationLevel}
            onChangeLevel={setExplanationLevel}
            onSelectFolder={(folder) => prepareExplore(selectionPreview.repo.htmlUrl, folder, true)}
            onGenerate={(paths) =>
              generateGuide(
                selectionPreview.repo.htmlUrl,
                paths,
                selectionPreview.repo.selectedSubfolder
              )
            }
            onBack={() => setView('landing')}
            isLoadingFolder={isLoadingFolder}
          />
        )}

        {view === 'loading' && (
          <LoadingTrail
            repoInput={lastAttemptedUrl}
            currentStep={loadingStep}
            message={loadingMessage}
            completedFiles={completedFiles}
            totalFiles={totalFiles}
          />
        )}

        {view === 'error' && (
          <section className="mx-auto max-w-lg px-4 py-20 sm:py-28">
            <div className="drawing-sheet atlas-reveal border-l-4 border-l-vermilion p-7 sm:p-9">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-vermilion">
                <CompassLogo className="h-4 w-4 text-vermilion" />
                <span>Inspection Halted</span>
              </div>
              <h1 className="mt-3 heading-block text-2xl text-ink">
                {isGitHubRateLimit
                  ? 'GitHub rate limit reached'
                  : "Could not draw this repository"}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-muted">{errorMessage}</p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {lastAttemptedUrl && !isGitHubRateLimit && (
                  <button
                    type="button"
                    onClick={() => prepareExplore(lastAttemptedUrl)}
                    className="inline-flex items-center gap-2 border border-ink bg-ink px-5 py-2.5 text-xs label-caps text-paper transition-colors hover:bg-vermilion hover:border-vermilion cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView('landing')}
                  className="border border-ink bg-paper px-5 py-2.5 text-xs label-caps text-ink transition-colors hover:bg-surface cursor-pointer"
                >
                  Try another URL
                </button>
              </div>
            </div>
          </section>
        )}

        {view === 'guide' && analysis && (
          <GuideView
            analysis={analysis}
            darkMode={darkMode}
            isSwitchingLevel={isSwitchingLevel}
            levelError={levelError}
            onSwitchLevel={handleSwitchLevel}
            onOpenCitation={handleOpenCitation}
            onRecordCheckpointStat={recordCheckpointStat}
            onBack={() => setView('landing')}
            onRegenerate={() =>
              generateGuide(
                analysis.repo.htmlUrl,
                Object.keys(analysis.files),
                analysis.repo.selectedSubfolder,
                true,
                explanationLevel
              )
            }
            onAdjustFiles={() => prepareExplore(analysis.repo.htmlUrl, analysis.repo.selectedSubfolder, true)}
          />
        )}

        {view === 'accuracy' && (
          <AccuracyView
            runs={benchmarkRuns}
            history={citationHistory}
            featureStats={featureStats}
            lastEvaluationDate={lastEvaluationDate}
            onSaveRun={handleSaveBenchmarkRun}
            onClearData={handleClearMetrics}
            onOpenGuide={(snapshot) => {
              setAnalysis(snapshot);
              setExplanationLevel(snapshot.explanationLevel || 'beginner');
              setView('guide');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onExploreUrl={(url) => prepareExplore(url)}
          />
        )}
      </main>

      <footer className="border-t border-rule bg-paper py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 font-mono text-[11px] text-muted">
          <span>REPO ATLAS · SCALE 1 : REPO · PLAIN-ENGLISH CODE DRAWINGS</span>
          <button
            type="button"
            onClick={() => setShowHowItWorks(true)}
            className="underline underline-offset-4 hover:text-ink cursor-pointer"
          >
            Verification notes
          </button>
        </div>
      </footer>

      {analysis && (
        <CitationDrawer
          citation={activeCitation}
          files={analysis.files}
          summaries={analysis.fileSummaries}
          repo={analysis.repo}
          explanationLevel={explanationLevel}
          onRecordLineStat={recordLineStat}
          onClose={() => setActiveCitation(null)}
        />
      )}

      {showHowItWorks && <HowItWorksPanel onClose={() => setShowHowItWorks(false)} />}
    </div>
  );
}
