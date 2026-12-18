'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';

interface MediaLightboxProps {
  src: string;
  alt?: string;
  isVideo?: boolean;
  items?: string[];
  initialIndex?: number;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;
const ZOOM_STEP = 0.25;

const VIDEO_PATTERN = /\.(mp4|webm|ogg|mov)($|\?)/i;

export default function MediaLightbox({
  src,
  alt = 'Media preview',
  isVideo = false,
  items,
  initialIndex,
  onClose,
}: MediaLightboxProps) {
  const hasGallery = Boolean(items && items.length > 1);

  const resolveInitialIndex = useCallback(() => {
    if (!items || items.length === 0) return 0;
    if (typeof initialIndex === 'number' && initialIndex >= 0 && initialIndex < items.length) {
      return initialIndex;
    }
    const found = items.indexOf(src);
    return found >= 0 ? found : 0;
  }, [items, initialIndex, src]);

  const [mounted, setMounted] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(resolveInitialIndex);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStart = useRef({ x: 0, y: 0 });
  const panStart = useRef({ x: 0, y: 0 });
  const initialDistance = useRef<number | null>(null);
  const initialZoom = useRef<number>(1);
  const lastTap = useRef<number>(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setActiveIndex(resolveInitialIndex());
  }, [resolveInitialIndex]);

  const activeSrc = items && items.length > 0 ? items[activeIndex] || src : src;
  const resolvedIsVideo = (Boolean(isVideo) && activeSrc === src) || VIDEO_PATTERN.test(activeSrc);

  // Reset viewer state cleanly whenever the active media changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setHasError(false);
    setIsDragging(false);

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [activeSrc]);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(Number((prev + ZOOM_STEP).toFixed(2)), MAX_ZOOM));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => {
      const next = Math.max(Number((prev - ZOOM_STEP).toFixed(2)), MIN_ZOOM);
      if (next <= MIN_ZOOM) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const handlePrev = useCallback(() => {
    if (!items || items.length < 2) return;
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  }, [items]);

  const handleNext = useCallback(() => {
    if (!items || items.length < 2) return;
    setActiveIndex((prev) => (prev + 1) % items.length);
  }, [items]);

  // Keyboard navigation & ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasGallery) {
        handlePrev();
      } else if (e.key === 'ArrowRight' && hasGallery) {
        handleNext();
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-') {
        handleZoomOut();
      } else if (e.key === '0') {
        resetZoom();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow || 'unset';
    };
  }, [onClose, handleZoomIn, handleZoomOut, resetZoom, handlePrev, handleNext, hasGallery]);

  // Wheel zoom for images
  const handleWheel = (e: React.WheelEvent) => {
    if (resolvedIsVideo) return;
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  // Dragging / Pan handling (Mouse)
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1 || resolvedIsVideo) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY };
    panStart.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || zoom <= 1) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setPan({
      x: panStart.current.x + dx,
      y: panStart.current.y + dy,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Double click / Double tap toggles between 1x and 2x zoom
  const handleDoubleClick = (e: React.MouseEvent) => {
    if (resolvedIsVideo) return;
    e.stopPropagation();
    if (zoom > 1) {
      resetZoom();
    } else {
      setZoom(2);
      setPan({ x: 0, y: 0 });
    }
  };

  // Mobile Touch Gestures (Pinch to Zoom & Touch Pan)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (resolvedIsVideo) return;
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      initialDistance.current = dist;
      initialZoom.current = zoom;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTap.current < 320) {
        if (zoom > 1) {
          resetZoom();
        } else {
          setZoom(2);
          setPan({ x: 0, y: 0 });
        }
        lastTap.current = 0;
        return;
      }
      lastTap.current = now;

      if (zoom > 1) {
        setIsDragging(true);
        dragStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        panStart.current = { ...pan };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (resolvedIsVideo) return;
    if (e.touches.length === 2 && initialDistance.current !== null) {
      const currentDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = currentDist / initialDistance.current;
      const newZoom = Math.min(Math.max(initialZoom.current * factor, MIN_ZOOM), MAX_ZOOM);
      setZoom(newZoom);
      if (newZoom <= MIN_ZOOM) {
        setPan({ x: 0, y: 0 });
      }
    } else if (e.touches.length === 1 && isDragging && zoom > 1) {
      const dx = e.touches[0].clientX - dragStart.current.x;
      const dy = e.touches[0].clientY - dragStart.current.y;
      setPan({
        x: panStart.current.x + dx,
        y: panStart.current.y + dy,
      });
    }
  };

  const handleTouchEnd = () => {
    initialDistance.current = null;
    setIsDragging(false);
  };

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={() => {
        if (!isDragging) onClose();
      }}
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100dvh',
        margin: 0,
        transform: 'none',
        boxSizing: 'border-box',
        backgroundColor: 'rgba(5, 6, 14, 0.92)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '68px 16px 52px',
        userSelect: 'none',
        animation: 'fadeIn 0.2s ease-out',
        touchAction: zoom > 1 ? 'none' : 'auto',
      }}
    >
      {/* ===== TOP TOOLBAR ===== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          top: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          background: 'rgba(18, 19, 34, 0.88)',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          borderRadius: '30px',
          padding: '6px 12px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          zIndex: 100002,
          maxWidth: 'calc(100vw - 24px)',
        }}
      >
        {hasGallery && items && (
          <>
            <span
              style={{
                fontSize: '0.76rem',
                fontWeight: 700,
                color: 'rgba(255,255,255,0.85)',
                padding: '0 8px',
                whiteSpace: 'nowrap',
              }}
            >
              {activeIndex + 1} / {items.length}
            </span>
            <div style={{ width: '1px', height: '16px', background: 'rgba(255,255,255,0.15)', margin: '0 2px' }} />
          </>
        )}

        {!resolvedIsVideo && (
          <>
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              style={{
                background: 'none',
                border: 'none',
                color: zoom <= MIN_ZOOM ? 'rgba(255,255,255,0.3)' : '#fff',
                cursor: zoom <= MIN_ZOOM ? 'default' : 'pointer',
                padding: '6px 9px',
                borderRadius: '6px',
                fontSize: '1rem',
                display: 'flex',
                alignItems: 'center',
              }}
              title="Alejar (-)"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>

            <button
              type="button"
              onClick={resetZoom}
              style={{
                background: 'rgba(255,255,255,0.12)',
                border: 'none',
                color: '#fff',
                cursor: 'pointer',
                padding: '4px 10px',
                borderRadius: '12px',
                fontSize: '0.78rem',
                fontWeight: 700,
                minWidth: '54px',
                textAlign: 'center',
              }}
              title="Restablecer (0)"
            >
              {Math.round(zoom * 100)}%
            </button>

            {zoom > 1 && (
              <button
                type="button"
                onClick={resetZoom}
                style={{
                  background: 'rgba(139,92,246,0.25)',
                  border: '1px solid rgba(139,92,246,0.5)',
                  color: '#ddd6fe',
                  cursor: 'pointer',
                  padding: '4px 10px',
                  borderRadius: '12px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                }}
                title="Ajustar a la pantalla (0)"
              >
                Ajustar
              </button>
            )}

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              style={{
                background: 'none',
                border: 'none',
                color: zoom >= MAX_ZOOM ? 'rgba(255,255,255,0.3)' : '#fff',
                cursor: zoom >= MAX_ZOOM ? 'default' : 'pointer',
                padding: '6px 9px',
                borderRadius: '6px',
                fontSize: '1rem',
                display: 'flex',
                alignItems: 'center',
              }}
              title="Acercar (+)"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>

            <div style={{ width: '1px', height: '16px', background: 'rgba(255,255,255,0.15)', margin: '0 2px' }} />
          </>
        )}

        {/* Open Original */}
        <a
          href={activeSrc}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: 'rgba(255,255,255,0.85)',
            textDecoration: 'none',
            fontSize: '0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '6px 9px',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          title="Abrir archivo original"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </a>

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'rgba(255, 77, 106, 0.25)',
            border: '1px solid rgba(255, 77, 106, 0.5)',
            color: '#ff4d6a',
            borderRadius: '50%',
            width: '30px',
            height: '30px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            marginLeft: '2px',
            transition: 'all 0.2s',
          }}
          title="Cerrar (Esc)"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      {/* ===== PREV / NEXT GALLERY ARROWS ===== */}
      {hasGallery && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
            aria-label="Imagen anterior"
            title="Anterior (←)"
            style={{
              position: 'fixed',
              left: '16px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              background: 'rgba(18, 19, 34, 0.78)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 100001,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
              transition: 'background 0.2s, transform 0.2s',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            aria-label="Imagen siguiente"
            title="Siguiente (→)"
            style={{
              position: 'fixed',
              right: '16px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              background: 'rgba(18, 19, 34, 0.78)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 100001,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
              transition: 'background 0.2s, transform 0.2s',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </>
      )}

      {/* ===== MEDIA STAGE ===== */}
      <div
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          position: 'relative',
          flex: '1 1 auto',
          minHeight: 0,
          minWidth: 0,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          cursor: resolvedIsVideo ? 'default' : zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default',
          touchAction: zoom > 1 ? 'none' : 'pan-y',
        }}
      >
        {!resolvedIsVideo && !loaded && !hasError && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <span
              style={{
                width: '32px',
                height: '32px',
                border: '3px solid rgba(255,255,255,0.14)',
                borderTopColor: 'var(--primary, #8b5cf6)',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }}
            />
          </div>
        )}

        {resolvedIsVideo ? (
          <video
            src={activeSrc}
            controls
            autoPlay
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: 'min(90vw, 1280px)',
              maxHeight: 'calc(100dvh - 150px)',
              width: 'auto',
              height: 'auto',
              objectFit: 'contain',
              borderRadius: '12px',
              boxShadow: '0 24px 70px rgba(0, 0, 0, 0.72)',
              contentVisibility: 'visible',
            }}
          />
        ) : hasError ? (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              color: 'rgba(255,255,255,0.78)',
              textAlign: 'center',
              padding: '24px 28px',
              borderRadius: '16px',
              background: 'rgba(18, 19, 34, 0.9)',
              border: '1px solid rgba(255,255,255,0.14)',
            }}
          >
            <p style={{ fontSize: '0.92rem', marginBottom: '10px', fontWeight: 600 }}>No se pudo cargar la imagen</p>
            <a
              href={activeSrc}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--primary, #8b5cf6)', fontSize: '0.84rem', textDecoration: 'underline', fontWeight: 700 }}
            >
              Abrir archivo original ↗
            </a>
          </div>
        ) : (
          <img
            ref={imgRef}
            src={activeSrc}
            alt={alt}
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setHasError(true);
              setLoaded(true);
            }}
            style={{
              position: 'relative',
              zIndex: 1,
              width: 'auto',
              height: 'auto',
              maxWidth: 'min(90vw, 1280px)',
              maxHeight: 'calc(100dvh - 150px)',
              objectFit: 'contain',
              borderRadius: '12px',
              boxShadow: '0 24px 70px rgba(0, 0, 0, 0.72)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              transform: zoom > 1 ? `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` : 'none',
              transformOrigin: 'center center',
              transition: isDragging ? 'none' : 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
              display: 'block',
              opacity: 1,
              contentVisibility: 'visible',
              cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
            }}
          />
        )}
      </div>

      {/* ===== BOTTOM HINT ===== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          bottom: '14px',
          left: '50%',
          transform: 'translateX(-50%)',
          color: 'rgba(255,255,255,0.52)',
          fontSize: '0.75rem',
          display: 'flex',
          gap: '16px',
          flexWrap: 'wrap',
          justifyContent: 'center',
          padding: '0 16px',
          textAlign: 'center',
          maxWidth: 'calc(100vw - 24px)',
          zIndex: 100002,
        }}
      >
        <span>
          {resolvedIsVideo
            ? hasGallery
              ? 'Flechas ← → para navegar • Clic fuera o Esc para cerrar'
              : 'Clic fuera o Esc para cerrar'
            : hasGallery
              ? 'Flechas ← → para navegar • Doble toque / Rueda para zoom • Esc para cerrar'
              : 'Doble toque / Rueda para zoom • Clic fuera para cerrar'}
        </span>
      </div>
    </div>,
    document.body
  );
}
