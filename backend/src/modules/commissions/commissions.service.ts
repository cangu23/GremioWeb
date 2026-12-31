import crypto from 'crypto';
import prisma from '../../database/prisma';
import AppError from '../../errors/AppError';
import { sanitizeString } from '../../middleware/sanitize';
import { isValidImageUrl } from '../../utils/sanitize';
import { getEffectivePlan } from '../subscriptions/platform-subscriptions.service';
import {
  ACTIVE_QUEUE_STATUSES,
  ARTIST_MAX_SERVICES_BY_PLAN,
  COMMISSION_STATUSES,
  NOTIFICATION_TYPES,
  buildWatermarkedWipUrl,
  hasExactRole,
  isStaffRole,
  type ArtistAvailabilityStatus,
  type CommissionCategory,
  type CommissionExtra,
  type CommissionStatus,
  type WipUpdateItem,
} from '@gremio-estelar/shared';

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function validateOptionalUrl(raw: string | null | undefined, label: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!isValidImageUrl(trimmed)) {
    throw new AppError(`URL de ${label} inválida.`, 400);
  }
  return trimmed;
}

function validateUrlArray(urls: string[] | undefined, label: string, max: number): string[] {
  if (!Array.isArray(urls)) return [];
  const clean: string[] = [];
  for (const item of urls.slice(0, max)) {
    const validated = validateOptionalUrl(item, label);
    if (validated) clean.push(validated);
  }
  return clean;
}

function formatService(s: any) {
  return {
    id: s.id,
    artistId: s.artistId,
    title: s.title,
    category: s.category as CommissionCategory,
    description: s.description,
    priceUsd: s.priceUsd,
    currency: s.currency || 'USD',
    deliveryDays: s.deliveryDays,
    coverImageUrl: s.coverImageUrl || null,
    sampleImages: safeParseJson<string[]>(s.sampleImages, []),
    extras: safeParseJson<CommissionExtra[]>(s.extras, []),
    isActive: Boolean(s.isActive),
    sortOrder: s.sortOrder ?? 0,
    createdAt: s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt),
    updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : String(s.updatedAt),
  };
}

function formatReview(r: any) {
  return {
    id: r.id,
    orderId: r.orderId,
    artistId: r.artistId,
    rating: r.rating,
    comment: r.comment || null,
    showcaseImageUrl: r.showcaseImageUrl || null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    client: r.client
      ? {
          id: r.client.id,
          username: r.client.username,
          displayName: r.client.displayName || null,
          avatarUrl: r.client.avatarUrl || null,
        }
      : { id: r.clientId, username: 'usuario', displayName: null, avatarUrl: null },
  };
}

function formatPublicQueueItem(order: any) {
  const wips = safeParseJson<WipUpdateItem[]>(order.wipUpdates, []);
  const latest = wips.length > 0 ? wips[wips.length - 1] : null;
  const latestImage = latest?.imageUrl
    ? latest.watermarked !== false
      ? buildWatermarkedWipUrl(latest.imageUrl)
      : latest.imageUrl
    : null;

  const isAnon = Boolean(order.isAnonymousClient);
  return {
    id: order.id,
    artistId: order.artistId,
    artistDisplayName: order.artist?.displayName,
    artistAvatarUrl: order.artist?.avatarUrl || order.artist?.user?.avatarUrl || null,
    artistVerified: Boolean(order.artist?.isVerified),
    title: order.title,
    category: order.category as CommissionCategory,
    status: order.status as CommissionStatus,
    progressPercent: order.progressPercent ?? 0,
    isAnonymousClient: isAnon,
    clientDisplayName: isAnon
      ? 'Cliente anónimo'
      : order.client?.displayName || order.client?.username || 'Cliente',
    clientAvatarUrl: isAnon ? null : order.client?.avatarUrl || null,
    latestWip: latest
      ? {
          stage: latest.stage,
          note: latest.note,
          imageUrl: latestImage,
          watermarked: latest.watermarked !== false,
          createdAt: latest.createdAt,
        }
      : null,
    startedAt: order.startedAt instanceof Date ? order.startedAt.toISOString() : order.startedAt || null,
    updatedAt: order.updatedAt instanceof Date ? order.updatedAt.toISOString() : String(order.updatedAt),
  };
}

function formatPrivateOrder(order: any) {
  const wips = safeParseJson<WipUpdateItem[]>(order.wipUpdates, []).map((w) => ({
    ...w,
    imageUrl: w.imageUrl
      ? w.watermarked !== false
        ? buildWatermarkedWipUrl(w.imageUrl)
        : w.imageUrl
      : null,
  }));

  return {
    id: order.id,
    artistId: order.artistId,
    serviceId: order.serviceId || null,
    clientId: order.clientId,
    title: order.title,
    category: order.category as CommissionCategory,
    brief: order.brief,
    referenceUrls: safeParseJson<string[]>(order.referenceUrls, []),
    selectedExtras: safeParseJson<CommissionExtra[]>(order.selectedExtras, []),
    agreedPriceUsd: order.agreedPriceUsd,
    currency: order.currency || 'USD',
    status: order.status as CommissionStatus,
    progressPercent: order.progressPercent ?? 0,
    paymentConfirmed: Boolean(order.paymentConfirmed),
    isPublicInQueue: Boolean(order.isPublicInQueue),
    isAnonymousClient: Boolean(order.isAnonymousClient),
    wipUpdates: wips,
    finalDeliveryUrl: order.finalDeliveryUrl || null,
    artistNote: order.artistNote || null,
    clientNote: order.clientNote || null,
    creditOnProfile: Boolean(order.creditOnProfile),
    startedAt: order.startedAt instanceof Date ? order.startedAt.toISOString() : order.startedAt || null,
    completedAt: order.completedAt instanceof Date ? order.completedAt.toISOString() : order.completedAt || null,
    createdAt: order.createdAt instanceof Date ? order.createdAt.toISOString() : String(order.createdAt),
    updatedAt: order.updatedAt instanceof Date ? order.updatedAt.toISOString() : String(order.updatedAt),
    artist: {
      id: order.artist?.id || order.artistId,
      userId: order.artist?.userId,
      displayName: order.artist?.displayName || 'Artista',
      avatarUrl: order.artist?.avatarUrl || order.artist?.user?.avatarUrl || null,
      isVerified: Boolean(order.artist?.isVerified),
      paymentInfo: order.artist?.paymentInfo || null,
      kofiUrl: order.artist?.kofiUrl || null,
      user: order.artist?.user
        ? {
            id: order.artist.user.id,
            username: order.artist.user.username,
            avatarUrl: order.artist.user.avatarUrl || null,
          }
        : undefined,
    },
    client: order.client
      ? {
          id: order.client.id,
          username: order.client.username,
          displayName: order.client.displayName || null,
          avatarUrl: order.client.avatarUrl || null,
        }
      : { id: order.clientId, username: 'usuario', displayName: null, avatarUrl: null },
    service: order.service
      ? {
          id: order.service.id,
          title: order.service.title,
          category: order.service.category as CommissionCategory,
          deliveryDays: order.service.deliveryDays,
        }
      : null,
    review: order.review ? formatReview(order.review) : null,
  };
}

function summarizeArtist(artist: any, includePrivate = false) {
  const activeServices = (artist.services || []).filter((s: any) => s.isActive);
  const sampleImages: string[] = [...safeParseJson<string[]>(artist.portfolioUrls, [])];
  for (const s of activeServices) {
    if (s.coverImageUrl) sampleImages.push(s.coverImageUrl);
    sampleImages.push(...safeParseJson<string[]>(s.sampleImages, []));
  }
  const uniqueSamples = [...new Set(sampleImages)].slice(0, 6);

  const reviews: any[] = artist.reviews || [];
  const reviewCount = reviews.length;
  const avgRating =
    reviewCount > 0
      ? Math.round((reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / reviewCount) * 10) / 10
      : null;

  const prices = activeServices.map((s: any) => Number(s.priceUsd)).filter((n: number) => Number.isFinite(n) && n > 0);
  const minPriceUsd = prices.length > 0 ? Math.min(...prices) : null;

  const orders: any[] = artist.commissions || [];
  const usedSlots = orders.filter((o) => ACTIVE_QUEUE_STATUSES.includes(o.status)).length;
  const completedCount = orders.filter((o) => o.status === 'COMPLETED').length;

  return {
    id: artist.id,
    userId: artist.userId,
    displayName: artist.displayName,
    tagline: artist.tagline || null,
    bio: artist.bio || null,
    avatarUrl: artist.avatarUrl || artist.user?.avatarUrl || null,
    bannerUrl: artist.bannerUrl || null,
    themeColor: artist.themeColor || null,
    specialties: safeParseJson<string[]>(artist.specialties, []),
    commissionStatus: (artist.commissionStatus || 'OPEN') as ArtistAvailabilityStatus,
    totalSlots: artist.totalSlots ?? 5,
    usedSlots,
    completedCount,
    avgRating,
    reviewCount,
    minPriceUsd,
    termsOfService: artist.termsOfService || null,
    portfolioUrls: safeParseJson<string[]>(artist.portfolioUrls, []),
    twitterUrl: artist.twitterUrl || null,
    kofiUrl: artist.kofiUrl || null,
    websiteUrl: artist.websiteUrl || null,
    discordTag: artist.discordTag || null,
    isVerified: Boolean(artist.isVerified),
    isFeatured: Boolean(artist.isFeatured),
    sampleImages: uniqueSamples,
    activeServicesCount: activeServices.length,
    user: artist.user
      ? {
          id: artist.user.id,
          username: artist.user.username,
          role: artist.user.role,
          avatarUrl: artist.user.avatarUrl || null,
        }
      : undefined,
    ...(includePrivate ? { paymentInfo: artist.paymentInfo || null } : {}),
  };
}

// ── Public endpoints ───────────────────────────────────────────────

export async function listArtists(query: {
  search?: string;
  category?: string;
  status?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(query.limit) || 12));
  const search = (query.search || '').trim().toLowerCase();
  const category = (query.category || '').trim().toUpperCase();
  const status = (query.status || '').trim().toUpperCase();

  const where: any = { isHidden: false };
  if (status && ['OPEN', 'WAITLIST', 'CLOSED'].includes(status)) {
    where.commissionStatus = status;
  }

  const rows = await prisma.artistProfile.findMany({
    where,
    include: {
      user: { select: { id: true, username: true, role: true, avatarUrl: true } },
      services: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { priceUsd: 'asc' }] },
      commissions: { select: { id: true, status: true } },
      reviews: { select: { rating: true } },
    },
  });

  let mapped = rows.map((row) => summarizeArtist(row, false));

  if (search) {
    mapped = mapped.filter(
      (a) =>
        a.displayName.toLowerCase().includes(search) ||
        (a.tagline || '').toLowerCase().includes(search) ||
        (a.bio || '').toLowerCase().includes(search) ||
        (a.user?.username || '').toLowerCase().includes(search)
    );
  }

  if (category && category !== 'ALL') {
    const rowById = new Map(rows.map((r) => [r.id, r]));
    mapped = mapped.filter((a) => {
      if (a.specialties.includes(category)) return true;
      const raw = rowById.get(a.id);
      return Boolean(raw?.services?.some((s: any) => s.category === category));
    });
  }

  const availabilityRank: Record<string, number> = { OPEN: 0, WAITLIST: 1, CLOSED: 2 };
  mapped.sort((a, b) => {
    if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
    const ra = availabilityRank[a.commissionStatus] ?? 2;
    const rb = availabilityRank[b.commissionStatus] ?? 2;
    if (ra !== rb) return ra - rb;
    if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
    if ((b.avgRating ?? 0) !== (a.avgRating ?? 0)) return (b.avgRating ?? 0) - (a.avgRating ?? 0);
    return b.completedCount - a.completedCount;
  });

  const total = mapped.length;
  const start = (page - 1) * limit;
  const data = mapped.slice(start, start + limit);

  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getArtistPublicProfile(idOrUserId: string) {
  const artist = await prisma.artistProfile.findFirst({
    where: {
      isHidden: false,
      OR: [{ id: idOrUserId }, { userId: idOrUserId }],
    },
    include: {
      user: { select: { id: true, username: true, role: true, avatarUrl: true } },
      services: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { priceUsd: 'asc' }] },
      commissions: {
        include: {
          client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
        },
        orderBy: { updatedAt: 'desc' },
      },
      reviews: {
        include: {
          client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      },
    },
  });

  if (!artist) {
    throw new AppError('Perfil de artista no encontrado', 404);
  }

  const publicQueue = artist.commissions
    .filter((o) => o.isPublicInQueue && ACTIVE_QUEUE_STATUSES.includes(o.status as CommissionStatus))
    .map((o) =>
      formatPublicQueueItem({
        ...o,
        artist: { displayName: artist.displayName, avatarUrl: artist.avatarUrl, isVerified: artist.isVerified, user: artist.user },
      })
    );

  return {
    artist: summarizeArtist(artist, false),
    services: artist.services.map(formatService),
    publicQueue,
    reviews: artist.reviews.map(formatReview),
  };
}

export async function getPublicWipBoard(query: { category?: string; limit?: number }) {
  const limit = Math.min(48, Math.max(1, Number(query.limit) || 24));
  const category = (query.category || '').trim().toUpperCase();

  const where: any = {
    isPublicInQueue: true,
    status: { in: ACTIVE_QUEUE_STATUSES },
    artist: { isHidden: false },
  };
  if (category && category !== 'ALL') {
    where.category = category;
  }

  const orders = await prisma.commissionOrder.findMany({
    where,
    include: {
      artist: {
        select: {
          id: true,
          displayName: true,
          avatarUrl: true,
          isVerified: true,
          user: { select: { avatarUrl: true } },
        },
      },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: limit,
  });

  return orders.map(formatPublicQueueItem);
}

// ── Artist Studio (authenticated owner) ────────────────────────────

export async function getMyArtistProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, displayName: true, avatarUrl: true, role: true, plan: true },
  });
  if (!user) throw new AppError('Usuario no encontrado', 404);

  const maxServices = ARTIST_MAX_SERVICES_BY_PLAN[getEffectivePlan(user.plan, user.role)] ?? 4;

  const artist = await prisma.artistProfile.findUnique({
    where: { userId },
    include: {
      user: { select: { id: true, username: true, role: true, avatarUrl: true } },
      services: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
      commissions: { select: { id: true, status: true } },
      reviews: { select: { rating: true } },
    },
  });

  if (!artist) {
    return {
      profile: null,
      services: [],
      maxServices,
      defaults: {
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl || null,
      },
    };
  }

  return {
    profile: { ...summarizeArtist(artist, true), maxServices },
    services: artist.services.map(formatService),
    maxServices,
  };
}

export async function upsertMyArtistProfile(userId: string, payload: any) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, plan: true },
  });
  if (!user) throw new AppError('Usuario no encontrado', 404);

  const shouldVerify = hasExactRole(user.role, ['ARTIST']) || isStaffRole(user.role);
  const avatarUrl = validateOptionalUrl(payload.avatarUrl, 'avatar');
  const bannerUrl = validateOptionalUrl(payload.bannerUrl, 'banner');
  const portfolioUrls = validateUrlArray(payload.portfolioUrls, 'portafolio', 12);
  const twitterUrl = validateOptionalUrl(payload.twitterUrl, 'Twitter/X');
  const kofiUrl = validateOptionalUrl(payload.kofiUrl, 'Ko-fi');
  const websiteUrl = validateOptionalUrl(payload.websiteUrl, 'sitio web');

  const data = {
    displayName: sanitizeString(payload.displayName),
    tagline: payload.tagline ? sanitizeString(payload.tagline) : null,
    bio: payload.bio ? sanitizeString(payload.bio) : null,
    avatarUrl,
    bannerUrl,
    themeColor: payload.themeColor ? sanitizeString(payload.themeColor) : null,
    specialties: JSON.stringify(Array.isArray(payload.specialties) ? payload.specialties : []),
    commissionStatus: payload.commissionStatus || 'OPEN',
    totalSlots: Number(payload.totalSlots) || 5,
    paymentInfo: payload.paymentInfo ? sanitizeString(payload.paymentInfo) : null,
    termsOfService: payload.termsOfService ? sanitizeString(payload.termsOfService) : null,
    portfolioUrls: JSON.stringify(portfolioUrls),
    twitterUrl,
    kofiUrl,
    websiteUrl,
    discordTag: payload.discordTag ? sanitizeString(payload.discordTag) : null,
  };

  await prisma.artistProfile.upsert({
    where: { userId },
    create: { userId, ...data, isVerified: shouldVerify },
    update: { ...data, ...(shouldVerify ? { isVerified: true } : {}) },
  });

  return getMyArtistProfile(userId);
}

export async function createService(userId: string, payload: any) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, plan: true },
  });
  if (!user) throw new AppError('Usuario no encontrado', 404);

  const artist = await prisma.artistProfile.findUnique({
    where: { userId },
    include: { services: { select: { id: true } } },
  });
  if (!artist) {
    throw new AppError('Primero guarda tu perfil de artista antes de crear servicios.', 400);
  }

  const maxServices = ARTIST_MAX_SERVICES_BY_PLAN[getEffectivePlan(user.plan, user.role)] ?? 4;
  if (artist.services.length >= maxServices) {
    throw new AppError(
      `Alcanzaste el límite de ${maxServices} servicios para tu plan actual. Mejora tu plan en /premium para publicar más.`,
      403
    );
  }

  const coverImageUrl = validateOptionalUrl(payload.coverImageUrl, 'portada');
  const sampleImages = validateUrlArray(payload.sampleImages, 'muestra', 6);
  const extras = Array.isArray(payload.extras)
    ? payload.extras.slice(0, 8).map((e: any) => ({
        label: sanitizeString(String(e.label || '')),
        priceUsd: Math.max(0, Number(e.priceUsd) || 0),
      }))
    : [];

  const created = await prisma.commissionService.create({
    data: {
      artistId: artist.id,
      title: sanitizeString(payload.title),
      category: payload.category || 'OTHER',
      description: sanitizeString(payload.description),
      priceUsd: Number(payload.priceUsd),
      currency: 'USD',
      deliveryDays: Number(payload.deliveryDays) || 7,
      coverImageUrl,
      sampleImages: JSON.stringify(sampleImages),
      extras: JSON.stringify(extras),
      isActive: payload.isActive !== false,
    },
  });

  return formatService(created);
}

export async function updateService(userId: string, serviceId: string, payload: any) {
  const existing = await prisma.commissionService.findUnique({
    where: { id: serviceId },
    include: { artist: { select: { userId: true } } },
  });
  if (!existing) throw new AppError('Servicio no encontrado', 404);
  if (existing.artist.userId !== userId) {
    throw new AppError('No tienes permiso para editar este servicio', 403);
  }

  const data: any = {};
  if (payload.title !== undefined) data.title = sanitizeString(payload.title);
  if (payload.category !== undefined) data.category = payload.category;
  if (payload.description !== undefined) data.description = sanitizeString(payload.description);
  if (payload.priceUsd !== undefined) data.priceUsd = Number(payload.priceUsd);
  if (payload.deliveryDays !== undefined) data.deliveryDays = Number(payload.deliveryDays);
  if (payload.coverImageUrl !== undefined) data.coverImageUrl = validateOptionalUrl(payload.coverImageUrl, 'portada');
  if (payload.sampleImages !== undefined) {
    data.sampleImages = JSON.stringify(validateUrlArray(payload.sampleImages, 'muestra', 6));
  }
  if (payload.extras !== undefined) {
    data.extras = JSON.stringify(
      (payload.extras || []).slice(0, 8).map((e: any) => ({
        label: sanitizeString(String(e.label || '')),
        priceUsd: Math.max(0, Number(e.priceUsd) || 0),
      }))
    );
  }
  if (payload.isActive !== undefined) data.isActive = Boolean(payload.isActive);
  if (payload.sortOrder !== undefined) data.sortOrder = Number(payload.sortOrder);

  const updated = await prisma.commissionService.update({ where: { id: serviceId }, data });
  return formatService(updated);
}

export async function deleteService(userId: string, serviceId: string) {
  const existing = await prisma.commissionService.findUnique({
    where: { id: serviceId },
    include: { artist: { select: { userId: true } } },
  });
  if (!existing) throw new AppError('Servicio no encontrado', 404);
  if (existing.artist.userId !== userId) {
    throw new AppError('No tienes permiso para eliminar este servicio', 403);
  }

  await prisma.commissionService.delete({ where: { id: serviceId } });
  return { ok: true };
}

// ── Orders & WIP Workflow ──────────────────────────────────────────

export async function createOrder(clientId: string, payload: any) {
  const artist = await prisma.artistProfile.findUnique({
    where: { id: payload.artistId },
    include: { user: { select: { id: true, username: true } } },
  });
  if (!artist || artist.isHidden) throw new AppError('Artista no encontrado', 404);
  if (artist.userId === clientId) {
    throw new AppError('No puedes solicitar una comisión a tu propio perfil.', 400);
  }
  if (artist.commissionStatus === 'CLOSED') {
    throw new AppError('Este artista tiene sus comisiones cerradas en este momento.', 400);
  }

  let serviceRecord: any = null;
  let agreedPriceUsd = 0;
  let title = payload.title ? sanitizeString(payload.title) : '';
  let category: string = payload.category || 'OTHER';
  const matchedExtras: CommissionExtra[] = [];

  if (payload.serviceId) {
    serviceRecord = await prisma.commissionService.findUnique({ where: { id: payload.serviceId } });
    if (!serviceRecord || serviceRecord.artistId !== artist.id || !serviceRecord.isActive) {
      throw new AppError('El servicio seleccionado no está disponible.', 404);
    }
    agreedPriceUsd = Number(serviceRecord.priceUsd);
    title = title || serviceRecord.title;
    category = serviceRecord.category;

    const availableExtras = safeParseJson<CommissionExtra[]>(serviceRecord.extras, []);
    const extrasByLabel = new Map(availableExtras.map((e) => [e.label.trim().toLowerCase(), e]));
    for (const rawExtra of Array.isArray(payload.selectedExtras) ? payload.selectedExtras : []) {
      const label = typeof rawExtra === 'string' ? rawExtra : String(rawExtra?.label || '');
      const official = extrasByLabel.get(label.trim().toLowerCase());
      if (official) {
        matchedExtras.push(official);
        agreedPriceUsd += Number(official.priceUsd || 0);
      }
    }
  } else {
    const budget = Number(payload.customBudgetUsd);
    if (!Number.isFinite(budget) || budget < 1) {
      throw new AppError('Indica un presupuesto estimado válido para una comisión personalizada.', 400);
    }
    agreedPriceUsd = budget;
    title = title || 'Comisión personalizada';
  }

  const referenceUrls = validateUrlArray(payload.referenceUrls, 'referencia', 6);
  const brief = sanitizeString(payload.brief);

  const created = await prisma.commissionOrder.create({
    data: {
      artistId: artist.id,
      serviceId: serviceRecord?.id || null,
      clientId,
      title,
      category,
      brief,
      referenceUrls: JSON.stringify(referenceUrls),
      selectedExtras: JSON.stringify(matchedExtras),
      agreedPriceUsd: Math.round(agreedPriceUsd * 100) / 100,
      currency: 'USD',
      status: 'REQUESTED',
      progressPercent: COMMISSION_STATUSES.REQUESTED.defaultProgress,
      paymentConfirmed: false,
      isPublicInQueue: payload.isPublicInQueue !== false,
      isAnonymousClient: Boolean(payload.isAnonymousClient),
      creditOnProfile: payload.creditOnProfile !== false,
      wipUpdates: JSON.stringify([]),
    },
    include: {
      artist: {
        include: { user: { select: { id: true, username: true, avatarUrl: true } } },
      },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      service: { select: { id: true, title: true, category: true, deliveryDays: true } },
      review: {
        include: { client: { select: { id: true, username: true, displayName: true, avatarUrl: true } } },
      },
    },
  });

  await prisma.notification
    .create({
      data: {
        userId: artist.userId,
        type: NOTIFICATION_TYPES.COMMISSION_REQUEST,
        title: '🎨 Nueva solicitud de comisión',
        message: `@${created.client.username} solicitó "${title}" ($${created.agreedPriceUsd} USD).`,
        referenceId: created.id,
      },
    })
    .catch(() => {});

  return formatPrivateOrder(created);
}

export async function getMyOrders(userId: string, scope: 'client' | 'artist' | 'all' = 'all') {
  const artist = await prisma.artistProfile.findUnique({ where: { userId }, select: { id: true } });

  const where: any =
    scope === 'client'
      ? { clientId: userId }
      : scope === 'artist'
        ? { artistId: artist?.id || '__none__' }
        : artist
          ? { OR: [{ clientId: userId }, { artistId: artist.id }] }
          : { clientId: userId };

  const orders = await prisma.commissionOrder.findMany({
    where,
    include: {
      artist: { include: { user: { select: { id: true, username: true, avatarUrl: true } } } },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      service: { select: { id: true, title: true, category: true, deliveryDays: true } },
      review: {
        include: { client: { select: { id: true, username: true, displayName: true, avatarUrl: true } } },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  return orders.map(formatPrivateOrder);
}

export async function updateOrderStatus(userId: string, orderId: string, payload: any) {
  const order = await prisma.commissionOrder.findUnique({
    where: { id: orderId },
    include: {
      artist: { include: { user: { select: { id: true, username: true, avatarUrl: true } } } },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
    },
  });
  if (!order) throw new AppError('Pedido no encontrado', 404);

  const isArtist = order.artist.userId === userId;
  const isClient = order.clientId === userId;
  if (!isArtist && !isClient) {
    throw new AppError('No tienes permiso para modificar este pedido.', 403);
  }

  const data: any = {};
  if (isClient && !isArtist) {
    if (payload.status !== 'CANCELLED') {
      throw new AppError('Solo el artista puede avanzar las etapas del pedido.', 403);
    }
    if (!['REQUESTED', 'ACCEPTED'].includes(order.status) || order.paymentConfirmed) {
      throw new AppError('No puedes cancelar un pedido cuyo pago ya fue confirmado o está en curso.', 400);
    }
    data.status = 'CANCELLED';
    data.progressPercent = 0;
  } else {
    if (payload.status !== undefined) {
      const nextStatus = payload.status as CommissionStatus;
      data.status = nextStatus;
      if (payload.progressPercent === undefined) {
        data.progressPercent = COMMISSION_STATUSES[nextStatus]?.defaultProgress ?? order.progressPercent;
      }
      if (['SKETCH', 'IN_PROGRESS'].includes(nextStatus) && !order.startedAt) {
        data.startedAt = new Date();
      }
      if (nextStatus === 'COMPLETED') {
        data.completedAt = new Date();
        data.progressPercent = 100;
      }
      if (nextStatus === 'PAID') {
        data.paymentConfirmed = true;
      }
    }
    if (payload.progressPercent !== undefined && payload.status !== 'COMPLETED') {
      data.progressPercent = Math.max(0, Math.min(100, Number(payload.progressPercent)));
    }
    if (payload.paymentConfirmed !== undefined) {
      data.paymentConfirmed = Boolean(payload.paymentConfirmed);
      if (data.paymentConfirmed && order.status === 'ACCEPTED' && !payload.status) {
        data.status = 'PAID';
        data.progressPercent = COMMISSION_STATUSES.PAID.defaultProgress;
      }
    }
    if (payload.artistNote !== undefined) {
      data.artistNote = payload.artistNote ? sanitizeString(payload.artistNote) : null;
    }
    if (payload.finalDeliveryUrl !== undefined) {
      data.finalDeliveryUrl = validateOptionalUrl(payload.finalDeliveryUrl, 'entrega final');
    }
    if (payload.isPublicInQueue !== undefined) {
      data.isPublicInQueue = Boolean(payload.isPublicInQueue);
    }
  }

  const updated = await prisma.commissionOrder.update({
    where: { id: orderId },
    data,
    include: {
      artist: { include: { user: { select: { id: true, username: true, avatarUrl: true } } } },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      service: { select: { id: true, title: true, category: true, deliveryDays: true } },
      review: {
        include: { client: { select: { id: true, username: true, displayName: true, avatarUrl: true } } },
      },
    },
  });

  const targetUserId = isArtist ? order.clientId : order.artist.userId;
  const statusLabel = COMMISSION_STATUSES[updated.status as CommissionStatus]?.label || updated.status;
  await prisma.notification
    .create({
      data: {
        userId: targetUserId,
        type: NOTIFICATION_TYPES.COMMISSION_UPDATE,
        title: `Comisión actualizada · ${statusLabel}`,
        message: `El pedido "${updated.title}" ahora está en: ${statusLabel} (${updated.progressPercent}%).`,
        referenceId: updated.id,
      },
    })
    .catch(() => {});

  return formatPrivateOrder(updated);
}

export async function addWipUpdate(artistUserId: string, orderId: string, payload: any) {
  const order = await prisma.commissionOrder.findUnique({
    where: { id: orderId },
    include: { artist: { select: { userId: true, displayName: true } } },
  });
  if (!order) throw new AppError('Pedido no encontrado', 404);
  if (order.artist.userId !== artistUserId) {
    throw new AppError('Solo el artista puede publicar avances en este pedido.', 403);
  }
  if (['COMPLETED', 'CANCELLED'].includes(order.status)) {
    throw new AppError('No se pueden subir avances a un pedido finalizado o cancelado.', 400);
  }

  const imageUrl = validateOptionalUrl(payload.imageUrl, 'avance WIP');
  const existing = safeParseJson<WipUpdateItem[]>(order.wipUpdates, []);
  const stage = payload.stage as 'SKETCH' | 'IN_PROGRESS' | 'REVIEW';
  const item: WipUpdateItem = {
    id: crypto.randomUUID(),
    stage,
    note: sanitizeString(payload.note),
    imageUrl,
    watermarked: payload.watermarked !== false,
    createdAt: new Date().toISOString(),
    clientApproved: false,
  };
  existing.push(item);

  const progressPercent =
    payload.progressPercent !== undefined
      ? Math.max(0, Math.min(100, Number(payload.progressPercent)))
      : Math.max(order.progressPercent, COMMISSION_STATUSES[stage].defaultProgress);

  const updated = await prisma.commissionOrder.update({
    where: { id: orderId },
    data: {
      wipUpdates: JSON.stringify(existing),
      status: stage,
      progressPercent,
      startedAt: order.startedAt || new Date(),
    },
    include: {
      artist: { include: { user: { select: { id: true, username: true, avatarUrl: true } } } },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      service: { select: { id: true, title: true, category: true, deliveryDays: true } },
      review: {
        include: { client: { select: { id: true, username: true, displayName: true, avatarUrl: true } } },
      },
    },
  });

  await prisma.notification
    .create({
      data: {
        userId: order.clientId,
        type: NOTIFICATION_TYPES.COMMISSION_WIP,
        title: `🖌️ Nuevo avance (${COMMISSION_STATUSES[stage].shortLabel})`,
        message: `${order.artist.displayName} subió un avance de "${order.title}": ${item.note.slice(0, 120)}`,
        referenceId: order.id,
      },
    })
    .catch(() => {});

  return formatPrivateOrder(updated);
}

export async function approveWipUpdate(clientUserId: string, orderId: string, wipId: string) {
  const order = await prisma.commissionOrder.findUnique({
    where: { id: orderId },
    include: { artist: { select: { userId: true } }, client: { select: { username: true } } },
  });
  if (!order) throw new AppError('Pedido no encontrado', 404);
  if (order.clientId !== clientUserId) {
    throw new AppError('Solo el cliente puede aprobar avances de este pedido.', 403);
  }

  const wips = safeParseJson<WipUpdateItem[]>(order.wipUpdates, []);
  const target = wips.find((w) => w.id === wipId);
  if (!target) throw new AppError('Avance no encontrado', 404);
  target.clientApproved = true;

  const updated = await prisma.commissionOrder.update({
    where: { id: orderId },
    data: { wipUpdates: JSON.stringify(wips) },
    include: {
      artist: { include: { user: { select: { id: true, username: true, avatarUrl: true } } } },
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      service: { select: { id: true, title: true, category: true, deliveryDays: true } },
      review: {
        include: { client: { select: { id: true, username: true, displayName: true, avatarUrl: true } } },
      },
    },
  });

  await prisma.notification
    .create({
      data: {
        userId: order.artist.userId,
        type: NOTIFICATION_TYPES.COMMISSION_UPDATE,
        title: '✅ Avance aprobado',
        message: `@${order.client.username} aprobó un avance (${COMMISSION_STATUSES[target.stage].shortLabel}) en "${order.title}".`,
        referenceId: order.id,
      },
    })
    .catch(() => {});

  return formatPrivateOrder(updated);
}

export async function createReview(clientUserId: string, orderId: string, payload: any) {
  const order = await prisma.commissionOrder.findUnique({
    where: { id: orderId },
    include: { artist: { select: { id: true, userId: true } }, review: true, client: { select: { username: true } } },
  });
  if (!order) throw new AppError('Pedido no encontrado', 404);
  if (order.clientId !== clientUserId) {
    throw new AppError('Solo el cliente de este pedido puede dejar una reseña.', 403);
  }
  if (order.status !== 'COMPLETED') {
    throw new AppError('Solo puedes reseñar una comisión completada.', 400);
  }
  if (order.review) {
    throw new AppError('Ya dejaste una reseña para esta comisión.', 409);
  }

  const showcaseImageUrl = validateOptionalUrl(payload.showcaseImageUrl, 'imagen de muestra');
  const rating = Math.max(1, Math.min(5, Math.round(Number(payload.rating))));

  const review = await prisma.commissionReview.create({
    data: {
      orderId: order.id,
      artistId: order.artist.id,
      clientId: clientUserId,
      rating,
      comment: payload.comment ? sanitizeString(payload.comment) : null,
      showcaseImageUrl,
    },
    include: {
      client: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
    },
  });

  await prisma.notification
    .create({
      data: {
        userId: order.artist.userId,
        type: NOTIFICATION_TYPES.COMMISSION_REVIEW,
        title: `⭐ Nueva reseña (${rating}/5)`,
        message: `@${order.client.username} valoró tu trabajo en "${order.title}".`,
        referenceId: order.id,
      },
    })
    .catch(() => {});

  return formatReview(review);
}

export async function adminUpdateArtist(
  artistId: string,
  payload: { isVerified?: boolean; isFeatured?: boolean; isHidden?: boolean }
) {
  const artist = await prisma.artistProfile.findUnique({ where: { id: artistId } });
  if (!artist) throw new AppError('Perfil de artista no encontrado', 404);
  const updated = await prisma.artistProfile.update({
    where: { id: artistId },
    data: {
      ...(payload.isVerified !== undefined ? { isVerified: Boolean(payload.isVerified) } : {}),
      ...(payload.isFeatured !== undefined ? { isFeatured: Boolean(payload.isFeatured) } : {}),
      ...(payload.isHidden !== undefined ? { isHidden: Boolean(payload.isHidden) } : {}),
    },
  });
  return updated;
}
