import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { generateApiKey } from './api-key.util';

type ProjectPersistenceClient = Pick<
  Prisma.TransactionClient,
  'project' | 'apiKey'
>;

/**
 * Provisions a default personal project and initial ingestion API key
 * for newly registered or project-less authenticated users.
 */
@Injectable()
export class ProjectProvisioningService {
  constructor(private readonly prisma: PrismaService) {}

  async provisionDefaultProject(
    userId: string,
    displayName: string,
    slugBaseRaw: string,
    tx?: ProjectPersistenceClient,
  ): Promise<{ project: any; defaultApiKey: string }> {
    const client: ProjectPersistenceClient = tx ?? this.prisma;
    const slugBase =
      slugBaseRaw
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';

    let projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;

    if (typeof client.project.findUnique === 'function') {
      const existingSlug = await client.project.findUnique({
        where: { slug: projectSlug },
      });
      if (existingSlug) {
        projectSlug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;
      }
    }

    const project = await client.project.create({
      data: {
        name: `${displayName}'s Project`,
        slug: projectSlug,
        ownerId: userId,
      },
    });

    const { rawKey, keyHash, prefix } = generateApiKey();
    await client.apiKey.create({
      data: {
        projectId: project.id,
        name: 'Default Ingestion Key',
        keyHash,
        prefix,
      },
    });

    return { project, defaultApiKey: rawKey };
  }
}
