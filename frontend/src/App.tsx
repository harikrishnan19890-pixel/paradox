import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  RepositoryAnalysis,
} from './types/repo';
import {
  clearAllHistory,
  deleteRepoStorage,
  loadActiveRepoId,
  loadAllChats,
  loadRecentRepos,
  loadSettings,
  saveActiveRepoId,
  saveRecentRepos,
  saveRepoChat,
  saveSettings,
} from './services/storage';
import { analyzeRepository } from './services/repoApi';
import { Sidebar } from './components/Sidebar';
import { LandingView } from './components/LandingView';
import { AnalysisLoader } from './components/AnalysisLoader';
import { RepositoryWorkspace } from './components/RepositoryWorkspace';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [recentRepos, setRecentRepos] = useState<RepositoryAnalysis[]>(() => loadRecentRepos());
  const [chatsByRepo, setChatsByRepo] = useState<Record<string, ChatMessage[]>>(() =>
    loadAllChats()
  );
  const [activeRepoId, setActiveRepoId] = useState<string | null>(() => {
    const savedId = loadActiveRepoId();
    const repos = loadRecentRepos();
    if (savedId && repos.some((r) => r.id === savedId)) {
      return savedId;
    }
    return null;
  });

  // Loading / Analysis State
  const [analyzingUrl, setAnalyzingUrl] = useState<string | null>(null);
  const [stageIndex, setStageIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState('Connecting to GitHub...');
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [lastSubmittedUrl, setLastSubmittedUrl] = useState('');

  // UI Chrome State
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    saveActiveRepoId(activeRepoId);
  }, [activeRepoId]);

  const activeRepo = recentRepos.find((r) => r.id === activeRepoId) || null;

  const startAnalysis = useCallback(
    async (repoUrl: string) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLastSubmittedUrl(repoUrl);
      setAnalyzingUrl(repoUrl);
      setStageIndex(0);
      setStatusMessage('Fetching repository information...');
      setAnalysisError(null);

      try {
        const result = await analyzeRepository(
          repoUrl,
          settings,
          (event) => {
            if (event.type === 'progress') {
              if (typeof event.stageIndex === 'number') {
                setStageIndex(event.stageIndex);
              }
              if (event.message) {
                setStatusMessage(event.message);
              }
            }
          },
          controller.signal
        );

        setRecentRepos((prev) => {
          const filtered = prev.filter((r) => r.id !== result.id);
          const next = [result, ...filtered].slice(0, 15);
          saveRecentRepos(next);
          return next;
        });

        setActiveRepoId(result.id);
        setAnalyzingUrl(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Repository analysis failed.';
        if (msg === 'Repository analysis was cancelled.') {
          setAnalyzingUrl(null);
          return;
        }
        setAnalysisError(msg);
      }
    },
    [settings]
  );

  const handleNewRepository = () => {
    abortControllerRef.current?.abort();
    setAnalyzingUrl(null);
    setAnalysisError(null);
    setActiveRepoId(null);
  };

  const handleSelectRepository = (repoId: string) => {
    abortControllerRef.current?.abort();
    setAnalyzingUrl(null);
    setAnalysisError(null);
    setActiveRepoId(repoId);
  };

  const handleDeleteRepository = (repoId: string) => {
    deleteRepoStorage(repoId);
    setRecentRepos((prev) => prev.filter((r) => r.id !== repoId));
    setChatsByRepo((prev) => {
      const next = { ...prev };
      delete next[repoId];
      return next;
    });
    if (activeRepoId === repoId) {
      setActiveRepoId(null);
    }
  };

  const handleUpdateMessages = (repoId: string, messages: ChatMessage[]) => {
    saveRepoChat(repoId, messages);
    setChatsByRepo((prev) => ({ ...prev, [repoId]: messages }));
  };

  const handleSaveSettings = (next: AppSettings) => {
    saveSettings(next);
    setSettings(next);
  };

  const handleClearAllHistory = () => {
    clearAllHistory();
    setRecentRepos([]);
    setChatsByRepo({});
    setActiveRepoId(null);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0A0B0E] text-zinc-100">
      <Sidebar
        recentRepos={recentRepos}
        activeRepoId={analyzingUrl ? null : activeRepoId}
        onNewRepository={handleNewRepository}
        onSelectRepository={handleSelectRepository}
        onDeleteRepository={handleDeleteRepository}
        onOpenSettings={() => setSettingsOpen(true)}
        isOpenMobile={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Mobile Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0D0F14] px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="inline-flex items-center gap-2 rounded-md p-1.5 text-zinc-300 hover:bg-white/[0.06]"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
            <span className="font-display text-sm font-semibold text-zinc-100">RepoMind</span>
          </button>
          {activeRepo && !analyzingUrl && (
            <span className="truncate font-mono text-xs text-zinc-400 max-w-[180px]">
              {activeRepo.metadata.fullName}
            </span>
          )}
        </div>

        {/* Main Viewport */}
        <main className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden">
          {analyzingUrl ? (
            <AnalysisLoader
              repoUrl={analyzingUrl}
              currentStageIndex={stageIndex}
              statusMessage={statusMessage}
              error={analysisError}
              onCancel={() => {
                abortControllerRef.current?.abort();
                setAnalyzingUrl(null);
                setAnalysisError(null);
              }}
              onRetry={() => startAnalysis(analyzingUrl)}
              onEditUrl={() => {
                setAnalyzingUrl(null);
                setAnalysisError(null);
                setActiveRepoId(null);
              }}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          ) : activeRepo ? (
            <RepositoryWorkspace
              key={activeRepo.id}
              analysis={activeRepo}
              messages={chatsByRepo[activeRepo.id] || []}
              settings={settings}
              onUpdateMessages={(msgs) => handleUpdateMessages(activeRepo.id, msgs)}
              onNewRepository={handleNewRepository}
            />
          ) : (
            <LandingView onAnalyze={startAnalysis} initialUrl={lastSubmittedUrl} />
          )}
        </main>
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onSave={handleSaveSettings}
        onClearHistory={handleClearAllHistory}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
