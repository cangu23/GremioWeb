import crypto from 'crypto';
import AppError from '../../errors/AppError';
import prisma from '../../database/prisma';
import { VERIFICATION_DURATION_DAYS, PLAN_RANK } from '@gremio-estelar/shared';
import { validateCreatorCode, recordCreatorPurchase } from '../creators/creator-codes.service';
import {
  getOrCreateActiveSeason,
  isLegacyClaimedArray,
  parseClaimedLevels,
  serializeClaimedLevels,
} from '../ecosystem/seasons.service';

interface KofiShopItem {
  direct_link_code?: string;
  variation_name?: string;
  quantity?: number;
}

interface KofiWebhookPayload {
  verification_token?: string;
  message_id?: string;
  timestamp?: string;
  type?: string;
  is_public?: boolean;
  from_name?: string;
  message?: string;
  amount?: string | number;
  url?: string;
  email?: string;
  currency?: string;
  is_subscription_payment?: boolean;
  is_first_subscription_payment?: boolean;
  kofi_transaction_id?: string;
  shop_items?: KofiShopItem[] | null;
  tier_name?: string | null;
  shipping?: unknown;
}

type KofiAction =
  | { type: 'PLAN_SUSCRIPTION'; planKey: 'ASTRO' | 'NOVA' | 'STELLAR'; bonusStardust: number }
  | { type: 'VERIFICATION' }
  | { type: 'SEASON_PASS' | 'SEASON_PASS_BOOST'; levelsToBoost: number; bonusStardust: number }
  | { type: 'DONATION' };

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseKofiPayload(rawInput: unknown): KofiWebhookPayload {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new AppError('Payload de Ko-fi inválido', 400);
  }

  const maybeForm = rawInput as Record<string, unknown>;
  if (typeof maybeForm.data === 'string') {
    try {
      const parsed = JSON.parse(maybeForm.data);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('not an object');
      }
      return parsed as KofiWebhookPayload;
    } catch {
      throw new AppError('Payload de Ko-fi inválido', 400);
    }
  }

  if (maybeForm.data && typeof maybeForm.data === 'object') {
    return maybeForm.data as KofiWebhookPayload;
  }

  return rawInput as KofiWebhookPayload;
}

function verifyKofiToken(providedToken: unknown): void {
  const expected = process.env.KOFI_VERIFICATION_TOKEN?.trim();
  if (!expected) {
    throw new AppError('KOFI_VERIFICATION_TOKEN no configurado', 503);
  }

  if (typeof providedToken !== 'string' || !providedToken.trim()) {
    throw new AppError('Token de verificación de Ko-fi inválido', 401);
  }

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(providedToken.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    throw new AppError('Token de verificación de Ko-fi inválido', 401);
  }
}

function extractMentionedUsername(message?: string): string | null {
  if (!message) return null;
  const match = message.match(/(?:^|[\s,(])@([a-zA-Z0-9_.-]{2,32})/);
  return match ? match[1] : null;
}

function extractCreatorCode(message?: string): string | null {
  if (!message) return null;
  const match = message.match(/(?:c[oó]digo|code)\s*[:=]\s*([a-zA-Z0-9_-]{2,32})/i);
  return match ? match[1].trim() : null;
}

function classifyKofiAction(payload: KofiWebhookPayload, amount: number): KofiAction | null {
  const kofiType = (payload.type || '').trim();

  if (kofiType === 'Subscription') {
    const tier = normalizeText(payload.tier_name || '');
    if (tier.includes('stellar') && amount >= 12.5) {
      return { type: 'PLAN_SUSCRIPTION', planKey: 'STELLAR', bonusStardust: 5000 };
    }
    if (tier.includes('nova') && amount >= 5.5) {
      return { type: 'PLAN_SUSCRIPTION', planKey: 'NOVA', bonusStardust: 1500 };
    }
    if (tier.includes('astro') && amount >= 2.5) {
      return { type: 'PLAN_SUSCRIPTION', planKey: 'ASTRO', bonusStardust: 500 };
    }
    if ((tier.includes('verificacion') || tier.includes('verification')) && amount >= 1.4) {
      return { type: 'VERIFICATION' };
    }
    return null;
  }

  if (kofiType === 'Shop Order') {
    const passBoostCode = (process.env.KOFI_PASS_BOOST_ITEM_CODE || 'e0f58ffcb4').trim().toLowerCase();
    const passCode = (process.env.KOFI_PASS_ITEM_CODE || 'd093f7edbf').trim().toLowerCase();
    const codes = Array.isArray(payload.shop_items)
      ? payload.shop_items
          .map((item) => (item?.direct_link_code || '').trim().toLowerCase())
          .filter(Boolean)
      : [];

    if (codes.includes(passBoostCode) && amount >= 7.5) {
      return { type: 'SEASON_PASS_BOOST', levelsToBoost: 10, bonusStardust: 2500 };
    }
    if (codes.includes(passCode) && amount >= 3.5) {
      return { type: 'SEASON_PASS', levelsToBoost: 0, bonusStardust: 1000 };
    }
    return null;
  }

  if (kofiType === 'Donation') {
    return { type: 'DONATION' };
  }

  return null;
}

export async function handleKofiWebhook(rawInput: unknown) {
  const payload = parseKofiPayload(rawInput);
  verifyKofiToken(payload.verification_token);

  const kofiTxId = typeof payload.kofi_transaction_id === 'string' ? payload.kofi_transaction_id.trim() : '';
  if (!kofiTxId) {
    throw new AppError('Falta kofi_transaction_id en el webhook de Ko-fi', 400);
  }

  const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : '';
  if (currency !== 'USD') {
    throw new AppError('Solo se aceptan pagos en USD', 400);
  }

  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('Monto de Ko-fi inválido', 400);
  }

  const completedKey = `KOFI_COMPLETED:${kofiTxId}`;
  const already = await prisma.systemLog.findFirst({ where: { message: completedKey } });
  if (already) {
    return { received: true, alreadyProcessed: true };
  }

  const message = typeof payload.message === 'string' ? payload.message : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const mentionedHandle = extractMentionedUsername(message);

  let user: { id: string; username: string | null; email: string } | null = null;
  if (mentionedHandle) {
    user = await prisma.user.findFirst({
      where: { username: { equals: mentionedHandle, mode: 'insensitive' } },
      select: { id: true, username: true, email: true },
    });
  }
  if (!user && email) {
    user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, username: true, email: true },
    });
  }

  if (!user) {
    await prisma.systemLog.create({
      data: {
        level: 'WARN',
        message: `KOFI_UNMATCHED:${kofiTxId}`,
        context: JSON.stringify({
          kofiType: payload.type || null,
          tierName: payload.tier_name || null,
          amount,
          currency,
          email: email || null,
          mentionedHandle: mentionedHandle || null,
          shopItems: payload.shop_items || null,
        }),
      },
    });
    return { received: true, matched: false, reason: 'USER_NOT_FOUND' };
  }

  const action = classifyKofiAction(payload, amount);
  if (!action) {
    await prisma.systemLog.create({
      data: {
        level: 'WARN',
        message: `KOFI_UNRECOGNIZED:${kofiTxId}`,
        context: JSON.stringify({
          userId: user.id,
          kofiType: payload.type || null,
          tierName: payload.tier_name || null,
          amount,
          currency,
          shopItems: payload.shop_items || null,
        }),
      },
    });
    return { received: true, ignored: true };
  }

  const creatorCode = extractCreatorCode(message);
  let creatorCodeBonusValid = false;
  if (creatorCode && action.type !== 'DONATION') {
    const codeCheck = await validateCreatorCode(creatorCode, user.id).catch(() => null);
    creatorCodeBonusValid = Boolean(codeCheck && codeCheck.valid);
  }

  if (action.type === 'SEASON_PASS' || action.type === 'SEASON_PASS_BOOST') {
    await getOrCreateActiveSeason().catch(() => null);
  }

  const txResult = await prisma.$transaction(async (tx) => {
    // shortcut: SystemLog.message no es @unique; suficiente porque Ko-fi reintenta de forma secuencial, migrar a tabla con unique si crece concurrencia
    const dup = await tx.systemLog.findFirst({ where: { message: completedKey } });
    if (dup) {
      return { received: true, alreadyProcessed: true, skipped: true };
    }

    await tx.systemLog.create({
      data: {
        level: 'INFO',
        message: completedKey,
        context: JSON.stringify({
          userId: user!.id,
          type: action.type,
          planKey: action.type === 'PLAN_SUSCRIPTION' ? action.planKey : null,
          amount,
          kofiType: payload.type,
          creatorCode: creatorCode || null,
        }),
      },
    });

    if (action.type === 'PLAN_SUSCRIPTION') {
      const existingSub = await tx.platformSubscription.findUnique({
        where: { userId: user!.id },
      });
      const now = new Date();
      const hasActiveSub = Boolean(existingSub && existingSub.status === 'ACTIVE' && existingSub.currentPeriodEnd > now);
      if (hasActiveSub && (PLAN_RANK[existingSub!.plan] ?? 0) > (PLAN_RANK[action.planKey] ?? 0)) {
        return { received: true, skipped: true, reason: 'HIGHER_PLAN_ACTIVE' };
      }

      const baseDate = hasActiveSub ? existingSub!.currentPeriodEnd : now;
      const periodEnd = new Date(baseDate);
      periodEnd.setDate(periodEnd.getDate() + 30);

      await tx.platformSubscription.upsert({
        where: { userId: user!.id },
        update: { plan: action.planKey, status: 'ACTIVE', currentPeriodEnd: periodEnd, cancelledAt: null },
        create: { userId: user!.id, plan: action.planKey, status: 'ACTIVE', currentPeriodEnd: periodEnd },
      });

      const verifiedUntil = action.planKey === 'STELLAR' ? new Date(periodEnd.getTime()) : undefined;
      let bonusStardust = action.bonusStardust;
      if (creatorCodeBonusValid) {
        bonusStardust += Math.round(bonusStardust * 0.1);
      }

      await tx.user.update({
        where: { id: user!.id },
        data: {
          plan: action.planKey,
          ...(verifiedUntil ? { verifiedUntil } : {}),
          stardust: { increment: bonusStardust },
        },
      });

      await tx.stardustTransaction.create({
        data: {
          userId: user!.id,
          amount: bonusStardust,
          reason: `Bono por activar Plan ${action.planKey}${creatorCodeBonusValid ? ` (Código: ${creatorCode} +10%)` : ''} vía Ko-fi (${amount} USD)`,
        },
      });

      return { received: true, type: action.type, planKey: action.planKey, bonusStardust, userId: user!.id };
    }

    if (action.type === 'VERIFICATION') {
      const now = new Date();
      const existingVerified = await tx.user.findUnique({
        where: { id: user!.id },
        select: { verifiedUntil: true },
      });
      const base =
        existingVerified?.verifiedUntil && new Date(existingVerified.verifiedUntil) > now
          ? new Date(existingVerified.verifiedUntil)
          : now;
      const verifiedUntil = new Date(base);
      verifiedUntil.setDate(verifiedUntil.getDate() + VERIFICATION_DURATION_DAYS);

      await tx.user.update({
        where: { id: user!.id },
        data: { verifiedUntil },
      });

      return { received: true, type: action.type, verifiedUntil, userId: user!.id };
    }

    if (action.type === 'SEASON_PASS' || action.type === 'SEASON_PASS_BOOST') {
      const activeSeason = await tx.season.findFirst({ where: { active: true }, orderBy: { number: 'desc' } });
      if (!activeSeason) {
        throw new AppError('No hay una temporada activa en este momento', 400);
      }

      const existingPass = await tx.userSeasonPass.findUnique({
        where: { userId_seasonId: { userId: user!.id, seasonId: activeSeason.id } },
      });

      if (existingPass) {
        const nextLevel = Math.min(50, existingPass.level + action.levelsToBoost);
        const shouldMigrateLegacy =
          !existingPass.isPremium && isLegacyClaimedArray(existingPass.claimedLevels);
        const migratedClaimed = shouldMigrateLegacy
          ? serializeClaimedLevels(parseClaimedLevels(existingPass.claimedLevels, false, 0))
          : undefined;

        await tx.userSeasonPass.update({
          where: { id: existingPass.id },
          data: {
            isPremium: true,
            level: nextLevel,
            ...(migratedClaimed !== undefined ? { claimedLevels: migratedClaimed } : {}),
          },
        });
      } else {
        await tx.userSeasonPass.create({
          data: {
            userId: user!.id,
            seasonId: activeSeason.id,
            level: Math.min(50, 1 + action.levelsToBoost),
            isPremium: true,
            claimedLevels: serializeClaimedLevels({ free: [], premium: [], openedChests: [] }),
          },
        });
      }

      let bonusStardust = action.bonusStardust;
      if (creatorCodeBonusValid) {
        bonusStardust += Math.round(bonusStardust * 0.1);
      }

      await tx.user.update({
        where: { id: user!.id },
        data: { stardust: { increment: bonusStardust } },
      });

      await tx.stardustTransaction.create({
        data: {
          userId: user!.id,
          amount: bonusStardust,
          reason: `Bono por activar ${action.type === 'SEASON_PASS_BOOST' ? 'Pase de Temporada + Impulso 10 Niveles' : 'Pase Estelar de Temporada'}${creatorCodeBonusValid ? ` (Código ${creatorCode} +10%)` : ''} vía Ko-fi`,
        },
      });

      return { received: true, type: action.type, seasonName: activeSeason.name, bonusStardust, userId: user!.id };
    }

    const stardustReward = Math.round(amount * 10);
    await tx.user.update({
      where: { id: user!.id },
      data: { stardust: { increment: stardustReward } },
    });

    await tx.stardustTransaction.create({
      data: {
        userId: user!.id,
        amount: stardustReward,
        reason: `Recompensa por Donación vía Ko-fi ($${amount} USD)`,
      },
    });

    return { received: true, type: 'DONATION', stardustReward, userId: user!.id };
  });

  if (creatorCode && !('skipped' in txResult && txResult.skipped) && action.type !== 'DONATION') {
    recordCreatorPurchase({
      code: creatorCode,
      totalAmount: amount,
      buyerId: user.id,
      orderId: `KOFI_${kofiTxId}`,
      itemType: action.type,
    }).catch((err) => console.error('[CreatorCode Error] Fallo al acreditar comisión Ko-fi:', err));
  }

  return txResult;
}
