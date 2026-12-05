'use client';

import React, { Suspense, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Key,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { ApiKeyItem } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

function ApiKeysContent() {
  const { activeProject } = useAuth();

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Generate modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [rateLimit, setRateLimit] = useState(1000);
  const [isCreating, setIsCreating] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<ApiKeyItem | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [snippetTab, setSnippetTab] = useState<'bash' | 'nodejs' | 'python' | 'collector'>('bash');

  const fetchKeys = async () => {
    if (!activeProject?.id) return;
    try {
      setIsLoading(true);
      setError(null);
      const res = await api.getProjectApiKeys(activeProject.id);
      setKeys(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load project API keys.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchKeys();
  }, [activeProject?.id]);

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject?.id || !keyName.trim()) return;

    try {
      setIsCreating(true);
      setError(null);
      const created = await api.createProjectApiKey(
        activeProject.id,
        keyName.trim(),
        rateLimit || 1000,
      );
      setNewlyCreatedKey(created);
      setKeyName('');
      await fetchKeys();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate API key.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevokeKey = async (keyId: string, name: string) => {
    if (!activeProject?.id) return;
    if (!window.confirm(`Are you sure you want to revoke API key "${name}"? This action cannot be undone.`)) {
      return;
    }

    try {
      await api.revokeProjectApiKey(activeProject.id, keyId);
      await fetchKeys();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke API key.');
    }
  };

  const handleCopy = (text: string, isSnippet = false) => {
    navigator.clipboard.writeText(text);
    if (isSnippet) {
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } else {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    }
  };

  const exampleKey =
    newlyCreatedKey?.key || keys[0]?.prefix?.replace(/\.\.\.$/, '') || 'tp_live_YOUR_API_KEY';

  const snippets = {
    bash: `# Export OpenTelemetry Standard Environment Variables
export OTEL_EXPORTER_OTLP_ENDPOINT="http://localhost:4000/v1/traces"
export OTEL_EXPORTER_OTLP_HEADERS="x-tracepulse-key=${exampleKey}"
export OTEL_SERVICE_NAME="my-microservice"`,
    nodejs: `// Node.js OpenTelemetry SDK setup
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

const exporter = new OTLPTraceExporter({
  url: 'http://localhost:4000/v1/traces',
  headers: {
    'x-tracepulse-key': '${exampleKey}',
  },
});

const sdk = new NodeSDK({
  traceExporter: exporter,
  serviceName: 'my-microservice',
});
sdk.start();`,
    python: `# Python OpenTelemetry SDK setup
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

exporter = OTLPSpanExporter(
    endpoint="http://localhost:4000/v1/traces",
    headers={"x-tracepulse-key": "${exampleKey}"}
)
provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(exporter))
trace.set_tracer_provider(provider)`,
    collector: `# otel-collector-config.yaml
exporters:
  otlphttp/tracepulse:
    endpoint: http://localhost:4000/v1/traces
    headers:
      x-tracepulse-key: "${exampleKey}"

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlphttp/tracepulse]`,
  };

  return (
    <div className="p-5 sm:p-7 max-w-6xl mx-auto space-y-7">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/60">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
              Ingestion API Keys
            </h1>
            <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary border border-primary/20 font-mono">
              {activeProject?.name || 'Project'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            API keys authenticate OpenTelemetry collectors, SDKs, and agents sending traces to TracePulse.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchKeys}
            isLoading={isLoading}
            leftIcon={<RefreshCw className="h-3 w-3" />}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setNewlyCreatedKey(null);
              setIsModalOpen(true);
            }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Generate New Key
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 text-xs rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Integration Code Snippet */}
      <Card className="p-5 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">
              How to send traces with your API Key
            </span>
          </div>

          {/* Snippet Tabs */}
          <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-xs font-mono">
            {(['bash', 'nodejs', 'python', 'collector'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setSnippetTab(tab)}
                className={cn(
                  'px-2.5 py-1 text-[11px] font-medium rounded transition-colors',
                  snippetTab === tab
                    ? 'bg-card text-foreground border border-border shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab === 'bash'
                  ? 'Bash / Shell'
                  : tab === 'nodejs'
                    ? 'Node.js'
                    : tab === 'python'
                      ? 'Python'
                      : 'OTel Collector'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative group">
          <pre className="p-4 rounded-xl bg-muted/40 border border-border/60 font-mono text-[11px] text-foreground/90 overflow-x-auto leading-relaxed">
            {snippets[snippetTab]}
          </pre>
          <button
            onClick={() => handleCopy(snippets[snippetTab], true)}
            className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-card/80 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-card shadow-xs transition-colors"
          >
            {copiedSnippet ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" />
                <span className="text-emerald-500">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </Card>

      {/* Active API Keys Table */}
      <Card className="border-border/80 bg-card/60 backdrop-blur-md specular-card overflow-hidden">
        <div className="p-4 border-b border-border/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Active Keys ({keys.length})
            </h2>
          </div>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-primary" />
            Loading API keys...
          </div>
        ) : keys.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="h-10 w-10 rounded-full bg-secondary flex items-center justify-center mx-auto text-muted-foreground">
              <Key className="h-5 w-5" />
            </div>
            <div className="text-sm font-semibold text-foreground">No API keys found</div>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Generate an ingestion token to connect your OpenTelemetry agents and collectors.
            </p>
            <Button
              size="sm"
              onClick={() => {
                setNewlyCreatedKey(null);
                setIsModalOpen(true);
              }}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Generate First Key
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/30 border-b border-border/60 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Key Prefix</th>
                  <th className="py-3 px-4">Rate Limit</th>
                  <th className="py-3 px-4">Last Ingestion</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-accent/30 transition-colors">
                    <td className="py-3 px-4 font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                        <span>{k.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-muted-foreground">
                      <span className="bg-secondary/60 px-2 py-0.5 rounded border border-border/40">
                        {k.prefix}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-muted-foreground font-mono">
                      {k.rateLimit.toLocaleString()} rpm
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      {k.lastUsedAt ? (
                        <span className="flex items-center gap-1.5 text-foreground">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                          {new Date(k.lastUsedAt).toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-muted-foreground italic">Never used</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground font-mono">
                      {new Date(k.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button
                        variant="destructive"
                        size="xs"
                        onClick={() => handleRevokeKey(k.id, k.name)}
                        leftIcon={<Trash2 className="h-3 w-3" />}
                      >
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Generate API Key Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setNewlyCreatedKey(null);
        }}
        title={newlyCreatedKey ? 'Secret API Key Generated' : 'Generate Ingestion API Key'}
        subtitle={
          newlyCreatedKey
            ? 'Copy your secret token now. For security reasons, it will never be displayed again.'
            : 'Mint a new token for your OpenTelemetry collector or application SDK.'
        }
        maxWidth="md"
      >
        {newlyCreatedKey ? (
          <div className="space-y-4">
            <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-600 dark:text-amber-400 flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Please save this secret key securely. TracePulse stores only its one-way SHA-256 hash.
                You will not be able to retrieve it again.
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1.5">
                Secret Token
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={newlyCreatedKey.key}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-muted/50 font-mono text-xs text-foreground focus:outline-none select-all"
                />
                <Button
                  size="sm"
                  onClick={() => handleCopy(newlyCreatedKey.key || '')}
                  leftIcon={copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                >
                  {copiedKey ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>

            <div className="pt-3 border-t border-border/60 flex justify-end">
              <Button
                size="sm"
                onClick={() => {
                  setIsModalOpen(false);
                  setNewlyCreatedKey(null);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerateKey} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Key Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. Production OTel Collector"
                required
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Rate Limit <span className="text-muted-foreground">(requests per minute)</span>
              </label>
              <input
                type="number"
                value={rateLimit}
                onChange={(e) => setRateLimit(parseInt(e.target.value, 10) || 1000)}
                min={10}
                max={100000}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-border/60">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" isLoading={isCreating}>
                Generate Key
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default function ApiKeysPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading...</div>}>
      <ApiKeysContent />
    </Suspense>
  );
}
