/**
 * Plan-view Project Map tree drawn with thin orthogonal lines and small square nodes:
 * - Open square node = folder/room
 * - Filled square node = file part (clickable to open detail sheet)
 * - Lines animate in like a pen drawing (~1.2s), respecting prefers-reduced-motion.
 */

import { useMemo, useState } from 'react';
import type { ProjectMapNode } from '../types';

interface TreeEntry {
  name: string;
  fullPath: string;
  kind: 'folder' | 'file';
  description: string;
  citeFilePath: string;
  lineStart: number;
  lineEnd: number;
  children: TreeEntry[];
}

interface ProjectMapTreeProps {
  items: ProjectMapNode[];
  files: Record<string, { path: string; content: string; lineCount: number }>;
  onSelectFile: (filePath: string, lineStart: number, lineEnd: number) => void;
}

function buildHierarchy(items: ProjectMapNode[]): TreeEntry[] {
  const roots: TreeEntry[] = [];
  const folderMap = new Map<string, TreeEntry>();

  const ensureFolder = (folderPath: string, description = ''): TreeEntry => {
    const existing = folderMap.get(folderPath);
    if (existing) {
      if (!existing.description && description) {
        existing.description = description;
      }
      return existing;
    }

    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const node: TreeEntry = {
      name,
      fullPath: folderPath,
      kind: 'folder',
      description,
      citeFilePath: folderPath,
      lineStart: 1,
      lineEnd: 1,
      children: [],
    };
    folderMap.set(folderPath, node);

    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      parent.children.push(node);
    }
    return node;
  };

  for (const item of items) {
    if (item.kind === 'folder') {
      const node = ensureFolder(item.path, item.description);
      node.citeFilePath = item.file_path || item.path;
      node.lineStart = item.line_start || 1;
      node.lineEnd = item.line_end || 1;
    }
  }

  const seenFiles = new Set<string>();
  for (const item of items) {
    if (item.kind !== 'file' || seenFiles.has(item.path)) continue;
    seenFiles.add(item.path);

    const parts = item.path.split('/');
    const name = parts[parts.length - 1];
    const fileEntry: TreeEntry = {
      name,
      fullPath: item.path,
      kind: 'file',
      description: item.description,
      citeFilePath: item.file_path || item.path,
      lineStart: item.line_start || 1,
      lineEnd: item.line_end || 1,
      children: [],
    };

    if (parts.length === 1) {
      roots.push(fileEntry);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      parent.children.push(fileEntry);
    }
  }

  const sortRecursive = (nodes: TreeEntry[]) => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children.length > 0) sortRecursive(n.children);
    }
  };
  sortRecursive(roots);
  return roots;
}

export function ProjectMapTree({ items, files, onSelectFile }: ProjectMapTreeProps) {
  const tree = useMemo(() => buildHierarchy(items), [items]);
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const item of items) {
      if (item.kind === 'folder') {
        if (!item.path.includes('/')) initial.add(item.path);
      } else if (item.path.includes('/')) {
        initial.add(item.path.split('/')[0]);
      }
    }
    return initial;
  });

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  if (tree.length === 0) {
    return (
      <p className="text-sm text-muted">
        No verified project map entries were available for this repository.
      </p>
    );
  }

  const renderNode = (node: TreeEntry, depth: number, isLast: boolean) => {
    const isFolder = node.kind === 'folder';
    const isOpen = expanded.has(node.fullPath);
    const hasChildren = node.children.length > 0;
    const isReadableFile = Boolean(files[node.citeFilePath]);

    return (
      <li key={node.fullPath} className="relative">
        {/* Vertical & horizontal plan lines for nested nodes */}
        {depth > 0 && (
          <>
            <span
              aria-hidden="true"
              className="tree-line-y pointer-events-none absolute top-0 w-px bg-rule-strong"
              style={{
                left: `${(depth - 1) * 24 + 13}px`,
                height: isLast ? '18px' : '100%',
              }}
            />
            <span
              aria-hidden="true"
              className="tree-line-x pointer-events-none absolute top-[18px] h-px bg-rule-strong"
              style={{
                left: `${(depth - 1) * 24 + 13}px`,
                width: '12px',
              }}
            />
          </>
        )}

        <div
          className={`group flex flex-col gap-1 py-2 pr-2 transition-colors sm:flex-row sm:items-baseline sm:gap-4 ${
            isFolder
              ? 'hover:bg-surface/80'
              : isReadableFile
              ? 'hover:bg-surface/80 cursor-pointer'
              : 'hover:bg-surface/50'
          }`}
          style={{ paddingLeft: `${depth * 24 + 8}px` }}
        >
          {isFolder ? (
            <button
              type="button"
              onClick={() => toggleFolder(node.fullPath)}
              className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-vermilion shrink-0"
              aria-expanded={isOpen}
            >
              {/* Open square node (like a room marker) */}
              <span
                className={`relative inline-flex h-2.5 w-2.5 shrink-0 border border-ink bg-sheet ${
                  isOpen ? 'after:absolute after:inset-[2px] after:bg-ink/25' : ''
                }`}
                aria-hidden="true"
              />
              <span className="font-mono text-[12.5px] font-semibold text-ink whitespace-nowrap">
                {node.name}/
              </span>
              <span className="font-mono text-[10px] text-muted">
                [{isOpen ? '−' : '+'}]
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelectFile(node.citeFilePath, node.lineStart, node.lineEnd)}
              className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-vermilion shrink-0"
            >
              {/* Solid small square node for file part */}
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 bg-pencil-green"
                aria-hidden="true"
              />
              <span className="font-mono text-[12.5px] font-medium text-pencil-green underline-offset-4 group-hover:underline truncate">
                {node.name}
              </span>
            </button>
          )}

          <p className="min-w-0 flex-1 pl-5 text-xs leading-snug text-muted sm:pl-0">
            {node.description || (hasChildren ? `${node.children.length} mapped items` : '')}
          </p>
        </div>

        {isFolder && isOpen && hasChildren && (
          <ul>
            {node.children.map((child, idx) =>
              renderNode(child, depth + 1, idx === node.children.length - 1)
            )}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="border border-ink bg-paper p-3 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2.5 text-[11px] font-mono text-muted">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 border border-ink bg-sheet" aria-hidden="true" />
            <span className="label-caps text-[10.5px] text-ink">Directory</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 bg-pencil-green" aria-hidden="true" />
            <span className="label-caps text-[10.5px] text-ink">File (inspect)</span>
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const allFolders = new Set<string>();
              const collect = (nodes: TreeEntry[]) => {
                for (const n of nodes) {
                  if (n.kind === 'folder') {
                    allFolders.add(n.fullPath);
                    collect(n.children);
                  }
                }
              };
              collect(tree);
              setExpanded(allFolders);
            }}
            className="label-caps text-[10.5px] text-ink underline-offset-4 hover:underline cursor-pointer whitespace-nowrap"
          >
            Expand all
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => setExpanded(new Set())}
            className="label-caps text-[10.5px] text-muted underline-offset-4 hover:text-ink hover:underline cursor-pointer whitespace-nowrap"
          >
            Collapse all
          </button>
        </div>
      </div>

      <ul>{tree.map((node, idx) => renderNode(node, 0, idx === tree.length - 1))}</ul>
    </div>
  );
}
