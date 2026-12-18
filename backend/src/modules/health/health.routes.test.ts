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
});
