import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import dns from 'dns/promises';
import net from 'net';
import { optimizeImage, isAnimatedBuffer, CropOptions } from '../../lib/media-engine';
import { ioContext } from '../../websocket/socket.server';
import prisma from '../../database/prisma';
import { PLATFORM_PLANS, getEffectivePlan } from '../subscriptions/platform-subscriptions.service';
import { canUseBannerImage, canUseBannerGif, canUseAvatarGif, canUseProfileMusic } from '@gremio-estelar/shared';
import cloudinary from '../../lib/cloudinary';

// Allowed MIME types
const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

// File filter
const fileFilter = (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  if (ALLOWED_MIMES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Formato no soportado. Usa JPEG, PNG, WebP o GIF.'));
  }
};

// Use memory storage so we can send the buffer directly to the Media Engine
const memoryStorage = multer.memoryStorage();

export const uploadImage = multer({
  storage: memoryStorage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE },
}).single('image');

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/webm',
]);
const MAX_AUDIO_SIZE = 3 * 1024 * 1024; // 3 MB (clips cortos)

export const uploadAudio = multer({
  storage: memoryStorage,
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_AUDIO_MIMES.has((file.mimetype || '').toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Formato de audio no soportado. Usa MP3, OGG, WAV o M4A.'));
    }
  },
  limits: { fileSize: MAX_AUDIO_SIZE },
}).single('audio');

function detectAudioExtension(buf: Buffer): 'mp3' | 'ogg' | 'wav' | 'm4a' | 'webm' | null {
  if (buf.length < 12) return null;
  // MP3 (ID3 tag or MPEG frame sync)
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'mp3';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'mp3';
  // OGG
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
  // WAV (RIFF....WAVE)
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'wav';
  // M4A / MP4 (....ftyp)
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a';
  // WebM (EBML header)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  return null;
}

// ─── Non-blocking optimization helpers ────────────────

interface PendingUpload {
  id: string;
  userId: string;
  status: 'processing' | 'ready' | 'error';
  url?: string;
  error?: string;
}

// In-memory store for pending uploads (could be moved to Redis later)
const pendingUploads = new Map<string, PendingUpload>();
const PENDING_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes
const PENDING_MAX_SIZE = 1000;

// Auto-cleanup stale entries every 5 minutes to prevent memory leaks
const cleanupInterval = setInterval(() => {
  const cutoff = Date.now() - PENDING_MAX_AGE_MS;
  for (const [id, _upload] of pendingUploads) {
    // Upload IDs start with a timestamp: "1690000000000-abc123"
    const ts = parseInt(id.split('-')[0], 10);
    if (!isNaN(ts) && ts < cutoff) {
      pendingUploads.delete(id);
    }
  }
}, PENDING_MAX_AGE_MS);
if (cleanupInterval.unref) cleanupInterval.unref();

/**
 * Inserta un upload pendiente acotando el tamaño del mapa: si ya hay
 * PENDING_MAX_SIZE entradas, se descarta la más antigua para evitar un
 * crecimiento de memoria sin límite si el cliente nunca hace poll.
 */
function setPendingUpload(upload: PendingUpload) {
  if (pendingUploads.size >= PENDING_MAX_SIZE) {
    const oldest = pendingUploads.keys().next().value;
    if (oldest !== undefined) pendingUploads.delete(oldest);
  }
  pendingUploads.set(upload.id, upload);
}

// ─── Upload handlers ──────────────────────────────────

// Helper: common upload flow
async function handleUpload(
  req: Request,
  res: Response,
  next: NextFunction,
  folder: string,
  options: { maxWidth?: number; quality?: number; keepAnimation?: boolean } = {}
) {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No se seleccionó ninguna imagen.' });
      return;
    }

    const user = (req as any).user;
    const isGif = req.file.mimetype === 'image/gif' || isAnimatedBuffer(req.file.buffer);
    const isBanner = folder === 'banners' || folder === 'banner';

    // ── Beneficios de banner e imagen animada (GIF) según plan/rol ──
    if (isBanner && !canUseBannerImage(user?.plan, user?.role)) {
      res.status(403).json({
        status: 'error',
        message: 'Las imágenes de banner son exclusivas de miembros con Plan Astro o superior y Creadores.',
      });
      return;
    }

    // Restringir GIFs según el beneficio prometido de cada plan:
    //  - Avatares/posts/general: GIF con ASTRO+ ✓
    //  - Banners: GIF solo a partir de NOVA (el plan promete "Banner GIF animado")
    if (isGif && folder !== 'pets' && folder !== 'stickers') {
      if (isBanner) {
        if (!canUseBannerGif(user?.plan, user?.role)) {
          res.status(403).json({
            status: 'error',
            message: 'Los banners animados (GIF) son exclusivos de los Planes Nova Pro y Stellar Elite.',
          });
          return;
        }
      } else if (!canUseAvatarGif(user?.plan, user?.role)) {
        res.status(403).json({
          status: 'error',
          message: 'Usar GIFs es una función exclusiva para miembros Premium (Plan Astro o superior).',
        });
        return;
      }
    }

    // Parse optional crop metadata sent from ImageCropperModal
    let parsedCrop: CropOptions | undefined;
    if (req.body?.crop) {
      try {
        const raw = typeof req.body.crop === 'string' ? JSON.parse(req.body.crop) : req.body.crop;
        if (raw && typeof raw === 'object' && Number.isFinite(Number(raw.width)) && Number.isFinite(Number(raw.height))) {
          parsedCrop = {
            x: Math.max(0, Math.min(1, Number(raw.x) || 0)),
            y: Math.max(0, Math.min(1, Number(raw.y) || 0)),
            width: Math.max(0.01, Math.min(1, Number(raw.width))),
            height: Math.max(0.01, Math.min(1, Number(raw.height))),
            rotation: Number.isFinite(Number(raw.rotation)) ? Number(raw.rotation) : 0,
            flipH: Boolean(raw.flipH),
            flipV: Boolean(raw.flipV),
            outputWidth: Number.isFinite(Number(raw.outputWidth)) ? Number(raw.outputWidth) : undefined,
            outputHeight: Number.isFinite(Number(raw.outputHeight)) ? Number(raw.outputHeight) : undefined,
          };
        }
      } catch {
        parsedCrop = undefined;
      }
    }

    // ── Límite diario de imágenes en publicaciones (beneficio del plan) ──
    // maxImagesPerDay: FREE=20, ASTRO/NOVA=100, STELLAR=500.
    // Se cuentan las publicaciones con imagen creadas hoy (UTC) por el usuario.
    const isPostImage = folder === 'posts' || folder === 'general';
    if (isPostImage && user?.id) {
      const planLimit = PLATFORM_PLANS[getEffectivePlan(user.plan, user.role)]?.maxImagesPerDay ?? 20;
      const startOfUtcDay = new Date();
      startOfUtcDay.setUTCHours(0, 0, 0, 0);
      const usedToday = await prisma.post.count({
        where: {
          userId: user.id,
          mediaUrl: { not: null },
          createdAt: { gte: startOfUtcDay },
        },
      });
      if (usedToday >= planLimit) {
        res.status(403).json({
          status: 'error',
          message: `Alcanzaste el límite diario de ${planLimit} imágenes en publicaciones. Vuelve mañana o mejora tu plan en /premium.`,
        });
        return;
      }
    }

    // Generate a unique upload ID for tracking
    const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const result = await optimizeImage(req.file.buffer, {
      folder,
      keepAnimation: isGif && options.keepAnimation !== false,
      maxWidth: options.maxWidth,
      quality: options.quality,
      mimeType: req.file.mimetype,
      crop: parsedCrop,
    });

    if (result.status === 'ok' && result.url) {
      setPendingUpload({
        id: uploadId,
        userId: user?.id ?? '',
        status: 'ready',
        url: result.url,
      });

      if (user?.id) {
        ioContext.instance?.to(`user:${user.id}`).emit('media:ready', {
          id: uploadId,
          url: result.url,
          format: result.format,
          size_bytes: result.size_bytes,
          animated: result.animated,
        });
      }

      res.json({
        status: 'ok',
        id: uploadId,
        url: result.url,
        filename: req.file.originalname,
      });
    } else {
      res.status(500).json({ status: 'error', message: result.error || 'Error al procesar la imagen.' });
    }
  } catch (err) {
    next(err);
  }
}

// Upload avatar handler
export const handleUploadAvatar = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'avatars', { maxWidth: 512, quality: 85 });
};

// Upload banner handler
export const handleUploadBanner = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'banners', { maxWidth: 1920, quality: 82 });
};

// Upload guild chat image handler
export const handleUploadGuildImage = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'guild', { maxWidth: 1200, quality: 80 });
};

// Upload post image handler
export const handleUploadPostImage = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'posts', { maxWidth: 1200, quality: 80 });
};

// Upload sticker/emoji image handler
export const handleUploadSticker = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'stickers', { maxWidth: 512, quality: 85 });
};

// Upload cafe image (logo / banner) handler
export const handleUploadCafeImage = async (req: Request, res: Response, next: NextFunction) => {
  const type = (req.query.type as string) || 'logo';
  const folder = type === 'banner' ? 'cafe-banners' : 'cafe-logos';
  const maxWidth = type === 'banner' ? 1920 : 512;
  await handleUpload(req, res, next, folder, { maxWidth, quality: 80 });
};

// Upload pet image/GIF handler (STELLAR or ADMIN only)
export const handleUploadPetImage = async (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  const effectivePlan = getEffectivePlan(user?.plan, user?.role);
  if (effectivePlan !== 'STELLAR') {
    res.status(403).json({
      status: 'error',
      message: 'La subida de imágenes de mascota es exclusiva de miembros Stellar Elite.',
    });
    return;
  }
  await handleUpload(req, res, next, 'pets', { maxWidth: 1024, quality: 90 });
};

// Upload general image handler
export const handleUploadGeneralImage = async (req: Request, res: Response, next: NextFunction) => {
  await handleUpload(req, res, next, 'general', { maxWidth: 1200, quality: 85 });
};


// ─── Poll endpoint for upload status (backup if no WebSocket) ───

export const handleUploadStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const upload = pendingUploads.get(id);
    if (!upload) {
      res.status(404).json({ status: 'error', message: 'Upload no encontrado.' });
      return;
    }
    const requesterId = (req as any).user?.id;
    if (upload.userId && requesterId && upload.userId !== requesterId) {
      res.status(403).json({ status: 'error', message: 'No tienes permiso para ver este upload.' });
      return;
    }
    res.json(upload);
    // Clean up after polling
    if (upload.status === 'ready' || upload.status === 'error') {
      pendingUploads.delete(id);
    }
  } catch (err) {
    next(err);
  }
};

// ─── SSRF-safe authenticated image proxy (for CORS-free cropping) ───

const MAX_PROXY_BYTES = 8 * 1024 * 1024; // 8MB

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }

  const family = net.isIP(normalized);
  if (family === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (family === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
    if (/^fe[89ab]/.test(normalized)) return true; // link-local
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function validateProxyTargetUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL inválida.');
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && !isProd)) {
    throw new Error('Solo se permiten enlaces HTTPS válidos.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Host no permitido.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Dirección IP no permitida.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('No se pudo resolver el dominio de la imagen.');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('El destino resuelve a una dirección privada no permitida.');
    }
  }

  return parsed;
}

const ALLOWED_PROXY_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const handleProxyImage = async (req: Request, res: Response) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ status: 'error', message: 'Falta el parámetro url.' });
    return;
  }

  let currentUrl: URL;
  try {
    currentUrl = await validateProxyTargetUrl(rawUrl);
  } catch (err) {
    res.status(400).json({ status: 'error', message: err instanceof Error ? err.message : 'URL no permitida.' });
    return;
  }

  try {
    let upstream: globalThis.Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      const attempt = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(12_000),
        headers: {
          Accept: 'image/jpeg,image/png,image/webp,image/gif;q=0.9,*/*;q=0.5',
          'User-Agent': 'GremioEstelar-MediaProxy/1.0',
        },
      });
      if (attempt.status >= 300 && attempt.status < 400) {
        const location = attempt.headers.get('location');
        if (!location || hop === 3) {
          res.status(502).json({ status: 'error', message: 'Demasiadas redirecciones al obtener la imagen.' });
          return;
        }
        const nextUrl = new URL(location, currentUrl).toString();
        try {
          currentUrl = await validateProxyTargetUrl(nextUrl);
        } catch (err) {
          res.status(400).json({ status: 'error', message: err instanceof Error ? err.message : 'Redirección no permitida.' });
          return;
        }
        continue;
      }
      upstream = attempt;
      break;
    }

    if (!upstream || !upstream.ok) {
      res.status(502).json({ status: 'error', message: `No se pudo descargar la imagen (${upstream?.status ?? 'sin respuesta'}).` });
      return;
    }

    const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_PROXY_MIMES.has(contentType)) {
      res.status(415).json({ status: 'error', message: 'El enlace no apunta a una imagen válida (solo JPEG, PNG, WebP o GIF).' });
      return;
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > MAX_PROXY_BYTES) {
      res.status(413).json({ status: 'error', message: 'La imagen supera el límite permitido (8MB).' });
      return;
    }

    const reader = upstream.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_PROXY_BYTES) {
            await reader.cancel().catch(() => {});
            res.status(413).json({ status: 'error', message: 'La imagen supera el límite permitido (8MB).' });
            return;
          }
          chunks.push(value);
        }
      }
    } else {
      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > MAX_PROXY_BYTES) {
        res.status(413).json({ status: 'error', message: 'La imagen supera el límite permitido (8MB).' });
        return;
      }
      chunks.push(new Uint8Array(arrayBuf));
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(Buffer.concat(chunks));
  } catch (err) {
    res.status(502).json({
      status: 'error',
      message: err instanceof Error ? `Error al obtener la imagen: ${err.message}` : 'Error al obtener la imagen.',
    });
  }
};

// Upload short profile ambient audio (Premium ASTRO+/NOVA/STELLAR, Creators & Staff only)
export const handleUploadProfileAudio = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    if (!canUseProfileMusic(user?.plan, user?.role)) {
      res.status(403).json({
        status: 'error',
        message: 'El audio personalizado de perfil es exclusivo de planes Premium (Astro o superior), Creadores y Staff.',
      });
      return;
    }

    if (!req.file || !req.file.buffer) {
      res.status(400).json({ status: 'error', message: 'No se seleccionó ningún archivo de audio.' });
      return;
    }

    const ext = detectAudioExtension(req.file.buffer);
    if (!ext) {
      res.status(400).json({ status: 'error', message: 'El archivo no parece un audio válido (usa MP3, OGG, WAV o M4A).' });
      return;
    }

    const filename = `audio-${user.id}-${Date.now()}.${ext}`;
    const hasCloudinary = Boolean(
      process.env.CLOUDINARY_URL ||
      (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
    );

    if (hasCloudinary) {
      try {
        const uploaded = await new Promise<{ secure_url?: string }>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              resource_type: 'video',
              folder: 'gremio-estelar/profile-audio',
              public_id: filename.replace(/\.[^.]+$/, ''),
              format: ext,
              overwrite: true,
            },
            (err, result) => {
              if (err) reject(err);
              else resolve(result || {});
            }
          );
          stream.end(req.file!.buffer);
        });
        if (uploaded?.secure_url) {
          res.json({ status: 'ok', url: uploaded.secure_url, filename });
          return;
        }
      } catch (cloudErr) {
        console.warn('[UploadAudio] Cloudinary fallback to local disk:', cloudErr);
      }
    }

    const audioDir = path.join(__dirname, '..', '..', '..', 'uploads', 'audio');
    if (!fs.existsSync(audioDir)) {
      fs.mkdirSync(audioDir, { recursive: true });
    }
    fs.writeFileSync(path.join(audioDir, filename), req.file.buffer);
    res.json({ status: 'ok', url: `/uploads/audio/${filename}`, filename });
  } catch (err) {
    next(err);
  }
};
