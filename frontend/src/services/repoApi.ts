import type {
  AnalysisProgressEvent,
  AppSettings,
  ChatMessage,
  FileContentResponse,
  RepositoryAnalysis,
} from '../types/repo';

/**
 * Cleanly separates all frontend-to-backend communication.
 * Compatible with the built-in Express server (/api) as well as external Python Flask/FastAPI backends
 * implementing POST /repo/analyze, GET /repo/file, and POST /repo/chat.
 */

export function validateGitHubUrl(input: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a GitHub repository URL.' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^github\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return {
        valid: false,
        error: 'Enter a full GitHub URL (e.g. https://github.com/username/repository).',
      };
    }
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      return {
        valid: false,
        error: 'Only github.com repository URLs are supported.',
      };
    }
    const parts = url.pathname
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);

    if (parts.length < 2) {
      return {
        valid: false,
        error: 'URL must include both owner and repository name (e.g. https://github.com/vercel/swr).',
      };
    }
    return {
      valid: true,
      normalized: `https://github.com/${parts[0]}/${parts[1]}`,
    };
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format. Example: https://github.com/username/repository',
    };
  }
}

function getBaseUrl(settings: AppSettings): string {
  const base = (settings.apiBaseUrl || '/api').trim().replace(/\/+$/, '');
  return base || '/api';
}

function buildHeaders(settings: AppSettings): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.githubToken?.trim()) {
    headers['x-github-token'] = settings.githubToken.trim();
  }
  return headers;
}

export async function analyzeRepository(
  url: string,
  settings: AppSettings,
  onProgress: (event: AnalysisProgressEvent) => void,
  signal?: AbortSignal
): Promise<RepositoryAnalysis> {
  const baseUrl = getBaseUrl(settings);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/repo/analyze`, {
      method: 'POST',
      headers: buildHeaders(settings),
      body: JSON.stringify({ url }),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Repository analysis was cancelled.');
    }
    throw new Error(
      `Unable to reach the RepoMind backend at ${baseUrl}. Ensure the server is running and check Settings.`
    );
  }

  if (!response.ok && !response.headers.get('content-type')?.includes('text/event-stream')) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || `Backend returned status ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';

  // Support standard JSON responses for external Flask/FastAPI backends as well as SSE streams
  if (contentType.includes('application/json')) {
    const json = await response.json();
    if (json.error) {
      throw new Error(typeof json.error === 'string' ? json.error : json.error.message || 'Analysis failed.');
    }
    return json as RepositoryAnalysis;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Failed to read analysis stream from backend.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: RepositoryAnalysis | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';

    for (const chunk of lines) {
      const dataLine = chunk
        .split('\n')
        .find((line) => line.startsWith('data: '));
      if (!dataLine) continue;

      const rawJson = dataLine.slice(6).trim();
      if (!rawJson) continue;

      const event = JSON.parse(rawJson) as AnalysisProgressEvent;
      onProgress(event);

      if (event.type === 'error') {
        throw new Error(event.error?.message || 'Repository analysis failed.');
      }
      if (event.type === 'complete' && event.data) {
        finalResult = event.data;
      }
    }
  }

  if (!finalResult) {
    throw new Error('Analysis stream ended unexpectedly before completion.');
  }

  return finalResult;
}

export async function fetchRepositoryFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  settings: AppSettings
): Promise<FileContentResponse> {
  const baseUrl = getBaseUrl(settings);
  const params = new URLSearchParams({
    owner,
    repo,
    branch,
    path: filePath,
  });

  const headers: Record<string, string> = {};
  if (settings.githubToken?.trim()) {
    headers['x-github-token'] = settings.githubToken.trim();
  }

  const res = await fetch(`${baseUrl}/repo/file?${params.toString()}`, { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load file (${res.status}).`);
  }
  return data as FileContentResponse;
}

export async function askRepositoryChat(
  analysis: RepositoryAnalysis,
  history: ChatMessage[],
  question: string,
  settings: AppSettings,
  activeFile: { path: string; content: string } | null,
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = getBaseUrl(settings);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/repo/chat`, {
      method: 'POST',
      headers: buildHeaders(settings),
      body: JSON.stringify({
        repoContext: {
          fullName: analysis.metadata.fullName,
          description: analysis.metadata.description,
          primaryLanguage: analysis.metadata.primaryLanguage,
          defaultBranch: analysis.metadata.defaultBranch,
          overview: analysis.overview,
          flatPaths: analysis.flatPaths,
          keyFiles: analysis.keyFiles,
        },
        messages: history.map((m) => ({ role: m.role, content: m.content })),
        question,
        activeFile,
      }),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Request cancelled.');
    }
    throw new Error(`Unable to reach backend at ${baseUrl}.`);
  }

  if (!response.ok && !response.headers.get('content-type')?.includes('text/event-stream')) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `Chat request failed (${response.status}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await response.json();
    const answer = json.answer || json.content || json.text || '';
    onDelta(answer);
    return answer;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Unable to read chat stream.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    for (const block of events) {
      const dataLine = block
        .split('\n')
        .find((line) => line.startsWith('data: '));
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine.slice(6).trim()) as {
        type: 'delta' | 'done' | 'error';
        text?: string;
        error?: { message: string };
      };

      if (payload.type === 'error') {
        throw new Error(payload.error?.message || 'AI assistant encountered an error.');
      }
      if (payload.type === 'delta' && payload.text) {
        fullText += payload.text;
        onDelta(fullText);
      }
    }
  }

  return fullText;
}

export async function checkBackendHealth(settings: AppSettings): Promise<boolean> {
  const baseUrl = getBaseUrl(settings);
  try {
    const res = await fetch(`${baseUrl}/health`);
    return res.ok;
  } catch {
    return false;
  }
}
