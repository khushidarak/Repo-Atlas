/**
 * Layered, component-based Architecture diagram rendered as an annotated
 * engineering drawing with strict horizontal layers and orthogonal routing.
 *
 * Layout & routing guarantees:
 * - Strict horizontal layer rows (max 4 components per row), never crossing a layer.
 * - Direct right-angled connectors only between adjacent layer rows; non-adjacent
 *   or upward return arrows route along a dedicated outer margin corridor.
 * - Parallel edges merge and any component emits at most 2 arrows to the same layer.
 * - Every arrow gets its own spaced start/end port on its box edge and a midpoint
 *   label set in small caps on a solid paper backing with a pencil-green check mark.
 * - Unverifiable components and arrows stay stripped and logged.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ArchitectureArrow, ArchitectureComponent, ArchitectureDiagram, ArchitectureLayer } from '../types';
import { getAccurateLayerLabel, normalizeComponentLayer } from '../utils/architectureLayers';
import { CitationChip } from './CitationChip';

interface ArchitectureViewProps {
  architecture: ArchitectureDiagram;
  detailMode: 'overview' | 'detailed';
  onOpenCitation: (filePath: string, lineStart: number, lineEnd: number) => void;
}

interface VisualRow {
  rowKey: string;
  layerId: ArchitectureLayer;
  indexLabel: string;
  label: string;
  isContinuation: boolean;
  components: ArchitectureComponent[];
}

interface MergedArrow {
  key: string;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  label: string;
  detailLabel: string;
  primaryArrow: ArchitectureArrow;
  mergedCount: number;
  mergedCitations: ArchitectureArrow[];
  kind: ArchitectureArrow['kind'];
}

interface EdgeGeometry {
  key: string;
  edge: MergedArrow;
  path: string;
  labelX: number;
  labelY: number;
  labelText: string;
  isReturn: boolean;
  isSameRow: boolean;
}

interface CanvasSize {
  width: number;
  height: number;
}

const LAYER_ORDER: ArchitectureLayer[] = ['ui', 'api', 'processing', 'storage_external'];
const MAX_PER_ROW = 4;
const MAX_ARROWS_PER_SOURCE_TO_LAYER = 2;

function fileBasename(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

function truncateLabel(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function summarizeVerb(arrows: ArchitectureArrow[]): string {
  const verbs = arrows.map((a) => a.label.trim().toLowerCase());
  if (verbs.every((v) => v.includes('config') || v.includes('read'))) return 'reads config';
  if (verbs.every((v) => v.includes('write') || v.includes('save') || v.includes('store'))) return 'writes to';
  if (verbs.every((v) => v.includes('send'))) return 'sends data';
  if (verbs.every((v) => v.includes('import'))) return 'imports';
  return 'calls';
}

function formatMergedLabel(arrows: ArchitectureArrow[], detailMode: 'overview' | 'detailed'): string {
  if (arrows.length === 1) {
    const raw = detailMode === 'detailed' ? arrows[0].detailLabel : arrows[0].label;
    return truncateLabel(raw, detailMode === 'detailed' ? 24 : 16);
  }
  const verb = summarizeVerb(arrows);
  if (verb === 'imports') return `imports ${arrows.length} files`;
  if (verb === 'reads config') return `${arrows.length} config reads`;
  if (verb === 'writes to') return `writes (${arrows.length})`;
  if (verb === 'sends data') return `sends (${arrows.length})`;
  return `calls ${arrows.length} links`;
}

function spreadPort(idx: number, total: number, start: number, size: number): number {
  if (total <= 1) return start + size / 2;
  const pad = size * 0.2;
  const usable = size - pad * 2;
  return start + pad + (usable * idx) / (total - 1);
}

export function ArchitectureView({
  architecture,
  detailMode,
  onOpenCitation,
}: ArchitectureViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [edges, setEdges] = useState<EdgeGeometry[]>([]);
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({ width: 0, height: 0 });
  const [extraRightMargin, setExtraRightMargin] = useState(0);
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [hoveredArrowKey, setHoveredArrowKey] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);

  // Build strict horizontal rows (max 4 components per row)
  const visualRows = useMemo<VisualRow[]>(() => {
    const normalized = architecture.components.map((comp) => ({
      ...comp,
      layer: normalizeComponentLayer(comp),
    }));
    const rows: VisualRow[] = [];
    let layerNum = 0;

    for (const layerId of LAYER_ORDER) {
      const comps = normalized.filter((c) => c.layer === layerId);
      const label = getAccurateLayerLabel(layerId, comps);
      if (!label || comps.length === 0) continue;
      layerNum += 1;
      const indexLabel = String(layerNum).padStart(2, '0');

      for (let i = 0; i < comps.length; i += MAX_PER_ROW) {
        const chunk = comps.slice(i, i + MAX_PER_ROW);
        rows.push({
          rowKey: `${layerId}-${i / MAX_PER_ROW}`,
          layerId,
          indexLabel,
          label,
          isContinuation: i > 0,
          components: chunk,
        });
      }
    }
    return rows;
  }, [architecture.components]);

  // Map component ID -> visual row index
  const compRowMap = useMemo(() => {
    const map = new Map<string, number>();
    visualRows.forEach((row, rowIdx) => {
      row.components.forEach((comp) => {
        map.set(comp.id, rowIdx);
      });
    });
    return map;
  }, [visualRows]);

  // Deterministically merge parallel edges & enforce <= 2 arrows from one component to the same layer
  const mergedEdges = useMemo<MergedArrow[]>(() => {
    const pairMap = new Map<string, ArchitectureArrow[]>();
    for (const arrow of architecture.arrows) {
      if (!compRowMap.has(arrow.fromId) || !compRowMap.has(arrow.toId)) continue;
      if (arrow.fromId === arrow.toId) continue;
      const key = `${arrow.fromId}-->${arrow.toId}`;
      const list = pairMap.get(key) ?? [];
      list.push(arrow);
      pairMap.set(key, list);
    }

    const perPair: MergedArrow[] = [];
    pairMap.forEach((list, key) => {
      const first = list[0];
      perPair.push({
        key,
        fromId: first.fromId,
        toId: first.toId,
        fromName: first.fromName,
        toName: first.toName,
        label: formatMergedLabel(list, 'overview'),
        detailLabel: formatMergedLabel(list, 'detailed'),
        primaryArrow: first,
        mergedCount: list.length,
        mergedCitations: list,
        kind: first.kind,
      });
    });

    // Enforce max 2 outgoing edges from any single component to the same target visual row
    const groupedBySourceLayer = new Map<string, MergedArrow[]>();
    for (const e of perPair) {
      const targetRow = compRowMap.get(e.toId) ?? -1;
      const gk = `${e.fromId}::row${targetRow}`;
      const list = groupedBySourceLayer.get(gk) ?? [];
      list.push(e);
      groupedBySourceLayer.set(gk, list);
    }

    const finalEdges: MergedArrow[] = [];
    groupedBySourceLayer.forEach((group) => {
      if (group.length <= MAX_ARROWS_PER_SOURCE_TO_LAYER) {
        finalEdges.push(...group);
        return;
      }
      // Keep the first arrow intact, merge all remaining edges targeting that layer into one
      finalEdges.push(group[0]);
      const rest = group.slice(1);
      const combinedCitations = rest.flatMap((r) => r.mergedCitations);
      const primary = rest[0];
      finalEdges.push({
        key: `${primary.fromId}-->merged-${rest.map((r) => r.toId).join('_')}`,
        fromId: primary.fromId,
        toId: primary.toId,
        fromName: primary.fromName,
        toName: `${rest.length} targets`,
        label: `calls ${rest.length} modules`,
        detailLabel: `calls ${rest.length} (${combinedCitations.length} refs)`,
        primaryArrow: primary.primaryArrow,
        mergedCount: combinedCitations.length,
        mergedCitations: combinedCitations,
        kind: primary.kind,
      });
    });

    return finalEdges;
  }, [architecture.arrows, compRowMap]);

  const setCardRef = useCallback((id: string, node: HTMLDivElement | null) => {
    if (node) cardRefs.current.set(id, node);
    else cardRefs.current.delete(id);
  }, []);

  const setRowRef = useCallback((key: string, node: HTMLDivElement | null) => {
    if (node) rowRefs.current.set(key, node);
    else rowRefs.current.delete(key);
  }, []);

  const recomputeEdges = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const baseRect = container.getBoundingClientRect();
    if (baseRect.width === 0 || baseRect.height === 0) return;

    interface BoxRect {
      left: number;
      right: number;
      top: number;
      bottom: number;
      width: number;
      height: number;
      cx: number;
      cy: number;
    }

    const getBox = (id: string): BoxRect | null => {
      const el = cardRefs.current.get(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: r.left - baseRect.left,
        right: r.right - baseRect.left,
        top: r.top - baseRect.top,
        bottom: r.bottom - baseRect.top,
        width: r.width,
        height: r.height,
        cx: r.left - baseRect.left + r.width / 2,
        cy: r.top - baseRect.top + r.height / 2,
      };
    };

    // Classify every merged edge into: adjacentDown, sameRow, or sideCorridor (non-adjacent / upward return)
    const adjacentDown: Array<{ edge: MergedArrow; fromRow: number; toRow: number; b1: BoxRect; b2: BoxRect }> = [];
    const sameRow: Array<{ edge: MergedArrow; rowIdx: number; b1: BoxRect; b2: BoxRect }> = [];
    const sideCorridor: Array<{ edge: MergedArrow; fromRow: number; toRow: number; b1: BoxRect; b2: BoxRect }> = [];

    for (const edge of mergedEdges) {
      const b1 = getBox(edge.fromId);
      const b2 = getBox(edge.toId);
      const r1 = compRowMap.get(edge.fromId);
      const r2 = compRowMap.get(edge.toId);
      if (!b1 || !b2 || r1 === undefined || r2 === undefined) continue;

      if (r1 === r2) {
        sameRow.push({ edge, rowIdx: r1, b1, b2 });
      } else if (r2 - r1 === 1) {
        adjacentDown.push({ edge, fromRow: r1, toRow: r2, b1, b2 });
      } else {
        sideCorridor.push({ edge, fromRow: r1, toRow: r2, b1, b2 });
      }
    }

    // Track port allocation on each box edge so start/end points are spaced apart
    const bottomPorts = new Map<string, string[]>();
    const topPorts = new Map<string, string[]>();
    const rightPorts = new Map<string, string[]>();

    const pushPort = (map: Map<string, string[]>, boxId: string, edgeKey: string) => {
      const list = map.get(boxId) ?? [];
      list.push(edgeKey);
      map.set(boxId, list);
    };

    adjacentDown.forEach((item) => {
      pushPort(bottomPorts, item.edge.fromId, item.edge.key);
      pushPort(topPorts, item.edge.toId, item.edge.key);
    });
    sameRow.forEach((item) => {
      pushPort(bottomPorts, item.edge.fromId, item.edge.key);
      pushPort(bottomPorts, item.edge.toId, item.edge.key);
    });
    sideCorridor.forEach((item) => {
      pushPort(rightPorts, item.edge.fromId, item.edge.key);
      pushPort(rightPorts, item.edge.toId, item.edge.key);
    });

    // Sort bottom/top ports left-to-right by partner center X for fewest crossings
    const partnerX = new Map<string, number>();
    [...adjacentDown, ...sameRow].forEach((item) => {
      partnerX.set(`${item.edge.fromId}:${item.edge.key}`, item.b2.cx);
      partnerX.set(`${item.edge.toId}:${item.edge.key}`, item.b1.cx);
    });
    bottomPorts.forEach((list, boxId) => {
      list.sort((a, b) => (partnerX.get(`${boxId}:${a}`) ?? 0) - (partnerX.get(`${boxId}:${b}`) ?? 0));
    });
    topPorts.forEach((list, boxId) => {
      list.sort((a, b) => (partnerX.get(`${boxId}:${a}`) ?? 0) - (partnerX.get(`${boxId}:${b}`) ?? 0));
    });

    const getPortIndex = (map: Map<string, string[]>, boxId: string, edgeKey: string) => {
      const list = map.get(boxId) ?? [];
      return { idx: Math.max(0, list.indexOf(edgeKey)), total: Math.max(1, list.length) };
    };

    const nextEdges: EdgeGeometry[] = [];

    // 1. Adjacent top-to-bottom orthogonal arrows routed through dedicated inter-layer gutters
    const gutterGroups = new Map<number, typeof adjacentDown>();
    adjacentDown.forEach((item) => {
      const list = gutterGroups.get(item.fromRow) ?? [];
      list.push(item);
      gutterGroups.set(item.fromRow, list);
    });

    gutterGroups.forEach((group, fromRowIdx) => {
      // Find lowest bottom of cards in fromRow and highest top of cards in fromRow + 1
      const fromRowBoxes = visualRows[fromRowIdx]?.components.map((c) => getBox(c.id)).filter(Boolean) as BoxRect[];
      const toRowBoxes = visualRows[fromRowIdx + 1]?.components.map((c) => getBox(c.id)).filter(Boolean) as BoxRect[];
      if (fromRowBoxes.length === 0 || toRowBoxes.length === 0) return;

      const gutterTop = Math.max(...fromRowBoxes.map((b) => b.bottom)) + 10;
      const gutterBottom = Math.min(...toRowBoxes.map((b) => b.top)) - 34; // reserve space above next layer's header text
      const usableGutterTop = gutterTop;
      const usableGutterBottom = Math.max(gutterTop + 26, gutterBottom);

      // Sort by source X then target X so tracks stagger cleanly
      const sorted = [...group].sort((a, b) => a.b1.cx - b.b1.cx || a.b2.cx - b.b2.cx);

      sorted.forEach((item, gIdx) => {
        const pStart = getPortIndex(bottomPorts, item.edge.fromId, item.edge.key);
        const pEnd = getPortIndex(topPorts, item.edge.toId, item.edge.key);
        const sx = spreadPort(pStart.idx, pStart.total, item.b1.left, item.b1.width);
        const sy = item.b1.bottom;
        const ex = spreadPort(pEnd.idx, pEnd.total, item.b2.left, item.b2.width);
        const ey = item.b2.top;

        // Distinct channel Y inside the empty horizontal gutter between rows
        const channelY =
          sorted.length === 1
            ? (usableGutterTop + usableGutterBottom) / 2
            : usableGutterTop + ((usableGutterBottom - usableGutterTop) * (gIdx + 0.5)) / sorted.length;

        let path: string;
        let labelX: number;
        let labelY: number;

        if (Math.abs(sx - ex) < 3) {
          // Straight vertical connector
          path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = sx;
          labelY = channelY;
        } else {
          // Clean right-angle orthogonal connector (down -> across -> down)
          path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${channelY.toFixed(1)} L ${ex.toFixed(1)} ${channelY.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = (sx + ex) / 2;
          labelY = channelY;
        }

        const labelText = detailMode === 'detailed' ? item.edge.detailLabel : item.edge.label;
        nextEdges.push({
          key: item.edge.key,
          edge: item.edge,
          path,
          labelX,
          labelY,
          labelText,
          isReturn: false,
          isSameRow: false,
        });
      });
    });

    // 2. Same-layer arrows routed neatly in the shallow horizontal lane just beneath the row's boxes
    const sameRowGroups = new Map<number, typeof sameRow>();
    sameRow.forEach((item) => {
      const list = sameRowGroups.get(item.rowIdx) ?? [];
      list.push(item);
      sameRowGroups.set(item.rowIdx, list);
    });

    sameRowGroups.forEach((group, rowIdx) => {
      const rowBoxes = visualRows[rowIdx]?.components.map((c) => getBox(c.id)).filter(Boolean) as BoxRect[];
      if (rowBoxes.length === 0) return;
      const baseBottom = Math.max(...rowBoxes.map((b) => b.bottom));

      group.forEach((item, sIdx) => {
        const pStart = getPortIndex(bottomPorts, item.edge.fromId, item.edge.key);
        const pEnd = getPortIndex(bottomPorts, item.edge.toId, item.edge.key);
        const sx = spreadPort(pStart.idx, pStart.total, item.b1.left, item.b1.width);
        const sy = item.b1.bottom;
        const ex = spreadPort(pEnd.idx, pEnd.total, item.b2.left, item.b2.width);
        const ey = item.b2.bottom;
        const laneY = baseBottom + 18 + sIdx * 20;

        const path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${laneY.toFixed(1)} L ${ex.toFixed(1)} ${laneY.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        const labelText = detailMode === 'detailed' ? item.edge.detailLabel : item.edge.label;
        nextEdges.push({
          key: item.edge.key,
          edge: item.edge,
          path,
          labelX: (sx + ex) / 2,
          labelY: laneY,
          labelText,
          isReturn: false,
          isSameRow: true,
        });
      });
    });

    // 3. Non-adjacent / upward return arrows routed in a clear outer right-hand margin corridor
    let maxRight = 0;
    cardRefs.current.forEach((el) => {
      const r = el.getBoundingClientRect();
      maxRight = Math.max(maxRight, r.right - baseRect.left);
    });

    const corridorBaseX = Math.max(baseRect.width - 28, maxRight + 28);
    const neededMargin = sideCorridor.length > 0 ? sideCorridor.length * 32 + 96 : 0;
    setExtraRightMargin(neededMargin);

    sideCorridor.forEach((item, cIdx) => {
      const pStart = getPortIndex(rightPorts, item.edge.fromId, item.edge.key);
      const pEnd = getPortIndex(rightPorts, item.edge.toId, item.edge.key);
      const sx = item.b1.right;
      const sy = spreadPort(pStart.idx, pStart.total, item.b1.top, item.b1.height);
      const ex = item.b2.right;
      const ey = spreadPort(pEnd.idx, pEnd.total, item.b2.top, item.b2.height);
      const trackX = corridorBaseX + cIdx * 30;

      const path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${trackX.toFixed(1)} ${sy.toFixed(1)} L ${trackX.toFixed(1)} ${ey.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      const labelText = detailMode === 'detailed' ? item.edge.detailLabel : item.edge.label;
      nextEdges.push({
        key: item.edge.key,
        edge: item.edge,
        path,
        labelX: trackX,
        labelY: (sy + ey) / 2,
        labelText,
        isReturn: true,
        isSameRow: false,
      });
    });

    setCanvasSize({
      width: baseRect.width + neededMargin,
      height: baseRect.height,
    });
    setEdges(nextEdges);
  }, [mergedEdges, compRowMap, visualRows, detailMode]);

  useLayoutEffect(() => {
    recomputeEdges();
  }, [recomputeEdges]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      recomputeEdges();
    });
    ro.observe(container);
    window.addEventListener('resize', recomputeEdges);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recomputeEdges);
    };
  }, [recomputeEdges]);

  const mermaidCode =
    detailMode === 'detailed' ? architecture.mermaidDetailed : architecture.mermaidOverview;

  const filteredArrows = selectedCompId
    ? architecture.arrows.filter(
        (a) => a.fromId === selectedCompId || a.toId === selectedCompId
      )
    : architecture.arrows;

  const selectedComp: ArchitectureComponent | undefined = selectedCompId
    ? architecture.components.find((c) => c.id === selectedCompId)
    : undefined;

  const totalRemoved = architecture.removedComponentCount + architecture.removedArrowCount;

  const nodeOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const row of visualRows) {
      for (const comp of row.components) {
        map.set(comp.id, idx);
        idx += 1;
      }
    }
    return map;
  }, [visualRows]);

  const arrowsBaseDelayMs = Math.min(400, nodeOrderMap.size * 50 + 80);

  if (architecture.components.length === 0) {
    return (
      <div className="mt-4 border border-rule bg-paper p-5 text-sm text-muted">
        No verified architecture components could be mapped to the files that were read.
        {totalRemoved > 0 && (
          <span className="ml-2 font-hand text-base text-vermilion">
            removed: no source line ({architecture.removedComponentCount} components, {architecture.removedArrowCount} arrows)
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4">
      {/* Header & verification tally */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="heading-block text-lg text-ink">
          {architecture.title}
        </h3>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted tabular-nums">
          <span>
            {architecture.verifiedComponentCount} components ·{' '}
            <span className="text-pencil-green font-medium">
              {architecture.verifiedArrowCount} arrows verified
            </span>
          </span>
          {totalRemoved > 0 ? (
            <span className="text-vermilion">
              · {architecture.removedArrowCount > 0 ? `${architecture.removedArrowCount} arrows removed` : ''}
              {architecture.removedArrowCount > 0 && architecture.removedComponentCount > 0 ? ', ' : ''}
              {architecture.removedComponentCount > 0 ? `${architecture.removedComponentCount} components removed` : ''}
            </span>
          ) : (
            <span>· 0 removed</span>
          )}
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted">{architecture.description}</p>
        {totalRemoved > 0 && (
          <span className="font-hand text-[17px] leading-none text-vermilion note-fade" style={{ animationDelay: '1000ms' }}>
            removed: no source line
          </span>
        )}
      </div>

      {/* Orthogonal engineering-drawing architecture sheet */}
      <div className="atlas-scroll mt-4 overflow-x-auto border border-ink bg-paper">
        <div
          ref={containerRef}
          className="relative min-w-[320px] px-4 py-6 sm:px-6 sm:py-7"
          style={{
            paddingRight: extraRightMargin > 0 ? `${extraRightMargin + 24}px` : undefined,
          }}
        >
          {/* SVG orthogonal arrow overlay (drawn underneath component cards for zero box crossings) */}
          {canvasSize.width > 0 && edges.length > 0 && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 overflow-visible"
              width={canvasSize.width}
              height={canvasSize.height}
              viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            >
              <defs>
                <marker
                  id="arch-orth-ink"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M 0 0.5 L 6.5 3.5 L 0 6.5 z" fill="var(--color-ink)" />
                </marker>
                <marker
                  id="arch-orth-vermilion"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M 0 0.5 L 6.5 3.5 L 0 6.5 z" fill="var(--color-vermilion)" />
                </marker>
                <marker
                  id="arch-orth-green"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M 0 0.5 L 6.5 3.5 L 0 6.5 z" fill="var(--color-pencil-green)" />
                </marker>
              </defs>

              {edges.map((geo, edgeIdx) => {
                const isConnectedToSelected =
                  selectedCompId !== null &&
                  (geo.edge.fromId === selectedCompId || geo.edge.toId === selectedCompId);
                const isHovered = hoveredArrowKey === geo.key;
                const isHighlighted = isHovered || isConnectedToSelected;
                const isDimmed = selectedCompId !== null && !isConnectedToSelected && !isHovered;

                const strokeColor = isHighlighted
                  ? 'var(--color-vermilion)'
                  : geo.isReturn
                  ? 'var(--color-pencil-green)'
                  : 'var(--color-ink)';
                const markerEnd = isHighlighted
                  ? 'url(#arch-orth-vermilion)'
                  : geo.isReturn
                  ? 'url(#arch-orth-green)'
                  : 'url(#arch-orth-ink)';

                const rectW = Math.max(58, geo.labelText.length * 6.4 + 26);
                const rectH = 19;
                const drawDelay = arrowsBaseDelayMs + edgeIdx * 65;

                return (
                  <g
                    key={geo.key}
                    style={{
                      opacity: isDimmed ? 0.16 : 1,
                      transition: 'opacity 150ms ease',
                    }}
                  >
                    <path
                      d={geo.path}
                      pathLength={1}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isHighlighted ? 1.8 : 1.2}
                      strokeDasharray={geo.edge.kind === 'config' ? '4 3' : undefined}
                      className={geo.edge.kind === 'config' ? undefined : 'draw-stroke'}
                      style={
                        geo.edge.kind === 'config'
                          ? undefined
                          : { animationDelay: `${drawDelay}ms` }
                      }
                      markerEnd={markerEnd}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Layer bands: strictly horizontal rows, max 4 per row, generous vertical gutters */}
          <div className="relative z-20 flex flex-col gap-24">
            {visualRows.map((row) => {
              const count = row.components.length;
              const gridCols =
                count === 1
                  ? 'grid grid-cols-1 max-w-xs mx-auto w-full'
                  : count === 2
                  ? 'grid grid-cols-1 sm:grid-cols-2 gap-8 max-w-3xl mx-auto w-full'
                  : count === 3
                  ? 'grid grid-cols-1 sm:grid-cols-3 gap-6 w-full'
                  : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 w-full';

              return (
                <div key={row.rowKey} ref={(node) => setRowRef(row.rowKey, node)} className="relative">
                  {/* Layer horizontal rule & uppercase drawing label */}
                  <div className="mb-3 flex items-center gap-2.5 text-[11px] text-muted">
                    <span className="inline-block h-2 w-2 border border-ink bg-sheet shrink-0" aria-hidden="true" />
                    <span className="font-mono tabular-nums text-ink font-medium">
                      L{row.indexLabel}
                    </span>
                    <span className="label-caps text-ink tracking-[0.1em]">
                      {row.isContinuation ? `${row.label} (CONT.)` : row.label}
                    </span>
                    <span className="flex-1 border-t border-rule" aria-hidden="true" />
                  </div>

                  {/* Components strictly inside this horizontal layer */}
                  <div className={gridCols}>
                    {row.components.map((comp) => {
                      const isSelected = selectedCompId === comp.id;
                      const isRelated =
                        selectedCompId === null ||
                        isSelected ||
                        architecture.arrows.some(
                          (a) =>
                            (a.fromId === selectedCompId && a.toId === comp.id) ||
                            (a.toId === selectedCompId && a.fromId === comp.id)
                        );
                      const maxFilesShown = detailMode === 'detailed' ? 5 : 3;
                      const shownFiles = comp.files.slice(0, maxFilesShown);
                      const hiddenCount = Math.max(0, comp.files.length - shownFiles.length);

                      return (
                        <div
                          key={comp.id}
                          ref={(node) => setCardRef(comp.id, node)}
                          role="button"
                          tabIndex={0}
                          style={{ animationDelay: `${(nodeOrderMap.get(comp.id) ?? 0) * 45}ms` }}
                          onClick={() =>
                            setSelectedCompId((prev) => (prev === comp.id ? null : comp.id))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedCompId((prev) => (prev === comp.id ? null : comp.id));
                            }
                          }}
                          className={`diagram-node-enter relative border bg-sheet p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-vermilion ${
                            isSelected
                              ? 'border-vermilion'
                              : 'border-ink hover:border-vermilion'
                          } ${isRelated ? 'opacity-100' : 'opacity-35'}`}
                        >
                          {/* Drafting corner tick marks */}
                          <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px h-2 w-2 border-t-2 border-l-2 border-ink" />
                          <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px h-2 w-2 border-t-2 border-r-2 border-ink" />
                          <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b-2 border-l-2 border-ink" />
                          <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-2 w-2 border-b-2 border-r-2 border-ink" />

                          <div className="flex items-baseline justify-between gap-2">
                            <h4 className="heading-block text-[14px] leading-snug text-ink">
                              {comp.name}
                            </h4>
                            <span className="shrink-0 font-mono text-[10px] text-muted tabular-nums">
                              {comp.fileCount}F
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-snug text-muted">
                            {comp.description}
                          </p>
                          <div className="mt-2.5 flex flex-wrap gap-x-2.5 gap-y-1 border-t border-rule pt-2">
                            {shownFiles.map((filePath) => (
                              <button
                                key={filePath}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenCitation(filePath, 1, 1);
                                }}
                                title={`Open ${filePath}`}
                                className="font-mono text-[10.5px] text-pencil-green hover:underline underline-offset-2 cursor-pointer text-left break-all"
                              >
                                {detailMode === 'detailed' ? filePath : fileBasename(filePath)}
                              </button>
                            ))}
                            {hiddenCount > 0 && (
                              <span className="font-mono text-[10px] text-muted">
                                +{hiddenCount}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Midpoint labels rendered above boxes & connectors with solid paper backing + pencil-green check */}
          {canvasSize.width > 0 && edges.length > 0 && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 overflow-visible"
              width={canvasSize.width}
              height={canvasSize.height}
              viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            >
              {edges.map((geo, edgeIdx) => {
                const isConnectedToSelected =
                  selectedCompId !== null &&
                  (geo.edge.fromId === selectedCompId || geo.edge.toId === selectedCompId);
                const isHovered = hoveredArrowKey === geo.key;
                const isHighlighted = isHovered || isConnectedToSelected;
                const isDimmed = selectedCompId !== null && !isConnectedToSelected && !isHovered;

                const rectW = Math.max(60, geo.labelText.length * 6.5 + 26);
                const rectH = 19;
                const fadeDelay = arrowsBaseDelayMs + 700 + edgeIdx * 55;

                return (
                  <g
                    key={`lbl-${geo.key}`}
                    className="pointer-events-auto cursor-pointer note-fade"
                    style={{
                      opacity: isDimmed ? 0.16 : 1,
                      animationDelay: `${fadeDelay}ms`,
                      transition: 'opacity 150ms ease',
                    }}
                    onMouseEnter={() => setHoveredArrowKey(geo.key)}
                    onMouseLeave={() => setHoveredArrowKey(null)}
                    onClick={() =>
                      onOpenCitation(
                        geo.edge.primaryArrow.file_path,
                        geo.edge.primaryArrow.line_start,
                        geo.edge.primaryArrow.line_end
                      )
                    }
                  >
                    <rect
                      x={geo.labelX - rectW / 2}
                      y={geo.labelY - rectH / 2}
                      width={rectW}
                      height={rectH}
                      fill="var(--color-paper)"
                      stroke={isHighlighted ? 'var(--color-vermilion)' : 'var(--color-rule-strong)'}
                      strokeWidth="1"
                    />
                    {/* Small pencil-green check mark confirming verified edge */}
                    <path
                      d={`M ${(geo.labelX - rectW / 2 + 6).toFixed(1)} ${(geo.labelY + 0.5).toFixed(1)} l 2.2 2.2 4.2 -4.6`}
                      fill="none"
                      stroke="var(--color-pencil-green)"
                      strokeWidth="1.4"
                      strokeLinecap="square"
                    />
                    <text
                      x={geo.labelX + 5}
                      y={geo.labelY + 3.5}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="Archivo Narrow, IBM Plex Sans, sans-serif"
                      fontWeight="600"
                      letterSpacing="0.06em"
                      fill={isHighlighted ? 'var(--color-vermilion)' : 'var(--color-ink)'}
                    >
                      {geo.labelText.toUpperCase()}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {/* Filter hint */}
      {selectedComp && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
          <span>
            Filtering connections for <strong className="text-ink font-medium">{selectedComp.name}</strong>.
          </span>
          <button
            type="button"
            onClick={() => setSelectedCompId(null)}
            className="text-vermilion underline underline-offset-2 hover:opacity-80 cursor-pointer"
          >
            Show all
          </button>
        </div>
      )}

      {/* Per-arrow verified citations table */}
      <div className="mt-5">
        <p className="mb-2 label-caps text-xs text-muted">
          Verified component connections ({filteredArrows.length})
        </p>
        {filteredArrows.length === 0 ? (
          <p className="border border-rule bg-paper px-3 py-3 text-xs text-muted">
            No verified inter-component arrows found{selectedComp ? ` for ${selectedComp.name}` : ''}.
          </p>
        ) : (
          <ul className="divide-y divide-rule border border-rule bg-paper">
            {filteredArrows.map((arrow, idx) => (
              <li
                key={`${arrow.fromId}-${arrow.toId}-${idx}`}
                className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 text-xs leading-relaxed text-ink">
                  <span className="font-medium">{arrow.fromName}</span>
                  <span className="mx-1.5 text-pencil-green font-mono" aria-hidden="true">→</span>
                  <span className="font-medium">{arrow.toName}</span>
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
        )}
      </div>

      {/* Collapsible Mermaid source & removed items audit */}
      <div className="mt-4 flex flex-wrap items-center gap-5 text-xs">
        <button
          type="button"
          onClick={() => setShowCode((v) => !v)}
          className="inline-flex items-center gap-1 text-muted hover:text-ink cursor-pointer"
        >
          {showCode ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <span className="label-caps">{showCode ? 'Hide Mermaid code' : 'View Mermaid code'}</span>
        </button>

        {totalRemoved > 0 && (
          <button
            type="button"
            onClick={() => setShowRemoved((v) => !v)}
            className="inline-flex items-center gap-1 text-vermilion hover:opacity-85 cursor-pointer"
          >
            {showRemoved ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span className="label-caps">
              Removed{' '}
              {architecture.removedComponentCount > 0
                ? `${architecture.removedComponentCount} ${architecture.removedComponentCount === 1 ? 'component' : 'components'}`
                : ''}
              {architecture.removedComponentCount > 0 && architecture.removedArrowCount > 0 ? ' + ' : ''}
              {architecture.removedArrowCount > 0
                ? `${architecture.removedArrowCount} ${architecture.removedArrowCount === 1 ? 'arrow' : 'arrows'}`
                : ''}
            </span>
          </button>
        )}
      </div>

      {showCode && (
        <pre className="mt-2.5 overflow-x-auto border border-rule bg-paper px-3.5 py-3 font-mono text-[12px] text-ink">
          <code>{mermaidCode}</code>
        </pre>
      )}

      {showRemoved && architecture.removedItems.length > 0 && (
        <ul className="mt-2.5 divide-y divide-rule border border-vermilion bg-vermilion-bg px-3.5 py-2 text-xs">
          {architecture.removedItems.map((item, idx) => (
            <li key={`${item.kind}-${item.name}-${idx}`} className="py-2">
              <div className="font-mono text-ink">
                <span className="label-caps text-[10px] text-vermilion mr-1.5">{item.kind}</span>
                {item.name}
              </div>
              <div className="mt-0.5 text-muted">{item.reason}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
