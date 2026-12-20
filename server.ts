/**
 * Repo Atlas Express server.
 * Serves API routes for:
 *  - POST /api/prepare          (transparent file selection preview + commit SHA + folder list)
 *  - POST /api/analyze/stream   (SSE pipeline: guide + diagrams + glossary + quiz + verification)
 *  - POST /api/guide/level      (rewrite guide prose between Beginner and Experienced, locking citations)
 *  - POST /api/ask              (grounded Q&A with citation check)
 *  - POST /api/benchmark/evaluate (evaluate guide against ground-truth JSON facts)
 *
 * Mounts Vite middleware in development and serves dist/ in production.
 */

import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AnalyzeProgressEvent,
  AnalysisResult,
  ExplanationLevel,
  FileSummary,
  GlossaryTerm,
  QuizQuestion,
  RepoGuide,
} from './src/types.ts';
import { RepoFetchError, fetchAndSelectRepoFiles, prepareRepoSelection } from './server/github.ts';
import {
  analyzeRepoInOneCall,
  answerRepoQuestion,
  evaluateGuideAgainstFacts,
  explainSingleLine,
  generateDiagramsForRepo,
  generateLearningCheckpoints,
  rewriteGuideForLevel,
  summarizeRepoFiles,
  synthesizeRepoGuide,
} from './server/gemini.ts';
import {
  isBlankOrPunctuationLine,
  verifyAndPruneArchitecture,
  verifyAndPruneDiagrams,
  verifyAndPruneGuide,
  verifyAskCitations,
  verifyCheckpointQuestions,
  verifyGlossary,
  verifyLineExplanation,
  verifyQuiz,
} from './server/citations.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '6mb' }));

function toFriendlyGeminiError(err: unknown): { code: 'GEMINI_ERROR' | 'RATE_LIMITED'; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (msg.includes('GEMINI_API_NOT_CONFIGURED')) {
    return {
      code: 'GEMINI_ERROR',
      message: 'The reading engine is not configured yet. Please check that GEMINI_API_KEY is set in Settings > Secrets and try again.',
    };
  }
  if (lower.includes('per day') || lower.includes('quota exceeded')) {
    return {
      code: 'RATE_LIMITED',
      message: 'The free-tier daily reading limit has been reached for now. Please try again later, or add a billing-enabled key in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('too_many_requests')) {
    return {
      code: 'RATE_LIMITED',
      message: 'Too many requests happened in a short window. Please wait a few seconds and click Retry.',
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      code: 'GEMINI_ERROR',
      message: 'The Gemini API key could not be verified. Please check your key in Settings > Secrets.',
    };
  }
  return {
    code: 'GEMINI_ERROR',
    message: 'Something went wrong while writing the guide. Please click Retry to try again.',
  };
}

function sendSseEvent(res: express.Response, event: AnalyzeProgressEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

/**
 * Step 1 (optional interactive preview): inspect every read/skipped/left-out file
 * before invoking Gemini so students can add/remove files or pick a single folder
 * on very large repositories.
 */
app.post('/api/prepare', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const subfolder = typeof req.body?.subfolder === 'string' ? req.body.subfolder : undefined;

  try {
    const preview = await prepareRepoSelection(rawUrl, subfolder);
    res.json(preview);
  } catch (err: unknown) {
    if (err instanceof RepoFetchError) {
      res.status(err.status).json({
        errorCode: err.code,
        error: err.message,
        resetAtIso: err.resetAtIso,
      });
      return;
    }
    console.error('Prepare endpoint error:', err instanceof Error ? err.message : String(err));
    res.status(502).json({
      errorCode: 'NETWORK_ERROR',
      error: 'Could not inspect that repository on GitHub right now. Please try again.',
    });
  }
});

/**
 * Streaming analysis pipeline: fetches GitHub repo (honoring optional subfolder and
 * user-edited selectedPaths), generates guide + diagrams + glossary + quiz in parallel,
 * runs citation & diagram arrow checks, and streams live keep-alive updates.
 */
app.post('/api/analyze/stream', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const subfolder = typeof req.body?.subfolder === 'string' ? req.body.subfolder : undefined;
  const selectedPaths = Array.isArray(req.body?.selectedPaths)
    ? (req.body.selectedPaths as unknown[]).filter((p): p is string => typeof p === 'string')
    : undefined;
  const explanationLevel: ExplanationLevel =
    req.body?.explanationLevel === 'experienced' ? 'experienced' : 'beginner';

  const startedAt = Date.now();

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const emit = (event: AnalyzeProgressEvent) => {
    if (!clientClosed && !res.writableEnded) {
      sendSseEvent(res, event);
    }
  };

  let heartbeat: ReturnType<typeof setInterval> | null = null;
  const stopHeartbeat = () => {
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
  };

  try {
    const bundle = await fetchAndSelectRepoFiles(
      rawUrl,
      (step, message) => emit({ type: 'progress', step, message }),
      { subfolder, selectedPaths }
    );

    const readStart = Date.now();
    emit({
      type: 'progress',
      step: 'reading',
      message: `Reading ${bundle.readFiles.length} selected files and drafting diagrams...`,
      completed: 0,
      total: bundle.readFiles.length,
    });

    heartbeat = setInterval(() => {
      if (clientClosed || res.writableEnded) {
        stopHeartbeat();
        return;
      }
      const secs = Math.max(1, Math.round((Date.now() - readStart) / 1000));
      res.write(': keepalive\n\n');
      emit({
        type: 'progress',
        step: 'reading',
        message: `Reading ${bundle.readFiles.length} files, glossary, quiz & diagrams (${secs}s)...`,
        completed: 0,
        total: bundle.readFiles.length,
      });
    }, 3000);

    let fileSummaries: FileSummary[];
    let rawGuide: RepoGuide;
    let rawGlossary: GlossaryTerm[];
    let rawQuiz: QuizQuestion[];

    const diagramsPromise = generateDiagramsForRepo(
      bundle.metadata,
      bundle.readFiles,
      explanationLevel
    ).catch((err) => {
      console.error('Diagram generation warning:', err instanceof Error ? err.message : String(err));
      return { architecture: null, diagrams: [] };
    });

    const mergeDiagramAudit = (
      fileAudit: ReturnType<typeof verifyAndPruneDiagrams>['audit'],
      arch: ReturnType<typeof verifyAndPruneArchitecture>
    ): ReturnType<typeof verifyAndPruneDiagrams>['audit'] => {
      const totalArrows = fileAudit.totalArrows + arch.totalArrows;
      const verifiedCount = fileAudit.verifiedCount + arch.verifiedArrowCount;
      const removedCount = fileAudit.removedCount + arch.removedArrowCount;
      const removedArchArrows = arch.removedItems
        .filter((it) => it.kind === 'arrow')
        .map((it) => {
          const [fromPart, toPart] = it.name.split('→').map((s) => s.trim());
          return {
            diagramTitle: arch.title,
            view: 'architecture' as const,
            from: fromPart || it.name,
            to: toPart || '',
            label: '',
            file_path: '',
            line_start: 0,
            line_end: 0,
            reason: it.reason,
          };
        });
      return {
        totalArrows,
        verifiedCount,
        removedCount,
        accuracyRate: totalArrows > 0 ? verifiedCount / totalArrows : 1,
        removedRate: totalArrows > 0 ? removedCount / totalArrows : 0,
        removedArrows: [...removedArchArrows, ...fileAudit.removedArrows],
      };
    };

    if (bundle.budget.tokensUsed <= 28_000) {
      const [combined, rawDiagramBundle] = await Promise.all([
        analyzeRepoInOneCall(bundle.metadata, bundle.readFiles, bundle.allTreePaths, explanationLevel),
        diagramsPromise,
      ]);
      stopHeartbeat();

      fileSummaries = combined.fileSummaries;
      rawGuide = combined.guide;
      rawGlossary = combined.glossary;
      rawQuiz = combined.quiz;

      emit({ type: 'progress', step: 'checking', message: 'Verifying every citation, component, and arrow...' });

      const { guide, audit } = verifyAndPruneGuide(
        rawGuide,
        bundle.readFiles,
        bundle.allTreePaths,
        Boolean(bundle.metadata.readmePath)
      );
      const architecture = verifyAndPruneArchitecture(
        rawDiagramBundle.architecture,
        bundle.readFiles,
        bundle.allTreePaths
      );
      const { diagrams, audit: fileDiagramAudit } = verifyAndPruneDiagrams(
        rawDiagramBundle.diagrams,
        bundle.readFiles,
        bundle.allTreePaths
      );
      const diagramAudit = mergeDiagramAudit(fileDiagramAudit, architecture);
      const glossary = verifyGlossary(rawGlossary, bundle.readFiles);
      const quiz = verifyQuiz(rawQuiz, bundle.readFiles);

      const filesRecord: AnalysisResult['files'] = {};
      for (const file of bundle.readFiles) {
        filesRecord[file.path] = { path: file.path, content: file.content, lineCount: file.lineCount };
      }

      const result: AnalysisResult = {
        repo: bundle.metadata,
        guide,
        architecture,
        diagrams,
        diagramAudit,
        glossary,
        quiz,
        explanationLevel,
        files: filesRecord,
        fileSummaries,
        allTreePaths: bundle.allTreePaths,
        budget: bundle.budget,
        citationAudit: audit,
        durationMs: Date.now() - startedAt,
        generatedAt: new Date().toISOString(),
        fromCache: false,
      };
      emit({ type: 'complete', data: result });
      return;
    }

    // Large custom selection (> 28k tokens): batched summarize then synthesize in parallel with diagrams
    fileSummaries = await summarizeRepoFiles(bundle.metadata, bundle.readFiles, (completed, total) => {
      emit({
        type: 'progress',
        step: 'reading',
        message: `Reading files (${completed} of ${total} summarized)...`,
        completed,
        total,
      });
    });

    emit({ type: 'progress', step: 'writing', message: 'Combining notes into your field guide...' });

    const [synth, rawDiagramBundle] = await Promise.all([
      synthesizeRepoGuide(bundle.metadata, bundle.readFiles, fileSummaries, bundle.allTreePaths, explanationLevel),
      diagramsPromise,
    ]);
    stopHeartbeat();

    emit({ type: 'progress', step: 'checking', message: 'Verifying every citation, component, and arrow...' });

    const { guide, audit } = verifyAndPruneGuide(
      synth.guide,
      bundle.readFiles,
      bundle.allTreePaths,
      Boolean(bundle.metadata.readmePath)
    );
    const architecture = verifyAndPruneArchitecture(
      rawDiagramBundle.architecture,
      bundle.readFiles,
      bundle.allTreePaths
    );
    const { diagrams, audit: fileDiagramAudit } = verifyAndPruneDiagrams(
      rawDiagramBundle.diagrams,
      bundle.readFiles,
      bundle.allTreePaths
    );
    const diagramAudit = mergeDiagramAudit(fileDiagramAudit, architecture);
    const glossary = verifyGlossary(synth.glossary, bundle.readFiles);
    const quiz = verifyQuiz(synth.quiz, bundle.readFiles);

    const filesRecord: AnalysisResult['files'] = {};
    for (const file of bundle.readFiles) {
      filesRecord[file.path] = { path: file.path, content: file.content, lineCount: file.lineCount };
    }

    const result: AnalysisResult = {
      repo: bundle.metadata,
      guide,
      architecture,
      diagrams,
      diagramAudit,
      glossary,
      quiz,
      explanationLevel,
      files: filesRecord,
      fileSummaries,
      allTreePaths: bundle.allTreePaths,
      budget: bundle.budget,
      citationAudit: audit,
      durationMs: Date.now() - startedAt,
      generatedAt: new Date().toISOString(),
      fromCache: false,
    };

    emit({ type: 'complete', data: result });
  } catch (err: unknown) {
    stopHeartbeat();
    if (err instanceof RepoFetchError) {
      emit({
        type: 'error',
        errorCode: err.code,
        error: err.message,
        resetAtIso: err.resetAtIso,
      });
    } else {
      console.error('Analyze pipeline error:', err instanceof Error ? err.message : String(err));
      const friendly = toFriendlyGeminiError(err);
      emit({
        type: 'error',
        errorCode: friendly.code,
        error: friendly.message,
      });
    }
  } finally {
    stopHeartbeat();
    if (!res.writableEnded) {
      res.end();
    }
  }
});

/**
 * Rewrite an existing guide for Beginner or Experienced readers using the EXACT same citations.
 */
app.post('/api/guide/level', async (req, res) => {
  try {
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName : '';
    const guide = req.body?.guide as RepoGuide | undefined;
    const targetLevel: ExplanationLevel =
      req.body?.targetLevel === 'experienced' ? 'experienced' : 'beginner';

    if (!repoName || !guide) {
      res.status(400).json({ error: 'Missing guide data to rewrite.' });
      return;
    }

    const rewritten = await rewriteGuideForLevel(repoName, guide, targetLevel);
    res.json({ guide: rewritten, explanationLevel: targetLevel });
  } catch (err: unknown) {
    console.error('Level rewrite error:', err instanceof Error ? err.message : String(err));
    const friendly = toFriendlyGeminiError(err);
    res.status(friendly.code === 'RATE_LIMITED' ? 429 : 502).json({ error: friendly.message });
  }
});

/**
 * Grounded Q&A endpoint.
 */
app.post('/api/ask', async (req, res) => {
  try {
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName.trim() : '';
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const files = req.body?.files as Record<string, { path: string; content: string; lineCount: number }> | undefined;
    const fileSummaries = Array.isArray(req.body?.fileSummaries)
      ? (req.body.fileSummaries as FileSummary[])
      : [];

    if (!question) {
      res.status(400).json({ error: 'Please type a question first.' });
      return;
    }
    if (!files || Object.keys(files).length === 0) {
      res.status(400).json({ error: 'No repository files are loaded yet.' });
      return;
    }

    const rawAnswer = await answerRepoQuestion(repoName || 'Repository', question.slice(0, 600), files, fileSummaries);
    const { verified, removedCount } = verifyAskCitations(rawAnswer.citations, files);

    if (rawAnswer.not_found || verified.length === 0) {
      res.json({
        answer: "I couldn't find this in the files I read.",
        not_found: true,
        citations: [],
        removedCount,
      });
      return;
    }

    res.json({
      answer: rawAnswer.answer,
      not_found: false,
      citations: verified,
      removedCount,
    });
  } catch (err: unknown) {
    console.error('Ask endpoint error:', err instanceof Error ? err.message : String(err));
    const friendly = toFriendlyGeminiError(err);
    res.status(friendly.code === 'RATE_LIMITED' ? 429 : 502).json({ error: friendly.message });
  }
});

/**
 * Evaluate a generated RepoGuide against known ground-truth facts for the Accuracy tab.
 */
app.post('/api/benchmark/evaluate', async (req, res) => {
  try {
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName : '';
    const guide = req.body?.guide as RepoGuide | undefined;
    const expectedFacts = Array.isArray(req.body?.expectedFacts)
      ? (req.body.expectedFacts as Array<{ fact: string; category: string }>)
      : [];

    if (!repoName || !guide || expectedFacts.length === 0) {
      res.status(400).json({ error: 'Missing repository guide or expected facts to evaluate.' });
      return;
    }

    const evaluation = await evaluateGuideAgainstFacts(repoName, guide, expectedFacts);
    res.json(evaluation);
  } catch (err: unknown) {
    console.error('Benchmark evaluate error:', err instanceof Error ? err.message : String(err));
    const friendly = toFriendlyGeminiError(err);
    res.status(friendly.code === 'RATE_LIMITED' ? 429 : 502).json({ error: friendly.message });
  }
});

/**
 * Feature 1: Explain a single line of code with verbatim quote verification.
 * Blank or punctuation-only lines short-circuit immediately without calling Gemini.
 */
app.post('/api/explain-line', async (req, res) => {
  try {
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName.trim() : '';
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
    const fileContent = typeof req.body?.fileContent === 'string' ? req.body.fileContent : '';
    const lineNumber = Number(req.body?.lineNumber);
    const explanationLevel: ExplanationLevel =
      req.body?.explanationLevel === 'experienced' ? 'experienced' : 'beginner';

    if (!filePath || !fileContent || !Number.isInteger(lineNumber) || lineNumber < 1) {
      res.status(400).json({ error: 'Invalid file or line number provided.' });
      return;
    }

    const lines = fileContent.split(/\r?\n/);
    if (lineNumber > lines.length) {
      res.status(400).json({ error: `Line ${lineNumber} exceeds ${filePath} length (${lines.length} lines).` });
      return;
    }

    const exactLine = lines[lineNumber - 1];
    // Short-circuit blank or punctuation-only lines without calling the model
    if (isBlankOrPunctuationLine(exactLine)) {
      res.json({
        status: 'empty',
        verified: false,
        lineNumber,
        quote: exactLine,
        explanation: '',
        message: 'Nothing to explain here',
      });
      return;
    }

    const raw = await explainSingleLine({
      repoName: repoName || 'Repository',
      filePath,
      fileContent,
      lineNumber,
      level: explanationLevel,
    });

    const verifiedResult = verifyLineExplanation(fileContent, lineNumber, raw);
    res.json(verifiedResult);
  } catch (err: unknown) {
    console.error('Explain line error:', err instanceof Error ? err.message : String(err));
    const friendly = toFriendlyGeminiError(err);
    res.status(friendly.code === 'RATE_LIMITED' ? 429 : 502).json({ error: friendly.message });
  }
});

/**
 * Feature 2: Generate 2 verified multiple-choice checkpoint questions and
 * prerequisite concepts for one learning-path step. Unsupported questions are
 * dropped by verifyCheckpointQuestions before returning.
 */
app.post('/api/learning-path/checkpoints', async (req, res) => {
  try {
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName.trim() : '';
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
    const fileContent = typeof req.body?.fileContent === 'string' ? req.body.fileContent : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const explanationLevel: ExplanationLevel =
      req.body?.explanationLevel === 'experienced' ? 'experienced' : 'beginner';

    if (!filePath || !fileContent.trim()) {
      res.status(400).json({ error: 'Missing file path or content for checkpoint generation.' });
      return;
    }

    const raw = await generateLearningCheckpoints({
      repoName: repoName || 'Repository',
      filePath,
      fileContent,
      reason,
      level: explanationLevel,
    });

    const verified = verifyCheckpointQuestions(raw.questions, filePath, fileContent);
    const conceptsFirst = Array.isArray(raw.concepts_first)
      ? raw.concepts_first
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];

    res.json({
      file_path: filePath,
      concepts_first: conceptsFirst,
      questions: verified.questions,
      removedCount: verified.removedCount,
      removedReasons: verified.removedReasons,
    });
  } catch (err: unknown) {
    console.error('Learning checkpoint error:', err instanceof Error ? err.message : String(err));
    const friendly = toFriendlyGeminiError(err);
    res.status(friendly.code === 'RATE_LIMITED' ? 429 : 502).json({ error: friendly.message });
  }
});

async function startServer(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Repo Atlas server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Repo Atlas server:', err);
  process.exit(1);
});
