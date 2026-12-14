import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AnalysisStageId,
  KeyFileSnippet,
  RepoNode,
  RepositoryAnalysis,
} from './src/types/repo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../backend/.env'), override: true });

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ParsedGitHubUrl {
  owner: string;
  repo: string;
}

function parseGitHubUrl(rawUrl: string): ParsedGitHubUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    if (/^github\.com\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      return null;
    }
    const parts = parsed.pathname
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);

    if (parts.length < 2) return null;

    const owner = parts[0];
    const repo = parts[1];
    if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(repo)) {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

function buildGitHubHeaders(userToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RepoMind-App',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = userToken?.trim() || process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

class GitHubApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchGitHubJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (res.status === 404) {
      throw new GitHubApiError(
        404,
        'REPO_NOT_FOUND',
        'Repository not found or is private. Verify the URL and ensure the repository is public.'
      );
    }
    if (res.status === 403 && remaining === '0') {
      throw new GitHubApiError(
        429,
        'RATE_LIMITED',
        'GitHub API rate limit exceeded. Wait a few minutes or add a GitHub Personal Access Token in Settings.'
      );
    }
    if (res.status === 429) {
      throw new GitHubApiError(
        429,
        'RATE_LIMITED',
        'GitHub API rate limit exceeded. Please wait briefly or configure a GitHub token in Settings.'
      );
    }
    if (res.status === 401) {
      throw new GitHubApiError(
        401,
        'UNAUTHORIZED',
        'GitHub authentication failed. Please check the GitHub token in Settings.'
      );
    }
    const text = await res.text().catch(() => '');
    throw new GitHubApiError(
      res.status,
      'GITHUB_ERROR',
      `GitHub API request failed (${res.status}): ${text.slice(0, 180) || res.statusText}`
    );
  }
  return (await res.json()) as T;
}

const IMPORTANT_FILE_PATTERNS = [
  /^readme(\.[a-z]+)?$/i,
  /^package\.json$/i,
  /^requirements\.txt$/i,
  /^pyproject\.toml$/i,
  /^cargo\.toml$/i,
  /^go\.mod$/i,
  /^pom\.xml$/i,
  /^build\.gradle(\.kts)?$/i,
  /^composer\.json$/i,
  /^gemfile$/i,
  /^dockerfile$/i,
  /^docker-compose\.ya?ml$/i,
  /^tsconfig(\..+)?\.json$/i,
  /^vite\.config\.(ts|js|mjs)$/i,
  /^next\.config\.(ts|js|mjs)$/i,
  /^webpack\.config\.(ts|js)$/i,
  /^\.env\.example$/i,
  /^(src\/)?(main|app|index|server)\.(ts|tsx|js|jsx|py|go|rs|java)$/i,
  /^app\/(main|__init__|routes|models)\.(py|ts|tsx)$/i,
];

function isImportantPath(filePath: string): boolean {
  const base = filePath.split('/').pop() || filePath;
  return IMPORTANT_FILE_PATTERNS.some((re) => re.test(filePath) || re.test(base));
}

function buildHierarchy(
  items: { path: string; type: 'tree' | 'blob'; size?: number }[]
): { tree: RepoNode[]; totalFiles: number; totalFolders: number; flatPaths: string[] } {
  const root: RepoNode[] = [];
  const folderMap = new Map<string, RepoNode>();
  let totalFiles = 0;
  let totalFolders = 0;
  const flatPaths: string[] = [];

  const filtered = items.filter((item) => {
    const parts = item.path.split('/');
    return !parts.some(
      (seg) => seg === '.git' || seg === 'node_modules' || seg === '__pycache__' || seg === '.venv'
    );
  });

  // Sort directories first, then alphabetical
  const sorted = [...filtered].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  const ensureFolder = (folderPath: string): RepoNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;

    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const node: RepoNode = {
      name,
      path: folderPath,
      type: 'tree',
      children: [],
    };
    folderMap.set(folderPath, node);
    totalFolders++;

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      parent.children = parent.children || [];
      parent.children.push(node);
    }
    return node;
  };

  for (const item of sorted) {
    if (item.type === 'tree') {
      ensureFolder(item.path);
    } else {
      totalFiles++;
      flatPaths.push(item.path);
      const parts = item.path.split('/');
      const name = parts[parts.length - 1];
      const node: RepoNode = {
        name,
        path: item.path,
        type: 'blob',
        size: item.size,
        isImportant: isImportantPath(item.path),
      };
      if (parts.length === 1) {
        root.push(node);
      } else {
        const parentPath = parts.slice(0, -1).join('/');
        const parent = ensureFolder(parentPath);
        parent.children = parent.children || [];
        parent.children.push(node);
      }
    }
  }

  const sortTreeNodes = (nodes: RepoNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortTreeNodes(n.children);
    }
  };
  sortTreeNodes(root);

  return { tree: root, totalFiles, totalFolders, flatPaths };
}

const SKIP_BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'woff', 'woff2', 'ttf',
  'eot', 'otf', 'pdf', 'zip', 'tar', 'gz', 'mp4', 'mp3', 'wav', 'exe', 'dll',
  'so', 'dylib', 'lock', 'bin', 'pyc',
]);

function selectKeyFilesToFetch(flatPaths: string[]): string[] {
  const priorityScores = (p: string): number => {
    const lower = p.toLowerCase();
    const ext = lower.split('.').pop() || '';
    if (SKIP_BINARY_EXT.has(ext) || lower.endsWith('package-lock.json') || lower.endsWith('yarn.lock') || lower.endsWith('pnpm-lock.yaml')) {
      return -1;
    }
    if (/^readme(\.md|\.txt)?$/i.test(lower)) return 100;
    if (/^(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml)$/.test(lower)) return 95;
    if (/^(dockerfile|docker-compose\.ya?ml|\.env\.example|tsconfig\.json|vite\.config\.\w+|next\.config\.\w+)$/.test(lower)) return 85;
    if (/^(src\/)?(main|app|index|server|routes|api|config)\.(ts|tsx|js|jsx|py|go|rs)$/.test(lower)) return 80;
    if (/^app\/(main|__init__|api|routes|core|config)\.(py|ts|tsx)$/.test(lower)) return 78;
    if (isImportantPath(p)) return 70;
    const depth = p.split('/').length;
    if (depth <= 2 && /\.(ts|tsx|js|jsx|py|go|rs|java|rb|php)$/.test(lower)) return 55;
    if (depth <= 3 && /\.(ts|tsx|js|jsx|py|go|rs)$/.test(lower)) return 40;
    return 10;
  };

  return flatPaths
    .map((p) => ({ p, score: priorityScores(p) }))
    .filter((item) => item.score >= 40)
    .sort((a, b) => b.score - a.score || a.p.length - b.p.length)
    .slice(0, 12)
    .map((item) => item.p);
}

async function fetchRawFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  headers: Record<string, string>
): Promise<{ content: string; size: number; isBinary: boolean; truncated: boolean }> {
  const encodedPath = filePath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
  const data = await fetchGitHubJson<{
    type: string;
    size: number;
    encoding?: string;
    content?: string;
    download_url?: string | null;
  }>(url, headers);

  if (data.type !== 'file') {
    throw new Error(`Path "${filePath}" is not a file.`);
  }

  let rawBuffer: Buffer;
  if (data.content && data.encoding === 'base64') {
    rawBuffer = Buffer.from(data.content.replace(/\n/g, ''), 'base64');
  } else if (data.download_url) {
    const rawRes = await fetch(data.download_url, { headers: { 'User-Agent': 'RepoMind-App' } });
    if (!rawRes.ok) {
      throw new Error(`Unable to fetch file content (${rawRes.status}).`);
    }
    const arrBuf = await rawRes.arrayBuffer();
    rawBuffer = Buffer.from(arrBuf);
  } else {
    return { content: '', size: data.size || 0, isBinary: false, truncated: false };
  }

  // Check for binary null bytes in the first 4KB
  const sample = rawBuffer.subarray(0, 4096);
  const isBinary = sample.includes(0);
  if (isBinary) {
    return { content: '', size: rawBuffer.length, isBinary: true, truncated: false };
  }

  const MAX_BYTES = 180_000;
  const truncated = rawBuffer.length > MAX_BYTES;
  const text = rawBuffer.subarray(0, MAX_BYTES).toString('utf8');
  return { content: text, size: rawBuffer.length, isBinary: false, truncated };
}

function inferLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'tsx',
    js: 'javascript',
    jsx: 'jsx',
    py: 'python',
    json: 'json',
    md: 'markdown',
    css: 'css',
    html: 'html',
    yml: 'yaml',
    yaml: 'yaml',
    toml: 'toml',
    rs: 'rust',
    go: 'go',
    java: 'java',
    sh: 'bash',
    sql: 'sql',
    txt: 'text',
  };
  return map[ext] || 'text';
}

function formatGeminiError(err: unknown): { code: string; message: string } {
  const rawMsg = err instanceof Error ? err.message : String(err);
  if (rawMsg.includes('GEMINI_API_KEY')) {
    return { code: 'MISSING_API_KEY', message: rawMsg };
  }
  if (rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('403') || rawMsg.includes('400')) {
    return {
      code: 'AI_AUTH_ERROR',
      message: 'Gemini API authentication failed. Please check your API key in Settings > Secrets.',
    };
  }
  if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
    return {
      code: 'AI_RATE_LIMIT',
      message: 'AI service rate limit reached. Please try again in a moment.',
    };
  }
  return {
    code: 'AI_ERROR',
    message: `AI analysis failed: ${rawMsg.slice(0, 220)}`,
  };
}

const app = express();
app.use(express.json({ limit: '4mb' }));

// Health endpoint for backend integration checks
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'RepoMind API' });
});

// Analyze repository with real-time SSE progress stages
app.post('/api/repo/analyze', async (req: Request, res: Response) => {
  const { url } = req.body as { url?: string };
  const userGithubToken = req.header('x-github-token') || undefined;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const sendStage = (stage: AnalysisStageId, stageIndex: number, message: string) => {
    sendEvent({ type: 'progress', stage, stageIndex, message });
  };

  try {
    if (!url || typeof url !== 'string') {
      sendEvent({
        type: 'error',
        error: {
          code: 'INVALID_URL',
          message: 'Please enter a GitHub repository URL.',
        },
      });
      return res.end();
    }

    const parsed = parseGitHubUrl(url);
    if (!parsed) {
      sendEvent({
        type: 'error',
        error: {
          code: 'INVALID_URL',
          message:
            'Invalid GitHub URL. Use the format https://github.com/username/repository.',
        },
      });
      return res.end();
    }

    const { owner, repo } = parsed;
    const ghHeaders = buildGitHubHeaders(userGithubToken);

    // Stage 1: Fetching repository information
    sendStage('fetching_info', 0, `Fetching metadata for ${owner}/${repo}...`);
    interface GitHubRepoResp {
      name: string;
      full_name: string;
      html_url: string;
      description: string | null;
      language: string | null;
      default_branch: string;
      stargazers_count: number;
      forks_count: number;
      open_issues_count: number;
      license: { spdx_id?: string; name?: string } | null;
      topics?: string[];
      updated_at: string;
      private: boolean;
      owner: { login: string };
    }

    const repoData = await fetchGitHubJson<GitHubRepoResp>(
      `https://api.github.com/repos/${owner}/${repo}`,
      ghHeaders
    );

    const languagesRaw = await fetchGitHubJson<Record<string, number>>(
      `https://api.github.com/repos/${owner}/${repo}/languages`,
      ghHeaders
    ).catch(() => ({} as Record<string, number>));

    const totalLangBytes = Object.values(languagesRaw).reduce((a, b) => a + b, 0);
    const languagesBreakdown = Object.entries(languagesRaw)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, bytes]) => ({
        name,
        bytes,
        percentage: totalLangBytes > 0 ? Math.round((bytes / totalLangBytes) * 1000) / 10 : 0,
      }));

    // Stage 2: Exploring repository structure
    sendStage('exploring_structure', 1, 'Exploring directory tree and file hierarchy...');
    interface GitTreeResp {
      tree: { path: string; type: 'tree' | 'blob'; size?: number }[];
      truncated: boolean;
    }
    const treeResp = await fetchGitHubJson<GitTreeResp>(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(repoData.default_branch)}?recursive=1`,
      ghHeaders
    );

    const { tree, totalFiles, totalFolders, flatPaths } = buildHierarchy(treeResp.tree || []);

    // Stage 3: Analyzing source code
    sendStage('analyzing_code', 2, 'Reading configuration manifests and key source files...');
    const targetPaths = selectKeyFilesToFetch(flatPaths);
    const keyFiles: KeyFileSnippet[] = [];

    const fileResults = await Promise.allSettled(
      targetPaths.map(async (filePath) => {
        const fetched = await fetchRawFile(owner, repo, repoData.default_branch, filePath, ghHeaders);
        if (!fetched.isBinary && fetched.content.trim().length > 0) {
          return {
            path: filePath,
            content: fetched.content.slice(0, 7500),
            size: fetched.size,
          } satisfies KeyFileSnippet;
        }
        return null;
      })
    );

    for (const r of fileResults) {
      if (r.status === 'fulfilled' && r.value) {
        keyFiles.push(r.value);
      }
    }

    // Stage 4: Generating project overview
    sendStage('generating_overview', 3, 'Synthesizing architecture overview and tech stack...');
    const ai = getGeminiClient();

    const treeSummary = flatPaths.slice(0, 220).join('\n');
    const filesContext = keyFiles
      .map((f) => `--- FILE: ${f.path} (${f.size} bytes) ---\n${f.content}`)
      .join('\n\n');

    const analysisPrompt = `Analyze this GitHub repository accurately using ONLY the provided metadata, directory tree, and source files. Do not invent features or files that are not evidenced below.

Repository: ${repoData.full_name}
Description: ${repoData.description || 'None provided'}
Primary Language: ${repoData.language || 'Unknown'}
Topics: ${(repoData.topics || []).join(', ') || 'None'}
Default Branch: ${repoData.default_branch}
Total Files: ${totalFiles}

Directory Tree (first 220 files):
${treeSummary}

Key File Contents:
${filesContext}`;

    const aiResponse = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      contents: analysisPrompt,
      config: {
        systemInstruction: `You are RepoMind, an expert software architect analyzing a GitHub codebase for developers.
Produce accurate, clear, well-structured technical documentation grounded strictly in the repository files provided.
For "overview", write clean Markdown with clear headings (## Purpose & Problem Solved, ## Core Features, ## Architecture & Data Flow, ## Key Modules & Responsibilities), bullet points, and inline code references (\`path/to/file\`).
For "architectureDiagram", return valid Mermaid flowchart text (starting with flowchart TD or flowchart LR, NO markdown fences, simple alphanumeric IDs, double-quoted node labels like API["FastAPI Router"]) showing the repository's real architecture and execution workflow.
For "gettingStarted", include "cloneCommand", ordered "systemSteps" (with both Unix "command" and PowerShell "windowsCommand"), "verificationSteps", and "troubleshootingNotes" so a developer can run it directly on their system.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overview: {
              type: Type.STRING,
              description:
                'Detailed Markdown explanation covering what the project does, purpose, problem solved, main features, technologies used, overall architecture, and important modules with their responsibilities.',
            },
            architectureDiagram: {
              type: Type.STRING,
              description:
                'Valid Mermaid flowchart diagram (flowchart TD or flowchart LR, no markdown fences) illustrating the repository architecture and workflow.',
            },
            techStack: {
              type: Type.OBJECT,
              properties: {
                languages: { type: Type.ARRAY, items: { type: Type.STRING } },
                frameworks: { type: Type.ARRAY, items: { type: Type.STRING } },
                libraries: { type: Type.ARRAY, items: { type: Type.STRING } },
                databases: { type: Type.ARRAY, items: { type: Type.STRING } },
                tools: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['languages', 'frameworks', 'libraries', 'databases', 'tools'],
            },
            gettingStarted: {
              type: Type.OBJECT,
              properties: {
                prerequisites: { type: Type.ARRAY, items: { type: Type.STRING } },
                cloneCommand: { type: Type.STRING },
                installation: { type: Type.ARRAY, items: { type: Type.STRING } },
                dependenciesSummary: { type: Type.STRING },
                envVariables: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      description: { type: Type.STRING },
                      required: { type: Type.BOOLEAN },
                    },
                    required: ['name', 'description', 'required'],
                  },
                },
                runCommands: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      command: { type: Type.STRING },
                    },
                    required: ['label', 'command'],
                  },
                },
                systemSteps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      command: { type: Type.STRING },
                      windowsCommand: { type: Type.STRING },
                      notes: { type: Type.STRING },
                    },
                    required: ['title', 'description'],
                  },
                },
                verificationSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                troubleshootingNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'prerequisites',
                'cloneCommand',
                'installation',
                'dependenciesSummary',
                'envVariables',
                'runCommands',
                'systemSteps',
                'verificationSteps',
                'troubleshootingNotes',
              ],
            },
            importantFiles: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  role: { type: Type.STRING },
                },
                required: ['path', 'role'],
              },
            },
            suggestedQuestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'overview',
            'architectureDiagram',
            'techStack',
            'gettingStarted',
            'importantFiles',
            'suggestedQuestions',
          ],
        },
      },
    });

    // Stage 5: Preparing AI assistant
    sendStage('preparing_assistant', 4, 'Indexing repository context for Ask Your Repository...');

    const structured = JSON.parse((aiResponse.text ?? '{}').trim());

    const rawDiagram = String(structured.architectureDiagram || '').trim();
    const cleanedDiagram = rawDiagram
      .replace(/^```(?:mermaid)?\s*\n?/i, '')
      .replace(/\n?```\s*$/i, '')
      .trim();

    const analysis: RepositoryAnalysis = {
      id: `${repoData.full_name.toLowerCase()}@${repoData.default_branch}`,
      metadata: {
        owner: repoData.owner.login,
        name: repoData.name,
        fullName: repoData.full_name,
        url: repoData.html_url,
        description: repoData.description || 'No description provided on GitHub.',
        primaryLanguage: repoData.language || languagesBreakdown[0]?.name || 'Multiple',
        languagesBreakdown,
        defaultBranch: repoData.default_branch,
        stars: repoData.stargazers_count,
        forks: repoData.forks_count,
        openIssues: repoData.open_issues_count,
        license: repoData.license?.spdx_id || repoData.license?.name || null,
        topics: repoData.topics || [],
        totalFiles,
        totalFolders,
        updatedAt: repoData.updated_at,
        analyzedAt: new Date().toISOString(),
      },
      overview: structured.overview || 'Overview could not be generated.',
      architectureDiagram: cleanedDiagram,
      techStack: structured.techStack || {
        languages: [],
        frameworks: [],
        libraries: [],
        databases: [],
        tools: [],
      },
      gettingStarted: structured.gettingStarted || {
        prerequisites: [],
        installation: [],
        dependenciesSummary: '',
        envVariables: [],
        runCommands: [],
      },
      importantFiles: structured.importantFiles || [],
      suggestedQuestions:
        Array.isArray(structured.suggestedQuestions) && structured.suggestedQuestions.length > 0
          ? structured.suggestedQuestions
          : [
              'Explain this project in simple terms.',
              'Where is the main entry point?',
              'Explain the complete execution flow.',
              'How can I add a new feature to this project?',
            ],
      tree,
      flatPaths: flatPaths.slice(0, 500),
      keyFiles,
    };

    sendEvent({ type: 'complete', data: analysis });
    res.end();
  } catch (err) {
    if (err instanceof GitHubApiError) {
      sendEvent({
        type: 'error',
        error: { code: err.code, message: err.message },
      });
    } else {
      const formatted = formatGeminiError(err);
      sendEvent({
        type: 'error',
        error: formatted,
      });
    }
    res.end();
  }
});

// Fetch individual file content for the interactive Repository Structure explorer
app.get('/api/repo/file', async (req: Request, res: Response) => {
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();
  const branch = String(req.query.branch || 'main').trim();
  const filePath = String(req.query.path || '').trim();
  const userGithubToken = req.header('x-github-token') || undefined;

  if (!owner || !repo || !filePath) {
    return res.status(400).json({ error: 'Missing owner, repo, or path query parameter.' });
  }

  try {
    const ghHeaders = buildGitHubHeaders(userGithubToken);
    const result = await fetchRawFile(owner, repo, branch, filePath, ghHeaders);
    return res.json({
      path: filePath,
      name: filePath.split('/').pop() || filePath,
      content: result.content,
      size: result.size,
      language: inferLanguage(filePath),
      isBinary: result.isBinary,
      truncated: result.truncated,
    });
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load file from GitHub.',
    });
  }
});

// Repository Chatbot endpoint with SSE streaming
app.post('/api/repo/chat', async (req: Request, res: Response) => {
  const {
    repoContext,
    messages = [],
    question,
    activeFile,
  } = req.body as {
    repoContext?: {
      fullName: string;
      description: string;
      primaryLanguage: string;
      defaultBranch: string;
      overview: string;
      flatPaths: string[];
      keyFiles: KeyFileSnippet[];
    };
    messages?: { role: 'user' | 'assistant'; content: string }[];
    question?: string;
    activeFile?: { path: string; content: string } | null;
  };

  if (!repoContext || !question?.trim()) {
    return res.status(400).json({ error: 'Repository context and question are required.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const sendChunk = (payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const ai = getGeminiClient();

    const filesSection = (repoContext.keyFiles || [])
      .map((f) => `### File: ${f.path}\n\`\`\`\n${f.content.slice(0, 6000)}\n\`\`\``)
      .join('\n\n');

    const activeFileSection =
      activeFile && activeFile.content
        ? `\nCurrently Viewed File (${activeFile.path}):\n\`\`\`\n${activeFile.content.slice(0, 8000)}\n\`\`\`\n`
        : '';

    const systemInstruction = `You are RepoMind, an expert codebase AI assistant helping a developer understand the GitHub repository "${repoContext.fullName}".
Answer questions accurately and concisely based on the repository's structure, overview, and source code below.
Rules:
- Cite specific file paths (in \`backticks\`), symbols, functions, and modules from the repository.
- Include clean, properly fenced code blocks with language identifiers when code snippets help explain the answer.
- Maintain conversational context across follow-up questions.
- If a specific file isn't in the preloaded context, mention what you can infer from the directory tree and suggest clicking that file in the Repository Structure explorer if the user wants line-by-line inspection. Never fabricate source code or claim a file contains logic you haven't seen.

Repository Metadata:
- Name: ${repoContext.fullName}
- Primary Language: ${repoContext.primaryLanguage}
- Default Branch: ${repoContext.defaultBranch}
- Description: ${repoContext.description}

Repository Overview:
${repoContext.overview}

File Tree (up to 300 paths):
${(repoContext.flatPaths || []).slice(0, 300).join('\n')}

Indexed Key Source Files:
${filesSection}
${activeFileSection}`;

    const history = (messages || []).slice(-12).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const chat = ai.chats.create({
      model: 'gemini-4-hydrogen',
      history,
      config: {
        systemInstruction,
      },
    });

    const stream = await chat.sendMessageStream({
      message: question.trim(),
    });

    for await (const chunk of stream) {
      if (chunk.text) {
        sendChunk({ type: 'delta', text: chunk.text });
      }
    }

    sendChunk({ type: 'done' });
    res.end();
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendChunk({ type: 'error', error: formatted });
    res.end();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RepoMind server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
