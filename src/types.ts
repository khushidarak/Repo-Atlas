/**
 * Shared data contracts for Repo Atlas.
 * Kept strictly erasable (interfaces & type aliases only) so both
 * Vite and Node.js TypeScript runtimes can import this module cleanly.
 */

export type ExplanationLevel = 'beginner' | 'experienced';

export interface RepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  htmlUrl: string;
  description: string | null;
  defaultBranch: string;
  latestCommitSha: string;
  primaryLanguage: string | null;
  stars: number;
  forks: number;
  sizeKb: number;
  isEmpty: boolean;
  isVeryLarge: boolean;
  selectedSubfolder?: string;
  readmePath: string | null;
  fetchedAt: string;
}

export interface FileEntry {
  path: string;
  size: number;
  reason?: string;
}

export interface CandidateFileMeta {
  path: string;
  size: number;
  lineCount: number;
  estimatedTokens: number;
  rankScore: number;
  rankReason: string;
  importedByCount: number;
  selectedByDefault: boolean;
  bucket: 'read' | 'leftout';
  bucketReason: string;
}

export interface SelectionPreview {
  repo: RepoMetadata;
  tokenBudget: number;
  tokensSelected: number;
  totalTreeEntries: number;
  availableFolders: string[];
  candidates: CandidateFileMeta[];
  skippedFiles: FileEntry[];
}

export interface ReadFile {
  path: string;
  content: string;
  lineCount: number;
  sizeBytes: number;
  estimatedTokens: number;
  rankScore: number;
  rankReason: string;
  importedByCount: number;
}

export interface FileSummary {
  path: string;
  summary: string;
  role: string;
  keySymbols: string[];
  notableRange: {
    line_start: number;
    line_end: number;
    note: string;
  };
}

export interface CitationRef {
  file_path: string;
  line_start: number;
  line_end: number;
  claim?: string;
}

export interface VerifiedClaimItem {
  claim: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface SetupStep {
  instruction: string;
  command: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface ProjectMapNode {
  path: string;
  kind: 'folder' | 'file';
  description: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface KeyConcept {
  name: string;
  explanation: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface ReadingPathStep {
  order: number;
  file_path: string;
  reason: string;
  line_start: number;
  line_end: number;
  concepts_first?: string[];
}

export interface RemovedCitationRecord {
  section: string;
  claim: string;
  file_path: string;
  line_start: number;
  line_end: number;
  reason: string;
}

export interface CitationAudit {
  totalClaims: number;
  verifiedCount: number;
  removedCount: number;
  removedRate: number;
  removedItems: RemovedCitationRecord[];
}

export interface RepoGuide {
  summary: {
    what_it_does: string;
    who_its_for: string;
    main_languages: string[];
    citations: VerifiedClaimItem[];
  };
  setup_steps: {
    readme_status: 'present' | 'missing' | 'unclear';
    note: string;
    steps: SetupStep[];
  };
  project_map: ProjectMapNode[];
  key_concepts: KeyConcept[];
  reading_path: ReadingPathStep[];
  citations: VerifiedClaimItem[];
}

export type DiagramViewType = 'architecture' | 'flow' | 'modules';

export interface DiagramArrow {
  from: string;
  to: string;
  label: string;
  detailLabel: string;
  kind: 'import' | 'call' | 'route' | 'request' | 'data';
  evidence: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface RemovedDiagramArrow {
  diagramTitle: string;
  view: DiagramViewType;
  from: string;
  to: string;
  label: string;
  file_path: string;
  line_start: number;
  line_end: number;
  reason: string;
}

export interface DiagramAudit {
  totalArrows: number;
  verifiedCount: number;
  removedCount: number;
  accuracyRate: number;
  removedRate: number;
  removedArrows: RemovedDiagramArrow[];
}

export type ArchitectureLayer = 'ui' | 'api' | 'processing' | 'storage_external';

export interface ArchitectureComponent {
  id: string;
  name: string;
  description: string;
  layer: ArchitectureLayer;
  files: string[];
  fileCount: number;
}

export interface ArchitectureArrow {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  label: string;
  detailLabel: string;
  kind: 'import' | 'call' | 'route' | 'request' | 'data' | 'config';
  evidence: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface RemovedArchitectureItem {
  kind: 'component' | 'arrow';
  name: string;
  reason: string;
}

export interface ArchitectureDiagram {
  title: string;
  description: string;
  components: ArchitectureComponent[];
  arrows: ArchitectureArrow[];
  mermaidOverview: string;
  mermaidDetailed: string;
  verifiedComponentCount: number;
  removedComponentCount: number;
  verifiedArrowCount: number;
  removedArrowCount: number;
  totalArrows: number;
  removedItems: RemovedArchitectureItem[];
}

export interface DiagramItem {
  id: string;
  view: DiagramViewType;
  area: string;
  title: string;
  description: string;
  mermaidOverview: string;
  mermaidDetailed: string;
  arrows: DiagramArrow[];
  verifiedCount: number;
  removedCount: number;
  totalArrows: number;
}

export interface GlossaryTerm {
  term: string;
  definition: string;
  usedIn: string[];
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface BudgetReport {
  tokenBudget: number;
  tokensUsed: number;
  totalTreeEntries: number;
  readCount: number;
  skippedCount: number;
  leftOutCount: number;
  skippedFiles: FileEntry[];
  leftOutFiles: Array<{ path: string; size: number; rankReason: string; reason: string }>;
  readFilesMeta: Array<{
    path: string;
    lineCount: number;
    estimatedTokens: number;
    rankScore: number;
    rankReason: string;
    importedByCount: number;
  }>;
}

export interface AnalysisResult {
  repo: RepoMetadata;
  guide: RepoGuide;
  architecture?: ArchitectureDiagram;
  diagrams: DiagramItem[];
  diagramAudit: DiagramAudit;
  glossary: GlossaryTerm[];
  quiz: QuizQuestion[];
  explanationLevel: ExplanationLevel;
  files: Record<string, { path: string; content: string; lineCount: number }>;
  fileSummaries: FileSummary[];
  allTreePaths: string[];
  budget: BudgetReport;
  citationAudit: CitationAudit;
  durationMs: number;
  generatedAt: string;
  fromCache?: boolean;
}

export interface AnalyzeProgressEvent {
  type: 'progress' | 'complete' | 'error';
  step?: 'fetching' | 'selecting' | 'reading' | 'writing' | 'checking';
  message?: string;
  completed?: number;
  total?: number;
  data?: AnalysisResult;
  error?: string;
  resetAtIso?: string;
  errorCode?:
    | 'INVALID_URL'
    | 'NOT_FOUND_OR_PRIVATE'
    | 'EMPTY_REPO'
    | 'RATE_LIMITED'
    | 'GITHUB_RATE_LIMITED'
    | 'VERY_LARGE_REPO'
    | 'GEMINI_ERROR'
    | 'NETWORK_ERROR';
}

export interface AskCitation {
  file_path: string;
  line_start: number;
  line_end: number;
  note: string;
}

export interface AskResponse {
  answer: string;
  not_found: boolean;
  citations: AskCitation[];
  removedCount: number;
}

export interface AskMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: AskCitation[];
  notFound?: boolean;
  removedCount?: number;
  error?: string;
}

export interface BenchmarkFactResult {
  fact: string;
  category: string;
  found: boolean;
  guideClaim: string;
  evidencePath?: string;
}

export interface LineExplanationResult {
  status: 'verified' | 'unverified' | 'empty';
  verified: boolean;
  lineNumber: number;
  quote: string;
  functionContext?: string;
  explanation: string;
  message?: string;
  fromCache?: boolean;
}

export interface CheckpointQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  file_path: string;
  line_start: number;
  line_end: number;
}

export interface LearningStepCheckpoints {
  file_path: string;
  concepts_first: string[];
  questions: CheckpointQuestion[];
  removedCount: number;
  removedReasons: string[];
}

export interface RepoFeatureStats {
  lineVerified: number;
  lineRemoved: number;
  checkpointVerified: number;
  checkpointRemoved: number;
}

export interface BenchmarkRepoRun {
  fullName: string;
  evaluatedAt: string;
  appVersion: string;
  recall: number;
  precision: number;
  citationRemovedRate: number;
  totalClaims: number;
  verifiedClaims: number;
  removedClaims: number;
  diagramTotalArrows: number;
  diagramVerifiedCount: number;
  diagramRemovedCount: number;
  diagramAccuracyRate: number;
  diagramRemovedRate: number;
  lineExplainVerified?: number;
  lineExplainRemoved?: number;
  checkpointVerified?: number;
  checkpointRemoved?: number;
  factsFound: number;
  factsTotal: number;
  factResults: BenchmarkFactResult[];
  guideSummary: string;
  analysisSnapshot?: AnalysisResult;
}

export interface CitationHistoryEntry {
  fullName: string;
  analyzedAt: string;
  totalClaims: number;
  verifiedCount: number;
  removedCount: number;
  diagramTotalArrows: number;
  diagramVerifiedCount: number;
  diagramRemovedCount: number;
  readFiles: number;
  skippedFiles: number;
  leftOutFiles: number;
}
