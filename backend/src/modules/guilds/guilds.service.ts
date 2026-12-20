import AppError from '../../errors/AppError';
import prisma from '../../database/prisma';
import * as GuildsRepository from './guilds.repository';
import * as UserRepository from '../users/user.repository';
import * as NotificationsService from '../notifications/notifications.service';
import { CreateGuildPayload, hasAnyRole, canModerateContent } from '@gremio-estelar/shared';
import { awardXpForAction } from '../gamification/gamification.service';
import { trackMissionProgress } from '../ecosystem/missions.service';

export const create = async (payload: CreateGuildPayload, creatorId: string, creatorRole: string) => {
  // Solo VTubers, Maids, Moderadores, Admins y staff pueden crear gremios.
  // hasAnyRole parsea roles múltiples ("ADMIN,MODERATOR") y da god mode a ADMIN/OWNER/SYSADMIN,
  // igual que el chequeo del frontend en /guilds/create.
  const canCreateGuild = hasAnyRole(creatorRole, ['VTUBER', 'STREAMER', 'MAID', 'ADMIN', 'MODERATOR', 'STAFF', 'MOD', 'OWNER']);
  if (!canCreateGuild) {
    throw new AppError('Solo los VTubers y el equipo de la plataforma pueden crear gremios.', 403);
  }

  // Check by name using findMany since findGuildById searches by id, not name
  const guilds = await GuildsRepository.findAllGuilds();
  const nameTaken = guilds.find(g => g.name.toLowerCase() === payload.name.toLowerCase());
  if (nameTaken) {
    throw new AppError('Ya existe un gremio con este nombre.', 409);
  }

  const guild = await GuildsRepository.createGuild({
    name: payload.name,
    description: payload.description,
    logoUrl: payload.logoUrl,
    coverUrl: payload.coverUrl,
    tags: payload.tags,
    creatorId,
  });

  // Auto-add creator as LEADER
  await GuildsRepository.addMember(guild.id, creatorId, 'LEADER');
  await awardXpForAction(creatorId, 'CREATE_GUILD', { dailyLimit: 1 }).catch(() => {});
  await trackMissionProgress(creatorId, 'EVENT_JOIN').catch(() => {});

  return { ...guild, isMember: true, myRole: 'LEADER' };
};

export const getAll = async (currentUserId?: string) => {
  const guilds = await GuildsRepository.findAllGuilds();

  if (currentUserId) {
    const myMemberships = await GuildsRepository.findGuildsByUser(currentUserId);
    const myGuildIds = new Map(myMemberships.map(m => [m.guildId, m.role]));

    return guilds.map(g => ({
      ...g,
      isMember: myGuildIds.has(g.id),
      myRole: myGuildIds.get(g.id) || null,
    }));
  }

  return guilds.map(g => ({ ...g, isMember: false, myRole: null }));
};

export const getById = async (id: string, currentUserId?: string) => {
  const guild = await GuildsRepository.findGuildById(id);
  if (!guild) {
    throw new AppError('Gremio no encontrado.', 404);
  }

  let isMember = false;
  let myRole: string | null = null;
  let viewerRole: string | null = null;

  if (currentUserId) {
    const member = await GuildsRepository.findMember(id, currentUserId);
    if (member) {
      isMember = true;
      myRole = member.role;
    }
    if ((guild as any).isSuspended) {
      const viewer = await UserRepository.findById(currentUserId);
      viewerRole = viewer?.role ?? null;
    }
  }

  if ((guild as any).isSuspended && !canModerateContent(viewerRole)) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  return { ...guild, isMember, myRole };
};

export const update = async (id: string, payload: Partial<CreateGuildPayload>, userId: string) => {
  const guild = await GuildsRepository.findGuildById(id);
  if (!guild) {
    throw new AppError('Gremio no encontrado.', 404);
  }
  if ((guild as any).isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  const member = await GuildsRepository.findMember(id, userId);
  if (!member || (member.role !== 'LEADER' && member.role !== 'OFFICER')) {
    throw new AppError('No tienes permiso para editar este gremio.', 403);
  }

  const raw = payload as Record<string, unknown>;
  const safeData: Record<string, unknown> = {};
  if (raw.name !== undefined) safeData.name = raw.name;
  if (raw.description !== undefined) safeData.description = raw.description;
  if (raw.logoUrl !== undefined) safeData.logoUrl = raw.logoUrl;
  if (raw.coverUrl !== undefined) safeData.coverUrl = raw.coverUrl;
  if (raw.tags !== undefined) safeData.tags = raw.tags;

  return GuildsRepository.updateGuild(id, safeData);
};

export const remove = async (id: string, userId: string) => {
  const guild = await GuildsRepository.findGuildById(id);
  if (!guild) {
    throw new AppError('Gremio no encontrado.', 404);
  }
  if ((guild as any).isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  const member = await GuildsRepository.findMember(id, userId);
  if (!member || member.role !== 'LEADER') {
    throw new AppError('Solo el líder puede eliminar el gremio.', 403);
  }

  await GuildsRepository.deleteGuild(id);
  return { message: 'Gremio eliminado correctamente.' };
};

export const join = async (guildId: string, userId: string) => {
  const guild = await GuildsRepository.findGuildById(guildId);
  if (!guild) {
    throw new AppError('Gremio no encontrado.', 404);
  }
  if ((guild as any).isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  const existing = await GuildsRepository.findMember(guildId, userId);
  if (existing) {
    return { message: 'Ya eres miembro de este gremio.', guildId, isAlreadyMember: true };
  }

  await GuildsRepository.addMember(guildId, userId);
  await awardXpForAction(userId, 'JOIN_GUILD', {
    dedupeKey: `JOIN_GUILD:${userId}:${guildId}`,
  }).catch(() => {});
  await trackMissionProgress(userId, 'EVENT_JOIN').catch(() => {});

  // Send notification to guild leader
  const member = await UserRepository.findById(userId);
  if (member && guild.creatorId !== userId) {
    await NotificationsService.notifyGuildJoined(member.username, guild.name, guildId, guild.creatorId).catch(() => {});
  }

  return { message: 'Te has unido al gremio.', guildId };
};

export const leave = async (guildId: string, userId: string) => {
  const member = await GuildsRepository.findMember(guildId, userId);
  if (!member) {
    throw new AppError('No eres miembro de este gremio.', 404);
  }

  if (member.role === 'LEADER') {
    throw new AppError('El líder no puede abandonar el gremio. Transfiere el liderazgo primero.', 400);
  }

  await GuildsRepository.removeMember(guildId, userId);
  return { message: 'Has abandonado el gremio.', guildId };
};

export const kickMember = async (guildId: string, targetUserId: string, requesterId: string) => {
  const requester = await GuildsRepository.findMember(guildId, requesterId);
  if (!requester || (requester.role !== 'LEADER' && requester.role !== 'OFFICER')) {
    throw new AppError('No tienes permiso para expulsar miembros.', 403);
  }

  const target = await GuildsRepository.findMember(guildId, targetUserId);
  if (!target) {
    throw new AppError('El usuario no es miembro de este gremio.', 404);
  }

  if (target.role === 'LEADER') {
    throw new AppError('No puedes expulsar al líder.', 400);
  }

  await GuildsRepository.removeMember(guildId, targetUserId);
  return { message: 'Miembro expulsado del gremio.' };
};

export const changeMemberRole = async (guildId: string, targetUserId: string, newRole: string, requesterId: string) => {
  const requester = await GuildsRepository.findMember(guildId, requesterId);
  if (!requester || requester.role !== 'LEADER') {
    throw new AppError('Solo el líder puede cambiar roles.', 403);
  }

  const target = await GuildsRepository.findMember(guildId, targetUserId);
  if (!target) {
    throw new AppError('El usuario no es miembro de este gremio.', 404);
  }

  if (target.role === 'LEADER') {
    throw new AppError('No puedes cambiar el rol del líder.', 400);
  }

  if (newRole !== 'OFFICER' && newRole !== 'MEMBER') {
    throw new AppError('Rol inválido. Los roles permitidos son OFFICER y MEMBER.', 400);
  }

  const updated = await GuildsRepository.updateMemberRole(guildId, targetUserId, newRole);

  return { message: `Rol actualizado a ${newRole}.`, member: updated };
};

export const transferLeadership = async (guildId: string, targetUserId: string, requesterId: string) => {
  if (targetUserId === requesterId) {
    throw new AppError('No puedes transferirte el liderazgo a ti mismo.', 400);
  }

  const requester = await GuildsRepository.findMember(guildId, requesterId);
  if (!requester || requester.role !== 'LEADER') {
    throw new AppError('Solo el líder puede transferir el liderazgo.', 403);
  }

  const target = await GuildsRepository.findMember(guildId, targetUserId);
  if (!target) {
    throw new AppError('El usuario no es miembro de este gremio.', 404);
  }

  // Swap roles & creator atomically so a mid-failure never leaves 2 or 0 leaders
  await prisma.$transaction([
    prisma.guildMember.update({
      where: { guildId_userId: { guildId, userId: targetUserId } },
      data: { role: 'LEADER' },
    }),
    prisma.guildMember.update({
      where: { guildId_userId: { guildId, userId: requesterId } },
      data: { role: 'OFFICER' },
    }),
    prisma.guild.update({
      where: { id: guildId },
      data: { creatorId: targetUserId },
    }),
  ]);

  return {
    message: 'Liderazgo transferido correctamente.',
    newLeaderId: targetUserId,
  };
};

export const getMyGuilds = async (userId: string) => {
  return GuildsRepository.findGuildsByUser(userId);
};

export const getPendingRequests = async (guildId: string, userId: string) => {
  const member = await GuildsRepository.findMember(guildId, userId);
  if (!member || (member.role !== 'LEADER' && member.role !== 'OFFICER')) {
    throw new AppError('No tienes permiso para ver las solicitudes de ingreso.', 403);
  }
  return GuildsRepository.findPendingJoinRequests(guildId);
};

export const requestJoin = async (guildId: string, userId: string, message?: string) => {
  const guild = await GuildsRepository.findGuildById(guildId);
  if (!guild) {
    throw new AppError('Gremio no encontrado.', 404);
  }
  if ((guild as any).isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  const existingMember = await GuildsRepository.findMember(guildId, userId);
  if (existingMember) {
    return { message: 'Ya eres miembro de este gremio.', guildId, isAlreadyMember: true };
  }

  const existingRequest = await GuildsRepository.findJoinRequestByUser(guildId, userId);
  if (existingRequest && existingRequest.status === 'PENDING') {
    throw new AppError('Ya tienes una solicitud pendiente para este gremio.', 400);
  }

  const request = existingRequest
    ? await prisma.guildJoinRequest.update({
        where: { id: existingRequest.id },
        data: { status: 'PENDING', message: message || null },
      })
    : await GuildsRepository.createJoinRequest(guildId, userId, message);

  // Notify leader
  const user = await UserRepository.findById(userId);
  if (user && guild.creatorId !== userId) {
    await NotificationsService.notifyGuildJoinRequest(user.username, guild.name, guildId, guild.creatorId).catch(() => {});
  }

  return { message: 'Solicitud enviada correctamente. El administrador del gremio la revisará pronto.', request };
};

export const approveRequest = async (guildId: string, requestId: string, requesterId: string) => {
  const requester = await GuildsRepository.findMember(guildId, requesterId);
  if (!requester || (requester.role !== 'LEADER' && requester.role !== 'OFFICER')) {
    throw new AppError('No tienes permiso para aceptar miembros.', 403);
  }

  const joinReq = await GuildsRepository.findJoinRequestById(requestId);
  if (!joinReq || joinReq.guildId !== guildId) {
    throw new AppError('Solicitud no encontrada.', 404);
  }
  if ((joinReq.guild as any)?.isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  if (joinReq.status !== 'PENDING') {
    throw new AppError('Esta solicitud ya fue procesada.', 400);
  }

  // Update status to APPROVED
  await GuildsRepository.updateJoinRequestStatus(requestId, 'APPROVED');

  // Add user to guild members if not already
  const isAlreadyMember = await GuildsRepository.findMember(guildId, joinReq.userId);
  if (!isAlreadyMember) {
    await GuildsRepository.addMember(guildId, joinReq.userId, 'MEMBER');
  }

  // Notify user
  await NotificationsService.notifyGuildRequestApproved(joinReq.guild.name, guildId, joinReq.userId).catch(() => {});

  return { message: `Solicitud aprobada. @${joinReq.user.username} ahora es miembro del gremio.` };
};

export const rejectRequest = async (guildId: string, requestId: string, requesterId: string) => {
  const requester = await GuildsRepository.findMember(guildId, requesterId);
  if (!requester || (requester.role !== 'LEADER' && requester.role !== 'OFFICER')) {
    throw new AppError('No tienes permiso para rechazar solicitudes.', 403);
  }

  const joinReq = await GuildsRepository.findJoinRequestById(requestId);
  if (!joinReq || joinReq.guildId !== guildId) {
    throw new AppError('Solicitud no encontrada.', 404);
  }
  if ((joinReq.guild as any)?.isSuspended) {
    throw new AppError('Este gremio se encuentra suspendido.', 403);
  }

  if (joinReq.status !== 'PENDING') {
    throw new AppError('Esta solicitud ya fue procesada.', 400);
  }

  // Update status to REJECTED
  await GuildsRepository.updateJoinRequestStatus(requestId, 'REJECTED');

  // Notify user
  await NotificationsService.notifyGuildRequestRejected(joinReq.guild.name, joinReq.userId).catch(() => {});

  return { message: 'Solicitud rechazada.' };
};
