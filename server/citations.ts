/**
 * Citation & Diagram verification pass for Repo Atlas.
 *
 * 1) verifyAndPruneGuide: validates every file path & line range across guide sections.
 * 2) verifyAndPruneDiagrams: validates EVERY diagram arrow against real imports,
 *    function calls, routes, or requests visible in the cited file lines, strips
 *    unverifiable arrows, caps nodes to 8–12 per diagram, and compiles safe Mermaid code.
 * 3) verifyGlossary & verifyQuiz: validates every glossary term and quiz question citation.
 */

import type {
  ArchitectureArrow,
  ArchitectureComponent,
  ArchitectureDiagram,
  ArchitectureLayer,
  AskCitation,
  CheckpointQuestion,
  CitationAudit,
  DiagramArrow,
  DiagramAudit,
  DiagramItem,
  DiagramViewType,
  GlossaryTerm,
  LineExplanationResult,
  QuizQuestion,
  ReadFile,
  RemovedArchitectureItem,
  RemovedCitationRecord,
  RemovedDiagramArrow,
  RepoGuide,
} from '../src/types.ts';
import { getAccurateLayerLabel, normalizeComponentLayer } from '../src/utils/architectureLayers.ts';

function normalizePath(p: string): string {
  return (p ?? '').trim().replace(/^\.\/+/, '').replace(/^\/+/, '').replace(/\/+$/, '');
}

function findReadFile(rawPath: string, fileLookup: Map<string, ReadFile>): ReadFile | undefined {
  const cleanPath = normalizePath(rawPath);
  if (!cleanPath) return undefined;
  const direct = fileLookup.get(cleanPath);
  if (direct) return direct;
  const lower = cleanPath.toLowerCase();
  for (const [key, val] of fileLookup.entries()) {
    if (key.toLowerCase() === lower) return val;
  }
  return undefined;
}

export interface VerificationResult {
  guide: RepoGuide;
  audit: CitationAudit;
}

function checkCitationBounds(
  rawPath: string,
  rawStart: unknown,
  rawEnd: unknown,
  fileLookup: Map<string, ReadFile>,
  allPathsSet: Set<string>,
  allowFolderOnly: boolean
): { ok: true; path: string; line_start: number; line_end: number } | { ok: false; reason: string; cleanPath: string } {
  const cleanPath = normalizePath(rawPath);
  if (!cleanPath) {
    return { ok: false, cleanPath, reason: 'Missing file path in citation' };
  }

  const file = findReadFile(cleanPath, fileLookup);

  if (allowFolderOnly && !file) {
    const prefix = `${cleanPath}/`;
    const folderExists = Array.from(allPathsSet).some((p) => p === cleanPath || p.startsWith(prefix));
    if (folderExists) {
      return { ok: true, path: cleanPath, line_start: 1, line_end: 1 };
    }
  }

  if (!file) {
    return {
      ok: false,
      cleanPath,
      reason: `File "${cleanPath}" was not in the set of files read`,
    };
  }

  const start = Number(rawStart);
  const end = Number(rawEnd);

  if (!Number.isInteger(start) || !Number.isInteger(end)) {
    return {
      ok: false,
      cleanPath: file.path,
      reason: `Line range (${String(rawStart)}–${String(rawEnd)}) is not valid whole numbers`,
    };
  }

  if (start < 1 || end < start) {
    return {
      ok: false,
      cleanPath: file.path,
      reason: `Line range ${start}–${end} is inverted or below line 1`,
    };
  }

  if (end > file.lineCount) {
    return {
      ok: false,
      cleanPath: file.path,
      reason: `Line range ${start}–${end} exceeds "${file.path}" length (${file.lineCount} lines)`,
    };
  }

  return { ok: true, path: file.path, line_start: start, line_end: end };
}

/**
 * Validate every citation across all guide sections.
 */
export function verifyAndPruneGuide(
  rawGuide: RepoGuide,
  readFiles: ReadFile[],
  allTreePaths: string[],
  hasReadme: boolean
): VerificationResult {
  const fileLookup = new Map<string, ReadFile>();
  for (const f of readFiles) {
    fileLookup.set(normalizePath(f.path), f);
  }
  const allPathsSet = new Set(allTreePaths.map(normalizePath));

  const removedItems: RemovedCitationRecord[] = [];
  let totalClaims = 0;
  let verifiedCount = 0;

  const summaryCitations: RepoGuide['summary']['citations'] = [];
  for (const item of rawGuide.summary?.citations ?? []) {
    totalClaims += 1;
    const check = checkCitationBounds(item.file_path, item.line_start, item.line_end, fileLookup, allPathsSet, false);
    if (check.ok) {
      verifiedCount += 1;
      summaryCitations.push({
        claim: item.claim || 'Project overview claim',
        file_path: check.path,
        line_start: check.line_start,
        line_end: check.line_end,
      });
    } else {
      removedItems.push({
        section: 'At a glance',
        claim: item.claim || 'Project overview claim',
        file_path: check.cleanPath,
        line_start: Number(item.line_start) || 0,
        line_end: Number(item.line_end) || 0,
        reason: check.reason,
      });
    }
  }

  const setupSteps: RepoGuide['setup_steps']['steps'] = [];
  for (const step of rawGuide.setup_steps?.steps ?? []) {
    totalClaims += 1;
    const check = checkCitationBounds(step.file_path, step.line_start, step.line_end, fileLookup, allPathsSet, false);
    if (check.ok) {
      verifiedCount += 1;
      setupSteps.push({
        instruction: step.instruction,
        command: step.command || '',
        file_path: check.path,
        line_start: check.line_start,
        line_end: check.line_end,
      });
    } else {
      removedItems.push({
        section: 'How to run it',
        claim: step.instruction || step.command || 'Setup instruction',
        file_path: check.cleanPath,
        line_start: Number(step.line_start) || 0,
        line_end: Number(step.line_end) || 0,
        reason: check.reason,
      });
    }
  }

  const projectMap: RepoGuide['project_map'] = [];
  for (const node of rawGuide.project_map ?? []) {
    const cleanNodePath = normalizePath(node.path);
    const kind = node.kind === 'folder' ? 'folder' : 'file';
    totalClaims += 1;

    if (kind === 'folder') {
      const folderCheck = checkCitationBounds(cleanNodePath, 1, 1, fileLookup, allPathsSet, true);
      if (folderCheck.ok) {
        const backingCheck = checkCitationBounds(node.file_path || cleanNodePath, node.line_start || 1, node.line_end || 1, fileLookup, allPathsSet, true);
        verifiedCount += 1;
        projectMap.push({
          path: cleanNodePath,
          kind: 'folder',
          description: node.description,
          file_path: backingCheck.ok ? backingCheck.path : cleanNodePath,
          line_start: backingCheck.ok ? backingCheck.line_start : 1,
          line_end: backingCheck.ok ? backingCheck.line_end : 1,
        });
      } else {
        removedItems.push({
          section: 'Project map',
          claim: `${cleanNodePath}: ${node.description}`,
          file_path: cleanNodePath,
          line_start: 1,
          line_end: 1,
          reason: `Folder "${cleanNodePath}" was not found in the repository tree`,
        });
      }
    } else {
      const check = checkCitationBounds(node.file_path || cleanNodePath, node.line_start, node.line_end, fileLookup, allPathsSet, false);
      if (check.ok) {
        verifiedCount += 1;
        projectMap.push({
          path: check.path,
          kind: 'file',
          description: node.description,
          file_path: check.path,
          line_start: check.line_start,
          line_end: check.line_end,
        });
      } else {
        removedItems.push({
          section: 'Project map',
          claim: `${cleanNodePath}: ${node.description}`,
          file_path: check.cleanPath,
          line_start: Number(node.line_start) || 0,
          line_end: Number(node.line_end) || 0,
          reason: check.reason,
        });
      }
    }
  }

  const keyConcepts: RepoGuide['key_concepts'] = [];
  for (const concept of rawGuide.key_concepts ?? []) {
    totalClaims += 1;
    const check = checkCitationBounds(concept.file_path, concept.line_start, concept.line_end, fileLookup, allPathsSet, false);
    if (check.ok) {
      verifiedCount += 1;
      keyConcepts.push({
        name: concept.name,
        explanation: concept.explanation,
        file_path: check.path,
        line_start: check.line_start,
        line_end: check.line_end,
      });
    } else {
      removedItems.push({
        section: 'Key concepts',
        claim: concept.name,
        file_path: check.cleanPath,
        line_start: Number(concept.line_start) || 0,
        line_end: Number(concept.line_end) || 0,
        reason: check.reason,
      });
    }
  }

  const readingPath: RepoGuide['reading_path'] = [];
  for (const step of rawGuide.reading_path ?? []) {
    totalClaims += 1;
    const check = checkCitationBounds(step.file_path, step.line_start, step.line_end, fileLookup, allPathsSet, false);
    if (check.ok) {
      verifiedCount += 1;
      readingPath.push({
        order: readingPath.length + 1,
        file_path: check.path,
        reason: step.reason,
        line_start: check.line_start,
        line_end: check.line_end,
      });
    } else {
      removedItems.push({
        section: 'Reading path',
        claim: step.reason,
        file_path: check.cleanPath,
        line_start: Number(step.line_start) || 0,
        line_end: Number(step.line_end) || 0,
        reason: check.reason,
      });
    }
  }

  const verifiedCitations: RepoGuide['citations'] = [];
  for (const item of rawGuide.citations ?? []) {
    totalClaims += 1;
    const check = checkCitationBounds(item.file_path, item.line_start, item.line_end, fileLookup, allPathsSet, false);
    if (check.ok) {
      verifiedCount += 1;
      verifiedCitations.push({
        claim: item.claim,
        file_path: check.path,
        line_start: check.line_start,
        line_end: check.line_end,
      });
    } else {
      removedItems.push({
        section: 'Citations',
        claim: item.claim,
        file_path: check.cleanPath,
        line_start: Number(item.line_start) || 0,
        line_end: Number(item.line_end) || 0,
        reason: check.reason,
      });
    }
  }

  const removedCount = removedItems.length;
  const removedRate = totalClaims > 0 ? removedCount / totalClaims : 0;

  let readmeStatus = rawGuide.setup_steps?.readme_status || (hasReadme ? 'present' : 'missing');
  let setupNote = rawGuide.setup_steps?.note || '';
  if (!hasReadme) {
    readmeStatus = 'missing';
    setupNote = setupNote
      ? `No README was found in this repository. ${setupNote}`
      : 'No README file was found at the root of this repository, so setup steps could only be inferred from manifest files.';
  }

  return {
    guide: {
      summary: {
        what_it_does: rawGuide.summary?.what_it_does || 'Not found in the files I read.',
        who_its_for: rawGuide.summary?.who_its_for || 'Not found in the files I read.',
        main_languages: Array.isArray(rawGuide.summary?.main_languages) ? rawGuide.summary.main_languages : [],
        citations: summaryCitations,
      },
      setup_steps: {
        readme_status: readmeStatus,
        note: setupNote,
        steps: setupSteps,
      },
      project_map: projectMap,
      key_concepts: keyConcepts,
      reading_path: readingPath,
      citations: verifiedCitations,
    },
    audit: {
      totalClaims,
      verifiedCount,
      removedCount,
      removedRate,
      removedItems,
    },
  };
}

/**
 * Raw diagram shape returned by Gemini before verification strips ungrounded arrows
 * and rebuilds safe Mermaid syntax.
 */
export interface RawDiagramSpec {
  view: DiagramViewType;
  area: string;
  title: string;
  description: string;
  arrows: DiagramArrow[];
}

export interface RawArchitectureComponent {
  name: string;
  description: string;
  layer: ArchitectureLayer | string;
  files: string[];
}

export interface RawArchitectureArrow {
  from: string;
  to: string;
  label: string;
  detailLabel: string;
  kind: 'import' | 'call' | 'route' | 'request' | 'data' | 'config';
  evidence: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface RawArchitectureSpec {
  title: string;
  description: string;
  components: RawArchitectureComponent[];
  arrows: RawArchitectureArrow[];
}

function sanitizeMermaidLabel(text: string, maxLen = 44): string {
  return (text ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["'`<>[\]{}()|#;]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function toNodeId(name: string, idMap: Map<string, string>): string {
  const key = name.trim().toLowerCase();
  const existing = idMap.get(key);
  if (existing) return existing;
  const id = `N${idMap.size + 1}`;
  idMap.set(key, id);
  return id;
}

/**
 * Checks whether a claimed arrow is genuinely backed by an import, function call,
 * route, or request in the cited source lines.
 */
function verifyArrowEvidence(
  arrow: DiagramArrow,
  file: ReadFile,
  lineStart: number,
  lineEnd: number
): { ok: true } | { ok: false; reason: string } {
  const lines = file.content.split(/\r?\n/);
  // Include a tiny ±2 line margin for formatting variance around the cited lines
  const windowStart = Math.max(0, lineStart - 3);
  const windowEnd = Math.min(lines.length, lineEnd + 2);
  const sliceText = lines.slice(windowStart, windowEnd).join('\n').toLowerCase();
  const evidence = (arrow.evidence ?? '').trim().toLowerCase();

  // Direct substring match of the quoted evidence in the cited window (strongest proof)
  if (evidence.length >= 3) {
    const tokens = evidence
      .split(/[^a-z0-9_./:-]+/)
      .filter((t) => t.length >= 2);
    if (sliceText.includes(evidence)) {
      return { ok: true };
    }
    const matchedTokens = tokens.filter((t) => sliceText.includes(t));
    if (tokens.length > 0 && matchedTokens.length / tokens.length >= 0.5) {
      return { ok: true };
    }
  }

  // Fallback check: real identifier, import, call, route, or file stem appearing in cited lines
  const candidateTokens = [arrow.from, arrow.to, arrow.label]
    .flatMap((s) => (s ?? '').split(/[^a-zA-Z0-9_./-]+/))
    .map((t) => t.replace(/^\.?\//, '').replace(/\.[a-z0-9]+$/i, '').toLowerCase())
    .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'app', 'user', 'via', 'with', 'from', 'into'].includes(t));

  if (candidateTokens.some((tok) => sliceText.includes(tok))) {
    return { ok: true };
  }

  // Check if file itself genuinely matches an import/call statement in that range
  const hasCodeRelation = /(import|export|require|from |def |func |function |class |return |fetch\(|axios|route|app\.(get|post|put|delete)|@route|http\.|=>|\(\))/.test(
    sliceText
  );
  if (hasCodeRelation && evidence.length >= 2 && file.content.toLowerCase().includes(evidence)) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: `No matching import, call, route, or request found in ${file.path} lines ${lineStart}–${lineEnd}`,
  };
}

function buildMermaidFromVerifiedArrows(
  arrows: DiagramArrow[],
  detailed: boolean,
  view: DiagramViewType
): string {
  const direction = view === 'flow' ? 'TD' : 'LR';
  const idMap = new Map<string, string>();
  const declaredNodes = new Set<string>();
  const lines: string[] = [`flowchart ${direction}`];

  for (const arrow of arrows) {
    const fromLabel = sanitizeMermaidLabel(arrow.from, detailed ? 42 : 28);
    const toLabel = sanitizeMermaidLabel(arrow.to, detailed ? 42 : 28);
    if (!fromLabel || !toLabel) continue;

    const fromId = toNodeId(arrow.from, idMap);
    const toId = toNodeId(arrow.to, idMap);

    if (!declaredNodes.has(fromId)) {
      declaredNodes.add(fromId);
      lines.push(`  ${fromId}["${fromLabel}"]`);
    }
    if (!declaredNodes.has(toId)) {
      declaredNodes.add(toId);
      lines.push(`  ${toId}["${toLabel}"]`);
    }

    const baseEdge = detailed
      ? arrow.detailLabel || `${arrow.label} (${arrow.file_path}:${arrow.line_start})`
      : arrow.label;
    const edgeLabel = sanitizeMermaidLabel(baseEdge, detailed ? 50 : 28);

    if (edgeLabel) {
      lines.push(`  ${fromId} -->|"${edgeLabel}"| ${toId}`);
    } else {
      lines.push(`  ${fromId} --> ${toId}`);
    }
  }

  return lines.join('\n');
}

/**
 * Verify every arrow across all Architecture, Flow, and Modules diagrams.
 * Caps each diagram at 12 distinct nodes, strips unverifiable arrows, and
 * generates clean sanitized Mermaid syntax strictly from verified edges.
 */
export function verifyAndPruneDiagrams(
  rawDiagrams: RawDiagramSpec[],
  readFiles: ReadFile[],
  allTreePaths: string[]
): { diagrams: DiagramItem[]; audit: DiagramAudit } {
  const fileLookup = new Map<string, ReadFile>();
  for (const f of readFiles) {
    fileLookup.set(normalizePath(f.path), f);
  }
  const allPathsSet = new Set(allTreePaths.map(normalizePath));

  const verifiedDiagrams: DiagramItem[] = [];
  const removedArrows: RemovedDiagramArrow[] = [];
  let totalArrows = 0;
  let verifiedCount = 0;

  for (let i = 0; i < (rawDiagrams ?? []).length; i++) {
    const raw = rawDiagrams[i];
    const view: DiagramViewType =
      raw.view === 'flow' || raw.view === 'modules' ? raw.view : 'architecture';
    const title = raw.title?.trim() || `${view} diagram`;
    const area = raw.area?.trim() || 'Core';

    const kept: DiagramArrow[] = [];
    const nodeNames = new Set<string>();
    let diagRemoved = 0;
    const diagTotal = Array.isArray(raw.arrows) ? raw.arrows.length : 0;

    for (const arrow of raw.arrows ?? []) {
      totalArrows += 1;
      const bounds = checkCitationBounds(
        arrow.file_path,
        arrow.line_start,
        arrow.line_end,
        fileLookup,
        allPathsSet,
        false
      );

      if (!bounds.ok) {
        diagRemoved += 1;
        removedArrows.push({
          diagramTitle: title,
          view,
          from: arrow.from,
          to: arrow.to,
          label: arrow.label,
          file_path: bounds.cleanPath,
          line_start: Number(arrow.line_start) || 0,
          line_end: Number(arrow.line_end) || 0,
          reason: bounds.reason,
        });
        continue;
      }

      const file = findReadFile(bounds.path, fileLookup);
      if (!file) {
        diagRemoved += 1;
        continue;
      }

      const evCheck = verifyArrowEvidence(arrow, file, bounds.line_start, bounds.line_end);
      if (!evCheck.ok) {
        diagRemoved += 1;
        removedArrows.push({
          diagramTitle: title,
          view,
          from: arrow.from,
          to: arrow.to,
          label: arrow.label,
          file_path: bounds.path,
          line_start: bounds.line_start,
          line_end: bounds.line_end,
          reason: evCheck.reason,
        });
        continue;
      }

      // Enforce max 12 nodes per diagram for readability
      const nextNodes = new Set(nodeNames);
      nextNodes.add(arrow.from.trim().toLowerCase());
      nextNodes.add(arrow.to.trim().toLowerCase());
      if (nextNodes.size > 12) {
        diagRemoved += 1;
        removedArrows.push({
          diagramTitle: title,
          view,
          from: arrow.from,
          to: arrow.to,
          label: arrow.label,
          file_path: bounds.path,
          line_start: bounds.line_start,
          line_end: bounds.line_end,
          reason: 'Trimmed to keep diagram within the 12-node readability limit',
        });
        continue;
      }

      nodeNames.add(arrow.from.trim().toLowerCase());
      nodeNames.add(arrow.to.trim().toLowerCase());
      verifiedCount += 1;
      kept.push({
        from: arrow.from.trim(),
        to: arrow.to.trim(),
        label: arrow.label?.trim() || arrow.kind || 'uses',
        detailLabel: arrow.detailLabel?.trim() || `${arrow.label?.trim() || 'uses'} · ${bounds.path}:${bounds.line_start}`,
        kind: arrow.kind || 'call',
        evidence: arrow.evidence?.trim() || '',
        file_path: bounds.path,
        line_start: bounds.line_start,
        line_end: bounds.line_end,
      });
    }

    if (kept.length > 0) {
      verifiedDiagrams.push({
        id: `${view}-${i}-${area.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        view,
        area,
        title,
        description: raw.description?.trim() || '',
        mermaidOverview: buildMermaidFromVerifiedArrows(kept, false, view),
        mermaidDetailed: buildMermaidFromVerifiedArrows(kept, true, view),
        arrows: kept,
        verifiedCount: kept.length,
        removedCount: diagRemoved,
        totalArrows: diagTotal,
      });
    }
  }

  const removedCount = removedArrows.length;
  const accuracyRate = totalArrows > 0 ? verifiedCount / totalArrows : 1;
  const removedRate = totalArrows > 0 ? removedCount / totalArrows : 0;

  return {
    diagrams: verifiedDiagrams,
    audit: {
      totalArrows,
      verifiedCount,
      removedCount,
      accuracyRate,
      removedRate,
      removedArrows,
    },
  };
}

const ARCH_LAYER_ORDER: ArchitectureLayer[] = ['ui', 'api', 'processing', 'storage_external'];

function normalizeArchLayer(raw: string): ArchitectureLayer {
  const lower = (raw ?? '').trim().toLowerCase();
  if (/(ui|front|client|view|web|page|screen|component|cli|terminal)/.test(lower)) return 'ui';
  if (/(api|server|route|controller|endpoint|gateway|http|rest|graphql)/.test(lower)) return 'api';
  if (/(storage|store|db|database|cache|external|service|third|cloud|infra|persist|sdk|prisma|orm|sql|mongo|redis)/.test(lower)) {
    return 'storage_external';
  }
  return 'processing';
}

function slugifyComponentId(name: string, used: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'component';
  let id = `C_${base}`;
  let idx = 2;
  while (used.has(id)) {
    id = `C_${base}_${idx}`;
    idx += 1;
  }
  used.add(id);
  return id;
}

function basenameOf(p: string): string {
  const parts = p.split('/');
  return parts[parts.length - 1] || p;
}

function buildArchitectureMermaid(
  components: ArchitectureComponent[],
  arrows: ArchitectureArrow[],
  detailed: boolean
): string {
  const lines: string[] = ['flowchart TB'];

  for (const layerId of ARCH_LAYER_ORDER) {
    const group = components.filter((c) => c.layer === layerId);
    const layerLabel = getAccurateLayerLabel(layerId, group);
    if (!layerLabel || group.length === 0) continue;
    lines.push(`  subgraph ${layerId}["${sanitizeMermaidLabel(layerLabel, 48)}"]`);
    lines.push('    direction LR');
    for (const comp of group) {
      const safeName = sanitizeMermaidLabel(comp.name, 44);
      const countText = `${comp.fileCount} ${comp.fileCount === 1 ? 'file' : 'files'}`;
      if (detailed) {
        const sampleFiles = comp.files.slice(0, 3).map((f) => sanitizeMermaidLabel(basenameOf(f), 22)).join(', ');
        const extra = comp.files.length > 3 ? ` +${comp.files.length - 3}` : '';
        lines.push(`    ${comp.id}["${safeName} (${countText}) - ${sampleFiles}${extra}"]`);
      } else {
        lines.push(`    ${comp.id}["${safeName} (${countText})"]`);
      }
    }
    lines.push('  end');
  }

  for (const arrow of arrows) {
    const baseEdge = detailed
      ? arrow.detailLabel || `${arrow.label} (${arrow.file_path}:${arrow.line_start})`
      : arrow.label;
    const edgeLabel = sanitizeMermaidLabel(baseEdge, detailed ? 48 : 26);
    if (edgeLabel) {
      lines.push(`  ${arrow.fromId} -->|"${edgeLabel}"| ${arrow.toId}`);
    } else {
      lines.push(`  ${arrow.fromId} --> ${arrow.toId}`);
    }
  }

  return lines.join('\n');
}

/**
 * Verify component-based Architecture diagram:
 * - Every component must map to >= 1 real file that was read (others are removed).
 * - Maximum 8 components are kept for readability.
 * - Every inter-component arrow must resolve to surviving components AND be backed
 *   by a real import, call, route, request, or config reference in cited lines.
 * - Emits top-to-bottom layered Mermaid flowchart TB syntax strictly from verified nodes & arrows.
 */
export function verifyAndPruneArchitecture(
  rawArch: RawArchitectureSpec | null | undefined,
  readFiles: ReadFile[],
  allTreePaths: string[]
): ArchitectureDiagram {
  const fileLookup = new Map<string, ReadFile>();
  for (const f of readFiles) {
    fileLookup.set(normalizePath(f.path), f);
  }
  const allPathsSet = new Set(allTreePaths.map(normalizePath));
  const removedItems: RemovedArchitectureItem[] = [];
  let removedComponentCount = 0;

  // Step 1: Verify every component maps to >= 1 real read file
  const usedIds = new Set<string>();
  const verifiedCandidates: ArchitectureComponent[] = [];
  const seenName = new Set<string>();

  for (const rawComp of rawArch?.components ?? []) {
    const name = (rawComp?.name ?? '').trim();
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (seenName.has(nameKey)) continue;

    const validFiles: string[] = [];
    const seenFiles = new Set<string>();
    for (const rawPath of Array.isArray(rawComp.files) ? rawComp.files : []) {
      const matched = findReadFile(rawPath, fileLookup);
      if (matched && !seenFiles.has(matched.path)) {
        seenFiles.add(matched.path);
        validFiles.push(matched.path);
      }
    }

    if (validFiles.length === 0) {
      removedComponentCount += 1;
      removedItems.push({
        kind: 'component',
        name,
        reason: 'No listed files matched the repository files that were read',
      });
      continue;
    }

    seenName.add(nameKey);
    const provisional: ArchitectureComponent = {
      id: slugifyComponentId(name, usedIds),
      name,
      description: (rawComp.description ?? '').trim() || `Groups ${validFiles.length} repository file(s).`,
      layer: normalizeArchLayer(String(rawComp.layer ?? 'processing')),
      files: validFiles,
      fileCount: validFiles.length,
    };
    provisional.layer = normalizeComponentLayer(provisional);
    verifiedCandidates.push(provisional);
  }

  // Step 2: Cap to 8 components max (preferring components with more files)
  let components = verifiedCandidates;
  if (components.length > 8) {
    const sorted = [...components].sort((a, b) => b.fileCount - a.fileCount);
    const keepIds = new Set(sorted.slice(0, 8).map((c) => c.id));
    for (const comp of components) {
      if (!keepIds.has(comp.id)) {
        removedComponentCount += 1;
        removedItems.push({
          kind: 'component',
          name: comp.name,
          reason: 'Trimmed to keep the Architecture diagram within the 8-component limit',
        });
      }
    }
    components = components.filter((c) => keepIds.has(c.id));
  }

  // Lookup helpers for resolving arrow endpoints to surviving components
  const byNameOrId = new Map<string, ArchitectureComponent>();
  for (const comp of components) {
    byNameOrId.set(comp.id.toLowerCase(), comp);
    byNameOrId.set(comp.name.toLowerCase(), comp);
  }
  const resolveComponent = (rawRef: string): ArchitectureComponent | undefined => {
    const key = (rawRef ?? '').trim().toLowerCase();
    if (!key) return undefined;
    const direct = byNameOrId.get(key);
    if (direct) return direct;
    // Allow soft match if model slightly tweaked casing or punctuation
    const norm = key.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm) return undefined;
    return components.find((c) => c.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === norm);
  };

  // Step 3: Verify every inter-component arrow against real source lines
  const arrows: ArchitectureArrow[] = [];
  const seenEdgeKeys = new Set<string>();
  let totalArrows = 0;
  let removedArrowCount = 0;

  for (const rawArrow of rawArch?.arrows ?? []) {
    totalArrows += 1;
    const fromComp = resolveComponent(rawArrow.from);
    const toComp = resolveComponent(rawArrow.to);
    const arrowName = `${rawArrow.from || '?'} → ${rawArrow.to || '?'}`;

    if (!fromComp || !toComp) {
      removedArrowCount += 1;
      removedItems.push({
        kind: 'arrow',
        name: arrowName,
        reason: 'Endpoint component was removed or did not match any verified component',
      });
      continue;
    }

    if (fromComp.id === toComp.id) {
      removedArrowCount += 1;
      removedItems.push({
        kind: 'arrow',
        name: arrowName,
        reason: 'Self-dependency inside the same component omitted',
      });
      continue;
    }

    const bounds = checkCitationBounds(
      rawArrow.file_path,
      rawArrow.line_start,
      rawArrow.line_end,
      fileLookup,
      allPathsSet,
      false
    );
    if (!bounds.ok) {
      removedArrowCount += 1;
      removedItems.push({
        kind: 'arrow',
        name: arrowName,
        reason: bounds.reason,
      });
      continue;
    }

    const file = findReadFile(bounds.path, fileLookup);
    if (!file) {
      removedArrowCount += 1;
      removedItems.push({
        kind: 'arrow',
        name: arrowName,
        reason: `Cited file "${bounds.path}" was not read`,
      });
      continue;
    }

    const evCheck = verifyArrowEvidence(
      {
        from: fromComp.name,
        to: toComp.name,
        label: rawArrow.label,
        detailLabel: rawArrow.detailLabel,
        kind: rawArrow.kind === 'config' ? 'data' : rawArrow.kind,
        evidence: rawArrow.evidence,
        file_path: bounds.path,
        line_start: bounds.line_start,
        line_end: bounds.line_end,
      },
      file,
      bounds.line_start,
      bounds.line_end
    );
    if (!evCheck.ok) {
      removedArrowCount += 1;
      removedItems.push({
        kind: 'arrow',
        name: arrowName,
        reason: evCheck.reason,
      });
      continue;
    }

    const edgeKey = `${fromComp.id}->${toComp.id}:${(rawArrow.label ?? '').trim().toLowerCase()}`;
    if (seenEdgeKeys.has(edgeKey)) {
      continue;
    }
    seenEdgeKeys.add(edgeKey);

    const safeLabel = (rawArrow.label ?? '').trim() || rawArrow.kind || 'uses';
    arrows.push({
      fromId: fromComp.id,
      toId: toComp.id,
      fromName: fromComp.name,
      toName: toComp.name,
      label: safeLabel,
      detailLabel:
        (rawArrow.detailLabel ?? '').trim() ||
        `${safeLabel} · ${bounds.path}:${bounds.line_start}`,
      kind: rawArrow.kind || 'call',
      evidence: (rawArrow.evidence ?? '').trim(),
      file_path: bounds.path,
      line_start: bounds.line_start,
      line_end: bounds.line_end,
    });
  }

  return {
    title: (rawArch?.title ?? '').trim() || 'System Architecture',
    description:
      (rawArch?.description ?? '').trim() ||
      'High-level components grouped into layers matching what is present in this repository.',
    components,
    arrows,
    mermaidOverview: buildArchitectureMermaid(components, arrows, false),
    mermaidDetailed: buildArchitectureMermaid(components, arrows, true),
    verifiedComponentCount: components.length,
    removedComponentCount,
    verifiedArrowCount: arrows.length,
    removedArrowCount,
    totalArrows,
    removedItems,
  };
}

/**
 * Verify citations for Glossary terms.
 */
export function verifyGlossary(rawTerms: GlossaryTerm[], readFiles: ReadFile[]): GlossaryTerm[] {
  const fileLookup = new Map<string, ReadFile>();
  for (const f of readFiles) fileLookup.set(normalizePath(f.path), f);
  const allPathsSet = new Set(readFiles.map((f) => normalizePath(f.path)));

  const out: GlossaryTerm[] = [];
  const seen = new Set<string>();
  for (const item of rawTerms ?? []) {
    const key = (item.term ?? '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    const check = checkCitationBounds(item.file_path, item.line_start, item.line_end, fileLookup, allPathsSet, false);
    if (!check.ok) continue;
    seen.add(key);
    out.push({
      term: item.term.trim(),
      definition: item.definition.trim(),
      usedIn: Array.isArray(item.usedIn) ? item.usedIn.filter(Boolean) : ['Key concepts'],
      file_path: check.path,
      line_start: check.line_start,
      line_end: check.line_end,
    });
  }
  return out;
}

/**
 * Verify citations for Quiz questions and ensure valid answer index.
 */
export function verifyQuiz(rawQuestions: QuizQuestion[], readFiles: ReadFile[]): QuizQuestion[] {
  const fileLookup = new Map<string, ReadFile>();
  for (const f of readFiles) fileLookup.set(normalizePath(f.path), f);
  const allPathsSet = new Set(readFiles.map((f) => normalizePath(f.path)));

  const out: QuizQuestion[] = [];
  for (const q of rawQuestions ?? []) {
    if (!q.question || !Array.isArray(q.options) || q.options.length < 2) continue;
    const check = checkCitationBounds(q.file_path, q.line_start, q.line_end, fileLookup, allPathsSet, false);
    if (!check.ok) continue;
    const safeIdx =
      Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length
        ? q.correctIndex
        : 0;
    out.push({
      question: q.question.trim(),
      options: q.options.map((o) => String(o).trim()),
      correctIndex: safeIdx,
      explanation: (q.explanation ?? '').trim(),
      file_path: check.path,
      line_start: check.line_start,
      line_end: check.line_end,
    });
  }
  return out.slice(0, 5);
}

/**
 * Validate citations returned by the Ask a Question chat endpoint.
 */
export function verifyAskCitations(
  rawCitations: AskCitation[],
  filesMeta: Record<string, { path: string; lineCount: number }>
): { verified: AskCitation[]; removedCount: number } {
  const verified: AskCitation[] = [];
  let removedCount = 0;

  for (const c of rawCitations ?? []) {
    const cleanPath = normalizePath(c.file_path);
    let entry = filesMeta[cleanPath];
    if (!entry) {
      const lower = cleanPath.toLowerCase();
      for (const [key, val] of Object.entries(filesMeta)) {
        if (key.toLowerCase() === lower) {
          entry = val;
          break;
        }
      }
    }

    const start = Number(c.line_start);
    const end = Number(c.line_end);

    if (
      !entry ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 1 ||
      end < start ||
      end > entry.lineCount
    ) {
      removedCount += 1;
      continue;
    }

    verified.push({
      file_path: entry.path,
      line_start: start,
      line_end: end,
      note: c.note || '',
    });
  }

  return { verified, removedCount };
}

/**
 * Returns true when a code line is empty or contains only whitespace/punctuation
 * (no letters or digits), so we never waste a model call explaining braces or blank lines.
 */
export function isBlankOrPunctuationLine(line: string): boolean {
  return !/[A-Za-z0-9]/.test(line ?? '');
}

/**
 * Strictly verify a model-returned line explanation against the real fetched file.
 * - Line number must match the requested 1-indexed line verbatim.
 * - Quote must match the exact line text (ignoring leading/trailing indentation whitespace).
 * If verification fails, the explanation text is DROPPED completely.
 */
export function verifyLineExplanation(
  fileContent: string,
  requestedLineNumber: number,
  rawResponse: {
    line_number?: unknown;
    quote?: unknown;
    function_context?: unknown;
    explanation?: unknown;
  }
): LineExplanationResult {
  const lines = fileContent.split(/\r?\n/);
  const actualLine = lines[requestedLineNumber - 1];

  if (typeof actualLine !== 'string') {
    return {
      status: 'unverified',
      verified: false,
      lineNumber: requestedLineNumber,
      quote: '',
      explanation: '',
      message: 'Line number is outside the fetched file.',
    };
  }

  const returnedLineNum = Number(rawResponse.line_number);
  const returnedQuote = typeof rawResponse.quote === 'string' ? rawResponse.quote : '';
  const returnedExplanation =
    typeof rawResponse.explanation === 'string' ? rawResponse.explanation.trim() : '';
  const returnedContext =
    typeof rawResponse.function_context === 'string' ? rawResponse.function_context.trim() : '';

  const lineNumberMatches = Number.isInteger(returnedLineNum) && returnedLineNum === requestedLineNumber;
  const quoteMatches = returnedQuote.trim() === actualLine.trim() && actualLine.trim().length > 0;

  if (!lineNumberMatches || !quoteMatches || !returnedExplanation) {
    return {
      status: 'unverified',
      verified: false,
      lineNumber: requestedLineNumber,
      quote: '',
      explanation: '',
      message: !lineNumberMatches
        ? 'Returned line number did not match the clicked line.'
        : 'Returned line quote did not match the fetched file verbatim.',
    };
  }

  return {
    status: 'verified',
    verified: true,
    lineNumber: requestedLineNumber,
    quote: actualLine.trim(),
    functionContext: returnedContext || undefined,
    explanation: returnedExplanation,
  };
}

export interface RawCheckpointQuestion {
  question?: unknown;
  options?: unknown;
  correctIndex?: unknown;
  explanation?: unknown;
  evidence?: unknown;
  file_path?: unknown;
  line_start?: unknown;
  line_end?: unknown;
}

const CHECKPOINT_STOP_WORDS = new Set([
  'this', 'that', 'with', 'from', 'have', 'does', 'when', 'what', 'which', 'where',
  'they', 'them', 'their', 'there', 'about', 'into', 'than', 'then', 'only', 'also',
  'used', 'uses', 'using', 'line', 'lines', 'code', 'file', 'function', 'value',
  'returns', 'return', 'true', 'false', 'null', 'const', 'export', 'import', 'default',
]);

function normalizeWhitespaceLower(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function extractMeaningfulTokens(text: string): string[] {
  return (text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((tok) => tok.length >= 3 && !CHECKPOINT_STOP_WORDS.has(tok));
}

/**
 * Feature 2: Strictly verify multiple-choice checkpoint questions against the
 * real fetched file for a learning-path step.
 *
 * A question is KEPT only if:
 *  1. file_path matches the step file (normalized, case-insensitive).
 *  2. line_start..line_end are valid 1-based integers inside the fetched file.
 *  3. options has exactly 4 distinct non-empty choices and correctIndex is 0..3.
 *  4. The cited lines contain real code/text (not blank or punctuation only).
 *  5. The verbatim `evidence` quote appears inside the cited line slice, AND
 *     meaningful identifiers/terms from the cited slice connect to the answer
 *     or explanation (dropping fabricated or unsupported citations).
 */
export function verifyCheckpointQuestions(
  rawQuestions: RawCheckpointQuestion[],
  expectedFilePath: string,
  fileContent: string
): {
  questions: CheckpointQuestion[];
  removedCount: number;
  removedReasons: string[];
} {
  const lines = fileContent.split(/\r?\n/);
  const lineCount = lines.length;
  const expectedNorm = normalizePath(expectedFilePath).toLowerCase();

  const kept: CheckpointQuestion[] = [];
  const removedReasons: string[] = [];

  (rawQuestions ?? []).forEach((raw, idx) => {
    const label = `Q${idx + 1}`;
    const qText = typeof raw?.question === 'string' ? raw.question.trim() : '';
    const explanation = typeof raw?.explanation === 'string' ? raw.explanation.trim() : '';
    const evidence = typeof raw?.evidence === 'string' ? raw.evidence.trim() : '';
    const citedPath = normalizePath(typeof raw?.file_path === 'string' ? raw.file_path : '');
    const start = Number(raw?.line_start);
    const end = Number(raw?.line_end);
    const correctIndex = Number(raw?.correctIndex);
    const options = Array.isArray(raw?.options)
      ? raw.options.map((opt) => (typeof opt === 'string' ? opt.trim() : '')).filter(Boolean)
      : [];

    if (!qText || !explanation) {
      removedReasons.push(`${label}: Missing question text or explanation.`);
      return;
    }

    if (options.length !== 4 || new Set(options.map((o) => o.toLowerCase())).size !== 4) {
      removedReasons.push(`${label}: Must have exactly 4 distinct options.`);
      return;
    }

    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      removedReasons.push(`${label}: Invalid correct option index.`);
      return;
    }

    if (!citedPath || citedPath.toLowerCase() !== expectedNorm) {
      removedReasons.push(`${label}: Cited file (${citedPath || 'missing'}) did not match ${expectedFilePath}.`);
      return;
    }

    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lineCount) {
      removedReasons.push(`${label}: Cited line range ${start}–${end} is outside ${expectedFilePath} (1–${lineCount}).`);
      return;
    }

    const sliceRaw = lines.slice(start - 1, end).join('\n');
    if (isBlankOrPunctuationLine(sliceRaw)) {
      removedReasons.push(`${label}: Cited lines ${start}–${end} contain no code or text to support an answer.`);
      return;
    }

    const sliceNorm = normalizeWhitespaceLower(sliceRaw);
    const evidenceNorm = normalizeWhitespaceLower(evidence);

    if (!evidenceNorm || evidenceNorm.length < 3 || !sliceNorm.includes(evidenceNorm)) {
      removedReasons.push(
        `${label}: Cited lines ${start}–${end} did not contain the quoted evidence supporting this answer.`
      );
      return;
    }

    // Verify topical grounding between the cited lines and the answer/explanation
    const sliceTokens = new Set(extractMeaningfulTokens(sliceRaw));
    const answerTokens = extractMeaningfulTokens(`${options[correctIndex]} ${explanation} ${qText}`);
    const hasOverlap =
      sliceTokens.size === 0 ||
      answerTokens.some((tok) => sliceTokens.has(tok)) ||
      answerTokens.some((tok) => sliceNorm.includes(tok));

    if (!hasOverlap) {
      removedReasons.push(
        `${label}: Cited lines ${start}–${end} do not appear to support the correct answer or explanation.`
      );
      return;
    }

    kept.push({
      id: `${expectedFilePath}:L${start}-${end}:${idx}`,
      question: qText,
      options,
      correctIndex,
      explanation,
      file_path: expectedFilePath,
      line_start: start,
      line_end: end,
    });
  });

  return {
    questions: kept,
    removedCount: removedReasons.length,
    removedReasons,
  };
}


