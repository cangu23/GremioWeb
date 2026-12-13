import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import env from '../../config/env';

export const PERSISTENT_REFRESH_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 días
export const SESSION_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

export const getRefreshTtlMs = (rememberMe = true) =>
  rememberMe ? PERSISTENT_REFRESH_TTL_MS : SESSION_REFRESH_TTL_MS;

export const generateTokens = (
  userId: string,
  username?: string,
  options?: { rememberMe?: boolean }
) => {
  const rememberMe = options?.rememberMe !== false;
  // username goes into the token payload so real-time features (socket logs,
  // typing indicators, DM sender fallback) don't see "undefined".
  const accessToken = jwt.sign({ userId, username }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  } as SignOptions);
  const refreshToken = jwt.sign(
    { userId, username, rememberMe, jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    {
      expiresIn: rememberMe ? env.JWT_REFRESH_EXPIRES_IN : '7d',
    } as SignOptions
  );
  return { accessToken, refreshToken, rememberMe };
};

export const hashToken = (token: string) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};
