/**
 * 5-question multiple-choice comprehension check at the end of the Reading Path.
 */

import { useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import type { QuizQuestion } from '../types';
import { CitationChip } from './CitationChip';

interface QuizPanelProps {
  questions: QuizQuestion[];
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
}

export function QuizPanel({ questions, onOpenCitation }: QuizPanelProps) {
  const [answers, setAnswers] = useState<Record<number, number>>({});

  if (questions.length === 0) return null;

  const answeredCount = Object.keys(answers).length;
  const correctCount = questions.reduce((sum, q, idx) => {
    return sum + (answers[idx] === q.correctIndex ? 1 : 0);
  }, 0);

  return (
    <div className="mt-8 border border-ink bg-paper p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
        <div>
          <h3 className="heading-block text-lg text-ink">
            Comprehension check
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Five questions grounded directly in the reading path files.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="border border-ink bg-sheet px-2.5 py-1 font-mono text-xs font-semibold text-ink tabular-nums">
            SCORE {correctCount}/{questions.length}
          </span>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => setAnswers({})}
              className="inline-flex items-center gap-1 label-caps text-[10.5px] text-muted hover:text-ink cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      <ol className="mt-5 space-y-6">
        {questions.map((q, qIdx) => {
          const picked = answers[qIdx];
          const hasAnswered = typeof picked === 'number';
          const isCorrect = picked === q.correctIndex;

          return (
            <li key={q.question} className="space-y-2.5 border-b border-rule pb-5 last:border-b-0 last:pb-0">
              <p className="text-sm font-medium leading-snug text-ink">
                <span className="mr-2 font-mono text-xs text-vermilion tabular-nums">
                  Q{qIdx + 1}.
                </span>
                {q.question}
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {q.options.map((option, optIdx) => {
                  const chosen = picked === optIdx;
                  const rightChoice = optIdx === q.correctIndex;

                  let style =
                    'border-rule-strong bg-sheet text-ink hover:border-ink';
                  if (hasAnswered) {
                    if (rightChoice) {
                      style = 'border-pencil-green bg-pencil-green-bg text-pencil-green font-medium';
                    } else if (chosen && !rightChoice) {
                      style = 'border-vermilion bg-vermilion-bg text-vermilion';
                    } else {
                      style = 'border-rule bg-paper text-muted';
                    }
                  }

                  return (
                    <button
                      key={`${qIdx}-${optIdx}`}
                      type="button"
                      disabled={hasAnswered}
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                      }
                      className={`flex items-start gap-2 border px-3 py-2 text-left text-xs leading-relaxed transition-colors cursor-pointer disabled:cursor-default ${style}`}
                    >
                      <span className="font-mono shrink-0 pt-0.5">
                        {String.fromCharCode(65 + optIdx)}.
                      </span>
                      <span className="flex-1">{option}</span>
                      {hasAnswered && rightChoice && (
                        <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      {hasAnswered && chosen && !rightChoice && (
                        <X className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              {hasAnswered && (
                <div className="mt-2.5 flex flex-col gap-2 border-l-2 border-vermilion bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-ink">
                  <p>
                    <strong className={isCorrect ? 'text-pencil-green label-caps mr-1.5' : 'text-vermilion label-caps mr-1.5'}>
                      {isCorrect ? 'Confirmed:' : 'Correction:'}
                    </strong>
                    {q.explanation}
                  </p>
                  <div>
                    <CitationChip
                      filePath={q.file_path}
                      lineStart={q.line_start}
                      lineEnd={q.line_end}
                      onOpen={onOpenCitation}
                      compact
                    />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
