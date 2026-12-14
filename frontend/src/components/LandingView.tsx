import React, { useState } from 'react';
import { ArrowRight, Github, AlertCircle } from 'lucide-react';
import { validateGitHubUrl } from '../services/repoApi';

interface LandingViewProps {
  onAnalyze: (url: string) => void;
  initialUrl?: string;
}

const EXAMPLE_REPOS = [
  'https://github.com/tiangolo/fastapi',
  'https://github.com/vercel/swr',
  'https://github.com/pallets/flask',
];

export const LandingView: React.FC<LandingViewProps> = ({ onAnalyze, initialUrl = '' }) => {
  const [url, setUrl] = useState(initialUrl);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateGitHubUrl(url);
    if (!check.valid || !check.normalized) {
      setValidationError(check.error || 'Please enter a valid GitHub repository URL.');
      return;
    }
    setValidationError(null);
    onAnalyze(check.normalized);
  };

  const handleExampleClick = (exampleUrl: string) => {
    setUrl(exampleUrl);
    setValidationError(null);
    onAnalyze(exampleUrl);
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 sm:px-10">
      <div className="w-full max-w-2xl">
        <div className="text-center">
          <h1
            className="font-display text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            Understand any codebase.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-zinc-400 sm:text-lg">
            Explore GitHub repositories, understand their architecture, and ask questions about their code using AI.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-10" noValidate>
          <div
            className={`flex flex-col gap-2 rounded-xl border bg-[#111319] p-2 transition-colors sm:flex-row sm:items-center ${
              validationError
                ? 'border-red-500/60 focus-within:border-red-500'
                : 'border-white/[0.1] focus-within:border-blue-500/60'
            }`}
          >
            <div className="relative flex flex-1 items-center">
              <Github className="pointer-events-none absolute left-3.5 h-5 w-5 text-zinc-500" />
              <input
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="https://github.com/username/repository"
                aria-label="GitHub Repository URL"
                className="w-full bg-transparent py-2.5 pr-3 pl-11 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                autoFocus
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap shrink-0"
            >
              <span>Analyze Repository</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {validationError && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 text-sm text-red-400"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-zinc-500">
          <span>Try a repository:</span>
          {EXAMPLE_REPOS.map((repoUrl) => {
            const label = repoUrl.replace('https://github.com/', '');
            return (
              <button
                key={repoUrl}
                type="button"
                onClick={() => handleExampleClick(repoUrl)}
                className="font-mono text-zinc-400 underline decoration-white/15 underline-offset-4 transition-colors hover:text-blue-400 hover:decoration-blue-400/50 whitespace-nowrap"
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
