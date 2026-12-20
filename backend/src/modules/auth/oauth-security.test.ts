import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';

const { mockPrisma, mockUserRepo, mockAuthRepo } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn() },
  },
  mockUserRepo: {
    findById: vi.fn(),
    findByUsername: vi.fn(),
    createUser: vi.fn(),
  },
  mockAuthRepo: {
    createRefreshToken: vi.fn(),
  },
}));

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('../../database', () => ({ prisma: mockPrisma }));
vi.mock('../users/user.repository', () => mockUserRepo);
vi.mock('./auth.repository', () => mockAuthRepo);
vi.mock('../referrals/referral.service', () => ({ processReferral: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../config/env', () => ({
  default: {
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    GOOGLE_CLIENT_ID: 'expected-google-client-id',
    DISCORD_CLIENT_ID: 'expected-discord-client-id',
    DISCORD_CLIENT_SECRET: 'expected-discord-secret',
  },
}));

import { authenticate } from './authenticate';
import { authenticateWithDiscord } from './discord.service';
import { authenticateWithGoogle } from './google.service';

describe('Wave 1 OAuth & token security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('rejects Discord login when email is not verified', async () => {
    (fetch as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'discord-tok' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: '123',
          username: 'attacker',
          email: 'owner@example.com',
          verified: false,
        }),
      });

    await expect(
      authenticateWithDiscord('code', 'https://app.example/cb')
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects Google access_token with wrong audience (aud/azp)', async () => {
    (fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        aud: 'other-evil-app-client-id',
        azp: 'other-evil-app-client-id',
        sub: 'g-1',
        email: 'victim@example.com',
        email_verified: 'true',
      }),
    });

    await expect(authenticateWithGoogle('ya29.foreign_token')).rejects.toMatchObject({ statusCode: 401 });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects scoped JWTs (purpose / client) in authenticate middleware', async () => {
    const desktopTok = jwt.sign({ userId: 'u1', client: 'estelar-forge' }, 'test-access-secret');
    const connectTok = jwt.sign({ userId: 'u1', purpose: 'discord_connect_init' }, 'test-access-secret');

    for (const tok of [desktopTok, connectTok]) {
      const req = { headers: { authorization: `Bearer ${tok}` } } as unknown as Request;
      let errOut: any;
      await authenticate(req, {} as Response, (err?: any) => { errOut = err; });
      expect(errOut?.statusCode).toBe(401);
    }
    expect(mockUserRepo.findById).not.toHaveBeenCalled();
  });

  it('accepts valid access JWT in authenticate middleware', async () => {
    const validTok = jwt.sign({ userId: 'u-ok' }, 'test-access-secret');
    mockUserRepo.findById.mockResolvedValue({ id: 'u-ok', status: 'ACTIVE', role: 'USER' });

    const req = { headers: { authorization: `Bearer ${validTok}` } } as unknown as Request;
    let errOut: any;
    await authenticate(req, {} as Response, (err?: any) => { errOut = err; });
    expect(errOut).toBeUndefined();
    expect((req as any).user?.id).toBe('u-ok');
  });
});
