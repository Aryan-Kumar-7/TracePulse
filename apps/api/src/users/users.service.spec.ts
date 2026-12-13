import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UsersService } from './users.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

describe('UsersService', () => {
  let service: UsersService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      user: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      project: {
        create: vi.fn(),
      },
      apiKey: {
        create: vi.fn(),
      },
    };

    service = new UsersService(mockPrisma as any);
  });

  describe('listUsers', () => {
    it('returns workspace users excluding password hashes', async () => {
      const mockUsers = [
        {
          id: 'u-1',
          email: 'admin@tracepulse.io',
          name: 'Admin',
          role: 'ADMIN',
          avatarUrl: 'https://example.com/avatar.png',
          githubId: 'gh-123',
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { projects: 2 },
        },
      ];
      mockPrisma.user.findMany.mockResolvedValueOnce(mockUsers);

      const result = await service.listUsers();
      expect(result).toHaveLength(1);
      expect((result[0] as any).passwordHash).toBeUndefined();
      expect(result[0].email).toBe('admin@tracepulse.io');
    });
  });

  describe('updateRole', () => {
    it('updates user role successfully when valid', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'u-2',
        role: 'MEMBER',
      });
      mockPrisma.user.update.mockResolvedValueOnce({
        id: 'u-2',
        role: 'ADMIN',
      });

      const res = await service.updateRole('u-2', { role: 'ADMIN' }, 'u-1');
      expect(res.role).toBe('ADMIN');
    });

    it('prevents demoting the only remaining ADMIN', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'u-1',
        role: 'ADMIN',
      });
      mockPrisma.user.count.mockResolvedValueOnce(1); // Only 1 admin exists

      await expect(
        service.updateRole('u-1', { role: 'MEMBER' }, 'u-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException if user does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.updateRole('non-existent', { role: 'ADMIN' }, 'u-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('inviteUser', () => {
    it('throws ConflictException if email is already registered', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'existing',
        email: 'colleague@tracepulse.io',
      });

      await expect(
        service.inviteUser({ email: 'colleague@tracepulse.io' }, 'u-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('provisions new user and auto-creates personal project with key', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-new',
        email: 'newbie@tracepulse.io',
        name: 'Newbie',
        role: 'MEMBER',
        createdAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-new',
        name: "Newbie's Project",
        slug: 'newbie-1234',
        ownerId: 'u-new',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({
        id: 'k-new',
        name: 'Default Ingestion Key',
      });

      const res = await service.inviteUser(
        { email: 'newbie@tracepulse.io', name: 'Newbie', role: 'MEMBER' },
        'u-1',
      );

      expect(res.user.email).toBe('newbie@tracepulse.io');
      expect(res.project.id).toBe('p-new');
      expect(res.temporaryPassword).toBeDefined();
      expect(res.temporaryPassword).not.toBe('TracePulse_Welcome_123!');
      expect(res.temporaryPassword).toMatch(/^tp_[A-Za-z0-9_-]{12,}$/);
    });
  });
});
