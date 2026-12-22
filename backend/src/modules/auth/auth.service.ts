import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { AuthProvider, Role, hasAnyRole } from '@gremio-estelar/shared';
import { prisma } from '../../database/index';
import * as UserRepository from '../users/user.repository';
import * as AuthRepository from './auth.repository';
import AppError from '../../errors/AppError';
import env from '../../config/env';
import logger from '../../utils/logger';
import { generateTokens, hashToken, getRefreshTtlMs } from './tokens';
import { LoginInput, RegisterInput, RefreshTokenInput } from './auth.types';
import { processReferral } from '../referrals/referral.service';
import { addStardust } from '../ecosystem/stardust.service';
import { sendPasswordResetEmail } from '../../services/email.service';

/**
 * Registers a new user and returns the user object without tokens.
 */
export const register = async (input: RegisterInput, clientIp?: string) => {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existingUser = await UserRepository.findByEmail(normalizedEmail);
  if (existingUser) {
    throw new AppError('Ya existe una cuenta con este correo electrónico.', 409);
  }

  const existingUsername = await UserRepository.findByUsername(input.username);
  if (existingUsername) {
    throw new AppError('El nombre de usuario ya está en uso.', 409);
  }

  const hashedPassword = await bcrypt.hash(input.password, 10);

  const user = await UserRepository.createUser({
    email: normalizedEmail,
    username: input.username,
    password: hashedPassword,
    provider: AuthProvider.EMAIL,
    // For development, new users are active by default.
    status: 'ACTIVE',
    role: Role.USER, // Default role
  });

  // Handle referral tracking with anti-cheat & whitelist
  if ((input as any).ref) {
    await processReferral(String((input as any).ref), user.id, clientIp).catch((refErr) => {
      console.error('Referral processing error:', refErr);
    });
  }

  // Omit password from the returned user object
  const { password, ...userWithoutPassword } = user;
  return userWithoutPassword;
};

/**
 * Logs in a user, generates access and refresh tokens, and persists the refresh token.
 */
export const login = async (input: LoginInput) => {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await UserRepository.findByEmail(normalizedEmail);
  if (!user || !user.password) {
    throw new AppError('Correo electrónico o contraseña incorrectos.', 401);
  }

  const isPasswordValid = await bcrypt.compare(input.password, user.password);
  if (!isPasswordValid) {
    throw new AppError('Correo electrónico o contraseña incorrectos.', 401);
  }

  if (user.status !== 'ACTIVE') {
    throw new AppError(`La cuenta está ${user.status.toLowerCase()}. Por favor contacta a soporte.`, 403);
  }

  const rememberMe = input.rememberMe !== false;
  const { accessToken, refreshToken } = generateTokens(user.id, user.username, { rememberMe });

  // Persist the refresh token
  const hashedRefreshToken = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + getRefreshTtlMs(rememberMe));

  await AuthRepository.createRefreshToken(hashedRefreshToken, user.id, expiresAt);

  // Fetch full user with creator profiles (so avatarUrl is available immediately after login)
  // Fail-open: si la tabla StreamerProfile aún no existe (P2021, migración
  // pendiente en la DB), reintenta sin ese include para no tumbar login/registro.
  const fullUser = await UserRepository.queryUserWithProfiles(prisma, user.id);

  if (!fullUser) {
    throw new AppError('User not found', 404);
  }

  // Omit password from the session user object
  const { password, ...sessionUser } = fullUser;

  return {
    accessToken,
    refreshToken,
    rememberMe,
    user: sessionUser,
  };
};

/**
 * Invalidates a user's session by deleting their refresh token.
 */
export const logout = async (input: RefreshTokenInput) => {
  const hashedToken = hashToken(input.refreshToken);
  try {
    await AuthRepository.deleteRefreshToken(hashedToken);
  } catch (error) {
    // If the token is not found, it's already invalid, so we can ignore the error.
    // This prevents leaking information about which tokens exist.
  }
};

/**
 * Issues a new access token using a valid refresh token.
 */
export const refreshAccessToken = async (input: RefreshTokenInput) => {
  // 1. Verify JWT signature
  let payload;
  try {
    payload = jwt.verify(input.refreshToken, env.JWT_REFRESH_SECRET) as {
      userId: string;
      username?: string;
      rememberMe?: boolean;
      exp?: number;
    };
  } catch (error) {
    throw new AppError('Invalid or expired refresh token signature.', 401);
  }

  const isPersistent = payload.rememberMe !== false;

  // 2. Hash the incoming token to look it up in the database
  const hashedToken = hashToken(input.refreshToken);

  // 3. Find the token in the database
  const dbToken = await AuthRepository.findRefreshTokenByHash(hashedToken);

  // 4. Validate the token exists, is not revoked, and is not expired
  if (!dbToken || dbToken.revoked) {
    throw new AppError('Refresh token not found. It may have been revoked.', 401);
  }
  if (new Date() > dbToken.expiresAt) {
    // As a cleanup, delete the expired token
    await AuthRepository.deleteRefreshToken(hashedToken);
    throw new AppError('Refresh token has expired.', 401);
  }

  // 4b. Enforce account status: suspended/banned users must not obtain new
  // tokens forever by rotating a stolen/old refresh token (same gate as login).
  const account = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { status: true },
  });
  if (!account) {
    await AuthRepository.deleteRefreshToken(hashedToken);
    throw new AppError('La cuenta ya no existe.', 401);
  }
  if (account.status !== 'ACTIVE') {
    // Revoke the refresh token so the user cannot keep rotating it
    await AuthRepository.deleteRefreshToken(hashedToken);
    throw new AppError('La cuenta está suspendida o baneada. Contacta a soporte.', 403);
  }

  // 5. Non-destructive sliding renewal:
  // Only rotate the refresh JWT when approaching expiration; otherwise keep the
  // existing refreshToken and slide its DB expiry forward so concurrent tabs
  // or dropped network responses never kill an active user's session.
  const msUntilJwtExp = payload.exp ? payload.exp * 1000 - Date.now() : 0;
  const rotateThresholdMs = isPersistent
    ? 60 * 24 * 60 * 60 * 1000
    : 2 * 24 * 60 * 60 * 1000;

  if (msUntilJwtExp > rotateThresholdMs) {
    const accessToken = jwt.sign(
      { userId: payload.userId, username: payload.username },
      env.JWT_ACCESS_SECRET,
      { expiresIn: env.JWT_ACCESS_EXPIRES_IN } as SignOptions
    );
    await AuthRepository.updateRefreshTokenExpiry(
      hashedToken,
      new Date(Date.now() + getRefreshTtlMs(isPersistent))
    );
    return { accessToken, refreshToken: input.refreshToken, rememberMe: isPersistent };
  }

  // Approaching JWT expiry: issue a new refresh pair + grant a 60s grace window
  const { accessToken, refreshToken: newRefreshToken } = generateTokens(
    payload.userId,
    payload.username,
    { rememberMe: isPersistent }
  );

  const newHashedRefreshToken = hashToken(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + getRefreshTtlMs(isPersistent));
  await AuthRepository.createRefreshToken(
    newHashedRefreshToken,
    payload.userId,
    newExpiresAt
  );

  const graceExpiry = new Date(Date.now() + 60_000);
  if (graceExpiry < dbToken.expiresAt) {
    await AuthRepository.updateRefreshTokenExpiry(hashedToken, graceExpiry);
  }

  return { accessToken, refreshToken: newRefreshToken, rememberMe: isPersistent };
};

/**
 * Solicita el restablecimiento de contraseña.
 * Genera un token aleatorio seguro (crypto.randomBytes), guarda el hash en la DB y envía el correo.
 * Devuelve siempre un mensaje genérico para mitigar enumeración de usuarios.
 */
export const requestPasswordReset = async (email: string) => {
  const isProd = (process.env.NODE_ENV ?? env.NODE_ENV) === 'production';
  const hasResendKey = Boolean((process.env.RESEND_API_KEY ?? env.RESEND_API_KEY ?? '').trim());
  if (isProd && !hasResendKey) {
    logger.error('[AUTH] Recuperación de contraseña no disponible: falta RESEND_API_KEY en producción.');
    throw new AppError('El servicio de recuperación por correo no está disponible temporalmente. Contacta a soporte.', 503);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await UserRepository.findByEmail(normalizedEmail);

  // Si el usuario no existe, devolvemos mensaje genérico por seguridad
  if (!user) {
    return {
      message: 'Si el correo electrónico está registrado, recibirás un enlace de recuperación en breve.',
    };
  }

  // Generar token seguro de 32 bytes (64 caracteres hex)
  const resetToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

  await prisma.user.update({
    where: { id: user.id },
    data: {
      resetPasswordToken: tokenHash,
      resetPasswordExpires: expiresAt,
    },
  });

  const rawFrontend = (process.env.FRONTEND_URL ?? env.FRONTEND_URL ?? '').trim().replace(/\/+$/, '');
  const frontendBase =
    rawFrontend && !(isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawFrontend))
      ? rawFrontend
      : isProd
        ? 'https://www.gremioestelar.com'
        : 'http://localhost:3000';
  const resetUrl = `${frontendBase}/reset-password?token=${resetToken}`;

  // Despachar email y fallar de forma explícita si el proveedor rechaza el envío
  const emailRes = await sendPasswordResetEmail({
    to: user.email,
    username: user.displayName || user.username,
    resetUrl,
  });

  if (!emailRes.success) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    }).catch(() => {});
    logger.error(`[AUTH] No se pudo entregar correo de recuperación a ${user.email}: ${emailRes.error}`);
    throw new AppError('No pudimos enviar el correo de recuperación en este momento. Inténtalo de nuevo en unos minutos.', 503);
  }

  return {
    message: 'Si el correo electrónico está registrado, recibirás un enlace de recuperación en breve.',
  };
};

/**
 * Restablece la contraseña con el token recibido.
 */
export const resetPassword = async (token: string, newPassword: string) => {
  if (!token || !newPassword) {
    throw new AppError('Token y nueva contraseña son requeridos', 400);
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  // Buscar usuario con este token y cuya fecha de expiración sea futura
  const user = await prisma.user.findFirst({
    where: {
      resetPasswordToken: tokenHash,
      resetPasswordExpires: {
        gt: new Date(),
      },
    },
  });

  if (!user) {
    throw new AppError('El enlace de recuperación es inválido o ha expirado. Solicita uno nuevo.', 400);
  }

  // Cifrar nueva contraseña
  const hashedPassword = await bcrypt.hash(newPassword, 10);

  // Actualizar contraseña y limpiar tokens
  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpires: null,
    },
  });

  // Invalidar todas las sesiones activas (refresh tokens) por seguridad
  try {
    await prisma.refreshToken.deleteMany({
      where: { userId: user.id },
    });
  } catch {
    // Non-critical cleanup
  }

  return {
    message: 'Contraseña actualizada con éxito. Ya puedes iniciar sesión con tu nueva clave.',
  };
};

/**
 * Generates an extended-validity token for Estelar Forge desktop application,
 * restricted strictly to verified creators.
 */
export const generateDesktopToken = async (userId: string, username?: string, role?: string) => {
  const payload = {
    userId,
    username,
    role,
    client: 'estelar-forge',
    isCreator: true,
    issuedAt: Date.now(),
  };
  const desktopToken = jwt.sign(payload, `${env.JWT_ACCESS_SECRET}:desktop`, {
    expiresIn: '90d',
  });
  return desktopToken;
};

/**
 * Validates a desktop license token and ensures the user still has an active creator status.
 */
export const verifyDesktopLicense = async (token: string) => {
  try {
    const decoded = jwt.verify(token, `${env.JWT_ACCESS_SECRET}:desktop`) as any;
    if (decoded.client !== 'estelar-forge') {
      throw new AppError('Licencia no válida para Estelar Forge.', 403);
    }
    const user = await UserRepository.findById(decoded.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppError('La cuenta del creador no se encuentra activa.', 403);
    }
    const isCreator =
      hasAnyRole(user.role, ['VTUBER', 'STREAMER', 'PARTNER', 'STAFF', 'MODERATOR', 'MOD', 'ADMIN', 'OWNER', 'SYSADMIN']) ||
      Boolean((user as any).vtuberProfile) ||
      Boolean((user as any).streamerProfile);

    if (!isCreator) {
      throw new AppError('Licencia no autorizada: Se requiere acreditación de Creador activa (VTuber / Streamer).', 403);
    }

    return {
      valid: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl,
        role: user.role,
        isCreator: true,
      },
    };
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    throw new AppError('Licencia inválida, manipulada o expirada.', 401);
  }
};