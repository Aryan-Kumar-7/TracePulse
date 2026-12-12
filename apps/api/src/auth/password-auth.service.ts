import {
  ConflictException,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { SanitizedUser } from './auth.types';
import { TokenService } from './token.service';
import { ProjectProvisioningService } from './project-provisioning.service';

/**
 * Handles email/password registration, credential login, and authenticated profile lookup.
 */
@Injectable()
export class PasswordAuthService {
  private readonly logger = new Logger(PasswordAuthService.name);
  private readonly projectProvisioning: ProjectProvisioningService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
    @Optional() projectProvisioning?: ProjectProvisioningService,
  ) {
    this.projectProvisioning =
      projectProvisioning ?? new ProjectProvisioningService(this.prisma);
  }

  /**
   * Hashes a plaintext password using bcrypt with salt factor 10.
   */
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  /**
   * Compares a plaintext password against a stored bcrypt hash.
   */
  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  /**
   * Registers a new user with email and password, and auto-provisions a personal project with an ingestion API key.
   */
  async register(dto: RegisterDto): Promise<{
    user: SanitizedUser;
    project: any;
    defaultApiKey: string;
    token: string;
  }> {
    const email = dto.email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await this.hashPassword(dto.password);

    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name?.trim() || null,
        passwordHash,
        role: 'ADMIN',
      },
    });

    const emailHandle = email.split('@')[0];
    const displayName = dto.name?.trim() || emailHandle;
    const { project, defaultApiKey } =
      await this.projectProvisioning.provisionDefaultProject(
        user.id,
        displayName,
        emailHandle,
      );

    const token = this.tokenService.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(`New user registered: ${user.email} (Project: ${project.slug})`);

    return {
      user: this.tokenService.sanitizeUser(user),
      project,
      defaultApiKey,
      token,
    };
  }

  /**
   * Authenticates user via email and password.
   */
  async login(dto: LoginDto): Promise<{
    user: SanitizedUser;
    projects: any[];
    token: string;
  }> {
    const email = dto.email.toLowerCase().trim();

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        projects: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const isMatch = await this.verifyPassword(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    let projects = user.projects;
    if (projects.length === 0) {
      const emailHandle = email.split('@')[0];
      const { project } =
        await this.projectProvisioning.provisionDefaultProject(
          user.id,
          user.name || emailHandle,
          emailHandle,
        );
      projects = [project];
    }

    const token = this.tokenService.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(`User logged in: ${user.email}`);

    return {
      user: this.tokenService.sanitizeUser(user),
      projects,
      token,
    };
  }

  /**
   * Returns current user profile with their projects.
   */
  async getMe(userId: string): Promise<{
    user: SanitizedUser;
    projects: any[];
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        projects: {
          include: {
            apiKeys: {
              select: {
                id: true,
                name: true,
                prefix: true,
                rateLimit: true,
                lastUsedAt: true,
                createdAt: true,
              },
            },
            _count: {
              select: {
                incidents: true,
                apiKeys: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found.');
    }

    return {
      user: this.tokenService.sanitizeUser(user),
      projects: user.projects,
    };
  }
}
