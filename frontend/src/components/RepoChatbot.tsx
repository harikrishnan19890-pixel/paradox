import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Eraser,
  FileCode2,
  Maximize2,
  Minimize2,
  Sparkles,
  User,
  AlertCircle,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  FileContentResponse,
  RepositoryAnalysis,
} from '../types/repo';
import { askRepositoryChat } from '../services/repoApi';
import { MarkdownRenderer } from './MarkdownRenderer';

interface RepoChatbotProps {
  analysis: RepositoryAnalysis;
  messages: ChatMessage[];
  settings: AppSettings;
  activeFile: FileContentResponse | null;
  pendingPrompt: string | null;
  onClearPendingPrompt: () => void;
  onUpdateMessages: (messages: ChatMessage[]) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export const RepoChatbot: React.FC<RepoChatbotProps> = ({
  analysis,
  messages,
  settings,
  activeFile,
  pendingPrompt,
  onClearPendingPrompt,
  onUpdateMessages,
  isExpanded,
  onToggleExpand,
}) => {
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent, isGenerating]);

  // Cancel any in-flight stream when switching repositories
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, [analysis.id]);

  // Handle "Ask AI about file" trigger from FileExplorer
  useEffect(() => {
    if (pendingPrompt) {
      setInput(pendingPrompt);
      onClearPendingPrompt();
      textareaRef.current?.focus();
    }
  }, [pendingPrompt, onClearPendingPrompt]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || isGenerating) return;

    setChatError(null);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    const userMsg: ChatMessage = {
      id: `${Date.now()}-user`,
      role: 'user',
      content: question,
      timestamp: new Date().toISOString(),
      referencedFile: activeFile?.path,
    };

    const updatedHistory = [...messages, userMsg];
    onUpdateMessages(updatedHistory);
    setIsGenerating(true);
    setStreamingContent('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const fileContext =
        activeFile && !activeFile.isBinary
          ? { path: activeFile.path, content: activeFile.content }
          : null;

      const finalText = await askRepositoryChat(
        analysis,
        messages,
        question,
        settings,
        fileContext,
        (partial) => setStreamingContent(partial),
        controller.signal
      );

      const assistantMsg: ChatMessage = {
        id: `${Date.now()}-assistant`,
        role: 'assistant',
        content: finalText || 'I could not generate a response for that question.',
        timestamp: new Date().toISOString(),
      };

      onUpdateMessages([...updatedHistory, assistantMsg]);
    } catch (err) {
      if ((err as Error)?.message !== 'Request cancelled.') {
        setChatError(
          err instanceof Error ? err.message : 'Unable to generate a response. Please try again.'
        );
      }
    } finally {
      setIsGenerating(false);
      setStreamingContent('');
      abortRef.current = null;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendQuestion(input);
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setIsGenerating(false);
    setStreamingContent('');
    setChatError(null);
    onUpdateMessages([]);
  };

  const suggested = analysis.suggestedQuestions.slice(0, 5);

  return (
    <div className="flex h-full flex-col">
      {/* Chatbot Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-blue-400" />
          <h2 className="font-display text-sm font-semibold text-zinc-100 truncate">
            Ask Your Repository
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 whitespace-nowrap"
              title="Clear conversation"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            className="hidden xl:inline-flex rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label={isExpanded ? 'Dock chat panel' : 'Expand chat panel'}
            title={isExpanded ? 'Return to split view' : 'Expand chat'}
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Message Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className={`mx-auto space-y-5 ${isExpanded ? 'max-w-3xl' : ''}`}>
          {messages.length === 0 && !isGenerating ? (
            <div className="py-6">
              <div className="rounded-xl border border-white/[0.08] bg-[#111319] p-4">
                <p className="text-sm font-medium text-zinc-100">
                  Ready to explore <span className="font-mono text-blue-400">{analysis.metadata.fullName}</span>
                </p>
                <p className="mt-1.5 text-xs leading-5 text-zinc-400">
                  Ask about architecture, execution flow, specific modules, dependencies, or how to implement new features.
                </p>
              </div>

              <div className="mt-5">
                <div className="mb-2.5 text-xs font-medium text-zinc-500">
                  Suggested questions
                </div>
                <div className="space-y-2">
                  {suggested.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendQuestion(q)}
                      className="block w-full rounded-lg border border-white/[0.08] bg-[#101217] px-3.5 py-2.5 text-left text-xs leading-5 text-zinc-300 transition-colors hover:border-blue-500/40 hover:bg-blue-500/[0.06] hover:text-zinc-100"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/10 text-blue-400">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                  )}

                  <div
                    className={`min-w-0 max-w-[88%] rounded-xl px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-blue-600/20 border border-blue-500/30 text-zinc-100'
                        : 'border border-white/[0.08] bg-[#111319] text-zinc-200'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <div className="text-sm leading-6 whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    ) : (
                      <MarkdownRenderer content={msg.content} compact />
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-zinc-300">
                      <User className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              ))}

              {/* Active Streaming or Typing Indicator */}
              {isGenerating && (
                <div className="flex gap-3 justify-start">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/10 text-blue-400">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 max-w-[88%] rounded-xl border border-white/[0.08] bg-[#111319] px-4 py-3">
                    {streamingContent ? (
                      <MarkdownRenderer content={streamingContent} compact />
                    ) : (
                      <div className="flex items-center gap-1.5 py-1.5 text-xs text-zinc-400">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-400 [animation-delay:-0.2s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-400 [animation-delay:-0.1s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-400" />
                        <span className="ml-1.5">Analyzing codebase context...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {chatError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/[0.07] p-3 text-xs text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{chatError}</span>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Chat Composer */}
      <div className="shrink-0 border-t border-white/[0.08] bg-[#0D0F14] p-3.5">
        <div className={`mx-auto ${isExpanded ? 'max-w-3xl' : ''}`}>
          {activeFile && !activeFile.isBinary && (
            <div className="mb-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
              <FileCode2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
              <span className="truncate font-mono">
                Focused file: {activeFile.path}
              </span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion(input);
            }}
            className="flex items-end gap-2 rounded-xl border border-white/[0.1] bg-[#111319] p-2 focus-within:border-blue-500/50"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder="Ask anything about this repository..."
              aria-label="Ask a question about this repository"
              disabled={isGenerating}
              className="max-h-36 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!input.trim() || isGenerating}
              aria-label="Send message"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-white/[0.07] disabled:text-zinc-500"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-zinc-500">
            <span>Enter to send · Shift + Enter for new line</span>
          </div>
        </div>
      </div>
    </div>
  );
};
