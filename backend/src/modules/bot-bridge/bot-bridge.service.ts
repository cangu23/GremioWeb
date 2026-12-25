import crypto from 'crypto';
import prisma from '../../database/prisma';
import env from '../../config/env';
import { initDiscordLinkTable } from '../ecosystem/discord-link.service';
import { getEffectivePlan, getXpMultiplier } from '../subscriptions/platform-subscriptions.service';
import { invalidateVtubersCache } from '../vtubers/vtubers.controller';
import { invalidateStreamersCache } from '../streamers/streamers.controller';
import { createLogger } from '../../utils/logger';

const log = createLogger('BOT-BRIDGE');

const EXTERNAL_LIVE_TTL_MS = 20 * 60 * 1000;
const STREAM_REWARD_MIN_MINUTES = 15;
const STREAM_REWARD_STARDUST = 50;
const STREAM_REWARD_BASE_XP = 75;

// Tracks Kick/YouTube profiles reported live by Mensajero Estelar so Twitch monitors do not turn them offline.
const externalLiveProfiles = new Map<string, number>();

export type BridgePlatform = 'twitch' | 'youtube' | 'kick';

export function verifyBotSecret(provided: string | undefined): boolean {
  const secret = env.BOT_SYNC_SECRET?.trim() || '';
  if (!secret || !provided) return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function markExternalLive(profileId: string, live: boolean): void {
  if (live) {
    externalLiveProfiles.set(profileId, Date.now() + EXTERNAL_LIVE_TTL_MS);
  } else {
    externalLiveProfiles.delete(profileId);
  }
}

export function isExternallyLive(profileId: string): boolean {
  const exp = externalLiveProfiles.get(profileId);
  if (!exp) return false;
  if (Date.now() > exp) {
    externalLiveProfiles.delete(profileId);
    return false;
  }
  return true;
}

export function clearExternalLiveState(): void {
  externalLiveProfiles.clear();
}

function frontendBaseUrl(): string {
  const raw = (env.FRONTEND_URL || 'https://www.gremioestelar.com').trim().replace(/\/+$/, '');
  if (env.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/i.test(raw)) {
    return 'https://www.gremioestelar.com';
  }
  return raw || 'https://www.gremioestelar.com';
}

function normalizeChannel(platform: BridgePlatform, input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (!raw) return null;
  if (platform === 'twitch') {
    const m = raw.match(/twitch\.tv\/([a-zA-Z0-9_]{3,25})/i);
    return (m?.[1] || raw.replace(/^@/, '')).toLowerCase();
  }
  if (platform === 'kick') {
    const m = raw.match(/kick\.com\/([a-zA-Z0-9_\-]+)/i);
    return (m?.[1] || raw.replace(/^@/, '')).toLowerCase();
  }
  const mChan = raw.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_\-]{22})/i);
  if (mChan?.[1]) return mChan[1].toLowerCase();
  const mHandle = raw.match(/(?:youtube\.com\/|youtu\.be\/)(@[^/?#\s]+)/i);
  const handle = mHandle?.[1] || (raw.startsWith('@') ? raw : null);
  if (handle) {
    try {
      return decodeURIComponent(handle).toLowerCase();
    } catch {
      return handle.toLowerCase();
    }
  }
  return raw.toLowerCase();
}

function matchesChannel(platform: BridgePlatform, storedUrl: string | null | undefined, targetChannel: string): boolean {
  const normStored = normalizeChannel(platform, storedUrl);
  const normTarget = normalizeChannel(platform, targetChannel);
  if (!normStored || !normTarget) return false;
  return normStored === normTarget || normStored.replace(/^@/, '') === normTarget.replace(/^@/, '');
}

export function notifyBotSync(event: string, userId?: string): void {
  const secret = env.BOT_SYNC_SECRET?.trim() || '';
  const botUrlRaw = env.BOT_MENSAJERO_URL?.trim() || '';
  if (!secret || !botUrlRaw) return;

  const baseUrl = botUrlRaw.replace(/\/ping\/?$/i, '').replace(/\/+$/, '');
  if (!baseUrl) return;

  fetch(`${baseUrl}/api/gremio-webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Bot-Secret': secret,
    },
    body: JSON.stringify({
      event,
      userId: userId ?? null,
      timestamp: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(4000),
  }).catch((err: unknown) => {
    log.warn(
      { event, err: err instanceof Error ? err.message : String(err) },
      'No se pudo notificar al webhook de Mensajero Estelar'
    );
  });
}

export interface BridgeCreatorItem {
  userId: string;
  username: string;
  displayName: string;
  profileType: 'vtuber' | 'streamer';
  profileUrl: string;
  twitchUrl: string | null;
  youtubeUrl: string | null;
  kickUrl: string | null;
  themeColor: string | null;
  avatarUrl: string | null;
  role: string;
  effectivePlan: string;
  discordId: string | null;
}

export interface BridgeLinkedMember {
  discordId: string;
  userId: string;
  username: string;
  role: string;
  effectivePlan: string;
}

export async function getBotDirectory(): Promise<{
  creators: BridgeCreatorItem[];
  linkedMembers: BridgeLinkedMember[];
}> {
  await initDiscordLinkTable();
  const base = frontendBaseUrl();

  const [vtubers, streamers, linksRaw] = await Promise.all([
    prisma.vTuberProfile.findMany({
      where: {
        isApproved: true,
        isHidden: false,
        user: { role: { contains: 'VTUBER' } },
      },
      include: {
        user: { select: { id: true, username: true, role: true, plan: true, avatarUrl: true } },
      },
    }),
    prisma.streamerProfile.findMany({
      where: {
        isApproved: true,
        isHidden: false,
        user: { role: { contains: 'STREAMER' } },
      },
      include: {
        user: { select: { id: true, username: true, role: true, plan: true, avatarUrl: true } },
      },
    }),
    prisma
      .$queryRaw<Array<{ discord_id: string; gremio_user_id: string; gremio_username: string; gremio_plan: string }>>`
        SELECT discord_id, gremio_user_id, gremio_username, gremio_plan
        FROM cuentas_vinculadas
      `
      .catch(() => []),
  ]);

  const linkedUserIds = [...new Set(linksRaw.map((l) => String(l.gremio_user_id)).filter(Boolean))];
  const linkedUsers =
    linkedUserIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: linkedUserIds } },
          select: { id: true, username: true, role: true, plan: true },
        })
      : [];
  const linkedUserMap = new Map(linkedUsers.map((u) => [u.id, u]));

  const discordByUserId = new Map<string, string>();
  const linkedMembers: BridgeLinkedMember[] = [];
  for (const row of linksRaw) {
    const discordId = String(row.discord_id);
    const userId = String(row.gremio_user_id);
    discordByUserId.set(userId, discordId);
    const user = linkedUserMap.get(userId);
    if (user) {
      linkedMembers.push({
        discordId,
        userId: user.id,
        username: user.username,
        role: user.role,
        effectivePlan: getEffectivePlan(user.plan, user.role),
      });
    }
  }

  const creatorMap = new Map<string, BridgeCreatorItem>();

  for (const v of vtubers) {
    if (!v.user) continue;
    creatorMap.set(v.userId, {
      userId: v.userId,
      username: v.user.username,
      displayName: v.displayName || v.user.username,
      profileType: 'vtuber',
      profileUrl: `${base}/vtuber/${v.userId}`,
      twitchUrl: v.twitchUrl || null,
      youtubeUrl: v.youtubeUrl || null,
      kickUrl: v.kickUrl || null,
      themeColor: v.themeColor || null,
      avatarUrl: v.avatarUrl || v.user.avatarUrl || null,
      role: v.user.role,
      effectivePlan: getEffectivePlan(v.user.plan, v.user.role),
      discordId: discordByUserId.get(v.userId) ?? null,
    });
  }

  for (const s of streamers) {
    if (!s.user) continue;
    const prev = creatorMap.get(s.userId);
    if (prev) {
      prev.twitchUrl = prev.twitchUrl || s.twitchUrl || null;
      prev.youtubeUrl = prev.youtubeUrl || s.youtubeUrl || null;
      prev.kickUrl = prev.kickUrl || s.kickUrl || null;
      prev.themeColor = prev.themeColor || s.themeColor || null;
      prev.avatarUrl = prev.avatarUrl || s.avatarUrl || s.user.avatarUrl || null;
    } else {
      creatorMap.set(s.userId, {
        userId: s.userId,
        username: s.user.username,
        displayName: s.displayName || s.user.username,
        profileType: 'streamer',
        profileUrl: `${base}/streamer/${s.userId}`,
        twitchUrl: s.twitchUrl || null,
        youtubeUrl: s.youtubeUrl || null,
        kickUrl: s.kickUrl || null,
        themeColor: s.themeColor || null,
        avatarUrl: s.avatarUrl || s.user.avatarUrl || null,
        role: s.user.role,
        effectivePlan: getEffectivePlan(s.user.plan, s.user.role),
        discordId: discordByUserId.get(s.userId) ?? null,
      });
    }
  }

  return {
    creators: Array.from(creatorMap.values()),
    linkedMembers,
  };
}

interface MatchedProfile {
  kind: 'vtuber' | 'streamer';
  id: string;
  userId: string;
  displayName: string;
}

export async function findProfilesByPlatformChannel(
  platform: BridgePlatform,
  channel: string
): Promise<MatchedProfile[]> {
  const field = platform === 'twitch' ? 'twitchUrl' : platform === 'kick' ? 'kickUrl' : 'youtubeUrl';
  const [vtubers, streamers] = await Promise.all([
    prisma.vTuberProfile.findMany({
      where: { isApproved: true, [field]: { not: null } },
      select: { id: true, userId: true, displayName: true, twitchUrl: true, youtubeUrl: true, kickUrl: true },
    }),
    prisma.streamerProfile.findMany({
      where: { isApproved: true, [field]: { not: null } },
      select: { id: true, userId: true, displayName: true, twitchUrl: true, youtubeUrl: true, kickUrl: true },
    }),
  ]);

  const matches: MatchedProfile[] = [];
  for (const v of vtubers) {
    if (matchesChannel(platform, v[field], channel)) {
      matches.push({ kind: 'vtuber', id: v.id, userId: v.userId, displayName: v.displayName });
    }
  }
  for (const s of streamers) {
    if (matchesChannel(platform, s[field], channel)) {
      matches.push({ kind: 'streamer', id: s.id, userId: s.userId, displayName: s.displayName });
    }
  }
  return matches;
}

export async function reportLiveState(input: {
  platform: BridgePlatform;
  channel: string;
  isLive: boolean;
  title?: string;
  url?: string;
}): Promise<{ ok: true; updated: number }> {
  const matches = await findProfilesByPlatformChannel(input.platform, input.channel);
  let updated = 0;

  for (const profile of matches) {
    if (input.platform !== 'twitch') {
      markExternalLive(profile.id, input.isLive);
    }
    const data = input.isLive ? { isLive: true, lastLiveAt: new Date() } : { isLive: false };
    if (profile.kind === 'vtuber') {
      await prisma.vTuberProfile.update({ where: { id: profile.id }, data });
    } else {
      await prisma.streamerProfile.update({ where: { id: profile.id }, data });
    }
    updated++;
  }

  if (updated > 0) {
    invalidateVtubersCache();
    invalidateStreamersCache();
  }

  return { ok: true, updated };
}

export async function recordStreamEnded(input: {
  platform: BridgePlatform;
  channel: string;
  startedAt?: string;
  endedAt?: string;
  durationMinutes: number;
  peakViewers: number;
  title?: string;
  url?: string;
}): Promise<{
  ok: true;
  matched: boolean;
  duplicate?: boolean;
  rewarded: boolean;
  stardustAwarded: number;
  xpAwarded: number;
}> {
  await reportLiveState({ platform: input.platform, channel: input.channel, isLive: false });

  const matches = await findProfilesByPlatformChannel(input.platform, input.channel);
  const primary = matches[0];
  if (!primary) {
    return { ok: true, matched: false, rewarded: false, stardustAwarded: 0, xpAwarded: 0 };
  }

  const sessionKey = `STREAM_SESSION:${primary.userId}:${input.platform}:${input.startedAt || input.endedAt || 'unknown'}`;
  const existingSession = await prisma.systemLog.findFirst({
    where: { message: sessionKey },
    select: { id: true },
  });
  if (existingSession) {
    return { ok: true, matched: true, duplicate: true, rewarded: false, stardustAwarded: 0, xpAwarded: 0 };
  }

  await prisma.systemLog.create({
    data: {
      level: 'INFO',
      context: 'BOT_STREAM_SESSION',
      message: sessionKey,
      metadata: JSON.stringify({
        platform: input.platform,
        channel: input.channel,
        durationMinutes: input.durationMinutes,
        peakViewers: input.peakViewers,
        title: input.title ?? null,
        url: input.url ?? null,
        startedAt: input.startedAt ?? null,
        endedAt: input.endedAt ?? null,
      }),
    },
  });

  if (input.durationMinutes < STREAM_REWARD_MIN_MINUTES) {
    return { ok: true, matched: true, rewarded: false, stardustAwarded: 0, xpAwarded: 0 };
  }

  const dayKey = `STREAM_REWARD_DAY:${primary.userId}:${new Date().toISOString().slice(0, 10)}`;
  const alreadyRewarded = await prisma.systemLog.findFirst({
    where: { message: dayKey },
    select: { id: true },
  });
  if (alreadyRewarded) {
    return { ok: true, matched: true, rewarded: false, stardustAwarded: 0, xpAwarded: 0 };
  }

  const user = await prisma.user.findUnique({
    where: { id: primary.userId },
    select: { id: true, plan: true, role: true },
  });
  if (!user) {
    return { ok: true, matched: false, rewarded: false, stardustAwarded: 0, xpAwarded: 0 };
  }

  const stardustAwarded = STREAM_REWARD_STARDUST;
  const xpAwarded = Math.round(STREAM_REWARD_BASE_XP * getXpMultiplier(user.plan, user.role));

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        stardust: { increment: stardustAwarded },
        xp: { increment: xpAwarded },
      },
    }),
    prisma.stardustTransaction.create({
      data: {
        userId: user.id,
        amount: stardustAwarded,
        reason: 'STREAM_COMPLETION_REWARD',
      },
    }),
    prisma.systemLog.create({
      data: {
        level: 'INFO',
        context: 'BOT_STREAM_REWARD',
        message: dayKey,
        metadata: JSON.stringify({ stardustAwarded, xpAwarded, durationMinutes: input.durationMinutes }),
      },
    }),
    prisma.notification.create({
      data: {
        userId: user.id,
        type: 'SYSTEM',
        title: '🎬 ¡Recompensa por tu directo!',
        message: `Tu directo de ${Math.round(input.durationMinutes)} min (pico: ${input.peakViewers} espectadores) te otorgó +${stardustAwarded} Stardust y +${xpAwarded} XP.`,
      },
    }),
  ]);

  return { ok: true, matched: true, rewarded: true, stardustAwarded, xpAwarded };
}
