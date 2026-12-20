/**
 * Guide screen styled as an annotated two-column engineering drawing sheet:
 * - Top sheet header with TitleBlock (exact owner/repo), RevisionStamp, and level toggle.
 * - Left sticky numbered index table of contents (desktop).
 * - Compact dropdown index selector at the top on mobile.
 * - Right content column with ruled headers: SHEET 01 · AT A GLANCE, etc.
 */

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  ExternalLink,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { AnalysisResult, ExplanationLevel } from '../types';
import { APP_VERSION } from '../data/benchmark';
import { downloadGuideAsMarkdown } from '../utils/exportMarkdown';
import { AskBox } from './AskBox';
import { CitationChip } from './CitationChip';
import { DiagramsSection } from './DiagramsSection';
import { FileAuditPanel } from './FileAuditPanel';
import { GlossaryPanel } from './GlossaryPanel';
import { LearningPathSection } from './LearningPathSection';
import { ProjectMapTree } from './ProjectMapTree';
import { QuizPanel } from './QuizPanel';
import { RevisionStamp } from './RevisionStamp';
import { TitleBlock } from './TitleBlock';

interface GuideViewProps {
  analysis: AnalysisResult;
  darkMode: boolean;
  isSwitchingLevel: boolean;
  levelError: string | null;
  onSwitchLevel: (level: ExplanationLevel) => void;
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
  onRecordCheckpointStat?: (
    repoFullName: string,
    verifiedAdded: number,
    removedAdded: number
  ) => void;
  onBack: () => void;
  onRegenerate: () => void;
  onAdjustFiles: () => void;
}

const GUIDE_SECTIONS = [
  { id: 'section-glance', sheet: '01', label: 'At a glance' },
  { id: 'section-setup', sheet: '02', label: 'How to run it' },
  { id: 'section-diagrams', sheet: '03', label: 'Diagrams' },
  { id: 'section-map', sheet: '04', label: 'Project map' },
  { id: 'section-concepts', sheet: '05', label: 'Key concepts' },
  { id: 'section-reading-path', sheet: '06', label: 'Reading path' },
  { id: 'section-glossary', sheet: '07', label: 'Glossary' },
  { id: 'section-ask', sheet: '08', label: 'Ask a question' },
] as const;

function SheetHeading({ number, title, marginNote }: { number: string; title: string; marginNote?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink pb-2 mb-5">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-xs font-medium text-vermilion tabular-nums">
          SHEET {number}
        </span>
        <span className="text-muted" aria-hidden="true">·</span>
        <h2 className="heading-block text-2xl text-ink">{title}</h2>
      </div>
      {marginNote && (
        <span className="font-hand text-[17px] leading-none text-vermilion note-fade">
          {marginNote}
        </span>
      )}
    </div>
  );
}

export function GuideView({
  analysis,
  darkMode,
  isSwitchingLevel,
  levelError,
  onSwitchLevel,
  onOpenCitation,
  onRecordCheckpointStat,
  onBack,
  onRegenerate,
  onAdjustFiles,
}: GuideViewProps) {
  const {
    repo,
    guide,
    diagrams,
    diagramAudit,
    glossary,
    quiz,
    explanationLevel,
    files,
    budget,
    citationAudit,
  } = analysis;

  const [activeSectionId, setActiveSectionId] = useState<string>(GUIDE_SECTIONS[0].id);

  useEffect(() => {
    const els = GUIDE_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (els.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: '-16% 0px -65% 0px', threshold: 0.05 }
    );

    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [repo.fullName]);

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 pb-14 sm:px-6 sm:py-8">
      {/* Top Repository Drawing Header with Title Block & Revision Stamp */}
      <header className="drawing-sheet atlas-reveal relative p-5 sm:p-7">
        {/* Registration corner ticks */}
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px h-3 w-3 border-t-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px h-3 w-3 border-t-2 border-r-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-ink" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-ink" />

        {/* Action row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 label-caps text-xs text-muted transition-colors hover:text-ink cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Another repository</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={onAdjustFiles}
              className="inline-flex items-center gap-1.5 border border-rule-strong bg-paper px-3 py-1.5 label-caps text-[11px] text-ink transition-colors hover:border-ink cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              <span>Files</span>
            </button>
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 border border-rule-strong bg-paper px-3 py-1.5 label-caps text-[11px] text-ink transition-colors hover:border-ink cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
            <button
              type="button"
              onClick={() => downloadGuideAsMarkdown(analysis)}
              className="inline-flex items-center gap-1.5 border border-ink bg-ink px-3 py-1.5 label-caps text-[11px] text-paper transition-colors hover:bg-vermilion hover:border-vermilion cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Export MD</span>
            </button>
            <a
              href={repo.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-rule-strong bg-paper px-3 py-1.5 label-caps text-[11px] text-ink transition-colors hover:border-ink whitespace-nowrap"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Title Block + Revision Stamp & provenance */}
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,420px)_1fr] lg:items-center">
          <TitleBlock
            title={repo.fullName}
            owner={repo.owner}
            repoName={repo.repo}
            scale="1 : repo"
            revision={`v${APP_VERSION}`}
            branch={`${repo.defaultBranch}@${repo.latestCommitSha ? repo.latestCommitSha.slice(0, 7) : 'head'}`}
            sheet="01–08"
          />

          <div className="flex flex-col gap-4 lg:items-end">
            {/* Signature rubber-stamp revision badge */}
            <div className="flex flex-wrap items-center gap-3">
              <RevisionStamp
                verifiedCount={citationAudit.verifiedCount}
                removedCount={citationAudit.removedCount}
              />
              {analysis.fromCache && (
                <span className="font-hand text-lg text-muted leading-none">
                  loaded from cache
                </span>
              )}
            </div>

            {/* Technical spec line */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted lg:justify-end">
              {guide.summary.main_languages.length > 0 ? (
                <span className="text-ink font-medium">{guide.summary.main_languages.join(', ')}</span>
              ) : repo.primaryLanguage ? (
                <span className="text-ink font-medium">{repo.primaryLanguage}</span>
              ) : null}
              {repo.selectedSubfolder && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="text-vermilion">{repo.selectedSubfolder}/</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{budget.readCount} files read</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">~{budget.tokensUsed.toLocaleString()} tok</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{(analysis.durationMs / 1000).toFixed(1)}s</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                <span className="text-pencil-green">{diagramAudit.verifiedCount} arrows OK</span>
                {diagramAudit.removedCount > 0 && (
                  <span className="text-vermilion"> / {diagramAudit.removedCount} cut</span>
                )}
              </span>
            </div>

            {/* Reading level toggle */}
            <div className="flex flex-wrap items-center gap-3">
              <span className="label-caps text-[10.5px] text-muted">Reading level:</span>
              <div className="flex items-center border border-ink">
                {(['beginner', 'experienced'] as ExplanationLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    disabled={isSwitchingLevel}
                    onClick={() => onSwitchLevel(lvl)}
                    className={`px-3 py-1 label-caps text-[11px] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      explanationLevel === lvl
                        ? 'bg-ink text-paper'
                        : 'bg-paper text-muted hover:text-ink'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              {isSwitchingLevel && (
                <span className="font-mono text-[11px] text-vermilion">Updating prose...</span>
              )}
            </div>
          </div>
        </div>

        {levelError && (
          <p className="mt-3 font-mono text-xs text-vermilion">{levelError}</p>
        )}

        {/* Transparent file & citation audit disclosure */}
        <div className="mt-5 border-t border-rule pt-4">
          <FileAuditPanel
            budget={budget}
            audit={citationAudit}
            onSelectFile={onOpenCitation}
          />
        </div>
      </header>

      {/* Mobile Dropdown Table of Contents (top of guide on small screens) */}
      <div className="mt-5 lg:hidden">
        <label htmlFor="mobile-sheet-select" className="sr-only">
          Jump to guide sheet
        </label>
        <div className="relative">
          <select
            id="mobile-sheet-select"
            value={activeSectionId}
            onChange={(e) => scrollToSection(e.target.value)}
            className="w-full appearance-none border border-ink bg-sheet px-4 py-2.5 pr-10 label-caps text-xs text-ink focus:outline-none focus:border-vermilion"
          >
            {GUIDE_SECTIONS.map((sec) => (
              <option key={sec.id} value={sec.id}>
                SHEET {sec.sheet} · {sec.label.toUpperCase()}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink" aria-hidden="true" />
        </div>
      </div>

      {/* Two-Column Engineering Sheet Layout */}
      <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Desktop Sticky Left Column: Numbered Index Table of Contents */}
        <aside
          aria-label="Drawing index"
          className="hidden lg:block lg:sticky lg:top-20 w-60 shrink-0"
        >
          <nav className="border border-ink bg-sheet">
            <div className="border-b border-ink bg-paper px-4 py-2.5 flex items-center justify-between">
              <span className="label-caps text-[11px] text-ink">Drawing Index</span>
              <span className="font-mono text-[10px] text-muted">01–08</span>
            </div>
            <ol className="divide-y divide-rule">
              {GUIDE_SECTIONS.map((sec) => {
                const active = activeSectionId === sec.id;
                return (
                  <li key={sec.id}>
                    <button
                      type="button"
                      onClick={() => scrollToSection(sec.id)}
                      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-vermilion-bg text-ink border-l-[3px] border-l-vermilion pl-[13px]'
                          : 'text-muted hover:bg-surface hover:text-ink'
                      }`}
                    >
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          active ? 'text-vermilion font-semibold' : 'text-muted'
                        }`}
                      >
                        {sec.sheet}
                      </span>
                      <span className="label-caps text-xs truncate">{sec.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="border-t border-rule bg-paper px-4 py-2 font-mono text-[10px] text-muted">
              {repo.owner}/{repo.repo}
            </div>
          </nav>
        </aside>

        {/* Right Column: Drawing Sheets */}
        <article className="min-w-0 flex-1 space-y-6">
          {/* SHEET 01 · AT A GLANCE */}
          <section
            id="section-glance"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="01" title="At a glance" />
            <p className="max-w-[72ch] text-[15.5px] leading-[1.7] text-ink">
              {guide.summary.what_it_does}
            </p>

            <dl className="mt-6 grid grid-cols-1 gap-5 border-t border-rule pt-5 sm:grid-cols-2">
              <div>
                <dt className="label-caps text-[11px] text-muted">Intended reader / user</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-ink">
                  {guide.summary.who_its_for}
                </dd>
              </div>
              <div>
                <dt className="label-caps text-[11px] text-muted">Primary language(s)</dt>
                <dd className="mt-1.5 font-mono text-sm text-ink">
                  {guide.summary.main_languages.length > 0
                    ? guide.summary.main_languages.join(' · ')
                    : repo.primaryLanguage || 'Not found in the files read'}
                </dd>
              </div>
            </dl>

            {guide.summary.citations.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-3 border-t border-dashed border-rule pt-4">
                {guide.summary.citations.map((c, idx) => (
                  <CitationChip
                    key={`${c.file_path}-${c.line_start}-${idx}`}
                    filePath={c.file_path}
                    lineStart={c.line_start}
                    lineEnd={c.line_end}
                    index={idx + 1}
                    onOpen={onOpenCitation}
                  />
                ))}
              </div>
            )}
          </section>

          {/* SHEET 02 · HOW TO RUN IT */}
          <section
            id="section-setup"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading
              number="02"
              title="How to run it"
              marginNote={guide.setup_steps.readme_status !== 'present' ? 'check README' : undefined}
            />

            {guide.setup_steps.readme_status !== 'present' && (
              <div className="mb-4 border border-vermilion bg-vermilion-bg px-4 py-3 text-sm leading-relaxed text-ink">
                <span className="label-caps text-xs text-vermilion mr-2">
                  {guide.setup_steps.readme_status === 'missing' ? 'README missing' : 'Setup unclear'}
                </span>
                {guide.setup_steps.note}
              </div>
            )}

            {guide.setup_steps.readme_status === 'present' && guide.setup_steps.note && (
              <p className="mb-4 max-w-[72ch] text-sm leading-relaxed text-muted">
                {guide.setup_steps.note}
              </p>
            )}

            {guide.setup_steps.steps.length === 0 ? (
              <p className="text-sm italic text-muted">
                Exact setup commands were not found in the files read.
              </p>
            ) : (
              <ol className="divide-y divide-rule border border-rule bg-paper">
                {guide.setup_steps.steps.map((step, idx) => (
                  <li key={`${step.file_path}-${step.line_start}-${idx}`} className="p-4 sm:p-5">
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-xs font-semibold text-vermilion tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <p className="text-sm leading-relaxed text-ink">{step.instruction}</p>
                    </div>
                    {step.command && (
                      <pre className="mt-3 overflow-x-auto border border-rule-strong bg-sheet px-3.5 py-2.5 font-mono text-[12.5px] text-ink">
                        <code>{step.command}</code>
                      </pre>
                    )}
                    <div className="mt-3">
                      <CitationChip
                        filePath={step.file_path}
                        lineStart={step.line_start}
                        lineEnd={step.line_end}
                        index={idx + 1}
                        onOpen={onOpenCitation}
                        compact
                      />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* SHEET 03 · DIAGRAMS */}
          <section
            id="section-diagrams"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="03" title="Diagrams" />
            <p className="max-w-[72ch] text-sm text-muted mb-4">
              Architecture arranges components in strict horizontal layers with right-angled connectors. Switch tabs for file-level Modules or step-by-step Flow.
            </p>
            <DiagramsSection
              architecture={analysis.architecture}
              diagrams={diagrams}
              audit={diagramAudit}
              darkMode={darkMode}
              onOpenCitation={onOpenCitation}
            />
          </section>

          {/* SHEET 04 · PROJECT MAP */}
          <section
            id="section-map"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="04" title="Project map" />
            <p className="max-w-[72ch] text-sm text-muted mb-4">
              Plan view of mapped folders and files. Select any file node to open its detail sheet.
            </p>
            <ProjectMapTree
              items={guide.project_map}
              files={files}
              onSelectFile={onOpenCitation}
            />
          </section>

          {/* SHEET 05 · KEY CONCEPTS */}
          <section
            id="section-concepts"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="05" title="Key concepts" />
            <p className="max-w-[72ch] text-sm text-muted mb-5">
              Core ideas this codebase relies on, calibrated to your reading level.
            </p>
            {guide.key_concepts.length === 0 ? (
              <p className="text-sm italic text-muted">
                No verified concept entries remained after the citation check.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {guide.key_concepts.map((concept, idx) => (
                  <div
                    key={`${concept.name}-${idx}`}
                    className="flex flex-col justify-between border border-rule bg-paper p-4 sm:p-5"
                  >
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[10.5px] text-muted tabular-nums">
                          C{idx + 1}
                        </span>
                        <h3 className="heading-block text-base text-ink">
                          {concept.name}
                        </h3>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-muted">
                        {concept.explanation}
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-dashed border-rule">
                      <CitationChip
                        filePath={concept.file_path}
                        lineStart={concept.line_start}
                        lineEnd={concept.line_end}
                        index={idx + 1}
                        onOpen={onOpenCitation}
                        compact
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* SHEET 06 · READING PATH + QUIZ */}
          <section
            id="section-reading-path"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="06" title="Reading path" />
            <p className="max-w-[72ch] text-sm text-muted mb-5">
              Work through each file in order. Answer both verified checkpoint questions correctly to unlock the next step.
            </p>
            <LearningPathSection
              key={`${repo.fullName}@${repo.latestCommitSha || 'head'}`}
              repo={repo}
              steps={guide.reading_path}
              files={files}
              explanationLevel={explanationLevel}
              onOpenCitation={onOpenCitation}
              onRecordCheckpointStat={onRecordCheckpointStat}
            />

            <QuizPanel questions={quiz} onOpenCitation={onOpenCitation} />
          </section>

          {/* SHEET 07 · GLOSSARY */}
          <section
            id="section-glossary"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="07" title="Glossary" />
            <p className="max-w-[72ch] text-sm text-muted mb-5">
              Technical terms referenced in this drawing, defined in one plain sentence.
            </p>
            <GlossaryPanel terms={glossary} onOpenCitation={onOpenCitation} />
          </section>

          {/* SHEET 08 · ASK A QUESTION */}
          <section
            id="section-ask"
            className="drawing-sheet atlas-reveal scroll-mt-20 p-5 sm:p-7"
          >
            <SheetHeading number="08" title="Ask a question" />
            <AskBox analysis={analysis} onOpenCitation={onOpenCitation} />
          </section>
        </article>
      </div>
    </div>
  );
}
