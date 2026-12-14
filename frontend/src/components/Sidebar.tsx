import React from 'react';
import { Github, Plus, Settings, Trash2, X } from 'lucide-react';
import type { RepositoryAnalysis } from '../types/repo';

interface SidebarProps {
  recentRepos: RepositoryAnalysis[];
  activeRepoId: string | null;
  onNewRepository: () => void;
  onSelectRepository: (repoId: string) => void;
  onDeleteRepository: (repoId: string) => void;
  onOpenSettings: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  recentRepos,
  activeRepoId,
  onNewRepository,
  onSelectRepository,
  onDeleteRepository,
  onOpenSettings,
  isOpenMobile,
  onCloseMobile,
}) => {
  const sidebarContent = (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-white/[0.08] bg-[#101217]">
      {/* Brand Header */}
      <div className="flex h-14 items-center justify-between border-b border-white/[0.07] px-4">
        <button
          type="button"
          onClick={() => {
            onNewRepository();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600/15 border border-blue-500/30 text-blue-400">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-4 w-4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 3H5a2 2 0 0 0-2 2v4" />
              <path d="M15 3h4a2 2 0 0 1 2 2v4" />
              <path d="M9 21H5a2 2 0 0 1-2-2v-4" />
              <path d="M15 21h4a2 2 0 0 0 2-2v-4" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </span>
          <span className="font-display text-base font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
            RepoMind
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action */}
      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            onNewRepository();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2.5 text-sm font-medium text-zinc-100 transition-colors hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap"
        >
          <Plus className="h-4 w-4 text-blue-400 shrink-0" />
          <span>New Repository</span>
        </button>
      </div>

      {/* Recent Repositories */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <div className="mb-2 px-2 text-xs font-medium text-zinc-500">
          Recent repositories
        </div>

        {recentRepos.length === 0 ? (
          <div className="px-2 py-4 text-xs leading-5 text-zinc-500">
            Analyzed repositories will appear here for quick switching.
          </div>
        ) : (
          <ul className="space-y-1">
            {recentRepos.map((repo) => {
              const isActive = repo.id === activeRepoId;
              return (
                <li key={repo.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectRepository(repo.id);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 pr-8 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      isActive
                        ? 'bg-blue-500/12 text-zinc-100 border border-blue-500/25'
                        : 'text-zinc-400 border border-transparent hover:bg-white/[0.04] hover:text-zinc-200'
                    }`}
                  >
                    <Github
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-blue-400' : 'text-zinc-500 group-hover:text-zinc-300'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium leading-5">
                        {repo.metadata.fullName}
                      </div>
                      <div className="truncate text-[11px] text-zinc-500 tabular-nums">
                        {repo.metadata.primaryLanguage} · {repo.metadata.totalFiles} files
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRepository(repo.id);
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-white/[0.08] hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
                    aria-label={`Remove ${repo.metadata.fullName}`}
                    title="Remove from recent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Settings */}
      <div className="border-t border-white/[0.07] p-3">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap"
        >
          <Settings className="h-4 w-4 shrink-0 text-zinc-500" />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>

      {/* Mobile slide-over drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
