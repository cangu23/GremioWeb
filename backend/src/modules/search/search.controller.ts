import { Request, Response, NextFunction } from 'express';
import * as SearchService from './search.service';

export const search = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = String(req.query.q || '');
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(20, Math.max(1, Math.floor(rawLimit))) : 5;

    const results = await SearchService.globalSearch(q, limit);
    res.status(200).json(results);
  } catch (error) {
    next(error);
  }
};
