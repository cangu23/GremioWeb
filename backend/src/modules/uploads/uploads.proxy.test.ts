import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

vi.mock('../../database/prisma', () => ({
  default: {},
}));

vi.mock('../../websocket/socket.server', () => ({
  ioContext: { io: null },
}));

vi.mock('../../lib/media-engine', () => ({
  optimizeImage: vi.fn(),
  isAnimatedBuffer: vi.fn(() => false),
}));

vi.mock('../subscriptions/platform-subscriptions.service', () => ({
  PLATFORM_PLANS: {},
  getEffectivePlan: vi.fn(() => 'FREE'),
}));

import { validateProxyTargetUrl, handleProxyImage, handleUploadPetImage } from './uploads.controller';

function createMockRes() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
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
  return res as unknown as Response & { statusCode: number; body: any; headers: Record<string, string> };
}

describe('Image Proxy SSRF Protection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects localhost, loopback, private IPs, and non-HTTP protocols', async () => {
    await expect(validateProxyTargetUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(validateProxyTargetUrl('javascript:alert(1)')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://localhost/a.png')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://127.0.0.1/a.png')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://169.254.169.254/latest/meta-data/')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://10.0.0.1/secret.png')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://192.168.1.1/img.png')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://[::1]/img.png')).rejects.toThrow();
    await expect(validateProxyTargetUrl('https://internal.local/img.png')).rejects.toThrow();
  });

  it('returns 400 when url parameter is missing', async () => {
    const req = { query: {} } as unknown as Request;
    const res = createMockRes();

    await handleProxyImage(req, res);

    expect(res.statusCode).toBe(400);
  });

  it('returns 415 when upstream content-type is not an image', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        url: 'https://93.184.216.34/page.html',
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
        arrayBuffer: async () => new TextEncoder().encode('<html></html>').buffer,
      }))
    );

    const req = { query: { url: 'https://93.184.216.34/page.html' } } as unknown as Request;
    const res = createMockRes();

    await handleProxyImage(req, res);

    expect(res.statusCode).toBe(415);
  });

  it('blocks redirect hops targeting private/loopback IPs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 302,
        headers: new Headers({ location: 'https://127.0.0.1/secret.png' }),
      }))
    );

    const req = { query: { url: 'https://93.184.216.34/redirect.png' } } as unknown as Request;
    const res = createMockRes();

    await handleProxyImage(req, res);

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });

  it('rejects pet image uploads for non-STELLAR users with 403', async () => {
    const req = { user: { id: 'u1', plan: 'FREE', role: 'USER' } } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn();

    await handleUploadPetImage(req, res, next);

    expect(res.statusCode).toBe(403);
  });

  it('streams valid image responses with Content-Type and private cache header', async () => {
    const sample = new Uint8Array([137, 80, 78, 71]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        url: 'https://93.184.216.34/avatar.png',
        headers: new Headers({ 'content-type': 'image/png', 'content-length': '4' }),
        arrayBuffer: async () => sample.buffer,
      }))
    );

    const req = { query: { url: 'https://93.184.216.34/avatar.png' } } as unknown as Request;
    const res = createMockRes();

    await handleProxyImage(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=300');
  });
});
