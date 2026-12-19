import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express, { type Request, type Response, type NextFunction } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Role,
  hasExactRole,
  canModerateContent,
  canAccessAdminPanel,
} from '@gremio-estelar/shared';

const { okJson, mockPrisma, mockAdminRepo, mockRequestsRepo } = vi.hoisted(() => ({
  okJson: (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
    return Promise.resolve();
  },
  mockPrisma: {
    vtuberRequest: { update: vi.fn() },
    user: { update: vi.fn() },
    streamerProfile: { upsert: vi.fn() },
    vTuberProfile: { upsert: vi.fn() },
    notification: { create: vi.fn() },
  },
  mockAdminRepo: {
    findUserById: vi.fn(),
    createAdminLog: vi.fn(),
  },
  mockRequestsRepo: {
    findRequests: vi.fn(),
    countRequests: vi.fn(),
    findRequestById: vi.fn(),
    findUserRequestPending: vi.fn(),
    createRequest: vi.fn(),
  },
}));

vi.mock('./authenticate', () => ({
  authenticate: (req: Request, _res: Response, next: NextFunction) => {
    req.user = {
      id: (req.headers['x-test-user-id'] as string) || 'tester-1',
      role: (req.headers['x-test-role'] as string) || 'USER',
    } as any;
    next();
  },
  authenticateOptional: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock('./optionalAuth', () => ({
  optionalAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock('../../database', () => ({
  prisma: mockPrisma,
}));

vi.mock('../admin/admin.repository', () => mockAdminRepo);
vi.mock('../admin/requests.repository', () => mockRequestsRepo);
vi.mock('../admin/codes.service', () => ({
  generateCode: vi.fn().mockResolvedValue({ rawCode: 'GC-TEST', name: 'test-code' }),
}));
vi.mock('../notifications/notifications.service', () => ({
  notifyNewStreamerRequest: vi.fn().mockResolvedValue(undefined),
  notifyNewVtuberRequest: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../admin/admin.controller', () => ({
  getDashboardStats: vi.fn(okJson),
  getRecentActivity: vi.fn(okJson),
  listUsers: vi.fn(okJson),
  updateUser: vi.fn(okJson),
  deleteUser: vi.fn(okJson),
  cleanupUserProfiles: vi.fn(okJson),
  grantPlan: vi.fn(okJson),
  revokePlan: vi.fn(okJson),
  listVtubers: vi.fn(okJson),
  updateVtuber: vi.fn(okJson),
  deleteVtuber: vi.fn(okJson),
  listStreamers: vi.fn(okJson),
  updateStreamer: vi.fn(okJson),
  deleteStreamer: vi.fn(okJson),
  listEvents: vi.fn(okJson),
  updateEvent: vi.fn(okJson),
  deleteEvent: vi.fn(okJson),
  listGuilds: vi.fn(okJson),
  getGuildDetail: vi.fn(okJson),
  updateGuild: vi.fn(okJson),
  deleteGuild: vi.fn(okJson),
  listPosts: vi.fn(okJson),
  updatePost: vi.fn(okJson),
  deletePost: vi.fn(okJson),
  restorePost: vi.fn(okJson),
  listComments: vi.fn(okJson),
  updateComment: vi.fn(okJson),
  deleteComment: vi.fn(okJson),
  listReports: vi.fn(okJson),
  resolveReport: vi.fn(okJson),
  listLogs: vi.fn(okJson),
  getPermissionsMatrix: vi.fn(okJson),
}));

vi.mock('../admin/codes.controller', () => ({
  generateCode: vi.fn(okJson),
  listCodes: vi.fn(okJson),
  revokeCode: vi.fn(okJson),
}));

vi.mock('../admin/requests.controller', () => ({
  listRequests: vi.fn(okJson),
  approveRequest: vi.fn(okJson),
  rejectRequest: vi.fn(okJson),
}));

vi.mock('../admin/settings.controller', () => ({
  getAllSettings: vi.fn(okJson),
  updateSettings: vi.fn(okJson),
}));

vi.mock('../admin/stickers.controller', () => ({
  listStickers: vi.fn(okJson),
  createSticker: vi.fn(okJson),
  deleteSticker: vi.fn(okJson),
  batchDeleteStickers: vi.fn(okJson),
}));

vi.mock('../ecosystem/pet-requests.controller', () => ({
  listPetRequestsAdmin: vi.fn(okJson),
  approvePetRequestAdmin: vi.fn(okJson),
  rejectPetRequestAdmin: vi.fn(okJson),
}));

vi.mock('../gamification/gamification.controller', () => ({
  getAllAchievements: vi.fn(okJson),
  getLeaderboard: vi.fn(okJson),
  getMyProfile: vi.fn(okJson),
  awardStreamXp: vi.fn(okJson),
  awardManualAchievement: vi.fn(okJson),
  seed: vi.fn(okJson),
}));

vi.mock('../warnings/warnings.controller', () => ({
  issueWarning: vi.fn(okJson),
  getUserWarnings: vi.fn(okJson),
  listWarnings: vi.fn(okJson),
  deleteChatMessage: vi.fn(okJson),
  deleteFeedPost: vi.fn(okJson),
}));

import { authorize } from './authorize';
import { checkPermission, Permission } from './permissions';
import adminRouter from '../admin/admin.routes';
import gamificationRouter from '../gamification/gamification.routes';
import warningsRouter from '../warnings/warnings.routes';
import * as RequestsService from '../admin/requests.service';

describe('shared role helpers', () => {
  it('hasExactRole does not grant God Mode to ADMIN/OWNER/SYSADMIN', () => {
    expect(hasExactRole('ADMIN', ['VTUBER'])).toBe(false);
    expect(hasExactRole('OWNER', ['MAID'])).toBe(false);
    expect(hasExactRole('ADMIN,VTUBER', ['VTUBER'])).toBe(true);
    expect(hasExactRole(null, ['USER'])).toBe(false);
  });

  it('canModerateContent allows moderation staff and excludes HELPER/non-staff', () => {
    for (const r of ['OWNER', 'SYSADMIN', 'ADMIN', 'STAFF', 'MODERATOR', 'MOD', 'USER,STAFF']) {
      expect(canModerateContent(r)).toBe(true);
    }
    for (const r of ['HELPER', 'USER', 'VTUBER', 'STREAMER', 'MAID', null]) {
      expect(canModerateContent(r)).toBe(false);
    }
  });

  it('canAccessAdminPanel allows HELPER+ and excludes regular/creator roles', () => {
    for (const r of ['OWNER', 'SYSADMIN', 'ADMIN', 'STAFF', 'MODERATOR', 'MOD', 'HELPER']) {
      expect(canAccessAdminPanel(r)).toBe(true);
    }
    for (const r of ['USER', 'VTUBER', 'STREAMER', 'MAID', 'ARTIST', null]) {
      expect(canAccessAdminPanel(r)).toBe(false);
    }
  });
});

describe('authorize middleware', () => {
  const runAuth = (allowed: any[], userRole?: string) => {
    const req: any = userRole ? { user: { role: userRole } } : {};
    let errResult: any;
    let calledNext = false;
    authorize(...(allowed as Role[]))(req, {} as Response, (err?: any) => {
      calledNext = true;
      errResult = err;
    });
    return { calledNext, errResult };
  };

  it('allows single and multiple roles plus God Mode', () => {
    expect(runAuth([Role.STAFF], 'STAFF').errResult).toBeUndefined();
    expect(runAuth([Role.MODERATOR], 'USER,MODERATOR').errResult).toBeUndefined();
    expect(runAuth([Role.MODERATOR], 'OWNER').errResult).toBeUndefined();
    expect(runAuth([Role.MODERATOR], 'SYSADMIN').errResult).toBeUndefined();
    expect(runAuth([Role.MODERATOR], 'ADMIN').errResult).toBeUndefined();
  });

  it('flattens array arguments without crashing', () => {
    expect(runAuth([['ADMIN', 'STAFF', 'MOD']], 'STAFF').errResult).toBeUndefined();
    expect(runAuth([['ADMIN', 'STAFF', 'MOD']], 'USER').errResult?.statusCode).toBe(403);
  });
});

describe('checkPermission matrix', () => {
  it('enforces exact permissions per staff tier', () => {
    expect(checkPermission('OWNER', Permission.VIEW_IP_DEVICES)).toBe(true);
    expect(checkPermission('ADMIN', Permission.MANAGE_USERS)).toBe(true);
    expect(checkPermission('ADMIN', Permission.MANAGE_ECONOMY)).toBe(true);

    expect(checkPermission('STAFF', Permission.VIEW_ADMIN_PANEL)).toBe(true);
    expect(checkPermission('STAFF', Permission.MODERATE_CONTENT)).toBe(true);
    expect(checkPermission('STAFF', Permission.APPROVE_CREATOR_REQUESTS)).toBe(true);
    expect(checkPermission('STAFF', Permission.ISSUE_WARNINGS)).toBe(true);
    expect(checkPermission('STAFF', Permission.MANAGE_USERS)).toBe(false);
    expect(checkPermission('STAFF', Permission.VIEW_SYSTEM_LOGS)).toBe(false);

    expect(checkPermission('MODERATOR', Permission.AWARD_ACHIEVEMENTS)).toBe(true);
    expect(checkPermission('MOD', Permission.MANAGE_NEWS)).toBe(true);
    expect(checkPermission('MOD', Permission.MANAGE_ROLES)).toBe(false);

    expect(checkPermission('HELPER', Permission.VIEW_ADMIN_PANEL)).toBe(true);
    expect(checkPermission('HELPER', Permission.REVIEW_REPORTS)).toBe(true);
    expect(checkPermission('HELPER', Permission.MODERATE_CONTENT)).toBe(false);
    expect(checkPermission('HELPER', Permission.APPROVE_CREATOR_REQUESTS)).toBe(false);

    expect(checkPermission('USER', Permission.VIEW_ADMIN_PANEL)).toBe(false);
  });
});

describe('RBAC route enforcement (real authorize)', () => {
  let server: Server;
  let baseUrl: string;

  const hit = (method: string, path: string, role: string, body?: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'x-test-role': role,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRouter);
    app.use('/api/gamification', gamificationRouter);
    app.use('/api/warnings', warningsRouter);
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err?.statusCode || 500).json({ message: err?.message || 'Error' });
    });
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('STAFF accesses moderation routes and is blocked from admin-only routes', async () => {
    expect((await hit('GET', '/api/admin/dashboard/stats', 'STAFF')).status).toBe(200);
    expect((await hit('GET', '/api/admin/reports', 'STAFF')).status).toBe(200);
    expect((await hit('GET', '/api/admin/posts', 'STAFF')).status).toBe(200);
    expect((await hit('GET', '/api/admin/applications', 'STAFF')).status).toBe(200);

    expect((await hit('GET', '/api/admin/users', 'STAFF')).status).toBe(403);
    expect((await hit('GET', '/api/admin/logs', 'STAFF')).status).toBe(403);
    expect((await hit('POST', '/api/admin/grant-plan', 'STAFF', { targetUser: 'u', plan: 'ASTRO' })).status).toBe(403);
    expect((await hit('GET', '/api/admin/settings', 'STAFF')).status).toBe(403);
  });

  it('MODERATOR and MOD access moderation and are blocked from users, logs, and codes', async () => {
    for (const role of ['MODERATOR', 'MOD']) {
      expect((await hit('GET', '/api/admin/posts', role)).status).toBe(200);
      expect((await hit('GET', '/api/admin/reports', role)).status).toBe(200);
      expect((await hit('GET', '/api/admin/applications', role)).status).toBe(200);
      expect((await hit('GET', '/api/admin/users', role)).status).toBe(403);
      expect((await hit('GET', '/api/admin/logs', role)).status).toBe(403);
      expect((await hit('GET', '/api/admin/codes', role)).status).toBe(403);
    }
  });

  it('HELPER accesses dashboard, reports, and permissions, and is blocked from moderation/admin', async () => {
    expect((await hit('GET', '/api/admin/dashboard/stats', 'HELPER')).status).toBe(200);
    expect((await hit('GET', '/api/admin/reports', 'HELPER')).status).toBe(200);
    expect((await hit('GET', '/api/admin/permissions', 'HELPER')).status).toBe(200);

    expect((await hit('GET', '/api/admin/posts', 'HELPER')).status).toBe(403);
    expect((await hit('GET', '/api/admin/applications', 'HELPER')).status).toBe(403);
    expect((await hit('GET', '/api/admin/users', 'HELPER')).status).toBe(403);
  });

  it('USER, VTUBER, and MAID are blocked from /api/admin/dashboard/stats', async () => {
    for (const role of ['USER', 'VTUBER', 'MAID']) {
      expect((await hit('GET', '/api/admin/dashboard/stats', role)).status).toBe(403);
    }
  });

  it('gamification /award-manual works for STAFF/MODERATOR/MOD without 500; /seed is ADMIN-only', async () => {
    for (const role of ['STAFF', 'MODERATOR', 'MOD']) {
      expect((await hit('POST', '/api/gamification/award-manual', role, {})).status).toBe(200);
      expect((await hit('POST', '/api/gamification/seed', role, {})).status).toBe(403);
    }
    expect((await hit('POST', '/api/gamification/seed', 'ADMIN', {})).status).toBe(200);
  });

  it('warnings routes allow STAFF and MOD, block HELPER', async () => {
    expect((await hit('GET', '/api/warnings', 'STAFF')).status).toBe(200);
    expect((await hit('GET', '/api/warnings', 'MOD')).status).toBe(200);
    expect((await hit('GET', '/api/warnings', 'HELPER')).status).toBe(403);
  });
});

describe('RequestsService privilege escalation protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.vtuberRequest.update.mockResolvedValue({});
    mockPrisma.user.update.mockResolvedValue({});
    mockPrisma.notification.create.mockResolvedValue({});
    mockAdminRepo.createAdminLog.mockResolvedValue({});
    mockRequestsRepo.findRequests.mockResolvedValue([]);
    mockRequestsRepo.countRequests.mockResolvedValue(0);
  });

  it('blocks MODERATOR and STAFF from approving or rejecting ADMIN/MODERATOR/HELPER requests', async () => {
    for (const reviewerRole of ['MODERATOR', 'STAFF']) {
      mockAdminRepo.findUserById.mockResolvedValue({ id: 'reviewer-1', role: reviewerRole });
      for (const reqType of ['ADMIN', 'MODERATOR', 'HELPER']) {
        mockRequestsRepo.findRequestById.mockResolvedValue({
          id: 'req-1',
          userId: 'applicant-1',
          type: reqType,
          status: 'PENDING',
          displayName: 'Applicant',
          user: { username: 'applicant', role: 'USER' },
        });
        await expect(RequestsService.approveRequest('req-1', 'reviewer-1')).rejects.toMatchObject({ statusCode: 403 });
        await expect(RequestsService.rejectRequest('req-1', 'reviewer-1')).rejects.toMatchObject({ statusCode: 403 });
      }
    }
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('allows ADMIN to approve a MODERATOR request', async () => {
    mockAdminRepo.findUserById.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
    mockRequestsRepo.findRequestById.mockResolvedValue({
      id: 'req-mod',
      userId: 'applicant-2',
      type: 'MODERATOR',
      status: 'PENDING',
      displayName: 'New Mod',
      user: { username: 'newmod', role: 'USER' },
    });

    const result = await RequestsService.approveRequest('req-mod', 'admin-1');
    expect(result.message).toContain('aprobada');
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'applicant-2' },
      data: { role: 'USER,MODERATOR' },
    });
  });

  it('blocks self-approval and self-rejection', async () => {
    mockRequestsRepo.findRequestById.mockResolvedValue({
      id: 'req-self',
      userId: 'admin-1',
      type: 'VTUBER',
      status: 'PENDING',
      displayName: 'Self',
      user: { username: 'self', role: 'USER' },
    });

    await expect(RequestsService.approveRequest('req-self', 'admin-1')).rejects.toMatchObject({ statusCode: 403 });
    await expect(RequestsService.rejectRequest('req-self', 'admin-1')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects submitRequest with invalid/privileged type OWNER', async () => {
    await expect(
      RequestsService.submitRequest({ userId: 'u1', type: 'OWNER' as any, displayName: 'Hacker' })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mockRequestsRepo.createRequest).not.toHaveBeenCalled();
  });

  it('hides privileged requests from non-admin viewers in listRequests', async () => {
    const filtered = await RequestsService.listRequests({ page: 1, limit: 20, type: 'ADMIN', viewerRole: 'MODERATOR' });
    expect(filtered.data).toEqual([]);
    expect(mockRequestsRepo.findRequests).not.toHaveBeenCalled();

    await RequestsService.listRequests({ page: 1, limit: 20, viewerRole: 'STAFF' });
    expect(mockRequestsRepo.findRequests).toHaveBeenCalledWith(
      expect.objectContaining({
        excludeTypes: expect.arrayContaining(['OWNER', 'SYSADMIN', 'ADMIN', 'STAFF', 'MODERATOR', 'MOD', 'HELPER']),
      })
    );
  });
});
