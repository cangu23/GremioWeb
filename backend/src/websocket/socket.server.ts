import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import env, { isOriginAllowed } from '../config/env';
import prisma from '../database/prisma';
import * as NotificationsService from '../modules/notifications/notifications.service';
import { sanitizeMessage, isValidCuid, isValidImageUrl, createSocketRateLimiter } from '../utils/sanitize';
import { canModerateContent } from '@gremio-estelar/shared';
import { getEffectivePlan, planMeetsOrExceeds } from '../modules/subscriptions/platform-subscriptions.service';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  username?: string;
}

/**
 * Parse the reactions JSON stored on a DirectMessage (TEXT column, formato
 * JSON) into Record<emoji, userIds>. Tolerante con null y valores corruptos.
 */
function parseReactionsJson(raw: string | null | undefined): Record<string, string[]> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as Record<string, string[]> : {};
  } catch {
    return {};
  }
}

/**
 * Object wrapper for the Socket.IO server instance.
 * We use an object so that CommonJS consumers get a mutable reference
 * (exports.io = value copies the value; mutating a shared object works).
 */
export const ioContext: { instance: Server | null } = { instance: null };

// Presencia online CONTADA por número de sockets (no por Set de userIds): con
// varias pestañas abiertas del mismo usuario, cerrar una NO lo marca offline
// mientras otra siga conectada. Se emite offline solo cuando la última pestaña
// se desconecta.

// Online users per guild: guildId -> (userId -> socket count)
const guildOnlineUsers = new Map<string, Map<string, number>>();

// Online users globally: userId -> socket count
const globalOnlineUsers = new Map<string, number>();

function addOnlineUser(guildId: string, userId: string) {
  let users = guildOnlineUsers.get(guildId);
  if (!users) {
    users = new Map();
    guildOnlineUsers.set(guildId, users);
  }
  users.set(userId, (users.get(userId) || 0) + 1);
}

/** @returns true si el usuario salió del gremio por COMPLETO (ningún socket). */
function removeOnlineUser(guildId: string, userId: string): boolean {
  const users = guildOnlineUsers.get(guildId);
  if (!users) return false;
  const count = (users.get(userId) || 1) - 1;
  if (count <= 0) {
    users.delete(userId);
    if (users.size === 0) guildOnlineUsers.delete(guildId);
    return true;
  }
  users.set(userId, count);
  return false;
}

function broadcastOnline(guildId: string) {
  const users = guildOnlineUsers.get(guildId);
  const onlineIds = users ? Array.from(users.keys()) : [];
  ioContext.instance?.to(`guild:${guildId}`).emit('guild:online', { onlineIds });
}

function addGlobalUser(userId: string) {
  globalOnlineUsers.set(userId, (globalOnlineUsers.get(userId) || 0) + 1);
}

/** @returns true si el usuario quedó totalmente offline (última pestaña cerrada). */
function removeGlobalUser(userId: string): boolean {
  const count = (globalOnlineUsers.get(userId) || 1) - 1;
  if (count <= 0) {
    globalOnlineUsers.delete(userId);
    return true;
  }
  globalOnlineUsers.set(userId, count);
  return false;
}

export const createSocketServer = (httpServer: HttpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Socket CORS blocked: ${origin}`), false);
        }
      },
      credentials: true,
    },
  });

  // Rate limiter: max 10 messages per 5 seconds per user
  const messageLimiter = createSocketRateLimiter({ maxEvents: 10, windowMs: 5000 });
  // Rate limiter for reactions (more permissive: quick taps across emojis)
  const reactionLimiter = createSocketRateLimiter({ maxEvents: 20, windowMs: 5000 });
  // Rate limiter para recibos de lectura (eventos de bajo riesgo pero muy
  // frecuentes) y para indicadores de escritura. El cliente emite dm:typing por
  // tecla (throttleado a ~1/400ms en el chat), así que 30/10s da margen real
  // para teclistas rápidos sin abrir la puerta al spam.
  const readLimiter = createSocketRateLimiter({ maxEvents: 30, windowMs: 10_000 });
  const typingLimiter = createSocketRateLimiter({ maxEvents: 30, windowMs: 10_000 });

  // Authentication middleware
  io.use(async (socket: AuthenticatedSocket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }

    try {
      const decoded = jwt.verify(token as string, env.JWT_ACCESS_SECRET) as {
        userId?: string;
        username?: string;
        purpose?: string;
        client?: string;
      };
      if (!decoded.userId || decoded.purpose || decoded.client) {
        return next(new Error('Invalid token'));
      }
      socket.userId = decoded.userId;

      // Load the account from the DB: this enforces account status (suspended /
      // banned users cannot connect) and provides a fresh username fallback for
      // tokens issued before username was added to the payload.
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          username: true,
          status: true,
          displayName: true,
          vtuberProfile: { select: { displayName: true } },
        },
      });
      if (!user) {
        return next(new Error('Cuenta no encontrada'));
      }
      if (user.status !== 'ACTIVE') {
        return next(new Error('Cuenta suspendida o baneada'));
      }
      socket.username = user.username;
      // displayName real para los indicadores de escritura de gremios
      // (antes `socket.data.displayName` nunca se asignaba y llegaba null).
      socket.data.displayName = user.displayName || user.vtuberProfile?.displayName || null;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  // Store the instance for cross-module access
  ioContext.instance = io;

  io.on('connection', async (socket: AuthenticatedSocket) => {
    const userId = socket.userId!;
    const username = socket.username!;

    console.log(`[Socket] User connected: ${username} (${userId})`);

    // Join personal room for notifications & targeted events
    socket.join(`user:${userId}`);

    // Global presence tracking (conteo por socket: multi-pestaña seguro)
    addGlobalUser(userId);
    // Broadcast to everyone that this user came online
    socket.broadcast.emit('user:online', { userId, username });
    // Send the current online user list to the newly connected client
    socket.emit('user:online-list', { onlineIds: Array.from(globalOnlineUsers.keys()) });

    // Handle Direct Messages
    socket.on('dm:message', async (data: { receiverId: string; content: string }) => {
      if (!data || typeof data !== 'object') return;
      // Rate limiting
      if (!messageLimiter.allow(userId)) {
        socket.emit('dm:error', { message: 'Enviando mensajes muy rápido. Espera unos segundos.' });
        return;
      }
      // Validate receiver ID
      if (!data.receiverId || !isValidCuid(data.receiverId)) return;
      // Sanitize content
      const content = sanitizeMessage(data.content, 1000);
      if (!content) return;
      if (data.receiverId === userId) return; // Can't DM self

      try {
        const message = await prisma.directMessage.create({
          data: {
            content,
            senderId: userId,
            receiverId: data.receiverId,
          },
          include: {
            sender: {
              select: {
                id: true,
                username: true,
                avatarUrl: true,
                role: true,
                vtuberProfile: { select: { displayName: true, avatarUrl: true, isApproved: true, isVerified: true } },
                streamerProfile: { select: { displayName: true, avatarUrl: true, isApproved: true, isVerified: true } },
                purchases: {
                  where: { equipped: true },
                  include: { item: true },
                },
              },
            },
            receiver: {
              select: {
                id: true,
                username: true,
                avatarUrl: true,
                role: true,
                vtuberProfile: { select: { displayName: true, avatarUrl: true, isApproved: true, isVerified: true } },
                streamerProfile: { select: { displayName: true, avatarUrl: true, isApproved: true, isVerified: true } },
                purchases: {
                  where: { equipped: true },
                  include: { item: true },
                },
              },
            },
          },
        });

        const payload = {
          id: message.id,
          content: message.content,
          read: message.read,
          reactions: parseReactionsJson(message.reactions),
          createdAt: message.createdAt.toISOString(),
          senderId: message.senderId,
          receiverId: message.receiverId,
          sender: message.sender,
          receiver: message.receiver,
        };

        // Send to both users (sender gets confirmation, receiver gets new message)
        socket.emit('dm:message', payload);
        socket.to(`user:${data.receiverId}`).emit('dm:message', payload);

        // Send notification to receiver (fire & forget)
        const senderName = message.sender.vtuberProfile?.displayName || message.sender.username || username || 'Un usuario';
        NotificationsService.notifyDM(senderName, userId, data.receiverId).catch(() => {});
      } catch (err) {
        console.error('[Socket] Error sending DM:', err);
        socket.emit('dm:error', { message: 'Error al enviar mensaje' });
      }
    });

    // Handle typing indicators for DMs
    socket.on('dm:typing', (data: { receiverId: string; isTyping: boolean }) => {
      if (!data || typeof data !== 'object' || !data.receiverId) return;
      if (!typingLimiter.allow(userId)) return; // silencioso: evento efímero
      socket.to(`user:${data.receiverId}`).emit('dm:typing', {
        userId,
        username,
        isTyping: data.isTyping,
      });
    });

    // Handle reactions on DMs (emoji -> userIds, persisted on the message)
    socket.on('dm:reaction', async (data: { messageId: string; emoji: string }) => {
      if (!data || typeof data !== 'object') return;
      if (!reactionLimiter.allow(userId)) {
        socket.emit('chat:error', { message: 'Reaccionando muy rápido. Espera unos segundos.' });
        return;
      }
      if (!data.messageId || !isValidCuid(data.messageId)) return;
      const emoji = String(data.emoji || '').trim();
      if (!emoji || emoji.length > 16 || /[<>]/.test(emoji)) return;

      try {
        const reactor = await prisma.user.findUnique({
          where: { id: userId },
          select: { plan: true, role: true },
        });
        if (!planMeetsOrExceeds(getEffectivePlan(reactor?.plan, reactor?.role), 'NOVA')) {
          socket.emit('chat:error', { message: 'Las reacciones animadas son exclusivas de Nova Pro y Stellar Elite.' });
          return;
        }

        const message = await prisma.directMessage.findUnique({ where: { id: data.messageId } });
        if (!message) {
          socket.emit('chat:error', { message: 'Mensaje no encontrado' });
          return;
        }
        // Solo los participantes del DM pueden reaccionar
        if (message.senderId !== userId && message.receiverId !== userId) {
          socket.emit('chat:error', { message: 'No tienes permiso para reaccionar a este mensaje' });
          return;
        }

        const current = parseReactionsJson(message.reactions);
        const reactedUsers = current[emoji] || [];
        const hasReacted = reactedUsers.includes(userId);
        const updated: Record<string, string[]> = { ...current };
        if (hasReacted) {
          const remaining = reactedUsers.filter(id => id !== userId);
          if (remaining.length > 0) updated[emoji] = remaining;
          else delete updated[emoji];
        } else {
          updated[emoji] = [...reactedUsers, userId];
        }

        await prisma.directMessage.update({
          where: { id: data.messageId },
          data: { reactions: JSON.stringify(updated) },
        });

        // Broadcast to both participants (io.to incluye al propio socket)
        const payload = { messageId: data.messageId, reactions: updated };
        io.to(`user:${message.senderId}`).emit('dm:reaction', payload);
        io.to(`user:${message.receiverId}`).emit('dm:reaction', payload);
      } catch (err) {
        console.error('[Socket] Error reacting to DM:', err);
        socket.emit('chat:error', { message: 'Error al reaccionar al mensaje' });
      }
    });

    // Handle read receipts for DMs
    socket.on('dm:read', async (data: { messageIds: string[] }) => {
      if (!data || typeof data !== 'object' || !Array.isArray(data.messageIds) || !data.messageIds.length) return;
      if (!readLimiter.allow(userId)) return; // silencioso: se reintentará solo
      // Limita el tamaño del IN clause — un cliente abusivo podía mandar miles
      // de IDs en un solo evento y generar consultas gigantes a la BD.
      if (data.messageIds.length > 100) return;
      try {
        const updated = await prisma.directMessage.updateMany({
          where: {
            id: { in: data.messageIds },
            receiverId: userId,
            read: false,
          },
          data: { read: true },
        });

        // Notify each sender in real time so their "read" checkmarks update live
        if (updated.count > 0) {
          const readMessages = await prisma.directMessage.findMany({
            where: { id: { in: data.messageIds }, receiverId: userId, read: true },
            select: { id: true, senderId: true },
          });
          const bySender = new Map<string, string[]>();
          for (const m of readMessages) {
            const list = bySender.get(m.senderId) || [];
            list.push(m.id);
            bySender.set(m.senderId, list);
          }
          for (const [senderId, messageIds] of bySender) {
            socket.to(`user:${senderId}`).emit('dm:read-receipt', { messageIds });
          }
        }
      } catch (err) {
        console.error('[Socket] Error marking DMs as read:', err);
      }
    });

    // ===== GUILD CHANNEL MESSAGING =====

    // Track which guilds this socket has joined (for disconnect cleanup)
    if (!socket.data.guilds) socket.data.guilds = new Set<string>();

    // Join a guild's channels for real-time messaging (members only)
    socket.on('guild:join', async (data: { guildId: string }) => {
      if (!data || typeof data !== 'object' || !data.guildId || !isValidCuid(data.guildId)) return;
      try {
        // Verify membership & guild status before joining — otherwise non-members or
        // suspended guilds could still broadcast/read channel messages.
        const member = await prisma.guildMember.findUnique({
          where: { guildId_userId: { guildId: data.guildId, userId } },
          select: { id: true, guild: { select: { isSuspended: true } } },
        });
        if (!member) {
          socket.emit('guild:error', { message: 'No eres miembro de este gremio.' });
          return;
        }
        if (member.guild?.isSuspended) {
          socket.emit('guild:error', { message: 'Este gremio se encuentra suspendido.' });
          return;
        }
        const room = `guild:${data.guildId}`;
        socket.join(room);
        const joinedSet = socket.data.guilds as Set<string>;
        if (!joinedSet.has(data.guildId)) {
          joinedSet.add(data.guildId);
          addOnlineUser(data.guildId, userId);
        }
        broadcastOnline(data.guildId);
        console.log(`[Socket] ${username} joined guild room: ${room}`);
      } catch (err) {
        console.error('[Socket] Error joining guild room:', err);
      }
    });

    // Leave a guild's channels
    socket.on('guild:leave', (data: { guildId: string }) => {
      if (!data || typeof data !== 'object' || !data.guildId) return;
      const room = `guild:${data.guildId}`;
      socket.leave(room);
      const removed = (socket.data.guilds as Set<string>).delete(data.guildId);
      // Solo se propaga la baja si el usuario no tiene OTRA pestaña en el gremio
      if (removed && removeOnlineUser(data.guildId, userId)) broadcastOnline(data.guildId);
      console.log(`[Socket] ${username} left guild room: ${room}`);
    });

    // Handle guild typing events
    socket.on('guild:typing', (data: { guildId: string; channelId: string; isTyping: boolean }) => {
      if (!data || typeof data !== 'object' || !data.guildId || !isValidCuid(data.guildId)) return;
      if (!(socket.data.guilds as Set<string> | undefined)?.has(data.guildId)) return;
      if (!typingLimiter.allow(userId)) return; // silencioso: evento efímero
      socket.to(`guild:${data.guildId}`).emit('guild:typing', {
        userId,
        username,
        displayName: socket.data.displayName ?? null,
        channelId: data.channelId,
        isTyping: data.isTyping,
      });
    });

    // Send a message to a guild channel
    socket.on('guild:message', async (data: { guildId: string; channelId: string; content?: string; imageUrl?: string }) => {
      if (!data || typeof data !== 'object') return;
      // Rate limiting
      if (!messageLimiter.allow(userId)) {
        socket.emit('guild:error', { message: 'Enviando mensajes muy rápido. Espera unos segundos.' });
        return;
      }
      // Validate IDs
      if (!isValidCuid(data.guildId) || !isValidCuid(data.channelId)) return;
      // Validate optional imageUrl
      let cleanImageUrl: string | undefined;
      if (data.imageUrl !== undefined && data.imageUrl !== null && String(data.imageUrl).trim() !== '') {
        const candidate = String(data.imageUrl).trim();
        if (!isValidImageUrl(candidate)) {
          socket.emit('guild:error', { message: 'URL de imagen inválida.' });
          return;
        }
        cleanImageUrl = candidate;
      }
      // Sanitize content
      const content = data.content ? sanitizeMessage(data.content, 2000) : null;
      if (!content && !cleanImageUrl) return;

      try {
        // Verify membership & guild status
        const member = await prisma.guildMember.findUnique({
          where: { guildId_userId: { guildId: data.guildId, userId } },
          include: { guild: { select: { isSuspended: true } } },
        });
        if (!member) {
          socket.emit('guild:error', { message: 'No eres miembro de este gremio.' });
          return;
        }
        if (member.guild?.isSuspended) {
          socket.emit('guild:error', { message: 'Este gremio se encuentra suspendido.' });
          return;
        }

        // Verify the channel actually belongs to this guild
        const channel = await prisma.guildChannel.findUnique({
          where: { id: data.channelId },
          select: { guildId: true },
        });
        if (!channel || channel.guildId !== data.guildId) {
          socket.emit('guild:error', { message: 'Canal inválido.' });
          return;
        }

        const message = await prisma.guildChannelMessage.create({
          data: {
            channelId: data.channelId,
            guildId: data.guildId,
            userId,
            content: content || '',
            imageUrl: cleanImageUrl,
          },
          include: {
            user: {
              select: {
                id: true,
                username: true,
                avatarUrl: true,
                role: true,
                vtuberProfile: { select: { displayName: true, avatarUrl: true, isVerified: true, isApproved: true } },
                streamerProfile: { select: { displayName: true, avatarUrl: true, isVerified: true, isApproved: true } },
                purchases: {
                  where: { equipped: true },
                  include: { item: true },
                },
              },
            },
          },
        });

        // Broadcast to all members in the guild room
        io.to(`guild:${data.guildId}`).emit('guild:message', {
          id: message.id,
          channelId: message.channelId,
          guildId: message.guildId,
          content: message.content,
          imageUrl: message.imageUrl,
          createdAt: message.createdAt.toISOString(),
          user: message.user,
        });
      } catch (err) {
        console.error('[Socket] Error sending guild message:', err);
        socket.emit('guild:error', { message: 'Error al enviar mensaje.' });
      }
    });

    // Handle guild message deletion
    socket.on('guild:delete-message', async (data: { messageId: string; guildId: string; channelId: string }) => {
      if (!data || typeof data !== 'object' || !data.messageId || !isValidCuid(data.messageId)) return;
      try {
        const message = await prisma.guildChannelMessage.findUnique({ where: { id: data.messageId } });
        if (!message) {
          socket.emit('chat:error', { message: 'Mensaje no encontrado' });
          return;
        }

        const adminUser = await prisma.user.findUnique({ where: { id: userId } });
        const isAdmin = canModerateContent(adminUser?.role);

        if (message.userId !== userId && !isAdmin) {
          socket.emit('chat:error', { message: 'No tienes permiso para eliminar este mensaje' });
          return;
        }

        await prisma.guildChannelMessage.delete({ where: { id: data.messageId } });

        // Nombre unificado con el del camino REST (channels.service) y con el
        // que escucha la página de gremios: `guild:message:deleted`.
        io.to(`guild:${message.guildId}`).emit('guild:message:deleted', {
          messageId: message.id,
          channelId: message.channelId,
        });
      } catch (err) {
        console.error('[Socket] Error deleting guild message:', err);
        socket.emit('chat:error', { message: 'Error al eliminar mensaje' });
      }
    });

    // Handle DM deletion (owned or admin)
    socket.on('dm:delete-message', async (data: { messageId: string }) => {
      if (!data || typeof data !== 'object' || !data.messageId || !isValidCuid(data.messageId)) return;
      try {
        const message = await prisma.directMessage.findUnique({ where: { id: data.messageId } });
        if (!message) {
          socket.emit('chat:error', { message: 'Mensaje no encontrado' });
          return;
        }
        
        const adminUser = await prisma.user.findUnique({ where: { id: userId } });
        const isAdmin = canModerateContent(adminUser?.role);
        
        // Allow if user is sender/receiver OR admin
        if (message.senderId !== userId && message.receiverId !== userId && !isAdmin) {
          socket.emit('chat:error', { message: 'No tienes permiso para eliminar este mensaje' });
          return;
        }

        await prisma.directMessage.delete({ where: { id: data.messageId } });
        
        // Notify both users that the message was deleted
        io.to(`user:${message.senderId}`).emit('dm:message-deleted', { messageId: data.messageId });
        io.to(`user:${message.receiverId}`).emit('dm:message-deleted', { messageId: data.messageId });
      } catch (err) {
        console.error('[Socket] Error deleting DM:', err);
        socket.emit('chat:error', { message: 'Error al eliminar mensaje' });
      }
    });

    socket.on('disconnect', () => {
      // Remove from global presence tracking (solo cuando cierra la ÚLTIMA pestaña)
      if (removeGlobalUser(userId)) {
        socket.broadcast.emit('user:offline', { userId });
      }

      // Remove user from all guilds they were in
      const guilds = socket.data.guilds as Set<string> | undefined;
      if (guilds) {
        guilds.forEach(guildId => {
          if (removeOnlineUser(guildId, userId)) broadcastOnline(guildId);
        });
        guilds.clear();
      }
      console.log(`[Socket] User disconnected: ${username} (${userId})`);
    });
  });

  return io;
};
