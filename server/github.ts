/**
 * GitHub REST API reader, file filter, encoding checker, importance ranker,
 * single-folder scoping for very large repos, and token-budget selector.
 *
 * Runs strictly on the server so any optional GITHUB_TOKEN never touches the browser.
 * Never retries GitHub rate-limit responses in a loop; surfaces the exact reset timestamp.
 */

import type {
  BudgetReport,
  CandidateFileMeta,
  FileEntry,
  ReadFile,
  RepoMetadata,
  SelectionPreview,
} from '../src/types.ts';

const MAX_FILE_SIZE_BYTES = 65_000;
const MAX_TREE_CANDIDATES_TO_SCAN = 48;
const VERY_LARGE_BLOB_THRESHOLD = 250;
const VERY_LARGE_SIZE_KB_THRESHOLD = 15_000;
export const DEFAULT_TOKEN_BUDGET = 26_000;

const IGNORED_DIRECTORIES = [
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.git',
  '.github',
  '.vscode',
  '.idea',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.venv',
  'venv',
  'env',
  'vendor',
  'target',
  'coverage',
  '.turbo',
  'bower_components',
  'pods',
  'bin',
  'obj',
];

const LOCK_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'pipfile.lock',
  'gemfile.lock',
  'composer.lock',
  'go.sum',
  'uv.lock',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.tiff', '.avif',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.tar', '.gz', '.bz2', '.7z', '.rar', '.jar', '.war',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.wav', '.ogg', '.flac', '.mp4', '.mov', '.avi', '.webm', '.mkv',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.a', '.pyc', '.pyo', '.class',
  '.wasm', '.sqlite', '.db', '.parquet', '.feather', '.pickle', '.pkl', '.pt', '.pth',
  '.map', '.min.js', '.min.css', '.snap', '.ds_store',
]);

const CONFIG_FILENAMES = new Set([
  'package.json',
  'pyproject.toml',
  'setup.py',
  'setup.cfg',
  'requirements.txt',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'gemfile',
  'makefile',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'tsconfig.json',
  'vite.config.ts',
  'vite.config.js',
  'next.config.js',
  'next.config.mjs',
  'next.config.ts',
  'angular.json',
  'webpack.config.js',
  'rollup.config.js',
  'eslint.config.js',
  '.env.example',
]);

const ENTRY_POINT_BASES = new Set([
  'main',
  'index',
  'app',
  'server',
  'cli',
  '__init__',
  '__main__',
  'manage',
  'wsgi',
  'asgi',
  'routes',
  'router',
  'entry',
  'mod',
  'lib',
  'core',
]);

export type RepoFetchErrorCode =
  | 'INVALID_URL'
  | 'NOT_FOUND_OR_PRIVATE'
  | 'EMPTY_REPO'
  | 'GITHUB_RATE_LIMITED'
  | 'NETWORK_ERROR';

export class RepoFetchError extends Error {
  code: RepoFetchErrorCode;
  status: number;
  resetAtIso?: string;

  constructor(code: RepoFetchErrorCode, message: string, status = 400, resetAtIso?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.resetAtIso = resetAtIso;
  }
}

/**
 * Safely parse a user-supplied GitHub repository link.
 * Only extracts validated owner and repo slugs; never fetches arbitrary URLs.
 */
export function parseGitHubRepoUrl(input: string): { owner: string; repo: string } {
  const trimmed = (input ?? '').trim();
  if (!trimmed) {
    throw new RepoFetchError('INVALID_URL', 'Please enter a public GitHub repository URL like github.com/owner/repo.');
  }

  let candidate = trimmed;
  if (/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+(\.git)?\/?$/.test(candidate)) {
    candidate = `https://github.com/${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new RepoFetchError('INVALID_URL', 'That does not look like a valid GitHub link. Try the format github.com/owner/repo.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'github.com' && hostname !== 'www.github.com') {
    throw new RepoFetchError('INVALID_URL', 'Only public github.com repositories are supported right now.');
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new RepoFetchError('INVALID_URL', 'Please include both the owner and repository name (for example github.com/developit/mitt).');
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  const slugPattern = /^[a-zA-Z0-9._-]{1,100}$/;
  if (!slugPattern.test(owner) || !slugPattern.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw new RepoFetchError('INVALID_URL', 'That repository owner or name contains unsupported characters.');
  }

  return { owner, repo };
}

function getGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Repo-Atlas-Field-Guide',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop()?.toLowerCase() ?? '';
  if (base.endsWith('.min.js')) return '.min.js';
  if (base.endsWith('.min.css')) return '.min.css';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx === -1 ? '' : base.slice(dotIdx);
}

function isReadme(filePath: string): boolean {
  const parts = filePath.split('/');
  const base = parts[parts.length - 1].toLowerCase();
  return parts.length === 1 && /^readme(\.[a-z0-9]+)?$/.test(base);
}

function isNestedReadme(filePath: string): boolean {
  const base = (filePath.split('/').pop() ?? '').toLowerCase();
  return /^readme(\.[a-z0-9]+)?$/.test(base);
}

/**
 * Determine whether a tree blob should be skipped and explain why in plain English.
 */
export function getSkipReason(filePath: string, size: number): string | null {
  const segments = filePath.split('/');
  const base = segments[segments.length - 1].toLowerCase();

  for (let i = 0; i < segments.length - 1; i++) {
    const dir = segments[i].toLowerCase();
    if (IGNORED_DIRECTORIES.includes(dir)) {
      return `Inside generated or dependency folder (${segments[i]}/)`;
    }
  }

  if (LOCK_FILES.has(base)) {
    return 'Lock file (auto-generated dependency snapshot)';
  }

  if (
    base === 'license' ||
    base === 'license.md' ||
    base === 'license.txt' ||
    base === 'changelog.md' ||
    base === 'contributing.md' ||
    base === 'code_of_conduct.md'
  ) {
    return 'Standard boilerplate file';
  }

  if (base.endsWith('.d.ts') && size > 15_000) {
    return 'Too large (generated type declarations)';
  }

  const ext = getExtension(filePath);
  if (BINARY_EXTENSIONS.has(ext)) {
    return `Binary or media asset (${ext || 'asset'})`;
  }

  if (size > MAX_FILE_SIZE_BYTES) {
    return `Too large (${Math.round(size / 1024)} KB > ${Math.round(MAX_FILE_SIZE_BYTES / 1024)} KB limit)`;
  }

  if (size === 0) {
    return 'Empty file (0 bytes)';
  }

  return null;
}

function baseRankFile(filePath: string): { score: number; reason: string } {
  const lower = filePath.toLowerCase();
  const segments = filePath.split('/');
  const depth = segments.length - 1;
  const base = segments[segments.length - 1].toLowerCase();
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;

  if (isReadme(filePath)) {
    return { score: 1000, reason: 'Project README (overview & setup)' };
  }
  if (CONFIG_FILENAMES.has(base)) {
    return { score: 650 - depth * 40, reason: 'Configuration or manifest file' };
  }
  if (ENTRY_POINT_BASES.has(stem) && depth <= 2) {
    return { score: 520 - depth * 45, reason: 'Likely entry point' };
  }
  if (isNestedReadme(filePath)) {
    return { score: 340 - depth * 20, reason: 'Subfolder README documentation' };
  }

  const isTest =
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.includes('/__tests__/') ||
    lower.startsWith('test/') ||
    lower.startsWith('tests/') ||
    /(\.test\.|\.spec\.|_test\.|^test_)/.test(base);

  if (isTest) {
    return { score: Math.max(40, 140 - depth * 15), reason: 'Test file' };
  }

  const isSourceDir = /^(src|lib|app|pkg|cmd|internal|core|server|client|api|components|pages|routes)\//i.test(filePath);
  if (isSourceDir) {
    return { score: Math.max(120, 360 - depth * 25), reason: 'Core source file' };
  }

  const ext = getExtension(filePath);
  const isCodeExt = [
    '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java',
    '.rb', '.php', '.c', '.h', '.cpp', '.cs', '.swift', '.kt', '.vue', '.svelte', '.sh',
  ].includes(ext);
  if (isCodeExt) {
    return { score: Math.max(100, 300 - depth * 25), reason: 'Source file' };
  }

  if (ext === '.md' || ext === '.rst' || ext === '.txt') {
    return { score: Math.max(70, 190 - depth * 25), reason: 'Documentation note' };
  }

  return { score: Math.max(30, 120 - depth * 20), reason: 'Supporting file' };
}

function extractImportSpecifiers(content: string): string[] {
  const specs: string[] = [];
  const jsImportRegex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = jsImportRegex.exec(content)) !== null) {
    const val = match[1] || match[2];
    if (val) specs.push(val);
  }
  const pyImportRegex = /^\s*(?:from\s+(\.{0,2}[a-zA-Z0-9_.]+)\s+import|import\s+([a-zA-Z0-9_.]+))/gm;
  while ((match = pyImportRegex.exec(content)) !== null) {
    const val = match[1] || match[2];
    if (val) specs.push(val);
  }
  const goImportRegex = /"([a-zA-Z0-9_./-]+\/[a-zA-Z0-9_.-]+)"/g;
  while ((match = goImportRegex.exec(content)) !== null) {
    if (match[1]) specs.push(match[1]);
  }
  return specs;
}

function normalizePosixPath(baseDir: string, relativePath: string): string {
  const joined = (baseDir ? `${baseDir}/` : '') + relativePath;
  const parts = joined.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function computeImportCounts(files: ReadFile[]): Map<string, number> {
  const counts = new Map<string, number>();
  const pathSet = new Set(files.map((f) => f.path));

  const byWithoutExt = new Map<string, string>();
  for (const f of files) {
    const noExt = f.path.replace(/\.[^/.]+$/, '');
    byWithoutExt.set(noExt, f.path);
    if (/\/index\.[^/.]+$/.test(f.path)) {
      byWithoutExt.set(f.path.replace(/\/index\.[^/.]+$/, ''), f.path);
    }
  }

  for (const file of files) {
    const lastSlash = file.path.lastIndexOf('/');
    const baseDir = lastSlash === -1 ? '' : file.path.slice(0, lastSlash);
    const specs = extractImportSpecifiers(file.content);
    const seenTargets = new Set<string>();

    for (const rawSpec of specs) {
      let target: string | undefined;

      if (rawSpec.startsWith('.')) {
        const normalized = normalizePosixPath(baseDir, rawSpec);
        const cleaned =
          rawSpec.startsWith('./') || rawSpec.startsWith('../')
            ? normalized
            : normalizePosixPath(baseDir, rawSpec.replace(/^\./, '').replace(/\./g, '/'));

        target =
          (pathSet.has(normalized) ? normalized : undefined) ||
          byWithoutExt.get(normalized) ||
          (pathSet.has(cleaned) ? cleaned : undefined) ||
          byWithoutExt.get(cleaned);
      } else {
        const slashed = rawSpec.replace(/\./g, '/');
        if (pathSet.has(rawSpec)) target = rawSpec;
        else if (byWithoutExt.has(rawSpec)) target = byWithoutExt.get(rawSpec);
        else if (byWithoutExt.has(slashed)) target = byWithoutExt.get(slashed);
        else {
          for (const candidatePath of pathSet) {
            if (
              candidatePath.endsWith(`/${rawSpec}`) ||
              candidatePath.replace(/\.[^/.]+$/, '').endsWith(`/${slashed}`)
            ) {
              target = candidatePath;
              break;
            }
          }
        }
      }

      if (target && target !== file.path && !seenTargets.has(target)) {
        seenTargets.add(target);
        counts.set(target, (counts.get(target) ?? 0) + 1);
      }
    }
  }

  return counts;
}

function formatRateLimitResetMessage(resetAtIso?: string): string {
  if (!resetAtIso) {
    return 'GitHub temporarily paused public requests from this server. Please wait before trying again.';
  }
  const resetDate = new Date(resetAtIso);
  const diffMin = Math.max(1, Math.ceil((resetDate.getTime() - Date.now()) / 60_000));
  const timeStr = resetDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return `GitHub's public request limit has been reached. It resets around ${timeStr} (in about ${diffMin} min). Repo Atlas will not retry automatically.`;
}

async function fetchJson(url: string): Promise<{ status: number; data: any }> {
  const response = await fetch(url, { headers: getGitHubHeaders() });

  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    const resetHeader = response.headers.get('x-ratelimit-reset');
    if (remaining === '0' || response.status === 429) {
      const resetAtIso =
        resetHeader && /^\d+$/.test(resetHeader)
          ? new Date(Number(resetHeader) * 1000).toISOString()
          : undefined;
      throw new RepoFetchError(
        'GITHUB_RATE_LIMITED',
        formatRateLimitResetMessage(resetAtIso),
        429,
        resetAtIso
      );
    }
  }

  if (response.status === 404) {
    throw new RepoFetchError(
      'NOT_FOUND_OR_PRIVATE',
      'We could not find that repository. It may be private, renamed, or misspelled.',
      404
    );
  }
  if (!response.ok) {
    throw new RepoFetchError(
      'NETWORK_ERROR',
      'Could not reach GitHub right now. Please try again in a moment.',
      502
    );
  }
  return { status: response.status, data: await response.json() };
}

/**
 * Fetch a single file strictly decoding UTF-8 so unusual encodings are detected,
 * skipped, and reported clearly instead of corrupting prompts or line numbers.
 */
async function fetchFileContentSafe(
  owner: string,
  repo: string,
  branch: string,
  filePath: string
): Promise<{ ok: true; content: string } | { ok: false; reason: string }> {
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;
  try {
    const response = await fetch(rawUrl, {
      headers: { 'User-Agent': 'Repo-Atlas-Field-Guide' },
    });
    if (!response.ok) {
      return { ok: false, reason: 'Could not download file contents' };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    // Reject obvious binary files containing NUL bytes
    const sampleLen = Math.min(bytes.length, 8192);
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0) {
        return { ok: false, reason: 'Binary or null-byte file content' };
      }
    }
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const text = decoder.decode(bytes);
      return { ok: true, content: text };
    } catch {
      return { ok: false, reason: 'Unusual or non-UTF-8 encoding (skipped safely)' };
    }
  } catch {
    return { ok: false, reason: 'Network error while reading file' };
  }
}

function sanitizeSubfolder(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, '').replace(/\.\./g, '');
  return cleaned || undefined;
}

export interface FetchedRepoBundle {
  metadata: RepoMetadata;
  allTreePaths: string[];
  availableFolders: string[];
  readFiles: ReadFile[];
  allDownloaded: ReadFile[];
  skippedFiles: FileEntry[];
  budget: BudgetReport;
}

/**
 * Fetches repo metadata, latest commit SHA, and file tree, filters out noise and
 * unusual encodings, ranks files (including import centrality), and optionally
 * applies a single-folder scope or explicit user file selection.
 */
export async function fetchAndSelectRepoFiles(
  rawUrl: string,
  onProgress?: (step: 'fetching' | 'selecting', message: string) => void,
  options?: { subfolder?: string; selectedPaths?: string[] }
): Promise<FetchedRepoBundle> {
  const { owner, repo } = parseGitHubRepoUrl(rawUrl);
  const subfolder = sanitizeSubfolder(options?.subfolder);
  const explicitSelection =
    Array.isArray(options?.selectedPaths) && options.selectedPaths.length > 0
      ? new Set(options.selectedPaths.map((p) => p.trim().replace(/^\/+/, '')))
      : null;

  onProgress?.('fetching', `Looking up ${owner}/${repo} on GitHub...`);
  const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const { data: repoData } = await fetchJson(repoApiUrl);

  const requestedFullName = `${owner}/${repo}`;
  const returnedFullName = String(repoData?.full_name || '').trim();
  if (returnedFullName && returnedFullName.toLowerCase() !== requestedFullName.toLowerCase()) {
    throw new RepoFetchError(
      'NOT_FOUND_OR_PRIVATE',
      `GitHub redirected "${requestedFullName}" to "${returnedFullName}". Repo Atlas only analyzes the exact owner and repository name you entered and never substitutes another repository.`,
      404
    );
  }

  const defaultBranch: string = repoData.default_branch || 'main';
  if (repoData.size === 0) {
    throw new RepoFetchError(
      'EMPTY_REPO',
      `${owner}/${repo} appears to be empty—there are no files to read yet.`,
      422
    );
  }

  onProgress?.('fetching', `Reading file tree from "${defaultBranch}"...`);
  const treeApiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`;

  let treeData: any;
  try {
    const res = await fetchJson(treeApiUrl);
    treeData = res.data;
  } catch (err) {
    if (err instanceof RepoFetchError && err.code === 'NOT_FOUND_OR_PRIVATE') {
      throw new RepoFetchError(
        'EMPTY_REPO',
        `${owner}/${repo} does not have any committed files on its default branch yet.`,
        422
      );
    }
    throw err;
  }

  // Fetch latest commit SHA (gracefully fallback to tree SHA if ref lookup fails)
  let latestCommitSha: string = typeof treeData?.sha === 'string' ? treeData.sha : defaultBranch;
  try {
    const refRes = await fetchJson(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(defaultBranch)}`
    );
    const commitSha = refRes.data?.object?.sha;
    if (typeof commitSha === 'string' && commitSha.length >= 7) {
      latestCommitSha = commitSha;
    }
  } catch (err) {
    // Do not swallow GitHub rate-limit errors—propagate them honestly
    if (err instanceof RepoFetchError && err.code === 'GITHUB_RATE_LIMITED') {
      throw err;
    }
  }

  const rawTree: Array<{ path: string; type: string; size?: number }> = Array.isArray(treeData?.tree)
    ? treeData.tree
    : [];

  const allBlobs = rawTree.filter((item) => item.type === 'blob');
  if (allBlobs.length === 0) {
    throw new RepoFetchError(
      'EMPTY_REPO',
      `${owner}/${repo} has no readable files on the "${defaultBranch}" branch.`,
      422
    );
  }

  // Collect useful top-level folders so users can scope very large repositories
  const folderCounts = new Map<string, number>();
  for (const blob of allBlobs) {
    if (!blob.path.includes('/')) continue;
    const top = blob.path.split('/')[0];
    if (IGNORED_DIRECTORIES.includes(top.toLowerCase())) continue;
    folderCounts.set(top, (folderCounts.get(top) ?? 0) + 1);
  }
  const availableFolders = Array.from(folderCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20)
    .map(([name]) => name);

  const isVeryLarge =
    allBlobs.length > VERY_LARGE_BLOB_THRESHOLD ||
    (typeof repoData.size === 'number' && repoData.size > VERY_LARGE_SIZE_KB_THRESHOLD);

  const scopedBlobs = subfolder
    ? allBlobs.filter(
        (b) => b.path.startsWith(`${subfolder}/`) || isReadme(b.path) || CONFIG_FILENAMES.has(b.path.toLowerCase())
      )
    : allBlobs;

  const allTreePaths = rawTree.map((item) => item.path);

  onProgress?.(
    'selecting',
    subfolder
      ? `Filtering ${scopedBlobs.length} files inside ${subfolder}/...`
      : `Filtering ${scopedBlobs.length} files and ranking the most important ones...`
  );

  const skippedFiles: FileEntry[] = [];
  const candidates: Array<{ path: string; size: number; baseScore: number; baseReason: string }> = [];
  let readmePath: string | null = null;

  for (const blob of scopedBlobs) {
    const size = typeof blob.size === 'number' ? blob.size : 0;
    const isExplicitlyChosen = explicitSelection?.has(blob.path) ?? false;

    if (!isExplicitlyChosen) {
      const skipReason = getSkipReason(blob.path, size);
      if (skipReason) {
        skippedFiles.push({ path: blob.path, size, reason: skipReason });
        continue;
      }
    }
    if (isReadme(blob.path) && !readmePath) {
      readmePath = blob.path;
    }
    const { score, reason } = baseRankFile(blob.path);
    candidates.push({ path: blob.path, size, baseScore: score, baseReason: reason });
  }

  candidates.sort((a, b) => {
    const aChosen = explicitSelection?.has(a.path) ? 1 : 0;
    const bChosen = explicitSelection?.has(b.path) ? 1 : 0;
    if (aChosen !== bChosen) return bChosen - aChosen;
    return b.baseScore - a.baseScore || a.size - b.size;
  });

  const scanCap = explicitSelection ? Math.max(MAX_TREE_CANDIDATES_TO_SCAN, explicitSelection.size) : MAX_TREE_CANDIDATES_TO_SCAN;
  const toDownload = candidates.slice(0, scanCap);
  const deferredBeforeDownload = candidates.slice(scanCap);

  const downloaded: ReadFile[] = [];
  const BATCH_SIZE = 8;
  for (let i = 0; i < toDownload.length; i += BATCH_SIZE) {
    const batch = toDownload.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (item) => {
        const res = await fetchFileContentSafe(owner, repo, defaultBranch, item.path);
        if (!res.ok) {
          skippedFiles.push({ path: item.path, size: item.size, reason: res.reason });
          return null;
        }
        const lineCount = res.content.split(/\r?\n/).length;
        return {
          path: item.path,
          content: res.content,
          lineCount,
          sizeBytes: item.size,
          estimatedTokens: estimateTokens(res.content),
          rankScore: item.baseScore,
          rankReason: item.baseReason,
          importedByCount: 0,
        } satisfies ReadFile;
      })
    );
    for (const r of results) {
      if (r) downloaded.push(r);
    }
  }

  if (downloaded.length === 0) {
    throw new RepoFetchError(
      'EMPTY_REPO',
      `We found ${scopedBlobs.length} items, but none were readable UTF-8 source files under the size limit.`,
      422
    );
  }

  // Import-centrality boost
  const importCounts = computeImportCounts(downloaded);
  for (const file of downloaded) {
    const importedBy = importCounts.get(file.path) ?? 0;
    file.importedByCount = importedBy;
    if (importedBy > 0) {
      file.rankScore += Math.min(280, importedBy * 65);
      file.rankReason = `${file.rankReason} · imported by ${importedBy} ${importedBy === 1 ? 'file' : 'files'}`;
    }
  }

  downloaded.sort((a, b) => b.rankScore - a.rankScore || a.estimatedTokens - b.estimatedTokens);

  const readFiles: ReadFile[] = [];
  const leftOutFiles: Array<{ path: string; size: number; rankReason: string; reason: string }> = [];
  let tokensUsed = 0;

  if (explicitSelection) {
    for (const file of downloaded) {
      if (explicitSelection.has(file.path)) {
        readFiles.push(file);
        tokensUsed += file.estimatedTokens;
      } else {
        leftOutFiles.push({
          path: file.path,
          size: file.sizeBytes,
          rankReason: file.rankReason,
          reason: 'Unselected by user before generating guide',
        });
      }
    }
    if (readFiles.length === 0) {
      throw new RepoFetchError('EMPTY_REPO', 'Please select at least one file to generate the guide.', 400);
    }
  } else {
    for (const file of downloaded) {
      if (readFiles.length > 0 && tokensUsed + file.estimatedTokens > DEFAULT_TOKEN_BUDGET) {
        leftOutFiles.push({
          path: file.path,
          size: file.sizeBytes,
          rankReason: file.rankReason,
          reason: `Over token budget (${DEFAULT_TOKEN_BUDGET.toLocaleString()} tokens)`,
        });
        continue;
      }
      readFiles.push(file);
      tokensUsed += file.estimatedTokens;
    }
  }

  for (const item of deferredBeforeDownload) {
    leftOutFiles.push({
      path: item.path,
      size: item.size,
      rankReason: item.baseReason,
      reason: `Low rank (outside top ${MAX_TREE_CANDIDATES_TO_SCAN} prioritized files)`,
    });
  }

  const metadata: RepoMetadata = {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    htmlUrl: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    description: repoData.description || null,
    defaultBranch,
    latestCommitSha,
    primaryLanguage: repoData.language || null,
    stars: typeof repoData.stargazers_count === 'number' ? repoData.stargazers_count : 0,
    forks: typeof repoData.forks_count === 'number' ? repoData.forks_count : 0,
    sizeKb: typeof repoData.size === 'number' ? repoData.size : 0,
    isEmpty: false,
    isVeryLarge,
    selectedSubfolder: subfolder,
    readmePath,
    fetchedAt: new Date().toISOString(),
  };

  const budget: BudgetReport = {
    tokenBudget: DEFAULT_TOKEN_BUDGET,
    tokensUsed,
    totalTreeEntries: allBlobs.length,
    readCount: readFiles.length,
    skippedCount: skippedFiles.length,
    leftOutCount: leftOutFiles.length,
    skippedFiles,
    leftOutFiles,
    readFilesMeta: readFiles.map((f) => ({
      path: f.path,
      lineCount: f.lineCount,
      estimatedTokens: f.estimatedTokens,
      rankScore: f.rankScore,
      rankReason: f.rankReason,
      importedByCount: f.importedByCount,
    })),
  };

  return {
    metadata,
    allTreePaths,
    availableFolders,
    readFiles,
    allDownloaded: downloaded,
    skippedFiles,
    budget,
  };
}

/**
 * Builds the pre-generation Transparent File Selection preview so students can
 * see every read/skipped/left-out file, toggle files on or off, and pick a folder
 * for very large repositories.
 */
export async function prepareRepoSelection(
  rawUrl: string,
  subfolder?: string
): Promise<SelectionPreview> {
  const bundle = await fetchAndSelectRepoFiles(rawUrl, undefined, { subfolder });
  const readSet = new Set(bundle.readFiles.map((f) => f.path));

  const leftOutReasonMap = new Map<string, string>();
  for (const item of bundle.budget.leftOutFiles) {
    leftOutReasonMap.set(item.path, item.reason);
  }

  const candidates: CandidateFileMeta[] = bundle.allDownloaded.map((file) => {
    const isRead = readSet.has(file.path);
    return {
      path: file.path,
      size: file.sizeBytes,
      lineCount: file.lineCount,
      estimatedTokens: file.estimatedTokens,
      rankScore: file.rankScore,
      rankReason: file.rankReason,
      importedByCount: file.importedByCount,
      selectedByDefault: isRead,
      bucket: isRead ? 'read' : 'leftout',
      bucketReason: isRead ? file.rankReason : leftOutReasonMap.get(file.path) || 'Over token budget',
    };
  });

  return {
    repo: bundle.metadata,
    tokenBudget: bundle.budget.tokenBudget,
    tokensSelected: bundle.budget.tokensUsed,
    totalTreeEntries: bundle.budget.totalTreeEntries,
    availableFolders: bundle.availableFolders,
    candidates,
    skippedFiles: bundle.skippedFiles,
  };
}
