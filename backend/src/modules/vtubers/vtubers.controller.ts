import { Request, Response, NextFunction } from 'express';
import * as VTubersService from './vtubers.service';

const LIVE_CACHE_TTL_MS = 60_000;
const FEATURED_CACHE_TTL_MS = 120_000;

let featuredCache: { data: unknown; expiresAt: number } | null = null;
let liveCache: { data: unknown; expiresAt: number } | null = null;

export const invalidateVtubersCache = () => {
  featuredCache = null;
  liveCache = null;
};

export const getFeaturedVtubers = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (featuredCache && Date.now() < featuredCache.expiresAt) {
      res.json(featuredCache.data);
      return;
    }
    const featured = await VTubersService.getFeaturedVtubers();
    featuredCache = { data: featured, expiresAt: Date.now() + FEATURED_CACHE_TTL_MS };
    res.json(featured);
  } catch (err) {
    next(err);
  }
};

export const getVtubersDirectory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
    const search = (req.query.search as string)?.trim();
    const contentType = (req.query.contentType as string)?.trim();
    const language = (req.query.language as string)?.trim();

    const result = await VTubersService.getVtubersDirectory({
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

export const getLiveVtubers = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (liveCache && Date.now() < liveCache.expiresAt) {
      res.json(liveCache.data);
      return;
    }
    const live = await VTubersService.getLiveVtubers();
    liveCache = { data: live, expiresAt: Date.now() + LIVE_CACHE_TTL_MS };
    res.json(live);
  } catch (err) {
    next(err);
  }
};
