import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Deployment, Incident, IncidentChatMessage, IncidentChatRole } from '@prisma/client';
import {
  CriticalFailurePath,
  IncidentChatMessageItem,
  IncidentChatProvider,
  SendIncidentChatMessageResponse,
  SpanTree,
  SpanTreeNode,
} from '@tracepulse/shared';
import { ClickHouseService } from '../clickhouse/clickhouse.service';
import { LlmClientService } from '../common/llm-client.service';
import { PrismaService } from '../prisma/prisma.service';
import { SpanTreeService } from './span-tree.service';
import {
  buildIncidentChatSystemInstruction,
  generateHeuristicChatReply,
} from './incident-chat.prompt';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_TURNS = 20;

export interface IncidentChatContext {
  incident: Incident;
  suspectDeployment?: Deployment | null;
  traceId: string | null;
  tree: SpanTree | null;
  criticalPath: CriticalFailurePath | null;
  asciiTree: string | null;
  failingSpanAttributes: Array<{
    serviceName: string;
    spanName: string;
    durationMs: number;
    statusCode: string;
    statusMessage?: string;
    attributes: Record<string, string>;
    stacktrace?: string;
  }>;
}

@Injectable()
export class IncidentChatService {
  private readonly logger = new Logger(IncidentChatService.name);
  private readonly llmClient: LlmClientService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly _clickhouseService: ClickHouseService,
    private readonly spanTreeService: SpanTreeService,
    private readonly configService: ConfigService,
    @Optional() llmClient?: LlmClientService,
  ) {
    this.llmClient = llmClient ?? new LlmClientService(this.configService);
  }

  private toDto(record: IncidentChatMessage): IncidentChatMessageItem {
    return {
      id: record.id,
      incidentId: record.incidentId,
      userId: record.userId,
      role: record.role,
      content: record.content,
      provider: record.provider,
      createdAt: record.createdAt.toISOString(),
    };
  }

  /**
   * Validates and normalizes an incoming user chat message.
   */
  validateAndNormalizeMessage(rawMessage: string): string {
    if (typeof rawMessage !== 'string') {
      throw new BadRequestException('Message must be a non-empty string.');
    }
    const normalized = rawMessage.trim();
    if (normalized.length === 0) {
      throw new BadRequestException('Message cannot be empty.');
    }
    if (normalized.length > MAX_CHAT_MESSAGE_LENGTH) {
      throw new BadRequestException(
        `Message exceeds maximum length of ${MAX_CHAT_MESSAGE_LENGTH} characters.`,
      );
    }
    return normalized;
  }

  /**
   * Lists persisted chat messages for a given incident ordered chronologically.
   */
  async getMessages(incidentId: string): Promise<IncidentChatMessageItem[]> {
    const rows = await this.prisma.incidentChatMessage.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return rows.map((row) => this.toDto(row));
  }

  /**
   * Clears all persisted chat messages for an incident.
   */
  async clearMessages(incidentId: string): Promise<{ deletedCount: number }> {
    const result = await this.prisma.incidentChatMessage.deleteMany({
      where: { incidentId },
    });
    return { deletedCount: result.count };
  }

  /**
   * Persists the user's question, synthesizes a telemetry-grounded AI answer,
   * persists the assistant reply, and returns both messages.
   */
  async sendMessage(
    incidentId: string,
    userId: string,
    rawMessage: string,
  ): Promise<SendIncidentChatMessageResponse> {
    const message = this.validateAndNormalizeMessage(rawMessage);

    const incident = await this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: { suspectDeployment: true },
    });

    if (!incident) {
      throw new NotFoundException(`Incident with ID "${incidentId}" was not found.`);
    }

    const priorRecords = await this.prisma.incidentChatMessage.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const history = priorRecords.slice(-MAX_HISTORY_TURNS).map((r) => this.toDto(r));

    const userRecord = await this.prisma.incidentChatMessage.create({
      data: {
        incidentId,
        userId,
        role: IncidentChatRole.USER,
        content: message,
        provider: null,
      },
    });

    const context = await this.loadIncidentContext(incident);
    const reply = await this.generateReply(message, context, history);

    const assistantRecord = await this.prisma.incidentChatMessage.create({
      data: {
        incidentId,
        userId,
        role: IncidentChatRole.ASSISTANT,
        content: reply.content,
        provider: reply.provider,
      },
    });

    return {
      incidentId,
      userMessage: this.toDto(userRecord),
      assistantMessage: this.toDto(assistantRecord),
    };
  }

  /**
   * Loads telemetry context for the incident from ClickHouse and SpanTreeService.
   */
  async loadIncidentContext(incident: Incident): Promise<IncidentChatContext> {
    let suspectDeployment: Deployment | null =
      (incident as Incident & { suspectDeployment?: Deployment | null })
        .suspectDeployment ?? null;

    if (!suspectDeployment && incident.suspectDeploymentId && this.prisma.deployment?.findUnique) {
      suspectDeployment = await this.prisma.deployment
        .findUnique({ where: { id: incident.suspectDeploymentId } })
        .catch(() => null);
    }

    let traceId = incident.traceId || null;

    if (!traceId) {
      traceId = await this.spanTreeService.findRecentErrorTraceForService(
        incident.serviceName,
        incident.projectId,
      );
    }

    if (!traceId) {
      return {
        incident,
        suspectDeployment,
        traceId: null,
        tree: null,
        criticalPath: null,
        asciiTree: null,
        failingSpanAttributes: [],
      };
    }

    try {
      const globalDefaultProject =
        typeof this.prisma.project?.findFirst === 'function'
          ? await this.prisma.project.findFirst({
              orderBy: { createdAt: 'asc' },
              select: { id: true },
            })
          : null;
      const includeLegacyDefault = Boolean(
        globalDefaultProject && globalDefaultProject.id === incident.projectId,
      );
      const spans = await this.spanTreeService.getTraceSpans(traceId, {
        projectIds: [incident.projectId],
        includeLegacyDefault,
      });
      if (!spans || spans.length === 0) {
        return {
          incident,
          suspectDeployment,
          traceId,
          tree: null,
          criticalPath: null,
          asciiTree: null,
          failingSpanAttributes: [],
        };
      }

      const tree = this.spanTreeService.buildSpanTree(spans);
      const criticalPath = this.spanTreeService.extractCriticalFailurePath(tree);
      const asciiTree = this.spanTreeService.formatSpanTreeAscii(tree, criticalPath);
      const failingSpanAttributes = this.collectFailingSpanDetails(tree);

      return {
        incident,
        suspectDeployment,
        traceId,
        tree,
        criticalPath,
        asciiTree,
        failingSpanAttributes,
      };
    } catch (err: any) {
      this.logger.warn(
        `Failed to load span tree context for incident ${incident.id} (trace ${traceId}): ${err?.message || err}`,
      );
      return {
        incident,
        suspectDeployment,
        traceId,
        tree: null,
        criticalPath: null,
        asciiTree: null,
        failingSpanAttributes: [],
      };
    }
  }

  private collectFailingSpanDetails(tree: SpanTree): IncidentChatContext['failingSpanAttributes'] {
    const details: IncidentChatContext['failingSpanAttributes'] = [];
    const visit = (node: SpanTreeNode) => {
      if (node.isFailing) {
        const stackFromEvents = node.events
          ?.map((ev) => ev.attributes?.['exception.stacktrace'])
          .find(Boolean);
        const stacktrace =
          node.attributes?.['exception.stacktrace'] || stackFromEvents;

        details.push({
          serviceName: node.serviceName,
          spanName: node.name,
          durationMs: node.durationMs,
          statusCode: node.statusCode,
          statusMessage: node.statusMessage,
          attributes: node.attributes || {},
          ...(stacktrace ? { stacktrace } : {}),
        });
      }
      for (const child of node.children || []) {
        visit(child);
      }
    };

    for (const root of tree.rootNodes || []) {
      visit(root);
    }

    return details.slice(0, 8);
  }

  buildSystemInstruction(context: IncidentChatContext): string {
    return buildIncidentChatSystemInstruction(context);
  }

  /**
   * Generates an AI reply using the shared LLM client with multi-turn history,
   * falling back seamlessly to the context-aware local heuristic investigator.
   */
  async generateReply(
    question: string,
    context: IncidentChatContext,
    history: IncidentChatMessageItem[],
  ): Promise<{ content: string; provider: IncidentChatProvider }> {
    if (this.llmClient.hasConfiguredProvider()) {
      try {
        const systemInstruction = this.buildSystemInstruction(context);
        const result = await this.llmClient.generateContent({
          systemInstruction,
          messages: [
            ...history.map((msg) => ({
              role: (msg.role === 'ASSISTANT' ? 'assistant' : 'user') as
                | 'user'
                | 'assistant',
              content: msg.content,
            })),
            { role: 'user', content: question },
          ],
          temperature: 0.25,
          topK: 40,
          topP: 0.95,
        });
        return {
          content: result.text,
          provider: result.provider as IncidentChatProvider,
        };
      } catch (err: any) {
        this.logger.warn(
          `LLM chat invocation failed (${err?.message || err}). Falling back to local heuristic investigator.`,
        );
      }
    } else {
      this.logger.debug(
        'No LLM API key configured. Using local heuristic incident chat investigator.',
      );
    }

    return {
      content: this.generateHeuristicReply(question, context, history),
      provider: 'heuristic_fallback',
    };
  }

  generateHeuristicReply(
    question: string,
    context: IncidentChatContext,
    history: IncidentChatMessageItem[],
  ): string {
    return generateHeuristicChatReply(question, context, history);
  }
}
