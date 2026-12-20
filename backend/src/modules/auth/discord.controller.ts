import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import * as DiscordService from './discord.service';
import { linkDiscordAccount } from '../ecosystem/discord-link.service';
import { getRefreshCookieOptions } from './auth.controller';
import env from '../../config/env';

const DISCORD_AUTH_URL = 'https://discord.com/api/oauth2/authorize';

/**
 * Resolve the public backend base URL reliably behind reverse proxies (Render, Cloudflare, etc.)
 */
export function getPublicBackendUrl(req: Request): string {
  const configured = (env.BACKEND_URL || '').trim().replace(/\/+$/, '');
  const isProd = process.env.NODE_ENV === 'production';
  const isLocalConfigured = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured);

  if (configured && (!isProd || !isLocalConfigured)) {
    return configured;
  }

  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host');
  const proto = forwardedProto || req.protocol || 'https';

  if (host) {
    return `${proto}://${host}`;
  }

  return configured || 'http://localhost:4000';
}

/**
 * Get the Discord callback URI consistently
 */
const getRedirectUri = (req: Request) => `${getPublicBackendUrl(req)}/api/auth/discord/callback`;
const getConnectRedirectUri = (req: Request) => `${getPublicBackendUrl(req)}/api/auth/discord/connect/callback`;

/**
 * Redirect user to Discord OAuth consent page with CSRF state verification
 */
export const redirectToDiscord = (req: Request, res: Response) => {
  // Validate Discord OAuth is configured
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return res.redirect(`${env.FRONTEND_URL}/login?error=Discord+no+configurado`);
  }

  // Generar un state criptográfico aleatorio contra ataques CSRF
  const state = crypto.randomBytes(32).toString('hex');
  const isProduction = process.env.NODE_ENV === 'production';
  const isSecure = isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';

  res.cookie('discord_oauth_state', state, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000, // 10 minutos de validez
  });

  if (req.query.ref) {
    res.cookie('discord_oauth_ref', String(req.query.ref).slice(0, 50), {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    });
  }

  if (req.query.rememberMe === '0' || req.query.rememberMe === 'false') {
    res.cookie('discord_oauth_remember', '0', {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    });
  } else {
    res.clearCookie('discord_oauth_remember', { path: '/' });
  }

  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: getRedirectUri(req),
    response_type: 'code',
    scope: 'identify email',
    prompt: 'consent',
    state,
  });

  res.redirect(`${DISCORD_AUTH_URL}?${params.toString()}`);
};

/**
 * Handle Discord OAuth callback with CSRF state verification
 */
export const handleDiscordCallback = async (req: Request, res: Response, _next: NextFunction) => {
  // If this callback belongs to a Discord account-link flow ("Conectar Discord"),
  // route it cleanly to handleDiscordConnectCallback using the shared redirect URI.
  if (
    String(req.query.state || '').startsWith('connect_') ||
    (req.cookies?.discord_connect_state && !req.cookies?.discord_oauth_state)
  ) {
    return handleDiscordConnectCallback(req, res);
  }

  try {
    const { code, state, error } = req.query;
    const storedState = req.cookies?.discord_oauth_state;
    const ref = req.cookies?.discord_oauth_ref;
    const rememberMe = req.cookies?.discord_oauth_remember !== '0';

    // Limpiar las cookies de estado inmediatamente tras la lectura
    res.clearCookie('discord_oauth_state', { path: '/' });
    if (ref) res.clearCookie('discord_oauth_ref', { path: '/' });
    res.clearCookie('discord_oauth_remember', { path: '/' });

    if (error || !code) {
      return res.redirect(`${env.FRONTEND_URL}/login?error=discord_auth_cancelled`);
    }

    if (!state || !storedState || state !== storedState) {
      return res.redirect(`${env.FRONTEND_URL}/login?error=${encodeURIComponent('Error de validación CSRF en Discord (state inválido)')}`);
    }

    const clientIp = req.ip || req.socket.remoteAddress;
    const authResponse = await DiscordService.authenticateWithDiscord(code as string, getRedirectUri(req), ref, clientIp, rememberMe);

    // Set refresh token using unified secure cookie options
    res.cookie('refreshToken', authResponse.refreshToken, getRefreshCookieOptions(req, rememberMe));

    res.redirect(
      `${env.FRONTEND_URL}/dashboard#rt=${encodeURIComponent(authResponse.refreshToken)}&rm=${rememberMe ? '1' : '0'}`
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error de autenticación';
    res.redirect(`${env.FRONTEND_URL}/login?error=${encodeURIComponent(message)}`);
  }
};

/**
 * Paso previo autenticado vía fetch/Bearer desde /settings: emite un token
 * efímero de 2 minutos para iniciar el redirect top-level OAuth sin exponer
 * el access token ni depender de headers Authorization en navegaciones <a>.
 */
export const initDiscordConnect = (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  if (!userId) {
    return res.status(401).json({ message: 'Debes iniciar sesión para conectar Discord.' });
  }
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return res.status(503).json({ message: 'Integración con Discord no configurada en el servidor.' });
  }

  const initToken = jwt.sign(
    {
      userId,
      nonce: crypto.randomBytes(16).toString('hex'),
      purpose: 'discord_connect_init',
    },
    `${env.JWT_ACCESS_SECRET}:discord_connect`,
    { expiresIn: '2m' }
  );

  const connectUrl = `${getPublicBackendUrl(req)}/api/auth/discord/connect?token=${encodeURIComponent(initToken)}`;
  return res.json({ connectUrl });
};

/**
 * Redirige al usuario logueado a autorizar la vinculación de su Discord desde /settings
 */
export const redirectToDiscordConnect = (req: Request, res: Response) => {
  let userId: string | undefined = (req as any).user?.id;

  if (!userId && typeof req.query.token === 'string' && req.query.token) {
    try {
      const decoded = jwt.verify(req.query.token, `${env.JWT_ACCESS_SECRET}:discord_connect`) as {
        userId?: string;
        purpose?: string;
      };
      if (decoded.purpose === 'discord_connect_init' && decoded.userId) {
        userId = decoded.userId;
      }
    } catch {
      userId = undefined;
    }
  }

  if (!userId && req.headers.authorization?.startsWith('Bearer ')) {
    try {
      const bearer = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(bearer, env.JWT_ACCESS_SECRET) as { userId?: string };
      if (decoded.userId) userId = decoded.userId;
    } catch {
      userId = undefined;
    }
  }

  if (!userId) {
    return res.redirect(`${env.FRONTEND_URL}/settings?error=${encodeURIComponent('Sesión expirada. Intenta conectar Discord nuevamente.')}`);
  }
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return res.redirect(`${env.FRONTEND_URL}/settings?error=${encodeURIComponent('Integración con Discord no configurada en el servidor.')}`);
  }

  const state = `connect_${crypto.randomBytes(24).toString('hex')}`;
  const isProduction = process.env.NODE_ENV === 'production';
  const isSecure = isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';

  const signedStateToken = jwt.sign(
    { state, userId, purpose: 'discord_connect' },
    `${env.JWT_ACCESS_SECRET}:discord_connect`,
    { expiresIn: '10m' }
  );

  res.cookie('discord_connect_state', signedStateToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000,
  });

  // Usamos la misma redirect_uri principal (/api/auth/discord/callback) para garantizar
  // compatibilidad con la lista de Redirect URIs registradas en Discord Developer Portal.
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: getRedirectUri(req),
    response_type: 'code',
    scope: 'identify',
    prompt: 'consent',
    state,
  });

  res.redirect(`${DISCORD_AUTH_URL}?${params.toString()}`);
};

/**
 * Procesa el callback de vinculación y guarda la cuenta de Discord
 */
export const handleDiscordConnectCallback = async (req: Request, res: Response) => {
  try {
    const { code, state, error } = req.query;
    const rawState = req.cookies?.discord_connect_state;
    res.clearCookie('discord_connect_state', { path: '/' });

    if (error || !code) {
      return res.redirect(`${env.FRONTEND_URL}/settings?error=discord_connect_cancelled`);
    }

    if (!rawState) {
      return res.redirect(`${env.FRONTEND_URL}/settings?error=state_missing`);
    }

    let parsedState: { state: string; userId: string; purpose?: string };
    try {
      parsedState = jwt.verify(rawState, env.JWT_ACCESS_SECRET) as {
        state: string;
        userId: string;
        purpose?: string;
      };
    } catch {
      return res.redirect(`${env.FRONTEND_URL}/settings?error=state_invalid`);
    }

    if (
      parsedState.purpose !== 'discord_connect' ||
      !state ||
      state !== parsedState.state ||
      !parsedState.userId
    ) {
      return res.redirect(`${env.FRONTEND_URL}/settings?error=state_mismatch`);
    }

    const redirectUri = req.path.includes('/connect/callback')
      ? getConnectRedirectUri(req)
      : getRedirectUri(req);

    // Obtener datos del usuario de Discord
    const tokenData = await DiscordService.exchangeCode(code as string, redirectUri);
    const discordUser = await DiscordService.fetchDiscordUser(tokenData.access_token);

    // Guardar vinculación y otorgar bono
    await linkDiscordAccount(parsedState.userId, discordUser.discordId, discordUser.username);

    return res.redirect(`${env.FRONTEND_URL}/settings?discord_connected=true`);
  } catch (err: any) {
    console.error('Error in handleDiscordConnectCallback:', err);
    return res.redirect(`${env.FRONTEND_URL}/settings?error=${encodeURIComponent(err.message || 'Error al conectar')}`);
  }
};
