// ============================================================
// Plans (premium tiers) — shared helpers
// Used by the frontend to gate premium features (banner GIF,
// video banner, group DMs, animated reactions, pet, stats…).
// Mirrors backend/src/modules/subscriptions/platform-subscriptions.service.ts
// ============================================================
import { isStaffRole } from './role';

export const PLAN_RANK: Record<string, number> = { FREE: 0, ASTRO: 1, NOVA: 2, STELLAR: 3 };
export const PLAN_ORDER = ['FREE', 'ASTRO', 'NOVA', 'STELLAR'] as const;
export type PlanName = (typeof PLAN_ORDER)[number];

export const PLAN_LABELS: Record<string, string> = {
  FREE: 'Explorer (Gratis)',
  ASTRO: 'Astro',
  NOVA: 'Nova Pro',
  STELLAR: 'Stellar Elite',
};

function userHasRole(roleStr: string | null | undefined, targetRole: string): boolean {
  if (!roleStr) return false;
  return roleStr.split(',').map((r) => r.trim()).includes(targetRole);
}

/**
 * Plan efectivo para beneficios premium — UNA SOLA FUENTE DE VERDAD (frontend).
 * Solo staff real (isStaffRole) y roles VIP de pago reciben un plan elevado
 * sin pagar. VTUBER/MAID/BETA_TESTER usan su plan.
 */
export function getEffectivePlan(plan?: string | null, role?: string | null): string {
  if (isStaffRole(role) || userHasRole(role, 'VIP_STELLAR')) return 'STELLAR';
  if (userHasRole(role, 'VIP_NOVA')) return 'NOVA';
  if (userHasRole(role, 'VIP_ASTRO')) return 'ASTRO';
  return plan || 'FREE';
}

/** ¿El plan efectivo alcanza (o supera) el tier requerido? */
export function planMeetsOrExceeds(plan?: string | null, role?: string | null, required?: string | null): boolean {
  const effective = getEffectivePlan(plan, role);
  return (PLAN_RANK[effective] ?? 0) >= (PLAN_RANK[required || 'FREE'] ?? 99);
}

/** Multiplicador de XP prometido por el plan efectivo. */
export function getXpMultiplier(plan?: string | null, role?: string | null): number {
  const effective = getEffectivePlan(plan, role);
  switch (effective) {
    case 'STELLAR': return 3;
    case 'NOVA': return 2;
    case 'ASTRO': return 1.5;
    default: return 1;
  }
}

/**
 * ¿Puede el usuario subir o configurar una imagen en su banner?
 * Usuarios gratis solo pueden elegir un color sólido para su banner.
 * Imágenes de banner: Plan ASTRO o superior, o creadores/staff.
 */
export function canUseBannerImage(plan?: string | null, role?: string | null): boolean {
  if (isStaffRole(role) || userHasRole(role, 'VTUBER') || userHasRole(role, 'STREAMER') || userHasRole(role, 'MAID')) {
    return true;
  }
  return planMeetsOrExceeds(plan, role, 'ASTRO');
}

/** Label human-readable del plan efectivo. */
export function getPlanLabel(plan?: string | null, role?: string | null): string {
  const effective = getEffectivePlan(plan, role);
  return PLAN_LABELS[effective] || PLAN_LABELS.FREE;
}

export const PROFILE_BG_DEFAULT = 'linear-gradient(180deg, #16132b 0%, #0d0b1a 100%)';

export interface ProfileBgPreset {
  id: string;
  label: string;
  value: string;
  tier: 'NOVA' | 'STELLAR';
}

export const PROFILE_BG_PRESETS: ProfileBgPreset[] = [
  { id: 'nebula', label: 'NEBULA DEEP', value: PROFILE_BG_DEFAULT, tier: 'NOVA' },
  { id: 'cyber', label: 'CYBER GRID', value: 'linear-gradient(180deg, #0a1128 0%, #000411 100%)', tier: 'NOVA' },
  { id: 'crimson', label: 'CRIMSON ECLIPSE', value: 'linear-gradient(180deg, #220b16 0%, #0c0408 100%)', tier: 'NOVA' },
  { id: 'obsidian', label: 'OBSIDIAN VOID', value: 'linear-gradient(180deg, #121212 0%, #050505 100%)', tier: 'NOVA' },
  { id: 'aurora', label: 'AURORA MIST', value: 'linear-gradient(180deg, #0a1e1b 0%, #040e0d 100%)', tier: 'NOVA' },
  { id: 'imperial', label: 'ROYAL IMPERIAL', value: 'linear-gradient(180deg, #201704 0%, #0b0802 100%)', tier: 'STELLAR' },
];

/** Detecta si una URL o data-URI corresponde a una imagen animada (GIF / WebP animado). */
export function isAnimatedImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/gif')) return true;
  // Path sin query/hash termina en .gif, o incluye /gif/, f_gif, o animated=true
  const withoutHash = trimmed.split('#')[0];
  const pathPart = withoutHash.split('?')[0];
  if (pathPart.endsWith('.gif')) return true;
  if (withoutHash.includes('/gif/') || withoutHash.includes('f_gif') || /[?&]animated=true(&|$)/.test(withoutHash)) {
    return true;
  }
  return false;
}

/** ¿Puede usar GIF animado en avatar / publicaciones? (Plan ASTRO o superior) */
export function canUseAvatarGif(plan?: string | null, role?: string | null): boolean {
  return planMeetsOrExceeds(plan, role, 'ASTRO');
}

/** ¿Puede usar GIF animado en banner? (Plan NOVA o superior) */
export function canUseBannerGif(plan?: string | null, role?: string | null): boolean {
  return planMeetsOrExceeds(plan, role, 'NOVA');
}

/** ¿Puede usar partículas cósmicas en perfil/tarjeta? (Plan STELLAR) */
export function canUseProfileParticles(plan?: string | null, role?: string | null): boolean {
  return planMeetsOrExceeds(plan, role, 'STELLAR');
}

/** ¿Puede cambiar su nombre en el Gremio tras la inscripción inicial? (ASTRO+ o Staff) */
export function canChangeDisplayName(plan?: string | null, role?: string | null): boolean {
  return planMeetsOrExceeds(plan, role, 'ASTRO') || isStaffRole(role);
}

/** Devuelve el plan requerido para un fondo de tarjeta, o null si no es un preset válido. */
export function getRequiredPlanForProfileBg(bg?: string | null): 'FREE' | 'NOVA' | 'STELLAR' | null {
  if (!bg || !bg.trim() || bg.trim() === PROFILE_BG_DEFAULT) {
    return 'FREE';
  }
  const normalized = bg.trim();
  const preset = PROFILE_BG_PRESETS.find((p) => p.value === normalized);
  return preset ? preset.tier : null;
}

/** ¿Puede usar este fondo de tarjeta según su plan y rol? */
export function canUseProfileBg(plan?: string | null, role?: string | null, bg?: string | null): boolean {
  const required = getRequiredPlanForProfileBg(bg);
  if (!required) return false;
  if (required === 'FREE') return true;
  return planMeetsOrExceeds(plan, role, required);
}
