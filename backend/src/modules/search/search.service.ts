import { attachVerified } from '@gremio-estelar/shared';
import prisma from '../../database/prisma';

export const globalSearch = async (query: string, limit = 5) => {
  if (!query || query.trim().length === 0) {
    return { users: [], guilds: [], posts: [], events: [], hashtags: [] };
  }

  const q = query.trim();
  const cleanTag = q.replace(/^#/, '').toLowerCase();

  const [users, guilds, posts, events, hashtags] = await Promise.all([
    // Search users
    prisma.user.findMany({
      where: {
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
      },
      take: limit,
    }),

    // Search guilds
    prisma.guild.findMany({
      where: {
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
      take: limit,
    }),

    // Search posts
    prisma.post.findMany({
      where: {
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
      take: limit,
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
      take: limit,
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
          take: limit,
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
