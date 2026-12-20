import { NOTIFICATION_TYPES, hasAnyRole } from '@gremio-estelar/shared';
import * as NotificationsRepository from './notifications.repository';
import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';

export const getMyNotifications = async (userId: string, limit = 50, skip = 0) => {
  return NotificationsRepository.findNotificationsByUser(userId, limit, skip);
};

export const getUnreadCount = async (userId: string) => {
  return NotificationsRepository.countUnreadNotifications(userId);
};

export const markAsRead = async (notificationId: string, userId: string) => {
  const notif = await NotificationsRepository.findNotificationById(notificationId);
  if (!notif || notif.userId !== userId) {
    return null;
  }
  return NotificationsRepository.markAsRead(notificationId);
};

export const markAllAsRead = async (userId: string) => {
  return NotificationsRepository.markAllAsRead(userId);
};

export const deleteNotification = async (notificationId: string, userId: string) => {
  const notif = await NotificationsRepository.findNotificationById(notificationId);
  if (notif && notif.userId === userId && notif.referenceId?.startsWith('GIFT_PENDING:')) {
    throw new AppError(
      'Debes abrir y reclamar tu regalo de Polvo Estelar antes de eliminar esta notificación.',
      400
    );
  }
  return NotificationsRepository.deleteNotification(notificationId, userId);
};

export const deleteReadNotifications = async (userId: string) => {
  return NotificationsRepository.deleteReadNotifications(userId);
};

export const notifyFollow = async (followerUsername: string, followedUserId: string, followerId: string) => {
  return NotificationsRepository.createNotification({
    userId: followedUserId,
    type: NOTIFICATION_TYPES.FOLLOW,
    title: 'Nuevo seguidor',
    message: `@${followerUsername} ha comenzado a seguirte`,
    referenceId: followerId,
  });
};

export const notifyEventAttend = async (attendeeUsername: string, eventTitle: string, eventId: string, creatorId: string) => {
  return NotificationsRepository.createNotification({
    userId: creatorId,
    type: NOTIFICATION_TYPES.EVENT_ATTEND,
    title: 'Nuevo asistente',
    message: `@${attendeeUsername} se ha inscrito a tu evento "${eventTitle}"`,
    referenceId: eventId,
  });
};

export const notifyGuildJoined = async (memberUsername: string, guildName: string, guildId: string, leaderId: string) => {
  return NotificationsRepository.createNotification({
    userId: leaderId,
    type: NOTIFICATION_TYPES.GUILD_JOINED,
    title: 'Nuevo miembro en el gremio',
    message: `@${memberUsername} se ha unido a "${guildName}"`,
    referenceId: guildId,
  });
};

export const notifyGuildJoinRequest = async (applicantUsername: string, guildName: string, guildId: string, leaderId: string) => {
  return NotificationsRepository.createNotification({
    userId: leaderId,
    type: 'GUILD_JOIN_REQUEST',
    title: 'Solicitud de ingreso al gremio',
    message: `@${applicantUsername} solicitó unirse a tu gremio "${guildName}"`,
    referenceId: guildId,
  });
};

export const notifyGuildRequestApproved = async (guildName: string, guildId: string, userId: string) => {
  return NotificationsRepository.createNotification({
    userId,
    type: 'GUILD_REQUEST_APPROVED',
    title: '¡Solicitud aprobada!',
    message: `Tu solicitud para unirte al gremio "${guildName}" ha sido aceptada.`,
    referenceId: guildId,
  });
};

export const notifyGuildRequestRejected = async (guildName: string, userId: string) => {
  return NotificationsRepository.createNotification({
    userId,
    type: 'GUILD_REQUEST_REJECTED',
    title: 'Solicitud no aprobada',
    message: `Tu solicitud para unirte al gremio "${guildName}" no fue aceptada.`,
  });
};

export const notifyAchievement = async (achievementName: string, userId: string, achievementId: string) => {
  return NotificationsRepository.createNotification({
    userId,
    type: NOTIFICATION_TYPES.ACHIEVEMENT,
    title: '¡Logro desbloqueado!',
    message: `Has desbloqueado el logro "${achievementName}"`,
    referenceId: achievementId,
  });
};

export const notifyLevelUp = async (level: number, userId: string) => {
  return NotificationsRepository.createNotification({
    userId,
    type: NOTIFICATION_TYPES.LEVEL_UP,
    title: '¡Has subido de nivel!',
    message: `Has alcanzado el nivel ${level}. ¡Sigue así!`,
  });
};

export const notifyLike = async (likerUsername: string, postId: string, postOwnerId: string) => {
  return NotificationsRepository.createNotification({
    userId: postOwnerId,
    type: NOTIFICATION_TYPES.LIKE,
    title: 'Nuevo like',
    message: `@${likerUsername} le gusta tu publicación`,
    referenceId: postId,
  });
};

export const notifyComment = async (commenterUsername: string, postId: string, postOwnerId: string) => {
  return NotificationsRepository.createNotification({
    userId: postOwnerId,
    type: NOTIFICATION_TYPES.COMMENT,
    title: 'Nuevo comentario',
    message: `@${commenterUsername} comentó en tu publicación`,
    referenceId: postId,
  });
};

export const notifyGroupMessage = async (senderName: string, groupName: string, groupId: string, memberId: string) => {
  return NotificationsRepository.createNotification({
    userId: memberId,
    type: 'GROUP_DM',
    title: `Nuevo mensaje en ${groupName}`,
    message: `${senderName} ha enviado un mensaje al grupo`,
    referenceId: groupId,
  });
};

export const notifyReaction = async (reactorUsername: string, postId: string, postOwnerId: string, emoji: string) => {
  return NotificationsRepository.createNotification({
    userId: postOwnerId,
    type: 'REACTION',
    title: 'Nueva reacción',
    message: `@${reactorUsername} reaccionó ${emoji} a tu publicación`,
    referenceId: postId,
  });
};

export const notifyMention = async (mentionerUsername: string, postId: string, mentionedUserId: string) => {
  return NotificationsRepository.createNotification({
    userId: mentionedUserId,
    type: NOTIFICATION_TYPES.MENTION,
    title: 'Te mencionaron',
    message: `@${mentionerUsername} te mencionó en una publicación`,
    referenceId: postId,
  });
};

export const notifyNewVtuberRequest = async (requesterUsername: string, requesterDisplayName: string, requestId: string) => {
  // Find all admin users (supports multi-role strings like "ADMIN,VTUBER")
  const candidates = await prisma.user.findMany({
    where: {
      OR: [
        { role: { contains: 'ADMIN' } },
        { role: { contains: 'OWNER' } },
      ],
    },
    select: { id: true, role: true },
  });
  const admins = candidates.filter((u) => hasAnyRole(u.role, ['ADMIN', 'OWNER']));

  // Notify each admin
  const notifications = admins.map((admin) =>
    NotificationsRepository.createNotification({
      userId: admin.id,
      type: NOTIFICATION_TYPES.VTUBER_REQUEST,
      title: 'Nueva solicitud VTuber',
      message: `${requesterDisplayName} (@${requesterUsername}) quiere ser VTuber oficial. Revisa sus respuestas en el panel admin.`,
      referenceId: requestId,
    })
  );

  await Promise.all(notifications);
};

export const notifyNewStreamerRequest = async (requesterUsername: string, requesterDisplayName: string, requestId: string) => {
  // Find all admin users (supports multi-role strings like "ADMIN,VTUBER")
  const candidates = await prisma.user.findMany({
    where: {
      OR: [
        { role: { contains: 'ADMIN' } },
        { role: { contains: 'OWNER' } },
      ],
    },
    select: { id: true, role: true },
  });
  const admins = candidates.filter((u) => hasAnyRole(u.role, ['ADMIN', 'OWNER']));

  // Notify each admin
  const notifications = admins.map((admin) =>
    NotificationsRepository.createNotification({
      userId: admin.id,
      type: NOTIFICATION_TYPES.STREAMER_REQUEST,
      title: 'Nueva solicitud Streamer',
      message: `${requesterDisplayName} (@${requesterUsername}) quiere ser Streamer oficial. Revisa sus respuestas en el panel admin.`,
      referenceId: requestId,
    })
  );

  await Promise.all(notifications);
};

export const notifyDM = async (senderName: string, senderId: string, receiverId: string) => {
  const cleanName = senderName && senderName !== 'undefined' ? senderName : 'Un usuario';
  // Anti-spam: si ya existe una notificacion de DM sin leer de este usuario en los ultimos 10 min, no saturar la campana
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  const existingUnread = await prisma.notification.findFirst({
    where: {
      userId: receiverId,
      type: NOTIFICATION_TYPES.DM,
      referenceId: senderId,
      read: false,
      createdAt: { gte: tenMinutesAgo },
    },
  });
  if (existingUnread) {
    return existingUnread;
  }

  return NotificationsRepository.createNotification({
    userId: receiverId,
    type: NOTIFICATION_TYPES.DM,
    title: 'Nuevo mensaje directo',
    message: `${cleanName} te ha enviado un mensaje`,
    referenceId: senderId,
  });
};

export const notifyWarning = async (data: {
  userId: string;
  strike: number;
  reason: string;
  warnedByUsername: string;
  remainingWarnings: number;
  autoBanned?: boolean;
}) => {
  const title = data.autoBanned
    ? '🚫 Cuenta suspendida'
    : `⚠️ Advertencia #${data.strike}`;

  const message = data.autoBanned
    ? `Has recibido 3 advertencias y tu cuenta ha sido suspendida automáticamente. Motivo: ${data.reason}. Contacta a un administrador para más información.`
    : `Has recibido una advertencia del staff. Motivo: ${data.reason}. Te quedan ${data.remainingWarnings} advertencia(s) antes de suspensión automática. Moderador: @${data.warnedByUsername}.`;

  return NotificationsRepository.createNotification({
    userId: data.userId,
    type: NOTIFICATION_TYPES.WARNING,
    title,
    message,
  });
};

export const notifyPostDeleted = async (staffUsername: string, postId: string, authorId: string, moderationNote?: string) => {
  const message = moderationNote
    ? `Tu publicación fue eliminada por moderación. Moderador: @${staffUsername}. Motivo: ${moderationNote}`
    : `Tu publicación fue eliminada por violar las normas de la comunidad. Moderador: @${staffUsername}.`;

  return NotificationsRepository.createNotification({
    userId: authorId,
    type: NOTIFICATION_TYPES.POST_DELETED,
    title: 'Publicación eliminada',
    message,
    referenceId: postId,
  });
};

export const notifyCommentDeleted = async (staffUsername: string, commentId: string, authorId: string, moderationNote?: string) => {
  const message = moderationNote
    ? `Tu comentario fue eliminado por moderación. Moderador: @${staffUsername}. Motivo: ${moderationNote}`
    : `Tu comentario fue eliminado por violar las normas de la comunidad. Moderador: @${staffUsername}.`;

  return NotificationsRepository.createNotification({
    userId: authorId,
    type: NOTIFICATION_TYPES.COMMENT_DELETED,
    title: 'Comentario eliminado',
    message,
    referenceId: commentId,
  });
};
