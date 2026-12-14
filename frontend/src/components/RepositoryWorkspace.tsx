import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitBranch,
  GitFork,
  Layers,
  MessageSquare,
  Monitor,
  Star,
  Terminal,
  FolderTree,
  BookOpen,
  Workflow,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  FileContentResponse,
  RepositoryAnalysis,
} from '../types/repo';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ArchitectureDiagram } from './ArchitectureDiagram';
import { FileExplorer } from './FileExplorer';
import { RepoChatbot } from './RepoChatbot';

interface RepositoryWorkspaceProps {
  analysis: RepositoryAnalysis;
  messages: ChatMessage[];
  settings: AppSettings;
  onUpdateMessages: (messages: ChatMessage[]) => void;
  onNewRepository: () => void;
}

type MobileTab = 'overview' | 'chat';

export const RepositoryWorkspace: React.FC<RepositoryWorkspaceProps> = ({
  analysis,
  messages,
  settings,
  onUpdateMessages,
  onNewRepository,
}) => {
  const [mobileTab, setMobileTab] = useState<MobileTab>('overview');
  const [chatExpanded, setChatExpanded] = useState(false);
  const [activeFile, setActiveFile] = useState<FileContentResponse | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [systemOs, setSystemOs] = useState<'windows' | 'unix'>(() =>
    typeof navigator !== 'undefined' && /win/i.test(navigator.userAgent) ? 'windows' : 'unix'
  );

  const overviewScrollRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = {
    overview: useRef<HTMLElement | null>(null),
    architecture: useRef<HTMLElement | null>(null),
    structure: useRef<HTMLElement | null>(null),
    stack: useRef<HTMLElement | null>(null),
    started: useRef<HTMLElement | null>(null),
  };

  const { metadata, techStack, gettingStarted } = analysis;

  const scrollToSection = (key: keyof typeof sectionRefs) => {
    setChatExpanded(false);
    setMobileTab('overview');
    setTimeout(() => {
      sectionRefs[key].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleReturnToOverview = () => {
    setChatExpanded(false);
    setMobileTab('overview');
    setTimeout(() => {
      overviewScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }, 40);
  };

  const handleAskAboutFile = (filePath: string) => {
    setPendingPrompt(`What is the purpose of \`${filePath}\` and how does it fit into the architecture?`);
    setMobileTab('chat');
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1800);
    } catch {
      // Ignore
    }
  };

  const stackGroups = [
    { label: 'Languages', items: techStack.languages },
    { label: 'Frameworks', items: techStack.frameworks },
    { label: 'Libraries', items: techStack.libraries },
    { label: 'Databases & Storage', items: techStack.databases },
    { label: 'Development Tools', items: techStack.tools },
  ].filter((g) => g.items && g.items.length > 0);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Repository Header */}
      <header className="shrink-0 border-b border-white/[0.08] bg-[#0D0F14] px-5 py-4 sm:px-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-sm text-zinc-400">{metadata.owner}</span>
              <span className="text-zinc-600" aria-hidden="true">/</span>
              <h1 className="font-display text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">
                {metadata.name}
              </h1>
              <span className="text-zinc-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Analyzed</span>
              </span>
            </div>

            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-400">
              {metadata.description}
            </p>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
              <span className="font-medium text-zinc-300">{metadata.primaryLanguage}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono">
                <GitBranch className="h-3 w-3" />
                {metadata.defaultBranch}
              </span>
              {metadata.license && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{metadata.license}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <a
                href={metadata.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
              >
                <span>View on GitHub</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(chatExpanded || mobileTab === 'chat') && (
              <button
                type="button"
                onClick={handleReturnToOverview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Return to Overview</span>
              </button>
            )}
            <button
              type="button"
              onClick={onNewRepository}
              className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              Analyze Another
            </button>
          </div>
        </div>

        {/* Workspace Section Nav & Mobile View Switcher */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <nav className="flex items-center gap-4 overflow-x-auto text-xs font-medium text-zinc-400">
            <button
              type="button"
              onClick={() => scrollToSection('overview')}
              className="inline-flex items-center gap-1.5 py-1 text-zinc-200 hover:text-blue-400 whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-3.5 w-3.5 text-blue-400" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('architecture')}
              className="inline-flex items-center gap-1.5 py-1 hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              <Workflow className="h-3.5 w-3.5" />
              <span>Architecture</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('structure')}
              className="inline-flex items-center gap-1.5 py-1 hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              <FolderTree className="h-3.5 w-3.5" />
              <span>Repository Structure</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('stack')}
              className="inline-flex items-center gap-1.5 py-1 hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Tech Stack</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('started')}
              className="inline-flex items-center gap-1.5 py-1 hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Getting Started</span>
            </button>
          </nav>

          {/* Mobile/Tablet View Switcher */}
          <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5 xl:hidden">
            <button
              type="button"
              onClick={() => setMobileTab('overview')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                mobileTab === 'overview'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('chat')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                mobileTab === 'chat'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              <span>Ask Your Repository</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left/Center Documentation & Code Explorer */}
        <div
          ref={overviewScrollRef}
          className={`flex-1 overflow-y-auto px-5 py-6 sm:px-8 ${
            mobileTab === 'chat' ? 'hidden xl:block' : 'block'
          } ${chatExpanded ? 'xl:hidden' : ''}`}
        >
          <div className="mx-auto max-w-4xl space-y-10 pb-12">
            {/* Repository Metadata Grid */}
            <section aria-label="Repository Metadata">
              <div className="grid grid-cols-2 divide-y divide-white/[0.08] overflow-hidden rounded-xl border border-white/[0.08] bg-[#101217] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="p-4">
                  <div className="text-xs text-zinc-500">Primary Language</div>
                  <div className="mt-1 font-display text-base font-semibold text-zinc-100">
                    {metadata.primaryLanguage}
                  </div>
                  {metadata.languagesBreakdown.length > 1 && (
                    <div className="mt-1 truncate text-[11px] text-zinc-500 tabular-nums">
                      {metadata.languagesBreakdown
                        .slice(0, 2)
                        .map((l) => `${l.name} ${l.percentage}%`)
                        .join(' · ')}
                    </div>
                  )}
                </div>

                <div className="p-4">
                  <div className="text-xs text-zinc-500">Repository Size</div>
                  <div className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
                    {metadata.totalFiles.toLocaleString()} files
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                    {metadata.totalFolders.toLocaleString()} folders
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-zinc-500">Frameworks Detected</div>
                  <div className="mt-1 truncate font-display text-base font-semibold text-zinc-100">
                    {techStack.frameworks[0] || techStack.libraries[0] || 'Standard Library'}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-zinc-500">
                    {techStack.frameworks.length + techStack.libraries.length} packages detected
                  </div>
                </div>

                <div className="p-4">
                  {metadata.stars > 0 || metadata.forks > 0 || metadata.openIssues > 0 ? (
                    <>
                      <div className="text-xs text-zinc-500">Community</div>
                      <div className="mt-1 flex items-center gap-3 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3.5 w-3.5 text-amber-400" />
                          {metadata.stars.toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1 text-zinc-300">
                          <GitFork className="h-3.5 w-3.5 text-zinc-500" />
                          {metadata.forks.toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                        {metadata.openIssues.toLocaleString()} open issues
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs text-zinc-500">Ingestion Mode</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-emerald-400">
                        Shallow Git Clone
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500">
                        {metadata.license ? `${metadata.license} · ` : ''}0 REST API calls
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* AI-Generated Overview */}
            <section ref={sectionRefs.overview} className="scroll-mt-6">
              <div className="mb-4 flex items-center justify-between border-b border-white/[0.08] pb-3">
                <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-50">
                  AI-Generated Overview
                </h2>
                <span className="text-xs text-zinc-500">
                  Generated from source code &amp; structure
                </span>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#101217] p-6">
                <MarkdownRenderer content={analysis.overview} />
              </div>
            </section>

            {/* Architecture & Workflow Diagram */}
            <section ref={sectionRefs.architecture} className="scroll-mt-6">
              <div className="mb-4 flex items-center justify-between border-b border-white/[0.08] pb-3">
                <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-50">
                  Architecture &amp; Workflow Diagram
                </h2>
                <span className="text-xs text-zinc-500">
                  Interactive system &amp; data-flow graph
                </span>
              </div>
              <ArchitectureDiagram
                diagram={analysis.architectureDiagram}
                repoName={metadata.name}
              />
            </section>

            {/* Repository Structure */}
            <section ref={sectionRefs.structure} className="scroll-mt-6">
              <div className="mb-4 flex items-center justify-between border-b border-white/[0.08] pb-3">
                <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-50">
                  Repository Structure
                </h2>
                <span className="font-mono text-xs text-zinc-500 tabular-nums">
                  {metadata.totalFiles.toLocaleString()} files
                </span>
              </div>
              <FileExplorer
                metadata={metadata}
                tree={analysis.tree}
                importantFiles={analysis.importantFiles}
                settings={settings}
                activeFile={activeFile}
                onSelectActiveFile={setActiveFile}
                onAskAboutFile={handleAskAboutFile}
              />
            </section>

            {/* Technology Stack */}
            <section ref={sectionRefs.stack} className="scroll-mt-6">
              <div className="mb-4 border-b border-white/[0.08] pb-3">
                <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-50">
                  Technology Stack
                </h2>
              </div>

              {stackGroups.length === 0 ? (
                <p className="text-sm text-zinc-500">No external frameworks detected.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-[#101217] p-6 sm:grid-cols-2">
                  {stackGroups.map((group) => (
                    <div key={group.label}>
                      <h3 className="text-xs font-medium text-zinc-400">{group.label}</h3>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {group.items.map((tech) => (
                          <span
                            key={tech}
                            className="inline-flex items-center rounded-md border border-white/[0.09] bg-[#161922] px-2.5 py-1 font-mono text-xs text-zinc-200"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Getting Started / Run on Your System */}
            <section ref={sectionRefs.started} className="scroll-mt-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
                <div>
                  <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-50">
                    Getting Started &amp; System Setup
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Step-by-step instructions to clone, configure, and run on your machine
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
                  <button
                    type="button"
                    onClick={() => setSystemOs('windows')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      systemOs === 'windows'
                        ? 'bg-blue-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Monitor className="h-3 w-3" />
                    <span>Windows (PowerShell)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSystemOs('unix')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      systemOs === 'unix'
                        ? 'bg-blue-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Terminal className="h-3 w-3" />
                    <span>macOS / Linux</span>
                  </button>
                </div>
              </div>

              <div className="space-y-6 rounded-xl border border-white/[0.08] bg-[#101217] p-6">
                {/* Clone Command */}
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">1. Clone Repository</h3>
                  {(() => {
                    const cloneCmd =
                      gettingStarted.cloneCommand?.trim() ||
                      `git clone ${metadata.url}.git && cd ${metadata.name}`;
                    const displayCloneCmd =
                      systemOs === 'windows'
                        ? cloneCmd.replace(' && ', '; ')
                        : cloneCmd;
                    return (
                      <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B0D12] px-3.5 py-2.5">
                        <code className="overflow-x-auto font-mono text-xs text-zinc-200">
                          {displayCloneCmd}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyCommand(displayCloneCmd)}
                          className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 shrink-0"
                          aria-label="Copy clone command"
                        >
                          {copiedCmd === displayCloneCmd ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {/* Step-by-Step System Instructions */}
                {gettingStarted.systemSteps && gettingStarted.systemSteps.length > 0 && (
                  <div className="border-t border-white/[0.07] pt-5">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Step-by-Step Instructions ({systemOs === 'windows' ? 'Windows PowerShell' : 'macOS / Linux'})
                    </h3>
                    <ol className="mt-3 space-y-3">
                      {gettingStarted.systemSteps.map((step, idx) => {
                        const cmdToUse =
                          systemOs === 'windows' && step.windowsCommand?.trim()
                            ? step.windowsCommand.trim()
                            : step.command?.trim() || '';
                        return (
                          <li
                            key={idx}
                            className="rounded-lg border border-white/[0.08] bg-[#0D0F14] p-4"
                          >
                            <div className="flex items-start gap-3">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-blue-500/30 bg-blue-500/15 font-mono text-xs font-semibold text-blue-300">
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-zinc-100">
                                  {step.title}
                                </div>
                                <p className="mt-1 text-xs leading-5 text-zinc-400">
                                  {step.description}
                                </p>
                                {cmdToUse && (
                                  <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B0D12] px-3 py-2">
                                    <code className="overflow-x-auto font-mono text-xs text-zinc-200">
                                      {cmdToUse}
                                    </code>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyCommand(cmdToUse)}
                                      className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 shrink-0"
                                      aria-label={`Copy ${step.title} command`}
                                    >
                                      {copiedCmd === cmdToUse ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                )}
                                {step.notes && (
                                  <p className="mt-2 text-[11px] leading-5 text-zinc-500">
                                    Note: {step.notes}
                                  </p>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Prerequisites & Dependencies */}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">Prerequisites</h3>
                    {gettingStarted.prerequisites.length > 0 ? (
                      <ul className="mt-2.5 space-y-1.5 text-sm text-zinc-300">
                        {gettingStarted.prerequisites.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-blue-400" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-zinc-400">Standard runtime for {metadata.primaryLanguage}.</p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">Dependencies</h3>
                    <p className="mt-2.5 text-sm leading-6 text-zinc-300">
                      {gettingStarted.dependenciesSummary ||
                        'Install project dependencies using the package manager configured in the repository.'}
                    </p>
                  </div>
                </div>

                {/* Installation Commands */}
                {gettingStarted.installation.length > 0 && (
                  <div className="border-t border-white/[0.07] pt-5">
                    <h3 className="text-sm font-semibold text-zinc-100">Installation</h3>
                    <div className="mt-3 space-y-2">
                      {gettingStarted.installation.map((step, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B0D12] px-3.5 py-2.5"
                        >
                          <code className="overflow-x-auto font-mono text-xs text-zinc-200">
                            {step}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyCommand(step)}
                            className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 shrink-0"
                            aria-label="Copy command"
                          >
                            {copiedCmd === step ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Environment Variables */}
                {gettingStarted.envVariables.length > 0 && (
                  <div className="border-t border-white/[0.07] pt-5">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Environment Configuration
                    </h3>
                    <div className="mt-3 overflow-x-auto rounded-lg border border-white/[0.08]">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] bg-white/[0.02] text-zinc-400">
                            <th className="px-3.5 py-2.5 font-medium">Variable</th>
                            <th className="px-3.5 py-2.5 font-medium">Description</th>
                            <th className="px-3.5 py-2.5 font-medium text-right">Requirement</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {gettingStarted.envVariables.map((env) => (
                            <tr key={env.name}>
                              <td className="px-3.5 py-2.5 font-mono text-cyan-300">{env.name}</td>
                              <td className="px-3.5 py-2.5 text-zinc-300">{env.description}</td>
                              <td className="px-3.5 py-2.5 text-right text-zinc-400">
                                {env.required ? 'Required' : 'Optional'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Run Commands */}
                {gettingStarted.runCommands.length > 0 && (
                  <div className="border-t border-white/[0.07] pt-5">
                    <h3 className="text-sm font-semibold text-zinc-100">Run Locally</h3>
                    <div className="mt-3 space-y-2.5">
                      {gettingStarted.runCommands.map((cmd, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0B0D12] px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] text-zinc-500">{cmd.label}</div>
                            <code className="mt-0.5 block overflow-x-auto font-mono text-xs text-zinc-100">
                              {cmd.command}
                            </code>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyCommand(cmd.command)}
                            className="rounded p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 shrink-0"
                            aria-label={`Copy ${cmd.label}`}
                          >
                            {copiedCmd === cmd.command ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Verification & Troubleshooting */}
                {((gettingStarted.verificationSteps && gettingStarted.verificationSteps.length > 0) ||
                  (gettingStarted.troubleshootingNotes &&
                    gettingStarted.troubleshootingNotes.length > 0)) && (
                  <div className="grid grid-cols-1 gap-6 border-t border-white/[0.07] pt-5 md:grid-cols-2">
                    {gettingStarted.verificationSteps &&
                      gettingStarted.verificationSteps.length > 0 && (
                        <div>
                          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            <span>Verify It Works</span>
                          </h3>
                          <ul className="mt-2.5 space-y-1.5 text-xs leading-5 text-zinc-300">
                            {gettingStarted.verificationSteps.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-emerald-400" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    {gettingStarted.troubleshootingNotes &&
                      gettingStarted.troubleshootingNotes.length > 0 && (
                        <div>
                          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                            <AlertCircle className="h-4 w-4 text-amber-400" />
                            <span>System Notes &amp; Troubleshooting</span>
                          </h3>
                          <ul className="mt-2.5 space-y-1.5 text-xs leading-5 text-zinc-300">
                            {gettingStarted.troubleshootingNotes.map((note, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-400" />
                                <span>{note}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>

        {/* Right Docked Chatbot ("Ask Your Repository") */}
        <aside
          className={`flex-col border-l border-white/[0.08] bg-[#0D0F14] ${
            mobileTab === 'chat'
              ? 'flex w-full xl:w-[440px]'
              : 'hidden xl:flex xl:w-[440px] 2xl:w-[480px]'
          } ${chatExpanded ? 'xl:w-full xl:flex-1 xl:border-l-0' : 'shrink-0'}`}
        >
          <RepoChatbot
            analysis={analysis}
            messages={messages}
            settings={settings}
            activeFile={activeFile}
            pendingPrompt={pendingPrompt}
            onClearPendingPrompt={() => setPendingPrompt(null)}
            onUpdateMessages={onUpdateMessages}
            isExpanded={chatExpanded}
            onToggleExpand={() => setChatExpanded((prev) => !prev)}
          />
        </aside>
      </div>
    </div>
  );
};
