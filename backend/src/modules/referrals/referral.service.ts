import crypto from 'crypto';
import { prisma } from '../../database/index';
import { addStardust } from '../ecosystem/stardust.service';
import { trackMissionProgress } from '../ecosystem/missions.service';
import { extendTrialForReferral } from '../subscriptions/platform-subscriptions.service';
import { isStaffRole, isAdminRole } from '@gremio-estelar/shared';
import env from '../../config/env';

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'trashmail.com',
  'yopmail.com',
  'throwawaymail.com',
  'sharklasers.com',
  'guerrillamailblock.com',
  'grr.la',
  'dispostable.com',
  'getairmail.com',
  'fakeinbox.com',
  'tempinbox.com',
  'mytemp.email',
]);

export const hashIp = (ip?: string): string | null => {
  if (!ip || ip.trim() === '') return null;
  const salt = process.env.REFERRAL_IP_SALT || env.JWT_ACCESS_SECRET;
  return crypto.createHmac('sha256', salt).update(ip.trim()).digest('hex');
};

export const isWhitelistedUser = (user?: {
  id?: string;
  username?: string | null;
  displayName?: string | null;
  role?: string | null;
} | null): boolean => {
  if (!user || !user.role) return false;
  return isStaffRole(user.role) || isAdminRole(user.role);
};

export const isDisposableEmail = (email?: string | null): boolean => {
  if (!email || !email.includes('@')) return false;
  const domain = email.split('@')[1]?.toLowerCase().trim();
  return domain ? DISPOSABLE_EMAIL_DOMAINS.has(domain) : false;
};

/**
 * Procesa y registra una referencia con protecciones anti-multicuenta y whitelist de testers
 */
export const processReferral = async (
  referrerIdentifier: string,
  newUserId: string,
  clientIp?: string,
) => {
  if (!referrerIdentifier || !newUserId) return null;

  try {
    const refClean = referrerIdentifier.trim().toLowerCase();

    // 1. Buscar al referente por username o id
    const referrer = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: refClean, mode: 'insensitive' } },
          { id: refClean },
        ],
      },
      select: { id: true, username: true, displayName: true, role: true, email: true },
    });

    if (!referrer || referrer.id === newUserId) {
      return null;
    }

    // 2. Comprobar si el nuevo usuario ya tiene una referencia asignada
    const existingReferral = await prisma.referral.findUnique({
      where: { referredUserId: newUserId },
    });
    if (existingReferral) {
      return existingReferral;
    }

    // 3. Obtener datos del nuevo usuario
    const newUser = await prisma.user.findUnique({
      where: { id: newUserId },
      select: { id: true, username: true, displayName: true, role: true, email: true },
    });
    if (!newUser) return null;

    const ipHash = hashIp(clientIp);
    const isWhitelisted = isWhitelistedUser(referrer);

    let status = 'VALID';

    if (!isWhitelisted) {
      // Chequeo 1: Correo desechable
      if (isDisposableEmail(newUser.email)) {
        status = 'SUSPECT_MULTI_ACCOUNT';
      }

      // Chequeo 2: Misma IP ya utilizada por otro usuario en una invitación previa
      if (status === 'VALID' && ipHash) {
        const duplicateIp = await prisma.referral.findFirst({
          where: {
            ipHash,
            status: { in: ['VALID', 'PENDING_INSCRIPTION'] },
          },
        });
        if (duplicateIp) {
          status = 'SUSPECT_MULTI_ACCOUNT';
        }
      }

      // Chequeo 3: Si no ha completado inscripción aún (displayName nulo), queda pendiente
      if (status === 'VALID' && !newUser.displayName) {
        status = 'PENDING_INSCRIPTION';
      }
    } else {
      // Tester o Admin: si aún no tiene displayName, queda pendiente de inscripción pero sin flags de multicuenta
      if (!newUser.displayName) {
        status = 'PENDING_INSCRIPTION';
      }
    }

    // 4. Crear el registro en Prisma
    const referral = await prisma.referral.create({
      data: {
        referrerId: referrer.id,
        referredUserId: newUser.id,
        ipHash,
        status,
        stardustAwarded: false,
      },
    });

    // 5. Si es válido inmediatamente (por ejemplo, ya tenía displayName): otorgar recompensas
    if (status === 'VALID') {
      await awardReferralRewards(referral.id, referrer, newUser);
    }

    return referral;
  } catch (err) {
    console.error('[REFERRAL] Error procesando invitación:', err);
    return null;
  }
};

/**
 * Otorga el Stardust, misiones y notificaciones para una referencia válida
 */
const awardReferralRewards = async (
  referralId: string,
  referrer: { id: string; username: string; displayName?: string | null },
  referred: { id: string; username: string; displayName?: string | null },
) => {
  try {
    await trackMissionProgress(referrer.id, 'INVITE_FRIEND').catch(() => {});
    await addStardust(referrer.id, 50, 'REFERRAL_BONUS').catch(() => {});
    await addStardust(referred.id, 50, 'WELCOME_REFERRAL_BONUS').catch(() => {});
    const trialBonus = await extendTrialForReferral(referrer.id, referralId).catch(() => ({
      extended: false as const,
    }));

    await prisma.referral.update({
      where: { id: referralId },
      data: { stardustAwarded: true },
    }).catch(() => {});

    const nameRef = referrer.displayName || referrer.username;
    const nameNew = referred.displayName || referred.username;
    const bonusSuffix = trialBonus.extended
      ? ` y +${trialBonus.bonusDays} días extra en tu prueba Stellar Elite`
      : '';

    await prisma.notification.create({
      data: {
        userId: referrer.id,
        type: 'referral_join',
        title: '✦ ¡Nuevo miembro invitado al Gremio!',
        message: `@${nameNew} se unió con tu enlace y selló su inscripción. (+50 ⭐ Stardust${bonusSuffix})`,
        referenceId: referred.id,
      },
    }).catch(() => {});

    await prisma.notification.create({
      data: {
        userId: referred.id,
        type: 'referral_welcome',
        title: '✦ ¡Bienvenido al Gremio Estelar!',
        message: `Recibiste +50 ⭐ Stardust de bienvenida por unirte con el enlace de @${nameRef}.`,
        referenceId: referrer.id,
      },
    }).catch(() => {});
  } catch (e) {
    console.error('[REFERRAL] Error otorgando recompensas:', e);
  }
};

/**
 * Valida invitaciones pendientes cuando el usuario sella su inscripción en el Gremio
 */
export const validatePendingReferralOnInscription = async (userId: string) => {
  try {
    const referral = await prisma.referral.findUnique({
      where: { referredUserId: userId },
      include: {
        referrer: { select: { id: true, username: true, displayName: true, role: true } },
        referredUser: { select: { id: true, username: true, displayName: true, role: true } },
      },
    });

    if (!referral) return null;

    if (referral.status === 'PENDING_INSCRIPTION') {
      const whitelisted = isWhitelistedUser(referral.referrer);
      if (!whitelisted && referral.ipHash) {
        const duplicateIp = await prisma.referral.findFirst({
          where: {
            ipHash: referral.ipHash,
            status: 'VALID',
            id: { not: referral.id },
          },
        });
        if (duplicateIp) {
          return prisma.referral.update({
            where: { id: referral.id },
            data: { status: 'SUSPECT_MULTI_ACCOUNT' },
          });
        }
      }

      const claimed = await prisma.referral.updateMany({
        where: { id: referral.id, status: 'PENDING_INSCRIPTION', stardustAwarded: false },
        data: { status: 'VALID', stardustAwarded: true },
      });
      if (claimed.count === 0) {
        return referral;
      }

      await awardReferralRewards(referral.id, referral.referrer, referral.referredUser);

      return { ...referral, status: 'VALID', stardustAwarded: true };
    }

    return referral;
  } catch (err) {
    console.error('[REFERRAL] Error validando inscripción de referido:', err);
    return null;
  }
};

export const getMonthBoundaries = () => {
  const now = new Date();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const endOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const monthName = monthNames[now.getUTCMonth()];
  const daysRemaining = Math.max(0, Math.ceil((endOfMonth.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

  return {
    now,
    startOfMonth,
    endOfMonth,
    monthName,
    daysRemaining,
  };
};

/**
 * Obtiene las estadísticas de invitaciones y enlace del usuario (mensual e histórico)
 */
export const getMyReferrals = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, displayName: true, role: true },
  });

  if (!user) {
    throw new Error('Usuario no encontrado');
  }

  const { startOfMonth, endOfMonth, monthName, daysRemaining } = getMonthBoundaries();

  const referrals = await prisma.referral.findMany({
    where: { referrerId: userId },
    include: {
      referredUser: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const validAllTime = referrals.filter((r) => r.status === 'VALID');
  const validThisMonth = validAllTime.filter((r) => new Date(r.createdAt) >= startOfMonth);
  const pendingCount = referrals.filter((r) => r.status === 'PENDING_INSCRIPTION').length;
  const invalidCount = referrals.filter((r) => r.status.startsWith('SUSPECT_')).length;

  // 1. Ranking del mes en curso (el que compite por VRChat+ / Nitro)
  const monthlyGroups = await prisma.referral.groupBy({
    by: ['referrerId'],
    where: {
      status: 'VALID',
      createdAt: { gte: startOfMonth },
    },
    _count: { id: true },
    orderBy: {
      _count: { id: 'desc' },
    },
  });

  const userMonthlyIndex = monthlyGroups.findIndex((g) => g.referrerId === userId);
  const monthlyRank = userMonthlyIndex >= 0 ? userMonthlyIndex + 1 : (validThisMonth.length > 0 ? monthlyGroups.length + 1 : null);

  // 2. Ranking histórico global (acumulado de todos los meses)
  const allTimeGroups = await prisma.referral.groupBy({
    by: ['referrerId'],
    where: { status: 'VALID' },
    _count: { id: true },
    orderBy: {
      _count: { id: 'desc' },
    },
  });

  const userAllTimeIndex = allTimeGroups.findIndex((g) => g.referrerId === userId);
  const allTimeRank = userAllTimeIndex >= 0 ? userAllTimeIndex + 1 : (validAllTime.length > 0 ? allTimeGroups.length + 1 : null);

  const baseUrl = process.env.FRONTEND_URL || 'https://gremioweb.com';
  const referralCode = user.username;
  const referralLink = `${baseUrl}/register?ref=${encodeURIComponent(referralCode)}`;

  return {
    referralCode,
    referralLink,
    monthlyValidCount: validThisMonth.length,
    validCount: validAllTime.length, // Total histórico
    pendingCount,
    invalidCount,
    totalCount: referrals.length,
    monthlyRank,
    allTimeRank,
    rank: monthlyRank, // Compatibilidad
    season: {
      monthName,
      endsAt: endOfMonth.toISOString(),
      daysRemaining,
    },
    referrals: referrals.map((r) => ({
      id: r.id,
      status: r.status,
      createdAt: r.createdAt,
      user: {
        id: r.referredUser.id,
        username: r.referredUser.username,
        displayName: r.referredUser.displayName || r.referredUser.username,
        avatarUrl: r.referredUser.avatarUrl,
        createdAt: r.referredUser.createdAt,
      },
    })),
  };
};

/**
 * Tabla de clasificación en vivo: mensual (competición activa) o histórico
 */
export const getReferralLeaderboard = async (limit = 10, period: 'monthly' | 'all_time' = 'monthly') => {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const { startOfMonth, endOfMonth, monthName, daysRemaining } = getMonthBoundaries();

  const whereClause: any = { status: 'VALID' };
  if (period === 'monthly') {
    whereClause.createdAt = { gte: startOfMonth };
  }

  const groups = await prisma.referral.groupBy({
    by: ['referrerId'],
    where: whereClause,
    _count: { id: true },
    orderBy: {
      _count: { id: 'desc' },
    },
    take: safeLimit,
  });

  if (groups.length === 0) {
    return {
      season: {
        period,
        monthName,
        endsAt: endOfMonth.toISOString(),
        daysRemaining,
      },
      leaderboard: [],
    };
  }

  const userIds = groups.map((g) => g.referrerId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      role: true,
      plan: true,
    },
  });

  const userMap = new Map(users.map((u) => [u.id, u]));

  const leaderboard = groups
    .map((g, index) => {
      const u = userMap.get(g.referrerId);
      if (!u) return null;
      return {
        rank: index + 1,
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        avatarUrl: u.avatarUrl,
        plan: u.plan,
        role: u.role,
        verifiedInvites: g._count.id,
      };
    })
    .filter(Boolean);

  return {
    season: {
      period,
      monthName,
      endsAt: endOfMonth.toISOString(),
      daysRemaining,
    },
    leaderboard,
  };
};

