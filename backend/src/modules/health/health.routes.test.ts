import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const { queryRawMock } = vi.hoisted(() => ({
  queryRawMock: vi.fn(),
}));

vi.mock('../../database/prisma', () => ({
  default: {
    $queryRaw: queryRawMock,
  },
}));

vi.mock('../../services/bot-sentinel.service', () => ({
  getBotSentinelStatus: vi.fn(() => []),
  runBotSentinelCycle: vi.fn(async () => []),
}));

vi.mock('../auth/authenticate', () => ({
  authenticate: (req: Request, res: Response, next: (err?: unknown) => void) => {
    const testRole = req.headers?.['x-test-role'];
    if (!testRole) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }
    (req as any).user = { id: 'tester-1', role: String(testRole) };
    next();
  },
}));

import healthRouter from './health.routes';

function getRouteHandler(path: string, method: 'get' | 'post') {
  const layer = (healthRouter as any).stack.find(
    (entry: any) => entry.route?.path === path && entry.route?.methods?.[method]
  );
  if (!layer) {
    throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  }
  return layer.route.stack[0].handle;
}

function createMockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    send(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: any };
}

describe('Health Routes (Neon scale-to-zero optimization)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /health skips database query by default and reports database: "lazy"', async () => {
    const handler = getRouteHandler('/health', 'get');
    const req = { query: {} } as unknown as Request;
    const res = createMockRes();

    await handler(req, res);

    expect(queryRawMock).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database).toBe('lazy');
  });

  it('GET /health?db=1 actively probes database and reports database: "ok"', async () => {
    queryRawMock.mockResolvedValueOnce([{ '?column?': 1 }]);
    const handler = getRouteHandler('/health', 'get');
    const req = { query: { db: '1' } } as unknown as Request;
    const res = createMockRes();

    await handler(req, res);

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database).toBe('ok');
  });

  it('GET /health?db=1 reports degraded/unreachable when database fails', async () => {
    queryRawMock.mockRejectedValueOnce(new Error('DB offline'));
    const handler = getRouteHandler('/health', 'get');
    const req = { query: { db: '1' } } as unknown as Request;
    const res = createMockRes();

    await handler(req, res);

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toBe('unreachable');
  });

  it('POST /health/bots/wakeup enforces authenticate + authorize(ADMIN)', async () => {
    const layer = (healthRouter as any).stack.find(
      (entry: any) => entry.route?.path === '/health/bots/wakeup' && entry.route?.methods?.post
    );
    expect(layer).toBeTruthy();
    expect(layer.route.stack.length).toBe(3);

    const runChain = async (role?: string) => {
      const req = { headers: role ? { 'x-test-role': role } : {} } as unknown as Request;
      const res = createMockRes();
      const [authMw, roleMw, handler] = layer.route.stack.map((s: any) => s.handle);
      let errOut: any;
      let passedAuth = false;
      authMw(req, res, (err?: any) => {
        if (err) { errOut = err; return; }
        passedAuth = true;
      });
      if (!passedAuth || errOut) return { statusCode: errOut?.statusCode ?? res.statusCode };
      let passedRole = false;
      roleMw(req, res, (err?: any) => {
        if (err) { errOut = err; return; }
        passedRole = true;
      });
      if (!passedRole || errOut) return { statusCode: errOut?.statusCode ?? res.statusCode };
      await handler(req, res);
      return { statusCode: res.statusCode };
    };

    expect((await runChain()).statusCode).toBe(401);
    expect((await runChain('USER')).statusCode).toBe(403);
    expect((await runChain('STAFF')).statusCode).toBe(403);
    expect((await runChain('ADMIN')).statusCode).toBe(200);
  });
});
