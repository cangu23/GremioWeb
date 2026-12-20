import AppError from '../../errors/AppError';
import prisma from '../../database/prisma';
import * as EventsRepository from './events.repository';
import * as UserRepository from '../users/user.repository';
import * as NotificationsService from '../notifications/notifications.service';
import { CreateEventPayload, UpdateEventPayload, hasAnyRole } from '@gremio-estelar/shared';
import { getEffectivePlan } from '../subscriptions/platform-subscriptions.service';
import { awardXpForAction } from '../gamification/gamification.service';
import { trackMissionProgress } from '../ecosystem/missions.service';

export const create = async (payload: CreateEventPayload, creatorId: string, creatorRole: string) => {
  // Solo VTubers, Maids, Admins, Moderadores y staff pueden crear eventos.
  // hasAnyRole parsea roles múltiples ("ADMIN,MODERATOR") y da god mode a ADMIN/OWNER/SYSADMIN,
  // igual que el menú rápido del Navbar (Nuevo Evento).
  const canCreateEvent = hasAnyRole(creatorRole, ['VTUBER', 'STREAMER', 'MAID', 'ADMIN', 'MODERATOR', 'STAFF', 'MOD', 'OWNER']);
  if (!canCreateEvent) {
    throw new AppError('Solo los VTubers y el equipo de la plataforma pueden crear eventos.', 403);
  }

  // Eventos VIP (STELLAR): "Acceso directo a Eventos VIP exclusivos" — solo
  // el staff o usuarios con plan STELLAR pueden crearlos.
  if (payload.isVip) {
    const creator = await UserRepository.findById(creatorId);
    const effectivePlan = getEffectivePlan(creator?.plan, creator?.role);
    if (effectivePlan !== 'STELLAR') {
      throw new AppError('Los eventos VIP son exclusivos del Plan Stellar Elite.', 403);
    }
  }

  const eventDate = new Date(payload.date);
  if (isNaN(eventDate.getTime())) {
    throw new AppError('Fecha del evento inválida.', 400);
  }

  const event = await EventsRepository.createEvent({
    title: payload.title,
    description: payload.description,
    date: eventDate,
    location: payload.location,
    maxAttendees: payload.maxAttendees,
    coverUrl: payload.coverUrl,
    isVip: payload.isVip || false,
    creatorId,
  });

  await awardXpForAction(creatorId, 'CREATE_EVENT', { dailyLimit: 2 }).catch(() => {});

  return { ...event, isAttending: false };
};

export const getAll = async (status?: string) => {
  return EventsRepository.findAllEvents(status);
};

export const getById = async (id: string, currentUserId?: string) => {
  const event = await EventsRepository.findEventById(id);
  if (!event) {
    throw new AppError('Evento no encontrado.', 404);
  }

  let isAttending = false;
  if (currentUserId) {
    const attendee = await EventsRepository.findAttendee(id, currentUserId);
    isAttending = !!attendee;
  }

  return { ...event, isAttending };
};

export const update = async (id: string, payload: UpdateEventPayload, userId: string) => {
  const event = await EventsRepository.findEventById(id);
  if (!event) {
    throw new AppError('Evento no encontrado.', 404);
  }
  if (event.creatorId !== userId) {
    throw new AppError('No tienes permiso para editar este evento.', 403);
  }

  const raw = payload as Record<string, unknown>;
  const updateData: Record<string, unknown> = {};
  for (const key of ['title', 'description', 'location', 'coverUrl', 'maxAttendees', 'status', 'isVip'] as const) {
    if (raw[key] !== undefined) updateData[key] = raw[key];
  }
  if (payload.date) {
    const eventDate = new Date(payload.date);
    if (isNaN(eventDate.getTime())) {
      throw new AppError('Fecha del evento inválida.', 400);
    }
    updateData.date = eventDate;
  }
  if (updateData.isVip === true) {
    const creator = await UserRepository.findById(userId);
    if (getEffectivePlan(creator?.plan, creator?.role) !== 'STELLAR') {
      throw new AppError('Solo miembros con Plan Stellar Elite pueden marcar eventos como VIP.', 403);
    }
  }

  return EventsRepository.updateEvent(id, updateData);
};

export const remove = async (id: string, userId: string) => {
  const event = await EventsRepository.findEventById(id);
  if (!event) {
    throw new AppError('Evento no encontrado.', 404);
  }
  if (event.creatorId !== userId) {
    throw new AppError('No tienes permiso para eliminar este evento.', 403);
  }

  await EventsRepository.deleteEvent(id);
  return { message: 'Evento eliminado correctamente.' };
};

export const attend = async (eventId: string, userId: string) => {
  const event = await EventsRepository.findEventById(eventId);
  if (!event) {
    throw new AppError('Evento no encontrado.', 404);
  }

  // Evento VIP: solo asistentes con plan STELLAR (o staff)
  if (event.isVip) {
    const user = await UserRepository.findById(userId);
    const effectivePlan = getEffectivePlan(user?.plan, user?.role);
    if (effectivePlan !== 'STELLAR') {
      throw new AppError('Este evento VIP es exclusivo del Plan Stellar Elite. Mejora tu plan en /premium.', 403);
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.eventAttendee.findUnique({
        where: { eventId_userId: { eventId, userId } },
      });
      if (existing) {
        throw new AppError('Ya estás inscrito en este evento.', 409);
      }

      if (event.maxAttendees) {
        const count = await tx.eventAttendee.count({ where: { eventId } });
        if (count >= event.maxAttendees) {
          throw new AppError('El evento ha alcanzado el límite de asistentes.', 400);
        }
      }

      await tx.eventAttendee.create({ data: { eventId, userId } });
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      throw new AppError('Ya estás inscrito en este evento.', 409);
    }
    throw err;
  }
  await awardXpForAction(userId, 'ATTEND_EVENT', {
    dedupeKey: `ATTEND_EVENT:${userId}:${eventId}`,
  }).catch(() => {});
  trackMissionProgress(userId, 'EVENT_JOIN').catch(() => {});

  // Send notification to event creator
  if (event.creatorId !== userId) {
    const attendee = await UserRepository.findById(userId);
    if (attendee) {
      await NotificationsService.notifyEventAttend(attendee.username, event.title, eventId, event.creatorId).catch(() => {});
    }
  }

  return { message: 'Te has inscrito al evento.', eventId };
};

export const unattend = async (eventId: string, userId: string) => {
  const existing = await EventsRepository.findAttendee(eventId, userId);
  if (!existing) {
    throw new AppError('No estás inscrito en este evento.', 404);
  }

  await EventsRepository.deleteAttendee(eventId, userId);
  return { message: 'Te has desinscrito del evento.', eventId };
};

export const getMyEvents = async (userId: string) => {
  return EventsRepository.findUserEvents(userId);
};
