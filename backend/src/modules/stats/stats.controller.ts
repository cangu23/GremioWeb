import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../database';

interface PublicStats {
  totalVtubers: number;
  totalEvents: number;
  totalGuilds: number;
  totalPosts: number;
  totalUsers: number;
}

const STATS_CACHE_TTL_MS = 90 * 1000;
let statsCache: { data: PublicStats; expiresAt: number } | null = null;

export const getPublicStats = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (statsCache && Date.now() < statsCache.expiresAt) {
      res.json(statsCache.data);
      return;
    }

    const [totalVtubers, totalEvents, totalGuilds, totalPosts, totalUsers] = await Promise.all([
      prisma.vTuberProfile.count({ where: { isApproved: true, isHidden: false } }),
      prisma.event.count(),
      prisma.guild.count({ where: { isSuspended: false } }),
      prisma.post.count({ where: { isHidden: false } }),
      prisma.user.count({ where: { status: 'ACTIVE' } }),
    ]);

    const data: PublicStats = { totalVtubers, totalEvents, totalGuilds, totalPosts, totalUsers };
    statsCache = { data, expiresAt: Date.now() + STATS_CACHE_TTL_MS };
    res.json(data);
  } catch (err) {
    next(err);
  }
};
