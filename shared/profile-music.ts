// ============================================================
// Profile Music (Spotify & Short Uploaded Clips) — shared helpers
// Used by both backend (validation/enforcement) and frontend (UI)
// ============================================================
import { isStaffRole, hasAnyRole } from './role';

const SPOTIFY_TYPE = '(track|album|playlist|artist|show|episode)';
const SPOTIFY_ID = '[0-9A-Za-z]{22}';

// Matches: https://open.spotify.com/track/ID, .../intl-es/track/ID, with optional query string
const WEB_URL_RE = new RegExp(
  `^https?:\\/\\/open\\.spotify\\.com\\/(?:intl-[a-zA-Z-]+\\/)?${SPOTIFY_TYPE}\\/(${SPOTIFY_ID})(\\?[\\s\\S]*)?$`
);
// Matches: spotify:track:ID
const URI_RE = new RegExp(`^spotify:${SPOTIFY_TYPE}:(${SPOTIFY_ID})$`);

const PROFILE_AUDIO_LOCAL_RE = /^\/uploads\/audio\/[a-zA-Z0-9._-]+\.(mp3|ogg|wav|m4a|webm)$/i;
const PROFILE_AUDIO_CLOUDINARY_RE =
  /^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/(?:video|raw)\/upload\/(?:v\d+\/)?[a-zA-Z0-9/_-]+\.(mp3|ogg|wav|m4a|webm)(\?[\s\S]*)?$/i;

const TITLE_HASH_RE = /#title=([^#]*)$/i;
const MAX_TITLE_LEN = 60;

/**
 * Separates a stored `profileMusic` value into its clean URL and optional custom title
 * encoded as a `#title=...` URL fragment (no DB migration required).
 */
export const parseProfileMusic = (raw?: string | null): { url: string | null; title: string | null } => {
  if (!raw) return { url: null, title: null };
  const trimmed = raw.trim();
  if (!trimmed) return { url: null, title: null };

  const match = trimmed.match(TITLE_HASH_RE);
  if (!match) return { url: trimmed, title: null };

  const cleanUrl = trimmed.slice(0, match.index).trim() || null;
  let title: string | null = null;
  try {
    const decoded = decodeURIComponent(match[1]).trim().slice(0, MAX_TITLE_LEN);
    title = decoded || null;
  } catch {
    title = null;
  }
  return { url: cleanUrl, title };
};

/**
 * Encodes a clean music URL plus an optional display title as `url#title=...`.
 */
export const formatProfileMusic = (url: string, title?: string | null): string => {
  const cleanUrl = parseProfileMusic(url).url || url.trim();
  const cleanTitle = (title || '').trim().slice(0, MAX_TITLE_LEN);
  if (!cleanTitle) return cleanUrl;
  return `${cleanUrl}#title=${encodeURIComponent(cleanTitle)}`;
};

export const isSpotifyUrl = (url?: string | null): boolean => {
  const clean = parseProfileMusic(url).url;
  if (!clean) return false;
  return WEB_URL_RE.test(clean) || URI_RE.test(clean);
};

export const isProfileAudioUrl = (url?: string | null): boolean => {
  const clean = parseProfileMusic(url).url;
  if (!clean || clean.includes('..')) return false;
  return PROFILE_AUDIO_LOCAL_RE.test(clean) || PROFILE_AUDIO_CLOUDINARY_RE.test(clean);
};

/**
 * Converts any Spotify share URL / URI into an embeddable widget URL:
 *   https://open.spotify.com/track/{id}?si=...  -> https://open.spotify.com/embed/track/{id}
 *   spotify:track:{id}                          -> https://open.spotify.com/embed/track/{id}
 * Returns null when the input is not a valid Spotify link.
 */
export const toSpotifyEmbedUrl = (url?: string | null): string | null => {
  const clean = parseProfileMusic(url).url;
  if (!clean) return null;

  const webMatch = clean.match(WEB_URL_RE);
  if (webMatch) {
    return `https://open.spotify.com/embed/${webMatch[1]}/${webMatch[2]}`;
  }
  const uriMatch = clean.match(URI_RE);
  if (uriMatch) {
    return `https://open.spotify.com/embed/${uriMatch[1]}/${uriMatch[2]}`;
  }
  return null;
};

const SPOTIFY_EMBED_HEIGHTS: Record<string, number> = {
  track: 80,
  episode: 152,
  show: 152,
  album: 152,
  playlist: 152,
  artist: 152,
};

/**
 * Compact iframe height (px) for a given Spotify embed URL.
 */
export const getSpotifyEmbedHeight = (embedUrl?: string | null): number => {
  if (!embedUrl) return 80;
  const match = embedUrl.match(/\/embed\/(track|album|playlist|artist|show|episode)\//);
  return match ? SPOTIFY_EMBED_HEIGHTS[match[1]] ?? 80 : 80;
};

// ── Premium eligibility ─────────────────────────────────────
const MUSIC_PLANS = ['ASTRO', 'NOVA', 'STELLAR', 'ESTELAR', 'PREMIUM', 'VIP'];
const MUSIC_ROLES = ['VTUBER', 'STREAMER', 'MAID', 'ARTIST', 'CLIPPER', 'PARTNER', 'STAFF', 'MODERATOR', 'MOD', 'ADMIN', 'OWNER'];

export const canUseProfileMusic = (plan?: string | null, role?: string | null): boolean => {
  if (plan && MUSIC_PLANS.includes(plan)) return true;
  if (isStaffRole(role)) return true;
  return hasAnyRole(role, MUSIC_ROLES);
};
