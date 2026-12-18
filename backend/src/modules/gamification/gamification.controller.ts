import { Request, Response, NextFunction } from 'express';
import * as GamificationService from './gamification.service';
import prisma from '../../database/prisma';

// Rate limit for stream XP. Stored in the DB (via a SystemLog marker row) so
// it survives restarts and works across multiple server instances.
const STREAM_XP_COOLDOWN_MS = 4.5 * 60 * 1000; // 4m30s between 5-minute watch ticks
const MAX_STREAM_XP_CLAIMS_PER_DAY = 12; // max 1 hour/day = 180 base XP/day
const STREAM_XP_BASE_PER_TICK = 15;
const STREAM_XP_MARKER_PREFIX = 'STREAM_XP_CLAIM:';
const inFlightStreamClaims = new Set<string>();

export const getMyProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const profile = await GamificationService.getMyGamificationProfile(req.user!.id);
    res.json(profile);
  } catch (err) {
    next(err);
  }
};

export const getLeaderboard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const leaderboard = await GamificationService.getLeaderboard(limit);
    res.json(leaderboard);
  } catch (err) {
    next(err);
  }
};

export const getAllAchievements = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const achievements = await GamificationService.getAllAchievements();
    res.json(achievements);
  } catch (err) {
    next(err);
  }
};

export const awardStreamXp = async (req: Request, res: Response, next: NextFunction) => {
  const userId = req.user!.id;
  if (inFlightStreamClaims.has(userId)) {
    res.status(429).json({ message: 'Ya hay un reclamo de XP en curso. Espera un momento.' });
    return;
  }

  inFlightStreamClaims.add(userId);
  try {
    // Nunca confiar en un valor mayor a 5 min enviado por el cliente: cada
    // tick acreditado vale exactamente 5 minutos (15 XP base).
    const watchMinutes = 5;
    const baseXp = STREAM_XP_BASE_PER_TICK;

    // Rate limiting: cooldown DB (4m30s) + tope diario UTC (12 ticks = 1h/día)
    const markerId = `${STREAM_XP_MARKER_PREFIX}${userId}`;
    const todayStartUTC = new Date();
    todayStartUTC.setUTCHours(0, 0, 0, 0);

    const [lastClaim, claimsToday] = await Promise.all([
      prisma.systemLog.findFirst({
        where: { message: markerId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.systemLog.count({
        where: {
          message: markerId,
          createdAt: { gte: todayStartUTC },
        },
      }),
    ]);

    if (claimsToday >= MAX_STREAM_XP_CLAIMS_PER_DAY) {
      res.status(429).json({
        message: `Límite diario de XP por ver streams alcanzado (${MAX_STREAM_XP_CLAIMS_PER_DAY} reclamos / día). Vuelve mañana.`,
        claimsToday,
      });
      return;
    }

    const lastClaimTime = lastClaim?.createdAt ? new Date(lastClaim.createdAt).getTime() : 0;
    if (lastClaim && Date.now() - lastClaimTime < STREAM_XP_COOLDOWN_MS) {
      const remainingSeconds = Math.ceil((STREAM_XP_COOLDOWN_MS - (Date.now() - lastClaimTime)) / 1000);
      res.status(429).json({
        message: `Debes esperar ${remainingSeconds}s antes de reclamar más XP`,
        cooldownRemaining: remainingSeconds,
      });
      return;
    }

    // Registrar marcador ANTES de otorgar XP para cerrar ventanas concurrentes
    await prisma.systemLog.create({
      data: { level: 'INFO', message: markerId, context: JSON.stringify({ userId, watchMinutes }) },
    });

    const result = await GamificationService.awardCustomXp(userId, baseXp);

    res.json({
      ...result,
      xpAwarded: result.xpAwarded,
      baseXp,
      watchMinutes,
      claimsToday: claimsToday + 1,
      message: `+${result.xpAwarded} XP por ver ${watchMinutes} min de stream`,
    });
  } catch (err) {
    next(err);
  } finally {
    inFlightStreamClaims.delete(userId);
  }
};

export const awardManualAchievement = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId, achievementId } = req.body;
    const result = await GamificationService.awardAchievementManually(userId, achievementId);
    res.json({ message: 'Logro asignado correctamente', result });
  } catch (err) {
    next(err);
  }
};

export const seed = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await GamificationService.seedAchievements();
    res.json({ message: 'Achievements seeded successfully' });
  } catch (err) {
    next(err);
  }
};
