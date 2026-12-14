import React, { useState } from 'react';
import { CheckCircle2, Trash2, X, AlertCircle, Server } from 'lucide-react';
import type { AppSettings } from '../types/repo';
import { checkBackendHealth } from '../services/repoApi';

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onSave,
  onClearHistory,
  onClose,
}) => {
  const [apiBaseUrl, setApiBaseUrl] = useState(settings.apiBaseUrl);
  const [githubToken, setGithubToken] = useState(settings.githubToken);
  const [healthStatus, setHealthStatus] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const [cleared, setCleared] = useState(false);

  if (!isOpen) return null;

  const handleTestConnection = async () => {
    setHealthStatus('checking');
    const ok = await checkBackendHealth({ apiBaseUrl, githubToken });
    setHealthStatus(ok ? 'ok' : 'fail');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      apiBaseUrl: apiBaseUrl.trim() || '/api',
      githubToken: githubToken.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="relative z-10 w-full max-w-md rounded-xl border border-white/[0.1] bg-[#111319] p-6"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
          <h2 id="settings-title" className="font-display text-base font-semibold text-zinc-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-5">
          <div>
            <label
              htmlFor="api-base-url"
              className="block text-sm font-medium text-zinc-200"
            >
              Backend API Endpoint
            </label>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              Defaults to the built-in <code className="font-mono text-zinc-300">/api</code> server. Point this to a Flask or FastAPI service to use an external backend.
            </p>
            <div className="mt-2 flex gap-2">
              <input
                id="api-base-url"
                type="text"
                value={apiBaseUrl}
                onChange={(e) => {
                  setApiBaseUrl(e.target.value);
                  setHealthStatus('idle');
                }}
                placeholder="/api"
                className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
              >
                <Server className="h-3.5 w-3.5" />
                <span>Test</span>
              </button>
            </div>
            {healthStatus === 'ok' && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Backend connection verified.</span>
              </p>
            )}
            {healthStatus === 'fail' && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-red-400">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Could not reach backend health endpoint.</span>
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="github-token"
              className="block text-sm font-medium text-zinc-200"
            >
              GitHub Personal Access Token (Optional)
            </label>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              Increases GitHub API rate limits from 60 to 5,000 requests/hour. Stored locally in your browser.
            </p>
            <input
              id="github-token"
              type="password"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder="ghp_..."
              className="mt-2 w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500/60 focus:outline-none"
            />
          </div>

          <div className="border-t border-white/[0.08] pt-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-zinc-200">Workspace History</div>
                <div className="text-xs text-zinc-500">
                  Clear saved repositories and chat threads
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setCleared(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/[0.06] px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/15 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{cleared ? 'Cleared' : 'Clear All'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-xs font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
