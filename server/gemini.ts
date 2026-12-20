/**
 * Server-side Gemini API integration using the @google/genai Interactions API.
 *
 * Uses gemini-3.5-flash-lite with thinking_level: "minimal" for fast,
 * quota-friendly responses, with automatic failover to gemini-helium.
 * Keeps GEMINI_API_KEY strictly on the server.
 */

import { GoogleGenAI } from '@google/genai';
import type {
  AskResponse,
  BenchmarkFactResult,
  ExplanationLevel,
  FileSummary,
  GlossaryTerm,
  QuizQuestion,
  ReadFile,
  RepoGuide,
  RepoMetadata,
} from '../src/types.ts';
import type { RawArchitectureSpec, RawDiagramSpec } from './citations.ts';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-helium';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_NOT_CONFIGURED');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function addLineNumbers(content: string): string {
  const lines = content.split(/\r?\n/);
  return lines.map((line, i) => `${i + 1}: ${line}`).join('\n');
}

function isDailyRateLimitError(err: any): boolean {
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('per day') ||
    msg.includes('requests per day') ||
    msg.includes('quota exceeded')
  );
}

function isRateLimitError(err: any): boolean {
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('too_many_requests')
  );
}

async function callWithModelFallback<T>(
  fn: (model: string) => Promise<T>,
  attemptsPerModel = 2
): Promise<T> {
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: unknown;

  for (let m = 0; m < modelsToTry.length; m++) {
    const model = modelsToTry[m];
    for (let i = 0; i < attemptsPerModel; i++) {
      try {
        return await fn(model);
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || '');
        const status = Number(err?.status || err?.statusCode || 0);

        if (
          msg.includes('GEMINI_API_NOT_CONFIGURED') ||
          status === 400 ||
          status === 401 ||
          status === 403
        ) {
          throw err;
        }
        if (isDailyRateLimitError(err)) {
          break;
        }
        if (isRateLimitError(err)) {
          if (i < attemptsPerModel - 1) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          break;
        }
        if (status === 404) {
          break;
        }
        if (i < attemptsPerModel - 1) {
          await new Promise((r) => setTimeout(r, 700 * Math.pow(2, i)));
        }
      }
    }
  }

  throw lastError;
}

function safeParseJson<T>(raw: string | undefined, fallbackLabel: string): T {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new Error(`Empty response while generating ${fallbackLabel}`);
  }
  const cleaned = trimmed.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

function levelInstruction(level: ExplanationLevel): string {
  if (level === 'experienced') {
    return (
      'Audience: experienced software engineer who already knows standard programming concepts, HTTP, git, and package managers. ' +
      'Be crisp and direct: skip basic textbook definitions, focus on architectural trade-offs, module boundaries, contracts, and concrete behavior.'
    );
  }
  return (
    'Audience: first-year computer science student. ' +
    'Explain everything in warm, plain English, and define any technical jargon in the same sentence.'
  );
}

const FILE_SUMMARY_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    path: { type: 'string', description: 'Exact file path as provided.' },
    summary: { type: 'string', description: '1-2 plain-English sentences describing what this file does.' },
    role: { type: 'string', description: 'Short role label like README, Entry point, Configuration, Core logic, Utility, Test, or Documentation.' },
    keySymbols: {
      type: 'array',
      items: { type: 'string' },
      description: 'Important functions, classes, exports, or config keys visible in this file.',
    },
    notableRange: {
      type: 'object',
      properties: {
        line_start: { type: 'integer' },
        line_end: { type: 'integer' },
        note: { type: 'string' },
      },
      required: ['line_start', 'line_end', 'note'],
    },
  },
  required: ['path', 'summary', 'role', 'keySymbols', 'notableRange'],
};

const GUIDE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'object',
      properties: {
        what_it_does: { type: 'string', description: 'Exactly 3 clear sentences describing what the project does.' },
        who_its_for: { type: 'string' },
        main_languages: { type: 'array', items: { type: 'string' } },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              claim: { type: 'string' },
              file_path: { type: 'string' },
              line_start: { type: 'integer' },
              line_end: { type: 'integer' },
            },
            required: ['claim', 'file_path', 'line_start', 'line_end'],
          },
        },
      },
      required: ['what_it_does', 'who_its_for', 'main_languages', 'citations'],
    },
    setup_steps: {
      type: 'object',
      properties: {
        readme_status: { type: 'string', enum: ['present', 'missing', 'unclear'] },
        note: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              instruction: { type: 'string' },
              command: { type: 'string' },
              file_path: { type: 'string' },
              line_start: { type: 'integer' },
              line_end: { type: 'integer' },
            },
            required: ['instruction', 'command', 'file_path', 'line_start', 'line_end'],
          },
        },
      },
      required: ['readme_status', 'note', 'steps'],
    },
    project_map: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          kind: { type: 'string', enum: ['folder', 'file'] },
          description: { type: 'string' },
          file_path: { type: 'string' },
          line_start: { type: 'integer' },
          line_end: { type: 'integer' },
        },
        required: ['path', 'kind', 'description', 'file_path', 'line_start', 'line_end'],
      },
    },
    key_concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          explanation: { type: 'string' },
          file_path: { type: 'string' },
          line_start: { type: 'integer' },
          line_end: { type: 'integer' },
        },
        required: ['name', 'explanation', 'file_path', 'line_start', 'line_end'],
      },
    },
    reading_path: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          order: { type: 'integer' },
          file_path: { type: 'string' },
          reason: { type: 'string' },
          line_start: { type: 'integer' },
          line_end: { type: 'integer' },
        },
        required: ['order', 'file_path', 'reason', 'line_start', 'line_end'],
      },
    },
    citations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          claim: { type: 'string' },
          file_path: { type: 'string' },
          line_start: { type: 'integer' },
          line_end: { type: 'integer' },
        },
        required: ['claim', 'file_path', 'line_start', 'line_end'],
      },
    },
  },
  required: ['summary', 'setup_steps', 'project_map', 'key_concepts', 'reading_path', 'citations'],
};

const ARCHITECTURE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short system architecture title.' },
    description: { type: 'string', description: '1-sentence summary of how the layers work together.' },
    components: {
      type: 'array',
      description: '5 to 8 high-level components (fewer only for tiny repos with < 5 distinct files). Never list raw 1-file-per-box unless the repo only has a few files. Every file listed MUST be copied verbatim from EXACT FILES READ.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Human component name, e.g. "API server", "Frontend UI", "Data ingestion", "ML pipeline", "Configuration", "External services".' },
          description: { type: 'string', description: 'Concise one-line description of this component\'s job.' },
          layer: {
            type: 'string',
            enum: ['ui', 'api', 'processing', 'storage_external'],
            description: 'Top-to-bottom layer: ui (user interface/CLI), api (HTTP/routes/controllers), processing (core logic/ML/config/workers), storage_external (DB/cache/files/external API integrations).',
          },
          files: {
            type: 'array',
            items: { type: 'string' },
            description: 'Real file paths from EXACT FILES READ belonging to this component. Must contain at least 1 real file.',
          },
        },
        required: ['name', 'description', 'layer', 'files'],
      },
    },
    arrows: {
      type: 'array',
      description: 'Verified inter-component dependencies. Every arrow MUST reference two exact component names from components[], and cite a real import, call, route, request, or config read in a file from EXACT FILES READ.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Exact name of source component.' },
          to: { type: 'string', description: 'Exact name of target component.' },
          label: { type: 'string', description: 'Short connection type like "calls", "imports", "reads config", "sends data to", "renders", "persists to".' },
          detailLabel: { type: 'string', description: 'Detailed connection with exact symbol, endpoint, or config key.' },
          kind: { type: 'string', enum: ['import', 'call', 'route', 'request', 'data', 'config'] },
          evidence: { type: 'string', description: 'Exact short code substring (3–40 chars) copied literally from the cited lines proving this dependency.' },
          file_path: { type: 'string', description: 'Exact path from EXACT FILES READ.' },
          line_start: { type: 'integer' },
          line_end: { type: 'integer' },
        },
        required: ['from', 'to', 'label', 'detailLabel', 'kind', 'evidence', 'file_path', 'line_start', 'line_end'],
      },
    },
  },
  required: ['title', 'description', 'components', 'arrows'],
};

const DIAGRAMS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      view: { type: 'string', enum: ['modules', 'flow'] },
      area: { type: 'string', description: 'Area name like "Core", "API", or "CLI". Use distinct areas when splitting large projects.' },
      title: { type: 'string', description: 'Short human-readable diagram title.' },
      description: { type: 'string', description: '1-sentence explanation of what this diagram shows.' },
      arrows: {
        type: 'array',
        description: '4 to 10 verified directed arrows. Each arrow MUST cite a real file and line range where that import, call, route, or request literally appears.',
        items: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Source node name (short, clean label).' },
            to: { type: 'string', description: 'Target node name (short, clean label).' },
            label: { type: 'string', description: 'Short overview verb/relation (2-4 words).' },
            detailLabel: { type: 'string', description: 'Detailed relation including exact symbol, route, or argument name.' },
            kind: { type: 'string', enum: ['import', 'call', 'route', 'request', 'data'] },
            evidence: { type: 'string', description: 'Exact short code substring or identifier copied literally from the cited lines proving this arrow.' },
            file_path: { type: 'string', description: 'Exact path from FILES READ.' },
            line_start: { type: 'integer' },
            line_end: { type: 'integer' },
          },
          required: ['from', 'to', 'label', 'detailLabel', 'kind', 'evidence', 'file_path', 'line_start', 'line_end'],
        },
      },
    },
    required: ['view', 'area', 'title', 'description', 'arrows'],
  },
};

const GLOSSARY_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      term: { type: 'string' },
      definition: { type: 'string', description: 'Crisp one-sentence beginner-friendly definition.' },
      usedIn: {
        type: 'array',
        items: { type: 'string' },
        description: 'Guide section names where this term appears, e.g. "At a glance", "Key concepts", "Diagrams", "Reading path".',
      },
      file_path: { type: 'string' },
      line_start: { type: 'integer' },
      line_end: { type: 'integer' },
    },
    required: ['term', 'definition', 'usedIn', 'file_path', 'line_start', 'line_end'],
  },
};

const QUIZ_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' }, description: 'Exactly 4 distinct multiple-choice options.' },
      correctIndex: { type: 'integer', description: 'Zero-based index (0..3) of the correct option.' },
      explanation: { type: 'string', description: '1-2 sentence explanation referencing the code.' },
      file_path: { type: 'string' },
      line_start: { type: 'integer' },
      line_end: { type: 'integer' },
    },
    required: ['question', 'options', 'correctIndex', 'explanation', 'file_path', 'line_start', 'line_end'],
  },
};

/**
 * Fast single-call pipeline returning file summaries, structured guide,
 * glossary, and 5-question quiz in one request.
 */
export async function analyzeRepoInOneCall(
  repo: RepoMetadata,
  readFiles: ReadFile[],
  allTreePaths: string[],
  level: ExplanationLevel = 'beginner'
): Promise<{
  fileSummaries: FileSummary[];
  guide: RepoGuide;
  glossary: GlossaryTerm[];
  quiz: QuizQuestion[];
}> {
  const ai = getClient();

  const fileManifest = readFiles
    .map((f) => `- ${f.path} (exact line count: ${f.lineCount}, rank: ${f.rankReason})`)
    .join('\n');

  const topFolders = Array.from(
    new Set(allTreePaths.filter((p) => p.includes('/')).map((p) => p.split('/')[0]))
  ).slice(0, 20);

  const filesText = readFiles
    .map(
      (f) =>
        `=== FILE: ${f.path} (exact line count: ${f.lineCount}, imported by ${f.importedByCount} other files) ===\n${addLineNumbers(f.content)}`
    )
    .join('\n\n');

  const combinedSchema = {
    type: 'object',
    properties: {
      file_summaries: { type: 'array', items: FILE_SUMMARY_ITEM_SCHEMA },
      guide: GUIDE_SCHEMA,
      glossary: GLOSSARY_SCHEMA,
      quiz: QUIZ_SCHEMA,
    },
    required: ['file_summaries', 'guide', 'glossary', 'quiz'],
  };

  const prompt = `Repository: ${repo.fullName}
Description from GitHub metadata: ${repo.description || '(none)'}
Primary language from GitHub metadata: ${repo.primaryLanguage || '(not specified)'}
README present at root: ${repo.readmePath ? `yes (${repo.readmePath})` : 'NO'}

EXACT LIST OF FILES READ (only cite paths from this list, and never exceed each file's exact line count):
${fileManifest}

TOP-LEVEL FOLDERS IN REPO TREE:
${topFolders.length > 0 ? topFolders.join(', ') : '(all files at root level)'}

NUMBERED SOURCE FILES:
${filesText}

Return JSON containing:
1) file_summaries: one concise summary object for every file listed above, with valid notableRange line numbers.
2) guide:
   - summary.what_it_does: exactly 3 clear sentences.
   - summary.citations: 2 to 4 concrete citations backing the summary.
   - setup_steps: summarize install/run/test commands shown in README or manifest files. If missing or unclear, set readme_status accordingly.
   - project_map: include important folders (kind: "folder") and every key read file (kind: "file") with a one-line description.
   - key_concepts: 3 to 6 core ideas/patterns this project relies on, each with an exact verified citation.
   - reading_path: 5 to 8 ordered files to read first (or as many as exist if fewer than 5 files were read).
   - citations: 4 to 8 key factual claims backed by exact file_path, line_start, and line_end.
3) glossary: 5 to 9 technical terms actually used in the guide, each with a crisp one-sentence definition, usedIn sections, and a verified file/line citation.
4) quiz: exactly 5 multiple-choice questions (4 options each) testing understanding of this specific repository, each with a verified file/line citation.`;

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas. ${levelInstruction(level)} ` +
        'STRICT RULES: ' +
        '1) Only state facts you can directly see in the numbered files provided. ' +
        '2) Every claim MUST cite an exact file_path from the FILES READ list and integer line numbers within 1 to that file\'s exact line count. ' +
        '3) Say "not found in the files I read" rather than guessing. ' +
        '4) Keep descriptions accurate and free of hype.',
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: combinedSchema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  const parsed = safeParseJson<{
    file_summaries: FileSummary[];
    guide: RepoGuide;
    glossary: GlossaryTerm[];
    quiz: QuizQuestion[];
  }>(interaction.output_text, 'repository guide');

  return {
    fileSummaries: Array.isArray(parsed.file_summaries) ? parsed.file_summaries : [],
    guide: parsed.guide,
    glossary: Array.isArray(parsed.glossary) ? parsed.glossary : [],
    quiz: Array.isArray(parsed.quiz) ? parsed.quiz : [],
  };
}

/**
 * Generates:
 * 1) A component-based, layered Architecture diagram (5–8 components grouped into
 *    ui -> api -> processing -> storage_external, each backed by real read files)
 * 2) File-level Modules diagram + step-by-step Flow diagram
 *
 * Every arrow MUST include an exact short code evidence snippet copied from cited lines.
 */
export async function generateDiagramsForRepo(
  repo: RepoMetadata,
  readFiles: ReadFile[],
  level: ExplanationLevel = 'beginner'
): Promise<{ architecture: RawArchitectureSpec | null; diagrams: RawDiagramSpec[] }> {
  const ai = getClient();

  const fileManifest = readFiles
    .map((f) => `- ${f.path} (${f.lineCount} lines)`)
    .join('\n');

  // Keep prompt compact and exact with numbered source lines
  const filesText = readFiles
    .map((f) => {
      const capped = f.content.split(/\r?\n/).slice(0, 220);
      return `=== FILE: ${f.path} (total lines: ${f.lineCount}) ===\n${capped.map((line, i) => `${i + 1}: ${line}`).join('\n')}`;
    })
    .join('\n\n');

  const splitHint =
    readFiles.length >= 12
      ? 'For "diagrams", split Modules into 2 smaller area diagrams if helpful (each capped at 8-12 nodes).'
      : 'For "diagrams", return 1 "modules" diagram (file-to-file imports/calls) and 1 "flow" diagram (step-by-step main action).';

  const combinedSchema = {
    type: 'object',
    properties: {
      architecture: ARCHITECTURE_SCHEMA,
      diagrams: DIAGRAMS_SCHEMA,
    },
    required: ['architecture', 'diagrams'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas designing strictly code-verified architecture and module diagrams. ${levelInstruction(level)} ` +
        'CRITICAL ARCHITECTURE RULES: ' +
        '1) In "architecture", group the repository files into 5 to 8 logical COMPONENTS (never individual file boxes unless the repo has fewer than 5 files), such as "Frontend UI", "API server", "Data ingestion", "ML pipeline", "Configuration", "Database / Storage", "External services", "Tests & tooling", or "Documentation". ' +
        '2) Assign each component a layer from top to bottom: "ui" (user interface), "api" (HTTP/routes/controllers), "processing" (core logic/ML/config/workers/tests), or "storage_external" (storage, persistence, or files calling external APIs/services). ' +
        '3) Every component MUST list at least 1 real file path copied verbatim from EXACT FILES READ. Assign as many of the read files as sensibly belong to each component. ' +
        '4) Every arrow (in BOTH "architecture" and "diagrams") MUST be backed by a literal import, function call, route handler, request, or config read visible in the provided numbered source files. ' +
        '5) Copy a short literal substring (3–40 chars) from the cited lines into "evidence" so our automated verifier confirms the edge exists. ' +
        '6) Never invent databases, queues, or external services not directly imported or called in the files.',
      input:
        `Repository: ${repo.fullName}\n` +
        `${splitHint}\n\n` +
        `EXACT FILES READ:\n${fileManifest}\n\n` +
        `NUMBERED SOURCE CODE:\n${filesText}\n\n` +
        `Generate:\n` +
        `- architecture: 5–8 high-level components grouped by layer (ui, api, processing, storage_external), each with name, one-line description, layer, and real files[], plus verified arrows between component names labeled with connection type ("calls", "reads config", "sends data to", "imports", "renders", etc.).\n` +
        `- diagrams: view "modules" (file-to-file imports and calls) and view "flow" (step-by-step path when a user performs the main action).`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: combinedSchema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  const parsed = safeParseJson<{
    architecture?: RawArchitectureSpec;
    diagrams?: RawDiagramSpec[];
  }>(interaction.output_text, 'architecture and diagrams');

  return {
    architecture: parsed.architecture ?? null,
    diagrams: Array.isArray(parsed.diagrams) ? parsed.diagrams : [],
  };
}

/**
 * Stage 1 (large repos): Batch-summarize selected files.
 */
export async function summarizeRepoFiles(
  repo: RepoMetadata,
  readFiles: ReadFile[],
  onBatchProgress?: (completedFiles: number, totalFiles: number) => void
): Promise<FileSummary[]> {
  const ai = getClient();

  const batches: ReadFile[][] = [];
  let currentBatch: ReadFile[] = [];
  let currentTokens = 0;

  for (const file of readFiles) {
    if (
      currentBatch.length > 0 &&
      (currentBatch.length >= 16 || currentTokens + file.estimatedTokens > 14_000)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentTokens = 0;
    }
    currentBatch.push(file);
    currentTokens += file.estimatedTokens;
  }
  if (currentBatch.length > 0) batches.push(currentBatch);

  const summarySchema = {
    type: 'array',
    items: FILE_SUMMARY_ITEM_SCHEMA,
  };

  const results: FileSummary[] = [];
  let completed = 0;

  for (const batch of batches) {
    const promptParts = batch.map(
      (f) =>
        `=== FILE: ${f.path} (exact line count: ${f.lineCount}, imported by ${f.importedByCount} other files) ===\n${addLineNumbers(f.content)}`
    );

    const interaction = await callWithModelFallback((model) =>
      ai.interactions.create({
        model,
        store: false,
        system_instruction:
          'You are Repo Atlas summarizing repository files strictly from visible lines. ' +
          'Ensure notableRange line numbers fall within 1 to each file\'s exact line count.',
        input: `Repository: ${repo.fullName}\n\nSummarize every file below:\n\n${promptParts.join('\n\n')}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: summarySchema,
        },
        generation_config: { thinking_level: 'minimal' },
      })
    );

    const parsed = safeParseJson<FileSummary[]>(interaction.output_text, 'file summaries');
    for (const item of parsed) results.push(item);
    completed += batch.length;
    onBatchProgress?.(Math.min(completed, readFiles.length), readFiles.length);
  }

  return results;
}

/**
 * Stage 2 (large repos): Combine file summaries into guide + glossary + quiz.
 */
export async function synthesizeRepoGuide(
  repo: RepoMetadata,
  readFiles: ReadFile[],
  summaries: FileSummary[],
  allTreePaths: string[],
  level: ExplanationLevel = 'beginner'
): Promise<{ guide: RepoGuide; glossary: GlossaryTerm[]; quiz: QuizQuestion[] }> {
  const ai = getClient();

  const fileManifest = readFiles
    .map((f) => `- ${f.path} (${f.lineCount} lines, rank note: ${f.rankReason})`)
    .join('\n');

  const keyDirectFiles = readFiles
    .slice(0, 4)
    .map((f) => {
      const capped = f.content.split(/\r?\n/).slice(0, 180);
      return `=== DIRECT EXCERPT: ${f.path} (total lines: ${f.lineCount}) ===\n${capped.map((line, idx) => `${idx + 1}: ${line}`).join('\n')}`;
    })
    .join('\n\n');

  const topFolders = Array.from(
    new Set(allTreePaths.filter((p) => p.includes('/')).map((p) => p.split('/')[0]))
  ).slice(0, 20);

  const schema = {
    type: 'object',
    properties: {
      guide: GUIDE_SCHEMA,
      glossary: GLOSSARY_SCHEMA,
      quiz: QUIZ_SCHEMA,
    },
    required: ['guide', 'glossary', 'quiz'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas. ${levelInstruction(level)} ` +
        'Only state facts visible in the files and summaries provided, cite exact file_path and integer line bounds, and say "not found in the files I read" rather than guessing.',
      input:
        `Repository: ${repo.fullName}\n` +
        `README present: ${repo.readmePath ? `yes (${repo.readmePath})` : 'NO'}\n\n` +
        `EXACT FILES READ:\n${fileManifest}\n\n` +
        `TOP-LEVEL FOLDERS: ${topFolders.join(', ') || '(root only)'}\n\n` +
        `FILE SUMMARIES:\n${JSON.stringify(summaries, null, 2)}\n\n` +
        `DIRECT EXCERPTS:\n${keyDirectFiles}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  return safeParseJson<{ guide: RepoGuide; glossary: GlossaryTerm[]; quiz: QuizQuestion[] }>(
    interaction.output_text,
    'repository guide'
  );
}

/**
 * Rewrite an existing guide for "beginner" or "experienced" readers while
 * strictly preserving the exact same citations (file_path, line_start, line_end).
 */
export async function rewriteGuideForLevel(
  repoName: string,
  currentGuide: RepoGuide,
  targetLevel: ExplanationLevel
): Promise<RepoGuide> {
  const ai = getClient();

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas rewriting an existing repository guide for a new reading level. ${levelInstruction(targetLevel)} ` +
        'CRITICAL: Keep EVERY file_path, line_start, line_end, command, main_languages, and citation array item EXACTLY IDENTICAL to the input JSON. ' +
        'Only rewrite the prose descriptions (what_it_does, who_its_for, note, instruction, description, explanation, reason, claim) to match the requested reading level.',
      input: `Repository: ${repoName}\nTarget reading level: ${targetLevel}\n\nRewrite this guide JSON:\n${JSON.stringify(currentGuide, null, 2)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GUIDE_SCHEMA,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  const rewritten = safeParseJson<RepoGuide>(interaction.output_text, 'rewritten guide');

  // Lock citations structurally to the original verified guide so zero drift can occur
  return {
    summary: {
      what_it_does: rewritten.summary?.what_it_does || currentGuide.summary.what_it_does,
      who_its_for: rewritten.summary?.who_its_for || currentGuide.summary.who_its_for,
      main_languages: currentGuide.summary.main_languages,
      citations: currentGuide.summary.citations,
    },
    setup_steps: {
      readme_status: currentGuide.setup_steps.readme_status,
      note: rewritten.setup_steps?.note ?? currentGuide.setup_steps.note,
      steps: currentGuide.setup_steps.steps.map((orig, idx) => ({
        ...orig,
        instruction: rewritten.setup_steps?.steps?.[idx]?.instruction || orig.instruction,
      })),
    },
    project_map: currentGuide.project_map.map((orig, idx) => ({
      ...orig,
      description: rewritten.project_map?.[idx]?.description || orig.description,
    })),
    key_concepts: currentGuide.key_concepts.map((orig, idx) => ({
      ...orig,
      explanation: rewritten.key_concepts?.[idx]?.explanation || orig.explanation,
    })),
    reading_path: currentGuide.reading_path.map((orig, idx) => ({
      ...orig,
      reason: rewritten.reading_path?.[idx]?.reason || orig.reason,
    })),
    citations: currentGuide.citations,
  };
}

/**
 * Grounded Q&A endpoint.
 */
export async function answerRepoQuestion(
  repoName: string,
  question: string,
  files: Record<string, { path: string; content: string; lineCount: number }>,
  fileSummaries: FileSummary[]
): Promise<AskResponse> {
  const ai = getClient();

  const stopWords = new Set([
    'what', 'where', 'which', 'how', 'does', 'this', 'that', 'with', 'from', 'have',
    'about', 'into', 'when', 'repo', 'project', 'code', 'file', 'files', 'work', 'used',
    'the', 'and', 'for', 'are', 'is', 'in', 'to', 'of', 'a', 'an',
  ]);
  const terms = question
    .toLowerCase()
    .replace(/[^a-z0-9_./-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const entries = Object.values(files);
  const scored = entries.map((f) => {
    const lowerPath = f.path.toLowerCase();
    const lowerContent = f.content.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (lowerPath.includes(term)) score += 6;
      score += Math.min(8, lowerContent.split(term).length - 1);
    }
    if (/^readme/i.test(f.path)) score += 2;
    return { file: f, score };
  });

  scored.sort((a, b) => b.score - a.score || a.file.lineCount - b.file.lineCount);
  const selected = scored.slice(0, 6).map((s) => s.file);

  const numberedContext = selected
    .map((f) => {
      const lines = f.content.split(/\r?\n/).slice(0, 260);
      return `=== FILE: ${f.path} (exact line count: ${f.lineCount}) ===\n${lines.map((line, idx) => `${idx + 1}: ${line}`).join('\n')}`;
    })
    .join('\n\n');

  const manifest = entries.map((f) => `- ${f.path} (${f.lineCount} lines)`).join('\n');

  const askSchema = {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      not_found: { type: 'boolean' },
      citations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            file_path: { type: 'string' },
            line_start: { type: 'integer' },
            line_end: { type: 'integer' },
            note: { type: 'string' },
          },
          required: ['file_path', 'line_start', 'line_end', 'note'],
        },
      },
    },
    required: ['answer', 'not_found', 'citations'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        'You are Repo Atlas answering a student\'s question about a GitHub repository. ' +
        'ONLY use facts visible in the numbered source excerpts below. ' +
        'Every factual claim must cite an exact file_path and valid line_start..line_end. ' +
        'If the answer is not in the provided files, set not_found to true, return an empty citations array, and say exactly: "I couldn\'t find this in the files I read."',
      input:
        `Repository: ${repoName}\nStudent question: ${question}\n\n` +
        `Files read:\n${manifest}\n\n` +
        `Summaries:\n${JSON.stringify(fileSummaries.map((s) => ({ path: s.path, summary: s.summary })), null, 2)}\n\n` +
        `Relevant source files:\n${numberedContext}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: askSchema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  const parsed = safeParseJson<{ answer: string; not_found: boolean; citations: AskResponse['citations'] }>(
    interaction.output_text,
    'question answer'
  );

  return {
    answer: parsed.answer || "I couldn't find this in the files I read.",
    not_found: Boolean(parsed.not_found),
    citations: Array.isArray(parsed.citations) ? parsed.citations : [],
    removedCount: 0,
  };
}

/**
 * Evaluate a generated RepoGuide against known ground-truth facts for the Accuracy tab.
 */
export async function evaluateGuideAgainstFacts(
  repoName: string,
  guide: RepoGuide,
  expectedFacts: Array<{ fact: string; category: string }>
): Promise<{
  factResults: BenchmarkFactResult[];
  precisionNote: string;
  supportedClaimsCount: number;
  totalEvaluatedClaims: number;
}> {
  const ai = getClient();

  const schema = {
    type: 'object',
    properties: {
      factResults: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            fact: { type: 'string' },
            category: { type: 'string' },
            found: { type: 'boolean' },
            guideClaim: { type: 'string' },
            evidencePath: { type: 'string' },
          },
          required: ['fact', 'category', 'found', 'guideClaim', 'evidencePath'],
        },
      },
      supportedClaimsCount: { type: 'integer' },
      totalEvaluatedClaims: { type: 'integer' },
      precisionNote: { type: 'string' },
    },
    required: ['factResults', 'supportedClaimsCount', 'totalEvaluatedClaims', 'precisionNote'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        'You are grading a repository guide fairly and strictly against a list of known true facts. ' +
        'Mark found=true ONLY if the guide clearly states that fact (even if phrased differently). ' +
        'Quote or summarize what the guide actually said in guideClaim. Never fabricate support.',
      input:
        `Repository: ${repoName}\n\n` +
        `Expected ground-truth facts:\n${JSON.stringify(expectedFacts, null, 2)}\n\n` +
        `Generated RepoGuide:\n${JSON.stringify(guide, null, 2)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  return safeParseJson(interaction.output_text, 'benchmark evaluation');
}

/**
 * Feature 1: Explain a single line of code in plain English within the context
 * of its enclosing function. Returns exact line number, verbatim quote, optional
 * enclosing function label, and explanation for strict server-side verification.
 */
export async function explainSingleLine(params: {
  repoName: string;
  filePath: string;
  fileContent: string;
  lineNumber: number;
  level: ExplanationLevel;
}): Promise<{
  line_number: number;
  quote: string;
  function_context: string;
  explanation: string;
}> {
  const ai = getClient();
  const lines = params.fileContent.split(/\r?\n/);
  const targetIdx = params.lineNumber - 1;
  const exactLine = lines[targetIdx] ?? '';

  // Send a focused surrounding context window (up to 28 lines above, 16 below)
  const startIdx = Math.max(0, targetIdx - 28);
  const endIdx = Math.min(lines.length, targetIdx + 17);
  const numberedWindow = lines
    .slice(startIdx, endIdx)
    .map((line, offset) => {
      const ln = startIdx + offset + 1;
      const marker = ln === params.lineNumber ? '>>> ' : '    ';
      return `${marker}${ln}: ${line}`;
    })
    .join('\n');

  // Scan upwards briefly for the nearest function/class/method header to give the model clear scope
  let nearestHeader = '';
  for (let i = targetIdx; i >= Math.max(0, targetIdx - 120); i--) {
    const candidate = lines[i]?.trim() ?? '';
    if (
      /^(export\s+)?(default\s+)?(async\s+)?(function|class|interface|type|const\s+\w+\s*=|def\s+|func\s+|fn\s+|public\s+|private\s+|app\.(get|post|put|delete)|router\.)/.test(
        candidate
      )
    ) {
      nearestHeader = `Line ${i + 1}: ${candidate.slice(0, 140)}`;
      break;
    }
  }

  const schema = {
    type: 'object',
    properties: {
      line_number: {
        type: 'integer',
        description: `Exact integer line number being explained (${params.lineNumber}).`,
      },
      quote: {
        type: 'string',
        description: 'Copy the EXACT text of the target line verbatim (no line number prefix, no edits).',
      },
      function_context: {
        type: 'string',
        description: 'Short label for the enclosing function, component, route, or top-level block (e.g. "handleSubmit", "module top level", "UserCard").',
      },
      explanation: {
        type: 'string',
        description: '2-3 clear plain-English sentences explaining what this specific line does and why it matters inside its function.',
      },
    },
    required: ['line_number', 'quote', 'function_context', 'explanation'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas explaining a single line of code. ${levelInstruction(params.level)} ` +
        'STRICT RULES: ' +
        `1) Set line_number to exactly ${params.lineNumber}. ` +
        '2) Copy the target line EXACTLY verbatim into quote (without the ">>>" or line number prefix). ' +
        '3) Explain what this line accomplishes inside its enclosing function using only what is visible in the context. ' +
        '4) Keep it crisp, accurate, and easy for a student to follow.',
      input:
        `Repository: ${params.repoName}\n` +
        `File: ${params.filePath}\n` +
        `Target line number: ${params.lineNumber}\n` +
        `Target line exact text: ${exactLine}\n` +
        (nearestHeader ? `Nearest enclosing header: ${nearestHeader}\n` : '') +
        `\nCode context (target line marked with >>>):\n${numberedWindow}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  return safeParseJson(interaction.output_text, 'line explanation');
}

/**
 * Feature 2: Generate "concepts to understand first" and 2 multiple-choice
 * checkpoint questions strictly grounded in a single reading-path file.
 * Each question includes a verbatim `evidence` quote checked on the server.
 */
export async function generateLearningCheckpoints(params: {
  repoName: string;
  filePath: string;
  fileContent: string;
  reason?: string;
  level: ExplanationLevel;
}): Promise<{
  concepts_first: string[];
  questions: Array<{
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    evidence: string;
    file_path: string;
    line_start: number;
    line_end: number;
  }>;
}> {
  const ai = getClient();
  const lines = params.fileContent.split(/\r?\n/);
  // Keep prompt compact and precise while preserving real 1-based line numbers
  const maxLines = Math.min(lines.length, 320);
  const numberedSource = lines
    .slice(0, maxLines)
    .map((line, idx) => `${idx + 1}: ${line}`)
    .join('\n');

  const schema = {
    type: 'object',
    properties: {
      concepts_first: {
        type: 'array',
        description: '2 to 4 short prerequisite ideas a student should understand before reading this file.',
        items: { type: 'string' },
      },
      questions: {
        type: 'array',
        description: 'Exactly 2 multiple-choice comprehension questions answered directly by the numbered lines in this file.',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            options: {
              type: 'array',
              items: { type: 'string' },
              description: 'Exactly 4 distinct short answer options.',
            },
            correctIndex: {
              type: 'integer',
              description: '0-based index (0, 1, 2, or 3) of the single correct option.',
            },
            explanation: {
              type: 'string',
              description: '1-2 clear plain-English sentences explaining why the answer is right, mentioning the exact symbol or behavior shown in the cited lines.',
            },
            evidence: {
              type: 'string',
              description: 'A short exact verbatim substring (at least 6 characters) copied directly from inside line_start..line_end that proves the answer.',
            },
            file_path: {
              type: 'string',
              description: `Must be exactly "${params.filePath}".`,
            },
            line_start: { type: 'integer' },
            line_end: { type: 'integer' },
          },
          required: [
            'question',
            'options',
            'correctIndex',
            'explanation',
            'evidence',
            'file_path',
            'line_start',
            'line_end',
          ],
        },
      },
    },
    required: ['concepts_first', 'questions'],
  };

  const interaction = await callWithModelFallback((model) =>
    ai.interactions.create({
      model,
      store: false,
      system_instruction:
        `You are Repo Atlas creating a learning-path checkpoint for one source file. ${levelInstruction(params.level)} ` +
        'STRICT RULES: ' +
        '1) Return 2 to 4 short concepts_first phrases (plain English, no filler). ' +
        '2) Return EXACTLY 2 multiple-choice questions that test real understanding of this file. ' +
        '3) Every question must have 4 distinct options and exactly 1 correctIndex (0..3). ' +
        `4) Set file_path to exactly "${params.filePath}" and choose valid integer line_start..line_end inside 1..${maxLines}. ` +
        '5) Copy a short EXACT verbatim code/text quote from inside line_start..line_end into evidence. Never invent lines or code.',
      input:
        `Repository: ${params.repoName}\n` +
        `File: ${params.filePath} (showing lines 1–${maxLines} of ${lines.length})\n` +
        (params.reason ? `Why this file is next in the reading path: ${params.reason}\n` : '') +
        `\nNumbered file content:\n${numberedSource}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      generation_config: { thinking_level: 'minimal' },
    })
  );

  return safeParseJson(interaction.output_text, 'learning path checkpoints');
}


