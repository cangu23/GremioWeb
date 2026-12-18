'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { CropMetadata } from '@/lib/hooks/useSocketMedia';
import { getAccessToken } from '@/lib/api';

export type { CropMetadata };

interface ImageCropperModalProps {
  isOpen: boolean;
  imageSrc: string | null;
  cropType: 'avatar' | 'banner' | 'free';
  title?: string;
  isGif?: boolean;
  onCropComplete: (croppedBlob: Blob, cropMeta?: CropMetadata) => void | Promise<void>;
  onClose: () => void;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

export default function ImageCropperModal({
  isOpen,
  imageSrc,
  cropType,
  title = 'Editar Imagen',
  isGif: isGifProp,
  onCropComplete,
  onClose,
}: ImageCropperModalProps) {
  const [mounted, setMounted] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(640);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [loadingImage, setLoadingImage] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);

  const imageRef = useRef<HTMLImageElement | null>(null);
  const proxyObjectUrlRef = useRef<string | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    setMounted(true);
    const updateSize = () => setViewportWidth(window.innerWidth);
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev || '';
    };
  }, [isOpen]);

  // Detect GIF reliably
  const isGif = Boolean(
    isGifProp ||
      (imageSrc &&
        (imageSrc.toLowerCase().split('?')[0].endsWith('.gif') ||
          imageSrc.startsWith('data:image/gif') ||
          imageSrc.toLowerCase().includes('/gif/') ||
          imageSrc.toLowerCase().includes('f_gif')))
  );

  // Responsive frame dimensions matching target aspect ratio
  const targetAspect = cropType === 'avatar' ? 1 : cropType === 'banner' ? 3 : 1.5;
  const maxFrameW = Math.min(cropType === 'banner' ? 480 : 310, Math.max(220, viewportWidth - 88));
  const frameWidth = maxFrameW;
  const frameHeight = Math.round(frameWidth / targetAspect);

  const outW = cropType === 'banner' ? 1200 : cropType === 'avatar' ? 512 : 900;
  const outH = cropType === 'banner' ? 400 : cropType === 'avatar' ? 512 : 600;

  // Reset transforms and load an untainted image (direct CORS first, authenticated proxy fallback for remote URLs)
  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    let cancelled = false;

    const cleanupProxyUrl = () => {
      if (proxyObjectUrlRef.current) {
        URL.revokeObjectURL(proxyObjectUrlRef.current);
        proxyObjectUrlRef.current = null;
      }
    };

    cleanupProxyUrl();
    setZoom(1);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setPan({ x: 0, y: 0 });
    setLoadError(false);
    setActionError(null);
    setProcessing(false);
    setLoadingImage(true);
    setNaturalSize({ w: 0, h: 0 });
    imageRef.current = null;
    setResolvedSrc(imageSrc);

    const isLocalSource = imageSrc.startsWith('blob:') || imageSrc.startsWith('data:');

    const loadHtmlImage = (src: string, withCors: boolean) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        if (withCors) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = src;
      });

    (async () => {
      try {
        if (isLocalSource) {
          const img = await loadHtmlImage(imageSrc, false);
          if (cancelled) return;
          imageRef.current = img;
          setResolvedSrc(imageSrc);
          setNaturalSize({ w: img.naturalWidth || outW, h: img.naturalHeight || outH });
          setLoadingImage(false);
          return;
        }

        // Remote URL: try direct CORS first so canvas stays untainted
        try {
          const img = await loadHtmlImage(imageSrc, true);
          if (cancelled) return;
          imageRef.current = img;
          setResolvedSrc(imageSrc);
          setNaturalSize({ w: img.naturalWidth || outW, h: img.naturalHeight || outH });
          setLoadingImage(false);
          return;
        } catch {
          // Fallback to authenticated backend image proxy to avoid CORS canvas tainting
          const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || '/api';
          const token = getAccessToken();
          const res = await fetch(`${baseUrl}/uploads/proxy?url=${encodeURIComponent(imageSrc)}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            credentials: 'include',
          });
          if (!res.ok) {
            throw new Error(`Proxy HTTP ${res.status}`);
          }
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);
          if (cancelled) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          proxyObjectUrlRef.current = objectUrl;
          const img = await loadHtmlImage(objectUrl, false);
          if (cancelled) return;
          imageRef.current = img;
          setResolvedSrc(objectUrl);
          setNaturalSize({ w: img.naturalWidth || outW, h: img.naturalHeight || outH });
          setLoadingImage(false);
        }
      } catch {
        if (!cancelled) {
          setLoadingImage(false);
          setLoadError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanupProxyUrl();
    };
  }, [isOpen, imageSrc, cropType, outW, outH]);

  // Compute cover base dimensions accounting for 90°/270° rotation
  const isSwapped = rotation % 180 !== 0;
  const natW = naturalSize.w || outW;
  const natH = naturalSize.h || outH;
  const effW = isSwapped ? natH : natW;
  const effH = isSwapped ? natW : natH;
  const effAspect = effW / effH;

  let baseW: number;
  let baseH: number;
  if (effAspect > targetAspect) {
    baseH = frameHeight;
    baseW = baseH * effAspect;
  } else {
    baseW = frameWidth;
    baseH = baseW / effAspect;
  }

  const dispW = baseW * zoom;
  const dispH = baseH * zoom;

  const clampPan = useCallback(
    (nextX: number, nextY: number) => {
      const maxPanX = Math.max(40, (dispW - frameWidth) / 2 + 40);
      const maxPanY = Math.max(40, (dispH - frameHeight) / 2 + 40);
      return {
        x: Math.max(-maxPanX, Math.min(maxPanX, nextX)),
        y: Math.max(-maxPanY, Math.min(maxPanY, nextY)),
      };
    },
    [dispW, dispH, frameWidth, frameHeight]
  );

  // Dragging / Pan handling
  const handleMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    if (processing) return;
    setIsDragging(true);
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    dragStartRef.current = { x: clientX, y: clientY };
    panStartRef.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDragging || processing) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const dx = clientX - dragStartRef.current.x;
    const dy = clientY - dragStartRef.current.y;
    setPan(clampPan(panStartRef.current.x + dx, panStartRef.current.y + dy));
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleWheel = (e: React.WheelEvent) => {
    if (processing) return;
    e.preventDefault();
    setZoom((prev) => {
      const next = e.deltaY < 0 ? Math.min(prev + 0.12, 3.5) : Math.max(prev - 0.12, 0.75);
      return Number(next.toFixed(2));
    });
  };

  // Compute exact normalized CropMetadata matching the preview
  const computeCropMetadata = (): CropMetadata => {
    const relLeft = 0.5 - (frameWidth / 2 + pan.x) / dispW;
    const relTop = 0.5 - (frameHeight / 2 + pan.y) / dispH;
    const relWidth = frameWidth / dispW;
    const relHeight = frameHeight / dispH;

    const nx = Math.max(0, Math.min(0.99, relLeft));
    const ny = Math.max(0, Math.min(0.99, relTop));
    const nw = Math.max(0.01, Math.min(1 - nx, relWidth));
    const nh = Math.max(0.01, Math.min(1 - ny, relHeight));

    return {
      x: Number(nx.toFixed(5)),
      y: Number(ny.toFixed(5)),
      width: Number(nw.toFixed(5)),
      height: Number(nh.toFixed(5)),
      rotation: ((rotation % 360) + 360) % 360,
      flipH,
      flipV,
      outputWidth: outW,
      outputHeight: outH,
    };
  };

  // Preserve animated GIF and optionally apply non-destructive crop metadata on backend/media-engine
  const handleGifSubmit = async (withCrop: boolean) => {
    const activeUrl = resolvedSrc || imageSrc;
    if (!activeUrl) return;
    setActionError(null);
    setProcessing(true);
    try {
      const res = await fetch(activeUrl);
      if (!res.ok) {
        throw new Error('No se pudo leer el archivo GIF. Intenta subirlo nuevamente desde tu dispositivo.');
      }
      const blob = await res.blob();
      const gifBlob = new Blob([blob], { type: 'image/gif' });
      const meta = withCrop ? computeCropMetadata() : undefined;
      await onCropComplete(gifBlob, meta);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo guardar el ajuste del GIF. Intenta subirlo desde tu dispositivo.'
      );
    } finally {
      setProcessing(false);
    }
  };

  // Export cropped static WebP (with PNG fallback) matching the exact preview math
  const handleExportStatic = async () => {
    if (!imageSrc) return;
    setActionError(null);
    setProcessing(true);
    try {
      const img = imageRef.current;
      if (!img) {
        if (isGif) {
          await handleGifSubmit(false);
          return;
        }
        throw new Error('La imagen aún está cargando o no pudo procesarse. Vuelve a intentarlo.');
      }

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = outW;
      exportCanvas.height = outH;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo inicializar el editor gráfico.');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#0f0e1c';
      ctx.fillRect(0, 0, outW, outH);

      const scaleFactor = outW / frameWidth;
      ctx.save();
      ctx.translate(outW / 2 + pan.x * scaleFactor, outH / 2 + pan.y * scaleFactor);
      ctx.scale(zoom, zoom);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

      const unrotW = (isSwapped ? baseH : baseW) * scaleFactor;
      const unrotH = (isSwapped ? baseW : baseH) * scaleFactor;
      ctx.drawImage(img, -unrotW / 2, -unrotH / 2, unrotW, unrotH);
      ctx.restore();

      let blob = await canvasToBlob(exportCanvas, 'image/webp', 0.92);
      if (!blob) {
        blob = await canvasToBlob(exportCanvas, 'image/png');
      }
      if (!blob) {
        throw new Error('No se pudo exportar la imagen recortada por restricciones del navegador (CORS). Intenta subir la imagen desde tu dispositivo.');
      }

      await onCropComplete(blob, computeCropMetadata());
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo guardar el recorte. Intenta subir la imagen desde tu dispositivo.'
      );
    } finally {
      setProcessing(false);
    }
  };

  if (!isOpen || !imageSrc || !mounted || typeof document === 'undefined') return null;

  const imgCssW = isSwapped ? baseH : baseW;
  const imgCssH = isSwapped ? baseW : baseH;
  const previewSrc = resolvedSrc || imageSrc;

  return createPortal(
    <div
      onClick={() => {
        if (!processing) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        backgroundColor: 'rgba(4, 4, 12, 0.88)',
        backdropFilter: 'blur(12px)',
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        animation: 'fadeIn 0.2s ease-out',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '580px',
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          margin: 'auto',
          background: 'linear-gradient(180deg, #17162c 0%, #10101f 100%)',
          border: '1px solid rgba(139, 92, 246, 0.25)',
          borderRadius: '22px',
          boxShadow: '0 24px 70px rgba(0,0,0,0.75), 0 0 40px rgba(139, 92, 246, 0.14)',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeInUp 0.22s ease-out',
        }}
      >
        {/* HEADER */}
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: '#fff' }}>
                {title}
              </h3>
              {isGif && (
                <span
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: 'linear-gradient(135deg, rgba(236,72,153,0.28), rgba(139,92,246,0.28))',
                    border: '1px solid rgba(244,114,182,0.45)',
                    color: '#f9a8d4',
                    letterSpacing: '0.04em',
                  }}
                >
                  GIF ANIMADO
                </span>
              )}
            </div>
            <span style={{ fontSize: '0.76rem', color: 'rgba(226,232,240,0.65)' }}>
              {cropType === 'avatar'
                ? 'Arrastra, haz zoom o gira para encuadrar tu avatar (1:1)'
                : cropType === 'banner'
                  ? 'Arrastra, haz zoom o gira para encuadrar tu banner (3:1)'
                  : 'Ajusta el encuadre de tu imagen'}
            </span>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            aria-label="Cerrar editor"
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: '#cbd5e1',
              borderRadius: '50%',
              width: '34px',
              height: '34px',
              cursor: processing ? 'not-allowed' : 'pointer',
              opacity: processing ? 0.5 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>

        {/* GIF NOTICE BANNER */}
        {isGif && (
          <div
            style={{
              padding: '9px 20px',
              background: 'rgba(236,72,153,0.1)',
              borderBottom: '1px solid rgba(236,72,153,0.22)',
              color: '#f9a8d4',
              fontSize: '0.78rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>✦</span>
            <span>
              Puedes encuadrar, hacer zoom o rotar el GIF y se conservará animado al guardar.
            </span>
          </div>
        )}

        {/* INTERACTIVE PREVIEW VIEWPORT */}
        <div
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleMouseDown}
          onTouchMove={handleMouseMove}
          onTouchEnd={handleMouseUp}
          onWheel={handleWheel}
          style={{
            padding: '22px 16px',
            background: '#090913',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            cursor: processing ? 'wait' : isDragging ? 'grabbing' : 'grab',
            userSelect: 'none',
            minHeight: cropType === 'banner' ? '230px' : '340px',
            overflow: 'hidden',
            touchAction: 'none',
          }}
        >
          {loadError ? (
            <div style={{ textAlign: 'center', color: '#fca5a5', fontSize: '0.85rem', padding: '20px', maxWidth: '380px', lineHeight: 1.55 }}>
              No se pudo cargar la imagen para editarla (el enlace externo bloquea el acceso). Prueba subir el archivo nuevamente desde tu dispositivo.
            </div>
          ) : (
            <>
              {loadingImage && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'rgba(9, 9, 19, 0.55)',
                    zIndex: 5,
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      width: '28px',
                      height: '28px',
                      border: '2.5px solid rgba(255,255,255,0.16)',
                      borderTopColor: 'var(--primary)',
                      borderRadius: '50%',
                      animation: 'spin 0.8s linear infinite',
                    }}
                  />
                </div>
              )}
              <div
                style={{
                  width: `${frameWidth}px`,
                  height: `${frameHeight}px`,
                  borderRadius: cropType === 'avatar' ? '50%' : '14px',
                  border: '2px solid rgba(167, 139, 250, 0.9)',
                  boxShadow: '0 0 0 9999px rgba(5, 5, 12, 0.72), 0 0 24px rgba(139, 92, 246, 0.35)',
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewSrc}
                  alt="Vista previa de recorte"
                  draggable={false}
                  style={{
                    width: `${imgCssW}px`,
                    height: `${imgCssH}px`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    objectFit: 'fill',
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg) scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1})`,
                    transition: isDragging ? 'none' : 'transform 0.08s ease-out',
                    pointerEvents: 'none',
                    userSelect: 'none',
                    flexShrink: 0,
                  }}
                />

                {/* Subtle rule-of-thirds guide grid */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundImage:
                      'linear-gradient(to right, rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.1) 1px, transparent 1px)',
                    backgroundSize: '33.33% 33.33%',
                    opacity: isDragging ? 0.65 : 0.25,
                    transition: 'opacity 0.2s',
                    pointerEvents: 'none',
                  }}
                />
              </div>
            </>
          )}
        </div>

        {/* CONTROLS */}
        <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Zoom Slider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              disabled={processing}
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              style={miniZoomBtnStyle}
              title="Alejar"
            >
              −
            </button>
            <input
              type="range"
              min="0.75"
              max="3.5"
              step="0.05"
              value={zoom}
              disabled={processing}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
              style={miniZoomBtnStyle}
              title="Acercar"
            >
              +
            </button>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, minWidth: '44px', textAlign: 'right', color: '#e2e8f0' }}>
              {Math.round(zoom * 100)}%
            </span>
          </div>

          {/* Transform Buttons */}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={processing}
              onClick={() => setRotation((prev) => (prev + 270) % 360)}
              style={actionBtnStyle}
              title="Rotar 90° a la izquierda"
            >
              ⟲ −90°
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => setRotation((prev) => (prev + 90) % 360)}
              style={actionBtnStyle}
              title="Rotar 90° a la derecha"
            >
              ⟳ +90°
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => setFlipH((prev) => !prev)}
              style={{
                ...actionBtnStyle,
                background: flipH ? 'rgba(139,92,246,0.25)' : actionBtnStyle.background,
                borderColor: flipH ? 'rgba(139,92,246,0.6)' : 'rgba(255,255,255,0.1)',
              }}
              title="Voltear horizontalmente"
            >
              ⇄ Voltear H
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => setFlipV((prev) => !prev)}
              style={{
                ...actionBtnStyle,
                background: flipV ? 'rgba(139,92,246,0.25)' : actionBtnStyle.background,
                borderColor: flipV ? 'rgba(139,92,246,0.6)' : 'rgba(255,255,255,0.1)',
              }}
              title="Voltear verticalmente"
            >
              ⇅ Voltear V
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => {
                setZoom(1);
                setRotation(0);
                setFlipH(false);
                setFlipV(false);
                setPan({ x: 0, y: 0 });
              }}
              style={actionBtnStyle}
              title="Centrar y reiniciar ajustes"
            >
              ↺ Centrar
            </button>
          </div>

          {/* Inline Error Alert */}
          {actionError && (
            <div
              role="alert"
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                color: '#fca5a5',
                fontSize: '0.8rem',
                fontWeight: 600,
                lineHeight: 1.45,
              }}
            >
              {actionError}
            </div>
          )}

          {/* FOOTER ACTIONS */}
          <div
            style={{
              display: 'flex',
              gap: '10px',
              justifyContent: 'flex-end',
              paddingTop: '12px',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              disabled={processing}
              onClick={onClose}
              style={{
                padding: '10px 16px',
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.14)',
                background: 'transparent',
                color: '#cbd5e1',
                cursor: processing ? 'not-allowed' : 'pointer',
                opacity: processing ? 0.5 : 1,
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              Cancelar
            </button>

            {isGif ? (
              <>
                <button
                  type="button"
                  onClick={() => handleGifSubmit(false)}
                  disabled={processing || loadingImage}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.16)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#e2e8f0',
                    cursor: processing || loadingImage ? 'wait' : 'pointer',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                  }}
                >
                  Original sin recorte
                </button>
                <button
                  type="button"
                  onClick={handleExportStatic}
                  disabled={processing || loadingImage || loadError}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.16)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#e2e8f0',
                    cursor: processing || loadingImage ? 'wait' : 'pointer',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                  }}
                >
                  Guardar fijo
                </button>
                <button
                  type="button"
                  onClick={() => handleGifSubmit(true)}
                  disabled={processing || loadingImage}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
                    color: '#fff',
                    cursor: processing || loadingImage ? 'wait' : 'pointer',
                    fontSize: '0.86rem',
                    fontWeight: 800,
                    boxShadow: '0 4px 16px rgba(236,72,153,0.35)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  {processing && (
                    <span
                      style={{
                        width: '14px',
                        height: '14px',
                        border: '2px solid rgba(255,255,255,0.35)',
                        borderTopColor: '#fff',
                        borderRadius: '50%',
                        animation: 'spin 0.8s linear infinite',
                      }}
                    />
                  )}
                  {processing ? 'Guardando y aplicando...' : '✦ Aplicar ajuste (GIF)'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleExportStatic}
                disabled={processing || loadingImage || loadError}
                className="btn"
                style={{
                  padding: '10px 22px',
                  borderRadius: '10px',
                  fontSize: '0.86rem',
                  fontWeight: 700,
                  background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                  color: '#fff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                {processing && (
                  <span
                    style={{
                      width: '14px',
                      height: '14px',
                      border: '2px solid rgba(255,255,255,0.35)',
                      borderTopColor: '#fff',
                      borderRadius: '50%',
                      animation: 'spin 0.8s linear infinite',
                    }}
                  />
                )}
                {processing ? 'Guardando y aplicando...' : 'Guardar y Aplicar'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const actionBtnStyle: React.CSSProperties = {
  padding: '6px 11px',
  borderRadius: '8px',
  border: '1px solid rgba(255, 255, 255, 0.1)',
  background: 'rgba(255, 255, 255, 0.05)',
  color: '#f1f5f9',
  cursor: 'pointer',
  fontSize: '0.76rem',
  fontWeight: 600,
  transition: 'all 0.15s',
};

const miniZoomBtnStyle: React.CSSProperties = {
  width: '28px',
  height: '28px',
  borderRadius: '8px',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  background: 'rgba(255, 255, 255, 0.06)',
  color: '#fff',
  cursor: 'pointer',
  fontWeight: 800,
  fontSize: '0.95rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};
