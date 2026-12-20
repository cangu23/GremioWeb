import { attachVerified } from '@gremio-estelar/shared';
import prisma from '../../database/prisma';

export const globalSearch = async (query: string, limit = 5) => {
  if (!query || query.trim().length === 0) {
    return { users: [], guilds: [], posts: [], events: [], hashtags: [] };
  }

  const q = query.trim();
  const safeLimit = Math.min(20, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 5));
  const cleanTag = q.replace(/^#/, '').toLowerCase();

  const [users, guilds, posts, events, hashtags] = await Promise.all([
    // Search users
    prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        OR: [
          { username: { contains: q, mode: 'insensitive' as any } },
          { displayName: { contains: q, mode: 'insensitive' as any } },
        ],
      },
      select: {
        id: true,
        username: true,
        displayName: true,
        avatarUrl: true,
        role: true,
        plan: true,
        profileFrame: true,
        verifiedUntil: true,
        vtuberProfile: {
          select: {
            displayName: true,
            avatarUrl: true,
            isVerified: true,
          },
        },
        streamerProfile: {
          select: {
            displayName: true,
            avatarUrl: true,
            isVerified: true,
          },
        },
      },
      take: safeLimit,
    }),

    // Search guilds
    prisma.guild.findMany({
      where: {
        isSuspended: false,
        OR: [
          { name: { contains: q, mode: 'insensitive' as any } },
          { description: { contains: q, mode: 'insensitive' as any } },
        ],
      },
      select: {
        id: true,
        name: true,
        description: true,
        logoUrl: true,
        _count: { select: { members: true } },
      },
      take: safeLimit,
    }),

    // Search posts
    prisma.post.findMany({
      where: {
        isHidden: false,
        content: { contains: q, mode: 'insensitive' as any },
      },
      select: {
        id: true,
        content: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
      take: safeLimit,
      orderBy: { createdAt: 'desc' },
    }),

    // Search events
    prisma.event.findMany({
      where: {
        OR: [
          { title: { contains: q, mode: 'insensitive' as any } },
          { description: { contains: q, mode: 'insensitive' as any } },
        ],
      },
      select: {
        id: true,
        title: true,
        date: true,
        creator: {
          select: { id: true, username: true },
        },
      },
      take: safeLimit,
      orderBy: { date: 'asc' },
    }),

    // Search hashtags with visible posts only
    cleanTag
      ? prisma.hashtag.findMany({
          where: {
            name: { contains: cleanTag, mode: 'insensitive' as any },
            posts: { some: { post: { isHidden: false } } },
          },
          select: {
            id: true,
            name: true,
            _count: { select: { posts: { where: { post: { isHidden: false } } } } },
          },
          orderBy: { posts: { _count: 'desc' } },
          take: safeLimit,
        })
      : Promise.resolve([]),
  ]);

  return {
    users: users.map((u) => attachVerified(u as unknown as Record<string, unknown>)),
    guilds,
    posts,
    events,
    hashtags,
  };
};
