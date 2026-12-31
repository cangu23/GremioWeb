// ==========================================================================
// Comisiones Estelares — Shared Types, Constants & Helpers
// ==========================================================================

export const COMMISSION_CATEGORIES = [
  { id: 'LIVE2D', label: 'Modelo Live2D', icon: '✨' },
  { id: 'RIGGING', label: 'Rigging Live2D', icon: '🎭' },
  { id: 'EMOTES', label: 'Emotes', icon: '😄' },
  { id: 'ILLUSTRATION', label: 'Ilustración', icon: '🎨' },
  { id: 'OVERLAYS', label: 'Overlays & Alertas', icon: '🖥️' },
  { id: 'CHIBI', label: 'Chibi', icon: '🌸' },
  { id: 'PNGTUBER', label: 'PNGTuber', icon: '🎙️' },
  { id: 'BADGES', label: 'Insignias / Badges', icon: '🏅' },
  { id: 'ALERTS', label: 'Animaciones / Alerts', icon: '⚡' },
  { id: 'OTHER', label: 'Otro', icon: '📦' },
] as const;

export type CommissionCategory = (typeof COMMISSION_CATEGORIES)[number]['id'];

export const COMMISSION_STATUSES = {
  REQUESTED: { label: 'Solicitada', shortLabel: 'Solicitada', color: '#94a3b8', defaultProgress: 5 },
  ACCEPTED: { label: 'Aceptada · Pendiente de pago', shortLabel: 'Aceptada', color: '#38bdf8', defaultProgress: 15 },
  PAID: { label: 'Pago confirmado · En cola', shortLabel: 'En cola', color: '#22d3ee', defaultProgress: 25 },
  SKETCH: { label: 'Boceto', shortLabel: 'Boceto', color: '#a78bfa', defaultProgress: 40 },
  IN_PROGRESS: { label: 'En progreso', shortLabel: 'En progreso', color: '#f59e0b', defaultProgress: 65 },
  REVIEW: { label: 'En revisión', shortLabel: 'Revisión', color: '#f472b6', defaultProgress: 85 },
  COMPLETED: { label: 'Completada', shortLabel: 'Completada', color: '#10b981', defaultProgress: 100 },
  CANCELLED: { label: 'Cancelada', shortLabel: 'Cancelada', color: '#ef4444', defaultProgress: 0 },
} as const;

export type CommissionStatus = keyof typeof COMMISSION_STATUSES;

export const ARTIST_AVAILABILITY = {
  OPEN: { label: 'Comisiones abiertas', color: '#10b981' },
  WAITLIST: { label: 'Lista de espera', color: '#f59e0b' },
  CLOSED: { label: 'Comisiones cerradas', color: '#ef4444' },
} as const;

export type ArtistAvailabilityStatus = keyof typeof ARTIST_AVAILABILITY;

export const ARTIST_MAX_SERVICES_BY_PLAN: Record<string, number> = {
  FREE: 4,
  ASTRO: 10,
  NOVA: 20,
  STELLAR: 50,
};

export const ACTIVE_QUEUE_STATUSES: CommissionStatus[] = [
  'ACCEPTED',
  'PAID',
  'SKETCH',
  'IN_PROGRESS',
  'REVIEW',
];

export const COMMISSION_PROGRESS_STEPS: CommissionStatus[] = [
  'REQUESTED',
  'ACCEPTED',
  'PAID',
  'SKETCH',
  'IN_PROGRESS',
  'COMPLETED',
];

/**
 * Injects an automatic diagonal WIP watermark into Cloudinary image URLs.
 * Non-Cloudinary URLs are returned as-is (the UI adds a CSS watermark overlay).
 */
export function buildWatermarkedWipUrl(url: string): string {
  if (!url) return url;
  if (/l_text:/i.test(url)) return url;
  const cloudinaryPattern = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i;
  const match = url.match(cloudinaryPattern);
  if (!match) return url;
  const watermarkTransform =
    'l_text:Arial_36_bold:GREMIO%20ESTELAR%20WIP,co_white,o_38,a_-25/fl_layer_apply,g_center/';
  return `${match[1]}${watermarkTransform}${match[2]}`;
}

export interface CommissionExtra {
  label: string;
  priceUsd: number;
}

export interface WipUpdateItem {
  id: string;
  stage: 'SKETCH' | 'IN_PROGRESS' | 'REVIEW';
  note: string;
  imageUrl?: string | null;
  watermarked?: boolean;
  createdAt: string;
  clientApproved?: boolean;
}

export interface ArtistProfileDTO {
  id: string;
  userId: string;
  displayName: string;
  tagline: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  themeColor: string | null;
  specialties: string[];
  commissionStatus: ArtistAvailabilityStatus;
  totalSlots: number;
  usedSlots: number;
  completedCount: number;
  avgRating: number | null;
  reviewCount: number;
  minPriceUsd: number | null;
  termsOfService: string | null;
  portfolioUrls: string[];
  twitterUrl: string | null;
  kofiUrl: string | null;
  websiteUrl: string | null;
  discordTag: string | null;
  isVerified: boolean;
  isFeatured: boolean;
  user?: {
    id: string;
    username: string;
    role: string;
    avatarUrl: string | null;
  };
  sampleImages?: string[];
  maxServices?: number;
  activeServicesCount?: number;
  paymentInfo?: string | null;
}

export interface CommissionServiceDTO {
  id: string;
  artistId: string;
  title: string;
  category: CommissionCategory;
  description: string;
  priceUsd: number;
  currency: string;
  deliveryDays: number;
  coverImageUrl: string | null;
  sampleImages: string[];
  extras: CommissionExtra[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicQueueItemDTO {
  id: string;
  artistId: string;
  artistDisplayName?: string;
  artistAvatarUrl?: string | null;
  artistVerified?: boolean;
  title: string;
  category: CommissionCategory;
  status: CommissionStatus;
  progressPercent: number;
  isAnonymousClient: boolean;
  clientDisplayName: string;
  clientAvatarUrl: string | null;
  latestWip: {
    stage: 'SKETCH' | 'IN_PROGRESS' | 'REVIEW';
    note: string;
    imageUrl: string | null;
    watermarked: boolean;
    createdAt: string;
  } | null;
  startedAt: string | null;
  updatedAt: string;
}

export interface CommissionReviewDTO {
  id: string;
  orderId: string;
  artistId: string;
  rating: number;
  comment: string | null;
  showcaseImageUrl: string | null;
  createdAt: string;
  client: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

export interface CommissionOrderDTO {
  id: string;
  artistId: string;
  serviceId: string | null;
  clientId: string;
  title: string;
  category: CommissionCategory;
  brief: string;
  referenceUrls: string[];
  selectedExtras: CommissionExtra[];
  agreedPriceUsd: number;
  currency: string;
  status: CommissionStatus;
  progressPercent: number;
  paymentConfirmed: boolean;
  isPublicInQueue: boolean;
  isAnonymousClient: boolean;
  wipUpdates: WipUpdateItem[];
  finalDeliveryUrl: string | null;
  artistNote: string | null;
  clientNote: string | null;
  creditOnProfile: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  artist: {
    id: string;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    isVerified: boolean;
    paymentInfo: string | null;
    kofiUrl: string | null;
    user?: { id: string; username: string; avatarUrl: string | null };
  };
  client: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  service?: {
    id: string;
    title: string;
    category: CommissionCategory;
    deliveryDays: number;
  } | null;
  review?: CommissionReviewDTO | null;
}
