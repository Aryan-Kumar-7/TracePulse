import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from './token.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException(
        'Session missing or expired. Please sign in.',
      );
    }

    try {
      const payload = this.tokenService.verifyToken(token);
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          projects: true,
        },
      });

      if (!user) {
        throw new UnauthorizedException('User account no longer exists.');
      }

      // Attach user to request
      request.user = user;
      return true;
    } catch (err: any) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Invalid or expired session token.');
    }
  }

  private extractToken(req: any): string | null {
    // 1. Fastify parsed cookies
    if (req.cookies && req.cookies['tp_session']) {
      return req.cookies['tp_session'];
    }

    // 2. Raw Cookie header fallback
    const rawCookie = req.headers?.cookie;
    if (rawCookie) {
      const match = rawCookie.match(/(?:^|;\s*)tp_session=([^;]+)/);
      if (match) {
        try {
          return decodeURIComponent(match[1]);
        } catch {
          return null;
        }
      }
    }

    // 3. Authorization: Bearer <token>
    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7).trim();
    }

    return null;
  }
}
