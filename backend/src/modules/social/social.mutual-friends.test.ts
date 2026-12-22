import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    follow: {
      findMany: vi.fn(),
    },
    friend: {
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock('../../database', () => ({ prisma: mockPrisma }));
vi.mock('../roulette/roulette.service', () => ({
  calculateStreak: vi.fn().mockResolvedValue({ currentStreak: 0, bestStreak: 0 }),
}));
vi.mock('../notifications/notifications.service', () => ({
  notifyFollow: vi.fn(),
}));
vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../users/profile-stats.service', () => ({
  recordProfileView: vi.fn().mockResolvedValue(undefined),
}));

import { getMutualFriends } from './social.service';

const makeUser = (id: string, username: string) => ({
  id,
  username,
  displayName: username,
  avatarUrl: null,
  role: 'USER',
  plan: 'FREE',
  profileFrame: null,
  verifiedUntil: null,
  vtuberProfile: null,
});

describe('social.service getMutualFriends', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('includes mutual follows and excludes one-way follows', async () => {
    mockPrisma.follow.findMany
      .mockResolvedValueOnce([
        { followingId: 'u-mutual', createdAt: new Date('2026-12-10T00:00:00Z') },
        { followingId: 'u-oneway', createdAt: new Date('2026-12-12T00:00:00Z') },
      ])
      .mockResolvedValueOnce([
        { followerId: 'u-mutual', createdAt: new Date('2026-12-15T00:00:00Z') },
      ]);
    mockPrisma.friend.findMany.mockResolvedValueOnce([]);
    mockPrisma.user.findMany.mockResolvedValueOnce([makeUser('u-mutual', 'Mutual')]);

    const result = await getMutualFriends('me');

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('u-mutual');
    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['u-mutual'] }, status: 'ACTIVE' },
      })
    );
  });

  it('includes accepted friends from both sender and receiver directions and filters by ACCEPTED', async () => {
    mockPrisma.follow.findMany.mockResolvedValueOnce([]);
    mockPrisma.friend.findMany.mockResolvedValueOnce([
      { senderId: 'me', receiverId: 'u-recv', updatedAt: new Date('2026-12-11T00:00:00Z') },
      { senderId: 'u-send', receiverId: 'me', updatedAt: new Date('2026-12-14T00:00:00Z') },
    ]);
    mockPrisma.user.findMany.mockResolvedValueOnce([
      makeUser('u-recv', 'Receiver'),
      makeUser('u-send', 'Sender'),
    ]);

    const result = await getMutualFriends('me');

    expect(mockPrisma.friend.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'ACCEPTED',
          OR: [{ senderId: 'me' }, { receiverId: 'me' }],
        },
      })
    );
    expect(result.map((u: any) => u.id)).toEqual(['u-send', 'u-recv']);
  });

  it('deduplicates users present in both Follow and Friend and orders by most recent timestamp', async () => {
    mockPrisma.follow.findMany
      .mockResolvedValueOnce([
        { followingId: 'u-both', createdAt: new Date('2026-12-10T00:00:00Z') },
        { followingId: 'u-follow-only', createdAt: new Date('2026-12-13T00:00:00Z') },
      ])
      .mockResolvedValueOnce([
        { followerId: 'u-both', createdAt: new Date('2026-12-12T00:00:00Z') },
        { followerId: 'u-follow-only', createdAt: new Date('2026-12-13T00:00:00Z') },
      ]);
    mockPrisma.friend.findMany.mockResolvedValueOnce([
      { senderId: 'u-both', receiverId: 'me', updatedAt: new Date('2026-12-16T00:00:00Z') },
    ]);
    mockPrisma.user.findMany.mockResolvedValueOnce([
      makeUser('u-follow-only', 'FollowOnly'),
      makeUser('u-both', 'Both'),
    ]);

    const result = await getMutualFriends('me');

    expect(result.map((u: any) => u.id)).toEqual(['u-both', 'u-follow-only']);
  });

  it('returns [] without querying users when there are no mutual connections', async () => {
    mockPrisma.follow.findMany
      .mockResolvedValueOnce([{ followingId: 'u-oneway', createdAt: new Date('2026-12-10T00:00:00Z') }])
      .mockResolvedValueOnce([]);
    mockPrisma.friend.findMany.mockResolvedValueOnce([]);

    const result = await getMutualFriends('me');

    expect(result).toEqual([]);
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it('excludes inactive users and never includes the user themselves', async () => {
    mockPrisma.follow.findMany
      .mockResolvedValueOnce([
        { followingId: 'me', createdAt: new Date('2026-12-10T00:00:00Z') },
        { followingId: 'u-inactive', createdAt: new Date('2026-12-11T00:00:00Z') },
      ])
      .mockResolvedValueOnce([
        { followerId: 'u-inactive', createdAt: new Date('2026-12-12T00:00:00Z') },
      ]);
    mockPrisma.friend.findMany.mockResolvedValueOnce([
      { senderId: 'me', receiverId: 'me', updatedAt: new Date('2026-12-15T00:00:00Z') },
    ]);
    mockPrisma.user.findMany.mockResolvedValueOnce([]);

    const result = await getMutualFriends('me');

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['u-inactive'] }, status: 'ACTIVE' },
      })
    );
    expect(result).toEqual([]);
  });
});
