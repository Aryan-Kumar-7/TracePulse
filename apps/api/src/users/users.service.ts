import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { InviteUserDto } from './dto/invite-user.dto';
import { generateApiKey } from '../auth/api-key.util';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists all users in the workspace with metadata.
   */
  async listUsers() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatarUrl: true,
        githubId: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            projects: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return users;
  }

  /**
   * Retrieves single user profile by ID.
   */
  async getUserById(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatarUrl: true,
        githubId: true,
        createdAt: true,
        updatedAt: true,
        projects: {
          select: {
            id: true,
            name: true,
            slug: true,
            createdAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException(`User with ID "${userId}" not found.`);
    }

    return user;
  }

  /**
   * Updates a user's role (ADMIN, MEMBER, VIEWER).
   * Prevents removing the last ADMIN from the system.
   */
  async updateRole(targetUserId: string, dto: UpdateRoleDto, currentUserId: string) {
    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundException(`User with ID "${targetUserId}" not found.`);
    }

    // If downgrading an ADMIN, verify at least one other ADMIN remains
    if (targetUser.role === 'ADMIN' && dto.role !== 'ADMIN') {
      const adminCount = await this.prisma.user.count({
        where: { role: 'ADMIN' },
      });
      if (adminCount <= 1) {
        throw new BadRequestException('Cannot demote the only remaining administrator.');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { role: dto.role as any },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatarUrl: true,
        githubId: true,
        updatedAt: true,
      },
    });

    this.logger.log(`User ${targetUserId} role updated to ${dto.role} by ${currentUserId}`);
    return updated;
  }

  /**
   * Updates the current user's profile information.
   */
  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() || null } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl.trim() || null } : {}),
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatarUrl: true,
        githubId: true,
        updatedAt: true,
      },
    });

    return updated;
  }

  /**
   * Invites or creates a new user in the workspace.
   */
  async inviteUser(dto: InviteUserDto, currentUserId: string) {
    const email = dto.email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      throw new ConflictException(`User with email "${email}" is already registered.`);
    }

    const temporaryPassword = `tp_${crypto.randomBytes(12).toString('base64url')}`;
    const tempPasswordHash = await bcrypt.hash(temporaryPassword, 10);

    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name?.trim() || null,
        passwordHash: tempPasswordHash,
        role: (dto.role || 'MEMBER') as any,
      },
    });

    // Auto-provision initial project for new user
    const slugBase = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '-');
    const projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
    const project = await this.prisma.project.create({
      data: {
        name: dto.name ? `${dto.name.trim()}'s Project` : `${email.split('@')[0]}'s Project`,
        slug: projectSlug,
        ownerId: user.id,
      },
    });

    const { rawKey, keyHash, prefix } = generateApiKey();
    await this.prisma.apiKey.create({
      data: {
        projectId: project.id,
        name: 'Default Ingestion Key',
        keyHash,
        prefix,
      },
    });

    this.logger.log(`Invited user ${email} with role ${user.role} by ${currentUserId}`);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
      },
      project,
      temporaryPassword,
    };
  }
}
