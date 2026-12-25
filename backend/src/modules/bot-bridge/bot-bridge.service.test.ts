import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockVtuberFindMany,
  mockStreamerFindMany,
  mockVtuberUpdate,
  mockStreamerUpdate,
  mockSystemLogFindFirst,
  mockSystemLogCreate,
  mockUserFindUnique,
  mockUserFindMany,
  mockUserUpdate,
  mockStardustCreate,
  mockNotificationCreate,
  mockQueryRaw,
  mockTransaction,
  mockEnv,
} = vi.hoisted(() => ({
  mockVtuberFindMany: vi.fn(),
  mockStreamerFindMany: vi.fn(),
  mockVtuberUpdate: vi.fn(),
  mockStreamerUpdate: vi.fn(),
  mockSystemLogFindFirst: vi.fn(),
  mockSystemLogCreate: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockUserFindMany: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockStardustCreate: vi.fn(),
  mockNotificationCreate: vi.fn(),
  mockQueryRaw: vi.fn(),
  mockTransaction: vi.fn(async (ops: any[]) => Promise.all(ops)),
  mockEnv: {
    BOT_SYNC_SECRET: 'super-secret-bot-key-123456',
    BOT_MENSAJERO_URL: 'https://bot-mensajero.onrender.com/ping',
    FRONTEND_URL: 'https://www.gremioestelar.com',
    NODE_ENV: 'production',
  },
}));

vi.mock('../../config/env', () => ({
  default: mockEnv,
  env: mockEnv,
}));

vi.mock('../../database/prisma', () => ({
  default: {
    vTuberProfile: { findMany: mockVtuberFindMany, update: mockVtuberUpdate },
    streamerProfile: { findMany: mockStreamerFindMany, update: mockStreamerUpdate },
    systemLog: { findFirst: mockSystemLogFindFirst, create: mockSystemLogCreate },
    user: { findUnique: mockUserFindUnique, findMany: mockUserFindMany, update: mockUserUpdate },
    stardustTransaction: { create: mockStardustCreate },
    notification: { create: mockNotificationCreate },
    $queryRaw: mockQueryRaw,
    $transaction: mockTransaction,
  },
}));

vi.mock('../vtubers/vtubers.controller', () => ({ invalidateVtubersCache: vi.fn() }));
vi.mock('../streamers/streamers.controller', () => ({ invalidateStreamersCache: vi.fn() }));
vi.mock('../ecosystem/discord-link.service', () => ({ initDiscordLinkTable: vi.fn(async () => {}) }));

import {
  clearExternalLiveState,
  getBotDirectory,
  isExternallyLive,
  markExternalLive,
  recordStreamEnded,
  reportLiveState,
  verifyBotSecret,
} from './bot-bridge.service';

describe('bot-bridge.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearExternalLiveState();
    mockEnv.BOT_SYNC_SECRET = 'super-secret-bot-key-123456';
  });

  it('verifyBotSecret valida con timingSafeEqual y rechaza vacío o distinta longitud', () => {
    expect(verifyBotSecret('super-secret-bot-key-123456')).toBe(true);
    expect(verifyBotSecret('super-secret-bot-key-wrong!')).toBe(false);
    expect(verifyBotSecret('short')).toBe(false);
    expect(verifyBotSecret(undefined)).toBe(false);

    mockEnv.BOT_SYNC_SECRET = '';
    expect(verifyBotSecret('super-secret-bot-key-123456')).toBe(false);
  });

  it('markExternalLive / isExternallyLive protege directos de Kick/YouTube', () => {
    expect(isExternallyLive('prof-1')).toBe(false);
    markExternalLive('prof-1', true);
    expect(isExternallyLive('prof-1')).toBe(true);
    markExternalLive('prof-1', false);
    expect(isExternallyLive('prof-1')).toBe(false);
  });

  it('reportLiveState actualiza isLive en Kick y marca estado externo', async () => {
    mockVtuberFindMany.mockResolvedValue([]);
    mockStreamerFindMany.mockResolvedValue([
      { id: 's-j2', userId: 'u-j2', displayName: 'J2Moon', kickUrl: 'https://kick.com/j2moonvr' },
    ]);
    mockStreamerUpdate.mockResolvedValue({});

    const res = await reportLiveState({ platform: 'kick', channel: 'j2moonvr', isLive: true });
    expect(res).toEqual({ ok: true, updated: 1 });
    expect(mockStreamerUpdate).toHaveBeenCalledWith({
      where: { id: 's-j2' },
      data: expect.objectContaining({ isLive: true }),
    });
    expect(isExternallyLive('s-j2')).toBe(true);
  });

  it('recordStreamEnded no premia < 15 min, premia >= 15 min y bloquea doble recompensa', async () => {
    mockVtuberFindMany.mockResolvedValue([]);
    mockStreamerFindMany.mockResolvedValue([
      { id: 's-j2', userId: 'u-j2', displayName: 'J2Moon', kickUrl: 'https://kick.com/j2moonvr' },
    ]);
    mockStreamerUpdate.mockResolvedValue({});
    mockSystemLogCreate.mockResolvedValue({});
    mockUserFindUnique.mockResolvedValue({ id: 'u-j2', plan: 'ASTRO', role: 'USER,STREAMER' });
    mockUserUpdate.mockResolvedValue({});
    mockStardustCreate.mockResolvedValue({});
    mockNotificationCreate.mockResolvedValue({});

    // Menor a 15 minutos -> sin recompensa
    mockSystemLogFindFirst.mockResolvedValue(null);
    const shortRes = await recordStreamEnded({
      platform: 'kick',
      channel: 'j2moonvr',
      durationMinutes: 10,
      peakViewers: 5,
      startedAt: '2026-12-24T10:00:00Z',
    });
    expect(shortRes.rewarded).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();

    // >= 15 minutos -> recompensa 50 Stardust + XP con multiplicador ASTRO (1.5x -> 113)
    const okRes = await recordStreamEnded({
      platform: 'kick',
      channel: 'j2moonvr',
      durationMinutes: 60,
      peakViewers: 25,
      startedAt: '2026-12-24T12:00:00Z',
    });
    expect(okRes.rewarded).toBe(true);
    expect(okRes.stardustAwarded).toBe(50);
    expect(okRes.xpAwarded).toBe(113);
    expect(mockTransaction).toHaveBeenCalledTimes(1);

    // Misma sesión o ya premiado hoy -> bloqueado
    mockSystemLogFindFirst.mockResolvedValue({ id: 'existing' });
    const dupRes = await recordStreamEnded({
      platform: 'kick',
      channel: 'j2moonvr',
      durationMinutes: 90,
      peakViewers: 30,
      startedAt: '2026-12-24T12:00:00Z',
    });
    expect(dupRes.duplicate).toBe(true);
    expect(dupRes.rewarded).toBe(false);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });

  it('getBotDirectory incluye avatarUrl (perfil con fallback a user.avatarUrl)', async () => {
    mockVtuberFindMany.mockResolvedValue([
      {
        userId: 'u-vt1',
        displayName: 'Meiro',
        twitchUrl: 'https://www.twitch.tv/meiro_kawa',
        youtubeUrl: null,
        kickUrl: 'https://kick.com/meiro_kawa',
        themeColor: '#ff69b4',
        avatarUrl: 'https://res.cloudinary.com/demo/meiro.webp',
        user: { id: 'u-vt1', username: 'meiro', role: 'USER,VTUBER', plan: 'FREE', avatarUrl: 'https://example.com/user-meiro.png' },
      },
    ]);
    mockStreamerFindMany.mockResolvedValue([
      {
        userId: 'u-st1',
        displayName: 'J2Moon',
        twitchUrl: 'https://www.twitch.tv/j2moonvr',
        youtubeUrl: null,
        kickUrl: 'https://kick.com/j2moonvr',
        themeColor: '#8a2be2',
        avatarUrl: null,
        user: { id: 'u-st1', username: 'j2moon', role: 'USER,STREAMER', plan: 'ASTRO', avatarUrl: 'https://res.cloudinary.com/demo/j2.webp' },
      },
    ]);
    mockQueryRaw.mockResolvedValue([]);
    mockUserFindMany.mockResolvedValue([]);

    const dir = await getBotDirectory();
    expect(dir.creators).toHaveLength(2);
    expect(dir.creators[0]?.avatarUrl).toBe('https://res.cloudinary.com/demo/meiro.webp');
    expect(dir.creators[1]?.avatarUrl).toBe('https://res.cloudinary.com/demo/j2.webp');
  });

  it('reportLiveState reconoce handles Unicode de YouTube sin truncar', async () => {
    mockVtuberFindMany.mockResolvedValue([
      { id: 'v-guren', userId: 'u-guren', displayName: 'Guren_VT', youtubeUrl: 'https://www.youtube.com/@Guren_ryū' },
    ]);
    mockStreamerFindMany.mockResolvedValue([]);
    mockVtuberUpdate.mockResolvedValue({});

    const res = await reportLiveState({ platform: 'youtube', channel: '@Guren_ry%C5%AB', isLive: true });
    expect(res).toEqual({ ok: true, updated: 1 });
    expect(mockVtuberUpdate).toHaveBeenCalledWith({
      where: { id: 'v-guren' },
      data: expect.objectContaining({ isLive: true }),
    });
  });
});
