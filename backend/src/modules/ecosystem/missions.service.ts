import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';
import { addStardust } from './stardust.service';
import { awardCustomXp } from '../gamification/gamification.service';

export const DEFAULT_MISSIONS = [
  {
    title: '✦ Conexión Estelar Diaria',
    description: 'Entra a Gremio Estelar hoy y reclama tu energía estelar',
    type: 'DAILY',
    goal: 1,
    action: 'DAILY_LOGIN',
    xpReward: 25,
    stardustReward: 10,
  },
  {
    title: '★ Esparcir Cariño',
    description: 'Reacciona a 3 publicaciones o imágenes en el feed',
    type: 'DAILY',
    goal: 3,
    action: 'POST_LIKE',
    xpReward: 20,
    stardustReward: 10,
  },
  {
    title: '✧ Charla en la Comunidad',
    description: 'Deja 1 comentario amigable en cualquier publicación',
    type: 'DAILY',
    goal: 1,
    action: 'COMMENT_CREATE',
    xpReward: 30,
    stardustReward: 15,
  },
  {
    title: '✦ Exploración VTuber',
    description: 'Visita el perfil de cualquier VTuber de la comunidad',
    type: 'DAILY',
    goal: 1,
    action: 'VTUBER_VISIT',
    xpReward: 20,
    stardustReward: 10,
  },
  {
    title: '★ Cuida a una Mascota',
    description: 'Alimenta a tu mascota o a la de un amigo',
    type: 'DAILY',
    goal: 1,
    action: 'PET_FEED',
    xpReward: 30,
    stardustReward: 25,
  },
  {
    title: '✧ Escaparate Estelar',
    description: 'Visita la Tienda Estelar de la comunidad',
    type: 'DAILY',
    goal: 1,
    action: 'SHOP_VISIT',
    xpReward: 15,
    stardustReward: 8,
  },
  {
    title: '✦ Ampliar la Red',
    description: 'Descubre y sigue a un creador o miembro de la comunidad',
    type: 'DAILY',
    goal: 1,
    action: 'USER_FOLLOW',
    xpReward: 20,
    stardustReward: 10,
  },
  {
    title: '★ Ampliar el Gremio',
    description: 'Invita a una persona a ser parte del gremio compartiendo tu enlace',
    type: 'DAILY',
    goal: 1,
    action: 'INVITE_FRIEND',
    xpReward: 40,
    stardustReward: 20,
  },
];

// El seed se ejecuta UNA vez por proceso (con reintento si falla).
let hasSeededMissions = false;
let missionListCache: { data: any; timestamp: number } | null = null;
const MISSION_LIST_CACHE_TTL_MS = 60 * 1000;

export const invalidateMissionListCache = () => {
  missionListCache = null;
};

export const seedDefaultMissions = async () => {
  if (hasSeededMissions) return;
  hasSeededMissions = true;
  try {
    // Deactivate old intrusive or forced missions
    await prisma.mission.updateMany({
      where: { action: { in: ['EVENT_JOIN', 'POST_CREATE', 'NOTE_UPDATE', 'EQUIP_ITEM'] } },
      data: { active: false },
    });

    for (const m of DEFAULT_MISSIONS) {
      const existing = await prisma.mission.findFirst({
        where: { action: m.action, type: m.type },
      });
      if (!existing) {
        await prisma.mission.create({ data: { ...m, active: true } });
      } else {
        await prisma.mission.update({
          where: { id: existing.id },
          data: {
            title: m.title,
            description: m.description,
            goal: m.goal,
            xpReward: m.xpReward,
            stardustReward: m.stardustReward,
            active: true,
          },
        });
      }
    }

    hasSeededMissions = true;
    missionListCache = null;
  } catch (err) {
    console.error('Error seeding default missions:', err);
    hasSeededMissions = false;
  }
};

/** Hash FNV-1a 32-bit determinista para rotación uniforme de misiones */
const hashString = (input: string): number => {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const getDailyRotatedMissions = (
  missions: any[],
  userId: string,
  dateStr = new Date().toISOString().slice(0, 10)
): any[] => {
  const loginMission = missions.find((m) => m.action === 'DAILY_LOGIN');
  const pool = missions.filter((m) => m.action !== 'DAILY_LOGIN');

  if (pool.length === 0) return missions;

  // Cada misión obtiene su propio hash único por usuario y día (evita el sesgo
  // anterior que solo miraba la primera letra de `action`).
  const sortedPool = [...pool].sort((a, b) => {
    const valA = hashString(`${userId}:${dateStr}:${a.action}`);
    const valB = hashString(`${userId}:${dateStr}:${b.action}`);
    return valA - valB;
  });

  const todaysRotated = sortedPool.slice(0, 3);
  return loginMission ? [loginMission, ...todaysRotated] : todaysRotated;
};

const getTodayResetDate = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 0));
};

const getTodayStartUTC = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
};

const getCurrentUtcWeekBounds = (now = new Date()) => {
  const dayOfWeek = now.getUTCDay(); // 0=Dom, 1=Lun, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const weekStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday, 0, 0, 0, 0)
  );
  const weekEnd = new Date(
    Date.UTC(
      weekStart.getUTCFullYear(),
      weekStart.getUTCMonth(),
      weekStart.getUTCDate() + 6,
      23,
      59,
      59,
      0
    )
  );

  // Clave ISO semanal YYYY-Www basada en el jueves de la semana actual
  const thursday = new Date(weekStart);
  thursday.setUTCDate(weekStart.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const weekKey = `${thursday.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;

  return { weekStart, weekEnd, weekKey };
};

/**
 * Misión interna inactiva (`active: false`) usada exclusivamente como clave
 * foránea en `UserMissionProgress` para aprovechar el índice único
 * `@@unique([userId, missionId, resetAt])` como candado atómico de reclamos.
 */
const getOrCreateSystemMission = async (action: 'STREAK_REWARD' | 'COMMUNITY_WEEKLY') => {
  const existing = await prisma.mission.findFirst({ where: { action } });
  if (existing) return existing;

  const meta =
    action === 'STREAK_REWARD'
      ? {
          title: '[Sistema] Recompensa de Racha Diaria',
          description: 'Registro interno de reclamos del calendario de racha diaria.',
          type: 'DAILY',
          goal: 1,
          xpReward: 0,
          stardustReward: 0,
        }
      : {
          title: '[Sistema] Desafío Cooperativo Semanal',
          description: 'Registro interno de reclamos del desafío cooperativo semanal.',
          type: 'WEEKLY',
          goal: 250,
          xpReward: 150,
          stardustReward: 200,
        };

  return prisma.mission.create({
    data: {
      ...meta,
      action,
      active: false,
    },
  });
};

const loadActiveMissions = async (): Promise<any[]> => {
  if (missionListCache && Date.now() - missionListCache.timestamp < MISSION_LIST_CACHE_TTL_MS) {
    return missionListCache.data as any[];
  }
  const missions = await prisma.mission.findMany({
    where: { active: true },
    orderBy: { createdAt: 'asc' },
  });
  missionListCache = { data: missions, timestamp: Date.now() };
  return missions;
};

export const getUserMissions = async (userId: string) => {
  await seedDefaultMissions();
  await trackMissionProgress(userId, 'DAILY_LOGIN').catch(() => {});

  const missions = await loadActiveMissions();

  const progressRecords = await prisma.userMissionProgress.findMany({
    where: {
      userId,
      resetAt: { gte: getTodayStartUTC() },
    },
    orderBy: { createdAt: 'desc' },
  });

  const progressMap = new Map();
  for (const p of progressRecords) {
    if (!progressMap.has(p.missionId)) {
      progressMap.set(p.missionId, p);
    }
  }

  const mapped = missions.map((m) => {
    const userProgress = progressMap.get(m.id);
    const isDone = userProgress ? userProgress.completed || userProgress.progress >= m.goal : false;
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      type: m.type,
      goal: m.goal,
      action: m.action,
      xpReward: m.xpReward,
      stardustReward: m.stardustReward,
      currentProgress: userProgress ? userProgress.progress : 0,
      completed: isDone,
      claimedAt: userProgress?.claimedAt ? userProgress.claimedAt.toISOString() : null,
    };
  });

  // Select today's 4 active missions for this user
  const todaysMissions = getDailyRotatedMissions(mapped, userId);

  return todaysMissions.sort((a, b) => {
    const aClaimed = !!a.claimedAt;
    const bClaimed = !!b.claimedAt;
    const aDone = a.completed || a.currentProgress >= a.goal;
    const bDone = b.completed || b.currentProgress >= b.goal;

    const getPriority = (claimed: boolean, done: boolean) => {
      if (done && !claimed) return 0; // Ready to claim (TOP)
      if (!done && !claimed) return 1; // In progress (MIDDLE)
      return 2; // Claimed / Completed (BOTTOM)
    };

    return getPriority(aClaimed, aDone) - getPriority(bClaimed, bDone);
  });
};

export const trackMissionProgress = async (userId: string, action: string, amount = 1) => {
  try {
    const resetAt = getTodayResetDate();
    const missions = await prisma.mission.findMany({
      where: { action, active: true },
    });

    for (const mission of missions) {
      const existing = await prisma.userMissionProgress.findFirst({
        where: {
          userId,
          missionId: mission.id,
          resetAt: { gte: getTodayStartUTC() },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existing?.completed) continue;

      const newProgress = Math.min(mission.goal, (existing?.progress || 0) + amount);
      const isCompleted = newProgress >= mission.goal;

      if (existing) {
        await prisma.userMissionProgress.update({
          where: { id: existing.id },
          data: {
            progress: newProgress,
            completed: isCompleted,
          },
        });
      } else {
        try {
          await prisma.userMissionProgress.create({
            data: {
              userId,
              missionId: mission.id,
              progress: newProgress,
              completed: isCompleted,
              resetAt,
            },
          });
        } catch (err: any) {
          // Carrera concurrente sobre @@unique([userId, missionId, resetAt]): re-leer y actualizar
          if (err?.code === 'P2002') {
            const raced = await prisma.userMissionProgress.findFirst({
              where: {
                userId,
                missionId: mission.id,
                resetAt,
              },
            });
            if (raced && !raced.completed) {
              const updatedProg = Math.min(mission.goal, raced.progress + amount);
              await prisma.userMissionProgress.update({
                where: { id: raced.id },
                data: {
                  progress: updatedProg,
                  completed: updatedProg >= mission.goal,
                },
              });
            }
          } else {
            throw err;
          }
        }
      }
    }
  } catch (err) {
    console.error('Error tracking mission progress:', err);
  }
};

export const claimMissionReward = async (userId: string, missionId: string) => {
  await seedDefaultMissions();
  const mission = await prisma.mission.findUnique({ where: { id: missionId } });

  if (!mission || !mission.active) {
    throw new AppError('Misión no encontrada', 404);
  }

  // Validar que la misión pertenezca a las 4 misiones rotadas del día para este usuario
  const activeMissions = await loadActiveMissions();
  const todaysRotation = getDailyRotatedMissions(activeMissions, userId);
  if (!todaysRotation.some((m) => m.id === missionId)) {
    throw new AppError('Esta misión no está activa en tu rotación diaria de hoy', 400);
  }

  const progress = await prisma.userMissionProgress.findFirst({
    where: {
      userId,
      missionId,
      resetAt: { gte: getTodayStartUTC() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!progress || (!progress.completed && progress.progress < mission.goal)) {
    throw new AppError('Aún no has completado esta misión', 400);
  }

  if (progress.claimedAt) {
    throw new AppError('Ya reclamaste la recompensa de esta misión', 400);
  }

  const claimed = await prisma.userMissionProgress.updateMany({
    where: { id: progress.id, claimedAt: null },
    data: { claimedAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new AppError('Ya reclamaste la recompensa de esta misión', 400);
  }

  await awardCustomXp(userId, mission.xpReward).catch(() => {});
  const stardustResult = await addStardust(
    userId,
    mission.stardustReward,
    `Misión completada: ${mission.title}`
  );
  const earned =
    typeof stardustResult === 'object' && stardustResult
      ? stardustResult.stardustEarned
      : mission.stardustReward;

  return {
    message: `¡Recompensa reclamada! +${mission.xpReward} XP y +${earned} Stardust ⭐`,
    xpAwarded: mission.xpReward,
    stardustAwarded: earned,
  };
};

export const claimAllMissions = async (userId: string) => {
  const userMissions = await getUserMissions(userId);
  const claimable = userMissions.filter((m) => m.completed && !m.claimedAt);

  if (claimable.length === 0) {
    throw new AppError('No tienes misiones completadas pendientes por reclamar', 400);
  }

  let totalXp = 0;
  let totalStardust = 0;
  let claimedCount = 0;

  for (const m of claimable) {
    const progress = await prisma.userMissionProgress.findFirst({
      where: {
        userId,
        missionId: m.id,
        resetAt: { gte: getTodayStartUTC() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (progress && progress.completed && !progress.claimedAt) {
      const claimed = await prisma.userMissionProgress.updateMany({
        where: { id: progress.id, claimedAt: null },
        data: { claimedAt: new Date() },
      });
      if (claimed.count === 0) continue;
      claimedCount++;
      totalXp += m.xpReward;
      totalStardust += m.stardustReward;
    }
  }

  if (claimedCount === 0) {
    throw new AppError('No tienes misiones completadas pendientes por reclamar', 400);
  }

  if (totalXp > 0) {
    await awardCustomXp(userId, totalXp).catch(() => {});
  }
  if (totalStardust > 0) {
    await addStardust(
      userId,
      totalStardust,
      `Recompensa por Misiones (Reclamar Todo - ${claimedCount} misiones)`
    );
  }

  return {
    message: `¡Has reclamado ${claimedCount} misión(es)! +${totalXp} XP y +${totalStardust} ⭐ Stardust`,
    claimedCount,
    totalXp,
    totalStardust,
  };
};

export const STREAK_REWARDS = [
  { day: 1, stardust: 15, xp: 0, label: '15 ★ Stardust' },
  { day: 2, stardust: 25, xp: 40, label: '25 ★ + 40 XP' },
  { day: 3, stardust: 35, xp: 0, label: '35 ★ Stardust' },
  { day: 4, stardust: 50, xp: 0, label: '50 ★ Stardust' },
  { day: 5, stardust: 65, xp: 80, label: '65 ★ + 80 XP' },
  { day: 6, stardust: 85, xp: 0, label: '85 ★ Stardust' },
  { day: 7, stardust: 150, xp: 150, isChest: true, label: '✦ Bonus Día 7 + 150 ★ + 150 XP' },
];

const computeConsecutiveUtcStreak = (dateStrings: string[]): number => {
  if (dateStrings.length === 0) return 0;
  const uniqueSet = new Set(dateStrings);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const yesterday = new Date(now);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  let cursorStr: string | null = null;
  if (uniqueSet.has(todayStr)) cursorStr = todayStr;
  else if (uniqueSet.has(yesterdayStr)) cursorStr = yesterdayStr;
  else return 0;

  let streak = 0;
  const cursor = new Date(`${cursorStr}T00:00:00.000Z`);
  while (uniqueSet.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
};

export const getDailyStreak = async (userId: string) => {
  await trackMissionProgress(userId, 'DAILY_LOGIN').catch(() => {});
  const todayStart = getTodayStartUTC();
  const todayReset = getTodayResetDate();
  const lookbackStart = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);

  const loginMission = await prisma.mission.findFirst({ where: { action: 'DAILY_LOGIN' } });
  const streakMission = await getOrCreateSystemMission('STREAK_REWARD');

  const dateStrings: string[] = [];
  let hasCheckedInToday = false;

  if (loginMission) {
    const loginRows = await prisma.userMissionProgress.findMany({
      where: {
        userId,
        missionId: loginMission.id,
        completed: true,
        resetAt: { gte: lookbackStart },
      },
      select: { resetAt: true },
    });

    for (const row of loginRows) {
      dateStrings.push(new Date(row.resetAt).toISOString().slice(0, 10));
      if (new Date(row.resetAt) >= todayStart) {
        hasCheckedInToday = true;
      }
    }
  }

  if (prisma?.dailyReward?.findMany) {
    const dailyRewards = await prisma.dailyReward.findMany({
      where: { userId, claimedAt: { gte: lookbackStart } },
      select: { claimDate: true, claimedAt: true },
    });
    for (const dr of dailyRewards) {
      dateStrings.push(dr.claimDate || new Date(dr.claimedAt).toISOString().slice(0, 10));
    }
  }

  const consecutive = computeConsecutiveUtcStreak(dateStrings);
  const currentStreak = Math.max(hasCheckedInToday ? 1 : 0, consecutive);
  const cycleDay = currentStreak > 0 ? ((currentStreak - 1) % 7) + 1 : 1;

  const claimedTodayRow = await prisma.userMissionProgress.findFirst({
    where: {
      userId,
      missionId: streakMission.id,
      resetAt: todayReset,
    },
    select: { claimedAt: true },
  });
  const claimedToday = Boolean(claimedTodayRow?.claimedAt);

  return {
    currentStreak,
    cycleDay,
    hasCheckedInToday,
    canClaimToday: !claimedToday && hasCheckedInToday,
    claimedToday,
    days: STREAK_REWARDS.map((r) => ({
      ...r,
      isCompleted: r.day < cycleDay || (r.day === cycleDay && claimedToday),
      isCurrent: r.day === cycleDay,
    })),
  };
};

export const claimDailyStreakReward = async (userId: string) => {
  const streak = await getDailyStreak(userId);
  if (streak.claimedToday) {
    throw new AppError('Ya reclamaste tu recompensa de racha diaria hoy', 400);
  }

  const reward = STREAK_REWARDS.find((r) => r.day === streak.cycleDay) || STREAK_REWARDS[0];
  const streakMission = await getOrCreateSystemMission('STREAK_REWARD');
  const todayReset = getTodayResetDate();

  // Candado atómico en Postgres mediante @@unique([userId, missionId, resetAt])
  try {
    await prisma.userMissionProgress.create({
      data: {
        userId,
        missionId: streakMission.id,
        progress: streak.cycleDay,
        completed: true,
        claimedAt: new Date(),
        resetAt: todayReset,
      },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      throw new AppError('Ya reclamaste tu recompensa de racha diaria hoy', 400);
    }
    throw err;
  }

  const bonusChestStardust = reward.isChest
    ? Math.floor(Math.random() * 71) + 50 // +50 a +120 ★ bonus Día 7
    : 0;
  const totalStardust = reward.stardust + bonusChestStardust;

  if (totalStardust > 0) {
    await addStardust(userId, totalStardust, `Racha Diaria Día ${reward.day}`, {
      skipMultiplier: true,
    });
  }
  if (reward.xp > 0) {
    await awardCustomXp(userId, reward.xp).catch(() => {});
  }

  const chestSuffix =
    bonusChestStardust > 0 ? ` (incluye +${bonusChestStardust} ★ del cofre de Día 7)` : '';

  return {
    message: `¡Racha Día ${reward.day} reclamada! +${totalStardust} ⭐ Stardust${reward.xp > 0 ? ` y +${reward.xp} XP` : ''}${chestSuffix}`,
    day: reward.day,
    stardustAwarded: totalStardust,
    xpAwarded: reward.xp,
    bonusChestStardust,
  };
};

export const getCommunityChallenge = async (userId?: string) => {
  const { weekStart, weekEnd, weekKey } = getCurrentUtcWeekBounds();
  const [postsCount, commentsCount] = await Promise.all([
    prisma.post.count({ where: { createdAt: { gte: weekStart } } }),
    prisma.comment.count({ where: { createdAt: { gte: weekStart } } }),
  ]);

  const totalContrib = postsCount + commentsCount;
  const GOAL = 250;
  const REWARD_STARDUST = 200;
  const REWARD_XP = 150;
  const progressPct = Math.min(100, Math.round((totalContrib / GOAL) * 100));
  const completed = totalContrib >= GOAL;

  let hasClaimed = false;
  if (userId) {
    const weeklyMission = await getOrCreateSystemMission('COMMUNITY_WEEKLY');
    const existingClaim = await prisma.userMissionProgress.findFirst({
      where: {
        userId,
        missionId: weeklyMission.id,
        resetAt: weekEnd,
      },
      select: { claimedAt: true },
    });
    hasClaimed = Boolean(existingClaim?.claimedAt);
  }

  return {
    title: '✦ Desafío Semanal de la Comunidad',
    description:
      'Entre todos los miembros del Gremio, alcancen 250 publicaciones y comentarios esta semana.',
    goal: GOAL,
    currentProgress: totalContrib,
    progressPct,
    completed,
    rewardStardust: REWARD_STARDUST,
    rewardXp: REWARD_XP,
    weekKey,
    hasClaimed,
    canClaim: completed && !hasClaimed,
  };
};

export const claimCommunityChallenge = async (userId: string) => {
  const challenge = await getCommunityChallenge(userId);
  if (!challenge.completed) {
    throw new AppError('El desafío semanal aún no ha alcanzado la meta', 400);
  }
  if (challenge.hasClaimed) {
    throw new AppError('Ya reclamaste la recompensa del desafío de esta semana', 400);
  }

  const { weekEnd, weekKey } = getCurrentUtcWeekBounds();
  const weeklyMission = await getOrCreateSystemMission('COMMUNITY_WEEKLY');

  // Candado atómico por usuario y semana mediante @@unique([userId, missionId, resetAt])
  try {
    await prisma.userMissionProgress.create({
      data: {
        userId,
        missionId: weeklyMission.id,
        progress: challenge.goal,
        completed: true,
        claimedAt: new Date(),
        resetAt: weekEnd,
      },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      throw new AppError('Ya reclamaste la recompensa del desafío de esta semana', 400);
    }
    throw err;
  }

  await addStardust(
    userId,
    challenge.rewardStardust,
    `Desafío Semanal de la Comunidad (${weekKey})`,
    { skipMultiplier: true }
  );
  await awardCustomXp(userId, challenge.rewardXp).catch(() => {});

  return {
    message: `¡Recompensa del Desafío Semanal reclamada! +${challenge.rewardStardust} ⭐ Stardust y +${challenge.rewardXp} XP`,
    stardustAwarded: challenge.rewardStardust,
    xpAwarded: challenge.rewardXp,
    weekKey,
  };
};
