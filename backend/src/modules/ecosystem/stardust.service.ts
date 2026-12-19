import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';
import { activatePlatformPlan, getEffectivePlan } from '../subscriptions/platform-subscriptions.service';
import { createNotification } from '../notifications/notifications.repository';
import { emitNotification } from '../notifications/emit-notification';
import { hasAnyRole, isStaffRole } from '@gremio-estelar/shared';

export const STARDUST_GIFT_PENDING_PREFIX = 'GIFT_PENDING:';
export const STARDUST_GIFT_CLAIMED_PREFIX = 'GIFT_CLAIMED:';

// Multipliers by plan/role
export const PLAN_STARDUST_MULTIPLIERS: Record<string, number> = {
  FREE: 1.0,
  ASTRO: 1.2,
  NOVA: 1.5,
  STELLAR: 2.0,
};

export const GIFT_PLAN_STARDUST_COSTS: Record<string, number> = {
  ASTRO: 15000,
  NOVA: 35000,
  STELLAR: 80000,
};

export const getStardustMultiplier = (userPlan: string, userRole: string): number => {
  // El multiplicador se deriva del plan EFECTIVO (staff real y roles VIP de
  // pago reciben el plan superior gratis; VTUBER/MAID/BETA_TESTER usan su plan).
  const effective = getEffectivePlan(userPlan, userRole);
  return PLAN_STARDUST_MULTIPLIERS[effective] || 1.0;
};

export const addStardust = async (
  userId: string,
  baseAmount: number,
  reason: string,
  options?: { skipMultiplier?: boolean }
) => {
  if (baseAmount <= 0) {
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: { stardust: true },
    });
    return {
      stardustEarned: 0,
      newBalance: u?.stardust || 0,
      multiplier: 1.0,
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true, role: true, stardust: true },
  });

  if (!user) throw new AppError('Usuario no encontrado', 404);

  const multiplier = options?.skipMultiplier
    ? 1.0
    : getStardustMultiplier(user.plan || 'FREE', user.role || 'USER');
  const finalAmount = Math.round(baseAmount * multiplier);

  const [updatedUser] = await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { stardust: { increment: finalAmount } },
    }),
    prisma.stardustTransaction.create({
      data: {
        userId,
        amount: finalAmount,
        reason,
      },
    }),
  ]);

  return {
    stardustEarned: finalAmount,
    newBalance: updatedUser.stardust,
    multiplier,
  };
};

export const spendStardust = async (userId: string, amount: number, reason: string) => {
  if (amount <= 0) throw new AppError('El monto debe ser positivo', 400);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stardust: true, role: true },
  });

  if (!user) throw new AppError('Usuario no encontrado', 404);

  // ADMINS HAVE INFINITE STARDUST - NEVER CONSUME OR BLOCK ADMINS
  if (hasAnyRole(user.role, ['ADMIN'])) {
    return {
      stardustSpent: 0,
      newBalance: 999999999,
    };
  }

  // Atomic conditional decrement + transaction log: the UPDATE only matches if
  // the balance is still sufficient, so two parallel requests can never both
  // spend the same Stardust (prevents negative balances / double-spend races).
  // We abort before logging when the balance is insufficient.
  return prisma.$transaction(async (tx) => {
    const updateResult = await tx.user.updateMany({
      where: { id: userId, stardust: { gte: amount } },
      data: { stardust: { decrement: amount } },
    });

    if (updateResult.count === 0) {
      const fresh = await tx.user.findUnique({
        where: { id: userId },
        select: { stardust: true },
      });
      throw new AppError(
        `No tienes suficiente Stardust. Tienes ⭐ ${fresh?.stardust ?? 0} pero necesitas ⭐ ${amount}.`,
        400
      );
    }

    await tx.stardustTransaction.create({
      data: {
        userId,
        amount: -amount,
        reason,
      },
    });

    return {
      stardustSpent: amount,
      newBalance: (user.stardust || 0) - amount,
    };
  });
};

export const getStardustBalance = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stardust: true, plan: true, role: true },
  });

  if (!user) throw new AppError('Usuario no encontrado', 404);

  const isAdmin = hasAnyRole(user.role, ['ADMIN']);

  return {
    stardust: isAdmin ? 999999999 : user.stardust,
    plan: user.plan,
    role: user.role,
    multiplier: getStardustMultiplier(user.plan || 'FREE', user.role || 'USER'),
    isAdmin,
  };
};

export const getStardustHistory = async (userId: string, limit = 20) => {
  const transactions = await prisma.stardustTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return transactions.map((t) => ({
    ...t,
    type: t.amount >= 0 ? ('EARNED' as const) : ('SPENT' as const),
    amount: Math.abs(t.amount),
  }));
};

export const transferStardust = async (
  senderId: string,
  targetUser: string,
  amount: number,
  message?: string
) => {
  if (!targetUser || !targetUser.trim()) {
    throw new AppError('Debes ingresar el nombre de usuario o correo del destinatario', 400);
  }
  if (!amount || amount <= 0 || !Number.isInteger(amount)) {
    throw new AppError('La cantidad de Polvo Estelar a enviar debe ser un número entero mayor a 0', 400);
  }

  const sender = await prisma.user.findUnique({
    where: { id: senderId },
    select: { id: true, username: true, stardust: true, role: true },
  });
  if (!sender) throw new AppError('Usuario remitente no encontrado', 404);

  const cleanTarget = targetUser.trim().replace(/^@/, '');
  if (!cleanTarget) {
    throw new AppError('Debes ingresar un nombre de usuario o correo válido', 400);
  }

  const recipient = await prisma.user.findFirst({
    where: {
      OR: [
        { id: cleanTarget },
        { username: { equals: cleanTarget, mode: 'insensitive' as any } },
        { email: { equals: cleanTarget, mode: 'insensitive' as any } },
      ],
    },
    select: { id: true, username: true, email: true },
  });

  if (!recipient) {
    throw new AppError(`No se encontró ningún usuario con el nombre o correo "${targetUser}"`, 404);
  }

  if (recipient.id === sender.id) {
    throw new AppError('No puedes transferirte Polvo Estelar a ti mismo', 400);
  }

  const isSenderAdmin = hasAnyRole(sender.role, ['ADMIN']);

  // Check sender balance (unless admin)
  if (!isSenderAdmin && sender.stardust < amount) {
    throw new AppError(`No tienes suficiente Polvo Estelar. Tienes ⭐ ${sender.stardust.toLocaleString()} pero necesitas ⭐ ${amount.toLocaleString()}.`, 400);
  }

  const transferReasonSender = `Transferencia enviada a @${recipient.username}${message ? `: "${message}"` : ''}`;
  const transferReasonRecipient = `Regalo recibido de @${sender.username}${message ? `: "${message}"` : ''}`;

  const cleanMessage = message ? String(message).trim().slice(0, 300) : '';
  const pendingPayload = JSON.stringify({
    amount,
    senderId: sender.id,
    senderUsername: sender.username,
    message: cleanMessage,
  });

  const result = await prisma.$transaction(async (tx) => {
    let newSenderBalance = 999999999;

    if (!isSenderAdmin) {
      // Atomic conditional decrement: only matches if the balance is still
      // sufficient, so two parallel transfers can't both spend the same funds.
      const debited = await tx.user.updateMany({
        where: { id: sender.id, stardust: { gte: amount } },
        data: { stardust: { decrement: amount } },
      });
      if (debited.count === 0) {
        throw new AppError(`No tienes suficiente Polvo Estelar para transferir.`, 400);
      }
      const updatedSender = await tx.user.findUniqueOrThrow({
        where: { id: sender.id },
        select: { stardust: true },
      });
      newSenderBalance = updatedSender.stardust;

      await tx.stardustTransaction.create({
        data: {
          userId: sender.id,
          amount: -amount,
          reason: transferReasonSender,
        },
      });
    }

    // Escrow: do NOT credit recipient yet. Funds are held inside the gift
    // envelope notification until the recipient opens & claims it.
    const notification = await tx.notification.create({
      data: {
        userId: recipient.id,
        type: 'STARDUST_RECEIVED',
        title: '🎁 ¡Tienes un regalo de Polvo Estelar!',
        message: `@${sender.username} te ha enviado un regalo de ⭐ ${amount.toLocaleString()} Polvo Estelar${cleanMessage ? `: "${cleanMessage}"` : ''}. ¡Abre el sobre para recibirlo!`,
        referenceId: `${STARDUST_GIFT_PENDING_PREFIX}${pendingPayload}`,
      },
    });

    return {
      newSenderBalance,
      notification,
    };
  });

  // Emit real-time notification only after the escrow transaction commits
  try {
    emitNotification(result.notification);
  } catch {}

  return {
    success: true,
    message: `¡Has enviado un sobre de regalo con ⭐ ${amount.toLocaleString()} Polvo Estelar a @${recipient.username}!`,
    newBalance: result.newSenderBalance,
    recipient: recipient.username,
    pendingClaim: true,
    notificationId: result.notification.id,
  };
};

export const claimStardustGift = async (userId: string, notificationId: string) => {
  if (!notificationId || !notificationId.trim()) {
    throw new AppError('Identificador de regalo inválido', 400);
  }

  return prisma.$transaction(async (tx) => {
    const notif = await tx.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notif || notif.userId !== userId || notif.type !== 'STARDUST_RECEIVED') {
      throw new AppError('Regalo no encontrado', 404);
    }

    if (!notif.referenceId || !notif.referenceId.startsWith(STARDUST_GIFT_PENDING_PREFIX)) {
      if (!notif.read) {
        await tx.notification.update({
          where: { id: notif.id },
          data: { read: true },
        });
      }
      return {
        success: true,
        claimed: false,
        alreadyClaimed: true,
        message: 'Este regalo ya fue acreditado anteriormente.',
      };
    }

    let payload: {
      amount?: number;
      senderId?: string;
      senderUsername?: string;
      message?: string;
    };
    try {
      payload = JSON.parse(notif.referenceId.slice(STARDUST_GIFT_PENDING_PREFIX.length));
    } catch {
      throw new AppError('Los datos del regalo están dañados.', 500);
    }

    const amount = Number(payload.amount);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new AppError('La cantidad del regalo no es válida.', 400);
    }

    const senderId = payload.senderId || 'unknown';
    const senderUsername = payload.senderUsername || 'Amigo Estelar';
    const giftMessage = payload.message ? String(payload.message) : '';
    const claimedRef = `${STARDUST_GIFT_CLAIMED_PREFIX}${senderId}:${amount}`;

    // Atomic CAS lock prevents double-crediting under concurrent claim calls
    const lock = await tx.notification.updateMany({
      where: {
        id: notif.id,
        userId,
        referenceId: notif.referenceId,
      },
      data: {
        referenceId: claimedRef,
        read: true,
      },
    });

    if (lock.count === 0) {
      return {
        success: true,
        claimed: false,
        alreadyClaimed: true,
        amount,
        message: 'Este regalo ya fue reclamado.',
      };
    }

    const updatedUser = await tx.user.update({
      where: { id: userId },
      data: { stardust: { increment: amount } },
      select: { stardust: true },
    });

    const reason = `Regalo recibido de @${senderUsername}${giftMessage ? `: "${giftMessage}"` : ''}`;
    await tx.stardustTransaction.create({
      data: {
        userId,
        amount,
        reason,
      },
    });

    return {
      success: true,
      claimed: true,
      alreadyClaimed: false,
      amount,
      newBalance: updatedUser.stardust,
      senderUsername,
      giftMessage: giftMessage || undefined,
    };
  });
};

export const giftPlatformPlanWithStardust = async (
  senderId: string,
  targetUser: string,
  plan: 'ASTRO' | 'NOVA' | 'STELLAR'
) => {
  if (!GIFT_PLAN_STARDUST_COSTS[plan]) {
    throw new AppError('Plan no válido para regalar', 400);
  }

  const cost = GIFT_PLAN_STARDUST_COSTS[plan];

  const sender = await prisma.user.findUnique({
    where: { id: senderId },
    select: { id: true, username: true, plan: true, role: true, stardust: true },
  });
  if (!sender) throw new AppError('Usuario remitente no encontrado', 404);

  const isEligible =
    sender.plan === 'ASTRO' ||
    sender.plan === 'NOVA' ||
    sender.plan === 'STELLAR' ||
    isStaffRole(sender.role);

  if (!isEligible) {
    throw new AppError(
      'La función de regalar suscripciones Premium por Polvo Estelar es exclusiva para suscriptores con plan activo Astro ($2.99) o superior.',
      403
    );
  }

  const cleanTarget = targetUser.trim().replace(/^@/, '');
  const recipient = await prisma.user.findFirst({
    where: {
      OR: [
        { id: cleanTarget },
        { username: { equals: cleanTarget, mode: 'insensitive' } },
        { email: { equals: cleanTarget, mode: 'insensitive' } },
      ],
    },
    select: { id: true, username: true, email: true },
  });

  if (!recipient) {
    throw new AppError(`No se encontró ningún usuario con el nombre o correo "${targetUser}"`, 404);
  }

  if (recipient.id === sender.id) {
    throw new AppError('No puedes regalarte una suscripción a ti mismo con este método', 400);
  }

  const spendReason = `Regalo de Suscripción Plan ${plan} (10 días) a @${recipient.username}`;
  const spendResult = await spendStardust(sender.id, cost, spendReason);

  // Activate plan for recipient for 10 days
  const activation = await activatePlatformPlan(recipient.id, plan, 10);

  // Send real-time notification to recipient
  await createNotification({
    userId: recipient.id,
    type: 'GIFT_PLAN_RECEIVED',
    title: '🎁 ¡Te regalaron una Membresía Premium!',
    message: `@${sender.username} te regaló 10 días del Plan ${plan}!`,
    referenceId: sender.id,
  }).catch(() => {});

  return {
    success: true,
    message: `¡Felicidades! Le has regalado 10 días del Plan ${plan} a @${recipient.username} por ⭐ ${cost.toLocaleString()} Polvo Estelar.`,
    newBalance: spendResult.newBalance,
    recipient: recipient.username,
    plan,
    expiresAt: activation.subscription.currentPeriodEnd,
  };
};

export const grantAdminStardust = async (
  adminUserId: string,
  targetQuery: string,
  amount: number,
  reason?: string
) => {
  const admin = await prisma.user.findUnique({
    where: { id: adminUserId },
    select: { role: true, username: true },
  });

  if (!admin || !hasAnyRole(admin.role, ['ADMIN'])) {
    throw new AppError('Solo los administradores pueden otorgar Stardust.', 403);
  }

  if (!amount || amount <= 0) {
    throw new AppError('La cantidad de Stardust a otorgar debe ser mayor a 0.', 400);
  }

  const cleanTarget = targetQuery.trim().replace(/^@/, '');
  const recipient = await prisma.user.findFirst({
    where: {
      OR: [
        { id: cleanTarget },
        { username: { equals: cleanTarget, mode: 'insensitive' as any } },
        { email: { equals: cleanTarget, mode: 'insensitive' as any } },
      ],
    },
    select: { id: true, username: true, stardust: true },
  });

  if (!recipient) {
    throw new AppError(`No se encontró ningún usuario con el identificador "${targetQuery}"`, 404);
  }

  const customReason = reason && reason.trim().length > 0 ? reason.trim() : 'Regalo del Administrador 👑';

  const [updatedRecipient] = await prisma.$transaction([
    prisma.user.update({
      where: { id: recipient.id },
      data: { stardust: { increment: amount } },
    }),
    prisma.stardustTransaction.create({
      data: {
        userId: recipient.id,
        amount,
        reason: `👑 ${customReason} (por @${admin.username})`,
      },
    }),
  ]);

  await createNotification({
    userId: recipient.id,
    type: 'ADMIN_STARDUST_GRANT',
    title: '👑 ¡Has recibido un Regalo del Administrador!',
    message: `@${admin.username} te ha otorgado ⭐ ${amount.toLocaleString()} Stardust. Razón: "${customReason}"`,
    referenceId: adminUserId,
  }).catch(() => {});

  return {
    success: true,
    message: `¡Se han otorgado ⭐ ${amount.toLocaleString()} Stardust a @${recipient.username}!`,
    recipient: recipient.username,
    newRecipientBalance: updatedRecipient.stardust,
  };
};
