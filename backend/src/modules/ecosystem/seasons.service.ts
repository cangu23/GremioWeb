import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';
import { addStardust, spendStardust } from './stardust.service';
import * as GamificationRepository from '../gamification/gamification.repository';
import {
  getLevelFromXp,
  PASS_TIERS,
  getTierForLevel,
  getTierProgress,
  isTierRevealed,
  hasAnyRole,
  isStaffRole,
} from '@gremio-estelar/shared';

// ─── Constantes de balance económico del Pase Estelar ──────────
export const XP_PER_PASS_LEVEL = 300;
export const PREMIUM_PASS_STARDUST_COST = 2500;
export const SKIP_LEVEL_STARDUST_COST = 600;
export const PRESTIGE_STARDUST_PER_LEVEL = 20;
export const PRESTIGE_DAILY_CAP_STARDUST = 100;
export const MYSTERY_CHEST_LEVELS = [5, 15, 25, 35, 45];
const UNOPENED_CHEST_ROLLOVER_COMPENSATION = 175;
const MAX_PASS_LEVEL = 50;

export interface ClaimedPassState {
  free: number[];
  premium: number[];
  openedChests: number[];
}

const normalizeLevelArray = (value: unknown): number[] => {
  if (!Array.isArray(value)) return [];
  const unique = new Set<number>();
  for (const item of value) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 1 && n <= MAX_PASS_LEVEL) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
};

export const isLegacyClaimedArray = (raw: string | null | undefined): boolean => {
  if (!raw || !raw.trim()) return false;
  try {
    return Array.isArray(JSON.parse(raw));
  } catch {
    return false;
  }
};

/**
 * Parsea `UserSeasonPass.claimedLevels` soportando tanto el formato antiguo
 * (array `[1,2,3]`) como el nuevo formato dual-track
 * (`{ free: [...], premium: [...], openedChests: [...] }`).
 */
export const parseClaimedLevels = (
  raw: string | null | undefined,
  legacyAssumePremium: boolean,
  legacyOpenedChestCount = 0
): ClaimedPassState => {
  if (!raw || !raw.trim()) {
    return { free: [], premium: [], openedChests: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { free: [], premium: [], openedChests: [] };
  }

  if (Array.isArray(parsed)) {
    const free = normalizeLevelArray(parsed);
    const premium = legacyAssumePremium ? [...free] : [];
    const eligibleChests = MYSTERY_CHEST_LEVELS.filter((lvl) => free.includes(lvl));
    const openedChests = eligibleChests.slice(0, Math.max(0, legacyOpenedChestCount));
    return { free, premium, openedChests };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    return {
      free: normalizeLevelArray(obj.free),
      premium: normalizeLevelArray(obj.premium),
      openedChests: normalizeLevelArray(obj.openedChests).filter((lvl) =>
        MYSTERY_CHEST_LEVELS.includes(lvl)
      ),
    };
  }

  return { free: [], premium: [], openedChests: [] };
};

export const serializeClaimedLevels = (state: ClaimedPassState): string => {
  return JSON.stringify({
    free: normalizeLevelArray(state.free),
    premium: normalizeLevelArray(state.premium),
    openedChests: normalizeLevelArray(state.openedChests).filter((lvl) =>
      MYSTERY_CHEST_LEVELS.includes(lvl)
    ),
  });
};

const getTodayStartUTC = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
};

/** Helper to grant XP without circular dependencies */
const awardXpDirectly = async (userId: string, amount: number) => {
  if (amount <= 0) return;
  const user = await GamificationRepository.getUserGamificationProfile(userId);
  if (!user) return;
  await GamificationRepository.addXpToUser(userId, amount);
  const newTotal = user.xp + amount;
  const newLevel = getLevelFromXp(newTotal);
  if (newLevel > user.level) {
    await GamificationRepository.setUserLevel(userId, newLevel);
  }
};

const hasSeasonStardustPassPurchase = async (
  userId: string,
  seasonStartsAt: Date
): Promise<boolean> => {
  if (!prisma?.stardustTransaction?.findFirst) return false;
  const passPurchase = await prisma.stardustTransaction.findFirst({
    where: {
      userId,
      reason: { contains: 'Pase Estelar Premium' },
      createdAt: { gte: seasonStartsAt },
    },
  });
  return !!passPurchase;
};

// Caché ligero por proceso de temporada activa y niveles del pase.
let activeSeasonCache: { season: any; levels: any[]; timestamp: number } | null = null;
const ACTIVE_SEASON_CACHE_TTL_MS = 60 * 1000;
let syncedSeasonId: string | null = null;
let rolloverInFlight: Promise<any> | null = null;

export const invalidateActiveSeasonCache = () => {
  activeSeasonCache = null;
};

export const closeSeasonAndRollover = async (oldSeason: any) => {
  try {
    // Lock atómico en BD ANTES de procesar auto-reclamos: evita doble rollover
    // y doble entrega de recompensas si dos peticiones llegan al vencer la temporada.
    const locked = await prisma.season.updateMany({
      where: { id: oldSeason.id, active: true },
      data: { active: false },
    });

    if (locked.count === 0) {
      activeSeasonCache = null;
      return prisma.season.findFirst({ where: { active: true } });
    }

    const userPasses = await prisma.userSeasonPass.findMany({
      where: { seasonId: oldSeason.id },
      include: { user: { select: { id: true, username: true } } },
    });

    const passLevels = await prisma.passLevel.findMany({
      where: { seasonId: oldSeason.id },
      orderBy: { level: 'asc' },
    });

    for (const up of userPasses) {
      try {
        let legacyOpenedCount = 0;
        if (isLegacyClaimedArray(up.claimedLevels) && prisma?.stardustTransaction?.count) {
          legacyOpenedCount = await prisma.stardustTransaction.count({
            where: {
              userId: up.userId,
              reason: { equals: 'Cofre Estelar Misterioso' },
              createdAt: { gte: oldSeason.startsAt },
            },
          });
        }

        const state = parseClaimedLevels(up.claimedLevels, up.isPremium, legacyOpenedCount);
        const freeSet = new Set(state.free);
        const premiumSet = new Set(state.premium);
        const openedSet = new Set(state.openedChests);

        let autoStardust = 0;
        let autoXp = 0;

        for (const targetLevel of passLevels) {
          if (targetLevel.level > up.level) continue;

          const freeReward = targetLevel.freeReward ? JSON.parse(targetLevel.freeReward) : null;
          const premiumReward = targetLevel.premiumReward ? JSON.parse(targetLevel.premiumReward) : null;

          if (!freeSet.has(targetLevel.level)) {
            freeSet.add(targetLevel.level);
            if (freeReward) {
              if (freeReward.type === 'stardust') autoStardust += freeReward.amount;
              else if (freeReward.type === 'xp') autoXp += freeReward.amount;
              else if (freeReward.type === 'title') {
                await grantTitleToUser(up.userId, freeReward.label).catch(() => {});
              }
            }
          }

          if (up.isPremium && !premiumSet.has(targetLevel.level)) {
            premiumSet.add(targetLevel.level);
            if (premiumReward) {
              if (premiumReward.type === 'stardust') autoStardust += premiumReward.amount;
              else if (premiumReward.type === 'xp') autoXp += premiumReward.amount;
              else if (premiumReward.type === 'title') {
                await grantTitleToUser(up.userId, premiumReward.label).catch(() => {});
              }
            }
          }
        }

        // Compensar cofres desbloqueados que no fueron abiertos antes del cierre
        for (const chestLvl of MYSTERY_CHEST_LEVELS) {
          if (freeSet.has(chestLvl) && !openedSet.has(chestLvl)) {
            openedSet.add(chestLvl);
            autoStardust += UNOPENED_CHEST_ROLLOVER_COMPENSATION;
          }
        }

        if (autoStardust > 0) {
          await addStardust(
            up.userId,
            autoStardust,
            `Auto-Reclamo Cierre de ${oldSeason.name}`,
            { skipMultiplier: true }
          ).catch(() => {});
        }
        if (autoXp > 0) {
          await awardXpDirectly(up.userId, autoXp).catch(() => {});
        }

        // Grant Season League Commemorative Title
        let leagueTitle = '';
        if (up.level >= 50) {
          leagueTitle = `Campeón T${oldSeason.number} Diamante`;
        } else if (up.level >= 40) {
          leagueTitle = `Veterano T${oldSeason.number} Platino`;
        } else if (up.level >= 30) {
          leagueTitle = `Pionero T${oldSeason.number} Oro`;
        } else if (up.level >= 20) {
          leagueTitle = `Miembro T${oldSeason.number} Plata`;
        } else if (up.level >= 10) {
          leagueTitle = `Aventurero T${oldSeason.number} Bronce`;
        }

        if (leagueTitle) {
          await grantTitleToUser(up.userId, leagueTitle).catch(() => {});
        }

        await prisma.userSeasonPass
          .update({
            where: { id: up.id },
            data: {
              claimedLevels: serializeClaimedLevels({
                free: Array.from(freeSet),
                premium: Array.from(premiumSet),
                openedChests: Array.from(openedSet),
              }),
            },
          })
          .catch(() => {});

        const summaryMsg =
          autoStardust > 0 || autoXp > 0
            ? `La ${oldSeason.name} ha finalizado. Hemos auto-reclamado tus niveles pendientes (+${autoStardust} ★ Stardust, +${autoXp} XP)${leagueTitle ? ` y tu título de temporada: "${leagueTitle}"` : ''}.`
            : `La ${oldSeason.name} ha finalizado.${leagueTitle ? ` ¡Felicidades por obtener tu título de temporada: "${leagueTitle}"!` : ''}`;

        await prisma.notification
          .create({
            data: {
              userId: up.userId,
              type: 'SYSTEM',
              title: '✦ ¡Fin de Temporada!',
              message: summaryMsg,
            },
          })
          .catch(() => {});
      } catch (err) {
        console.error(`Error processing season rollover for user ${up.userId}:`, err);
      }
    }

    const nextNumber = (oldSeason.number || 1) + 1;
    const seasonThemes = [
      { name: `Temporada ${nextNumber}: Vía Láctea ✦`, theme: 'milkyway' },
      { name: `Temporada ${nextNumber}: Nebulosa Mística ✦`, theme: 'nebula' },
      { name: `Temporada ${nextNumber}: Eclipse Cósmico ✦`, theme: 'eclipse' },
      { name: `Temporada ${nextNumber}: Supernova Estelar ✦`, theme: 'supernova' },
      { name: `Temporada ${nextNumber}: Constelación de Cristal ✦`, theme: 'crystal' },
    ];
    const themeInfo = seasonThemes[(nextNumber - 1) % seasonThemes.length];

    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 45 * 24 * 60 * 60 * 1000);

    const newSeason = await prisma.season.create({
      data: {
        name: themeInfo.name,
        theme: themeInfo.theme,
        number: nextNumber,
        startsAt,
        endsAt,
        active: true,
      },
    });

    await seedPassLevels(newSeason.id, { forceSync: true });
    syncedSeasonId = newSeason.id;
    activeSeasonCache = null;
    return newSeason;
  } catch (err) {
    console.error('Error during closeSeasonAndRollover:', err);
    activeSeasonCache = null;
    return null;
  }
};

export const getOrCreateActiveSeason = async () => {
  if (!prisma?.season?.findFirst) return null;

  const now = new Date();
  if (activeSeasonCache && Date.now() - activeSeasonCache.timestamp < ACTIVE_SEASON_CACHE_TTL_MS) {
    const cachedEndsAt = activeSeasonCache.season?.endsAt
      ? new Date(activeSeasonCache.season.endsAt)
      : null;
    if (!cachedEndsAt || cachedEndsAt > now) {
      return activeSeasonCache.season;
    }
    activeSeasonCache = null;
  }

  let season = await prisma.season.findFirst({
    where: { active: true },
    orderBy: { number: 'desc' },
  });

  // Automatic rollover if active season has expired (serialized in-process)
  if (season && season.endsAt && new Date(season.endsAt) <= now) {
    if (!rolloverInFlight) {
      rolloverInFlight = closeSeasonAndRollover(season).finally(() => {
        rolloverInFlight = null;
      });
    }
    await rolloverInFlight;
    season = await prisma.season.findFirst({
      where: { active: true },
      orderBy: { number: 'desc' },
    });
  }

  if (!season) {
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 45 * 24 * 60 * 60 * 1000);

    season = await prisma.season.create({
      data: {
        name: 'Temporada 1: Lluvia de Estrellas ✦',
        theme: 'stars',
        number: 1,
        startsAt,
        endsAt,
        active: true,
      },
    });

    await seedPassLevels(season.id, { forceSync: true });
    syncedSeasonId = season.id;
  } else if (syncedSeasonId !== season.id && Boolean((prisma as any)?.passLevel?.findUnique)) {
    // Sincronización idempotente una sola vez por proceso para alinear niveles
    // existentes con la curva económica balanceada y corregir textos/cofres.
    await seedPassLevels(season.id, { forceSync: true });
    syncedSeasonId = season.id;
  }

  const passLevels = prisma?.passLevel?.findMany
    ? await prisma.passLevel.findMany({
        where: { seasonId: season.id },
        orderBy: { level: 'asc' },
      })
    : [];

  activeSeasonCache = { season, levels: passLevels, timestamp: Date.now() };
  return season;
};

/**
 * Genera recompensas balanceadas linealmente por rango:
 * - Ningún nivel individual (Free + Premium) supera SKIP_LEVEL_STARDUST_COST (600 ★),
 *   eliminando el arbitraje infinito de saltar niveles.
 * - Free total (Lv 1-50): 2,300 ★ + 5 cofres + XP + 5 títulos.
 * - Premium total (Lv 1-50): 6,990 ★ + 5 títulos.
 */
export function generateRewardForLevel(level: number): {
  free: { type: string; amount: number; label: string };
  premium: { type: string; amount: number; label: string };
} {
  const tierIndex = Math.floor((level - 1) / 10); // 0=Bronce, 1=Plata, 2=Oro, 3=Platino, 4=Diamante
  const posInTier = ((level - 1) % 10) + 1; // 1-10 within tier
  const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

  const tierNames = ['Bronce', 'Plata', 'Oro', 'Platino', 'Diamante'];

  // Tier completion rewards (every 10th level)
  if (posInTier === 10) {
    const freeTitles = ['Viajero', 'Explorador', 'Maestro', 'Leyenda', 'Supremo'];
    const premiumTitles = [
      'Coleccionista Estelar',
      'Estratega Estelar',
      'Virtuoso Estelar',
      'Inmortal Estelar',
      'Dios Estelar',
    ];
    return {
      free: {
        type: 'title',
        amount: 1,
        label: `Título: ${tierNames[tierIndex]} ${freeTitles[tierIndex]}`,
      },
      premium: {
        type: 'title',
        amount: 1,
        label: `Título: ${premiumTitles[tierIndex]}`,
      },
    };
  }

  const premiumAmount = round5(60 + tierIndex * 25 + posInTier * (6 + tierIndex * 1.5));

  // Mystery Chest levels (5, 15, 25, 35, 45)
  if (posInTier === 5) {
    return {
      free: {
        type: 'chest',
        amount: 1,
        label: 'Cofre Misterioso Estelar',
      },
      premium: {
        type: 'stardust',
        amount: premiumAmount,
        label: `${premiumAmount} ★ Polvo Estelar`,
      },
    };
  }

  // Regular levels: alternate between stardust (1,3,7,9) and XP (2,4,6,8)
  const isStardustLevel = posInTier % 2 === 1;
  if (isStardustLevel) {
    const freeAmount = round5(35 + tierIndex * 20 + posInTier * (5 + tierIndex * 1.5));
    return {
      free: { type: 'stardust', amount: freeAmount, label: `${freeAmount} ★ Polvo Estelar` },
      premium: { type: 'stardust', amount: premiumAmount, label: `${premiumAmount} ★ Polvo Estelar` },
    };
  }

  const xpAmount = round5(50 + tierIndex * 30 + posInTier * 10);
  return {
    free: { type: 'xp', amount: xpAmount, label: `${xpAmount} XP` },
    premium: { type: 'stardust', amount: premiumAmount, label: `${premiumAmount} ★ Polvo Estelar` },
  };
}

export const seedPassLevels = async (
  seasonId: string,
  options?: { forceSync?: boolean }
) => {
  const forceSync = options?.forceSync === true;
  for (let level = 1; level <= MAX_PASS_LEVEL; level++) {
    const reward = generateRewardForLevel(level);
    const freeRewardJson = JSON.stringify(reward.free);
    const premiumRewardJson = JSON.stringify(reward.premium);

    const existing = await prisma.passLevel.findUnique({
      where: { seasonId_level: { seasonId, level } },
    });

    if (!existing) {
      await prisma.passLevel.create({
        data: {
          seasonId,
          level,
          freeReward: freeRewardJson,
          premiumReward: premiumRewardJson,
        },
      });
    } else if (
      forceSync &&
      (existing.freeReward !== freeRewardJson || existing.premiumReward !== premiumRewardJson)
    ) {
      await prisma.passLevel.update({
        where: { id: existing.id },
        data: {
          freeReward: freeRewardJson,
          premiumReward: premiumRewardJson,
        },
      });
    }
  }
  activeSeasonCache = null;
};

/**
 * Advance Season Pass progress when user earns XP anywhere in the app.
 * Each Pass level requires XP_PER_PASS_LEVEL (300) XP.
 * Levels 50+ enter "Prestigio Infinito" granting +20 ★ Stardust per 300 XP
 * (sin multiplicador y con tope diario de 100 ★/día UTC).
 */
export const addSeasonPassXp = async (
  userId: string,
  xpEarned: number,
  options?: { allowPrestige?: boolean }
) => {
  if (xpEarned <= 0 || !prisma?.season?.findFirst || !prisma?.userSeasonPass?.findUnique) return;
  const allowPrestige = options?.allowPrestige !== false;

  try {
    const season = await getOrCreateActiveSeason();
    if (!season) return;

    let userPass = await prisma.userSeasonPass.findUnique({
      where: { userId_seasonId: { userId, seasonId: season.id } },
    });

    if (!userPass) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { plan: true, role: true },
      });
      const isVip = isStaffRole(user?.role) || hasAnyRole(user?.role, ['VIP_STELLAR']);
      const hasPlan = Boolean(user?.plan && user.plan !== 'FREE');
      const boughtThisSeason =
        isVip || hasPlan ? false : await hasSeasonStardustPassPurchase(userId, season.startsAt);
      const isPremiumUser = Boolean(isVip || hasPlan || boughtThisSeason);

      userPass = await prisma.userSeasonPass.create({
        data: {
          userId,
          seasonId: season.id,
          level: 1,
          xp: 0,
          isPremium: isPremiumUser,
          claimedLevels: serializeClaimedLevels({ free: [], premium: [], openedChests: [] }),
        },
      });
    }

    if (userPass.level >= MAX_PASS_LEVEL && !allowPrestige) {
      return;
    }

    const totalXp = (userPass.xp || 0) + xpEarned;
    const levelsGained = Math.floor(totalXp / XP_PER_PASS_LEVEL);
    const remainderXp = totalXp % XP_PER_PASS_LEVEL;

    if (levelsGained > 0) {
      let prestigeLevels = 0;
      if (userPass.level < MAX_PASS_LEVEL) {
        const rawTarget = userPass.level + levelsGained;
        const newLevel = Math.min(MAX_PASS_LEVEL, rawTarget);
        prestigeLevels = Math.max(0, rawTarget - MAX_PASS_LEVEL);

        await prisma.userSeasonPass.update({
          where: { id: userPass.id },
          data: {
            level: newLevel,
            xp: allowPrestige || newLevel < MAX_PASS_LEVEL ? remainderXp : 0,
          },
        });
      } else {
        prestigeLevels = levelsGained;
        await prisma.userSeasonPass.update({
          where: { id: userPass.id },
          data: {
            xp: remainderXp,
          },
        });
      }

      if (prestigeLevels > 0 && allowPrestige) {
        let earnedToday = 0;
        if (prisma?.stardustTransaction?.findMany) {
          const todayTxs = await prisma.stardustTransaction.findMany({
            where: {
              userId,
              reason: 'Recompensa Prestigio Pase Estelar (Nivel 50+)',
              createdAt: { gte: getTodayStartUTC() },
            },
            select: { amount: true },
          });
          earnedToday = todayTxs.reduce((sum, tx) => sum + (tx.amount > 0 ? tx.amount : 0), 0);
        }

        const remainingCap = Math.max(0, PRESTIGE_DAILY_CAP_STARDUST - earnedToday);
        const bonusStardust = Math.min(remainingCap, prestigeLevels * PRESTIGE_STARDUST_PER_LEVEL);

        if (bonusStardust > 0) {
          await addStardust(
            userId,
            bonusStardust,
            'Recompensa Prestigio Pase Estelar (Nivel 50+)',
            { skipMultiplier: true }
          ).catch(() => {});
        }
      }
    } else {
      await prisma.userSeasonPass.update({
        where: { id: userPass.id },
        data: { xp: remainderXp },
      });
    }
  } catch (err) {
    console.error('Error adding season pass XP:', err);
  }
};

export const getUserSeasonPass = async (userId: string) => {
  const season = await getOrCreateActiveSeason();
  if (!season) throw new AppError('No hay una temporada activa en este momento', 404);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true, role: true, level: true },
  });

  // El Pase Premium gratis queda solo para staff real y roles VIP de pago.
  const isVip = isStaffRole(user?.role) || hasAnyRole(user?.role, ['VIP_STELLAR']);
  const isPremiumUser = Boolean(isVip || (user?.plan && user.plan !== 'FREE'));

  let userPass = await prisma.userSeasonPass.findUnique({
    where: { userId_seasonId: { userId, seasonId: season.id } },
  });

  if (!userPass) {
    const passPurchase = isPremiumUser
      ? false
      : await hasSeasonStardustPassPurchase(userId, season.startsAt);

    userPass = await prisma.userSeasonPass.create({
      data: {
        userId,
        seasonId: season.id,
        level: 1,
        xp: 0,
        isPremium: !!isPremiumUser || !!passPurchase,
        claimedLevels: serializeClaimedLevels({ free: [], premium: [], openedChests: [] }),
      },
    });
  } else {
    // Sync premium state if plan changed or a Stardust purchase exists in THIS season
    let targetPremium = userPass.isPremium || !!isPremiumUser;
    if (!targetPremium) {
      const passPurchase = await hasSeasonStardustPassPurchase(userId, season.startsAt);
      if (passPurchase) targetPremium = true;
    }

    if (userPass.isPremium !== targetPremium) {
      // Si el usuario estaba en formato legacy array como Free, migrarlo ahora
      // a dual-track con `premium: []` para que pueda reclamar retroactivamente.
      const shouldMigrateLegacy = !userPass.isPremium && targetPremium && isLegacyClaimedArray(userPass.claimedLevels);
      let migratedRaw: string | undefined;
      if (shouldMigrateLegacy) {
        const legacyCount = prisma?.stardustTransaction?.count
          ? await prisma.stardustTransaction.count({
              where: {
                userId,
                reason: { equals: 'Cofre Estelar Misterioso' },
                createdAt: { gte: season.startsAt },
              },
            })
          : 0;
        const migratedState = parseClaimedLevels(userPass.claimedLevels, false, legacyCount);
        migratedRaw = serializeClaimedLevels(migratedState);
      }

      userPass = await prisma.userSeasonPass.update({
        where: { id: userPass.id },
        data: {
          isPremium: targetPremium,
          ...(migratedRaw !== undefined ? { claimedLevels: migratedRaw } : {}),
        },
      });
    }
  }

  const cachedSnapshot = activeSeasonCache;
  const cachedLevels =
    cachedSnapshot && cachedSnapshot.season?.id === season.id
      ? cachedSnapshot.levels ?? []
      : [];
  const passLevels =
    cachedLevels.length > 0
      ? cachedLevels
      : await prisma.passLevel.findMany({
          where: { seasonId: season.id },
          orderBy: { level: 'asc' },
        });

  let legacyOpenedCount = 0;
  if (isLegacyClaimedArray(userPass.claimedLevels) && prisma?.stardustTransaction?.count) {
    legacyOpenedCount = await prisma.stardustTransaction.count({
      where: {
        userId,
        reason: { equals: 'Cofre Estelar Misterioso' },
        createdAt: { gte: season.startsAt },
      },
    });
  }

  const claimedState = parseClaimedLevels(
    userPass.claimedLevels,
    userPass.isPremium,
    legacyOpenedCount
  );
  const freeSet = new Set(claimedState.free);
  const premiumSet = new Set(claimedState.premium);
  const openedSet = new Set(claimedState.openedChests);

  const pendingChestLevels = MYSTERY_CHEST_LEVELS.filter(
    (lvl) => freeSet.has(lvl) && !openedSet.has(lvl)
  );

  const mapLevel = (l: any) => {
    const isFreeClaimed = freeSet.has(l.level);
    const isPremiumClaimed = premiumSet.has(l.level);
    const isClaimed = isFreeClaimed && (!userPass!.isPremium || isPremiumClaimed);
    const hasPendingPremium = Boolean(userPass!.isPremium && isFreeClaimed && !isPremiumClaimed);
    return {
      level: l.level,
      freeReward: l.freeReward ? JSON.parse(l.freeReward) : null,
      premiumReward: l.premiumReward ? JSON.parse(l.premiumReward) : null,
      isFreeClaimed,
      isPremiumClaimed,
      isClaimed,
      hasPendingPremium,
      isUnlocked: userPass!.level >= l.level,
    };
  };

  const mappedLevels = passLevels.map(mapLevel);
  const fullyClaimedLevels = mappedLevels.filter((l) => l.isClaimed).map((l) => l.level);

  return {
    season,
    xpPerLevel: XP_PER_PASS_LEVEL,
    skipLevelCost: SKIP_LEVEL_STARDUST_COST,
    premiumCost: PREMIUM_PASS_STARDUST_COST,
    prestigeStardustPerLevel: PRESTIGE_STARDUST_PER_LEVEL,
    prestigeDailyCap: PRESTIGE_DAILY_CAP_STARDUST,
    pendingChests: pendingChestLevels.length,
    pendingChestLevels,
    userPass: {
      ...userPass,
      claimedLevels: fullyClaimedLevels,
      claimedFreeLevels: claimedState.free,
      claimedPremiumLevels: claimedState.premium,
      openedChests: claimedState.openedChests,
      claimedLevelsRaw: userPass.claimedLevels,
    },
    tiers: PASS_TIERS.map((tier) => ({
      ...tier,
      isRevealed: isTierRevealed(tier, userPass!.level),
      levels: mappedLevels.filter((l) => l.level >= tier.minLevel && l.level <= tier.maxLevel),
    })),
    levels: mappedLevels,
    currentTier: getTierForLevel(userPass!.level),
    tierProgress: getTierProgress(userPass!.level),
  };
};

/**
 * Helper to grant a title to user if they don't already have it
 */
const grantTitleToUser = async (userId: string, titleLabel: string) => {
  const cleanName = titleLabel.replace(/^(Título:\s*)/i, '').trim();
  let title = await prisma.title.findUnique({ where: { name: cleanName } });
  if (!title) {
    title = await prisma.title.create({
      data: {
        name: cleanName,
        description: `Título obtenido en el Pase Estelar`,
        requirementType: 'SEASONAL',
      },
    });
  }
  const existingUserTitle = await prisma.userTitle.findUnique({
    where: { userId_titleId: { userId, titleId: title.id } },
  });
  if (!existingUserTitle) {
    await prisma.userTitle.create({
      data: { userId, titleId: title.id },
    });
  }
};

export const claimPassLevel = async (userId: string, levelNumber: number) => {
  const { userPass, levels } = await getUserSeasonPass(userId);
  const targetLevel = levels.find((l) => l.level === levelNumber);

  if (!targetLevel) throw new AppError('Nivel del pase no encontrado', 404);
  if (!targetLevel.isUnlocked) throw new AppError('Aún no has desbloqueado este nivel del pase', 400);
  if (targetLevel.isClaimed) {
    throw new AppError('Ya reclamaste la recompensa de este nivel', 400);
  }

  const claimFree = !targetLevel.isFreeClaimed;
  const claimPremium = Boolean(userPass.isPremium && !targetLevel.isPremiumClaimed);

  if (!claimFree && !claimPremium) {
    throw new AppError('Ya reclamaste la recompensa de este nivel', 400);
  }

  const freeSet = new Set<number>(userPass.claimedFreeLevels);
  const premiumSet = new Set<number>(userPass.claimedPremiumLevels);
  if (claimFree) freeSet.add(levelNumber);
  if (claimPremium) premiumSet.add(levelNumber);

  const nextState: ClaimedPassState = {
    free: Array.from(freeSet),
    premium: Array.from(premiumSet),
    openedChests: [...userPass.openedChests],
  };

  // CAS atómico exacto sobre el valor completo de claimedLevels.
  const claimed = await prisma.userSeasonPass.updateMany({
    where: {
      id: userPass.id,
      claimedLevels: userPass.claimedLevelsRaw,
    },
    data: { claimedLevels: serializeClaimedLevels(nextState) },
  });
  if (claimed.count === 0) {
    throw new AppError('Otra solicitud actualizó este nivel. Intenta de nuevo.', 409);
  }

  const chestUnlocked = claimFree && MYSTERY_CHEST_LEVELS.includes(levelNumber);
  let summary = '';

  if (claimFree && targetLevel.freeReward) {
    if (targetLevel.freeReward.type === 'stardust') {
      const res = await addStardust(
        userId,
        targetLevel.freeReward.amount,
        `Recompensa Pase Nivel ${levelNumber}`,
        { skipMultiplier: true }
      );
      summary += `+${typeof res === 'object' ? res.stardustEarned : targetLevel.freeReward.amount} Stardust ⭐ `;
    } else if (targetLevel.freeReward.type === 'xp') {
      await awardXpDirectly(userId, targetLevel.freeReward.amount).catch(() => {});
      summary += `+${targetLevel.freeReward.amount} XP `;
    } else if (targetLevel.freeReward.type === 'title') {
      await grantTitleToUser(userId, targetLevel.freeReward.label).catch(() => {});
      summary += `Título desbloqueado: "${targetLevel.freeReward.label}" `;
    } else if (targetLevel.freeReward.type === 'chest') {
      summary += `🎁 ¡Cofre Misterioso Estelar desbloqueado! `;
    }
  }

  if (claimPremium && targetLevel.premiumReward) {
    if (targetLevel.premiumReward.type === 'stardust') {
      const res = await addStardust(
        userId,
        targetLevel.premiumReward.amount,
        `Recompensa Premium Pase Nivel ${levelNumber}`,
        { skipMultiplier: true }
      );
      summary += `+${typeof res === 'object' ? res.stardustEarned : targetLevel.premiumReward.amount} Stardust (Premium) ⭐ `;
    } else if (targetLevel.premiumReward.type === 'xp') {
      await awardXpDirectly(userId, targetLevel.premiumReward.amount).catch(() => {});
      summary += `+${targetLevel.premiumReward.amount} XP (Premium) `;
    } else if (targetLevel.premiumReward.type === 'title') {
      await grantTitleToUser(userId, targetLevel.premiumReward.label).catch(() => {});
      summary += `Título Premium desbloqueado: "${targetLevel.premiumReward.label}" `;
    }
  }

  return {
    message: `¡Recompensa Nivel ${levelNumber} reclamada! ${summary.trim()}`,
    claimedLevel: levelNumber,
    chestUnlocked,
  };
};

export const claimAllPassLevels = async (userId: string) => {
  const { userPass, levels } = await getUserSeasonPass(userId);
  const unclaimedUnlockedLevels = levels.filter((l) => l.isUnlocked && !l.isClaimed);

  if (unclaimedUnlockedLevels.length === 0) {
    throw new AppError('No tienes recompensas del pase pendientes por reclamar', 400);
  }

  const freeSet = new Set<number>(userPass.claimedFreeLevels);
  const premiumSet = new Set<number>(userPass.claimedPremiumLevels);

  let totalStardust = 0;
  let totalXp = 0;
  const titlesToGrant: string[] = [];

  for (const targetLevel of unclaimedUnlockedLevels) {
    const claimFree = !targetLevel.isFreeClaimed;
    const claimPremium = Boolean(userPass.isPremium && !targetLevel.isPremiumClaimed);

    if (claimFree) {
      freeSet.add(targetLevel.level);
      if (targetLevel.freeReward) {
        if (targetLevel.freeReward.type === 'stardust') {
          totalStardust += targetLevel.freeReward.amount;
        } else if (targetLevel.freeReward.type === 'xp') {
          totalXp += targetLevel.freeReward.amount;
        } else if (targetLevel.freeReward.type === 'title') {
          titlesToGrant.push(targetLevel.freeReward.label);
        }
      }
    }

    if (claimPremium) {
      premiumSet.add(targetLevel.level);
      if (targetLevel.premiumReward) {
        if (targetLevel.premiumReward.type === 'stardust') {
          totalStardust += targetLevel.premiumReward.amount;
        } else if (targetLevel.premiumReward.type === 'xp') {
          totalXp += targetLevel.premiumReward.amount;
        } else if (targetLevel.premiumReward.type === 'title') {
          titlesToGrant.push(targetLevel.premiumReward.label);
        }
      }
    }
  }

  const nextState: ClaimedPassState = {
    free: Array.from(freeSet),
    premium: Array.from(premiumSet),
    openedChests: [...userPass.openedChests],
  };

  // CAS atómico ANTES de entregar recompensas o títulos
  const claimed = await prisma.userSeasonPass.updateMany({
    where: { id: userPass.id, claimedLevels: userPass.claimedLevelsRaw },
    data: { claimedLevels: serializeClaimedLevels(nextState) },
  });
  if (claimed.count === 0) {
    throw new AppError('Otra solicitud reclamó niveles del pase. Vuelve a intentarlo.', 409);
  }

  const titlesGranted: string[] = [];
  for (const titleLabel of titlesToGrant) {
    await grantTitleToUser(userId, titleLabel).catch(() => {});
    titlesGranted.push(titleLabel);
  }

  if (totalStardust > 0) {
    await addStardust(
      userId,
      totalStardust,
      `Recompensa Pase Estelar (Reclamar Todo - ${unclaimedUnlockedLevels.length} niveles)`,
      { skipMultiplier: true }
    );
  }
  if (totalXp > 0) {
    await awardXpDirectly(userId, totalXp).catch(() => {});
  }

  const pendingChests = MYSTERY_CHEST_LEVELS.filter(
    (lvl) => freeSet.has(lvl) && !nextState.openedChests.includes(lvl)
  ).length;

  return {
    message: `¡Has reclamado ${unclaimedUnlockedLevels.length} nivel(es)! +${totalStardust} ⭐ Stardust, +${totalXp} XP${pendingChests > 0 ? ` · Tienes ${pendingChests} cofre(s) listo(s) para abrir 🎁` : ''}`,
    claimedCount: unclaimedUnlockedLevels.length,
    claimedLevels: unclaimedUnlockedLevels.map((l) => l.level),
    totalStardust,
    totalXp,
    titlesGranted,
    pendingChests,
  };
};

export const buyPremiumWithStardust = async (userId: string) => {
  const { userPass } = await getUserSeasonPass(userId);
  if (userPass.isPremium) {
    throw new AppError('Ya tienes el Pase Premium activo en esta temporada', 400);
  }

  // Si el registro era legacy array como Free, migrarlo a dual-track conservando
  // `premium: []` para que pueda reclamar retroactivamente la fila VIP.
  const shouldMigrateLegacy = isLegacyClaimedArray(userPass.claimedLevelsRaw);
  const migratedRaw = shouldMigrateLegacy
    ? serializeClaimedLevels({
        free: userPass.claimedFreeLevels,
        premium: [],
        openedChests: userPass.openedChests,
      })
    : undefined;

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.userSeasonPass.updateMany({
      where: { id: userPass.id, isPremium: false },
      data: {
        isPremium: true,
        ...(migratedRaw !== undefined ? { claimedLevels: migratedRaw } : {}),
      },
    });
    if (claimed.count === 0) {
      throw new AppError('Ya tienes el Pase Premium activo en esta temporada', 400);
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, stardust: true },
    });
    if (!user) throw new AppError('Usuario no encontrado', 404);
    const isAdmin = hasAnyRole(user.role, ['ADMIN']);
    if (!isAdmin) {
      const debited = await tx.user.updateMany({
        where: { id: userId, stardust: { gte: PREMIUM_PASS_STARDUST_COST } },
        data: { stardust: { decrement: PREMIUM_PASS_STARDUST_COST } },
      });
      if (debited.count === 0) {
        throw new AppError(
          `No tienes suficiente Stardust. Necesitas ⭐ ${PREMIUM_PASS_STARDUST_COST.toLocaleString()}.`,
          400
        );
      }
      await tx.stardustTransaction.create({
        data: {
          userId,
          amount: -PREMIUM_PASS_STARDUST_COST,
          reason: 'Activación de Pase Estelar Premium VIP',
        },
      });
    }
  });

  return {
    message: '¡Felicidades! Has activado el Pase Estelar Premium VIP ⭐ con Stardust',
    isPremium: true,
  };
};

export const skipPassLevelWithStardust = async (userId: string) => {
  const { userPass } = await getUserSeasonPass(userId);
  if (userPass.level >= MAX_PASS_LEVEL) {
    throw new AppError('Ya has alcanzado el nivel máximo (50) del Pase Estelar', 400);
  }

  const nextLevel = Math.min(MAX_PASS_LEVEL, userPass.level + 1);

  // Transacción atómica: evita doble cobro con clics simultáneos y NUNCA incrementa user.level global.
  await prisma.$transaction(async (tx) => {
    const advanced = await tx.userSeasonPass.updateMany({
      where: { id: userPass.id, level: userPass.level },
      data: { level: nextLevel },
    });
    if (advanced.count === 0) {
      throw new AppError('Tu nivel del Pase cambió hace un instante. Intenta de nuevo.', 409);
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, stardust: true },
    });
    if (!user) throw new AppError('Usuario no encontrado', 404);
    const isAdmin = hasAnyRole(user.role, ['ADMIN']);
    if (!isAdmin) {
      const debited = await tx.user.updateMany({
        where: { id: userId, stardust: { gte: SKIP_LEVEL_STARDUST_COST } },
        data: { stardust: { decrement: SKIP_LEVEL_STARDUST_COST } },
      });
      if (debited.count === 0) {
        throw new AppError(
          `No tienes suficiente Stardust. Necesitas ⭐ ${SKIP_LEVEL_STARDUST_COST.toLocaleString()}.`,
          400
        );
      }
      await tx.stardustTransaction.create({
        data: {
          userId,
          amount: -SKIP_LEVEL_STARDUST_COST,
          reason: `Salto de Nivel en Pase Estelar a Nivel ${nextLevel}`,
        },
      });
    }
  });

  return {
    message: `¡Has avanzado al Nivel ${nextLevel} del Pase Estelar!`,
    newLevel: nextLevel,
  };
};

/**
 * Otorga un marco real del catálogo de tienda (`ShopItem` tipo `FRAME`)
 * al inventario (`UserPurchase`) que el usuario aún no posea. Si ya posee
 * todos los marcos (o no hay disponibles), entrega un bono de Stardust.
 */
const grantShopFrameToUser = async (
  userId: string
): Promise<{ frameName: string | null; fallbackStardust: number }> => {
  try {
    if (!prisma?.shopItem?.findMany || !prisma?.userPurchase?.findMany) {
      return { frameName: null, fallbackStardust: 400 };
    }

    const [shopFrames, ownedFrames] = await Promise.all([
      prisma.shopItem.findMany({ where: { type: 'FRAME', active: true } }),
      prisma.userPurchase.findMany({
        where: { userId, item: { type: 'FRAME' } },
        select: { itemId: true },
      }),
    ]);

    const ownedIds = new Set(ownedFrames.map((p) => p.itemId));
    const available = shopFrames.filter((f) => !ownedIds.has(f.id));

    if (available.length === 0) {
      return { frameName: null, fallbackStardust: 400 };
    }

    const chosen = available[Math.floor(Math.random() * available.length)];
    await prisma.userPurchase.create({
      data: { userId, itemId: chosen.id, equipped: false },
    });

    return { frameName: chosen.name, fallbackStardust: 0 };
  } catch (err) {
    console.error('Error granting shop frame from mystery chest:', err);
    return { frameName: null, fallbackStardust: 400 };
  }
};

export const openMysteryChest = async (userId: string) => {
  const { userPass, pendingChestLevels } = await getUserSeasonPass(userId);

  if (!pendingChestLevels || pendingChestLevels.length === 0) {
    throw new AppError(
      'No tienes Cofres Misteriosos pendientes. Reclama un nivel de cofre en el Pase Estelar 🎁',
      429
    );
  }

  const chestLevelToOpen = pendingChestLevels[0];
  const nextState: ClaimedPassState = {
    free: [...userPass.claimedFreeLevels],
    premium: [...userPass.claimedPremiumLevels],
    openedChests: [...userPass.openedChests, chestLevelToOpen],
  };

  // CAS atómico antes de sortear/otorgar el premio (bloquea apertura doble concurrente).
  const reserved = await prisma.userSeasonPass.updateMany({
    where: { id: userPass.id, claimedLevels: userPass.claimedLevelsRaw },
    data: { claimedLevels: serializeClaimedLevels(nextState) },
  });
  if (reserved.count === 0) {
    throw new AppError('El cofre ya está siendo abierto. Intenta nuevamente.', 409);
  }

  const rand = Math.random();
  let stardustAmount = 120;
  let xpAmount = 0;
  let frameGranted: string | null = null;
  let label = '';

  if (rand < 0.65) {
    // Standard Stardust: 120 - 220
    stardustAmount = Math.floor(Math.random() * 101) + 120;
    label = `¡${stardustAmount} ★ Stardust Estelar!`;
  } else if (rand < 0.90) {
    // High Stardust + XP: 250 - 400 + 150 XP
    stardustAmount = Math.floor(Math.random() * 151) + 250;
    xpAmount = 150;
    label = `¡GRAN BOTÍN! +${stardustAmount} ★ Stardust y +${xpAmount} XP!`;
  } else {
    // Legendary reward + real ShopItem FRAME in UserPurchase
    stardustAmount = 500;
    xpAmount = 300;
    const frameResult = await grantShopFrameToUser(userId);
    if (frameResult.frameName) {
      frameGranted = frameResult.frameName;
      label = `¡¡BOTÍN LEGENDARIO!! +${stardustAmount} ★ Stardust, +${xpAmount} XP y Marco "${frameGranted}" añadido a tu inventario!`;
    } else {
      stardustAmount += frameResult.fallbackStardust;
      label = `¡¡BOTÍN LEGENDARIO!! +${stardustAmount} ★ Stardust y +${xpAmount} XP! (Ya tenías todos los marcos)`;
    }
  }

  if (stardustAmount > 0) {
    await addStardust(userId, stardustAmount, 'Cofre Estelar Misterioso', {
      skipMultiplier: true,
    });
  }
  if (xpAmount > 0) {
    await awardXpDirectly(userId, xpAmount).catch(() => {});
  }

  return {
    message: label,
    stardustAmount,
    xpAmount,
    frameGranted,
    openedLevel: chestLevelToOpen,
    pendingChests: pendingChestLevels.length - 1,
  };
};
