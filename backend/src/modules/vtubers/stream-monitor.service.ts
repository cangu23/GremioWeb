import { prisma } from '../../database';
import { checkLiveChannels, extractChannelName, isChannelLive } from '../../lib/twitch.service';
import { isExternallyLive } from '../bot-bridge/bot-bridge.service';
import env from '../../config/env';

const CHECK_INTERVAL_MS = Math.max(60_000, Number(process.env.STREAM_MONITOR_INTERVAL_MS) || 5 * 60 * 1000); // 5 minutes
const PROFILE_SYNC_INTERVAL_MS = Math.max(5 * 60_000, Number(process.env.STREAM_MONITOR_SYNC_INTERVAL_MS) || 60 * 60 * 1000); // 1 hour

interface CachedChannel {
  profileId: string;
  isLive: boolean;
}

let intervalHandle: ReturnType<typeof setInterval> | null = null;
let cachedChannels: Map<string, CachedChannel> | null = null;
let lastProfileSyncAt = 0;

/**
 * Invalidate the in-memory channel cache so the next cycle re-syncs from Postgres.
 */
export function invalidateStreamMonitorCache(): void {
  cachedChannels = null;
  lastProfileSyncAt = 0;
}

async function syncVTuberChannelsFromDb(): Promise<Map<string, CachedChannel>> {
  // Clean up orphaned live statuses (profiles that removed their Twitch URL)
  await prisma.vTuberProfile.updateMany({
    where: {
      twitchUrl: null,
      isLive: true,
    },
    data: { isLive: false },
  });

  // Get all approved VTuber profiles WITH a Twitch URL
  const profiles = await prisma.vTuberProfile.findMany({
    where: {
      twitchUrl: { not: null },
      isApproved: true,
    },
    select: {
      id: true,
      twitchUrl: true,
      isLive: true,
    },
  });

  const channelMap = new Map<string, CachedChannel>();
  for (const profile of profiles) {
    const channel = extractChannelName(profile.twitchUrl);
    if (channel) {
      channelMap.set(channel, { profileId: profile.id, isLive: Boolean(profile.isLive) });
    }
  }

  cachedChannels = channelMap;
  lastProfileSyncAt = Date.now();
  return channelMap;
}

/**
 * Check all VTubers and update their isLive status via the Twitch API.
 * Uses an in-memory cache so unchanged cycles perform ZERO Postgres queries,
 * allowing serverless databases like Neon to scale to zero.
 *
 * IMPORTANT: On API failure, never marks profiles OFFLINE to avoid wiping live status on transient errors.
 */
async function checkAllVTubers(): Promise<number> {
  try {
    const needsSync = !cachedChannels || Date.now() - lastProfileSyncAt >= PROFILE_SYNC_INTERVAL_MS;
    const channelMap = needsSync ? await syncVTuberChannelsFromDb() : cachedChannels!;

    const channelNames = [...channelMap.keys()];
    if (channelNames.length === 0) return 0;

    // Check which channels are live via Twitch API (no DB query when nothing changes).
    let liveChannels: string[];
    try {
      liveChannels = await checkLiveChannels(channelNames);
    } catch (err) {
      console.error('[StreamMonitor] Error consultando Twitch — no se aplicaron cambios offline:', err);
      return 0;
    }
    const liveLowerSet = new Set(liveChannels.map((c) => c.toLowerCase()));

    const newlyLiveIds: string[] = [];
    const newlyOfflineIds: string[] = [];
    const newlyLiveKeys: string[] = [];
    const newlyOfflineKeys: string[] = [];

    for (const [channel, entry] of channelMap.entries()) {
      const nowLive = liveLowerSet.has(channel.toLowerCase());
      if (nowLive && !entry.isLive) {
        newlyLiveIds.push(entry.profileId);
        newlyLiveKeys.push(channel);
      } else if (!nowLive && entry.isLive && !isExternallyLive(entry.profileId)) {
        newlyOfflineIds.push(entry.profileId);
        newlyOfflineKeys.push(channel);
      }
    }

    if (newlyLiveIds.length > 0) {
      await prisma.vTuberProfile.updateMany({
        where: { id: { in: newlyLiveIds } },
        data: { isLive: true, lastLiveAt: new Date() },
      });
      for (const key of newlyLiveKeys) {
        const entry = channelMap.get(key);
        if (entry) entry.isLive = true;
      }
    }

    if (newlyOfflineIds.length > 0) {
      await prisma.vTuberProfile.updateMany({
        where: {
          id: { in: newlyOfflineIds },
          isLive: true,
        },
        data: { isLive: false },
      });
      for (const key of newlyOfflineKeys) {
        const entry = channelMap.get(key);
        if (entry) entry.isLive = false;
      }
    }

    if (newlyLiveIds.length > 0 || newlyOfflineIds.length > 0) {
      console.log(
        `[StreamMonitor] Updated ${channelNames.length} VTubers: +${newlyLiveIds.length} live, -${newlyOfflineIds.length} offline`
      );
    }

    return liveLowerSet.size;
  } catch (error) {
    console.error('[StreamMonitor] Error checking VTubers:', error);
    return 0;
  }
}

/**
 * Start the stream monitor. It checks all VTubers' stream status periodically.
 * If Twitch credentials are not configured, it skips starting.
 */
export function startStreamMonitor(): void {
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) {
    console.log('[StreamMonitor] Twitch credentials not configured — automatic live detection disabled.');
    return;
  }

  if (intervalHandle) {
    console.log('[StreamMonitor] Already running.');
    return;
  }

  console.log(`[StreamMonitor] Starting — checking Twitch every ${Math.round(CHECK_INTERVAL_MS / 60000)}m (DB sync every ${Math.round(PROFILE_SYNC_INTERVAL_MS / 60000)}m)...`);

  // Run immediately on start
  checkAllVTubers();

  // Then run periodically
  intervalHandle = setInterval(checkAllVTubers, CHECK_INTERVAL_MS);
  intervalHandle.unref?.();

  console.log('[StreamMonitor] Started successfully.');
}

/**
 * Stop the stream monitor.
 */
export function stopStreamMonitor(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
    console.log('[StreamMonitor] Stopped.');
  }
}

/**
 * Manually trigger a check for a single VTuber profile.
 * Useful when a VTuber updates their Twitch URL.
 */
export async function checkSingleVTuber(profileId: string): Promise<boolean> {
  try {
    invalidateStreamMonitorCache();

    const profile = await prisma.vTuberProfile.findUnique({
      where: { id: profileId },
      select: { twitchUrl: true },
    });

    if (!profile?.twitchUrl) {
      await prisma.vTuberProfile.update({
        where: { id: profileId },
        data: { isLive: false },
      });
      return false;
    }

    const channel = extractChannelName(profile.twitchUrl);
    if (!channel) {
      await prisma.vTuberProfile.update({
        where: { id: profileId },
        data: { isLive: false },
      });
      return false;
    }

    const isLive = await isChannelLive(channel);

    await prisma.vTuberProfile.update({
      where: { id: profileId },
      data: { isLive, ...(isLive ? { lastLiveAt: new Date() } : {}) },
    });

    return isLive;
  } catch (error) {
    console.error(`[StreamMonitor] Error checking single VTuber ${profileId}:`, error);
    return false;
  }
}
