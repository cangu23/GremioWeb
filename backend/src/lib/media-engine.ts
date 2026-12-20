import sharp from 'sharp';
import type { UploadApiResponse, UploadApiErrorResponse } from 'cloudinary';
import cloudinary from '../lib/cloudinary';

const MEDIA_ENGINE_URL = process.env.MEDIA_ENGINE_URL || 'http://localhost:8001';

// Shared internal token (optional). When set, it must match the
// MEDIA_ENGINE_TOKEN configured on the media-engine service.
const MEDIA_ENGINE_TOKEN = process.env.MEDIA_ENGINE_TOKEN || '';

export interface CropOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  outputWidth?: number;
  outputHeight?: number;
}

export interface OptimizeResult {
  status: 'ok' | 'error';
  url?: string;
  format?: string;
  size_bytes?: number;
  original_size_bytes?: number;
  width?: number;
  height?: number;
  animated?: boolean;
  error?: string;
}

/**
 * Detecta si un buffer corresponde a un GIF o WebP animado (no depende del mimetype del cliente).
 */
export function isAnimatedBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;
  // GIF87a / GIF89a
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return true;
  }
  // RIFF....WEBP con chunk ANIM
  if (
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return buffer.subarray(12, Math.min(buffer.length, 4096)).includes(Buffer.from('ANIM'));
  }
  return false;
}

export function normalizeMediaUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();

  // If already absolute URL
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // If Cloudinary returned a relative public path (e.g. "v1785537025/gremio-estelar/pets/...")
  if (trimmed.startsWith('v1') || trimmed.startsWith('v17') || trimmed.startsWith('gremio-estelar/')) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    if (cloudName) {
      return `https://res.cloudinary.com/${cloudName}/image/upload/${trimmed}`;
    }
    return trimmed;
  }

  // If local uploads relative path
  if (trimmed.startsWith('/uploads/')) {
    return trimmed;
  }

  if (trimmed.startsWith('uploads/')) {
    return `/${trimmed}`;
  }

  return trimmed;
}

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export function detectImageMime(buffer: Buffer, fallback?: string): { mime: string; ext: string } {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  if (fallback && ALLOWED_IMAGE_MIME_TO_EXT[fallback]) {
    return { mime: fallback, ext: ALLOWED_IMAGE_MIME_TO_EXT[fallback] };
  }

  return { mime: 'image/jpeg', ext: 'jpg' };
}

/**
 * Send a buffer to the Python Media Engine for optimization + R2 upload.
 * Falls back to local Sharp processing + Cloudinary if the engine is unreachable.
 */
export async function optimizeImage(
  buffer: Buffer,
  options: {
    folder: string;
    maxWidth?: number;
    quality?: number;
    keepAnimation?: boolean;
    mimeType?: string;
    crop?: CropOptions;
  }
): Promise<OptimizeResult> {
  const { folder, maxWidth = 1200, quality = 80, keepAnimation = true, mimeType, crop } = options;

  try {
    const { mime, ext } = detectImageMime(buffer, mimeType);
    const formData = new FormData();
    // Node.js Blob accepts Uint8Array (Buffer extends Uint8Array)
    const blob = new Blob([buffer as unknown as BlobPart], { type: mime });
    formData.append('image', blob, `upload.${ext}`);
    formData.append('folder', folder);
    formData.append('max_width', String(maxWidth));
    formData.append('quality', String(quality));
    formData.append('keep_animation', String(keepAnimation));
    if (crop) {
      formData.append('crop', JSON.stringify(crop));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    const headers: Record<string, string> = {};
    if (MEDIA_ENGINE_TOKEN) {
      headers['X-Internal-Token'] = MEDIA_ENGINE_TOKEN;
    }

    const res = await fetch(`${MEDIA_ENGINE_URL}/internal/optimize`, {
      method: 'POST',
      body: formData,
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!res.ok) {
      const errBody: { detail?: string } = await res.json().catch(() => ({ detail: 'Unknown error' }));
      throw new Error(`Media Engine error (${res.status}): ${errBody.detail}`);
    }

    const data: OptimizeResult = await res.json();
    const normalizedUrl = normalizeMediaUrl(data.url);
    console.log(
      `🎞️ [MediaEngine] ${folder}: ${((data.original_size_bytes || 0) / 1024).toFixed(1)}KB → ${((data.size_bytes || 0) / 1024).toFixed(1)}KB ` +
      `(${data.animated ? 'animated ' : ''}${data.format})`
    );
    return {
      ...data,
      url: normalizedUrl,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.warn(`⚠️ [MediaEngine] Engine unreachable, falling back to Sharp: ${message}`);
    return fallbackToSharp(buffer, { folder, maxWidth, quality, crop });
  }
}

/**
 * Fallback: process image with Sharp (Node.js native) and upload to Cloudinary.
 */
async function fallbackToSharp(
  buffer: Buffer,
  options: { folder: string; maxWidth: number; quality: number; crop?: CropOptions }
): Promise<OptimizeResult> {
  const { folder, maxWidth, quality, crop } = options;
  const isGif = isAnimatedBuffer(buffer);

  const maxDimension = folder.includes('logo') ? 512
    : folder.includes('banner') ? 1920
    : maxWidth;

  let compressed: Buffer;
  let format = 'webp';

  if (isGif) {
    try {
      let pipeline = sharp(buffer, { animated: true });
      if (crop?.flipH) pipeline = pipeline.flop();
      if (crop?.flipV) pipeline = pipeline.flip();
      if (crop?.rotation) pipeline = pipeline.rotate(crop.rotation);

      if (crop?.outputWidth && crop?.outputHeight) {
        const cap = Math.min(maxDimension, 1920);
        const ratio = Math.min(1, cap / Math.max(crop.outputWidth, crop.outputHeight));
        pipeline = pipeline.resize({
          width: Math.max(1, Math.round(crop.outputWidth * ratio)),
          height: Math.max(1, Math.round(crop.outputHeight * ratio)),
          fit: 'cover',
        });
      } else {
        pipeline = pipeline.resize({
          width: maxDimension,
          height: maxDimension,
          fit: 'inside',
          withoutEnlargement: true,
        });
      }

      compressed = await pipeline.gif().toBuffer();
      format = 'gif';
    } catch {
      compressed = await sharp(buffer)
        .resize({
          width: maxDimension,
          height: maxDimension,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality })
        .toBuffer();
    }
  } else if (crop) {
    const orientedBuf = await sharp(buffer).rotate().toBuffer(); // auto-orient EXIF first
    let basePipeline = sharp(orientedBuf);
    if (crop.flipH) basePipeline = basePipeline.flop();
    if (crop.flipV) basePipeline = basePipeline.flip();
    if (crop.rotation) basePipeline = basePipeline.rotate(crop.rotation);

    const transformedBuf = await basePipeline.toBuffer();
    const meta = await sharp(transformedBuf).metadata();
    const imgW = meta.width || maxDimension;
    const imgH = meta.height || maxDimension;

    const nx = Math.max(0, Math.min(1, crop.x));
    const ny = Math.max(0, Math.min(1, crop.y));
    const nw = Math.max(0.01, Math.min(1 - nx, crop.width));
    const nh = Math.max(0.01, Math.min(1 - ny, crop.height));

    const left = Math.max(0, Math.min(imgW - 1, Math.round(nx * imgW)));
    const top = Math.max(0, Math.min(imgH - 1, Math.round(ny * imgH)));
    const extractW = Math.max(1, Math.min(imgW - left, Math.round(nw * imgW)));
    const extractH = Math.max(1, Math.min(imgH - top, Math.round(nh * imgH)));

    let croppedPipeline = sharp(transformedBuf).extract({
      left,
      top,
      width: extractW,
      height: extractH,
    });

    if (crop.outputWidth && crop.outputHeight) {
      const cap = Math.min(maxDimension, 1920);
      const ratio = Math.min(1, cap / Math.max(crop.outputWidth, crop.outputHeight));
      croppedPipeline = croppedPipeline.resize({
        width: Math.max(1, Math.round(crop.outputWidth * ratio)),
        height: Math.max(1, Math.round(crop.outputHeight * ratio)),
        fit: 'cover',
      });
    } else {
      croppedPipeline = croppedPipeline.resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    compressed = await croppedPipeline.webp({ quality }).toBuffer();
  } else {
    compressed = await sharp(buffer)
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality })
      .toBuffer();
  }

  console.log(
    `📦 [Sharp Fallback] ${folder}: ${(buffer.length / 1024).toFixed(1)}KB → ${(compressed.length / 1024).toFixed(1)}KB ${isGif ? '(animated GIF)' : '(webp)'}`
  );

  try {
    const rawUrl = await new Promise<string>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: `gremio-estelar/${folder}`,
          resource_type: isGif ? 'auto' : 'image',
        },
        (error: UploadApiErrorResponse | undefined, result?: UploadApiResponse) => {
          if (error) return reject(error);
          if (!result) return reject(new Error('Cloudinary upload returned no result'));
          const outUrl = result.secure_url || result.url || result.public_id;
          resolve(outUrl);
        }
      );
      uploadStream.end(compressed);
    });

    const url = normalizeMediaUrl(rawUrl);

    return {
      status: 'ok',
      url,
      format,
      size_bytes: compressed.length,
      original_size_bytes: buffer.length,
      animated: isGif,
    };
  } catch (cloudErr: any) {
    console.warn(`⚠️ [Cloudinary] Failed to upload, saving to local disk: ${cloudErr?.message}`);
    const fs = await import('fs');
    const path = await import('path');
    const uploadsDir = path.join(__dirname, '..', '..', 'uploads', folder);
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const ext = isGif ? 'gif' : 'webp';
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const filePath = path.join(uploadsDir, fileName);
    fs.writeFileSync(filePath, compressed);

    const localUrl = `/uploads/${folder}/${fileName}`;
    return {
      status: 'ok',
      url: localUrl,
      format,
      size_bytes: compressed.length,
      original_size_bytes: buffer.length,
      animated: isGif,
    };
  }
}

/**
 * Check if the Media Engine is healthy.
 */
export async function isEngineHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${MEDIA_ENGINE_URL}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
