import { calculateStreak } from '../roulette/roulette.service';
import AppError from '../../errors/AppError';
import {
  attachVerified,
  isVerifiedEffective,
  hasExactRole,
  canUseBannerImage,
  canUseBannerGif,
  canUseAvatarGif,
  canUseProfileBg,
  canUseProfileParticles,
  planMeetsOrExceeds,
  getEffectivePlan,
  isAnimatedImageUrl,
} from '@gremio-estelar/shared';
import * as SocialRepository from './social.repository';
import * as UserRepository from '../users/user.repository';
import * as NotificationsService from '../notifications/notifications.service';
import * as ProfileStatsService from '../users/profile-stats.service';

export const follow = async (followerId: string, followingId: string) => {
  if (followerId === followingId) {
    throw new AppError('No puedes seguirte a ti mismo.', 400);
  }

  const userToFollow = await UserRepository.findById(followingId);
  if (!userToFollow) {
    throw new AppError('Usuario no encontrado.', 404);
  }

  const existingFollow = await SocialRepository.isFollowing(followerId, followingId);
  if (existingFollow) {
    throw new AppError('Ya sigues a este usuario.', 409);
  }

  const follower = await UserRepository.findById(followerId);
  await SocialRepository.followUser(followerId, followingId);
  trackMissionProgress(followerId, 'USER_FOLLOW').catch(() => {});

  // Send notification
  if (follower) {
    await NotificationsService.notifyFollow(follower.username, followingId, followerId).catch(() => {});
  }

  return {
    message: `Ahora sigues a @${userToFollow.username}`,
    followingId,
  };
};

export const unfollow = async (followerId: string, followingId: string) => {
  const existingFollow = await SocialRepository.isFollowing(followerId, followingId);
  if (!existingFollow) {
    throw new AppError('No sigues a este usuario.', 404);
  }

  await SocialRepository.unfollowUser(followerId, followingId);

  return {
    message: 'Has dejado de seguir a este usuario.',
    followingId,
  };
};

import { trackMissionProgress } from '../ecosystem/missions.service';

const sanitizeCreatorProfile = <T extends Record<string, any>>(
  creator: T | null | undefined,
  plan: string,
  role: string,
  verified: boolean
): T | null => {
  if (!creator || !creator.isApproved || creator.isHidden) return null;
  const canBanner = canUseBannerImage(plan, role);
  const canBannerGif = canUseBannerGif(plan, role);
  const canAvatarGif = canUseAvatarGif(plan, role);
  const rawBanner = creator.bannerUrl || null;
  const bannerUrl =
    rawBanner && canBanner && (!isAnimatedImageUrl(rawBanner) || canBannerGif)
      ? rawBanner
      : null;
  const rawAvatar = creator.avatarUrl || null;
  const avatarUrl =
    rawAvatar && (!isAnimatedImageUrl(rawAvatar) || canAvatarGif)
      ? rawAvatar
      : null;
  return {
    ...creator,
    bannerUrl,
    avatarUrl,
    isVerified: verified || !!creator.isVerified,
  };
};

export const getSocialProfile = async (userIdOrUsername: string, currentUserId?: string) => {
  // Resolve by ID first, then fall back to username — mention links use
  // @username, so /profile/:id must accept both (e.g. /profile/miNombre).
  const resolved =
    (await UserRepository.findById(userIdOrUsername)) ||
    (await UserRepository.findByUsername(userIdOrUsername)) ||
    // Mentions may be typed with different casing than the stored username
    // (the @autocomplete matches case-insensitively), so try a loose match.
    (await UserRepository.findByUsernameInsensitive(userIdOrUsername));
  if (!resolved) {
    throw new AppError('Usuario no encontrado.', 404);
  }
  const userId = resolved.id;

  const userProfile = await UserRepository.getUserProfileById(userId);
  if (!userProfile) {
    throw new AppError('Usuario no encontrado.', 404);
  }

  const plan = userProfile.plan || 'FREE';
  const role = userProfile.role || 'USER';
  const verified = isVerifiedEffective(userProfile as any);
  const activeVtuber = sanitizeCreatorProfile(userProfile.vtuberProfile as any, plan, role, verified);
  const activeStreamer = sanitizeCreatorProfile((userProfile as any).streamerProfile, plan, role, verified);

  if (currentUserId && currentUserId !== userId) {
    ProfileStatsService.recordProfileView(userId, currentUserId).catch(() => {});
    if (hasExactRole(role, ['VTUBER', 'STREAMER']) || !!activeVtuber || !!activeStreamer) {
      trackMissionProgress(currentUserId, 'VTUBER_VISIT').catch(() => {});
    }
  }

  const [followersCount, followingCount, streakInfo] = await Promise.all([
    SocialRepository.getFollowersCount(userId),
    SocialRepository.getFollowingCount(userId),
    calculateStreak(userId).catch(() => ({ currentStreak: 0, bestStreak: 0 })),
  ]);

  let isFollowedByMe = false;
  if (currentUserId && currentUserId !== userId) {
    const follow = await SocialRepository.isFollowing(currentUserId, userId);
    isFollowedByMe = !!follow;
  }

  const {
    password,
    email,
    resetPasswordToken,
    resetPasswordExpires,
    provider,
    stardust,
    status,
    ...safeProfile
  } = userProfile as typeof userProfile & {
    resetPasswordToken?: unknown;
    resetPasswordExpires?: unknown;
  };

  // Sanitiza cosméticos dependientes de plan/rol al exponer el perfil público
  // (no borra nada en DB; si el usuario recupera el plan, vuelven a mostrarse).
  const canBanner = canUseBannerImage(plan, role);
  const canBannerGif = canUseBannerGif(plan, role);
  const canAvatarGif = canUseAvatarGif(plan, role);
  const sanitizedBannerUrl =
    safeProfile.bannerUrl && canBanner && (!isAnimatedImageUrl(safeProfile.bannerUrl) || canBannerGif)
      ? safeProfile.bannerUrl
      : null;
  const sanitizedAvatarUrl =
    safeProfile.avatarUrl && (!isAnimatedImageUrl(safeProfile.avatarUrl) || canAvatarGif)
      ? safeProfile.avatarUrl
      : null;
  const sanitizedProfileBg =
    safeProfile.profileBg && canUseProfileBg(plan, role, safeProfile.profileBg)
      ? safeProfile.profileBg
      : null;
  const sanitizedProfileParticles = canUseProfileParticles(plan, role)
    ? safeProfile.profileParticles
    : null;
  const sanitizedProfileTheme = planMeetsOrExceeds(plan, role, 'ASTRO')
    ? safeProfile.profileTheme
    : null;
  const sanitizedProfileFrame =
    safeProfile.profileFrame === 'PLAN' && getEffectivePlan(plan, role) === 'FREE'
      ? null
      : safeProfile.profileFrame;

  // Insignia azul efectiva: admin/verificado de VTuber/Streamer o verificado comprado.
  const profile = attachVerified({
    ...(safeProfile as unknown as Record<string, unknown>),
    bannerUrl: sanitizedBannerUrl,
    avatarUrl: sanitizedAvatarUrl,
    profileBg: sanitizedProfileBg,
    profileParticles: sanitizedProfileParticles,
    profileTheme: sanitizedProfileTheme,
    profileFrame: sanitizedProfileFrame,
    vtuberProfile: activeVtuber,
    streamerProfile: activeStreamer,
  });

  return {
    ...profile,
    streak: streakInfo.currentStreak,
    bestStreak: streakInfo.bestStreak,
    _count: {
      followers: followersCount,
      following: followingCount,
    },
    isFollowedByMe,
  };
};

export const getFollowers = async (userId: string) => {
  const follows = await SocialRepository.getFollowers(userId);
  const now = new Date();
  return follows.map(f => {
    const follower = f.follower as any;
    const isExpired = follower.noteExpiresAt && new Date(follower.noteExpiresAt) < now;
    return attachVerified({
      ...follower,
      note: isExpired ? null : follower.note,
      noteColor: isExpired ? null : follower.noteColor,
      noteUpdatedAt: isExpired ? null : follower.noteUpdatedAt,
      vtuberProfile: follower.vtuberProfile ? {
        ...follower.vtuberProfile,
        isVerified: follower.vtuberProfile.isVerified ?? false,
      } : null,
    });
  });
};

export const getFollowing = async (userId: string) => {
  const follows = await SocialRepository.getFollowing(userId);
  const now = new Date();
  return follows.map(f => {
    const following = f.following as any;
    const isExpired = following.noteExpiresAt && new Date(following.noteExpiresAt) < now;
    return attachVerified({
      ...following,
      note: isExpired ? null : following.note,
      noteColor: isExpired ? null : following.noteColor,
      noteUpdatedAt: isExpired ? null : following.noteUpdatedAt,
      vtuberProfile: following.vtuberProfile ? {
        ...following.vtuberProfile,
        isVerified: following.vtuberProfile.isVerified ?? false,
      } : null,
    });
  });
};

export const getMutualFriends = async (userId: string) => {
  const users = await SocialRepository.getMutualFriends(userId);
  return users.map(u =>
    attachVerified({
      ...u,
      vtuberProfile: u.vtuberProfile
        ? {
            ...u.vtuberProfile,
            isVerified: u.vtuberProfile.isVerified ?? false,
          }
        : null,
    })
  );
};
