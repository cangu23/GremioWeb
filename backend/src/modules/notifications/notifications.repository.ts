import prisma from '../../database/prisma';
import { emitNotification } from './emit-notification';

export const findNotificationsByUser = (userId: string, limit = 50, skip = 0) =>
  prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    skip,
  });

export const countUnreadNotifications = (userId: string) =>
  prisma.notification.count({
    where: { userId, read: false },
  });

export const findNotificationById = (id: string) =>
  prisma.notification.findUnique({ where: { id } });

export const createNotification = async (data: {
  userId: string;
  type: string;
  title: string;
  message: string;
  referenceId?: string;
}) => {
  const notification = await prisma.notification.create({ data });

  // Emit real-time notification via Socket.IO to the user's personal room
  emitNotification(notification);

  return notification;
};

export const markAsRead = (id: string) =>
  prisma.notification.update({
    where: { id },
    data: { read: true },
  });

export const markAllAsRead = (userId: string) =>
  prisma.notification.updateMany({
    where: { userId, read: false },
    data: { read: true },
  });

export const deleteNotification = (id: string, userId: string) =>
  prisma.notification.deleteMany({
    where: { id, userId },
  });

export const deleteReadNotifications = (userId: string) =>
  prisma.notification.deleteMany({
    where: {
      userId,
      read: true,
      OR: [
        { referenceId: null },
        { NOT: { referenceId: { startsWith: 'GIFT_PENDING:' } } },
      ],
    },
  });
