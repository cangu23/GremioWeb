import AppError from '../../errors/AppError';
import * as PostsRepository from './posts.repository';
import * as NotificationsService from '../notifications/notifications.service';
import { CreatePostPayload, CreateCommentPayload, hasExactRole, canModerateContent, attachVerified, canUseAvatarGif, isAnimatedImageUrl } from '@gremio-estelar/shared';
import { getEffectivePlan, planMeetsOrExceeds, PLATFORM_PLANS } from '../subscriptions/platform-subscriptions.service';
import * as UserRepository from '../users/user.repository';
import * as SocialRepository from '../social/social.repository';
import * as AdminRepository from '../admin/admin.repository';
import { trackMissionProgress } from '../ecosystem/missions.service';
import { addStardust } from '../ecosystem/stardust.service';
import { ioContext } from '../../websocket/socket.server';
import prisma from '../../database/prisma';
import { sanitizeString } from '../../middleware/sanitize';
import { isValidImageUrl } from '../../utils/sanitize';

// ========== POSTS ==========

const MAX_REWARDED_POSTS_PER_DAY = 5;
const MAX_REWARDED_LIKES_PER_DAY = 10;
const MAX_REWARDED_COMMENTS_PER_DAY = 10;

const getTodayStartUTC = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
};

const canEarnDailySocialStardust = async (
  userId: string,
  reason: string,
  maxPerDay: number
): Promise<boolean> => {
  if (!prisma?.stardustTransaction?.count) return true;
  const count = await prisma.stardustTransaction.count({
    where: {
      userId,
      reason,
      createdAt: { gte: getTodayStartUTC() },
    },
  });
  return count < maxPerDay;
};

const attachReactionsSummary = async <T extends { id: string }>(
  formattedPosts: T[],
  currentUserId?: string
): Promise<Array<T & { reactionsSummary?: { reactions: Array<{ emoji: string; count: number }>; myReactions: string[] } }>> => {
  if (!prisma?.postReaction?.groupBy || formattedPosts.length === 0) return formattedPosts;
  try {
    const postIds = formattedPosts.map((p) => p.id);
    const grouped = await prisma.postReaction.groupBy({
      by: ['postId', 'emoji'],
      where: { postId: { in: postIds } },
      _count: { _all: true },
    });
    const byPost = new Map<string, Array<{ emoji: string; count: number }>>();
    for (const row of grouped as Array<{ postId: string; emoji: string; _count: { _all: number } }>) {
      const list = byPost.get(row.postId) || [];
      list.push({ emoji: row.emoji, count: row._count._all });
      byPost.set(row.postId, list);
    }
    const mineByPost = new Map<string, string[]>();
    if (currentUserId && prisma.postReaction.findMany) {
      const mine = await prisma.postReaction.findMany({
        where: { postId: { in: postIds }, userId: currentUserId },
        select: { postId: true, emoji: true },
      });
      for (const row of mine) {
        const list = mineByPost.get(row.postId) || [];
        list.push(row.emoji);
        mineByPost.set(row.postId, list);
      }
    }
    return formattedPosts.map((p) => ({
      ...p,
      reactionsSummary: {
        reactions: byPost.get(p.id) || [],
        myReactions: mineByPost.get(p.id) || [],
      },
    }));
  } catch {
    return formattedPosts;
  }
};

export const createPost = async (payload: CreatePostPayload, userId: string, mentionedUserIds?: string[]) => {
  const cleanContent = sanitizeString(payload.content || '');
  const cleanMediaUrl = payload.mediaUrl?.trim() || undefined;
  const poster = await UserRepository.findById(userId);

  if (cleanMediaUrl) {
    if (!isValidImageUrl(cleanMediaUrl)) {
      throw new AppError('URL de imagen inválida.', 400);
    }
    if (isAnimatedImageUrl(cleanMediaUrl) && !canUseAvatarGif(poster?.plan, poster?.role)) {
      throw new AppError('Los GIFs en publicaciones y comentarios requieren Plan Astro o superior.', 403);
    }
    if (prisma?.post?.count) {
      const maxPerDay = PLATFORM_PLANS[getEffectivePlan(poster?.plan, poster?.role)]?.maxImagesPerDay ?? 20;
      const usedToday = await prisma.post.count({
        where: {
          userId,
          mediaUrl: { not: null },
          createdAt: { gte: getTodayStartUTC() },
        },
      });
      if (usedToday >= maxPerDay) {
        throw new AppError(`Has alcanzado tu límite diario de ${maxPerDay} publicaciones con imagen.`, 429);
      }
    }
  }

  const post = await PostsRepository.createPost({
    content: cleanContent,
    mediaUrl: cleanMediaUrl,
    isPinned: false,
    pollData: payload.pollData,
    userId,
  });

  // Process hashtags with full Unicode support (Spanish accents, ñ, kana/kanji)
  // Deduplicate to avoid P2002 on composite PK (postId, hashtagId)
  const hashtagRegex = /#([\p{L}\p{N}_]+)/gu;
  const hashtags = cleanContent ? cleanContent.match(hashtagRegex) : null;
  if (hashtags) {
    const uniqueNames = Array.from(
      new Set(hashtags.map(tag => tag.slice(1).toLowerCase().trim()).filter(Boolean))
    );
    for (const name of uniqueNames) {
      const hashtag = await PostsRepository.findOrCreateHashtag(name);
      await PostsRepository.linkPostToHashtag(post.id, hashtag.id).catch((err: any) => {
        if (err?.code !== 'P2002') throw err;
      });
    }
  }

  // Process mentions & notify (deduped & capped at 10)
  const uniqueMentions = Array.from(new Set(mentionedUserIds || [])).slice(0, 10);
  if (uniqueMentions.length > 0 && poster) {
    for (const mentionedId of uniqueMentions) {
      await PostsRepository.createMention(post.id, mentionedId).catch(() => {});
      if (mentionedId !== userId) {
        await NotificationsService.notifyMention(poster.username, post.id, mentionedId).catch(() => {});
      }
    }
  }

  // Fetch the complete post with relations
  const fullPost = await PostsRepository.findPostById(post.id);
  if (!fullPost) throw new AppError('Error al crear publicación', 500);

  // Gamification: Track missions & award stardust (con tope diario anti-farm)
  trackMissionProgress(userId, 'POST_CREATE').catch(() => {});
  canEarnDailySocialStardust(userId, 'Publicación creada', MAX_REWARDED_POSTS_PER_DAY)
    .then((allowed) => {
      if (allowed) return addStardust(userId, 5, 'Publicación creada');
    })
    .catch(() => {});

  const formatted = formatPost(fullPost);

  // Broadcast new post in real-time to active sessions
  try {
    ioContext.instance?.emit('post:new', {
      id: formatted.id,
      authorId: userId,
      post: formatted,
    });
  } catch (err) {
    console.warn('[Socket] Failed to broadcast post:new:', err);
  }

  return formatted;
};

export const getFeed = async (currentUserId?: string, page = 1, limit = 20) => {
  const posts = await PostsRepository.findAllPosts(page, limit);
  let likedPostIds = new Set<string>();

  if (currentUserId && posts.length > 0) {
    const postIds = posts.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedList = posts.map((p) => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedList, currentUserId);
};

/**
 * Algorithmic "Para Ti" feed ranking algorithm
 */
export const getAlgorithmicFeed = async (currentUserId?: string, page = 1, limit = 20) => {
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(limit, 50));
  const startIdx = (safePage - 1) * safeLimit;
  const candidateTake = Math.min(200, Math.max(safePage * safeLimit + 40, 80));

  const candidates = await PostsRepository.findRecentPostsForAlgorithmicFeed(candidateTake, 0);
  if (candidates.length === 0) return [];

  // Get set of followed creator IDs if user is logged in
  let followingSet = new Set<string>();
  if (currentUserId) {
    const following = await SocialRepository.getFollowing(currentUserId);
    followingSet = new Set(following.map(f => f.followingId));
  }

  const nowMs = Date.now();

  // Score each post
  const scoredPosts = candidates.map((post) => {
    const hoursOld = Math.max(0, (nowMs - new Date(post.createdAt).getTime()) / (1000 * 60 * 60));
    
    // Engagement
    const likes = post._count?.likes || 0;
    const comments = post._count?.comments || 0;
    const engagementScore = (likes * 1.5) + (comments * 3.0);

    // Feature bonuses
    const isPinnedBonus = post.isPinned ? 50 : 0;
    const mediaBonus = post.mediaUrl || post.pollData ? 6 : 0;
    // Creator status bonus
    const isVtuber = hasExactRole(post.user?.role, ['VTUBER', 'STREAMER']) || !!post.user?.vtuberProfile?.isApproved || !!(post.user as any)?.streamerProfile?.isApproved;
    const isVerified = post.user?.vtuberProfile?.isVerified;
    const isMaid = hasExactRole(post.user?.role, ['MAID']);
    const creatorBonus = isVerified ? 12 : isVtuber ? 8 : (isMaid ? 6 : 0);

    // Follow affinity bonus
    const followBonus = currentUserId && followingSet.has(post.userId) ? 15 : 0;

    // Gravity time decay formula: Score = (Base + Engagement + Bonuses) / (hoursOld + 2)^1.35
    const basePoints = 10 + engagementScore + isPinnedBonus + mediaBonus + creatorBonus + followBonus;
    const timeDecay = Math.pow(hoursOld + 2, 1.35);
    const score = basePoints / timeDecay;

    return { post, score };
  });

  // Sort candidates by algorithmic score descending
  scoredPosts.sort((a, b) => b.score - a.score);

  // Paginate from ranked candidate window without cross-page duplicates
  const paginated = scoredPosts.slice(startIdx, startIdx + safeLimit).map(sp => sp.post);

  // Check liked status for current user
  let likedPostIds = new Set<string>();
  if (currentUserId && paginated.length > 0) {
    const postIds = paginated.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedAlgo = paginated.map((p) => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedAlgo, currentUserId);
};

/**
 * Algoritmo de Tendencias (Trending/Hot):
 * Clasifica publicaciones recientes por velocidad de interacción (likes * 3 + comments * 5)
 * con decaimiento temporal balanceado en las últimas 72 horas.
 */
export const getTrendingFeed = async (currentUserId?: string, page = 1, limit = 20) => {
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(limit, 50));
  
  // Buscar publicaciones de las últimas 72 horas
  const windowDays = 3;
  const sinceDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  let candidates = await PostsRepository.findRecentPostsForTrendingFeed(sinceDate, 120);

  // Si hay pocas publicaciones en la ventana de 72h, retroceder a publicaciones generales recientes
  if (candidates.length < safeLimit) {
    candidates = await PostsRepository.findRecentPostsForAlgorithmicFeed(100, 0);
  }

  if (candidates.length === 0) return [];

  const nowMs = Date.now();
  const scoredPosts = candidates.map((post) => {
    const hoursOld = Math.max(0, (nowMs - new Date(post.createdAt).getTime()) / (1000 * 60 * 60));
    const likes = post._count?.likes || 0;
    const comments = post._count?.comments || 0;

    // Velocidad de interacción: mayor peso a comentarios y debate comunitario
    const interactionScore = (likes * 3.0) + (comments * 5.0);
    const mediaBonus = post.mediaUrl ? 8 : 0;
    const pinnedBonus = post.isPinned ? 30 : 0;

    // Decaimiento exponencial suave por hora
    const freshness = 1 / Math.pow(hoursOld + 2, 1.25);
    const score = (10 + interactionScore + mediaBonus + pinnedBonus) * freshness;

    return { post, score };
  });

  scoredPosts.sort((a, b) => b.score - a.score);

  const startIndex = (safePage - 1) * safeLimit;
  const paginated = scoredPosts.slice(startIndex, startIndex + safeLimit).map(sp => sp.post);

  let likedPostIds = new Set<string>();
  if (currentUserId && paginated.length > 0) {
    const postIds = paginated.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedTrending = paginated.map((p) => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedTrending, currentUserId);
};

/**
 * Algoritmo Multimedia (Galería de Publicaciones con Media / Arte / Clips)
 */
export const getMediaFeed = async (currentUserId?: string, page = 1, limit = 20) => {
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(limit, 50));
  const posts = await PostsRepository.findMediaPosts(safePage, safeLimit);

  let likedPostIds = new Set<string>();
  if (currentUserId && posts.length > 0) {
    const postIds = posts.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedMedia = posts.map((p) => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedMedia, currentUserId);
};

export const getPersonalizedFeed = async (userId: string, page = 1, limit = 20) => {
  // Get users this user follows
  const following = await SocialRepository.getFollowing(userId);
  const followingIds = following.map((f) => f.followingId);
  
  // Include own posts
  followingIds.push(userId);
  
  const posts = await PostsRepository.findPostsByUsers(followingIds, page, limit);
  let likedPostIds = new Set<string>();

  if (posts.length > 0) {
    const postIds = posts.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedPersonalized = posts.map((p) => {
    const formatted = formatPost(p);
    formatted.isLikedByMe = likedPostIds.has(p.id);
    return formatted;
  });
  return attachReactionsSummary(formattedPersonalized, userId);
};

export const updatePost = async (postId: string, payload: { content?: string; mediaUrl?: string | null }, userId: string) => {
  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);
  if (post.userId !== userId) throw new AppError('No tienes permiso para editar esta publicación', 403);

  const updateData: { content?: string; mediaUrl?: string | null } = {};
  if (payload.content !== undefined) {
    const cleanContent = sanitizeString(payload.content || '');
    if (cleanContent.length > 2000) {
      throw new AppError('La publicación es demasiado larga (máx 2000 caracteres)', 400);
    }
    updateData.content = cleanContent;
  }
  if (payload.mediaUrl !== undefined) {
    const trimmed = payload.mediaUrl ? payload.mediaUrl.trim() : '';
    if (trimmed) {
      if (!isValidImageUrl(trimmed)) {
        throw new AppError('URL de imagen inválida.', 400);
      }
      if (isAnimatedImageUrl(trimmed) && trimmed !== post.mediaUrl) {
        const poster = await UserRepository.findById(userId);
        if (!canUseAvatarGif(poster?.plan, poster?.role)) {
          throw new AppError('Los GIFs en publicaciones y comentarios requieren Plan Astro o superior.', 403);
        }
      }
      updateData.mediaUrl = trimmed;
    } else {
      updateData.mediaUrl = null;
    }
  }

  const updated = await PostsRepository.updatePost(postId, updateData);
  if (updateData.content !== undefined) {
    const hashtagRegex = /#([\p{L}\p{N}_]+)/gu;
    const extracted = updateData.content ? updateData.content.match(hashtagRegex) || [] : [];
    await PostsRepository.replacePostHashtags(postId, extracted);
    const refreshed = await PostsRepository.findPostById(postId);
    if (refreshed) return formatPost(refreshed);
  }
  return formatPost(updated);
};

export const getUserPosts = async (targetUserId: string, currentUserId?: string, page = 1, limit = 20) => {
  const posts = await PostsRepository.findPostsByUser(targetUserId, page, limit);
  let likedPostIds = new Set<string>();

  if (currentUserId && posts.length > 0) {
    const postIds = posts.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedUserPosts = posts.map((p) => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedUserPosts, currentUserId);
};

export const getPostById = async (id: string, currentUserId?: string) => {
  const post = await PostsRepository.findPostById(id);
  if (!post) throw new AppError('Publicación no encontrada', 404);
  if ((post as any).isHidden) {
    const viewer = currentUserId ? await UserRepository.findById(currentUserId) : null;
    if (!viewer || !canModerateContent(viewer.role)) {
      throw new AppError('Publicación no encontrada', 404);
    }
  }

  const formatted = formatPost(post);
  if (currentUserId) {
    const like = await PostsRepository.findPostLike(currentUserId, id);
    formatted.isLikedByMe = !!like;
  }
  const [withReactions] = await attachReactionsSummary([formatted], currentUserId);
  return withReactions;
};

export const deletePost = async (postId: string, userId: string, moderationNote?: string) => {
  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  // Allow owner, admin, or moderator to delete
  const isStaffAction = post.userId !== userId;
  let staffUser = null;
  if (isStaffAction) {
    staffUser = await UserRepository.findById(userId);
    if (!staffUser || !canModerateContent(staffUser.role)) {
      throw new AppError('No tienes permiso para eliminar esta publicación', 403);
    }
  }

  await PostsRepository.deletePost(postId);

  // Log audit trail and notify author for staff moderation actions
  if (isStaffAction && staffUser) {
    AdminRepository.createAdminLog({
      userId,
      action: 'DELETE_POST',
      detail: JSON.stringify({
        postId,
        contentPreview: post.content.substring(0, 100),
        authorId: post.userId,
        authorUsername: post.user?.username || 'unknown',
      }),
    }).catch((err) => console.error('[AuditLog] Error logging DELETE_POST:', err));

    NotificationsService.notifyPostDeleted(staffUser.username, postId, post.userId, moderationNote).catch(() => {});
  }

  return { message: 'Publicación eliminada' };
};

// ========== LIKES ==========

// ========== REACTIONS (animadas — NOVA+) ==========

const REACTION_EMOJIS = ['💖', '🔥', '😂', '😮', '😢', '👏'];

/**
 * Reacciones animadas con emojis: beneficio del Plan Nova Pro y Stellar Elite.
 * (El plan promete "Reacciones animadas en chat y publicaciones".)
 */
export const addReaction = async (postId: string, emoji: string, userId: string) => {
  if (!REACTION_EMOJIS.includes(emoji)) {
    throw new AppError('Emoji de reacción no válido', 400);
  }

  const user = await UserRepository.findById(userId);
  const effectivePlan = getEffectivePlan(user?.plan, user?.role);
  if (!planMeetsOrExceeds(effectivePlan, 'NOVA')) {
    throw new AppError('Las reacciones animadas son exclusivas de los Planes Nova Pro y Stellar Elite.', 403);
  }

  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  // Toggle: reaccionar de nuevo con el mismo emoji lo quita
  const existing = await prisma.postReaction.findUnique({
    where: { postId_userId_emoji: { postId, userId, emoji } },
  });
  if (existing) {
    await prisma.postReaction.delete({ where: { id: existing.id } });
    const count = await prisma.postReaction.count({ where: { postId, emoji } });
    return { message: 'Reacción quitada', active: false, emoji, count };
  }

  try {
    await prisma.postReaction.create({ data: { postId, userId, emoji } });
  } catch (err: any) {
    if (err?.code !== 'P2002') throw err;
  }

  // Notificar al autor de la publicación
  if (post.userId !== userId) {
    const reactor = await UserRepository.findById(userId);
    if (reactor) {
      NotificationsService.notifyReaction(reactor.username, postId, post.userId, emoji).catch(() => {});
    }
  }

  const count = await prisma.postReaction.count({ where: { postId, emoji } });
  return { message: 'Reacción agregada', active: true, emoji, count };
};

export const getPostReactions = async (postId: string, currentUserId?: string) => {
  const reactions = await prisma.postReaction.groupBy({
    by: ['emoji'],
    where: { postId },
    _count: { _all: true },
    orderBy: { _count: { emoji: 'desc' } },
  });

  let myReactions: string[] = [];
  if (currentUserId) {
    const mine = await prisma.postReaction.findMany({
      where: { postId, userId: currentUserId },
      select: { emoji: true },
    });
    myReactions = mine.map((r) => r.emoji);
  }

  return {
    reactions: reactions.map((r) => ({ emoji: r.emoji, count: r._count._all })),
    myReactions,
    total: reactions.reduce((sum, r) => sum + r._count._all, 0),
  };
};

export const likePost = async (postId: string, userId: string) => {
  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  const existing = await PostsRepository.findPostLike(userId, postId);
  let created = false;
  if (!existing) {
    try {
      await PostsRepository.likePost(userId, postId);
      created = true;
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
    }
  }

  if (created) {
    // Anti-farm: marcar (userId, postId) para que quitar like y volver a darlo
    // no vuelva a otorgar Stardust ni avance de misión en la misma publicación.
    let firstTimeRewardForPost = true;
    if (prisma?.systemLog?.findFirst) {
      const likeMarker = `LIKE_REWARD:${userId}:${postId}`;
      const existingMarker = await prisma.systemLog.findFirst({
        where: { message: likeMarker },
        select: { id: true },
      }).catch(() => null);

      if (existingMarker) {
        firstTimeRewardForPost = false;
      } else if (prisma.systemLog.create) {
        await prisma.systemLog.create({
          data: {
            level: 'INFO',
            message: likeMarker,
            context: JSON.stringify({ userId, postId }),
          },
        }).catch(() => {});
      }
    }

    if (firstTimeRewardForPost) {
      trackMissionProgress(userId, 'POST_LIKE').catch(() => {});
      canEarnDailySocialStardust(userId, 'Like agregado', MAX_REWARDED_LIKES_PER_DAY)
        .then((allowed) => {
          if (allowed) return addStardust(userId, 2, 'Like agregado');
        })
        .catch(() => {});
    }

    // Notify post owner
    if (post.userId !== userId) {
      const liker = await UserRepository.findById(userId);
      if (liker) {
        await NotificationsService.notifyLike(liker.username, postId, post.userId).catch(() => {});
      }
    }
  }

  const likesCount = await prisma.like.count({ where: { postId } });
  try {
    ioContext.instance?.emit('post:like-updated', { postId, likesCount });
  } catch {
    // Non-blocking socket broadcast
  }

  return { message: 'Like agregado', isLikedByMe: true, likesCount };
};

export const unlikePost = async (postId: string, userId: string) => {
  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  await prisma.like.deleteMany({ where: { userId, postId } });
  const likesCount = await prisma.like.count({ where: { postId } });

  try {
    ioContext.instance?.emit('post:like-updated', { postId, likesCount });
  } catch {
    // Non-blocking socket broadcast
  }

  return { message: 'Like eliminado', isLikedByMe: false, likesCount };
};

// ========== COMMENTS ==========

export const createComment = async (postId: string, payload: CreateCommentPayload, userId: string, mentionedUserIds?: string[]) => {
  const post = await PostsRepository.findPostById(postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  const cleanContent = sanitizeString(payload.content || '');
  const cleanMediaUrl = payload.mediaUrl?.trim() || undefined;
  const commenter = await UserRepository.findById(userId);

  if (cleanMediaUrl) {
    if (!isValidImageUrl(cleanMediaUrl)) {
      throw new AppError('URL de imagen inválida.', 400);
    }
    if (isAnimatedImageUrl(cleanMediaUrl) && !canUseAvatarGif(commenter?.plan, commenter?.role)) {
      throw new AppError('Los GIFs en publicaciones y comentarios requieren Plan Astro o superior.', 403);
    }
  }

  const comment = await PostsRepository.createComment({
    content: cleanContent,
    mediaUrl: cleanMediaUrl,
    postId,
    userId,
  });

  // Notify post owner
  if (post.userId !== userId && commenter) {
    await NotificationsService.notifyComment(commenter.username, postId, post.userId).catch(() => {});
  }

  // Gamification: Track missions & award stardust (con tope diario anti-farm)
  trackMissionProgress(userId, 'COMMENT_CREATE').catch(() => {});
  canEarnDailySocialStardust(userId, 'Comentario agregado', MAX_REWARDED_COMMENTS_PER_DAY)
    .then((allowed) => {
      if (allowed) return addStardust(userId, 3, 'Comentario agregado');
    })
    .catch(() => {});

  // Process mentions & notify (deduped & capped at 10)
  const uniqueMentions = Array.from(new Set(mentionedUserIds || [])).slice(0, 10);
  if (uniqueMentions.length > 0 && commenter) {
    for (const mentionedId of uniqueMentions) {
      if (mentionedId !== userId) {
        await NotificationsService.notifyMention(commenter.username, postId, mentionedId).catch(() => {});
      }
    }
  }

  return {
    ...comment,
    isLikedByMe: false,
    createdAt: comment.createdAt.toISOString(),
  };
};

export const getComments = async (postId: string, currentUserId?: string) => {
  const comments = await PostsRepository.findCommentsByPost(postId);
  let likedCommentIds = new Set<string>();

  if (currentUserId && comments.length > 0) {
    const commentIds = comments.map(c => c.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, commentId: { in: commentIds } },
      select: { commentId: true },
    });
    likedCommentIds = new Set(likes.map(l => l.commentId!).filter(Boolean));
  }

  return comments.map((c) => ({
    ...c,
    user: c.user ? attachVerified(c.user as Record<string, unknown>) : c.user,
    isLikedByMe: currentUserId ? likedCommentIds.has(c.id) : false,
    createdAt: c.createdAt.toISOString(),
  }));
};

export const deleteComment = async (commentId: string, userId: string, moderationNote?: string) => {
  const comment = await PostsRepository.findCommentById(commentId);
  if (!comment) throw new AppError('Comentario no encontrado', 404);

  const post = await PostsRepository.findPostById(comment.postId);
  const isPostOwner = post && post.userId === userId;
  const isCommentOwner = comment.userId === userId;
  const isStaffAction = !isCommentOwner && !isPostOwner;
  let staffUser = null;

  if (isStaffAction) {
    staffUser = await UserRepository.findById(userId);
    if (!staffUser || !canModerateContent(staffUser.role)) {
      throw new AppError('No tienes permiso para eliminar este comentario', 403);
    }
  }

  await PostsRepository.deleteComment(commentId);

  // Log audit trail and notify author for staff moderation actions
  if (isStaffAction && staffUser) {
    AdminRepository.createAdminLog({
      userId,
      action: 'DELETE_COMMENT',
      detail: JSON.stringify({
        commentId,
        contentPreview: comment.content.substring(0, 100),
        postId: comment.postId,
        authorId: comment.userId,
        authorUsername: comment.user?.username || 'unknown',
      }),
    }).catch((err) => console.error('[AuditLog] Error logging DELETE_COMMENT:', err));

    NotificationsService.notifyCommentDeleted(staffUser.username, commentId, comment.userId, moderationNote).catch(() => {});
  }

  return { message: 'Comentario eliminado' };
};

export const likeComment = async (commentId: string, userId: string) => {
  const comment = await PostsRepository.findCommentById(commentId);
  if (!comment) throw new AppError('Comentario no encontrado', 404);

  const existing = await PostsRepository.findCommentLike(userId, commentId);
  if (!existing) {
    try {
      await PostsRepository.likeComment(userId, commentId);
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
    }
  }

  const likesCount = await prisma.like.count({ where: { commentId } });
  return { message: 'Like agregado al comentario', isLikedByMe: true, likesCount };
};

export const unlikeComment = async (commentId: string, userId: string) => {
  const comment = await PostsRepository.findCommentById(commentId);
  if (!comment) throw new AppError('Comentario no encontrado', 404);

  await prisma.like.deleteMany({ where: { userId, commentId } });
  const likesCount = await prisma.like.count({ where: { commentId } });
  return { message: 'Like eliminado del comentario', isLikedByMe: false, likesCount };
};

// ========== HASHTAGS ==========

export const getTrendingHashtags = async (limit = 10) => {
  return PostsRepository.findTrendingHashtags(limit);
};

export const searchHashtags = async (query: string, limit = 8) => {
  const cleanQ = (query || '').toLowerCase().replace(/^#/, '').trim();
  if (!cleanQ) {
    return PostsRepository.findTrendingHashtags(limit);
  }
  return prisma.hashtag.findMany({
    where: {
      name: { contains: cleanQ, mode: 'insensitive' as any },
      posts: { some: { post: { isHidden: false } } },
    },
    take: limit,
    orderBy: { posts: { _count: 'desc' } },
    include: { _count: { select: { posts: { where: { post: { isHidden: false } } } } } },
  });
};

export const getPostsByHashtag = async (hashtag: string, currentUserId?: string, page = 1, limit = 20) => {
  const posts = await PostsRepository.findPostsByHashtag(hashtag, page, limit);
  let likedPostIds = new Set<string>();

  if (currentUserId && posts.length > 0) {
    const postIds = posts.map(p => p.id);
    const likes = await prisma.like.findMany({
      where: { userId: currentUserId, postId: { in: postIds } },
      select: { postId: true },
    });
    likedPostIds = new Set(likes.map(l => l.postId!).filter(Boolean));
  }

  const formattedHashtagPosts = posts.map(p => {
    const formatted = formatPost(p);
    if (currentUserId) {
      formatted.isLikedByMe = likedPostIds.has(p.id);
    }
    return formatted;
  });
  return attachReactionsSummary(formattedHashtagPosts, currentUserId);
};

// ========== REPORTS ==========

export const reportPost = async (data: {
  postId: string;
  reporterId: string;
  reason: string;
  description?: string;
}) => {
  const post = await PostsRepository.findPostById(data.postId);
  if (!post) throw new AppError('Publicación no encontrada', 404);

  if (post.userId === data.reporterId) {
    throw new AppError('No puedes reportar tu propia publicación', 400);
  }

  if (!data.reason || data.reason.trim().length < 5) {
    throw new AppError('La razón debe tener al menos 5 caracteres', 400);
  }

  const report = await prisma.report.create({
    data: {
      targetType: 'POST',
      targetId: data.postId,
      reason: data.reason.trim(),
      description: data.description?.trim(),
      reporterId: data.reporterId,
      status: 'PENDING',
    },
  });

  return { message: 'Reporte enviado correctamente. Gracias por ayudar a mantener la comunidad segura.', id: report.id };
};

export const reportComment = async (data: {
  commentId: string;
  reporterId: string;
  reason: string;
  description?: string;
}) => {
  const comment = await PostsRepository.findCommentById(data.commentId);
  if (!comment) throw new AppError('Comentario no encontrado', 404);

  if (comment.userId === data.reporterId) {
    throw new AppError('No puedes reportar tu propio comentario', 400);
  }

  if (!data.reason || data.reason.trim().length < 5) {
    throw new AppError('La razón debe tener al menos 5 caracteres', 400);
  }

  const report = await prisma.report.create({
    data: {
      targetType: 'COMMENT',
      targetId: data.commentId,
      reason: data.reason.trim(),
      description: data.description?.trim(),
      reporterId: data.reporterId,
      status: 'PENDING',
    },
  });

  return { message: 'Reporte enviado correctamente. Gracias por ayudar a mantener la comunidad segura.', id: report.id };
};

// ========== DIRECT MESSAGES ==========

export const sendMessage = async (content: string, senderId: string, receiverId: string) => {
  if (senderId === receiverId) throw new AppError('No puedes enviarte mensajes a ti mismo', 400);
  if (!content.trim()) throw new AppError('El mensaje no puede estar vacío', 400);

  const receiver = await UserRepository.findById(receiverId);
  if (!receiver) throw new AppError('Usuario no encontrado', 404);

  return PostsRepository.sendDirectMessage({
    content: content.trim(),
    senderId,
    receiverId,
  });
};

export const getConversation = async (user1Id: string, user2Id: string) => {
  // Automatically mark any DMs sent from user2Id to user1Id as read
  await markConversationAsRead(user1Id, user2Id);
  return PostsRepository.findConversation(user1Id, user2Id);
};

export const getConversations = async (userId: string) => {
  return PostsRepository.findUserConversations(userId);
};

export const markAsRead = async (dmId: string, userId: string) => {
  // Solo el RECEPTOR puede marcar un DM como leído: sin esta comprobación,
  // cualquier usuario autenticado podía adivinar un dmId y alterar los
  // recibos de lectura de una conversación ajena.
  const dm = await prisma.directMessage.findUnique({
    where: { id: dmId },
    select: { receiverId: true },
  });
  if (!dm) throw new AppError('Mensaje no encontrado', 404);
  if (dm.receiverId !== userId) {
    throw new AppError('No tienes permiso para marcar este mensaje como leído', 403);
  }
  return PostsRepository.markDmAsRead(dmId);
};

export const markConversationAsRead = async (receiverId: string, senderId: string) => {
  const unread = await PostsRepository.findUnreadConversationMessageIds(receiverId, senderId);
  await PostsRepository.markConversationAsRead(receiverId, senderId);
  if (unread.length > 0) {
    // Notify the sender in real time so their "read" checkmarks update live.
    // Idempotente en el cliente, así que es seguro que llegue duplicado con el
    // camino socket (dm:read) cuando ambos están activos.
    ioContext.instance?.to(`user:${senderId}`).emit('dm:read-receipt', {
      messageIds: unread.map(m => m.id),
    });
  }
};

export const markAllDmsAsRead = async (receiverId: string) => {
  const unread = await PostsRepository.findAllUnreadDmMessageIds(receiverId);
  await PostsRepository.markAllDmsAsRead(receiverId);
  if (unread.length > 0) {
    const bySender = new Map<string, string[]>();
    for (const m of unread) {
      const list = bySender.get(m.senderId) || [];
      list.push(m.id);
      bySender.set(m.senderId, list);
    }
    for (const [senderId, messageIds] of bySender) {
      ioContext.instance?.to(`user:${senderId}`).emit('dm:read-receipt', { messageIds });
    }
  }
};

export const getUnreadDmCount = async (userId: string) => {
  return PostsRepository.countUnreadDms(userId);
};

// ========== HELPERS ==========

function formatPost(post: NonNullable<Awaited<ReturnType<typeof PostsRepository.findPostById>>>) {
  return {
    id: post.id,
    content: post.content,
    mediaUrl: post.mediaUrl,
    isPinned: post.isPinned,
    isPoll: post.isPoll,
    pollData: post.pollData,
    createdAt: post.createdAt?.toISOString?.() || post.createdAt,
    updatedAt: post.updatedAt?.toISOString?.() || post.updatedAt,
    userId: post.userId,
    // isVerified computado: incluye verifiedUntil (insignia comprada) además
    // del isVerified del perfil VTuber (admin o compra).
    user: post.user ? attachVerified(post.user as Record<string, unknown>) : post.user,
    _count: post._count || { comments: 0, likes: 0 },
    isLikedByMe: false,
    hashtags: post.hashtags?.map((h) => h.hashtag.name) || [],
    mentions: post.mentions?.map((m) => m.user.username) || [],
  };
}
