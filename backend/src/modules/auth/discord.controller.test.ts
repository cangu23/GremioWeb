import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';

const { mockLinkDiscordAccount, mockExchangeCode, mockFetchDiscordUser } = vi.hoisted(() => ({
  mockLinkDiscordAccount: vi.fn(),
  mockExchangeCode: vi.fn(),
  mockFetchDiscordUser: vi.fn(),
}));

vi.mock('../../config/env', () => ({
  default: {
    FRONTEND_URL: 'https://gremioestelar.com',
    BACKEND_URL: 'https://gremioweb-hnq1.onrender.com',
    DISCORD_CLIENT_ID: 'discord-client-123',
    DISCORD_CLIENT_SECRET: 'discord-secret-123',
    JWT_ACCESS_SECRET: 'test-access-secret-key-at-least-32-characters-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-key-at-least-32-characters-long',
  },
}));

vi.mock('../ecosystem/discord-link.service', () => ({
  linkDiscordAccount: mockLinkDiscordAccount,
}));

vi.mock('./discord.service', () => ({
  exchangeCode: mockExchangeCode,
  fetchDiscordUser: mockFetchDiscordUser,
  authenticateWithDiscord: vi.fn(),
}));

vi.mock('./auth.controller', () => ({
  getRefreshCookieOptions: vi.fn(() => ({})),
}));

import {
  initDiscordConnect,
  redirectToDiscordConnect,
  handleDiscordCallback,
} from './discord.controller';

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    redirectUrl: null,
    cookies: {} as Record<string, any>,
    cleared: [] as string[],
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
    redirect(url: string) {
      this.redirectUrl = url;
      return this;
    },
    cookie(name: string, val: string, opts: any) {
      this.cookies[name] = { val, opts };
      return this;
    },
    clearCookie(name: string) {
      this.cleared.push(name);
      return this;
    },
  };
  return res;
}

describe('DiscordController Account Linking Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('initDiscordConnect issues a short-lived signed connectUrl for authenticated users', () => {
    const req: any = {
      user: { id: 'user_abc' },
      headers: {},
      protocol: 'https',
      get: () => 'gremioweb-hnq1.onrender.com',
    };
    const res = makeRes();

    initDiscordConnect(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body?.connectUrl).toContain('https://gremioweb-hnq1.onrender.com/api/auth/discord/connect?token=');
  });

  it('redirectToDiscordConnect accepts init token, sets SameSite=Lax cookie, and redirects to Discord using /api/auth/discord/callback', () => {
    const initReq: any = {
      user: { id: 'user_abc' },
      headers: {},
      protocol: 'https',
      get: () => 'gremioweb-hnq1.onrender.com',
    };
    const initRes = makeRes();
    initDiscordConnect(initReq, initRes);

    const token = new URL(initRes.body.connectUrl).searchParams.get('token')!;
    const req: any = {
      query: { token },
      headers: {},
      secure: true,
      protocol: 'https',
      get: () => 'gremioweb-hnq1.onrender.com',
    };
    const res = makeRes();

    redirectToDiscordConnect(req, res);

    expect(res.cookies.discord_connect_state).toBeDefined();
    expect(res.cookies.discord_connect_state.opts.sameSite).toBe('lax');
    expect(res.redirectUrl).toContain('https://discord.com/api/oauth2/authorize');
    const authUrl = new URL(res.redirectUrl);
    expect(authUrl.searchParams.get('redirect_uri')).toBe('https://gremioweb-hnq1.onrender.com/api/auth/discord/callback');
    expect(authUrl.searchParams.get('state')?.startsWith('connect_')).toBe(true);
  });

  it('handleDiscordCallback routes connect_ state to account linking and redirects to /settings?discord_connected=true', async () => {
    const state = 'connect_teststate123';
    const rawStateCookie = jwt.sign(
      { state, userId: 'user_abc', purpose: 'discord_connect' },
      'test-access-secret-key-at-least-32-characters-long',
      { expiresIn: '10m' }
    );

    mockExchangeCode.mockResolvedValue({ access_token: 'disc_tok' });
    mockFetchDiscordUser.mockResolvedValue({ discordId: '999888', username: 'sebas_disc' });
    mockLinkDiscordAccount.mockResolvedValue({ alreadyLinked: false, effectivePlan: 'NOVA' });

    const req: any = {
      path: '/discord/callback',
      query: { code: 'oauth_code', state },
      cookies: { discord_connect_state: rawStateCookie },
      headers: {},
      protocol: 'https',
      get: () => 'gremioweb-hnq1.onrender.com',
    };
    const res = makeRes();

    await handleDiscordCallback(req, res, vi.fn());

    expect(mockExchangeCode).toHaveBeenCalledWith(
      'oauth_code',
      'https://gremioweb-hnq1.onrender.com/api/auth/discord/callback'
    );
    expect(mockLinkDiscordAccount).toHaveBeenCalledWith('user_abc', '999888', 'sebas_disc');
    expect(res.redirectUrl).toBe('https://gremioestelar.com/settings?discord_connected=true');
  });
});
