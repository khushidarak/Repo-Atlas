/**
 * Diagrams section rendering Architecture, Modules, and Flow views.
 * - Architecture uses the custom orthogonal layered ArchitectureView.
 * - Modules and Flow render sanitized Mermaid SVGs styled in the engineering-drawing palette.
 */

import { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ArchitectureDiagram, DiagramAudit, DiagramItem, DiagramViewType } from '../types';
import { ArchitectureView } from './ArchitectureView';
import { CitationChip } from './CitationChip';

interface DiagramsSectionProps {
  architecture?: ArchitectureDiagram;
  diagrams: DiagramItem[];
  audit: DiagramAudit;
  darkMode: boolean;
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
}

const TAB_ORDER: Array<{ id: DiagramViewType; label: string; hint: string }> = [
  { id: 'architecture', label: 'Architecture', hint: 'components' },
  { id: 'modules', label: 'Modules', hint: 'files' },
  { id: 'flow', label: 'Flow', hint: 'steps' },
];

function sanitizeSvgNode(svgMarkup: string): SVGElement | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return null;

  svg.querySelectorAll('script, foreignObject').forEach((node) => {
    node.remove();
  });
  svg.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
      if (
        (attr.name === 'href' || attr.name === 'xlink:href') &&
        attr.value.trim().toLowerCase().startsWith('javascript:')
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });

  svg.classList.add('w-full', 'h-auto', 'max-w-full', 'mx-auto');
  return svg;
}

export function DiagramsSection({
  architecture,
  diagrams,
  audit,
  darkMode,
  onOpenCitation,
}: DiagramsSectionProps) {
  const hasComponentArch = Boolean(architecture && architecture.components.length > 0);
  const hasArchDiagram = hasComponentArch || diagrams.some((d) => d.view === 'architecture');

  const [activeView, setActiveView] = useState<DiagramViewType>(() => {
    if (hasArchDiagram) return 'architecture';
    if (diagrams.some((d) => d.view === 'modules')) return 'modules';
    return 'flow';
  });
  const [detailMode, setDetailMode] = useState<'overview' | 'detailed'>('overview');
  const [activeAreaIdx, setActiveAreaIdx] = useState(0);
  const [showCode, setShowCode] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const renderIdBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const showingComponentArch = activeView === 'architecture' && hasComponentArch && architecture;
  const viewDiagrams = diagrams.filter((d) => d.view === activeView);
  const activeDiagram = viewDiagrams[Math.min(activeAreaIdx, Math.max(0, viewDiagrams.length - 1))];
  const mermaidCode = activeDiagram
    ? detailMode === 'detailed'
      ? activeDiagram.mermaidDetailed
      : activeDiagram.mermaidOverview
    : '';

  useEffect(() => {
    setActiveAreaIdx(0);
  }, [activeView]);

  useEffect(() => {
    let cancelled = false;
    if (showingComponentArch || !activeDiagram || !mermaidCode || !svgContainerRef.current) return;

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: darkMode
        ? {
            background: '#16232A',
            primaryColor: '#192830',
            primaryTextColor: '#D6E2DE',
            primaryBorderColor: '#D6E2DE',
            lineColor: '#69B387',
            secondaryColor: '#1C2D36',
            tertiaryColor: '#192830',
            edgeLabelBackground: '#16232A',
            fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
            fontSize: '12px',
          }
        : {
            background: '#EEF3F1',
            primaryColor: '#F6F9F8',
            primaryTextColor: '#1F2A2E',
            primaryBorderColor: '#1F2A2E',
            lineColor: '#3E7D5A',
            secondaryColor: '#E2EAE7',
            tertiaryColor: '#F6F9F8',
            edgeLabelBackground: '#EEF3F1',
            fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
            fontSize: '12px',
          },
      flowchart: {
        curve: 'stepAfter',
        padding: 14,
      },
    });

    const uniqueId = `atlas-mermaid-${renderIdBase}-${Date.now()}`;
    setRenderError(null);

    mermaid
      .render(uniqueId, mermaidCode)
      .then(({ svg }) => {
        if (cancelled || !svgContainerRef.current) return;
        const safeSvg = sanitizeSvgNode(svg);
        if (safeSvg) {
          const nodes = safeSvg.querySelectorAll<SVGGElement>('g.node');
          nodes.forEach((node, idx) => {
            node.classList.add('diagram-node-enter');
            node.style.animationDelay = `${idx * 45}ms`;
          });
          const edgesBaseDelay = Math.min(350, nodes.length * 45 + 80);
          safeSvg.querySelectorAll<SVGPathElement>('path.flowchart-link, .edgePaths path').forEach((edge, idx) => {
            edge.setAttribute('pathLength', '1');
            edge.classList.add('draw-stroke');
            edge.style.animationDelay = `${edgesBaseDelay + idx * 60}ms`;
          });
          svgContainerRef.current.replaceChildren(safeSvg);
        } else {
          setRenderError('Could not display this diagram safely. View the Mermaid source below.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRenderError('Could not render this diagram layout. You can still inspect the verified arrows and Mermaid source below.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showingComponentArch, activeDiagram, mermaidCode, darkMode, renderIdBase]);

  if (!hasComponentArch && diagrams.length === 0) {
    return (
      <div className="border border-rule bg-paper p-5 text-sm text-muted">
        No verified diagram arrows could be confirmed from the files read.
        {audit.removedCount > 0 && (
          <span className="ml-2 text-vermilion">
            ({audit.removedCount} unverified {audit.removedCount === 1 ? 'arrow was' : 'arrows were'} removed by the diagram check.)
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="border border-rule bg-sheet p-4 sm:p-5">
      {/* Hairline drafting tab toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
        <div className="flex flex-wrap items-center gap-0">
          {TAB_ORDER.map((tab) => {
            const count =
              tab.id === 'architecture'
                ? hasArchDiagram
                  ? 1
                  : 0
                : diagrams.filter((d) => d.view === tab.id).length;
            const disabled = count === 0;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                onClick={() => setActiveView(tab.id)}
                className={`border border-r-0 last:border-r border-ink px-3 py-1.5 text-xs label-caps transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
                  active
                    ? 'bg-ink text-paper'
                    : 'bg-paper text-ink hover:bg-surface'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`ml-1.5 font-mono text-[10px] font-normal lowercase ${active ? 'text-paper/75' : 'text-muted'}`}>
                  ({tab.hint})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center border border-ink shrink-0">
          {(['overview', 'detailed'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDetailMode(mode)}
              className={`px-2.5 py-1 text-[11px] label-caps transition-colors whitespace-nowrap cursor-pointer ${
                detailMode === mode
                  ? 'bg-ink text-paper'
                  : 'bg-paper text-muted hover:text-ink'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Component-based orthogonal Architecture diagram */}
      {showingComponentArch && architecture && (
        <ArchitectureView
          architecture={architecture}
          detailMode={detailMode}
          onOpenCitation={onOpenCitation}
        />
      )}

      {/* Area switcher when a file-level view is split into multiple area diagrams */}
      {!showingComponentArch && viewDiagrams.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="label-caps text-muted">Area:</span>
          {viewDiagrams.map((d, idx) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setActiveAreaIdx(idx)}
              className={`border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                idx === activeAreaIdx
                  ? 'border-ink bg-ink text-paper'
                  : 'border-rule bg-paper text-muted hover:text-ink'
              }`}
            >
              {d.area}
            </button>
          ))}
        </div>
      )}

      {!showingComponentArch && activeDiagram && (
        <div className="mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="heading-block text-lg text-ink">
              {activeDiagram.title}
            </h3>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              <span className="text-pencil-green font-medium">{activeDiagram.verifiedCount} arrows verified</span>
              {activeDiagram.removedCount > 0 ? (
                <span className="text-vermilion"> · {activeDiagram.removedCount} removed</span>
              ) : (
                ' · 0 removed'
              )}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">{activeDiagram.description}</p>

          {/* Rendered Mermaid canvas */}
          <div className="atlas-scroll mt-4 overflow-x-auto border border-ink bg-paper p-4 sm:p-6">
            {renderError ? (
              <p className="text-center text-xs text-muted py-6">{renderError}</p>
            ) : (
              <div ref={svgContainerRef} className="min-h-[160px] flex items-center justify-center" />
            )}
          </div>

          {/* Per-arrow verified citations */}
          <div className="mt-4">
            <p className="label-caps text-xs text-muted mb-2">
              Verified connections
            </p>
            <ul className="divide-y divide-rule border border-rule bg-paper">
              {activeDiagram.arrows.map((arrow, idx) => (
                <li
                  key={`${arrow.from}-${arrow.to}-${idx}`}
                  className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 text-xs leading-relaxed text-ink">
                    <span className="font-mono font-medium">{arrow.from}</span>
                    <span className="mx-1.5 text-pencil-green font-mono" aria-hidden="true">→</span>
                    <span className="font-mono font-medium">{arrow.to}</span>
                    <span className="mx-1.5 text-muted">·</span>
                    <span className="text-muted">
                      {detailMode === 'detailed' ? arrow.detailLabel : arrow.label}
                    </span>
                  </div>
                  <div className="shrink-0">
                    <CitationChip
                      filePath={arrow.file_path}
                      lineStart={arrow.line_start}
                      lineEnd={arrow.line_end}
                      onOpen={onOpenCitation}
                      compact
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Collapsible Mermaid source & removed arrow audit */}
          <div className="mt-4 flex flex-wrap items-center gap-5 text-xs">
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="inline-flex items-center gap-1 text-muted hover:text-ink cursor-pointer"
            >
              {showCode ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span className="label-caps">{showCode ? 'Hide Mermaid code' : 'View Mermaid code'}</span>
            </button>

            {audit.removedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowRemoved((v) => !v)}
                className="inline-flex items-center gap-1 text-vermilion hover:opacity-85 cursor-pointer"
              >
                {showRemoved ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                <span className="label-caps">
                  Removed {audit.removedCount}{' '}
                  {audit.removedCount === 1 ? 'arrow' : 'arrows'}
                </span>
              </button>
            )}
          </div>

          {showCode && (
            <pre className="mt-2.5 overflow-x-auto border border-rule bg-paper px-3.5 py-3 font-mono text-[12px] text-ink">
              <code>{mermaidCode}</code>
            </pre>
          )}

          {showRemoved && audit.removedArrows.length > 0 && (
            <ul className="mt-2.5 divide-y divide-rule border border-vermilion bg-vermilion-bg px-3.5 py-2 text-xs">
              {audit.removedArrows.map((ra, idx) => (
                <li key={`${ra.from}-${ra.to}-${idx}`} className="py-2">
                  <div className="font-mono text-ink">
                    {ra.from} → {ra.to}{' '}
                    <span className="text-muted">({ra.diagramTitle})</span>
                  </div>
                  <div className="mt-0.5 text-muted">{ra.reason}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
