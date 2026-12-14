import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  filename?: string;
}

const KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function',
  'async', 'await', 'return', 'if', 'else', 'for', 'while', 'switch', 'case',
  'break', 'continue', 'try', 'catch', 'finally', 'throw', 'new', 'class',
  'extends', 'implements', 'interface', 'type', 'enum', 'public', 'private',
  'protected', 'readonly', 'def', 'self', 'None', 'True', 'False', 'elif',
  'with', 'as', 'pass', 'raise', 'yield', 'lambda', 'in', 'is', 'not', 'and',
  'or', 'struct', 'impl', 'fn', 'pub', 'use', 'mod', 'crate', 'package',
  'func', 'go', 'defer', 'chan', 'select', 'true', 'false', 'null', 'undefined',
]);

function highlightLine(line: string): React.ReactNode[] {
  // Simple, fast, safe token highlighter for comments, strings, numbers, and keywords
  const tokens: React.ReactNode[] = [];
  const regex = /(\/\/.*$|#.*$|`[^`]*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('//') || token.startsWith('#')) {
      tokens.push(
        <span key={keyIdx++} className="text-zinc-500 italic">
          {token}
        </span>
      );
    } else if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith('`')
    ) {
      tokens.push(
        <span key={keyIdx++} className="text-emerald-300/90">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      tokens.push(
        <span key={keyIdx++} className="text-amber-300/90">
          {token}
        </span>
      );
    } else if (KEYWORDS.has(token)) {
      tokens.push(
        <span key={keyIdx++} className="text-blue-400 font-medium">
          {token}
        </span>
      );
    } else {
      tokens.push(token);
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }

  return tokens.length > 0 ? tokens : ['\u00A0'];
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  language = 'text',
  showLineNumbers = false,
  filename,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const lines = code.replace(/\n$/, '').split('\n');

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0D0F14]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#12151C] px-3.5 py-2">
        <span className="font-mono text-xs text-zinc-400 truncate">
          {filename || language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap shrink-0"
          aria-label="Copy code"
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
      <div className="overflow-x-auto p-3.5 text-[13px] leading-6 font-mono text-zinc-200">
        {showLineNumbers ? (
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-white/[0.02]">
                  <td className="select-none pr-4 text-right text-xs text-zinc-600 tabular-nums w-10 align-top">
                    {i + 1}
                  </td>
                  <td className="whitespace-pre align-top">{highlightLine(line)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <pre className="m-0">
            <code>
              {lines.map((line, i) => (
                <div key={i} className="min-h-[1.5rem]">
                  {highlightLine(line)}
                </div>
              ))}
            </code>
          </pre>
        )}
      </div>
    </div>
  );
};
