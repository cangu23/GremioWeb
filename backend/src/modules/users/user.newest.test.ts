import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NEW_USER_THRESHOLD_DAYS } from '@gremio-estelar/shared';

const { mockFindNewestUsers } = vi.hoisted(() => ({
  mockFindNewestUsers: vi.fn(),
}));

vi.mock('./user.repository', () => ({
  findById: vi.fn(),
  findByUsername: vi.fn(),
  updateUserProfile: vi.fn(),
  getUserProfileById: vi.fn(),
  findNewestUsers: mockFindNewestUsers,
}));

vi.mock('../subscriptions/platform-subscriptions.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../subscriptions/platform-subscriptions.service')>();
  return {
    ...actual,
    getMyPlatformPlan: vi.fn(),
  };
});

vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../referrals/referral.service', () => ({
  validatePendingReferralOnInscription: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../auth/authenticate', () => ({
  invalidateUserAuthCache: vi.fn(),
}));

import { getNewestUsers } from './user.service';

describe('UserService.getNewestUsers', () => {
  const FIXED_NOW = new Date('2026-12-22T00:00:00.000Z').getTime();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    mockFindNewestUsers.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('passes a cutoff Date matching NEW_USER_THRESHOLD_DAYS (7 days)', async () => {
    await getNewestUsers(6);

    const expectedSince = new Date(FIXED_NOW - NEW_USER_THRESHOLD_DAYS * 24 * 60 * 60 * 1000);
    expect(mockFindNewestUsers).toHaveBeenCalledTimes(1);
    expect(mockFindNewestUsers).toHaveBeenCalledWith(6, expectedSince);
  });

  it('clamps limit to [1, 30]', async () => {
    await getNewestUsers(0);
    await getNewestUsers(100);

    expect(mockFindNewestUsers.mock.calls[0][0]).toBe(1);
    expect(mockFindNewestUsers.mock.calls[1][0]).toBe(30);
  });
});
