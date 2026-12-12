'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Loader2,
  Lock,
  Send,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type { Incident, IncidentChatMessageItem } from '@/lib/types';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { cn, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { MarkdownPostMortem } from './MarkdownPostMortem';

const MAX_MESSAGE_LENGTH = 2000;

export interface IncidentAiChatProps {
  incident: Incident;
  onMessageCountChange?: (count: number) => void;
  className?: string;
}

export function IncidentAiChat({
  incident,
  onMessageCountChange,
  className,
}: IncidentAiChatProps) {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const [messages, setMessages] = useState<IncidentChatMessageItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const quickPrompts = useMemo(() => {
    const prompts = [
      'Which exact span or SQL query failed?',
      incident.suspectCommitSha
        ? 'Could the suspect commit have caused this?'
        : 'What should I check first to isolate the root cause?',
      'Write a SQL index / Prisma fix for this',
      'Show me a circuit-breaker retry wrapper',
    ];
    return prompts;
  }, [incident.suspectCommitSha]);

  const loadHistory = useCallback(async () => {
    if (!isAuthenticated || authLoading || !incident?.id) return;
    try {
      setIsLoadingHistory(true);
      setErrorMsg(null);
      const res = await api.getIncidentChat(incident.id);
      setMessages(res.messages || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load chat history.');
    } finally {
      setIsLoadingHistory(false);
    }
  }, [authLoading, incident.id, isAuthenticated]);

  useEffect(() => {
    setMessages([]);
    setInput('');
    setErrorMsg(null);
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isSending]);

  useEffect(() => {
    if (!isLoadingHistory) {
      onMessageCountChange?.(messages.length);
    }
  }, [isLoadingHistory, messages.length, onMessageCountChange]);

  const handleSend = async (overrideText?: string) => {
    if (!isAuthenticated || isSending) return;
    const text = (overrideText ?? input).trim();
    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
      setErrorMsg(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }

    const tempId = `temp-user-${Date.now()}`;
    const optimisticUserMsg: IncidentChatMessageItem = {
      id: tempId,
      incidentId: incident.id,
      userId: user?.id || 'me',
      role: 'USER',
      content: text,
      provider: null,
      createdAt: new Date().toISOString(),
    };

    try {
      setIsSending(true);
      setErrorMsg(null);
      if (!overrideText) setInput('');
      setMessages((prev) => [...prev, optimisticUserMsg]);

      const res = await api.sendIncidentChatMessage(incident.id, text);
      setMessages((prev) =>
        prev
          .filter((m) => m.id !== tempId)
          .concat([res.userMessage, res.assistantMessage]),
      );
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (!overrideText) setInput(text);
      setErrorMsg(err?.message || 'Failed to get AI investigator response.');
    } finally {
      setIsSending(false);
    }
  };

  const handleClear = async () => {
    if (!isAuthenticated || isClearing || messages.length === 0) return;
    try {
      setIsClearing(true);
      setErrorMsg(null);
      await api.clearIncidentChat(incident.id);
      setMessages([]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to clear chat history.');
    } finally {
      setIsClearing(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-xs text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        <span>Verifying session...</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col items-center justify-center py-14 px-6 text-center rounded-xl border border-border bg-secondary/30">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary mb-3">
          <Lock className="h-5 w-5" />
        </div>
        <h4 className="text-sm font-semibold text-foreground">
          Sign In Required for AI Investigator
        </h4>
        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
          Interactive incident troubleshooting with Gemini and trace-grounded RCA context is available only to authenticated users.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
        >
          Sign In to Continue
        </Link>
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col h-[480px]', className)}>
      {/* Chat Toolbar */}
      <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-border/80">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-telemetry-purple shrink-0" />
          <span>
            Grounded in <code className="text-foreground font-mono">{incident.serviceName}</code> telemetry
            {incident.traceId ? ` • Trace ${incident.traceId.slice(0, 8)}` : ''}
            {incident.suspectCommitSha ? ` • Commit ${incident.suspectCommitSha.slice(0, 7)}` : ''}
          </span>
        </div>

        <Button
          variant="ghost"
          size="sm"
          disabled={messages.length === 0 || isClearing || isSending}
          isLoading={isClearing}
          onClick={handleClear}
          leftIcon={<Trash2 className="h-3.5 w-3.5 text-muted-foreground" />}
          className="text-xs h-7 px-2.5"
        >
          Clear Thread
        </Button>
      </div>

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto pr-1 space-y-4">
        {isLoadingHistory ? (
          <div className="flex items-center justify-center h-full text-xs text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Loading troubleshooting thread...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4 py-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-telemetry-purple/15 border border-telemetry-purple/30 text-telemetry-purple mb-3">
              <Bot className="h-5 w-5" />
            </div>
            <h4 className="text-sm font-semibold text-foreground">
              Ask TracePulse AI Investigator
            </h4>
            <p className="text-xs text-muted-foreground mt-1 max-w-md">
              Ask follow-up questions about failing spans, slow SQL queries, correlated commits, or request production fixes.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4 max-w-xl">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isSending}
                  onClick={() => handleSend(prompt)}
                  className="text-left text-[11px] font-medium px-3 py-1.5 rounded-full border border-border bg-secondary/60 hover:bg-accent text-foreground/90 hover:text-foreground transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isUser = msg.role === 'USER';
              const providerLabel =
                msg.provider === 'gemini'
                  ? 'Gemini'
                  : msg.provider === 'heuristic_fallback'
                    ? 'Heuristic'
                    : msg.provider;

              return (
                <div
                  key={msg.id}
                  className={cn(
                    'flex gap-2.5',
                    isUser ? 'justify-end' : 'justify-start',
                  )}
                >
                  {!isUser && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-telemetry-purple/15 border border-telemetry-purple/30 text-telemetry-purple mt-0.5">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                  )}

                  <div
                    className={cn(
                      'max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs',
                      isUser
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'bg-secondary/50 border border-border text-foreground w-full',
                    )}
                  >
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <span
                        className={cn(
                          'text-[10px] font-semibold uppercase tracking-wider',
                          isUser ? 'text-primary-foreground/80' : 'text-muted-foreground',
                        )}
                      >
                        {isUser ? user?.name || user?.email || 'You' : 'AI Investigator'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {!isUser && providerLabel && (
                          <span
                            className={cn(
                              'px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border',
                              msg.provider === 'gemini'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
                            )}
                          >
                            {providerLabel}
                          </span>
                        )}
                        <span
                          className={cn(
                            'text-[10px]',
                            isUser ? 'text-primary-foreground/70' : 'text-muted-foreground',
                          )}
                        >
                          {timeAgo(msg.createdAt)}
                        </span>
                      </div>
                    </div>

                    {isUser ? (
                      <p className="whitespace-pre-wrap leading-relaxed text-xs sm:text-sm">
                        {msg.content}
                      </p>
                    ) : (
                      <MarkdownPostMortem content={msg.content} />
                    )}
                  </div>

                  {isUser && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 border border-primary/30 text-primary mt-0.5">
                      <UserIcon className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              );
            })}

            {isSending && (
              <div className="flex items-start gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-telemetry-purple/15 border border-telemetry-purple/30 text-telemetry-purple">
                  <Bot className="h-3.5 w-3.5" />
                </div>
                <div className="rounded-xl px-3.5 py-2.5 bg-secondary/50 border border-border text-xs text-muted-foreground flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-telemetry-purple" />
                  <span>Investigating spans &amp; synthesizing response...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Quick Prompts strip when thread already has messages */}
      {messages.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto py-2 mt-1 border-t border-border/60">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isSending}
              onClick={() => handleSend(prompt)}
              className="shrink-0 text-[11px] px-2.5 py-1 rounded-full border border-border bg-secondary/40 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="mt-2 px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
          {errorMsg}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="mt-2 pt-2 border-t border-border/80 flex items-end gap-2"
      >
        <div className="flex-1 relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            rows={2}
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={isSending}
            placeholder="Ask about failing spans, SQL locks, suspect commits, or request a fix... (Enter to send)"
            className="w-full resize-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
          />
          <span className="absolute right-2.5 bottom-2 text-[10px] text-muted-foreground tabular-nums">
            {input.length}/{MAX_MESSAGE_LENGTH}
          </span>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={isSending || !input.trim()}
          isLoading={isSending}
          leftIcon={<Send className="h-3.5 w-3.5" />}
          className="h-10 px-4 shrink-0"
        >
          Ask AI
        </Button>
      </form>
    </div>
  );
}
