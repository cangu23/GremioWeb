'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { parseProfileMusic, isSpotifyUrl, toSpotifyEmbedUrl } from '@gremio-estelar/shared';

interface ProfileMusicPlayerProps {
  musicUrl?: string | null;
  displayName?: string;
  accentColor?: string | null;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(139, 92, 246, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Full-width glowing audio wave rendered along the very bottom edge of the viewport
 * while the profile track/clip is active. Non-interactive (`pointer-events: none`).
 */
function BottomSoundWaves({
  active,
  color,
  analyser,
}: {
  active: boolean;
  color: string;
  analyser: AnalyserNode | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    let phase = 0;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 64);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(64 * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawWave = (
      width: number,
      height: number,
      energy: number,
      freq: number,
      speed: number,
      alpha: number,
      blur: number,
      lineWidth: number
    ) => {
      ctx.save();
      ctx.beginPath();
      const baseY = height - 4;
      const amp = 4 + energy * 24;
      const points = 90;
      for (let i = 0; i <= points; i++) {
        const ratio = i / points;
        const x = ratio * width;
        // Soft taper near screen edges + fuller pulse through the center
        const envelope = Math.sin(ratio * Math.PI);
        const realBoost = analyser
          ? (freqData[Math.floor(ratio * Math.min(freqData.length - 1, 48))] || 0) / 255
          : 0.35 + 0.25 * Math.sin(phase * 1.4 + ratio * 6);
        const wave =
          Math.sin(ratio * freq + phase * speed) * 0.6 +
          Math.sin(ratio * freq * 1.7 - phase * speed * 1.3) * 0.4;
        const y = baseY - (0.35 + realBoost * 0.9) * envelope * amp * (0.55 + 0.45 * Math.abs(wave));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, hexToRgba(color, 0.05));
      grad.addColorStop(0.2, hexToRgba(color, alpha));
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, alpha + 0.15)})`);
      grad.addColorStop(0.8, hexToRgba(color, alpha));
      grad.addColorStop(1, hexToRgba(color, 0.05));

      ctx.strokeStyle = grad;
      ctx.lineWidth = lineWidth;
      ctx.shadowColor = hexToRgba(color, 0.85);
      ctx.shadowBlur = blur;
      ctx.stroke();

      // Soft bottom fill under the wave
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
      fillGrad.addColorStop(0, hexToRgba(color, alpha * 0.28));
      fillGrad.addColorStop(1, hexToRgba(color, 0.02));
      ctx.fillStyle = fillGrad;
      ctx.shadowBlur = 0;
      ctx.fill();
      ctx.restore();
    };

    const render = () => {
      const width = window.innerWidth;
      const height = 64;
      ctx.clearRect(0, 0, width, height);

      let energy = 0.48 + 0.18 * Math.sin(phase * 1.6);
      if (analyser) {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        const bins = Math.min(32, freqData.length);
        for (let i = 0; i < bins; i++) sum += freqData[i];
        energy = Math.min(1, Math.max(0.18, sum / (bins * 180)));
      }

      drawWave(width, height, energy * 0.85, 10, 1.35, 0.55, 16, 2);
      drawWave(width, height, energy, 15, -1.75, 0.85, 22, 2.5);

      if (!reducedMotion) {
        phase += 0.032;
        raf = requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [mounted, active, color, analyser]);

  if (!mounted || !active) return null;

  return createPortal(
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        height: '64px',
        pointerEvents: 'none',
        zIndex: 950,
        background: `linear-gradient(to top, ${hexToRgba(color, 0.22)} 0%, transparent 100%)`,
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>,
    document.body
  );
}

export default function ProfileMusicPlayer({
  musicUrl,
  displayName,
  accentColor,
}: ProfileMusicPlayerProps) {
  const { url: cleanUrl, title: customTitle } = parseProfileMusic(musicUrl);
  const isSpotify = isSpotifyUrl(cleanUrl);
  const spotifyEmbedUrl = cleanUrl && isSpotify ? toSpotifyEmbedUrl(cleanUrl) : null;
  const color = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor.trim()) ? accentColor.trim() : '#8b5cf6';

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceConnectedRef = useRef(false);

  const [isActive, setIsActive] = useState(false);
  const [spotifyTitle, setSpotifyTitle] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setIsActive(false);
    setError(false);
    setSpotifyTitle(null);
    sourceConnectedRef.current = false;
  }, [cleanUrl]);

  // Fetch real track title from Spotify oEmbed when user did not set a custom title
  useEffect(() => {
    if (!cleanUrl || !isSpotify || customTitle) return;
    let cancelled = false;
    fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(cleanUrl)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.title && typeof data.title === 'string') {
          setSpotifyTitle(data.title.trim());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cleanUrl, isSpotify, customTitle]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  if (!cleanUrl) return null;

  const trackTitle =
    customTitle ||
    spotifyTitle ||
    (isSpotify
      ? `Música de ${displayName || 'este perfil'}`
      : `Audio de ${displayName || 'este perfil'}`);

  const ensureAnalyser = () => {
    const audio = audioRef.current;
    if (!audio || sourceConnectedRef.current || isSpotify) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.8;
      const source = ctx.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceConnectedRef.current = true;
    } catch {
      // Fall back to organic wave animation if CORS prevents analysing audio stream
    }
  };

  const handleToggle = async () => {
    if (isSpotify) {
      setIsActive((prev) => {
        const next = !prev;
        if (next) window.dispatchEvent(new Event('pause-global-music'));
        return next;
      });
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    if (isActive) {
      audio.pause();
      setIsActive(false);
    } else {
      try {
        window.dispatchEvent(new Event('pause-global-music'));
        ensureAnalyser();
        if (audioCtxRef.current?.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => {});
        }
        await audio.play();
        setIsActive(true);
        setError(false);
      } catch {
        setError(true);
        setIsActive(false);
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', marginTop: '10px', maxWidth: '100%' }}>
      {!isSpotify && (
        <audio
          ref={audioRef}
          src={cleanUrl}
          crossOrigin="anonymous"
          loop
          preload="metadata"
          onError={() => setError(true)}
          onEnded={() => setIsActive(false)}
        />
      )}

      {/* Minimal inline clickable track label — no heavy box */}
      <button
        type="button"
        onClick={handleToggle}
        aria-pressed={isActive}
        title={isActive ? 'Pausar / ocultar música' : 'Escuchar música del perfil'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '6px 14px',
          maxWidth: 'min(360px, 90vw)',
          borderRadius: '999px',
          background: isActive ? hexToRgba(color, 0.14) : 'rgba(255, 255, 255, 0.04)',
          border: `1px solid ${isActive ? hexToRgba(color, 0.55) : 'rgba(255, 255, 255, 0.1)'}`,
          boxShadow: isActive ? `0 0 18px ${hexToRgba(color, 0.28)}` : 'none',
          color: isActive ? '#fff' : 'rgba(241, 245, 249, 0.85)',
          fontSize: '0.78rem',
          fontWeight: 600,
          cursor: 'pointer',
          transition: 'all 0.22s ease',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', height: '12px', flexShrink: 0 }}>
          {isActive ? (
            [0, 1, 2].map((i) => (
              <span
                key={i}
                style={{
                  width: '2.5px',
                  borderRadius: '2px',
                  background: color,
                  animation: `profileEqBounce 0.9s ease-in-out ${i * 0.18}s infinite`,
                }}
              />
            ))
          ) : (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style={{ color }}>
              <path d="M9 18V5l12-2v13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          )}
        </span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {error ? 'Audio no disponible' : trackTitle}
        </span>
      </button>

      {/* Spotify compact strip only when toggled open */}
      {isSpotify && isActive && spotifyEmbedUrl && (
        <div
          style={{
            width: 'min(340px, 92vw)',
            height: '80px',
            borderRadius: '14px',
            overflow: 'hidden',
            border: `1px solid ${hexToRgba(color, 0.35)}`,
            boxShadow: `0 10px 28px rgba(0,0,0,0.45), 0 0 20px ${hexToRgba(color, 0.16)}`,
            background: '#121212',
          }}
        >
          <iframe
            src={`${spotifyEmbedUrl}?utm_source=generator&theme=0`}
            width="100%"
            height="80"
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            title={trackTitle}
            style={{ border: 'none', display: 'block' }}
          />
        </div>
      )}

      <BottomSoundWaves active={isActive} color={color} analyser={isSpotify ? null : analyserRef.current} />

      <style>{`
        @keyframes profileEqBounce {
          0%, 100% { height: 4px; opacity: 0.7; }
          50% { height: 12px; opacity: 1; }
        }
      `}</style>
    </div>
  );
}
