import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../database';
import { ioContext } from '../../websocket/socket.server';
import { trackMissionProgress } from '../ecosystem/missions.service';
import AppError from '../../errors/AppError';
import { hasAnyRole } from '@gremio-estelar/shared';

export const feedPet = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const feederId = (req as any).user?.id;
    if (!feederId) {
      res.status(401).json({ status: 'error', message: 'No autenticado.' });
      return;
    }

    const { targetUserId } = req.body;
    const petOwnerId = targetUserId || feederId;

    const [feederRaw, petOwnerRaw] = await Promise.all([
      prisma.user.findUnique({ where: { id: feederId } }),
      prisma.user.findUnique({ where: { id: petOwnerId } }),
    ]);

    const feeder: any = feederRaw;
    const petOwner: any = petOwnerRaw;

    if (!feeder) {
      res.status(404).json({ status: 'error', message: 'Usuario no encontrado.' });
      return;
    }

    if (!petOwner || !petOwner.profilePet) {
      res.status(400).json({ status: 'error', message: 'Este usuario no tiene una mascota equipada.' });
      return;
    }

    // Atomic Stardust debit + pet XP/hunger update inside a single transaction
    const FEED_COST = 20;
    const isAdmin = hasAnyRole(feeder.role, ['ADMIN']);
    const { updatedOwner, newLevel, leveledUp } = await prisma.$transaction(async (tx) => {
      if (!isAdmin) {
        const debited = await tx.user.updateMany({
          where: { id: feederId, stardust: { gte: FEED_COST } },
          data: { stardust: { decrement: FEED_COST } },
        });
        if (debited.count === 0) {
          throw new AppError(`No tienes suficiente Stardust. Necesitas ⭐ ${FEED_COST}.`, 400);
        }
        await tx.stardustTransaction.create({
          data: {
            userId: feederId,
            amount: -FEED_COST,
            reason: `Alimentar mascota de @${petOwner.username}`,
          },
        });
      }

      const freshOwner: any = await tx.user.findUnique({ where: { id: petOwnerId } });
      const currentHunger = freshOwner?.petHunger ?? 80;
      const currentExp = freshOwner?.petExp ?? 0;
      const currentLevel = freshOwner?.petLevel ?? 1;

      const computedHunger = Math.min(100, currentHunger + 25);
      const computedExp = currentExp + 20;
      const computedLevel = Math.floor(computedExp / 100) + 1;

      const saved: any = await tx.user.update({
        where: { id: petOwnerId },
        data: {
          petHunger: computedHunger,
          petExp: computedExp,
          petLevel: computedLevel,
          lastFedAt: new Date(),
        },
      });
      return {
        updatedOwner: saved,
        newLevel: computedLevel,
        leveledUp: computedLevel > currentLevel,
      };
    });

    // Track PET_FEED mission
    trackMissionProgress(feederId, 'PET_FEED').catch(() => {});

    // Notify pet owner if fed by another user
    if (feederId !== petOwnerId) {
      await prisma.notification.create({
        data: {
          userId: petOwnerId,
          type: 'pet_fed',
          title: '🍖 ¡Tu mascota fue alimentada!',
          message: `@${feeder.username} alimentó a tu mascota "${petOwner.petName || 'Mascota'}" (+20 XP ✨)`,
          referenceId: feederId,
        },
      }).catch(() => {});
    }

    // Real-time Socket.IO emission
    ioContext.instance?.to(`user:${petOwnerId}`).emit('pet:updated', {
      petName: updatedOwner.petName,
      petLevel: updatedOwner.petLevel,
      petExp: updatedOwner.petExp,
      petHunger: updatedOwner.petHunger,
      lastFedAt: updatedOwner.lastFedAt,
      leveledUp,
      fedBy: feeder.username,
    });

    res.json({
      status: 'ok',
      message: leveledUp
        ? `¡Felicidades! La mascota "${updatedOwner.petName || 'Mascota'}" subió al Nivel ${newLevel}! 🎉✨`
        : `¡Mascota alimentada con éxito! (+20 XP 🍖)`,
      pet: {
        petName: updatedOwner.petName,
        petImage1: updatedOwner.profilePet,
        petImage2: updatedOwner.petImage2,
        petLevel: updatedOwner.petLevel,
        petExp: updatedOwner.petExp,
        petHunger: updatedOwner.petHunger,
        lastFedAt: updatedOwner.lastFedAt,
      },
      leveledUp,
    });
  } catch (err) {
    next(err);
  }
};
