'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { parseProfileMusic, isSpotifyUrl, toSpotifyEmbedUrl } from '@gremio-estelar/shared';

interface ProfileMusicPlayerProps {
  musicUrl?: string | null;
  displayName?: string;
  accentColor?: string | null;
}

interface SpotifyEmbedController {
  play: () => void;
  pause: () => void;
  togglePlay?: () => void;
  destroy?: () => void;
  addListener: (event: string, cb: (e: { data?: { isPaused?: boolean; isBuffering?: boolean } }) => void) => void;
}

interface SpotifyIFrameAPI {
  createController: (
    element: HTMLElement,
    options: { width: string; height: number; uri: string },
    callback: (controller: SpotifyEmbedController) => void
  ) => void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (IFrameAPI: SpotifyIFrameAPI) => void;
    __gremioSpotifyIFrameAPI?: SpotifyIFrameAPI;
    __gremioSpotifyIFrameQueue?: Array<(api: SpotifyIFrameAPI) => void>;
  }
}

function loadSpotifyIframeApi(): Promise<SpotifyIFrameAPI> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return;
    if (window.__gremioSpotifyIFrameAPI) {
      resolve(window.__gremioSpotifyIFrameAPI);
      return;
    }
    window.__gremioSpotifyIFrameQueue = window.__gremioSpotifyIFrameQueue || [];
    window.__gremioSpotifyIFrameQueue.push(resolve);

    if (!document.getElementById('spotify-iframe-api-script')) {
      const prev = window.onSpotifyIframeApiReady;
      window.onSpotifyIframeApiReady = (IFrameAPI) => {
        window.__gremioSpotifyIFrameAPI = IFrameAPI;
        prev?.(IFrameAPI);
        const queue = window.__gremioSpotifyIFrameQueue || [];
        window.__gremioSpotifyIFrameQueue = [];
        queue.forEach((cb) => cb(IFrameAPI));
      };
      const script = document.createElement('script');
      script.id = 'spotify-iframe-api-script';
      script.src = 'https://open.spotify.com/embed/iframe-api/v1';
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

function toSpotifyUri(url?: string | null): string | null {
  const embed = toSpotifyEmbedUrl(url);
  if (!embed) return null;
  const match = embed.match(/\/embed\/(track|album|playlist|artist|show|episode)\/([0-9A-Za-z]{22})/);
  return match ? `spotify:${match[1]}:${match[2]}` : null;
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
 * Smooth, silk-like glowing soundwave along the bottom edge of the screen.
 * Only renders and animates while `active` is strictly true (audio really playing).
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

    const WAVE_HEIGHT = 60;
    let raf = 0;
    let phase = 0;
    let zeroFrames = 0;
    let corsFallback = false;
    let smoothEnergy = 0.25;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 64);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(WAVE_HEIGHT * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawSilkWave = (
      width: number,
      height: number,
      amplitude: number,
      freq: number,
      speed: number,
      phaseOffset: number,
      alpha: number,
      lineWidth: number
    ) => {
      const points: Array<{ x: number; y: number }> = [];
      const steps = 48;
      const baseY = height - 3;

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = t * width;
        // Gentle bell envelope tapering cleanly to both screen edges
        const env = Math.sin(t * Math.PI);
        const swell =
          Math.sin(t * Math.PI * freq + phase * speed + phaseOffset) * 0.65 +
          Math.sin(t * Math.PI * (freq * 0.55) - phase * (speed * 0.7) + phaseOffset) * 0.35;
        const y = baseY - (0.28 + 0.72 * Math.abs(swell)) * env * amplitude;
        points.push({ x, y });
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length - 1; i++) {
        const mx = (points[i].x + points[i + 1].x) * 0.5;
        const my = (points[i].y + points[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(points[i].x, points[i].y, mx, my);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);

      const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
      strokeGrad.addColorStop(0, hexToRgba(color, 0));
      strokeGrad.addColorStop(0.22, hexToRgba(color, alpha));
      strokeGrad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, alpha + 0.14)})`);
      strokeGrad.addColorStop(0.78, hexToRgba(color, alpha));
      strokeGrad.addColorStop(1, hexToRgba(color, 0));

      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = lineWidth;
      ctx.shadowColor = hexToRgba(color, 0.85);
      ctx.shadowBlur = 18;
      ctx.stroke();

      // Soft translucent glow fill beneath the curve
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
      fillGrad.addColorStop(0, hexToRgba(color, alpha * 0.24));
      fillGrad.addColorStop(1, hexToRgba(color, 0));
      ctx.fillStyle = fillGrad;
      ctx.shadowBlur = 0;
      ctx.fill();
      ctx.restore();
    };

    const render = () => {
      const width = window.innerWidth;
      ctx.clearRect(0, 0, width, WAVE_HEIGHT);

      let targetEnergy = 0.45 + 0.15 * Math.sin(phase * 1.4);
      if (analyser && !corsFallback) {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        const bins = Math.min(24, freqData.length);
        for (let i = 0; i < bins; i++) sum += freqData[i];
        const avg = sum / (bins * 255);
        if (avg < 0.002) {
          zeroFrames += 1;
          if (zeroFrames > 30) corsFallback = true;
        } else {
          zeroFrames = 0;
          targetEnergy = Math.min(1, 0.18 + avg * 1.65);
        }
      }

      smoothEnergy += (targetEnergy - smoothEnergy) * 0.18;

      drawSilkWave(width, WAVE_HEIGHT, 10 + smoothEnergy * 24, 3.2, 1.15, 0.8, 0.42, 1.8);
      drawSilkWave(width, WAVE_HEIGHT, 12 + smoothEnergy * 32, 4.4, -1.5, 0, 0.82, 2.2);

      phase += 0.032 + smoothEnergy * 0.018;
      raf = requestAnimationFrame(render);
    };

    render();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [mounted, active, color, analyser]);

  if (!mounted) return null;

  return createPortal(
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        height: '60px',
        pointerEvents: 'none',
        zIndex: 950,
        opacity: active ? 1 : 0,
        transition: 'opacity 0.4s ease',
        background: `linear-gradient(to top, ${hexToRgba(color, 0.18)} 0%, transparent 100%)`,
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
  const spotifyUri = cleanUrl && isSpotify ? toSpotifyUri(cleanUrl) : null;
  const color = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor.trim()) ? accentColor.trim() : '#8b5cf6';

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceConnectedRef = useRef(false);
  const spotifyMountRef = useRef<HTMLDivElement | null>(null);
  const spotifyControllerRef = useRef<SpotifyEmbedController | null>(null);
  const wantsPlayRef = useRef(false);

  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [isActuallyPlaying, setIsActuallyPlaying] = useState(false);
  const [spotifyTitle, setSpotifyTitle] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setPanelOpen(false);
    setIsActuallyPlaying(false);
    setError(false);
    setSpotifyTitle(null);
    setAnalyser(null);
    sourceConnectedRef.current = false;
    wantsPlayRef.current = false;
    if (spotifyControllerRef.current) {
      try { spotifyControllerRef.current.destroy?.(); } catch {}
      spotifyControllerRef.current = null;
    }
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

  // Mount official Spotify iFrame API controller only when opened, synced strictly to playback_update
  useEffect(() => {
    if (!isSpotify || !panelOpen || !spotifyUri || !spotifyMountRef.current) return;
    if (spotifyControllerRef.current) return;

    let cancelled = false;
    const container = spotifyMountRef.current;
    container.innerHTML = '';

    loadSpotifyIframeApi().then((IFrameAPI) => {
      if (cancelled || !spotifyMountRef.current) return;
      IFrameAPI.createController(
        container,
        { width: '100%', height: 80, uri: spotifyUri },
        (controller) => {
          if (cancelled) {
            try { controller.destroy?.(); } catch {}
            return;
          }
          spotifyControllerRef.current = controller;
          controller.addListener('ready', () => {
            if (wantsPlayRef.current) {
              try { controller.play(); } catch {}
            }
          });
          controller.addListener('playback_update', (e) => {
            const paused = Boolean(e?.data?.isPaused);
            const buffering = Boolean(e?.data?.isBuffering);
            const playingNow = !paused && !buffering;
            setIsActuallyPlaying(playingNow);
            if (playingNow) {
              window.dispatchEvent(new Event('pause-global-music'));
            }
          });
        }
      );
    });

    return () => {
      cancelled = true;
    };
  }, [isSpotify, panelOpen, spotifyUri]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (spotifyControllerRef.current) {
        try { spotifyControllerRef.current.destroy?.(); } catch {}
        spotifyControllerRef.current = null;
      }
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
      node.smoothingTimeConstant = 0.8;
      const source = ctx.createMediaElementSource(audio);
      source.connect(node);
      node.connect(ctx.destination);
      audioCtxRef.current = ctx;
      sourceConnectedRef.current = true;
      setAnalyser(node);
    } catch {
      // Fall back smoothly if CORS restricts analysing audio stream
    }
  };

  const handleToggle = async () => {
    if (isSpotify) {
      if (!panelOpen) {
        wantsPlayRef.current = true;
        setPanelOpen(true);
        return;
      }
      const controller = spotifyControllerRef.current;
      if (controller) {
        if (isActuallyPlaying) {
          wantsPlayRef.current = false;
          try { controller.pause(); } catch {}
        } else {
          wantsPlayRef.current = true;
          try { controller.play(); } catch {}
        }
      } else {
        setPanelOpen(false);
        setIsActuallyPlaying(false);
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
    } else {
      try {
        window.dispatchEvent(new Event('pause-global-music'));
        ensureAnalyser();
        if (audioCtxRef.current?.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => {});
        }
        await audio.play();
        setError(false);
      } catch {
        setError(true);
        setIsActuallyPlaying(false);
      }
    }
  };

  const handleCloseSpotify = () => {
    wantsPlayRef.current = false;
    try { spotifyControllerRef.current?.pause(); } catch {}
    setIsActuallyPlaying(false);
    setPanelOpen(false);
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
          onPlay={() => setIsActuallyPlaying(true)}
          onPause={() => setIsActuallyPlaying(false)}
          onEnded={() => setIsActuallyPlaying(false)}
          onError={() => {
            setError(true);
            setIsActuallyPlaying(false);
          }}
        />
      )}

      {/* Minimal inline clickable track label */}
      <button
        type="button"
        onClick={handleToggle}
        aria-pressed={isActuallyPlaying}
        title={isActuallyPlaying ? 'Pausar música del perfil' : 'Escuchar música del perfil'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '6px 14px',
          maxWidth: 'min(360px, 90vw)',
          borderRadius: '999px',
          background: isActuallyPlaying ? hexToRgba(color, 0.14) : 'rgba(255, 255, 255, 0.04)',
          border: `1px solid ${isActuallyPlaying ? hexToRgba(color, 0.55) : 'rgba(255, 255, 255, 0.1)'}`,
          boxShadow: isActuallyPlaying ? `0 0 18px ${hexToRgba(color, 0.25)}` : 'none',
          color: isActuallyPlaying ? '#fff' : 'rgba(241, 245, 249, 0.85)',
          fontSize: '0.78rem',
          fontWeight: 600,
          cursor: 'pointer',
          transition: 'all 0.22s ease',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', height: '12px', flexShrink: 0 }}>
          {isActuallyPlaying ? (
            [0, 1, 2].map((i) => (
              <span
                key={i}
                style={{
                  width: '2px',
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
      {isSpotify && (
        <div
          style={{
            display: panelOpen ? 'flex' : 'none',
            alignItems: 'center',
            gap: '6px',
            width: 'min(360px, 92vw)',
          }}
        >
          <div
            ref={spotifyMountRef}
            style={{
              flex: 1,
              minWidth: 0,
              height: '80px',
              borderRadius: '14px',
              overflow: 'hidden',
              border: `1px solid ${hexToRgba(color, 0.3)}`,
              background: '#121212',
            }}
          />
          <button
            type="button"
            onClick={handleCloseSpotify}
            aria-label="Cerrar reproductor de Spotify"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.14)',
              background: 'rgba(20, 20, 30, 0.85)',
              color: '#cbd5e1',
              fontSize: '0.72rem',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>
      )}

      <BottomSoundWaves
        active={isActuallyPlaying}
        color={color}
        analyser={isSpotify ? null : analyser}
      />

      <style>{`
        @keyframes profileEqBounce {
          0%, 100% { height: 4px; opacity: 0.7; }
          50% { height: 12px; opacity: 1; }
        }
      `}</style>
    </div>
  );
}
