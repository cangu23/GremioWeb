import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';
import { isStaffRole } from '@gremio-estelar/shared';
import { invalidateUserAuthCache } from '../auth/authenticate';
import { notifyBotSync } from '../bot-bridge/bot-bridge.service';

export const FREE_TRIAL_PLAN = 'STELLAR' as const;
export const FREE_TRIAL_DAYS = 7;
export const TRIAL_REFERRAL_BONUS_DAYS = 2;
// shortcut: tope fijo de 14 días extra (+7 invitaciones válidas) en constante; mover a admin settings si se quiere ajustar en vivo.
export const TRIAL_MAX_BONUS_DAYS = 14;

export interface PlanBenefitInfo {
  name: string;
  price: number;
  description: string;
  stardustMultiplier: number;
  xpMultiplier: number;
  maxImagesPerDay: number;
  badgeColor: string;
  benefits: string[];
}

export const PLATFORM_PLANS: Record<string, PlanBenefitInfo> = {
  FREE: {
    name: 'Explorer (Gratis)',
    price: 0,
    description: 'Acceso total y gratuito a la plataforma',
    stardustMultiplier: 1.0,
    xpMultiplier: 1.0,
    maxImagesPerDay: 20,
    badgeColor: '#888888',
    benefits: [
      'Publicaciones y chats ilimitados',
      'Acceso completo a Gremios y Eventos',
      'Misiones diarias y sistema de Stardust',
      'Hasta 20 imágenes por día en publicaciones',
      'Personalización básica de perfil (color de banner)',
    ],
  },
  ASTRO: {
    name: 'Astro',
    price: 2.99,
    description: 'Personalización visual y velocidad',
    stardustMultiplier: 1.2,
    xpMultiplier: 1.5,
    maxImagesPerDay: 100,
    badgeColor: '#38bdf8',
    benefits: [
      'Todo lo de Explorer',
      'Insignia de plan Astro azul neón en tu perfil y chats',
      'Borde de avatar azul neón',
      'Gradiente o imagen personalizada en el banner',
      'Subida de imágenes optimizada a alta calidad (hasta 100/día)',
      'Soporte para GIFs en publicaciones y comentarios',
      'Multiplicador +20% Stardust y +50% XP',
      'Pack de stickers exclusivos Astro',
    ],
  },
  NOVA: {
    name: 'Nova Pro',
    price: 5.99,
    description: 'Para creadores y fans dedicados',
    stardustMultiplier: 1.5,
    xpMultiplier: 2.0,
    maxImagesPerDay: 100,
    badgeColor: '#c084fc',
    benefits: [
      'Todo lo de Astro',
      'Insignia de plan Nova Pro morada neón',
      'Borde de avatar morado pulsante',
      'Banner animado (GIF)',
      'Reacciones animadas en chat y publicaciones',
      'Grupos de mensajes privados (DMs grupales)',
      'Multiplicador +50% Stardust y ×2 XP',
      'Estadísticas avanzadas de visualización de perfil',
    ],
  },
  STELLAR: {
    name: 'Stellar Elite',
    price: 12.99,
    description: 'El nivel máximo de prestigio estelar',
    stardustMultiplier: 2.0,
    xpMultiplier: 3.0,
    maxImagesPerDay: 500,
    badgeColor: '#fbbf24',
    benefits: [
      'Todo lo de Nova Pro',
      'Insignia animada de estrella dorada de máxima jerarquía',
      'Borde de avatar dorado animado con efecto de brillo',
      'Efectos de partículas cósmicas flotantes en tu perfil',
      'Mascota virtual acompañante en tu perfil',
      'Acceso directo a Eventos VIP exclusivos',
      'Multiplicador ×2 Stardust (+100%) y ×3 XP',
      'Acceso anticipado a nuevas herramientas (Beta Privada)',
      'Canal de soporte prioritario directo',
    ],
  },
};

function userHasRole(roleStr: string | null | undefined, targetRole: string): boolean {
  if (!roleStr) return false;
  return roleStr.split(',').map((r) => r.trim()).includes(targetRole);
}

/**
 * Plan efectivo para beneficios premium — UNA SOLA FUENTE DE VERDAD.
 * Política de producción: solo staff real (isStaffRole) y roles VIP de pago
 * reciben un plan elevado sin pagar. VTUBER/MAID/BETA_TESTER usan su plan.
 */
export function getEffectivePlan(plan?: string | null, role?: string | null): string {
  if (isStaffRole(role) || userHasRole(role, 'VIP_STELLAR')) return 'STELLAR';
  if (userHasRole(role, 'VIP_NOVA')) return 'NOVA';
  if (userHasRole(role, 'VIP_ASTRO')) return 'ASTRO';
  return plan || 'FREE';
}

/**
 * Multiplicador de XP del plan efectivo — UNA SOLA FUENTE DE VERDAD.
 * Los planes prometen ×1.5 (ASTRO), ×2 (NOVA) y ×3 (STELLAR) sobre el XP base.
 */
export function getXpMultiplier(plan?: string | null, role?: string | null): number {
  const effective = getEffectivePlan(plan, role);
  return PLATFORM_PLANS[effective]?.xpMultiplier ?? 1;
}

/**
 * Multiplicador de XP del usuario consultado en BD (para servicios que no
 * tienen el plan/rol a mano). Devuelve 1 si el usuario no existe.
 */
export const getXpMultiplierForUser = async (userId: string): Promise<number> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { plan: true, role: true },
    });
    if (!user) return 1;
    return getXpMultiplier(user.plan, user.role);
  } catch {
    return 1;
  }
};

/**
 * Ranking de planes para comparar tiers (FREE < ASTRO < NOVA < STELLAR).
 */
const PLAN_RANK: Record<string, number> = { FREE: 0, ASTRO: 1, NOVA: 2, STELLAR: 3 };
export function planMeetsOrExceeds(plan: string | null | undefined, required: string): boolean {
  const effective = getEffectivePlan(plan);
  return (PLAN_RANK[effective] ?? 0) >= (PLAN_RANK[required] ?? 99);
}

export const getMyPlatformPlan = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true, role: true, verifiedUntil: true },
  });

  if (!user) throw new AppError('Usuario no encontrado', 404);

  // Política de planes (producción): solo el staff interno real y los roles
  // VIP de pago reciben beneficios premium sin pagar (ver getEffectivePlan).
  const isStaff = isStaffRole(user.role);
  const hasStellarVip = userHasRole(user.role, 'VIP_STELLAR');

  let activeSub = await prisma.platformSubscription.findUnique({
    where: { userId },
  });

  // Verificar expiración del periodo mensual (30 días) o de la prueba gratuita
  if (
    activeSub &&
    activeSub.currentPeriodEnd < new Date() &&
    (activeSub.status === 'ACTIVE' || activeSub.status === 'TRIAL')
  ) {
    const expiredPlan = activeSub.plan;
    activeSub = await prisma.platformSubscription.update({
      where: { userId },
      data: { status: 'EXPIRED' },
    });

    if (!isStaff && !hasStellarVip) {
      // Si el verificado venía incluido con STELLAR (caduca con el plan),
      // se revoca junto con el plan. El comprado aparte se conserva si vence después.
      const isStandaloneVerified =
        Boolean(user.verifiedUntil) &&
        user.verifiedUntil!.getTime() > activeSub.currentPeriodEnd.getTime();
      const verifiedIncluded = expiredPlan === 'STELLAR' && !!user.verifiedUntil && !isStandaloneVerified;
      await prisma.user.update({
        where: { id: userId },
        data: { plan: 'FREE', ...(verifiedIncluded ? { verifiedUntil: null } : {}) },
      });
      invalidateUserAuthCache(userId);
      user.plan = 'FREE';
      if (verifiedIncluded) user.verifiedUntil = null;
    }
  }

  // El verificado comprado expira solo (no se revoca con el plan).
  const effectivePlan = getEffectivePlan(user.plan, user.role);
  const now = new Date();
  const isTrialActive = Boolean(
    activeSub && activeSub.status === 'TRIAL' && activeSub.currentPeriodEnd > now
  );
  const [trialLog, trialBonusCount] = await Promise.all([
    prisma.systemLog.findFirst({
      where: { message: `TRIAL_CLAIMED:${userId}` },
      select: { id: true, createdAt: true },
    }).catch(() => null),
    prisma.systemLog.count({
      where: { message: { startsWith: `TRIAL_REFERRAL_BONUS:${userId}:` } },
    }).catch(() => 0),
  ]);
  const trialUsed = Boolean(trialLog);
  const trialEligible = !trialUsed && effectivePlan === 'FREE' && !isTrialActive;
  const bonusDaysEarned = Math.min(TRIAL_MAX_BONUS_DAYS, trialBonusCount * TRIAL_REFERRAL_BONUS_DAYS);

  return {
    plan: effectivePlan,
    role: user.role,
    subscription: activeSub,
    planInfo: PLATFORM_PLANS[effectivePlan] || PLATFORM_PLANS.FREE,
    verifiedUntil:
      (activeSub?.status === 'ACTIVE' || activeSub?.status === 'TRIAL') &&
      activeSub.plan === 'STELLAR' &&
      activeSub.currentPeriodEnd > now
        ? activeSub.currentPeriodEnd
        : user.verifiedUntil,
    trial: {
      eligible: trialEligible,
      used: trialUsed,
      active: isTrialActive,
      plan: FREE_TRIAL_PLAN,
      durationDays: FREE_TRIAL_DAYS,
      referralBonusDays: TRIAL_REFERRAL_BONUS_DAYS,
      maxBonusDays: TRIAL_MAX_BONUS_DAYS,
      bonusDaysEarned,
      endsAt: isTrialActive ? activeSub!.currentPeriodEnd.toISOString() : null,
      daysRemaining: isTrialActive
        ? Math.max(1, Math.ceil((activeSub!.currentPeriodEnd.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
        : 0,
    },
  };
};

export const activatePlatformPlan = async (
  userId: string,
  plan: 'ASTRO' | 'NOVA' | 'STELLAR',
  durationDays = 30
) => {
  if (!PLATFORM_PLANS[plan]) {
    throw new AppError('Plan no válido', 400);
  }

  // El nuevo periodo se APILA sobre el tiempo restante de una suscripción
  // activa (renovar/extender no descarta los días que quedaban). Si no hay
  // suscripción activa vigente, el periodo empieza desde hoy.
  const existing = await prisma.platformSubscription.findUnique({
    where: { userId },
    select: { currentPeriodEnd: true, status: true },
  });
  const now = new Date();
  const base =
    existing &&
    (existing.status === 'ACTIVE' || existing.status === 'TRIAL') &&
    existing.currentPeriodEnd > now
      ? existing.currentPeriodEnd
      : now;

  const periodEnd = new Date(base);
  periodEnd.setDate(periodEnd.getDate() + durationDays);

  // STELLAR incluye la insignia de verificación durante todo el plan.
  const verifiedUntil = plan === 'STELLAR' ? new Date(periodEnd.getTime()) : undefined;

  const [sub] = await prisma.$transaction([
    prisma.platformSubscription.upsert({
      where: { userId },
      update: {
        plan,
        status: 'ACTIVE',
        currentPeriodEnd: periodEnd,
        cancelledAt: null,
      },
      create: {
        userId,
        plan,
        status: 'ACTIVE',
        currentPeriodEnd: periodEnd,
      },
    }),
    prisma.user.update({
      where: { id: userId },
      data: { plan, ...(verifiedUntil ? { verifiedUntil } : {}) },
    }),
  ]);

  invalidateUserAuthCache(userId);
  notifyBotSync('plan_updated', userId);

  return {
    message: `¡Bienvenido al plan ${plan}! Tus beneficios y multiplicadores ya están activos por ${durationDays} días.`,
    subscription: sub,
    planInfo: PLATFORM_PLANS[plan],
  };
};

export const activateFreeTrial = async (userId: string) => {
  const now = new Date();
  const periodEnd = new Date(now.getTime() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000);

  const sub = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, status: true, plan: true, role: true, verifiedUntil: true },
    });
    if (!user) throw new AppError('Usuario no encontrado', 404);
    if (user.status !== 'ACTIVE') {
      throw new AppError('Tu cuenta debe estar activa para solicitar la prueba gratuita.', 403);
    }
    if (getEffectivePlan(user.plan, user.role) !== 'FREE') {
      throw new AppError('Ya cuentas con un plan activo superior al gratuito.', 400);
    }

    const alreadyClaimed = await tx.systemLog.findFirst({
      where: { message: `TRIAL_CLAIMED:${userId}` },
      select: { id: true },
    });
    if (alreadyClaimed) {
      throw new AppError('Ya utilizaste tu prueba gratuita de Stellar Elite.', 409);
    }

    const existingSub = await tx.platformSubscription.findUnique({
      where: { userId },
      select: { status: true, currentPeriodEnd: true },
    });
    if (
      existingSub &&
      (existingSub.status === 'ACTIVE' || existingSub.status === 'TRIAL') &&
      existingSub.currentPeriodEnd > now
    ) {
      throw new AppError('Ya tienes una suscripción o prueba activa.', 409);
    }

    const nextVerifiedUntil =
      user.verifiedUntil && user.verifiedUntil > periodEnd ? user.verifiedUntil : periodEnd;

    // Guard atómico contra doble clic / peticiones concurrentes
    const updated = await tx.user.updateMany({
      where: { id: userId, plan: 'FREE' },
      data: { plan: FREE_TRIAL_PLAN, verifiedUntil: nextVerifiedUntil },
    });
    if (updated.count === 0) {
      throw new AppError('Tu prueba gratuita ya fue activada o ya cuentas con un plan activo.', 409);
    }

    const createdSub = await tx.platformSubscription.upsert({
      where: { userId },
      update: {
        plan: FREE_TRIAL_PLAN,
        status: 'TRIAL',
        currentPeriodEnd: periodEnd,
        cancelledAt: null,
      },
      create: {
        userId,
        plan: FREE_TRIAL_PLAN,
        status: 'TRIAL',
        currentPeriodEnd: periodEnd,
      },
    });

    await tx.systemLog.create({
      data: {
        level: 'INFO',
        message: `TRIAL_CLAIMED:${userId}`,
        context: JSON.stringify({
          userId,
          plan: FREE_TRIAL_PLAN,
          durationDays: FREE_TRIAL_DAYS,
          endsAt: periodEnd.toISOString(),
        }),
      },
    });

    return createdSub;
  });

  invalidateUserAuthCache(userId);
  notifyBotSync('plan_updated', userId);

  await prisma.notification.create({
    data: {
      userId,
      type: 'plan_granted',
      title: '✦ ¡Prueba gratis de Stellar Elite activada!',
      message: `Tienes ${FREE_TRIAL_DAYS} días con acceso total a todos los beneficios. Invita amigos desde /invitar para sumar +${TRIAL_REFERRAL_BONUS_DAYS} días extra por cada invitación verificada.`,
      referenceId: null,
    },
  }).catch(() => {});

  return {
    message: `¡Prueba gratis de ${FREE_TRIAL_DAYS} días de Stellar Elite activada! Invita amigos para sumar +${TRIAL_REFERRAL_BONUS_DAYS} días extra por cada invitación verificada.`,
    subscription: sub,
    planInfo: PLATFORM_PLANS[FREE_TRIAL_PLAN],
  };
};

export const extendTrialForReferral = async (referrerId: string, referralId: string) => {
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const sub = await tx.platformSubscription.findUnique({ where: { userId: referrerId } });
    if (!sub || sub.status !== 'TRIAL' || sub.currentPeriodEnd <= now) {
      return { extended: false as const, reason: 'NO_ACTIVE_TRIAL' as const };
    }

    const existingBonus = await tx.systemLog.findFirst({
      where: { message: `TRIAL_REFERRAL_BONUS:${referrerId}:${referralId}` },
      select: { id: true },
    });
    if (existingBonus) {
      return { extended: false as const, reason: 'ALREADY_APPLIED' as const };
    }

    const bonusCount = await tx.systemLog.count({
      where: { message: { startsWith: `TRIAL_REFERRAL_BONUS:${referrerId}:` } },
    });
    if (bonusCount * TRIAL_REFERRAL_BONUS_DAYS >= TRIAL_MAX_BONUS_DAYS) {
      return { extended: false as const, reason: 'CAP_REACHED' as const };
    }

    const newPeriodEnd = new Date(
      sub.currentPeriodEnd.getTime() + TRIAL_REFERRAL_BONUS_DAYS * 24 * 60 * 60 * 1000
    );

    await tx.platformSubscription.update({
      where: { userId: referrerId },
      data: { currentPeriodEnd: newPeriodEnd },
    });

    if (sub.plan === 'STELLAR') {
      const user = await tx.user.findUnique({
        where: { id: referrerId },
        select: { verifiedUntil: true },
      });
      if (!user?.verifiedUntil || user.verifiedUntil < newPeriodEnd) {
        await tx.user.update({
          where: { id: referrerId },
          data: { verifiedUntil: newPeriodEnd },
        });
      }
    }

    await tx.systemLog.create({
      data: {
        level: 'INFO',
        message: `TRIAL_REFERRAL_BONUS:${referrerId}:${referralId}`,
        context: JSON.stringify({
          userId: referrerId,
          referralId,
          bonusDays: TRIAL_REFERRAL_BONUS_DAYS,
          newPeriodEnd: newPeriodEnd.toISOString(),
        }),
      },
    });

    return {
      extended: true as const,
      bonusDays: TRIAL_REFERRAL_BONUS_DAYS,
      newPeriodEnd,
    };
  });

  if (result.extended) {
    invalidateUserAuthCache(referrerId);
  }

  return result;
};

export const cancelPlatformPlan = async (userId: string) => {
  const sub = await prisma.platformSubscription.findUnique({ where: { userId } });
  if (!sub) throw new AppError('No tienes una suscripción activa', 404);

  const subPlan = sub.plan;
  const updatedSub = await prisma.platformSubscription.update({
    where: { userId },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });

  // Al cancelar, el verificado incluido por STELLAR expira con el plan (el
  // comprado por separado se conserva si vence después del periodo del plan).
  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { verifiedUntil: true },
  });
  const isStandaloneVerified =
    Boolean(currentUser?.verifiedUntil) &&
    Boolean(sub.currentPeriodEnd) &&
    currentUser!.verifiedUntil!.getTime() > sub.currentPeriodEnd.getTime();
  const isStellarIncluded =
    subPlan === 'STELLAR' &&
    sub.currentPeriodEnd &&
    sub.currentPeriodEnd > new Date() &&
    !isStandaloneVerified;
  await prisma.user.update({
    where: { id: userId },
    data: {
      plan: 'FREE',
      ...(isStellarIncluded
        ? { verifiedUntil: null }
        : {}),
    },
  });
  invalidateUserAuthCache(userId);
  notifyBotSync('plan_updated', userId);

  return {
    message: 'Tu suscripción ha sido cancelada. Has vuelto al plan Explorer gratuito.',
    subscription: updatedSub,
  };
};

/**
 * Tarea periódica de expiración de suscripciones e insignias VIP caducadas.
 */
export const expireOutdatedSubscriptions = async () => {
  try {
    const now = new Date();
    const expiredSubs = await prisma.platformSubscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'TRIAL'] },
        currentPeriodEnd: { lt: now },
      },
      include: {
        user: {
          select: { id: true, role: true, plan: true, verifiedUntil: true },
        },
      },
    });

    for (const sub of expiredSubs) {
      await prisma.platformSubscription.update({
        where: { id: sub.id },
        data: { status: 'EXPIRED' },
      });

      const isStaff = isStaffRole(sub.user.role);
      const hasStellarVip = userHasRole(sub.user.role, 'VIP_STELLAR');
      if (!isStaff && !hasStellarVip) {
        const isStandaloneVerified =
          Boolean(sub.user.verifiedUntil) &&
          sub.user.verifiedUntil!.getTime() > sub.currentPeriodEnd.getTime();
        const verifiedIncluded = sub.plan === 'STELLAR' && !!sub.user.verifiedUntil && !isStandaloneVerified;
        await prisma.user.update({
          where: { id: sub.userId },
          data: {
            plan: 'FREE',
            ...(verifiedIncluded ? { verifiedUntil: null } : {}),
          },
        });
        invalidateUserAuthCache(sub.userId);
      }
    }

    // Limpiar verifiedUntil vencido si no tiene plan STELLAR activo
    await prisma.user.updateMany({
      where: {
        verifiedUntil: { lt: now },
        plan: { not: 'STELLAR' },
      },
      data: { verifiedUntil: null },
    });
  } catch (error) {
    console.error('[Subscriptions] Error al expirar suscripciones:', error);
  }
};
