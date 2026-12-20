/**
 * Shared helpers for normalizing architecture component layers and computing
 * accurate layer labels that strictly match the components actually inside each layer.
 *
 * Used by both server/citations.ts (Mermaid export) and ArchitectureView.tsx (UI canvas)
 * so labels never falsely claim "Storage" or "External Services" when absent.
 */

import type { ArchitectureComponent, ArchitectureLayer } from '../types.ts';

const STORAGE_RE =
  /\b(storage|store|db|database|sql|postgres|postgresql|mysql|mongo|mongodb|sqlite|redis|cache|prisma|orm|repository|repositories|persist|persistence|blob|bucket|s3|filesystem|file system|migration|migrations|datastore)\b/i;

const EXTERNAL_RE =
  /\b(external|third[- ]party|sdk|gemini|openai|anthropic|stripe|twilio|webhook|webhooks|cloud|api client|integration|integrations|oauth|firebase|supabase|smtp|email|slack|github api|genai|llm api)\b/i;

const CONFIG_RE =
  /\b(config|configuration|build|bundler|tooling|settings|env|environment|manifest|vite|webpack|tsconfig|package|eslint|lint|setup)\b/i;

const TYPES_RE =
  /\b(type|types|typescript|interface|interfaces|context|state|model|models|entity|entities|schema|schemas)\b/i;

const DOCS_TESTS_RE =
  /\b(test|tests|testing|spec|specs|doc|docs|documentation|readme|guide|example|examples|eval|benchmark)\b/i;

const CLI_RE = /\b(cli|command[- ]line|terminal|console|shell)\b/i;

const UI_RE =
  /\b(ui|user interface|frontend|client|page|pages|view|views|screen|screens|component|components|widget|widgets|layout|dashboard|react|vue|svelte|browser|dom|app root)\b/i;

const ML_RE =
  /\b(ml|machine learning|pipeline|evaluator|evaluators|scoring|inference|embedding|training|prompt|ai)\b/i;

const DATA_RE =
  /\b(data|ingest|ingestion|parser|parsing|etl|transform|loader|scraper|crawler|fetcher)\b/i;

const CORE_RE =
  /\b(core|processing|service|services|domain|logic|engine|worker|orchestrat|handler|controller|port|ports|use[- ]case)\b/i;

function componentText(comp: ArchitectureComponent): string {
  return `${comp.name} ${comp.description}`;
}

/**
 * If a component was placed in "storage_external" but mentions neither storage
 * nor external services, move it into "processing" so no misleading layer remains.
 */
export function normalizeComponentLayer(comp: ArchitectureComponent): ArchitectureLayer {
  if (comp.layer !== 'storage_external') return comp.layer;
  const text = componentText(comp);
  if (STORAGE_RE.test(text) || EXTERNAL_RE.test(text)) {
    return 'storage_external';
  }
  return 'processing';
}

function joinNaturalList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

/**
 * Returns a truthful human-readable label matching ONLY the components inside
 * the given layer, or null if the layer has zero components (so empty layers are dropped).
 */
export function getAccurateLayerLabel(
  layerId: ArchitectureLayer,
  components: ArchitectureComponent[]
): string | null {
  if (components.length === 0) return null;

  const texts = components.map(componentText);
  const hasStorage = texts.some((t) => STORAGE_RE.test(t));
  const hasExternal = texts.some((t) => EXTERNAL_RE.test(t));
  const hasConfig = texts.some((t) => CONFIG_RE.test(t));
  const hasTypes = texts.some((t) => TYPES_RE.test(t));
  const hasDocsTests = texts.some((t) => DOCS_TESTS_RE.test(t));
  const hasCli = texts.some((t) => CLI_RE.test(t));
  const hasUi = texts.some((t) => UI_RE.test(t));
  const hasMl = texts.some((t) => ML_RE.test(t));
  const hasData = texts.some((t) => DATA_RE.test(t));
  const hasCore = texts.some((t) => CORE_RE.test(t));

  if (layerId === 'ui') {
    if (hasCli && !hasUi) return 'Command Line Interface';
    if (hasCli && hasUi) return 'User Interface & CLI';
    return 'User Interface';
  }

  if (layerId === 'api') {
    const hasServer = texts.some((t) => /\b(server|http|express|fastapi|flask|gin|nest)\b/i.test(t));
    const hasRoutes = texts.some((t) => /\b(route|routes|router|endpoint|controller|api)\b/i.test(t));
    if (hasServer && hasRoutes) return 'API & Server';
    if (hasServer) return 'Server';
    return 'API';
  }

  if (layerId === 'processing') {
    const allConfig = texts.every((t) => CONFIG_RE.test(t));
    const allDocsTests = texts.every((t) => DOCS_TESTS_RE.test(t));
    if (allConfig) return 'Configuration & Build';
    if (allDocsTests) return 'Tests & Documentation';

    const labels: string[] = [];
    if (hasMl && hasData) labels.push('Data', 'ML Processing');
    else if (hasMl && hasCore) labels.push('Core Processing', 'Evaluation');
    else if (hasMl) labels.push('ML Processing');
    else if (hasData) labels.push('Data Processing');
    else if (hasCore) labels.push('Core Processing');
    else if (hasTypes) labels.push('State', 'Types');

    if (hasConfig) labels.push('Configuration');
    if (labels.length === 0 && hasDocsTests) labels.push('Tests', 'Documentation');

    return labels.length > 0 ? joinNaturalList(labels) : 'Processing';
  }

  // storage_external: strictly match what is actually inside this layer
  if (hasStorage && hasExternal) return 'Storage & External Services';
  if (hasStorage) return 'Storage & Data Access';
  if (hasExternal) return 'External Services';

  return hasConfig ? 'Configuration' : 'Supporting Services';
}
