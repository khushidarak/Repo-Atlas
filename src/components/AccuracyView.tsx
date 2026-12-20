/**
 * Accuracy evaluation sheet styled as an annotated engineering test report:
 * - Evaluates Repo Atlas against the 10-repository JSON benchmark (src/data/benchmark.json).
 * - Charts use diagonal hatched bar fills in the drafting palette.
 * - Each evaluated repository displays the signature RevisionStamp badge.
 */

import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Minus, Play, Trash2, X } from 'lucide-react';
import { APP_VERSION, BENCHMARK_REPOS, type BenchmarkRepoSpec } from '../data/benchmark';
import type {
  AnalysisResult,
  AnalyzeProgressEvent,
  BenchmarkFactResult,
  BenchmarkRepoRun,
  CitationHistoryEntry,
  RepoFeatureStats,
} from '../types';
import { RevisionStamp } from './RevisionStamp';

interface AccuracyViewProps {
  runs: Record<string, BenchmarkRepoRun>;
  history: CitationHistoryEntry[];
  featureStats: Record<string, RepoFeatureStats>;
  lastEvaluationDate: string | null;
  onSaveRun: (run: BenchmarkRepoRun, markFullEvalDate?: boolean) => void;
  onClearData: () => void;
  onOpenGuide: (analysis: AnalysisResult) => void;
  onExploreUrl: (url: string) => void;
}

async function runAnalysisStream(url: string): Promise<AnalysisResult> {
  const response = await fetch('/api/analyze/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  if (!response.ok || !response.body) {
    throw new Error('Could not start repository analysis.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AnalysisResult | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const chunk of parts) {
      const line = chunk.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      const event = JSON.parse(jsonStr) as AnalyzeProgressEvent;
      if (event.type === 'error') {
        throw new Error(event.error || 'Analysis failed.');
      }
      if (event.type === 'complete' && event.data) {
        result = event.data;
      }
    }
  }

  if (!result) {
    throw new Error('The analysis stream finished without returning a guide.');
  }
  return result;
}

function pct(val: number): string {
  return `${Math.round(val * 100)}%`;
}

export function AccuracyView({
  runs,
  history,
  featureStats,
  lastEvaluationDate,
  onSaveRun,
  onClearData,
  onOpenGuide,
  onExploreUrl,
}: AccuracyViewProps) {
  const [runningRepo, setRunningRepo] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedRepo, setExpandedRepo] = useState<string | null>(BENCHMARK_REPOS[0].fullName);

  const evaluateSingle = async (spec: BenchmarkRepoSpec, markDate = false) => {
    setErrorMsg(null);
    setRunningRepo(spec.fullName);

    try {
      const analysis = await runAnalysisStream(spec.url);

      const evalRes = await fetch('/api/benchmark/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoName: spec.fullName,
          guide: analysis.guide,
          expectedFacts: spec.expectedFacts,
        }),
      });
      const evalData = (await evalRes.json()) as {
        factResults?: BenchmarkFactResult[];
        supportedClaimsCount?: number;
        totalEvaluatedClaims?: number;
        error?: string;
      };

      if (!evalRes.ok || !evalData.factResults) {
        throw new Error(evalData.error || 'Could not evaluate the generated guide.');
      }

      const factsFound = evalData.factResults.filter((f) => f.found).length;
      const factsTotal = spec.expectedFacts.length;
      const recall = factsTotal > 0 ? factsFound / factsTotal : 0;

      const totalEval = Math.max(1, Number(evalData.totalEvaluatedClaims) || analysis.citationAudit.verifiedCount);
      const supported = Math.min(totalEval, Number(evalData.supportedClaimsCount) || 0);
      const precision = totalEval > 0 ? supported / totalEval : 0;

      const repoStats = featureStats[spec.fullName.toLowerCase()];

      const runRecord: BenchmarkRepoRun = {
        fullName: spec.fullName,
        evaluatedAt: new Date().toISOString(),
        appVersion: APP_VERSION,
        recall,
        precision,
        citationRemovedRate: analysis.citationAudit.removedRate,
        totalClaims: analysis.citationAudit.totalClaims,
        verifiedClaims: analysis.citationAudit.verifiedCount,
        removedClaims: analysis.citationAudit.removedCount,
        diagramTotalArrows: analysis.diagramAudit.totalArrows,
        diagramVerifiedCount: analysis.diagramAudit.verifiedCount,
        diagramRemovedCount: analysis.diagramAudit.removedCount,
        diagramAccuracyRate: analysis.diagramAudit.accuracyRate,
        diagramRemovedRate: analysis.diagramAudit.removedRate,
        lineExplainVerified: repoStats?.lineVerified ?? 0,
        lineExplainRemoved: repoStats?.lineRemoved ?? 0,
        checkpointVerified: repoStats?.checkpointVerified ?? 0,
        checkpointRemoved: repoStats?.checkpointRemoved ?? 0,
        factsFound,
        factsTotal,
        factResults: evalData.factResults,
        guideSummary: analysis.guide.summary.what_it_does,
        analysisSnapshot: analysis,
      };

      onSaveRun(runRecord, markDate);
      setExpandedRepo(spec.fullName);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${spec.fullName}: ${err.message}`
          : `Could not evaluate ${spec.fullName}.`
      );
    } finally {
      setRunningRepo(null);
    }
  };

  const runFullEvaluation = async () => {
    if (batchRunning || runningRepo) return;
    setBatchRunning(true);
    setErrorMsg(null);
    try {
      for (let i = 0; i < BENCHMARK_REPOS.length; i++) {
        await evaluateSingle(BENCHMARK_REPOS[i], i === BENCHMARK_REPOS.length - 1);
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const evaluatedRuns = BENCHMARK_REPOS.map((spec) => runs[spec.fullName]).filter(
    (r): r is BenchmarkRepoRun => Boolean(r)
  );

  const avgRecall =
    evaluatedRuns.length > 0
      ? evaluatedRuns.reduce((sum, r) => sum + r.recall, 0) / evaluatedRuns.length
      : null;
  const avgPrecision =
    evaluatedRuns.length > 0
      ? evaluatedRuns.reduce((sum, r) => sum + r.precision, 0) / evaluatedRuns.length
      : null;

  const totalSessionClaims =
    history.reduce((sum, h) => sum + h.totalClaims, 0) +
    evaluatedRuns.reduce((sum, r) => sum + r.totalClaims, 0);
  const totalSessionRemoved =
    history.reduce((sum, h) => sum + h.removedCount, 0) +
    evaluatedRuns.reduce((sum, r) => sum + r.removedClaims, 0);
  const overallRemovedRate =
    totalSessionClaims > 0 ? totalSessionRemoved / totalSessionClaims : null;

  const totalArrows =
    history.reduce((sum, h) => sum + (h.diagramTotalArrows ?? 0), 0) +
    evaluatedRuns.reduce((sum, r) => sum + (r.diagramTotalArrows ?? 0), 0);
  const totalVerifiedArrows =
    history.reduce((sum, h) => sum + (h.diagramVerifiedCount ?? 0), 0) +
    evaluatedRuns.reduce((sum, r) => sum + (r.diagramVerifiedCount ?? 0), 0);
  const totalRemovedArrows =
    history.reduce((sum, h) => sum + (h.diagramRemovedCount ?? 0), 0) +
    evaluatedRuns.reduce((sum, r) => sum + (r.diagramRemovedCount ?? 0), 0);
  const overallDiagramAccuracy =
    totalArrows > 0 ? totalVerifiedArrows / totalArrows : null;

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <header className="drawing-sheet relative p-5 sm:p-7">
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px h-3 w-3 border-t-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px h-3 w-3 border-t-2 border-r-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-ink" />

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-ink pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-vermilion">
              TEST SHEET · BENCHMARK SUITE
            </p>
            <h1 className="mt-1 heading-block text-3xl sm:text-4xl text-ink">
              Accuracy evaluation
            </h1>
            <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-muted">
              Evaluates Repo Atlas against the 10-repository ground-truth set (<span className="font-mono text-xs text-ink">src/data/benchmark.json</span>), tracking fact recall, claim precision, citation pruning, and diagram arrow verification.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted">
              <span>REV v{APP_VERSION}</span>
              <span aria-hidden="true">·</span>
              <span>
                LAST FULL RUN:{' '}
                {lastEvaluationDate
                  ? new Date(lastEvaluationDate).toLocaleString()
                  : 'NOT RUN YET'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={batchRunning || Boolean(runningRepo)}
              onClick={runFullEvaluation}
              className="inline-flex items-center gap-2 border border-ink bg-ink px-4 py-2 text-xs label-caps text-paper transition-colors hover:bg-vermilion hover:border-vermilion disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              <span>{batchRunning ? 'Running...' : 'Run evaluation'}</span>
            </button>
            {(evaluatedRuns.length > 0 || history.length > 0) && (
              <button
                type="button"
                disabled={batchRunning || Boolean(runningRepo)}
                onClick={onClearData}
                className="inline-flex items-center gap-1.5 border border-rule-strong bg-paper px-3.5 py-2 text-xs label-caps text-muted transition-colors hover:border-ink hover:text-ink disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Table (flat ruled engineering boxes) */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-ink divide-y sm:divide-y-0 sm:divide-x divide-ink bg-paper">
          <div className="p-4">
            <div className="label-caps text-[10.5px] text-muted">Recall (facts found)</div>
            <div className="mt-1.5 font-mono text-3xl font-semibold text-pencil-green tabular-nums">
              {avgRecall !== null ? pct(avgRecall) : '—'}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted tabular-nums">
              {evaluatedRuns.length}/{BENCHMARK_REPOS.length} repos run
            </p>
          </div>

          <div className="p-4">
            <div className="label-caps text-[10.5px] text-muted">Precision (claims right)</div>
            <div className="mt-1.5 font-mono text-3xl font-semibold text-ink tabular-nums">
              {avgPrecision !== null ? pct(avgPrecision) : '—'}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted">
              vs expected facts
            </p>
          </div>

          <div className="p-4">
            <div className="label-caps text-[10.5px] text-muted">Citations removed</div>
            <div className="mt-1.5 font-mono text-3xl font-semibold text-vermilion tabular-nums">
              {overallRemovedRate !== null ? pct(overallRemovedRate) : '—'}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted tabular-nums">
              {totalSessionRemoved}/{totalSessionClaims} pruned
            </p>
          </div>

          <div className="p-4">
            <div className="label-caps text-[10.5px] text-muted">Diagram accuracy</div>
            <div className="mt-1.5 font-mono text-3xl font-semibold text-pencil-green tabular-nums">
              {overallDiagramAccuracy !== null ? pct(overallDiagramAccuracy) : '—'}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted tabular-nums">
              {totalVerifiedArrows} OK · {totalRemovedArrows} cut
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 border border-vermilion bg-vermilion-bg px-4 py-3 text-xs font-mono text-vermilion">
            {errorMsg}
          </div>
        )}
      </header>

      {/* Results by repository bar chart (solid flat sheet surface, no grid behind bars) */}
      <section className="mt-6 border border-rule-strong bg-sheet p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-ink pb-3">
          <h2 className="heading-block text-xl text-ink">Results by repository</h2>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-mono text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-4 bg-pencil-green" aria-hidden="true" />
              <span className="text-ink">Recall</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-4 bg-ink" aria-hidden="true" />
              <span className="text-ink">Precision</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-4 border-2 border-ink bg-transparent" aria-hidden="true" />
              <span className="text-ink">Diagrams OK</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex h-3 w-4 items-center justify-center" aria-hidden="true">
                <span className="h-3 w-1 bg-vermilion" />
              </span>
              <span className="text-ink">Citations removed</span>
            </span>
          </div>
        </div>

        {evaluatedRuns.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            No benchmark runs recorded yet. Click <strong className="font-medium text-ink">Run check</strong> on any repository below (or <strong className="font-medium text-ink">Run evaluation</strong>) to populate the chart.
          </p>
        ) : (
          <div className="mt-5 divide-y divide-rule bg-sheet">
            {BENCHMARK_REPOS.map((spec) => {
              const run = runs[spec.fullName];
              if (!run) return null;
              const repoShort = spec.fullName.split('/')[1] || spec.fullName;

              return (
                <article key={spec.fullName} className="py-5 first:pt-1 last:pb-1">
                  {/* Dedicated header row above repo name so CHECKED stamp never overlaps bars */}
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <RevisionStamp
                      verifiedCount={run.verifiedClaims}
                      removedCount={run.removedClaims}
                      label="CHECKED"
                      compact
                      rotateDeg={0}
                    />
                  </div>

                  {/* Two-column row: repo name on the left, clean bars on the right */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[170px_1fr] sm:items-center sm:gap-5">
                    <div className="min-w-0">
                      <h3 className="truncate font-mono text-sm font-medium text-ink" title={spec.fullName}>
                        {repoShort}
                      </h3>
                      <p className="font-mono text-[10.5px] text-muted truncate">
                        {spec.fullName.split('/')[0]}
                      </p>
                    </div>

                    <div className="min-w-0 space-y-2.5">
                      <MetricBar
                        label="Recall"
                        value={run.recall}
                        variant="solid-green"
                      />
                      <MetricBar
                        label="Precision"
                        value={run.precision}
                        variant="solid-ink"
                      />
                      <MetricBar
                        label="Diagrams OK"
                        value={run.diagramAccuracyRate ?? 0}
                        variant="outline"
                      />
                      <CitationsRemovedMarker
                        rate={run.citationRemovedRate}
                        removedClaims={run.removedClaims}
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 10-repository ground-truth table */}
      <section className="mt-8">
        <h2 className="heading-block text-xl text-ink">
          Ground-truth test set (10 repositories)
        </h2>
        <p className="mt-1 text-sm text-muted">
          Click any row to compare expected facts beside what the guide said and inspect its revision stamp.
        </p>

        <div className="drawing-sheet mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink bg-paper label-caps text-[10.5px] text-muted">
                  <th className="px-4 py-3">Repository</th>
                  <th className="px-4 py-3">Lang</th>
                  <th className="px-4 py-3 text-right">Facts</th>
                  <th className="px-4 py-3 text-right">Recall</th>
                  <th className="px-4 py-3 text-right">Precision</th>
                  <th className="px-4 py-3 text-right">Diag. OK</th>
                  <th className="px-4 py-3 text-right">Diag. Cut</th>
                  <th className="px-4 py-3 text-right">Line Expl.</th>
                  <th className="px-4 py-3 text-right">Checkpoints</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {BENCHMARK_REPOS.map((spec) => {
                  const run = runs[spec.fullName];
                  const stats = featureStats[spec.fullName.toLowerCase()];
                  const isExpanded = expandedRepo === spec.fullName;
                  const isRunning = runningRepo === spec.fullName;

                  return (
                    <BenchmarkRow
                      key={spec.fullName}
                      spec={spec}
                      run={run}
                      stats={stats}
                      isExpanded={isExpanded}
                      isRunning={isRunning}
                      disableActions={Boolean(runningRepo) || batchRunning}
                      onToggle={() =>
                        setExpandedRepo((prev) => (prev === spec.fullName ? null : spec.fullName))
                      }
                      onRun={() => evaluateSingle(spec)}
                      onOpenGuide={() => {
                        if (run?.analysisSnapshot) onOpenGuide(run.analysisSnapshot);
                        else onExploreUrl(spec.url);
                      }}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Recent explorer runs */}
      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="heading-block text-xl text-ink">
            Recent guide verification checks
          </h2>
          <p className="mt-1 text-sm text-muted">
            Every guide generated logs both citation checks and diagram arrow checks locally.
          </p>
          <div className="drawing-sheet mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink bg-paper label-caps text-[10.5px] text-muted">
                  <th className="px-4 py-2.5">Repository</th>
                  <th className="px-4 py-2.5 text-right">Files</th>
                  <th className="px-4 py-2.5 text-right">Citations OK</th>
                  <th className="px-4 py-2.5 text-right">Removed</th>
                  <th className="px-4 py-2.5 text-right">Arrows OK</th>
                  <th className="px-4 py-2.5 text-right">Arrows Cut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule font-mono text-xs tabular-nums">
                {history.slice(0, 12).map((entry, idx) => (
                  <tr key={`${entry.fullName}-${entry.analyzedAt}-${idx}`}>
                    <td className="px-4 py-2.5 text-ink">{entry.fullName}</td>
                    <td className="px-4 py-2.5 text-right text-muted">{entry.readFiles}</td>
                    <td className="px-4 py-2.5 text-right text-pencil-green">{entry.verifiedCount}</td>
                    <td className="px-4 py-2.5 text-right text-vermilion">{entry.removedCount}</td>
                    <td className="px-4 py-2.5 text-right text-pencil-green">{entry.diagramVerifiedCount ?? 0}</td>
                    <td className="px-4 py-2.5 text-right text-vermilion">{entry.diagramRemovedCount ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}

function useAnimatedPct(value: number): { targetPct: number; renderedPct: number } {
  const targetPct = Math.max(0, Math.min(100, Math.round(value * 100)));
  const [renderedPct, setRenderedPct] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setRenderedPct(targetPct);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setRenderedPct(targetPct);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [targetPct]);

  return { targetPct, renderedPct };
}

function MetricBar({
  label,
  value,
  variant,
}: {
  label: string;
  value: number;
  variant: 'solid-green' | 'solid-ink' | 'outline';
}) {
  const { targetPct, renderedPct } = useAnimatedPct(value);

  const barClass =
    variant === 'solid-green'
      ? 'bg-pencil-green'
      : variant === 'solid-ink'
        ? 'bg-ink'
        : 'border-2 border-ink bg-transparent';

  return (
    <div
      className="flex items-center pr-12"
      role="img"
      aria-label={`${label}: ${targetPct}%`}
      title={`${label}: ${targetPct}%`}
    >
      <div
        className={`h-3 shrink-0 transition-all duration-700 ease-out ${barClass}`}
        style={{
          width: `${renderedPct}%`,
          minWidth: targetPct > 0 ? '3px' : '0px',
        }}
      />
      <span
        className={`shrink-0 font-mono text-[11px] font-medium text-ink tabular-nums leading-none ${
          targetPct > 0 ? 'ml-2' : ''
        }`}
      >
        {targetPct}%
      </span>
    </div>
  );
}

function CitationsRemovedMarker({
  rate,
  removedClaims,
}: {
  rate: number;
  removedClaims: number;
}) {
  const { targetPct, renderedPct } = useAnimatedPct(rate);
  const pctLabel = removedClaims > 0 && targetPct === 0 ? '<1%' : `${targetPct}%`;

  // Show a dash and plain text when zero claims were removed instead of an empty track
  if (removedClaims === 0) {
    return (
      <div
        className="flex items-center gap-2 h-4 font-mono text-[11px] text-muted"
        role="img"
        aria-label="Citations removed: none"
      >
        <span aria-hidden="true" className="text-ink">—</span>
        <span>no claims removed</span>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-4 items-center pr-12"
      role="img"
      aria-label={`Citations removed: ${pctLabel} (${removedClaims})`}
      title={`Citations removed: ${pctLabel} (${removedClaims})`}
    >
      {/* Clean single axis line (no empty box track) with a vermilion marker at the exact % */}
      <div className="relative h-px w-full bg-rule-strong">
        <div
          className="absolute top-1/2 flex -translate-y-1/2 items-center transition-all duration-700 ease-out"
          style={{ left: `${renderedPct}%` }}
        >
          <span
            aria-hidden="true"
            className="block h-3.5 w-1.5 -translate-x-1/2 bg-vermilion"
          />
          <span className="ml-2 whitespace-nowrap bg-sheet px-0.5 font-mono text-[11px] font-semibold text-vermilion tabular-nums leading-none">
            {pctLabel}
          </span>
        </div>
      </div>
    </div>
  );
}

interface BenchmarkRowProps {
  spec: BenchmarkRepoSpec;
  run?: BenchmarkRepoRun;
  stats?: RepoFeatureStats;
  isExpanded: boolean;
  isRunning: boolean;
  disableActions: boolean;
  onToggle: () => void;
  onRun: () => void;
  onOpenGuide: () => void;
}

function BenchmarkRow({
  spec,
  run,
  stats,
  isExpanded,
  isRunning,
  disableActions,
  onToggle,
  onRun,
  onOpenGuide,
}: BenchmarkRowProps) {
  // Combine persisted live counts with any benchmark snapshot counts
  const lineVerified = Math.max(run?.lineExplainVerified ?? 0, stats?.lineVerified ?? 0);
  const lineRemoved = Math.max(run?.lineExplainRemoved ?? 0, stats?.lineRemoved ?? 0);
  const cpVerified = Math.max(run?.checkpointVerified ?? 0, stats?.checkpointVerified ?? 0);
  const cpRemoved = Math.max(run?.checkpointRemoved ?? 0, stats?.checkpointRemoved ?? 0);
  const hasLineData = lineVerified > 0 || lineRemoved > 0;
  const hasCpData = cpVerified > 0 || cpRemoved > 0;

  return (
    <>
      <tr className="hover:bg-surface/65 transition-colors">
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={onToggle}
            className="flex items-center gap-2 text-left cursor-pointer"
            aria-expanded={isExpanded}
          >
            <span className="text-muted shrink-0" aria-hidden="true">
              {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
            <span className="font-mono text-xs font-medium text-ink whitespace-nowrap">
              {spec.fullName}
            </span>
          </button>
        </td>
        <td className="px-4 py-3 font-mono text-xs text-muted">{spec.language}</td>
        <td className="px-4 py-3 text-right font-mono text-xs text-muted tabular-nums">
          {run ? `${run.factsFound}/${run.factsTotal}` : `0/${spec.expectedFacts.length}`}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-pencil-green">
          {run ? pct(run.recall) : '—'}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-ink">
          {run ? pct(run.precision) : '—'}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-pencil-green">
          {run ? pct(run.diagramAccuracyRate ?? 1) : '—'}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-vermilion">
          {run ? pct(run.diagramRemovedRate ?? 0) : '—'}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
          {hasLineData ? (
            <>
              <span className="text-pencil-green">{lineVerified}</span>
              <span className="text-muted mx-1">/</span>
              <span className="text-vermilion">{lineRemoved}</span>
            </>
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
          {hasCpData ? (
            <>
              <span className="text-pencil-green">{cpVerified}</span>
              <span className="text-muted mx-1">/</span>
              <span className="text-vermilion">{cpRemoved}</span>
            </>
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          <div className="inline-flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={disableActions}
              onClick={onRun}
              className="border border-ink bg-paper px-2.5 py-1 text-[10.5px] label-caps text-ink transition-colors hover:bg-ink hover:text-paper disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              {isRunning ? 'Checking...' : run ? 'Re-run' : 'Run check'}
            </button>
            <button
              type="button"
              onClick={onOpenGuide}
              className="label-caps text-[10.5px] text-pencil-green underline-offset-4 hover:underline whitespace-nowrap cursor-pointer"
            >
              Guide
            </button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-paper">
          <td colSpan={10} className="px-5 py-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs text-muted">
                  {spec.description}
                  {run && (
                    <>
                      {' '}· Evaluated {new Date(run.evaluatedAt).toLocaleDateString()} on v{run.appVersion || APP_VERSION}
                    </>
                  )}
                </p>
                <p className="font-mono text-[11px] text-muted tabular-nums">
                  Line explanations:{' '}
                  <span className="text-pencil-green">{lineVerified} verified</span>
                  {' · '}
                  <span className="text-vermilion">{lineRemoved} removed</span>
                  <span className="mx-2" aria-hidden="true">|</span>
                  Checkpoint questions:{' '}
                  <span className="text-pencil-green">{cpVerified} verified</span>
                  {' · '}
                  <span className="text-vermilion">{cpRemoved} removed</span>
                </p>
              </div>
              {run && (
                <RevisionStamp
                  verifiedCount={run.verifiedClaims}
                  removedCount={run.removedClaims}
                  compact
                  rotateDeg={-1.8}
                />
              )}
            </div>
            <div className="overflow-hidden border border-rule bg-sheet">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-rule bg-surface label-caps text-[10px] text-muted">
                    <th className="w-24 px-3 py-2">Status</th>
                    <th className="px-3 py-2">Expected fact</th>
                    <th className="px-3 py-2">What the guide said</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {spec.expectedFacts.map((expected, idx) => {
                    const result = run?.factResults[idx];
                    return (
                      <tr key={expected.fact}>
                        <td className="px-3 py-2.5 align-top whitespace-nowrap">
                          {!result ? (
                            <span className="inline-flex items-center gap-1 text-muted">
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Pending</span>
                            </span>
                          ) : result.found ? (
                            <span className="inline-flex items-center gap-1 font-medium text-pencil-green">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Found</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-vermilion">
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Missed</span>
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top text-ink leading-relaxed">
                          <span className="text-muted">{expected.category}: </span>
                          {expected.fact}
                        </td>
                        <td className="px-3 py-2.5 align-top text-muted leading-relaxed">
                          {result ? (
                            <>
                              <span className="text-ink">{result.guideClaim}</span>
                              {result.evidencePath && (
                                <span className="ml-1.5 font-mono text-[11px] text-vermilion">
                                  ({result.evidencePath})
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="italic">Not evaluated yet</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
