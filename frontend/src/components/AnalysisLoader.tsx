import React from 'react';
import {
  AlertTriangle,
  Check,
  Github,
  Loader2,
  RefreshCw,
  Settings,
  ArrowLeft,
} from 'lucide-react';
import type { AnalysisStageId } from '../types/repo';

interface AnalysisLoaderProps {
  repoUrl: string;
  currentStageIndex: number;
  statusMessage: string;
  error: string | null;
  onCancel: () => void;
  onRetry: () => void;
  onEditUrl: () => void;
  onOpenSettings: () => void;
}

const STAGES: { id: AnalysisStageId; label: string }[] = [
  { id: 'fetching_info', label: 'Fetching repository information' },
  { id: 'exploring_structure', label: 'Exploring repository structure' },
  { id: 'analyzing_code', label: 'Analyzing source code' },
  { id: 'generating_overview', label: 'Generating project overview' },
  { id: 'preparing_assistant', label: 'Preparing AI assistant' },
];

export const AnalysisLoader: React.FC<AnalysisLoaderProps> = ({
  repoUrl,
  currentStageIndex,
  statusMessage,
  error,
  onCancel,
  onRetry,
  onEditUrl,
  onOpenSettings,
}) => {
  const repoName = repoUrl.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '');
  const progressPercent = error
    ? Math.max(12, Math.round((currentStageIndex / STAGES.length) * 100))
    : Math.min(95, Math.round(((currentStageIndex + 0.6) / STAGES.length) * 100));

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-lg rounded-xl border border-white/[0.08] bg-[#101217] p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04]">
            <Github className="h-5 w-5 text-zinc-200" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-zinc-100 truncate">
              {error ? 'Repository analysis failed' : 'Analyzing repository'}
            </h2>
            <p className="font-mono text-xs text-zinc-400 truncate">{repoName}</p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-6">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`h-full transition-all duration-300 ${
                error ? 'bg-red-500/80' : 'bg-blue-500'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Stages Checklist */}
        <ol className="mt-6 space-y-3">
          {STAGES.map((stage, index) => {
            const isDone = !error && index < currentStageIndex;
            const isCurrent = !error && index === currentStageIndex;
            const isFailedHere = Boolean(error) && index === currentStageIndex;

            return (
              <li
                key={stage.id}
                className={`flex items-center gap-3 text-sm ${
                  isDone
                    ? 'text-zinc-300'
                    : isCurrent
                    ? 'text-zinc-100 font-medium'
                    : isFailedHere
                    ? 'text-red-400 font-medium'
                    : 'text-zinc-500'
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  {isDone ? (
                    <Check className="h-4 w-4 text-emerald-400" />
                  ) : isCurrent ? (
                    <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                  ) : isFailedHere ? (
                    <AlertTriangle className="h-4 w-4 text-red-400" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
                  )}
                </span>
                <span>{stage.label}</span>
              </li>
            );
          })}
        </ol>

        {error ? (
          <div className="mt-6 rounded-lg border border-red-500/25 bg-red-500/[0.06] p-4">
            <p className="text-sm leading-6 text-red-300">{error}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onEditUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Change URL</span>
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] whitespace-nowrap"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 flex items-center justify-between border-t border-white/[0.07] pt-4">
            <span className="truncate text-xs text-zinc-400 pr-4">{statusMessage}</span>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
