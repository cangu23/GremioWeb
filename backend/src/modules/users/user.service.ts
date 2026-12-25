import AppError from '../../errors/AppError';
import * as UserRepository from './user.repository';
import { notifyBotSync } from '../bot-bridge/bot-bridge.service';
import prisma from '../../database/prisma';
import {
  UpdateUserPayload,
  PublicUser,
  UserProfile,
  canUseProfileMusic,
  isSpotifyUrl,
  isProfileAudioUrl,
  attachVerified,
  isVerifiedEffective,
  isStaffRole,
  parseUserRoles,
  canUseBannerImage,
  canUseAvatarGif,
  canUseBannerGif,
  canUseProfileParticles,
  canChangeDisplayName,
  canUseProfileBg,
  getRequiredPlanForProfileBg,
  isAnimatedImageUrl,
  PROFILE_BG_DEFAULT,
  NEW_USER_THRESHOLD_DAYS,
} from '@gremio-estelar/shared';
import * as DailyRewardsService from '../daily-rewards/daily-rewards.service';
import { sanitizeString } from '../../middleware/sanitize';
import { trackMissionProgress } from '../ecosystem/missions.service';
import { validatePendingReferralOnInscription } from '../referrals/referral.service';
import { getMyPlatformPlan, getEffectivePlan, planMeetsOrExceeds } from '../subscriptions/platform-subscriptions.service';
import { invalidateUserAuthCache } from '../auth/authenticate';

// Plan efectivo (rol VIP puede tener plan gratis pero ser tratado como premium)
const getEffectivePlanFromUser = (user: { plan?: string | null; role?: string | null }): string =>
  getEffectivePlan(user.plan || 'FREE', user.role || 'USER');

const planCheckCache = new Map<string, number>();
const PLAN_CHECK_TTL_MS = 5 * 60 * 1000; // 5 minutes

export const getMe = async (userId: string): Promise<UserProfile & { dailyRewardClaimed?: any }> => {
  // Automatically check subscription expiration (cached for 5 minutes)
  const lastCheck = planCheckCache.get(userId) || 0;
  if (Date.now() - lastCheck > PLAN_CHECK_TTL_MS) {
    planCheckCache.set(userId, Date.now());
    getMyPlatformPlan(userId).catch(() => {});
  }

  let userProfile = await UserRepository.getUserProfileById(userId);
  if (!userProfile) {
    throw new AppError('User not found', 404);
  }

  // Automatic daily reward streak claim on login / first load of the day
  let dailyRewardClaimed: any = null;
  try {
    const status = await DailyRewardsService.getStatus(userId);
    if (status.canClaim) {
      dailyRewardClaimed = await DailyRewardsService.claim(userId);
      const refreshed = await UserRepository.getUserProfileById(userId);
      if (refreshed) userProfile = refreshed;
    }
  } catch {
    // Non-blocking
  }
  
  const { password, resetPasswordToken, resetPasswordExpires, ...safeProfile } = userProfile as typeof userProfile & {
    resetPasswordToken?: unknown;
    resetPasswordExpires?: unknown;
  };

  // Insignia azul efectiva: la compra de verificación se refleja en isVerified
  // (y en el perfil VTuber si existe) para que el frontend la pinte.
  const profile = attachVerified(safeProfile as unknown as Record<string, unknown>);
  if (isVerifiedEffective(userProfile as any) && (profile as any).vtuberProfile) {
    (profile as any).vtuberProfile.isVerified = true;
  }
  if (isVerifiedEffective(userProfile as any) && (profile as any).streamerProfile) {
    (profile as any).streamerProfile.isVerified = true;
  }

  return {
    ...profile,
    ...(dailyRewardClaimed ? { dailyRewardClaimed } : {}),
  } as unknown as UserProfile;
};

export const updateMe = async (userId: string, payload: UpdateUserPayload): Promise<UserProfile> => {
  if (payload.bio) payload.bio = sanitizeString(payload.bio);
  if (payload.displayName) payload.displayName = sanitizeString(payload.displayName);
  if ((payload as any).note) (payload as any).note = sanitizeString((payload as any).note);

  const me = await UserRepository.findById(userId);
  if (!me) {
    throw new AppError('Usuario no encontrado', 404);
  }
  const effective = getEffectivePlan(me.plan, me.role);

  // Avatar animado (GIF) — exclusivo ASTRO+
  if (payload.avatarUrl !== undefined && payload.avatarUrl) {
    const isKeepAvatar = me.avatarUrl === payload.avatarUrl;
    if (!isKeepAvatar && isAnimatedImageUrl(payload.avatarUrl) && !canUseAvatarGif(me.plan, me.role)) {
      throw new AppError('Los avatares animados (GIF) son exclusivos de miembros Premium (Plan Astro o superior).', 403);
    }
  }

  // Profile music: Spotify link OR uploaded short audio (Premium ASTRO+/NOVA/STELLAR, Creators & Staff).
  // Unchanged legacy values are always kept so users can save the rest of their profile.
  if (payload.profileMusic !== undefined && payload.profileMusic) {
    const value = payload.profileMusic;
    const isAllowedFormat = isSpotifyUrl(value) || isProfileAudioUrl(value);
    const isKeep = me.profileMusic === value;
    if (!isAllowedFormat && !isKeep) {
      throw new AppError('Solo se permiten enlaces de Spotify o audios cortos subidos en Gremio Estelar (MP3/OGG/WAV/M4A).', 400);
    }
    if (!isKeep && !canUseProfileMusic(me.plan, me.role)) {
      throw new AppError('El audio personalizado en el perfil es exclusivo de planes Premium (Astro o superior), Creadores y Staff.', 403);
    }
  }

  // Banner de imagen y Banner GIF (ASTRO+/creadores para imagen, NOVA+ para GIF)
  if (payload.bannerUrl !== undefined && payload.bannerUrl) {
    const currentCreatorBanner = me.vtuberProfile?.bannerUrl || (me as any).streamerProfile?.bannerUrl || null;
    const isKeep = me.bannerUrl === payload.bannerUrl || currentCreatorBanner === payload.bannerUrl;
    if (!isKeep) {
      if (!canUseBannerImage(me.plan, me.role)) {
        throw new AppError('Las imágenes de banner son exclusivas de miembros con Plan Astro o superior y Creadores. Como usuario Explorer (Gratis) puedes elegir un color sólido para tu banner.', 403);
      }
      if (isAnimatedImageUrl(payload.bannerUrl) && !canUseBannerGif(me.plan, me.role)) {
        throw new AppError('Los banners animados (GIF) son exclusivos de los Planes Nova Pro y Stellar Elite.', 403);
      }
    }
  }

  // Fondo de tarjeta VIP (presets validados por tier: NOVA vs STELLAR)
  if (payload.profileBg !== undefined) {
    const bgVal = payload.profileBg?.trim() || null;
    const isDefault = !bgVal || bgVal === PROFILE_BG_DEFAULT;
    const isKeep = me.profileBg === bgVal;
    if (!isDefault && !isKeep) {
      const requiredTier = getRequiredPlanForProfileBg(bgVal);
      if (!requiredTier) {
        throw new AppError('El fondo de tarjeta seleccionado no es válido.', 400);
      }
      if (!canUseProfileBg(me.plan, me.role, bgVal)) {
        const msg = requiredTier === 'STELLAR'
          ? 'Este fondo de tarjeta es exclusivo de Stellar Elite.'
          : 'Los fondos de tarjeta son exclusivos de Nova Pro y Stellar Elite.';
        throw new AppError(msg, 403);
      }
    } else if (!planMeetsOrExceeds(effective, 'NOVA') && isDefault && bgVal === PROFILE_BG_DEFAULT) {
      delete (payload as Record<string, unknown>).profileBg;
    }
  }

  // Partículas cósmicas — exclusivo STELLAR
  if (payload.profileParticles !== undefined && payload.profileParticles && payload.profileParticles !== 'OFF') {
    const isKeep = me.profileParticles === payload.profileParticles;
    if (!isKeep && !canUseProfileParticles(me.plan, me.role)) {
      throw new AppError('Las partículas cósmicas son exclusivas de Stellar Elite.', 403);
    }
  }

  // Tema de perfil — exclusivo ASTRO+
  if (payload.profileTheme !== undefined && payload.profileTheme) {
    const isKeep = me.profileTheme === payload.profileTheme;
    if (!isKeep && !planMeetsOrExceeds(effective, 'ASTRO')) {
      throw new AppError('Los temas de perfil son exclusivos de miembros Premium (Plan Astro o superior).', 403);
    }
  }

  // Marco de plan — si es FREE efectivo, no equipar 'PLAN'
  if (payload.profileFrame === 'PLAN' && effective === 'FREE') {
    delete (payload as Record<string, unknown>).profileFrame;
  }

  if (payload.displayedRole) {
    const userRoles = parseUserRoles(me.role);
    const allowedRoles = new Set(userRoles);
    if (me.vtuberProfile?.isApproved) allowedRoles.add('VTUBER');
    if ((me as any).streamerProfile?.isApproved) allowedRoles.add('STREAMER');
    const requested = payload.displayedRole.toUpperCase();
    if (!allowedRoles.has(requested)) {
      delete (payload as Record<string, unknown>).displayedRole;
    }
  }

  const isPremiumOrStaff = canChangeDisplayName(me.plan, me.role);

  // ── Restricción de cambio de nombre para miembros gratuitos ──
  // Si el usuario es FREE y ya tiene su nombre establecido (ya completó su inscripción inicial),
  // no se le permite cambiar su displayName ni su username. Solo miembros Premium (ASTRO+) o Staff pueden hacerlo.
  if (!isPremiumOrStaff) {
    if (payload.username && me.username && payload.username.trim().toLowerCase() !== me.username.trim().toLowerCase()) {
      throw new AppError('El cambio de nombre de usuario es un beneficio exclusivo de miembros Premium (Plan Astro o superior).', 403);
    }
    if (payload.displayName && me.displayName && payload.displayName.trim().toLowerCase() !== me.displayName.trim().toLowerCase()) {
      throw new AppError('El cambio de nombre en el Gremio es exclusivo de miembros Premium (Plan Astro o superior).', 403);
    }
  }

  if (payload.username) {
    const existingUser = await UserRepository.findByUsername(payload.username);
    if (existingUser && existingUser.id !== userId) {
      throw new AppError('Username is already taken', 409);
    }
  }

  const updatedProfile = await UserRepository.updateUserProfile(userId, payload);
  if (updatedProfile) {
    invalidateUserAuthCache(userId);

    // Si el usuario no tenía displayName y ahora sí lo tiene (completó su inscripción),
    // validar cualquier referencia pendiente que estuviese asociada a él.
    if (!me?.displayName && payload.displayName) {
      validatePendingReferralOnInscription(userId).catch((valErr) => {
        console.error('Error validando referido en inscripción:', valErr);
      });
    }
  }
  if (!updatedProfile) {
    throw new AppError('Failed to update user profile', 500);
  }

  trackMissionProgress(userId, 'NOTE_UPDATE').catch(() => {});

  const touchedCreatorFields =
    payload.twitchUrl !== undefined ||
    payload.youtubeUrl !== undefined ||
    payload.kickUrl !== undefined ||
    payload.themeColor !== undefined ||
    payload.displayName !== undefined;
  if (touchedCreatorFields) {
    notifyBotSync('creator_updated', userId);
  }

  const { password, ...safeProfile } = updatedProfile;
  return safeProfile as UserProfile;
};

export const getUsersByRole = async (role: string) => {
  return UserRepository.findByRole(role);
};

export const searchUsersForMention = async (query: string) => {
  if (!query || query.length < 2) {
    return UserRepository.searchByUsernameForMention('');
  }
  return UserRepository.searchByUsernameForMention(query);
};

export const searchUsers = async (query: string) => {
  // If no query or too short, return all VTubers (for directory browsing)
  if (!query || query.length < 2) {
    return UserRepository.searchByUsername('');
  }
  return UserRepository.searchByUsername(query);
};

export const updateNote = async (
  userId: string,
  note: string | null,
  durationHours?: number | null,
  noteColor?: string | null
) => {
  const trimmed = note?.trim() || null;
  const color = noteColor?.trim() || null;
  if (trimmed && trimmed.length > 100) {
    throw new AppError('La nota no puede tener más de 100 caracteres', 400);
  }

  let noteExpiresAt: Date | null = null;
  if (trimmed) {
    // If durationHours === 0, explicit no-expiry. Otherwise default to 24h or specified hours.
    if (durationHours === 0) {
      noteExpiresAt = null;
    } else {
      const hours = durationHours && durationHours > 0 ? durationHours : 24;
      noteExpiresAt = new Date(Date.now() + hours * 3600 * 1000);
    }
  }

  const updated = await UserRepository.updateUser(userId, {
    note: trimmed,
    noteColor: trimmed ? color : null,
    noteUpdatedAt: trimmed ? new Date() : null,
    noteExpiresAt,
  });
  return {
    note: updated.note,
    noteColor: updated.noteColor,
    noteUpdatedAt: updated.noteUpdatedAt,
    noteExpiresAt: updated.noteExpiresAt,
  };
};

/**
 * Borrado duro de una cuenta dentro de una transacción. Varias FKs hacia User
 * no tienen onDelete: Cascade (VTuberProfile, Event.creator, Guild.creator,
 * Warning.warner, RoleCode, VtuberRequest.reviewedBy, Report.moderator,
 * Sticker.addedBy), así que se limpian manualmente y la DB se encarga del resto
 * vía cascade (posts, likes, follows, DMs, donaciones, suscripciones, etc.).
 * Compartido entre el panel admin (DELETE /admin/users/:id) y el borrado
 * propio del usuario (DELETE /users/me).
 */
export const hardDeleteUser = async (id: string) => {
  await prisma.$transaction(async (tx) => {
    // FKs opcionales → se ponen a null
    await tx.vtuberRequest.updateMany({ where: { reviewedById: id }, data: { reviewedById: null } });
    await tx.report.updateMany({ where: { moderatorId: id }, data: { moderatorId: null } });
    await tx.roleCode.updateMany({ where: { usedById: id }, data: { usedById: null } });

    // Contenido creado / moderado por el usuario → se elimina (sus hijos cascadean)
    await tx.warning.deleteMany({ where: { warnedById: id } });
    await tx.roleCode.deleteMany({ where: { generatedById: id } });
    await tx.sticker.deleteMany({ where: { addedById: id } });
    await tx.guild.deleteMany({ where: { creatorId: id } }); // members/channels/joinRequests cascadean
    await tx.event.deleteMany({ where: { creatorId: id } }); // attendees cascadean
    await tx.vTuberProfile.deleteMany({ where: { userId: id } });
    await tx.streamerProfile.deleteMany({ where: { userId: id } });

    await tx.user.delete({ where: { id } });
  }, { timeout: 15000 });
};

/**
 * El propio usuario elimina su cuenta desde Ajustes. Los miembros del staff
 * no pueden auto-eliminarse (deben contactar a otro administrador).
 */
export const deleteMyAccount = async (userId: string) => {
  const me = await UserRepository.findById(userId);
  if (!me) throw new AppError('Usuario no encontrado', 404);

  if (isStaffRole(me.role)) {
    throw new AppError('No puedes eliminar tu cuenta siendo miembro del staff. Contacta a otro administrador.', 400);
  }

  await hardDeleteUser(userId);

  return { message: 'Tu cuenta ha sido eliminada permanentemente. ¡Hasta pronto!' };
};

export const getPublicUser = async (userId: string): Promise<PublicUser> => {
  const userProfile = await UserRepository.getUserProfileById(userId);
  if (!userProfile) {
    throw new AppError('User not found', 404);
  }

  const verified = isVerifiedEffective(userProfile as any);
  const rawVtuber = userProfile.vtuberProfile;
  const rawStreamer = userProfile.streamerProfile;
  const vtuberProfile = rawVtuber && rawVtuber.isApproved && !rawVtuber.isHidden
    ? ({ ...rawVtuber, isVerified: verified || !!rawVtuber.isVerified } as unknown as PublicUser['vtuberProfile'])
    : null;
  const streamerProfile = rawStreamer && rawStreamer.isApproved && !rawStreamer.isHidden
    ? ({ ...rawStreamer, isVerified: verified || !!rawStreamer.isVerified } as unknown as PublicUser['streamerProfile'])
    : null;

  return {
    id: userProfile.id,
    username: userProfile.username,
    role: userProfile.role as unknown as PublicUser['role'],
    displayName: userProfile.displayName,
    avatarUrl: userProfile.avatarUrl,
    bio: userProfile.bio,
    isVerified: verified,
    vtuberProfile,
    streamerProfile,
  };
};

export const getNewestUsers = async (limit = 10) => {
  const safeLimit = Math.max(1, Math.min(limit, 30));
  const since = new Date(Date.now() - NEW_USER_THRESHOLD_DAYS * 24 * 60 * 60 * 1000);
  return UserRepository.findNewestUsers(safeLimit, since);
};