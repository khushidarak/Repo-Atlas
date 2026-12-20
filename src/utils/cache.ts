/**
 * Client-side localStorage cache keyed by repository full name, commit SHA,
 * optional subfolder, and explanation level.
 *
 * Includes graceful quota eviction so large repositories never break saving.
 */

import type { AnalysisResult, ExplanationLevel } from '../types';

const CACHE_PREFIX = 'repo-atlas-guide-cache-v4:';
const INDEX_KEY = 'repo-atlas-guide-cache-index-v4';
const MAX_CACHED_REPOS = 8;

interface CacheIndexEntry {
  key: string;
  savedAt: string;
}

export function buildGuideCacheKey(
  fullName: string,
  commitSha: string,
  subfolder?: string,
  level: ExplanationLevel = 'beginner'
): string {
  const folderPart = subfolder ? `:${subfolder.replace(/\/+$/, '')}` : '';
  return `${fullName.toLowerCase()}@${commitSha || 'head'}${folderPart}:${level}`;
}

export function loadCachedGuide(cacheKey: string): AnalysisResult | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalysisResult;
    return { ...parsed, fromCache: true };
  } catch {
    return null;
  }
}

export function saveCachedGuide(cacheKey: string, result: AnalysisResult): void {
  const payload = JSON.stringify({ ...result, fromCache: false });

  try {
    window.localStorage.setItem(CACHE_PREFIX + cacheKey, payload);
  } catch {
    // Evict oldest cached entries and retry once on quota pressure
    const index = readIndex();
    while (index.length > 0) {
      const oldest = index.shift();
      if (oldest) {
        try {
          window.localStorage.removeItem(CACHE_PREFIX + oldest.key);
        } catch {
          // Ignore removal error
        }
      }
      try {
        window.localStorage.setItem(CACHE_PREFIX + cacheKey, payload);
        writeIndex([...index, { key: cacheKey, savedAt: new Date().toISOString() }]);
        return;
      } catch {
        // Keep evicting until it fits
      }
    }
    return;
  }

  const existing = readIndex().filter((item) => item.key !== cacheKey);
  existing.push({ key: cacheKey, savedAt: new Date().toISOString() });
  while (existing.length > MAX_CACHED_REPOS) {
    const dropped = existing.shift();
    if (dropped) {
      try {
        window.localStorage.removeItem(CACHE_PREFIX + dropped.key);
      } catch {
        // Ignore
      }
    }
  }
  writeIndex(existing);
}

export function removeCachedGuide(cacheKey: string): void {
  try {
    window.localStorage.removeItem(CACHE_PREFIX + cacheKey);
    const remaining = readIndex().filter((item) => item.key !== cacheKey);
    writeIndex(remaining);
  } catch {
    // Ignore
  }
}

function readIndex(): CacheIndexEntry[] {
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIndex(entries: CacheIndexEntry[]): void {
  try {
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Ignore
  }
}

/* -------------------------------------------------------------------------- */
/*  Feature 1: Line explanation cache (repo + commit SHA + file + line)       */
/* -------------------------------------------------------------------------- */

const LINE_CACHE_PREFIX = 'repo-atlas-line-explain-v1:';
const LINE_CACHE_INDEX_KEY = 'repo-atlas-line-explain-index-v1';
const MAX_CACHED_LINES = 200;

export function buildLineExplainCacheKey(
  fullName: string,
  commitSha: string,
  filePath: string,
  lineNumber: number
): string {
  return `${fullName.toLowerCase()}@${commitSha || 'head'}:${filePath}:L${lineNumber}`;
}

export function loadCachedLineExplanation(
  fullName: string,
  commitSha: string,
  filePath: string,
  lineNumber: number
): import('../types').LineExplanationResult | null {
  try {
    const key = buildLineExplainCacheKey(fullName, commitSha, filePath, lineNumber);
    const raw = window.localStorage.getItem(LINE_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as import('../types').LineExplanationResult;
    return { ...parsed, fromCache: true };
  } catch {
    return null;
  }
}

export function saveCachedLineExplanation(
  fullName: string,
  commitSha: string,
  filePath: string,
  lineNumber: number,
  result: import('../types').LineExplanationResult
): void {
  const key = buildLineExplainCacheKey(fullName, commitSha, filePath, lineNumber);
  const payload = JSON.stringify({ ...result, fromCache: false });

  try {
    window.localStorage.setItem(LINE_CACHE_PREFIX + key, payload);
    const rawIdx = window.localStorage.getItem(LINE_CACHE_INDEX_KEY);
    const index: string[] = rawIdx ? JSON.parse(rawIdx) : [];
    const next = [...index.filter((k) => k !== key), key];
    while (next.length > MAX_CACHED_LINES) {
      const oldest = next.shift();
      if (oldest) {
        try {
          window.localStorage.removeItem(LINE_CACHE_PREFIX + oldest);
        } catch {
          // Ignore
        }
      }
    }
    window.localStorage.setItem(LINE_CACHE_INDEX_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/* -------------------------------------------------------------------------- */
/*  Feature 2: Learning path progress (keyed by repo + commit SHA)            */
/* -------------------------------------------------------------------------- */

const LEARNING_PROGRESS_PREFIX = 'repo-atlas-learning-progress-v1:';

export interface StoredLearningProgress {
  /** Cached verified checkpoints per step file_path so reloads stay instant. */
  checkpoints: Record<string, import('../types').LearningStepCheckpoints>;
  /** Tracks which question IDs have been answered correctly per step file_path. */
  solvedQuestionIds: Record<string, string[]>;
  /** Index of the step currently unlocked (0-based, highest unlocked step). */
  unlockedStepCount: number;
  /** Optional last selected option per question ID for immediate feedback. */
  lastSelected?: Record<string, number>;
}

export function buildLearningProgressKey(fullName: string, commitSha: string): string {
  return `${LEARNING_PROGRESS_PREFIX}${fullName.toLowerCase()}@${commitSha || 'head'}`;
}

export function loadLearningProgress(fullName: string, commitSha: string): StoredLearningProgress {
  const fallback: StoredLearningProgress = {
    checkpoints: {},
    solvedQuestionIds: {},
    unlockedStepCount: 1,
    lastSelected: {},
  };
  try {
    const raw = window.localStorage.getItem(buildLearningProgressKey(fullName, commitSha));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredLearningProgress>;
    return {
      checkpoints: parsed.checkpoints && typeof parsed.checkpoints === 'object' ? parsed.checkpoints : {},
      solvedQuestionIds:
        parsed.solvedQuestionIds && typeof parsed.solvedQuestionIds === 'object' ? parsed.solvedQuestionIds : {},
      unlockedStepCount:
        typeof parsed.unlockedStepCount === 'number' && parsed.unlockedStepCount >= 1
          ? parsed.unlockedStepCount
          : 1,
      lastSelected: parsed.lastSelected && typeof parsed.lastSelected === 'object' ? parsed.lastSelected : {},
    };
  } catch {
    return fallback;
  }
}

export function saveLearningProgress(
  fullName: string,
  commitSha: string,
  progress: StoredLearningProgress
): void {
  try {
    window.localStorage.setItem(
      buildLearningProgressKey(fullName, commitSha),
      JSON.stringify(progress)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLearningProgress(fullName: string, commitSha: string): void {
  try {
    window.localStorage.removeItem(buildLearningProgressKey(fullName, commitSha));
  } catch {
    // Ignore
  }
}

/* -------------------------------------------------------------------------- */
/*  Accuracy stats tracking for Feature 1 & Feature 2 per repository          */
/* -------------------------------------------------------------------------- */

const FEATURE_STATS_KEY = 'repo-atlas-feature-stats-v1';

export function loadAllFeatureStats(): Record<string, import('../types').RepoFeatureStats> {
  try {
    const raw = window.localStorage.getItem(FEATURE_STATS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, import('../types').RepoFeatureStats>;
  } catch {
    return {};
  }
}

export function saveAllFeatureStats(stats: Record<string, import('../types').RepoFeatureStats>): void {
  try {
    window.localStorage.setItem(FEATURE_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore
  }
}

export function clearAllFeatureStats(): void {
  try {
    window.localStorage.removeItem(FEATURE_STATS_KEY);
  } catch {
    // Ignore
  }
}

