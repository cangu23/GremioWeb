import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  getBotDirectory,
  recordStreamEnded,
  reportLiveState,
  verifyBotSecret,
} from './bot-bridge.service';

const router = Router();

function requireBotSecret(req: Request, res: Response, next: NextFunction): void {
  const provided = req.header('x-bot-secret');
  if (!verifyBotSecret(provided)) {
    res.status(401).json({ message: 'No autorizado' });
    return;
  }
  next();
}

const streamLiveSchema = z.object({
  platform: z.enum(['twitch', 'youtube', 'kick']),
  channel: z.string().min(1).max(120),
  isLive: z.boolean(),
  title: z.string().max(300).optional(),
  url: z.string().max(500).optional(),
});

const streamEndedSchema = z.object({
  platform: z.enum(['twitch', 'youtube', 'kick']),
  channel: z.string().min(1).max(120),
  durationMinutes: z.number().min(0).max(1440),
  peakViewers: z.number().int().min(0),
  startedAt: z.string().max(100).optional(),
  endedAt: z.string().max(100).optional(),
  title: z.string().max(300).optional(),
  url: z.string().max(500).optional(),
});

router.use(requireBotSecret);

router.get('/directory', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getBotDirectory();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/stream-live', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = streamLiveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: 'Datos inválidos', issues: parsed.error.issues });
      return;
    }
    const result = await reportLiveState(parsed.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/stream-ended', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = streamEndedSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: 'Datos inválidos', issues: parsed.error.issues });
      return;
    }
    const result = await recordStreamEnded(parsed.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
