'use client';

import React, { useId, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { AlertTriangle, Check, Copy, Terminal } from 'lucide-react';
import { cn, toSafeHttpUrl } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';

export interface MarkdownPostMortemProps {
  content: string;
}

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

function stripChecklistPrefix(node: React.ReactNode, prefixLength: number): React.ReactNode {
  if (typeof node === 'string') {
    return node.slice(prefixLength);
  }
  if (Array.isArray(node) && node.length > 0 && typeof node[0] === 'string') {
    return [node[0].slice(prefixLength), ...node.slice(1)];
  }
  return node;
}

function CodeBlock({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = extractNodeText(children).replace(/\n$/, '');

  const copyToClipboard = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isSql =
    className?.includes('sql') ||
    text.toLowerCase().includes('select ') ||
    text.toLowerCase().includes('from ') ||
    text.toLowerCase().includes('where ');

  return (
    <div className="relative my-3 rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden group shadow-inner">
      <div className="flex items-center justify-between px-3.5 py-1.5 border-b border-zinc-800 bg-zinc-900/90 text-xs text-zinc-400">
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          <Terminal className="h-3 w-3 text-blue-400" />
          <span>{isSql ? 'query-snapshot.sql' : 'telemetry-snippet'}</span>
        </div>
        <button
          type="button"
          onClick={copyToClipboard}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors text-[11px] font-mono border border-zinc-700"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400 font-semibold">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="p-3.5 overflow-x-auto font-mono text-xs text-zinc-100 leading-relaxed">
        <pre className={className}>
          <code>{children}</code>
        </pre>
      </div>
    </div>
  );
}

export function MarkdownPostMortem({ content }: MarkdownPostMortemProps) {
  const instanceId = useId();
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  const toggleCheck = (id: string, initialChecked: boolean) => {
    setCheckedItems((prev) => ({
      ...prev,
      [id]: prev[id] !== undefined ? !prev[id] : !initialChecked,
    }));
  };

  if (!content) {
    return (
      <div className="p-8 text-center text-muted-foreground italic text-xs">
        No post-mortem report synthesized yet. Click &quot;Re-Diagnose AI&quot; to generate an
        automated root-cause analysis.
      </div>
    );
  }

  let itemCounter = 0;

  return (
    <div className="prose dark:prose-invert max-w-none text-foreground/90 space-y-4 text-xs sm:text-sm leading-relaxed">
      <ReactMarkdown
        urlTransform={(url) => toSafeHttpUrl(url) ?? ''}
        components={{
          a: ({ href, children }) => {
            const safeHref = toSafeHttpUrl(href);
            if (!safeHref) {
              return <span className="text-muted-foreground">{children}</span>;
            }
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:opacity-80"
              >
                {children}
              </a>
            );
          },
          h1: ({ children }) => (
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground pb-2.5 border-b border-border/80 flex items-center gap-2">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-sm sm:text-base font-bold text-primary mt-5 mb-2 flex items-center gap-2 border-l-2 border-primary pl-2.5">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-xs sm:text-sm font-semibold text-foreground mt-3.5 mb-1.5">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <div className="text-foreground/80 leading-relaxed my-2">{children}</div>
          ),
          ul: ({ children }) => <ul className="space-y-1.5 my-2.5 pl-1 list-none">{children}</ul>,
          ol: ({ children }) => (
            <ol className="space-y-1.5 my-2.5 pl-4 list-decimal text-muted-foreground">{children}</ol>
          ),
          li: ({ children }) => {
            const rawText = extractNodeText(children);
            const isTodoUnchecked = rawText.startsWith('[ ] ');
            const isTodoChecked = rawText.startsWith('[x] ') || rawText.startsWith('[X] ');

            if (isTodoUnchecked || isTodoChecked) {
              const currentId = `${instanceId}-check-${itemCounter++}`;
              const isChecked =
                checkedItems[currentId] !== undefined ? checkedItems[currentId] : isTodoChecked;
              const cleanContent = stripChecklistPrefix(children, 4);

              return (
                <li className="flex items-start gap-2.5 py-1 text-xs sm:text-sm">
                  <div className="pt-0.5">
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => toggleCheck(currentId, isTodoChecked)}
                      id={currentId}
                    />
                  </div>
                  <label
                    htmlFor={currentId}
                    className={cn(
                      'cursor-pointer select-none transition-colors',
                      isChecked
                        ? 'line-through text-muted-foreground'
                        : 'text-foreground font-medium',
                    )}
                  >
                    {cleanContent}
                  </label>
                </li>
              );
            }

            return (
              <li className="flex items-start gap-2 text-foreground/80 text-xs sm:text-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-primary/60 shrink-0 mt-2" />
                <span className="flex-1 min-w-0">{children}</span>
              </li>
            );
          },
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children, ...props }: any) => {
            const text = extractNodeText(children);
            const isMultiLine = text.includes('\n');
            const hasLang = Boolean(className && className.startsWith('language-'));
            const isBlock = isMultiLine || hasLang;

            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }

            return (
              <code
                className="rounded bg-secondary/80 px-1.5 py-0.5 font-mono text-[11px] text-primary border border-border/80"
                {...props}
              >
                {children}
              </code>
            );
          },
          blockquote: ({ children }) => (
            <div className="border-l-4 border-amber-500 bg-amber-500/10 dark:bg-amber-500/[0.08] p-3 rounded-r-lg my-3 text-amber-900 dark:text-amber-200 text-xs leading-relaxed flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>{children}</div>
            </div>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">{children}</strong>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
