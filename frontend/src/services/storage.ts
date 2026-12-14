import type { AppSettings, ChatMessage, RepositoryAnalysis } from '../types/repo';

const REPOS_KEY = 'repomind_recent_repos_v1';
const CHATS_KEY = 'repomind_chat_history_v1';
const SETTINGS_KEY = 'repomind_settings_v1';
const ACTIVE_REPO_KEY = 'repomind_active_repo_id_v1';

const DEFAULT_SETTINGS: AppSettings = {
  apiBaseUrl: '/api',
  githubToken: '',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      apiBaseUrl: parsed.apiBaseUrl?.trim() || '/api',
      githubToken: parsed.githubToken || '',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadRecentRepos(): RepositoryAnalysis[] {
  try {
    const raw = localStorage.getItem(REPOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentRepos(repos: RepositoryAnalysis[]): void {
  try {
    localStorage.setItem(REPOS_KEY, JSON.stringify(repos.slice(0, 15)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadActiveRepoId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_REPO_KEY);
  } catch {
    return null;
  }
}

export function saveActiveRepoId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_REPO_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_REPO_KEY);
    }
  } catch {
    // Ignore
  }
}

export function loadAllChats(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRepoChat(repoId: string, messages: ChatMessage[]): void {
  try {
    const all = loadAllChats();
    all[repoId] = messages;
    localStorage.setItem(CHATS_KEY, JSON.stringify(all));
  } catch {
    // Ignore
  }
}

export function deleteRepoStorage(repoId: string): void {
  try {
    const repos = loadRecentRepos().filter((r) => r.id !== repoId);
    saveRecentRepos(repos);
    const allChats = loadAllChats();
    delete allChats[repoId];
    localStorage.setItem(CHATS_KEY, JSON.stringify(allChats));
  } catch {
    // Ignore
  }
}

export function clearAllHistory(): void {
  try {
    localStorage.removeItem(REPOS_KEY);
    localStorage.removeItem(CHATS_KEY);
    localStorage.removeItem(ACTIVE_REPO_KEY);
  } catch {
    // Ignore
  }
}
