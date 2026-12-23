import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockPrisma, mockInvalidateAuthCache } = vi.hoisted(() => {
  const tx = {
    user: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    systemLog: {
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
    },
    platformSubscription: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
  };

  return {
    mockInvalidateAuthCache: vi.fn(),
    mockPrisma: {
      ...tx,
      $transaction: vi.fn(async (arg: any) => {
        if (typeof arg === 'function') return arg(tx);
        return Promise.all(arg);
      }),
      platformSubscription: {
        ...tx.platformSubscription,
        findMany: vi.fn(),
      },
      notification: {
        create: vi.fn().mockResolvedValue({}),
      },
      user: {
        ...tx.user,
        updateMany: tx.user.updateMany,
      },
    },
  };
});

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('../auth/authenticate', () => ({
  invalidateUserAuthCache: mockInvalidateAuthCache,
}));

import {
  FREE_TRIAL_DAYS,
  FREE_TRIAL_PLAN,
  TRIAL_MAX_BONUS_DAYS,
  TRIAL_REFERRAL_BONUS_DAYS,
  activateFreeTrial,
  extendTrialForReferral,
  expireOutdatedSubscriptions,
} from './platform-subscriptions.service';

describe('platform-subscriptions free trial & referral bonus', () => {
  const FIXED_NOW = new Date('2026-12-23T00:00:00.000Z');
  const DAY_MS = 24 * 60 * 60 * 1000;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('activates a 7-day STELLAR trial, sets verifiedUntil, logs TRIAL_CLAIMED, and invalidates auth cache', async () => {
    const expectedEnd = new Date(FIXED_NOW.getTime() + FREE_TRIAL_DAYS * DAY_MS);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'u-1',
      status: 'ACTIVE',
      plan: 'FREE',
      role: 'USER',
      verifiedUntil: null,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce(null);
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce(null);
    mockPrisma.user.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.platformSubscription.upsert.mockResolvedValueOnce({
      id: 'sub-1',
      userId: 'u-1',
      plan: FREE_TRIAL_PLAN,
      status: 'TRIAL',
      currentPeriodEnd: expectedEnd,
    });
    mockPrisma.systemLog.create.mockResolvedValueOnce({ id: 'log-1' });

    const res = await activateFreeTrial('u-1');

    expect(res.subscription.status).toBe('TRIAL');
    expect(res.subscription.plan).toBe('STELLAR');
    expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u-1', plan: 'FREE' },
      data: { plan: 'STELLAR', verifiedUntil: expectedEnd },
    });
    expect(mockPrisma.systemLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ message: 'TRIAL_CLAIMED:u-1' }),
      })
    );
    expect(mockInvalidateAuthCache).toHaveBeenCalledWith('u-1');
  });

  it('rejects with 409 if the user already claimed the free trial', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'u-1',
      status: 'ACTIVE',
      plan: 'FREE',
      role: 'USER',
      verifiedUntil: null,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce({ id: 'existing-log' });

    await expect(activateFreeTrial('u-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('rejects with 400 if the user already has a paid plan or staff role', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'u-staff',
      status: 'ACTIVE',
      plan: 'FREE',
      role: 'ADMIN',
      verifiedUntil: null,
    });

    await expect(activateFreeTrial('u-staff')).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('rejects with 409 on race condition when updateMany returns count 0', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'u-1',
      status: 'ACTIVE',
      plan: 'FREE',
      role: 'USER',
      verifiedUntil: null,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce(null);
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce(null);
    mockPrisma.user.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(activateFreeTrial('u-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.platformSubscription.upsert).not.toHaveBeenCalled();
  });

  it('extends an active TRIAL by +2 days and updates verifiedUntil for a verified referral', async () => {
    const currentEnd = new Date(FIXED_NOW.getTime() + 4 * DAY_MS);
    const expectedNewEnd = new Date(currentEnd.getTime() + TRIAL_REFERRAL_BONUS_DAYS * DAY_MS);
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce({
      id: 'sub-1',
      userId: 'ref-1',
      plan: 'STELLAR',
      status: 'TRIAL',
      currentPeriodEnd: currentEnd,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce(null);
    mockPrisma.systemLog.count.mockResolvedValueOnce(1);
    mockPrisma.platformSubscription.update.mockResolvedValueOnce({});
    mockPrisma.user.findUnique.mockResolvedValueOnce({ verifiedUntil: currentEnd });
    mockPrisma.user.update.mockResolvedValueOnce({});
    mockPrisma.systemLog.create.mockResolvedValueOnce({});

    const res = await extendTrialForReferral('ref-1', 'referral-abc');

    expect(res).toEqual({
      extended: true,
      bonusDays: TRIAL_REFERRAL_BONUS_DAYS,
      newPeriodEnd: expectedNewEnd,
    });
    expect(mockPrisma.platformSubscription.update).toHaveBeenCalledWith({
      where: { userId: 'ref-1' },
      data: { currentPeriodEnd: expectedNewEnd },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'ref-1' },
      data: { verifiedUntil: expectedNewEnd },
    });
    expect(mockInvalidateAuthCache).toHaveBeenCalledWith('ref-1');
  });

  it('is idempotent, enforces the +14-day cap, and skips non-trial referrers', async () => {
    const currentEnd = new Date(FIXED_NOW.getTime() + 5 * DAY_MS);

    // Non-trial user
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce({
      userId: 'paid-1',
      status: 'ACTIVE',
      currentPeriodEnd: currentEnd,
    });
    expect(await extendTrialForReferral('paid-1', 'r1')).toEqual({
      extended: false,
      reason: 'NO_ACTIVE_TRIAL',
    });

    // Duplicate referralId
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce({
      userId: 'ref-1',
      plan: 'STELLAR',
      status: 'TRIAL',
      currentPeriodEnd: currentEnd,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce({ id: 'dup' });
    expect(await extendTrialForReferral('ref-1', 'r1')).toEqual({
      extended: false,
      reason: 'ALREADY_APPLIED',
    });

    // Cap reached (7 bonuses * 2 days = 14 days)
    mockPrisma.platformSubscription.findUnique.mockResolvedValueOnce({
      userId: 'ref-1',
      plan: 'STELLAR',
      status: 'TRIAL',
      currentPeriodEnd: currentEnd,
    });
    mockPrisma.systemLog.findFirst.mockResolvedValueOnce(null);
    mockPrisma.systemLog.count.mockResolvedValueOnce(TRIAL_MAX_BONUS_DAYS / TRIAL_REFERRAL_BONUS_DAYS);
    expect(await extendTrialForReferral('ref-1', 'r8')).toEqual({
      extended: false,
      reason: 'CAP_REACHED',
    });
    expect(mockPrisma.platformSubscription.update).not.toHaveBeenCalled();
  });

  it('expires outdated TRIAL subscriptions and downgrades the user back to FREE', async () => {
    const pastEnd = new Date(FIXED_NOW.getTime() - DAY_MS);
    mockPrisma.platformSubscription.findMany.mockResolvedValueOnce([
      {
        id: 'sub-exp',
        userId: 'u-exp',
        plan: 'STELLAR',
        status: 'TRIAL',
        currentPeriodEnd: pastEnd,
        user: {
          id: 'u-exp',
          role: 'USER',
          plan: 'STELLAR',
          verifiedUntil: pastEnd,
        },
      },
    ]);
    mockPrisma.platformSubscription.update.mockResolvedValueOnce({});
    mockPrisma.user.update.mockResolvedValueOnce({});
    mockPrisma.user.updateMany.mockResolvedValueOnce({ count: 0 });

    await expireOutdatedSubscriptions();

    expect(mockPrisma.platformSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ['ACTIVE', 'TRIAL'] },
          currentPeriodEnd: { lt: FIXED_NOW },
        },
      })
    );
    expect(mockPrisma.platformSubscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-exp' },
      data: { status: 'EXPIRED' },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u-exp' },
      data: { plan: 'FREE', verifiedUntil: null },
    });
    expect(mockInvalidateAuthCache).toHaveBeenCalledWith('u-exp');
  });
});
