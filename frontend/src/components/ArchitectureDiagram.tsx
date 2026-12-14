import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  RotateCcw,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CodeBlock } from './CodeBlock';

interface ArchitectureDiagramProps {
  diagram?: string;
  repoName: string;
}

let mermaidInitialized = false;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'strict',
    fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    flowchart: {
      curve: 'basis',
      padding: 16,
      htmlLabels: false,
    },
    themeVariables: {
      darkMode: true,
      background: '#0B0D12',
      primaryColor: '#172554',
      primaryTextColor: '#E4E4E7',
      primaryBorderColor: '#3B82F6',
      lineColor: '#60A5FA',
      secondaryColor: '#161922',
      tertiaryColor: '#111319',
      clusterBkg: '#11141C',
      clusterBorder: '#27272A',
      edgeLabelBackground: '#101217',
    },
  });
  mermaidInitialized = true;
}

export const ArchitectureDiagram: React.FC<ArchitectureDiagramProps> = ({
  diagram,
  repoName,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [viewMode, setViewMode] = useState<'diagram' | 'source'>('diagram');
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

  const trimmed = (diagram || '').trim();

  useEffect(() => {
    let cancelled = false;
    if (!trimmed) {
      setSvgMarkup('');
      setRenderError(null);
      return;
    }

    const renderDiagram = async () => {
      try {
        ensureMermaidInitialized();
        const uniqueRenderId = `repomind-arch-${reactId}-${Date.now()}`;
        const { svg } = await mermaid.render(uniqueRenderId, trimmed);
        if (!cancelled) {
          setSvgMarkup(svg);
          setRenderError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvgMarkup('');
          setRenderError(
            err instanceof Error ? err.message : 'Unable to render Mermaid architecture diagram.'
          );
        }
      }
    };

    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [trimmed, reactId]);

  if (!trimmed) {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#101217] p-6 text-sm text-zinc-400">
        No architecture diagram was stored for this cached analysis. Re-analyze the repository to generate an interactive workflow diagram.
      </div>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmed);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadSvg = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${repoName.replace(/[^a-zA-Z0-9._-]/g, '_')}-architecture.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#101217]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0D0F14] px-4 py-2.5">
        <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('diagram')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              viewMode === 'diagram'
                ? 'bg-blue-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Workflow className="h-3.5 w-3.5" />
            <span>Workflow Diagram</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('source')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              viewMode === 'source'
                ? 'bg-blue-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Mermaid Source</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {viewMode === 'diagram' && svgMarkup && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                className="rounded-md border border-white/[0.08] p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                title="Zoom out"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-mono text-[11px] text-zinc-400 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
                className="rounded-md border border-white/[0.08] p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                title="Zoom in"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded-md border border-white/[0.08] p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                title="Reset zoom"
                aria-label="Reset zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <Download className="h-3.5 w-3.5" />
                <span>SVG</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {viewMode === 'source' ? (
        <div className="p-4">
          <CodeBlock code={trimmed} language="mermaid" filename="architecture.mmd" />
        </div>
      ) : renderError ? (
        <div className="p-5 space-y-3">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] p-3 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <div>
              <div className="font-medium">Mermaid render warning</div>
              <div className="mt-0.5 text-amber-200/80">{renderError}</div>
            </div>
          </div>
          <CodeBlock code={trimmed} language="mermaid" filename="architecture.mmd" />
        </div>
      ) : svgMarkup ? (
        <div className="overflow-auto bg-[#0B0D12] p-6 max-h-[560px]">
          <div
            className="inline-block min-w-full origin-top-left transition-transform duration-150 [&_svg]:mx-auto [&_svg]:max-w-none"
            style={{ transform: `scale(${zoom})` }}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>
      ) : (
        <div className="flex h-48 items-center justify-center text-xs text-zinc-500">
          Rendering architecture diagram...
        </div>
      )}
    </div>
  );
};
