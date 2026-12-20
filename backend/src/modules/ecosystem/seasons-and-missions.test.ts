import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks (vi.hoisted so they initialize before vi.mock) ──
const mockPrisma = vi.hoisted(() => {
  const client: any = {
    season: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
  passLevel: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  userSeasonPass: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  stardustTransaction: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  title: { findUnique: vi.fn(), create: vi.fn() },
  userTitle: { findUnique: vi.fn(), create: vi.fn() },
  notification: { create: vi.fn() },
  shopItem: { findMany: vi.fn() },
  userPurchase: { findMany: vi.fn(), create: vi.fn() },
  mission: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  userMissionProgress: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  dailyReward: { findMany: vi.fn() },
  post: { count: vi.fn() },
  comment: { count: vi.fn() },
  systemLog: {
    findFirst: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
  },
  };
  client.$transaction = vi.fn(async (arg: any) =>
    typeof arg === 'function' ? arg(client) : Promise.all(arg)
  );
  return client;
});

const mockAddStardust = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ stardustEarned: 100, newBalance: 1000, multiplier: 1 })
);
const mockSpendStardust = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ stardustSpent: 600, newBalance: 400 })
);
const mockAwardCustomXp = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ xpAwarded: 15, baseXp: 15, multiplier: 1, totalXp: 15, level: 1, levelUp: false, newAchievements: [] })
);

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('./stardust.service', () => ({
  addStardust: mockAddStardust,
  spendStardust: mockSpendStardust,
}));
vi.mock('../gamification/gamification.service', () => ({
  awardCustomXp: mockAwardCustomXp,
}));
vi.mock('../gamification/gamification.repository', () => ({
  getUserGamificationProfile: vi.fn().mockResolvedValue({ id: 'u1', xp: 100, level: 2 }),
  addXpToUser: vi.fn().mockResolvedValue({}),
  setUserLevel: vi.fn().mockResolvedValue({}),
}));

import {
  generateRewardForLevel,
  parseClaimedLevels,
  serializeClaimedLevels,
  claimPassLevel,
  openMysteryChest,
  skipPassLevelWithStardust,
  closeSeasonAndRollover,
  invalidateActiveSeasonCache,
  SKIP_LEVEL_STARDUST_COST,
  MYSTERY_CHEST_LEVELS,
} from './seasons.service';
import {
  getDailyRotatedMissions,
  claimMissionReward,
  claimDailyStreakReward,
  claimCommunityChallenge,
  DEFAULT_MISSIONS,
} from './missions.service';
import { awardStreamXp } from '../gamification/gamification.controller';

const ACTIVE_SEASON = {
  id: 'season-2',
  name: 'Temporada 2: Nebulosa Mística ✦',
  theme: 'nebula',
  number: 2,
  startsAt: new Date('2026-11-08T00:00:00.000Z'),
  endsAt: new Date('2027-02-01T00:00:00.000Z'),
  active: true,
};

const ALL_PASS_LEVELS = Array.from({ length: 50 }, (_, i) => {
  const level = i + 1;
  const reward = generateRewardForLevel(level);
  return {
    id: `pl-${level}`,
    seasonId: ACTIVE_SEASON.id,
    level,
    freeReward: JSON.stringify(reward.free),
    premiumReward: JSON.stringify(reward.premium),
  };
});

describe('Pase Estelar — Economía, Dual-Track, Cofres y Rollover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateActiveSeasonCache();
    mockPrisma.season.findFirst.mockResolvedValue(ACTIVE_SEASON);
    mockPrisma.passLevel.findMany.mockResolvedValue(ALL_PASS_LEVELS);
    mockPrisma.passLevel.findUnique.mockImplementation(async ({ where }: any) => {
      return ALL_PASS_LEVELS.find((l) => l.level === where.seasonId_level.level) || null;
    });
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      plan: 'FREE',
      role: 'USER',
      level: 5,
      stardust: 5000,
    });
    mockPrisma.stardustTransaction.findFirst.mockResolvedValue(null);
    mockPrisma.stardustTransaction.count.mockResolvedValue(0);
    mockPrisma.stardustTransaction.findMany.mockResolvedValue([]);
  });

  it('ningún nivel individual supera SKIP_LEVEL_STARDUST_COST y corrige nivel 50 y cofres', () => {
    let freeTotal = 0;
    let premiumTotal = 0;

    for (let level = 1; level <= 50; level++) {
      const r = generateRewardForLevel(level);
      const levelFree = r.free.type === 'stardust' ? r.free.amount : 0;
      const levelPrem = r.premium.type === 'stardust' ? r.premium.amount : 0;

      freeTotal += levelFree;
      premiumTotal += levelPrem;
      expect(levelFree + levelPrem).toBeLessThan(SKIP_LEVEL_STARDUST_COST);
    }

    expect(freeTotal).toBe(2300);
    expect(premiumTotal).toBe(6990);

    const lvl50 = generateRewardForLevel(50);
    expect(lvl50.premium.label).toBe('Título: Dios Estelar');
    expect(lvl50.premium.label).not.toContain('Estelar Estelar');

    for (const chestLevel of MYSTERY_CHEST_LEVELS) {
      const r = generateRewardForLevel(chestLevel);
      expect(r.free.type).toBe('chest');
    }
  });

  it('parseClaimedLevels mantiene retrocompatibilidad con arrays legacy Free y Premium', () => {
    const freeLegacy = parseClaimedLevels('[1,2,5,3]', false, 0);
    expect(freeLegacy).toEqual({ free: [1, 2, 3, 5], premium: [], openedChests: [] });

    const premiumLegacy = parseClaimedLevels('[1,5,15]', true, 1);
    expect(premiumLegacy).toEqual({ free: [1, 5, 15], premium: [1, 5, 15], openedChests: [5] });

    const dualRaw = serializeClaimedLevels({ free: [5, 1], premium: [1], openedChests: [5] });
    expect(parseClaimedLevels(dualRaw, true, 0)).toEqual({
      free: [1, 5],
      premium: [1],
      openedChests: [5],
    });
  });

  it('claimPassLevel permite reclamo retroactivo VIP sin duplicar Free y usa skipMultiplier', async () => {
    const raw = serializeClaimedLevels({ free: [1], premium: [], openedChests: [] });
    mockPrisma.userSeasonPass.findUnique.mockResolvedValue({
      id: 'usp-1',
      userId: 'u1',
      seasonId: ACTIVE_SEASON.id,
      level: 5,
      xp: 0,
      isPremium: true,
      claimedLevels: raw,
    });
    mockPrisma.userSeasonPass.updateMany.mockResolvedValue({ count: 1 });

    const res = await claimPassLevel('u1', 1);
    expect(res.claimedLevel).toBe(1);
    expect(res.chestUnlocked).toBe(false);

    // Solo debe otorgar el premio Premium balanceado (65 ★), nunca repetir Free (40 ★)
    expect(mockAddStardust).toHaveBeenCalledTimes(1);
    expect(mockAddStardust).toHaveBeenCalledWith(
      'u1',
      65,
      'Recompensa Premium Pase Nivel 1',
      { skipMultiplier: true }
    );
  });

  it('claimPassLevel rechaza doble reclamo concurrente cuando el CAS devuelve count=0', async () => {
    const raw = serializeClaimedLevels({ free: [], premium: [], openedChests: [] });
    mockPrisma.userSeasonPass.findUnique.mockResolvedValue({
      id: 'usp-1',
      userId: 'u1',
      seasonId: ACTIVE_SEASON.id,
      level: 3,
      xp: 0,
      isPremium: false,
      claimedLevels: raw,
    });
    mockPrisma.userSeasonPass.updateMany.mockResolvedValue({ count: 0 });

    await expect(claimPassLevel('u1', 1)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('openMysteryChest usa CAS atómico y entrega marco real en UserPurchase (no user.profileFrame)', async () => {
    const raw = serializeClaimedLevels({ free: [5], premium: [], openedChests: [] });
    mockPrisma.userSeasonPass.findUnique.mockResolvedValue({
      id: 'usp-1',
      userId: 'u1',
      seasonId: ACTIVE_SEASON.id,
      level: 5,
      xp: 0,
      isPremium: false,
      claimedLevels: raw,
    });
    mockPrisma.userSeasonPass.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.shopItem.findMany.mockResolvedValue([{ id: 'frame-1', name: 'Marco Dorado', type: 'FRAME', active: true }]);
    mockPrisma.userPurchase.findMany.mockResolvedValue([]);
    mockPrisma.userPurchase.create.mockResolvedValue({ id: 'up-1' });

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.95);
    try {
      const result = await openMysteryChest('u1');
      expect(result.frameGranted).toBe('Marco Dorado');
      expect(result.pendingChests).toBe(0);
      expect(mockPrisma.userPurchase.create).toHaveBeenCalledWith({
        data: { userId: 'u1', itemId: 'frame-1', equipped: false },
      });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockAddStardust).toHaveBeenCalledWith('u1', 500, 'Cofre Estelar Misterioso', {
        skipMultiplier: true,
      });
    } finally {
      randomSpy.mockRestore();
    }

    // Si CAS falla por concurrencia → 409 sin entregar Stardust
    mockAddStardust.mockClear();
    mockPrisma.userSeasonPass.updateMany.mockResolvedValue({ count: 0 });
    await expect(openMysteryChest('u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('skipPassLevelWithStardust cobra 600 ★ atómicamente y NO incrementa user.level', async () => {
    mockPrisma.userSeasonPass.findUnique.mockResolvedValue({
      id: 'usp-1',
      userId: 'u1',
      seasonId: ACTIVE_SEASON.id,
      level: 10,
      xp: 0,
      isPremium: false,
      claimedLevels: serializeClaimedLevels({ free: [], premium: [], openedChests: [] }),
    });
    mockPrisma.userSeasonPass.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.stardustTransaction.create.mockResolvedValue({});

    const res = await skipPassLevelWithStardust('u1');
    expect(res.newLevel).toBe(11);
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.userSeasonPass.updateMany).toHaveBeenCalledWith({
      where: { id: 'usp-1', level: 10 },
      data: { level: 11 },
    });
    expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1', stardust: { gte: SKIP_LEVEL_STARDUST_COST } },
      data: { stardust: { decrement: SKIP_LEVEL_STARDUST_COST } },
    });
    expect(mockPrisma.stardustTransaction.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        amount: -SKIP_LEVEL_STARDUST_COST,
        reason: 'Salto de Nivel en Pase Estelar a Nivel 11',
      },
    });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('closeSeasonAndRollover aborta de inmediato si otra instancia ya desactivó la temporada', async () => {
    mockPrisma.season.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.season.findFirst.mockResolvedValue({ id: 'season-3', number: 3, active: true });

    const next = await closeSeasonAndRollover({ id: 'season-2', number: 2, active: true });
    expect(next?.id).toBe('season-3');
    expect(mockPrisma.userSeasonPass.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.season.create).not.toHaveBeenCalled();
  });
});

describe('Misiones, Racha Diaria, Desafío Semanal y Stream XP', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.mission.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.mission.update.mockResolvedValue({});
    mockPrisma.mission.findFirst.mockResolvedValue({ id: 'm-sys', action: 'STREAK_REWARD', active: false });
    mockPrisma.mission.findMany.mockResolvedValue(
      DEFAULT_MISSIONS.map((m, idx) => ({ ...m, id: `m-${idx}`, active: true }))
    );
    mockPrisma.userMissionProgress.findMany.mockResolvedValue([]);
    mockPrisma.userMissionProgress.findFirst.mockResolvedValue(null);
    mockPrisma.dailyReward.findMany.mockResolvedValue([]);
  });

  it('getDailyRotatedMissions rota uniformemente todas las misiones del pool con FNV-1a', () => {
    const missions = DEFAULT_MISSIONS.map((m, idx) => ({ ...m, id: `m-${idx}`, active: true }));
    const seen = new Set<string>();

    for (let day = 1; day <= 31; day++) {
      const dateStr = `2026-12-${String(day).padStart(2, '0')}`;
      const selected = getDailyRotatedMissions(missions, 'user-abc', dateStr);
      expect(selected).toHaveLength(4);
      expect(selected[0].action).toBe('DAILY_LOGIN');
      selected.forEach((m) => seen.add(m.action));
    }

    // Todas las 8 misiones (DAILY_LOGIN + 7 del pool) deben haber salido
    expect(seen.size).toBe(DEFAULT_MISSIONS.length);
  });

  it('claimMissionReward rechaza una misión que no pertenece a la rotación del día', async () => {
    const missions = DEFAULT_MISSIONS.map((m, idx) => ({ ...m, id: `m-${idx}`, active: true }));
    const todays = new Set(getDailyRotatedMissions(missions, 'u-rot').map((m) => m.id));
    const outside = missions.find((m) => !todays.has(m.id))!;

    mockPrisma.mission.findUnique.mockResolvedValue(outside);

    await expect(claimMissionReward('u-rot', outside.id)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('claimDailyStreakReward bloquea doble reclamo con P2002', async () => {
    mockPrisma.mission.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.action === 'DAILY_LOGIN') return { id: 'm-login', action: 'DAILY_LOGIN', active: true };
      return { id: 'm-streak', action: 'STREAK_REWARD', active: false };
    });
    mockPrisma.userMissionProgress.findMany.mockResolvedValue([
      { resetAt: new Date() },
    ]);
    mockPrisma.userMissionProgress.create.mockRejectedValue({ code: 'P2002' });

    await expect(claimDailyStreakReward('u1')).rejects.toThrow(
      'Ya reclamaste tu recompensa de racha diaria hoy'
    );
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('claimCommunityChallenge bloquea doble reclamo semanal con P2002', async () => {
    mockPrisma.post.count.mockResolvedValue(200);
    mockPrisma.comment.count.mockResolvedValue(80);
    mockPrisma.userMissionProgress.create.mockRejectedValue({ code: 'P2002' });

    await expect(claimCommunityChallenge('u1')).rejects.toThrow(
      'Ya reclamaste la recompensa del desafío de esta semana'
    );
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('awardStreamXp ignora minutes=60, fija 5 min (15 XP base) y respeta tope diario de 12', async () => {
    const req: any = { user: { id: 'stream-u1' }, body: { minutes: 60 } };
    const res: any = {
      statusCode: 200,
      payload: null,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: any) {
        this.payload = body;
        return this;
      },
    };
    const next = vi.fn();

    mockPrisma.systemLog.findFirst.mockResolvedValue(null);
    mockPrisma.systemLog.count.mockResolvedValue(0);
    mockPrisma.systemLog.create.mockResolvedValue({ id: 'log-1' });

    await awardStreamXp(req, res, next);
    expect(mockAwardCustomXp).toHaveBeenCalledWith('stream-u1', 15);
    expect(res.payload.watchMinutes).toBe(5);
    expect(res.payload.baseXp).toBe(15);

    // Tope diario alcanzado → 429
    mockAwardCustomXp.mockClear();
    mockPrisma.systemLog.count.mockResolvedValue(12);
    const req2: any = { user: { id: 'stream-u2' }, body: { minutes: 5 } };
    const res2: any = {
      statusCode: 200,
      payload: null,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: any) {
        this.payload = body;
        return this;
      },
    };
    await awardStreamXp(req2, res2, next);
    expect(res2.statusCode).toBe(429);
    expect(mockAwardCustomXp).not.toHaveBeenCalled();
  });
});
