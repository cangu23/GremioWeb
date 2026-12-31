import { z } from 'zod';
import { COMMISSION_CATEGORIES } from '@gremio-estelar/shared';

const CATEGORY_IDS = COMMISSION_CATEGORIES.map((c) => c.id) as [string, ...string[]];

const extraSchema = z.object({
  label: z.string().trim().min(1, 'El nombre del extra es obligatorio').max(80),
  priceUsd: z.coerce.number().min(0, 'Precio mínimo 0').max(5000, 'Precio máximo 5000'),
});

const optionalString = (max: number) => z.string().trim().max(max).optional().nullable().or(z.literal(''));

export const upsertArtistProfileSchema = z.object({
  body: z.object({
    displayName: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(80),
    tagline: optionalString(140),
    bio: optionalString(2000),
    avatarUrl: optionalString(2048),
    bannerUrl: optionalString(2048),
    themeColor: optionalString(20),
    specialties: z.array(z.enum(CATEGORY_IDS)).max(10).optional(),
    commissionStatus: z.enum(['OPEN', 'WAITLIST', 'CLOSED']).optional(),
    totalSlots: z.coerce.number().int().min(1).max(20).optional(),
    paymentInfo: optionalString(500),
    termsOfService: optionalString(3000),
    portfolioUrls: z.array(z.string().trim().max(2048)).max(12).optional(),
    twitterUrl: optionalString(500),
    kofiUrl: optionalString(500),
    websiteUrl: optionalString(500),
    discordTag: optionalString(80),
  }),
});

export const createServiceSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3, 'El título debe tener al menos 3 caracteres').max(100),
    category: z.enum(CATEGORY_IDS).default('OTHER'),
    description: z.string().trim().min(5, 'Describe brevemente el servicio').max(1500),
    priceUsd: z.coerce.number().min(1, 'El precio mínimo es $1 USD').max(10000),
    deliveryDays: z.coerce.number().int().min(1).max(180).default(7),
    coverImageUrl: optionalString(2048),
    sampleImages: z.array(z.string().trim().max(2048)).max(6).optional(),
    extras: z.array(extraSchema).max(8).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const updateServiceSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3).max(100).optional(),
    category: z.enum(CATEGORY_IDS).optional(),
    description: z.string().trim().min(5).max(1500).optional(),
    priceUsd: z.coerce.number().min(1).max(10000).optional(),
    deliveryDays: z.coerce.number().int().min(1).max(180).optional(),
    coverImageUrl: optionalString(2048),
    sampleImages: z.array(z.string().trim().max(2048)).max(6).optional(),
    extras: z.array(extraSchema).max(8).optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  }),
});

export const createOrderSchema = z.object({
  body: z.object({
    artistId: z.string().trim().min(1, 'Falta el artista'),
    serviceId: z.string().trim().optional().nullable().or(z.literal('')),
    title: z.string().trim().min(3).max(120).optional().or(z.literal('')),
    category: z.enum(CATEGORY_IDS).optional(),
    brief: z.string().trim().min(10, 'Describe tu pedido con al menos 10 caracteres').max(2500),
    referenceUrls: z.array(z.string().trim().max(2048)).max(6).optional(),
    selectedExtras: z.array(z.union([z.string().trim().max(80), extraSchema])).max(8).optional(),
    customBudgetUsd: z.coerce.number().min(1).max(10000).optional(),
    isPublicInQueue: z.boolean().optional(),
    isAnonymousClient: z.boolean().optional(),
    creditOnProfile: z.boolean().optional(),
  }),
});

export const updateOrderStatusSchema = z.object({
  body: z.object({
    status: z
      .enum(['REQUESTED', 'ACCEPTED', 'PAID', 'SKETCH', 'IN_PROGRESS', 'REVIEW', 'COMPLETED', 'CANCELLED'])
      .optional(),
    progressPercent: z.coerce.number().int().min(0).max(100).optional(),
    paymentConfirmed: z.boolean().optional(),
    artistNote: optionalString(1000),
    finalDeliveryUrl: optionalString(2048),
    isPublicInQueue: z.boolean().optional(),
  }),
});

export const addWipUpdateSchema = z.object({
  body: z.object({
    stage: z.enum(['SKETCH', 'IN_PROGRESS', 'REVIEW']),
    note: z.string().trim().min(2, 'Escribe una nota breve del avance').max(1000),
    imageUrl: optionalString(2048),
    watermarked: z.boolean().optional(),
    progressPercent: z.coerce.number().int().min(0).max(100).optional(),
  }),
});

export const createReviewSchema = z.object({
  body: z.object({
    rating: z.coerce.number().int().min(1).max(5),
    comment: optionalString(1000),
    showcaseImageUrl: optionalString(2048),
  }),
});

export const adminUpdateArtistSchema = z.object({
  body: z.object({
    isVerified: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    isHidden: z.boolean().optional(),
  }),
});
