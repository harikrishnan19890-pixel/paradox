import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquareCode,
  Search,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import type {
  AppSettings,
  FileContentResponse,
  ImportantFile,
  RepoNode,
  RepositoryMetadata,
} from '../types/repo';
import { fetchRepositoryFile } from '../services/repoApi';
import { CodeBlock } from './CodeBlock';

interface FileExplorerProps {
  metadata: RepositoryMetadata;
  tree: RepoNode[];
  importantFiles: ImportantFile[];
  settings: AppSettings;
  activeFile: FileContentResponse | null;
  onSelectActiveFile: (file: FileContentResponse | null) => void;
  onAskAboutFile: (filePath: string) => void;
}

function getFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.toml') || lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    return <FileJson className="h-4 w-4 shrink-0 text-amber-400/80" />;
  }
  if (lower.endsWith('.md') || lower.endsWith('.txt') || lower === 'license') {
    return <FileText className="h-4 w-4 shrink-0 text-zinc-400" />;
  }
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.py') ||
    lower.endsWith('.go') ||
    lower.endsWith('.rs') ||
    lower.endsWith('.java')
  ) {
    return <FileCode2 className="h-4 w-4 shrink-0 text-blue-400/90" />;
  }
  return <FileType className="h-4 w-4 shrink-0 text-zinc-500" />;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function filterTreeNodes(nodes: RepoNode[], query: string): RepoNode[] {
  if (!query.trim()) return nodes;
  const q = query.trim().toLowerCase();
  const result: RepoNode[] = [];

  for (const node of nodes) {
    if (node.type === 'blob') {
      if (node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
        result.push(node);
      }
    } else if (node.children) {
      const filteredChildren = filterTreeNodes(node.children, query);
      if (filteredChildren.length > 0 || node.name.toLowerCase().includes(q)) {
        result.push({ ...node, children: filteredChildren });
      }
    }
  }
  return result;
}

export const FileExplorer: React.FC<FileExplorerProps> = ({
  metadata,
  tree,
  importantFiles,
  settings,
  activeFile,
  onSelectActiveFile,
  onAskAboutFile,
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    // Auto-expand top-level src/ or app/ if present
    for (const node of tree) {
      if (node.type === 'tree' && ['src', 'app', 'lib', 'server'].includes(node.name.toLowerCase())) {
        initial.add(node.path);
      }
    }
    return initial;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(activeFile?.path || null);
  const [fileCache, setFileCache] = useState<Record<string, FileContentResponse>>({});
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const importantMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of importantFiles) {
      map.set(item.path, item.role);
    }
    return map;
  }, [importantFiles]);

  const filteredTree = useMemo(() => filterTreeNodes(tree, searchQuery), [tree, searchQuery]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const handleOpenFile = async (filePath: string) => {
    setSelectedPath(filePath);
    setFileError(null);

    if (fileCache[filePath]) {
      onSelectActiveFile(fileCache[filePath]);
      return;
    }

    setLoadingPath(filePath);
    try {
      const data = await fetchRepositoryFile(
        metadata.owner,
        metadata.name,
        metadata.defaultBranch,
        filePath,
        settings
      );
      setFileCache((prev) => ({ ...prev, [filePath]: data }));
      onSelectActiveFile(data);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to load file content.');
      onSelectActiveFile(null);
    } finally {
      setLoadingPath(null);
    }
  };

  const renderNode = (node: RepoNode, depth: number) => {
    const isFolder = node.type === 'tree';
    const isExpanded = searchQuery.trim().length > 0 || expandedFolders.has(node.path);
    const isSelected = selectedPath === node.path;
    const isImportant = node.isImportant || importantMap.has(node.path);

    if (isFolder) {
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className="flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.04] hover:text-zinc-100"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            )}
            {isExpanded ? (
              <FolderOpen className="h-4 w-4 shrink-0 text-blue-400/80" />
            ) : (
              <Folder className="h-4 w-4 shrink-0 text-zinc-500" />
            )}
            <span className="truncate font-medium">{node.name}</span>
          </button>
          {isExpanded && node.children && (
            <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
          )}
        </div>
      );
    }

    return (
      <button
        key={node.path}
        type="button"
        onClick={() => handleOpenFile(node.path)}
        style={{ paddingLeft: `${depth * 14 + 26}px` }}
        className={`flex w-full items-center justify-between gap-2 rounded-md py-1.5 pr-2.5 text-left text-[13px] transition-colors ${
          isSelected
            ? 'bg-blue-500/15 text-blue-200'
            : isImportant
            ? 'text-zinc-100 hover:bg-white/[0.05]'
            : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {getFileIcon(node.name)}
          <span className={`truncate font-mono text-xs ${isImportant ? 'font-medium' : ''}`}>
            {node.name}
          </span>
        </span>
        {isImportant && (
          <span className="shrink-0 text-[10px] font-medium text-cyan-400/90">
            Key
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Important Files Quick Strip */}
      {importantFiles.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {importantFiles.slice(0, 6).map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => handleOpenFile(item.path)}
              className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                selectedPath === item.path
                  ? 'border-blue-500/40 bg-blue-500/10'
                  : 'border-white/[0.08] bg-[#101217] hover:border-white/[0.15] hover:bg-white/[0.03]'
              }`}
            >
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-xs font-medium text-zinc-100">
                  {item.path}
                </div>
                <div className="mt-0.5 line-clamp-1 text-xs text-zinc-400">{item.role}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Split Explorer & Code Preview */}
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#101217] md:grid-cols-12">
        {/* Left Directory Tree */}
        <div className="flex max-h-[460px] flex-col border-b border-white/[0.08] md:col-span-5 md:border-r md:border-b-0">
          <div className="border-b border-white/[0.07] p-2.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter files..."
                aria-label="Filter repository files"
                className="w-full rounded-md border border-white/[0.08] bg-[#0A0B0E] py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-blue-500/50 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {filteredTree.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-zinc-500">
                No files match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              filteredTree.map((node) => renderNode(node, 0))
            )}
          </div>
        </div>

        {/* Right File Content Inspector */}
        <div className="flex max-h-[460px] flex-col bg-[#0B0D12] md:col-span-7">
          {loadingPath ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-blue-400" />
              <p className="mt-2 font-mono text-xs">{loadingPath}</p>
            </div>
          ) : fileError ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <AlertCircle className="h-5 w-5 text-red-400" />
              <p className="mt-2 max-w-xs text-xs text-red-300">{fileError}</p>
            </div>
          ) : activeFile ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#111319] px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-medium text-zinc-100">
                    {activeFile.path}
                  </div>
                  <div className="text-[11px] text-zinc-500 tabular-nums">
                    {activeFile.language} · {formatBytes(activeFile.size)}
                    {activeFile.truncated ? ' · truncated preview' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAskAboutFile(activeFile.path)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 text-xs font-medium text-blue-300 transition-colors hover:bg-blue-500/20 whitespace-nowrap shrink-0"
                >
                  <MessageSquareCode className="h-3.5 w-3.5" />
                  <span>Ask AI about file</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                {importantMap.has(activeFile.path) && (
                  <p className="mb-2 text-xs text-cyan-300/90">
                    Role: {importantMap.get(activeFile.path)}
                  </p>
                )}
                {activeFile.isBinary ? (
                  <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-zinc-400">
                    Binary file preview is not available ({formatBytes(activeFile.size)}).
                  </div>
                ) : (
                  <CodeBlock
                    code={activeFile.content}
                    language={activeFile.language}
                    filename={activeFile.name}
                    showLineNumbers
                  />
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileCode2 className="h-7 w-7 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">Select a file to inspect</p>
              <p className="mt-1 max-w-xs text-xs leading-5 text-zinc-500">
                Click any file in the repository tree or key files list to view its source code and ask targeted AI questions.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
