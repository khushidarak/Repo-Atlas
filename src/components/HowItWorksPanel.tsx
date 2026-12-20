/**
 * Plain-English verification & methodology sheet explaining how Repo Atlas works.
 */

import { X } from 'lucide-react';
import { APP_VERSION } from '../data/benchmark';

interface HowItWorksPanelProps {
  onClose: () => void;
}

const PIPELINE_STEPS = [
  {
    number: '01',
    title: 'Inspect repository & exact owner/repo check',
    body: 'Validates the public GitHub URL, confirms the returned repository matches the exact owner and name requested (rejecting redirects/renames), fetches the file tree and latest commit SHA, and skips binaries, lock files, build folders, and files over 65 KB.',
  },
  {
    number: '02',
    title: 'Transparent file selection before reading',
    body: 'Before any model call runs, you see every file that will be read, left out, or skipped with reasons. Toggle files freely before generating or regenerating.',
  },
  {
    number: '03',
    title: 'Ranking, token budget & commit-SHA caching',
    body: 'Files are ranked (README, config, entry points, then import centrality) up to a 26,000-token budget. Completed guides cache locally keyed by repository, commit SHA, folder scope, and reading level.',
  },
  {
    number: '04',
    title: 'Strict layered Architecture, Modules & Flow',
    body: 'Architecture arranges components in horizontal layers (max 4 per row) with right-angled connectors, spaced ports, merged parallel arrows, and an outer margin corridor for return/non-adjacent links. Layer labels are computed dynamically from actual components inside each layer.',
  },
  {
    number: '05',
    title: 'Reading levels, glossary, quiz & export',
    body: 'Switch between Beginner and Experienced explanations while locking exact citations. Export the full guide and Mermaid blocks as Markdown anytime.',
  },
  {
    number: '06',
    title: 'Explain this line (click any code line)',
    body: 'Inside any file detail sheet, click any line of code to read what it does inside its enclosing function. Every explanation quotes the exact line and number; the server checks that quote against the fetched file and hides the explanation when verification fails. Blank or punctuation-only lines skip the model and reply "Nothing to explain here." Results cache locally by repository, commit SHA, file path, and line number, and appear as a bottom sheet on mobile.',
  },
  {
    number: '07',
    title: 'Learning path with verified checkpoints',
    body: 'The reading path steps through one file at a time with concepts to understand first and two multiple-choice questions generated from that file. Every question citation is verified against the source lines—unsupported questions are dropped and counted. Answer both correctly to unlock the next step; wrong answers show the cited explanation so you can retry. Progress saves locally by repository and commit SHA with a progress bar and a per-repo Start over button.',
  },
  {
    number: '08',
    title: 'Citation checks & Accuracy sheet',
    body: 'Every claim, glossary term, quiz explanation, diagram arrow, line explanation, and checkpoint question is checked against the real fetched files. Unverifiable items are dropped and tracked on the Accuracy sheet alongside recall and precision.',
  },
];

export function HowItWorksPanel({ onClose }: HowItWorksPanelProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How Repo Atlas works"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close panel"
        className="absolute inset-0 bg-ink/40 dark:bg-black/60 cursor-pointer"
      />

      <div className="atlas-reveal relative z-10 max-h-[86vh] w-full max-w-2xl overflow-y-auto atlas-scroll border-2 border-ink bg-sheet p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-ink pb-4">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-vermilion">
              SPECIFICATION NOTES · REV v{APP_VERSION}
            </p>
            <h2 className="mt-1 heading-block text-2xl text-ink">
              How Repo Atlas works
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="inline-flex h-8 w-8 items-center justify-center border border-ink bg-paper text-ink transition-colors hover:bg-vermilion hover:border-vermilion hover:text-white cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="mt-6 divide-y divide-rule">
          {PIPELINE_STEPS.map((step) => (
            <li key={step.number} className="flex gap-4 py-4 first:pt-0">
              <span className="font-mono text-xs font-semibold text-vermilion pt-0.5 tabular-nums shrink-0">
                {step.number}
              </span>
              <div>
                <h3 className="heading-block text-base text-ink">
                  {step.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {step.body}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-5 border-t border-ink pt-4 font-mono text-[11px] leading-relaxed text-muted">
          The Gemini API key and optional <span className="text-ink">GITHUB_TOKEN</span> stay strictly on the server via{' '}
          <strong className="font-medium text-ink">Settings &gt; Secrets</strong>.
        </div>
      </div>
    </div>
  );
}
