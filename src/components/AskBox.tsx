/**
 * Grounded Q&A panel backed by verified citation callouts.
 */

import { useState } from 'react';
import { Send } from 'lucide-react';
import type { AnalysisResult, AskMessage, AskResponse } from '../types';
import { CitationChip } from './CitationChip';

interface AskBoxProps {
  analysis: AnalysisResult;
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
}

const STARTER_QUESTIONS = [
  'Where is the main entry point defined?',
  'What external libraries or dependencies does it use?',
  'How are errors handled in this repository?',
];

export function AskBox({ analysis, onOpenCitation }: AskBoxProps) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const submitQuestion = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const userMsg: AskMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setLoading(true);

    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoName: analysis.repo.fullName,
          question: trimmed,
          files: analysis.files,
          fileSummaries: analysis.fileSummaries,
        }),
      });

      const payload = (await response.json()) as AskResponse & { error?: string };
      if (!response.ok || payload.error) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: payload.error || 'Could not answer that question right now. Please try again.',
            error: trimmed,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: payload.answer,
          citations: payload.citations,
          notFound: payload.not_found,
          removedCount: payload.removedCount,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: 'Connection was interrupted while looking up your answer. Please retry.',
          error: trimmed,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-rule bg-paper p-5 sm:p-6">
      <p className="text-sm text-muted">
        Ask anything about the files Repo Atlas read ({analysis.budget.readCount} files loaded).
        Answers link directly to the lines they came from.
      </p>

      {messages.length === 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {STARTER_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => submitQuestion(q)}
              className="border border-rule-strong bg-sheet px-3 py-1.5 text-left text-xs text-ink transition-colors hover:border-vermilion cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {messages.length > 0 && (
        <div className="mt-5 space-y-4 border-t border-rule pt-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === 'user'
                  ? 'ml-auto max-w-[85%] border border-ink bg-sheet px-4 py-2.5 text-sm text-ink'
                  : 'max-w-[92%] space-y-2.5 border-l-2 border-ink pl-4 text-sm leading-relaxed text-ink'
              }
            >
              <p className={msg.notFound ? 'italic text-muted' : ''}>{msg.text}</p>

              {msg.citations && msg.citations.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {msg.citations.map((c, idx) => (
                    <CitationChip
                      key={`${c.file_path}-${c.line_start}-${idx}`}
                      filePath={c.file_path}
                      lineStart={c.line_start}
                      lineEnd={c.line_end}
                      onOpen={onOpenCitation}
                      compact
                    />
                  ))}
                </div>
              )}

              {typeof msg.removedCount === 'number' && msg.removedCount > 0 && (
                <p className="font-hand text-base text-vermilion">
                  removed {msg.removedCount} unverified {msg.removedCount === 1 ? 'citation' : 'citations'}
                </p>
              )}

              {msg.error && (
                <button
                  type="button"
                  onClick={() => submitQuestion(msg.error!)}
                  className="label-caps text-[11px] text-vermilion underline underline-offset-4 hover:opacity-80 cursor-pointer"
                >
                  Retry question
                </button>
              )}
            </div>
          ))}

          {loading && (
            <p className="font-mono text-xs text-muted">
              Searching loaded files and verifying citations...
            </p>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="mt-5 flex flex-col gap-2.5 sm:flex-row"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this repository
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask how a feature works, where data flows, or what a file does..."
          disabled={loading}
          className="min-w-0 flex-1 border border-ink bg-sheet px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/75 focus:border-vermilion focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center justify-center gap-2 border border-ink bg-ink px-5 py-2.5 text-xs label-caps text-paper transition-colors hover:bg-vermilion hover:border-vermilion disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Ask</span>
          <Send className="h-3 w-3" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
