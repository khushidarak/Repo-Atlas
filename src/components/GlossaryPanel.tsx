/**
 * Glossary table listing technical terms referenced in the guide with concise
 * one-sentence definitions and vermilion leader-line citation callouts.
 */

import type { GlossaryTerm } from '../types';
import { CitationChip } from './CitationChip';

interface GlossaryPanelProps {
  terms: GlossaryTerm[];
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
}

const SECTION_ANCHORS: Record<string, string> = {
  'at a glance': '#section-glance',
  'how to run it': '#section-setup',
  diagrams: '#section-diagrams',
  'project map': '#section-map',
  'key concepts': '#section-concepts',
  'reading path': '#section-reading-path',
  glossary: '#section-glossary',
};

export function GlossaryPanel({ terms, onOpenCitation }: GlossaryPanelProps) {
  if (terms.length === 0) {
    return (
      <p className="text-sm italic text-muted">
        No additional glossary entries were extracted for this repository.
      </p>
    );
  }

  return (
    <dl className="divide-y divide-rule border border-rule bg-paper px-5 py-1">
      {terms.map((item, idx) => (
        <div
          key={item.term}
          className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:gap-6"
        >
          <dt className="heading-block text-sm text-ink sm:w-44 shrink-0 pt-0.5">
            {item.term}
          </dt>
          <dd className="min-w-0 flex-1 space-y-2">
            <p className="text-sm leading-relaxed text-ink">
              {item.definition}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
              <CitationChip
                filePath={item.file_path}
                lineStart={item.line_start}
                lineEnd={item.line_end}
                index={idx + 1}
                onOpen={onOpenCitation}
                compact
              />
              {item.usedIn.length > 0 && (
                <span>
                  Ref:{' '}
                  {item.usedIn.map((sectionName, sIdx) => {
                    const href = SECTION_ANCHORS[sectionName.toLowerCase()];
                    return (
                      <span key={sectionName}>
                        {sIdx > 0 && ', '}
                        {href ? (
                          <a
                            href={href}
                            className="text-ink underline underline-offset-4 hover:text-vermilion"
                          >
                            {sectionName}
                          </a>
                        ) : (
                          <span>{sectionName}</span>
                        )}
                      </span>
                    );
                  })}
                </span>
              )}
            </div>
          </dd>
        </div>
      ))}
    </dl>
  );
}
