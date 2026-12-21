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
 * Reacts to real bass/mid/treble frequencies for uploaded clips, and falls back to
 * lively multi-harmonic motion for Spotify iframes or CORS-restricted streams.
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

    const WAVE_HEIGHT = 76;
    let raf = 0;
    let phase = 0;
    let zeroFrames = 0;
    let corsFallback = false;
    let smoothBass = 0;
    let smoothMid = 0;
    let smoothTreble = 0;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 64);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(WAVE_HEIGHT * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawBars = (
      width: number,
      height: number,
      useRealData: boolean,
      bass: number,
      mid: number
    ) => {
      const barCount = Math.min(64, Math.max(28, Math.floor(width / 24)));
      const gap = width / barCount;
      const barW = Math.max(2, gap * 0.36);

      ctx.save();
      for (let i = 0; i < barCount; i++) {
        const ratio = i / (barCount - 1);
        const envelope = Math.pow(Math.sin(ratio * Math.PI), 0.75);
        let level = 0;

        if (useRealData) {
          const bin = Math.min(freqData.length - 1, Math.floor(Math.abs(ratio - 0.5) * 2 * Math.min(40, freqData.length - 1)));
          level = (freqData[bin] || 0) / 255;
        } else {
          const pulse = Math.abs(Math.sin(phase * 2.1 + i * 0.42)) * 0.55;
          const ripple = Math.abs(Math.cos(phase * 1.35 - i * 0.25)) * 0.45;
          level = (0.18 + pulse + ripple * 0.65) * (0.6 + bass * 0.4 + mid * 0.2);
        }

        const barH = Math.max(3, Math.min(height - 10, level * envelope * (height * 0.72)));
        const x = i * gap + (gap - barW) / 2;
        const y = height - barH;

        ctx.fillStyle = hexToRgba(color, 0.16 + level * 0.38);
        ctx.fillRect(x, y, barW, barH);
      }
      ctx.restore();
    };

    const drawWave = (
      width: number,
      height: number,
      useRealData: boolean,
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
      const amp = 8 + energy * 42;
      const points = 96;

      for (let i = 0; i <= points; i++) {
        const ratio = i / points;
        const x = ratio * width;
        const envelope = Math.pow(Math.sin(ratio * Math.PI), 0.85);
        let localEnergy = 0.5 + 0.5 * Math.sin(phase * 2.2 + ratio * 9);

        if (useRealData) {
          const sym = Math.abs(ratio - 0.5) * 2;
          const bin = Math.min(freqData.length - 1, Math.floor(sym * Math.min(44, freqData.length - 1)));
          localEnergy = Math.max(0.12, (freqData[bin] || 0) / 255);
        }

        const wave =
          Math.sin(ratio * freq + phase * speed) * 0.55 +
          Math.sin(ratio * freq * 1.8 - phase * speed * 1.4) * 0.3 +
          Math.sin(ratio * freq * 0.6 + phase * speed * 0.7) * 0.15;

        const y = baseY - (0.28 + localEnergy * 0.88) * envelope * amp * (0.45 + 0.55 * Math.abs(wave));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, hexToRgba(color, 0.08));
      grad.addColorStop(0.2, hexToRgba(color, alpha));
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, alpha + 0.18)})`);
      grad.addColorStop(0.8, hexToRgba(color, alpha));
      grad.addColorStop(1, hexToRgba(color, 0.08));

      ctx.strokeStyle = grad;
      ctx.lineWidth = lineWidth;
      ctx.shadowColor = hexToRgba(color, 0.9);
      ctx.shadowBlur = blur;
      ctx.stroke();

      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
      fillGrad.addColorStop(0, hexToRgba(color, alpha * 0.3));
      fillGrad.addColorStop(1, hexToRgba(color, 0.02));
      ctx.fillStyle = fillGrad;
      ctx.shadowBlur = 0;
      ctx.fill();
      ctx.restore();
    };

    const avgBand = (start: number, end: number) => {
      const s = Math.max(0, start);
      const e = Math.min(freqData.length, end);
      if (e <= s) return 0;
      let sum = 0;
      for (let i = s; i < e; i++) sum += freqData[i];
      return sum / ((e - s) * 255);
    };

    const render = () => {
      const width = window.innerWidth;
      ctx.clearRect(0, 0, width, WAVE_HEIGHT);

      let useRealData = Boolean(analyser && !corsFallback);
      let rawBass = 0;
      let rawMid = 0;
      let rawTreble = 0;

      if (useRealData && analyser) {
        analyser.getByteFrequencyData(freqData);
        rawBass = avgBand(0, 6);
        rawMid = avgBand(6, 20);
        rawTreble = avgBand(20, 44);

        const total = rawBass + rawMid + rawTreble;
        if (total < 0.004) {
          zeroFrames += 1;
          if (zeroFrames > 30) {
            corsFallback = true;
            useRealData = false;
          }
        } else {
          zeroFrames = 0;
        }
      }

      if (!useRealData) {
        // Lively rhythmic beat fallback (Spotify iframe / CORS-restricted stream)
        const beat = Math.pow(Math.abs(Math.sin(phase * 1.9)), 2.2);
        rawBass = 0.25 + beat * 0.65;
        rawMid = 0.3 + Math.abs(Math.sin(phase * 1.35 + 1.1)) * 0.45;
        rawTreble = 0.22 + Math.abs(Math.cos(phase * 2.6)) * 0.4;
      }

      // Fast attack, smooth decay for punchy beat response
      smoothBass += (rawBass - smoothBass) * (rawBass > smoothBass ? 0.55 : 0.16);
      smoothMid += (rawMid - smoothMid) * (rawMid > smoothMid ? 0.45 : 0.18);
      smoothTreble += (rawTreble - smoothTreble) * (rawTreble > smoothTreble ? 0.4 : 0.2);

      drawBars(width, WAVE_HEIGHT, useRealData, smoothBass, smoothMid);
      drawWave(width, WAVE_HEIGHT, useRealData, smoothMid * 0.9, 10, 1.8, 0.58, 16, 2);
      drawWave(width, WAVE_HEIGHT, useRealData, smoothBass * 1.05 + smoothTreble * 0.25, 16, -2.35, 0.92, 24, 2.6);

      phase += 0.042 + smoothBass * 0.028;
      raf = requestAnimationFrame(render);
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
        height: '76px',
        pointerEvents: 'none',
        zIndex: 950,
        background: `linear-gradient(to top, ${hexToRgba(color, 0.24)} 0%, transparent 100%)`,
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
  const sourceConnectedRef = useRef(false);

  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [spotifyTitle, setSpotifyTitle] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setIsActive(false);
    setError(false);
    setSpotifyTitle(null);
    setAnalyser(null);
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
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const node = ctx.createAnalyser();
      node.fftSize = 128;
      node.smoothingTimeConstant = 0.72;
      const source = ctx.createMediaElementSource(audio);
      source.connect(node);
      node.connect(ctx.destination);
      audioCtxRef.current = ctx;
      sourceConnectedRef.current = true;
      setAnalyser(node);
    } catch {
      // Fall back to rhythmic wave animation if CORS prevents analysing audio stream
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

      <BottomSoundWaves active={isActive} color={color} analyser={isSpotify ? null : analyser} />

      <style>{`
        @keyframes profileEqBounce {
          0%, 100% { height: 4px; opacity: 0.7; }
          50% { height: 12px; opacity: 1; }
        }
      `}</style>
    </div>
  );
}
