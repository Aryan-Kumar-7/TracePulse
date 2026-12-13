import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type LlmProviderName = 'gemini' | 'groq';

export interface LlmChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmGenerateRequest {
  systemInstruction?: string;
  messages: LlmChatMessage[];
  temperature?: number;
  topK?: number;
  topP?: number;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface LlmGenerateResponse {
  text: string;
  provider: LlmProviderName;
  model: string;
}

class LlmHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

/**
 * Shared resilient LLM HTTP client supporting Google Gemini and Groq
 * with configurable timeouts, bounded exponential-backoff retries, and provider fallback.
 */
@Injectable()
export class LlmClientService {
  private readonly logger = new Logger(LlmClientService.name);

  constructor(
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private getConfigValue(key: string): string | undefined {
    const fromEnv = process.env[key]?.trim();
    const fromConfig = this.configService?.get<string>(key)?.trim();
    const fromInternal = (
      this.configService as any
    )?.internalConfig?.[key]?.trim?.();
    return fromEnv || fromConfig || fromInternal || undefined;
  }

  getGeminiConfig(): { apiKey?: string; model: string } {
    return {
      apiKey: this.getConfigValue('GEMINI_API_KEY'),
      model: this.getConfigValue('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL,
    };
  }

  getGroqConfig(): { apiKey?: string; model: string } {
    return {
      apiKey: this.getConfigValue('GROQ_API_KEY'),
      model: this.getConfigValue('GROQ_MODEL') || DEFAULT_GROQ_MODEL,
    };
  }

  hasConfiguredProvider(): boolean {
    return Boolean(this.getGeminiConfig().apiKey || this.getGroqConfig().apiKey);
  }

  /**
   * Generates text from the configured LLM provider(s) with timeout + retry.
   * Tries primary provider first (Gemini by default, or `LLM_PROVIDER=groq`),
   * then falls back to the secondary provider if configured.
   */
  async generateContent(
    request: LlmGenerateRequest,
  ): Promise<LlmGenerateResponse> {
    const gemini = this.getGeminiConfig();
    const groq = this.getGroqConfig();
    const preferred = this.getConfigValue('LLM_PROVIDER')?.toLowerCase();

    const order: LlmProviderName[] =
      preferred === 'groq' ? ['groq', 'gemini'] : ['gemini', 'groq'];

    const available = order.filter((name) =>
      name === 'gemini' ? Boolean(gemini.apiKey) : Boolean(groq.apiKey),
    );

    if (available.length === 0) {
      throw new Error('No LLM provider API key is configured.');
    }

    let lastError: unknown;
    for (const provider of available) {
      try {
        if (provider === 'gemini') {
          const text = await this.withRetry(
            () =>
              this.invokeGemini(
                gemini.apiKey!,
                gemini.model,
                request,
              ),
            request.maxRetries ?? DEFAULT_MAX_RETRIES,
          );
          return { text, provider: 'gemini', model: gemini.model };
        }

        const text = await this.withRetry(
          () => this.invokeGroq(groq.apiKey!, groq.model, request),
          request.maxRetries ?? DEFAULT_MAX_RETRIES,
        );
        return { text, provider: 'groq', model: groq.model };
      } catch (err) {
        lastError = err;
        this.logger.warn(
          `LLM provider "${provider}" failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('All configured LLM providers failed.');
  }

  private async invokeGemini(
    apiKey: string,
    model: string,
    request: LlmGenerateRequest,
  ): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          ...(request.systemInstruction
            ? {
                systemInstruction: {
                  parts: [{ text: request.systemInstruction }],
                },
              }
            : {}),
          contents: request.messages.map((msg) => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }],
          })),
          generationConfig: {
            temperature: request.temperature ?? 0.2,
            topK: request.topK ?? 40,
            topP: request.topP ?? 0.95,
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new LlmHttpError(
          response.status,
          `Gemini HTTP ${response.status}: ${errorText}`,
        );
      }

      const data = (await response.json()) as any;
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (!text || text.trim().length === 0) {
        throw new Error('Gemini returned an empty response.');
      }

      return text.trim();
    } finally {
      clearTimeout(timeout);
    }
  }

  private async invokeGroq(
    apiKey: string,
    model: string,
    request: LlmGenerateRequest,
  ): Promise<string> {
    const url = 'https://api.groq.com/openai/v1/chat/completions';
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const messages: Array<{ role: string; content: string }> = [];
      if (request.systemInstruction) {
        messages.push({ role: 'system', content: request.systemInstruction });
      }
      for (const msg of request.messages) {
        messages.push({ role: msg.role, content: msg.content });
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: request.temperature ?? 0.2,
          top_p: request.topP ?? 0.95,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new LlmHttpError(
          response.status,
          `Groq HTTP ${response.status}: ${errorText}`,
        );
      }

      const data = (await response.json()) as any;
      const text = data?.choices?.[0]?.message?.content || '';
      if (!text || text.trim().length === 0) {
        throw new Error('Groq returned an empty response.');
      }

      return text.trim();
    } finally {
      clearTimeout(timeout);
    }
  }

  private isRetryable(err: unknown): boolean {
    if (err instanceof LlmHttpError) {
      return err.status === 429 || err.status >= 500;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return true;
    }
    return false;
  }

  private async withRetry<T>(
    fn: () => Promise<T>,
    maxRetries: number,
  ): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        if (attempt >= maxRetries || !this.isRetryable(err)) {
          throw err;
        }
        attempt += 1;
        const delayMs = Math.min(200 * 2 ** (attempt - 1), 1500);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}
