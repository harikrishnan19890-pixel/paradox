export interface RepoNode {
  name: string;
  path: string;
  type: 'tree' | 'blob';
  size?: number;
  isImportant?: boolean;
  children?: RepoNode[];
}

export interface KeyFileSnippet {
  path: string;
  content: string;
  size: number;
}

export interface TechStack {
  languages: string[];
  frameworks: string[];
  libraries: string[];
  databases: string[];
  tools: string[];
}

export interface SystemSetupStep {
  title: string;
  description: string;
  command?: string;
  windowsCommand?: string;
  notes?: string;
}

export interface GettingStartedInfo {
  prerequisites: string[];
  cloneCommand?: string;
  installation: string[];
  dependenciesSummary: string;
  envVariables: {
    name: string;
    description: string;
    required: boolean;
  }[];
  runCommands: {
    label: string;
    command: string;
  }[];
  systemSteps?: SystemSetupStep[];
  verificationSteps?: string[];
  troubleshootingNotes?: string[];
}

export interface ImportantFile {
  path: string;
  role: string;
}

export interface RepositoryMetadata {
  owner: string;
  name: string;
  fullName: string;
  url: string;
  description: string;
  primaryLanguage: string;
  languagesBreakdown: { name: string; bytes: number; percentage: number }[];
  defaultBranch: string;
  stars: number;
  forks: number;
  openIssues: number;
  license: string | null;
  topics: string[];
  totalFiles: number;
  totalFolders: number;
  updatedAt: string;
  analyzedAt: string;
}

export interface RepositoryAnalysis {
  id: string;
  metadata: RepositoryMetadata;
  overview: string;
  architectureDiagram?: string;
  techStack: TechStack;
  gettingStarted: GettingStartedInfo;
  importantFiles: ImportantFile[];
  suggestedQuestions: string[];
  tree: RepoNode[];
  flatPaths: string[];
  keyFiles: KeyFileSnippet[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  referencedFile?: string;
}

export interface FileContentResponse {
  path: string;
  name: string;
  content: string;
  size: number;
  language: string;
  isBinary: boolean;
  truncated: boolean;
}

export type AnalysisStageId =
  | 'fetching_info'
  | 'exploring_structure'
  | 'analyzing_code'
  | 'generating_overview'
  | 'preparing_assistant';

export interface AnalysisProgressEvent {
  type: 'progress' | 'complete' | 'error';
  stage?: AnalysisStageId;
  stageIndex?: number;
  message?: string;
  data?: RepositoryAnalysis;
  error?: {
    code: string;
    message: string;
    details?: string;
  };
}

export interface AppSettings {
  apiBaseUrl: string;
  githubToken: string;
}
