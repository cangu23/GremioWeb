import { Request, Response, NextFunction } from 'express';
import * as StreamersService from './streamers.service';

const LIVE_CACHE_TTL_MS = 60_000;
const FEATURED_CACHE_TTL_MS = 120_000;

let featuredCache: { data: unknown; expiresAt: number } | null = null;
let liveCache: { data: unknown; expiresAt: number } | null = null;

export const invalidateStreamersCache = () => {
  featuredCache = null;
  liveCache = null;
};

export const getFeaturedStreamers = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (featuredCache && Date.now() < featuredCache.expiresAt) {
      res.json(featuredCache.data);
      return;
    }
    const featured = await StreamersService.getFeaturedStreamers();
    featuredCache = { data: featured, expiresAt: Date.now() + FEATURED_CACHE_TTL_MS };
    res.json(featured);
  } catch (err) {
    next(err);
  }
};

export const getStreamersDirectory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
    const search = (req.query.search as string)?.trim();
    const contentType = (req.query.contentType as string)?.trim();
    const language = (req.query.language as string)?.trim();

    const result = await StreamersService.getStreamersDirectory({
      search: search || undefined,
      contentType: contentType || undefined,
      language: language || undefined,
      page,
      limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getLiveStreamers = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (liveCache && Date.now() < liveCache.expiresAt) {
      res.json(liveCache.data);
      return;
    }
    const live = await StreamersService.getLiveStreamers();
    liveCache = { data: live, expiresAt: Date.now() + LIVE_CACHE_TTL_MS };
    res.json(live);
  } catch (err) {
    next(err);
  }
};

// ========== MI PERFIL ==========

export const getMyStreamerProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await StreamersService.getMyStreamerProfile(req.user!.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const updateMyStreamerProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await StreamersService.updateMyStreamerProfile(req.user!.id, req.body);
    invalidateStreamersCache();
    res.json(result);
  } catch (err) {
    next(err);
  }
};
