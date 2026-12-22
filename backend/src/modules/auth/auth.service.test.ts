import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Role, AuthProvider } from '@gremio-estelar/shared';

const mockUserRepository = vi.hoisted(() => ({
  findByEmail: vi.fn(),
  findByUsername: vi.fn(),
  createUser: vi.fn(),
  findById: vi.fn(),
  queryUserWithProfiles: vi.fn(),
}));

const mockAuthRepository = vi.hoisted(() => ({
  createRefreshToken: vi.fn(),
  deleteRefreshToken: vi.fn(),
  findRefreshToken: vi.fn(),
  findRefreshTokenByHash: vi.fn(),
  updateRefreshTokenExpiry: vi.fn(),
  deleteUserRefreshTokens: vi.fn(),
}));

vi.mock('../users/user.repository', () => mockUserRepository);
vi.mock('./auth.repository', () => mockAuthRepository);
vi.mock('../../services/email.service', () => ({
  sendPasswordResetEmail: vi.fn().mockResolvedValue({ success: true, id: 'mock-msg' }),
}));
vi.mock('../../database', () => ({
  prisma: {
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: 'user-1', email: 'test@example.com', role: 'USER' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'user-1' }),
    },
    refreshToken: {
      findFirst: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}));

// Fail-open guard: default to resolving like a normal findUnique (no P2021).
mockUserRepository.queryUserWithProfiles.mockImplementation(
  (_db: any, id: string) => Promise.resolve({ id, email: 'test@example.com', role: 'USER', username: 'testuser' })
);

import * as AuthService from './auth.service';
import bcrypt from 'bcrypt';

describe('AuthService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('register', () => {
    it('throws 409 error if email already exists', async () => {
      mockUserRepository.findByEmail.mockResolvedValue({ id: 'user-1', email: 'test@example.com' });

      await expect(
        AuthService.register({ email: 'test@example.com', username: 'testuser', password: 'password123' })
      ).rejects.toThrow('Ya existe una cuenta con este correo electrónico.');
    });

    it('throws 409 error if username already exists', async () => {
      mockUserRepository.findByEmail.mockResolvedValue(null);
      mockUserRepository.findByUsername.mockResolvedValue({ id: 'user-2', username: 'testuser' });

      await expect(
        AuthService.register({ email: 'test@example.com', username: 'testuser', password: 'password123' })
      ).rejects.toThrow('El nombre de usuario ya está en uso.');
    });

    it('hashes password and creates user', async () => {
      mockUserRepository.findByEmail.mockResolvedValue(null);
      mockUserRepository.findByUsername.mockResolvedValue(null);
      mockUserRepository.createUser.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        username: 'testuser',
        password: 'hashedpassword',
        role: Role.USER,
        status: 'ACTIVE',
      });

      const user = await AuthService.register({
        email: 'test@example.com',
        username: 'testuser',
        password: 'password123',
      });

      expect(user.id).toBe('user-1');
      expect((user as any).password).toBeUndefined();
      expect(mockUserRepository.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test@example.com',
          username: 'testuser',
          provider: AuthProvider.EMAIL,
        })
      );
    });
  });

  describe('login', () => {
    it('throws 401 for non-existent user', async () => {
      mockUserRepository.findByEmail.mockResolvedValue(null);

      await expect(
        AuthService.login({ email: 'unknown@example.com', password: 'password123' })
      ).rejects.toThrow('Correo electrónico o contraseña incorrectos.');
    });

    it('throws 401 for incorrect password', async () => {
      const hashedPassword = await bcrypt.hash('correctpassword', 10);
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: hashedPassword,
        status: 'ACTIVE',
      });

      await expect(
        AuthService.login({ email: 'test@example.com', password: 'wrongpassword' })
      ).rejects.toThrow('Correo electrónico o contraseña incorrectos.');
    });

    it('returns tokens and user for valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('correctpassword', 10);
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: hashedPassword,
        status: 'ACTIVE',
        role: Role.USER,
      });
      mockAuthRepository.createRefreshToken.mockResolvedValue({});

      const result = await AuthService.login({
        email: 'test@example.com',
        password: 'correctpassword',
      });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(result.rememberMe).toBe(true);
      expect(result.user.id).toBe('user-1');
    });

    it('uses 365d expiry for persistent login and 7d when rememberMe is false', async () => {
      const hashedPassword = await bcrypt.hash('correctpassword', 10);
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        username: 'testuser',
        password: hashedPassword,
        status: 'ACTIVE',
        role: Role.USER,
      });
      mockAuthRepository.createRefreshToken.mockResolvedValue({});

      const beforePersistent = Date.now();
      await AuthService.login({ email: 'test@example.com', password: 'correctpassword', rememberMe: true });
      const persistentExpiry: Date = mockAuthRepository.createRefreshToken.mock.calls[0][2];
      const persistentDays = (persistentExpiry.getTime() - beforePersistent) / (24 * 60 * 60 * 1000);
      expect(persistentDays).toBeGreaterThan(364);
      expect(persistentDays).toBeLessThanOrEqual(366);

      vi.clearAllMocks();
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        username: 'testuser',
        password: hashedPassword,
        status: 'ACTIVE',
        role: Role.USER,
      });
      mockAuthRepository.createRefreshToken.mockResolvedValue({});

      const beforeSession = Date.now();
      const resSession = await AuthService.login({ email: 'test@example.com', password: 'correctpassword', rememberMe: false });
      expect(resSession.rememberMe).toBe(false);
      const sessionExpiry: Date = mockAuthRepository.createRefreshToken.mock.calls[0][2];
      const sessionDays = (sessionExpiry.getTime() - beforeSession) / (24 * 60 * 60 * 1000);
      expect(sessionDays).toBeGreaterThan(6.9);
      expect(sessionDays).toBeLessThanOrEqual(7.1);
    });
  });

  describe('refreshAccessToken', () => {
    it('slides DB expiry and keeps the same refresh token when JWT is not near expiry', async () => {
      const jwt = (await import('jsonwebtoken')).default;
      const env = (await import('../../config/env')).default;
      const { prisma } = await import('../../database');
      (prisma.user.findUnique as any).mockResolvedValue({ id: 'user-1', status: 'ACTIVE' });

      const freshRefreshToken = jwt.sign(
        { userId: 'user-1', username: 'testuser', rememberMe: true, jti: 'jti-1' },
        env.JWT_REFRESH_SECRET,
        { expiresIn: '365d' }
      );
      mockAuthRepository.findRefreshTokenByHash.mockResolvedValue({
        id: 'rt-1',
        userId: 'user-1',
        revoked: false,
        expiresAt: new Date(Date.now() + 100 * 24 * 60 * 60 * 1000),
      });
      mockAuthRepository.updateRefreshTokenExpiry.mockResolvedValue({ count: 1 });

      const result = await AuthService.refreshAccessToken({ refreshToken: freshRefreshToken });
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBe(freshRefreshToken);
      expect(result.rememberMe).toBe(true);
      expect(mockAuthRepository.deleteRefreshToken).not.toHaveBeenCalled();
      expect(mockAuthRepository.updateRefreshTokenExpiry).toHaveBeenCalledTimes(1);
    });

    it('rotates refresh token near expiry with a ~60s grace window instead of immediate deletion', async () => {
      const jwt = (await import('jsonwebtoken')).default;
      const env = (await import('../../config/env')).default;
      const { prisma } = await import('../../database');
      (prisma.user.findUnique as any).mockResolvedValue({ id: 'user-1', status: 'ACTIVE' });

      const expiringSoonToken = jwt.sign(
        { userId: 'user-1', username: 'testuser', rememberMe: true, jti: 'jti-old' },
        env.JWT_REFRESH_SECRET,
        { expiresIn: '5d' }
      );
      mockAuthRepository.findRefreshTokenByHash.mockResolvedValue({
        id: 'rt-old',
        userId: 'user-1',
        revoked: false,
        expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      });
      mockAuthRepository.createRefreshToken.mockResolvedValue({});
      mockAuthRepository.updateRefreshTokenExpiry.mockResolvedValue({ count: 1 });

      const now = Date.now();
      const result = await AuthService.refreshAccessToken({ refreshToken: expiringSoonToken });
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).not.toBe(expiringSoonToken);
      expect(mockAuthRepository.createRefreshToken).toHaveBeenCalledTimes(1);
      expect(mockAuthRepository.deleteRefreshToken).not.toHaveBeenCalled();
      expect(mockAuthRepository.updateRefreshTokenExpiry).toHaveBeenCalledTimes(1);
      const graceDate: Date = mockAuthRepository.updateRefreshTokenExpiry.mock.calls[0][1];
      expect(graceDate.getTime() - now).toBeLessThanOrEqual(65_000);
      expect(graceDate.getTime() - now).toBeGreaterThan(50_000);
    });

    it('rejects revoked tokens, expired tokens, and banned users', async () => {
      const jwt = (await import('jsonwebtoken')).default;
      const env = (await import('../../config/env')).default;
      const { prisma } = await import('../../database');

      const validToken = jwt.sign(
        { userId: 'user-1', username: 'testuser', rememberMe: true, jti: 'jti-revoked' },
        env.JWT_REFRESH_SECRET,
        { expiresIn: '30d' }
      );

      mockAuthRepository.findRefreshTokenByHash.mockResolvedValue({
        id: 'rt-rev',
        userId: 'user-1',
        revoked: true,
        expiresAt: new Date(Date.now() + 10_000),
      });
      await expect(AuthService.refreshAccessToken({ refreshToken: validToken })).rejects.toThrow(
        'Refresh token not found'
      );

      mockAuthRepository.findRefreshTokenByHash.mockResolvedValue({
        id: 'rt-exp',
        userId: 'user-1',
        revoked: false,
        expiresAt: new Date(Date.now() - 10_000),
      });
      await expect(AuthService.refreshAccessToken({ refreshToken: validToken })).rejects.toThrow(
        'Refresh token has expired.'
      );

      mockAuthRepository.findRefreshTokenByHash.mockResolvedValue({
        id: 'rt-ban',
        userId: 'user-1',
        revoked: false,
        expiresAt: new Date(Date.now() + 100_000),
      });
      (prisma.user.findUnique as any).mockResolvedValue({ id: 'user-1', status: 'BANNED' });
      await expect(AuthService.refreshAccessToken({ refreshToken: validToken })).rejects.toThrow(
        'La cuenta está suspendida o baneada'
      );
    });
  });

  describe('requestPasswordReset', () => {
    it('returns generic security message even if user does not exist', async () => {
      mockUserRepository.findByEmail.mockResolvedValue(null);

      const res = await AuthService.requestPasswordReset('nonexistent@example.com');
      expect(res.message).toContain('Si el correo electrónico está registrado');
    });

    it('generates token, updates user, and triggers email when user exists', async () => {
      const { prisma } = await import('../../database');
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'real@example.com',
        username: 'realuser',
        displayName: 'Real Star',
      });

      const res = await AuthService.requestPasswordReset('real@example.com');
      expect(res.message).toContain('Si el correo electrónico está registrado');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            resetPasswordToken: expect.any(String),
            resetPasswordExpires: expect.any(Date),
          }),
        })
      );
    });

    it('clears reset token and throws 503 when email delivery fails', async () => {
      const { prisma } = await import('../../database');
      const { sendPasswordResetEmail } = await import('../../services/email.service');
      (sendPasswordResetEmail as any).mockResolvedValueOnce({ success: false, error: 'Forbidden' });
      mockUserRepository.findByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'real@example.com',
        username: 'realuser',
        displayName: 'Real Star',
      });

      await expect(AuthService.requestPasswordReset('real@example.com')).rejects.toMatchObject({
        statusCode: 503,
        message: expect.stringContaining('No pudimos enviar el correo de recuperación'),
      });
      expect(prisma.user.update).toHaveBeenLastCalledWith({
        where: { id: 'user-1' },
        data: {
          resetPasswordToken: null,
          resetPasswordExpires: null,
        },
      });
    });

    it('throws 503 before looking up user when RESEND_API_KEY is missing in production', async () => {
      const prevNodeEnv = process.env.NODE_ENV;
      const prevKey = process.env.RESEND_API_KEY;
      process.env.NODE_ENV = 'production';
      process.env.RESEND_API_KEY = '';
      try {
        await expect(AuthService.requestPasswordReset('anyone@example.com')).rejects.toMatchObject({
          statusCode: 503,
        });
        expect(mockUserRepository.findByEmail).not.toHaveBeenCalled();
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevNodeEnv;
        if (prevKey === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = prevKey;
      }
    });
  });

  describe('resetPassword', () => {
    it('throws error if token is invalid or expired', async () => {
      const { prisma } = await import('../../database');
      (prisma.user.findFirst as any).mockResolvedValue(null);

      await expect(
        AuthService.resetPassword('invalid-or-expired-token', 'NewSecurePass123!')
      ).rejects.toThrow('El enlace de recuperación es inválido o ha expirado.');
    });

    it('updates password, clears reset token, and revokes refresh tokens on success', async () => {
      const { prisma } = await import('../../database');
      (prisma.user.findFirst as any).mockResolvedValue({
        id: 'user-1',
        email: 'real@example.com',
      });

      const res = await AuthService.resetPassword('valid-token-123', 'NewSecurePass123!');
      expect(res.message).toContain('Contraseña actualizada con éxito');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            password: expect.any(String),
            resetPasswordToken: null,
            resetPasswordExpires: null,
          }),
        })
      );
      expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    });
  });
});
