'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';

interface MediaLightboxProps {
  src: string;
  alt?: string;
  isVideo?: boolean;
  onClose: () => void;
}

export default function MediaLightbox({ src, alt = 'Media preview', isVideo = false, onClose }: MediaLightboxProps) {
  const [mounted, setMounted] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const panStart = useRef({ x: 0, y: 0 });
  const initialDistance = useRef<number | null>(null);
  const initialZoom = useRef<number>(1);
  const lastTap = useRef<number>(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom(prev => Math.min(prev + 0.5, 4));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom(prev => {
      const next = Math.max(prev - 0.5, 1);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  // Keyboard navigation & ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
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
  }, [onClose, handleZoomIn, handleZoomOut, resetZoom]);

  // Wheel zoom for images
  const handleWheel = (e: React.WheelEvent) => {
    if (isVideo) return;
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  // Dragging / Pan handling (Mouse)
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1 || isVideo) return;
    e.preventDefault();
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

  // Double click / Double tap toggles between 1x and 2.5x zoom
  const handleDoubleClick = (e: React.MouseEvent) => {
    if (isVideo) return;
    e.stopPropagation();
    if (zoom > 1) {
      resetZoom();
    } else {
      setZoom(2.5);
    }
  };

  // Mobile Touch Gestures (Pinch to Zoom & Touch Pan)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (isVideo) return;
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
          setZoom(2.5);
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
    if (isVideo) return;
    if (e.touches.length === 2 && initialDistance.current !== null) {
      const currentDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = currentDist / initialDistance.current;
      const newZoom = Math.min(Math.max(initialZoom.current * factor, 1), 4);
      setZoom(newZoom);
      if (newZoom === 1) {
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
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        backgroundColor: 'rgba(0, 0, 0, 0.94)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
        userSelect: 'none',
        animation: 'fadeIn 0.2s ease-out',
        touchAction: zoom > 1 ? 'none' : 'auto',
      }}
    >
      {/* ===== TOP TOOLBAR ===== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: 'rgba(20, 20, 35, 0.85)',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
          borderRadius: '30px',
          padding: '6px 14px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          zIndex: 100000,
          maxWidth: 'calc(100vw - 24px)',
        }}
      >
        {!isVideo && (
          <>
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= 1}
              style={{
                background: 'none',
                border: 'none',
                color: zoom <= 1 ? 'rgba(255,255,255,0.3)' : '#fff',
                cursor: zoom <= 1 ? 'default' : 'pointer',
                padding: '6px 10px',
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
                padding: '3px 10px',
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

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= 4}
              style={{
                background: 'none',
                border: 'none',
                color: zoom >= 4 ? 'rgba(255,255,255,0.3)' : '#fff',
                cursor: zoom >= 4 ? 'default' : 'pointer',
                padding: '6px 10px',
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
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: 'rgba(255,255,255,0.85)',
            textDecoration: 'none',
            fontSize: '0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '6px 10px',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          title="Abrir imagen original"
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

      {/* ===== MEDIA CONTAINER ===== */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          cursor: isVideo ? 'default' : zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
          touchAction: zoom > 1 ? 'none' : 'pan-y',
        }}
      >
        {isVideo ? (
          <video
            src={src}
            controls
            autoPlay
            style={{
              maxWidth: '92vw',
              maxHeight: '85vh',
              borderRadius: '12px',
              boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
            }}
          />
        ) : hasError ? (
          <div style={{ color: 'rgba(255,255,255,0.7)', textAlign: 'center', padding: '24px' }}>
            <p style={{ fontSize: '0.9rem', marginBottom: '8px' }}>✦ No se pudo cargar la imagen</p>
            <a href={src} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary, #8b5cf6)', fontSize: '0.82rem', textDecoration: 'underline' }}>
              Abrir archivo original ↗
            </a>
          </div>
        ) : (
          <img
            src={src}
            alt={alt}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setHasError(true)}
            style={{
              width: 'auto',
              height: 'auto',
              maxWidth: '92vw',
              maxHeight: '85vh',
              objectFit: 'contain',
              borderRadius: '12px',
              boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
              display: 'block',
              opacity: loaded ? 1 : 0.6,
            }}
          />
        )}
      </div>

      {/* ===== BOTTOM HINT ===== */}
      <div
        style={{
          position: 'absolute',
          bottom: '16px',
          color: 'rgba(255,255,255,0.45)',
          fontSize: '0.75rem',
          pointerEvents: 'none',
          display: 'flex',
          gap: '16px',
          flexWrap: 'wrap',
          justifyContent: 'center',
          padding: '0 16px',
          textAlign: 'center',
        }}
      >
        <span>Doble toque / Rueda para zoom</span>
        <span>Pellizcar para ampliar</span>
      </div>
    </div>,
    document.body
  );
}
