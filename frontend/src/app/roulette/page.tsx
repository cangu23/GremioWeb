'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch, notifyStardustChanged } from '@/lib/api';
import { useRouter } from 'next/navigation';
import ClientOnly from '@/lib/ClientOnly';
import { useToast } from '@/lib/ToastContext';
import ChestOpeningModal, { ChestData } from '@/components/ui/ChestOpeningModal';
import { Clock, Sparkles, Star, Zap, Volume2, VolumeX } from '@/components/ui/Icons';

interface Prize {
  id: string;
  label: string;
  value: number;
  weight: number;
  color: string;
}

interface RouletteStatus {
  canSpin: boolean;
  nextSpinAt: string | null;
  prizes: Prize[];
  currentStreak: number;
  bestStreak: number;
  streakBonusPercent: number;
  stardustCostForExtraSpin: number;
  userStardust: number;
  rouletteTier?: number;
  tierName?: string;
}

interface SpinResult {
  prize: Prize;
  rotation: number;
  finalXp?: number;
  streakBonusPercent?: number;
  message: string;
}

interface SpinHistory {
  id: string;
  prize: string;
  prizeLabel: string;
  prizeValue: number;
  createdAt: string;
}

interface RouletteStats {
  totalSpins: number;
  totalXpEarned: number;
  highestXpWon: number;
  currentStreak: number;
  bestStreak: number;
}

// Meta info for prize cards & badges (Evolving & Chest prizes)
const PRIZE_META: Record<string, { rarity: string; icon: string; badgeBg: string; pct: string }> = {
  xp_50: { rarity: 'Común', icon: '✦', badgeBg: 'rgba(139, 92, 246, 0.2)', pct: '24%' },
  stardust_25: { rarity: 'Común', icon: '★', badgeBg: 'rgba(245, 158, 11, 0.2)', pct: '20%' },
  xp_200: { rarity: 'Poco Común', icon: '✧', badgeBg: 'rgba(124, 58, 237, 0.2)', pct: '15%' },
  chest_bronze: { rarity: 'Especial', icon: '✦', badgeBg: 'rgba(205, 127, 50, 0.25)', pct: '12%' },
  stardust_100: { rarity: 'Raro', icon: '★', badgeBg: 'rgba(59, 130, 246, 0.2)', pct: '10%' },
  chest_silver: { rarity: 'Épico', icon: '✧', badgeBg: 'rgba(192, 192, 192, 0.25)', pct: '8%' },
  xp_1000: { rarity: 'Épico', icon: '✦', badgeBg: 'rgba(236, 72, 153, 0.2)', pct: '5%' },
  chest_gold: { rarity: 'Legendario', icon: '★', badgeBg: 'rgba(255, 215, 0, 0.25)', pct: '3%' },
  badge_lucky: { rarity: 'Mítico', icon: '✧', badgeBg: 'rgba(16, 185, 129, 0.25)', pct: '2%' },
  chest_cosmic: { rarity: 'JACKPOT CÓSMICO', icon: '∞', badgeBg: 'rgba(147, 51, 234, 0.35)', pct: '1%' },
};

function stripEmojis(str: string): string {
  return str.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g, '').trim();
}

function getWheelLabelLines(label: string): string[] {
  const clean = stripEmojis(label);
  if (clean.length <= 8) return [clean];
  if (clean.includes(' ')) {
    const words = clean.split(' ');
    if (words.length === 2) return words;
    const mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  return [clean];
}

// Canvas confetti component for celebratory win modal
function ConfettiCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = canvas.parentElement?.clientWidth || 400);
    let height = (canvas.height = canvas.parentElement?.clientHeight || 400);

    const colors = ['#8B5CF6', '#EC4899', '#F59E0B', '#10B981', '#3B82F6', '#EF4444'];
    const particles = Array.from({ length: 75 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height - height,
      r: Math.random() * 6 + 4,
      d: Math.random() * 70,
      color: colors[Math.floor(Math.random() * colors.length)],
      tilt: Math.floor(Math.random() * 10) - 10,
      tiltAngleIncremental: Math.random() * 0.07 + 0.05,
      tiltAngle: 0,
    }));

    let animationId: number;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      particles.forEach((p) => {
        p.tiltAngle += p.tiltAngleIncremental;
        p.y += (Math.cos(p.d) + 3 + p.r / 2) / 2;
        p.x += Math.sin(p.d);
        p.tilt = Math.sin(p.tiltAngle) * 15;

        ctx.beginPath();
        ctx.lineWidth = p.r;
        ctx.strokeStyle = p.color;
        ctx.moveTo(p.x + p.tilt + p.r / 2, p.y);
        ctx.lineTo(p.x + p.tilt, p.y + p.tilt + p.r / 2);
        ctx.stroke();

        if (p.y > height) {
          p.x = Math.random() * width;
          p.y = -20;
        }
      });
      animationId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    />
  );
}

function RouletteContent() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();

  const [status, setStatus] = useState<RouletteStatus | null>(null);
  const [stats, setStats] = useState<RouletteStats | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [rotationAngle, setRotationAngle] = useState(0);
  const [spinResult, setSpinResult] = useState<SpinResult | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [history, setHistory] = useState<SpinHistory[]>([]);
  const [timeLeft, setTimeLeft] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [ledPhase, setLedPhase] = useState(0);
  const [pointerFlick, setPointerFlick] = useState(false);
  const [chestModalData, setChestModalData] = useState<ChestData | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow || '';
    };
  }, [modalOpen]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const angleRef = useRef<number>(0);
  const lastTickSegmentRef = useRef<number>(-1);

  const getAudioContext = useCallback(() => {
    try {
      if (!audioCtxRef.current && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          audioCtxRef.current = new AudioCtx();
        }
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playTickSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(380, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.035);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.035);
    } catch {}
  }, [soundEnabled, getAudioContext]);

  const triggerPointerFlick = useCallback(() => {
    setPointerFlick(true);
    setTimeout(() => setPointerFlick(false), 70);
  }, []);

  const playWinSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const freqs = [261.63, 329.63, 392.0, 523.25, 659.25];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.08 + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.08);
        osc.stop(ctx.currentTime + i * 0.08 + 0.32);
      });
    } catch {}
  }, [soundEnabled, getAudioContext]);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await apiFetch('/roulette/status', {});
      setStatus(data);
    } catch {}
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const data = await apiFetch('/roulette/stats', {});
      setStats(data);
    } catch {}
  }, []);

  const fetchHistory = useCallback(async () => {
    try {
      const data = await apiFetch('/roulette/history', {});
      setHistory(data);
    } catch {}
  }, []);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      fetchStatus();
      fetchStats();
      fetchHistory();
    }
  }, [user, isLoading, router, fetchStatus, fetchStats, fetchHistory]);

  // LED blinking effect
  useEffect(() => {
    const interval = setInterval(() => {
      setLedPhase((prev) => (prev + 1) % 2);
    }, spinning ? 100 : 800);
    return () => clearInterval(interval);
  }, [spinning]);

  // Countdown timer for next free spin
  useEffect(() => {
    if (!status?.nextSpinAt) return;
    const interval = setInterval(() => {
      const diff = new Date(status.nextSpinAt!).getTime() - Date.now();
      if (diff <= 0) {
        setTimeLeft('¡Disponible!');
        fetchStatus();
        clearInterval(interval);
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${h}h ${m}m ${s}s`);
    }, 1000);
    return () => clearInterval(interval);
  }, [status?.nextSpinAt, fetchStatus]);

  // Clean up animation frame on unmount
  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  // RequestAnimationFrame physics engine for smooth zero-lag roulette spin
  const startSpinPhysics = (apiPromise: Promise<SpinResult>) => {
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);

    const prizes = status?.prizes || [];
    const numSegments = prizes.length || 8;
    const segmentAngle = 360 / numSegments;

    let state: 'accelerating' | 'decelerating' = 'accelerating';
    let speed = 0; // degrees per second
    const maxSpeed = 1260; // ~3.5 rotations/sec
    let lastTime = performance.now();

    let decelStartTime = 0;
    const decelDuration = 4000; // 4 seconds deceleration
    let decelStartAngle = 0;
    let targetTotalAngle = 0;

    let apiResult: SpinResult | null = null;
    let apiError: Error | null = null;

    apiPromise
      .then((res) => {
        apiResult = res;
        setSpinResult(res);
      })
      .catch((err) => {
        apiError = err instanceof Error ? err : new Error('Error al girar');
      });

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05); // cap frame step
      lastTime = now;

      // Handle segment boundary crossing for tick sound & pointer flick
      const currentSegment = Math.floor((angleRef.current + segmentAngle / 2) / segmentAngle);
      if (currentSegment !== lastTickSegmentRef.current) {
        lastTickSegmentRef.current = currentSegment;
        playTickSound();
        triggerPointerFlick();
      }

      if (state === 'accelerating') {
        // Ramp up speed
        speed = Math.min(maxSpeed, speed + 2400 * dt);
        angleRef.current += speed * dt;
        setRotationAngle(angleRef.current);

        // Check if API result has arrived and we reached max speed
        if (apiResult && speed >= maxSpeed * 0.85) {
          state = 'decelerating';
          decelStartTime = now;
          decelStartAngle = angleRef.current;

          const prizeIndex = prizes.findIndex((p) => p.id === apiResult!.prize.id);
          const targetIndex = prizeIndex >= 0 ? prizeIndex : 0;

          // Target mid-angle in unrotated SVG space (0 index is top center at -90deg)
          const targetMidAngle = (360 - targetIndex * segmentAngle) % 360;
          // Add a natural random offset within segment bounds (+/- 35% of segment)
          const randomOffset = (Math.random() - 0.5) * segmentAngle * 0.7;
          const targetMod = (targetMidAngle + randomOffset + 360) % 360;

          const currentMod = decelStartAngle % 360;
          let delta = (targetMod - currentMod + 360) % 360;
          if (delta < 180) delta += 360; // ensure sufficient travel

          const extraRotations = 360 * 4; // 4 full decelerating rotations
          targetTotalAngle = decelStartAngle + extraRotations + delta;
        } else if (apiError) {
          // Handle API failure gracefully
          setSpinning(false);
          showToast(apiError.message, 'error');
          return;
        }
      } else if (state === 'decelerating') {
        const elapsed = now - decelStartTime;
        const progress = Math.min(1, elapsed / decelDuration);

        // Cubic ease-out deceleration curve
        const easeOut = 1 - Math.pow(1 - progress, 3.2);

        angleRef.current = decelStartAngle + (targetTotalAngle - decelStartAngle) * easeOut;
        setRotationAngle(angleRef.current);

        if (progress >= 1) {
          // Wheel spin complete!
          angleRef.current = targetTotalAngle;
          setRotationAngle(targetTotalAngle);
          setSpinning(false);

          if (apiResult) {
            const isChest = apiResult.prize.id.startsWith('chest_') || (apiResult.prize as any).type === 'CHEST';
            if (isChest) {
              const chestType = (apiResult.prize as any).chestType || (apiResult.prize.id.includes('cosmic') ? 'COSMIC' : apiResult.prize.id.includes('gold') ? 'GOLD' : apiResult.prize.id.includes('silver') ? 'SILVER' : 'BRONZE');
              setChestModalData({
                type: chestType as any,
                label: apiResult.prize.label,
                finalXp: (apiResult as any).finalXp || apiResult.prize.value || 0,
                finalStardust: (apiResult as any).finalStardust || 0,
                itemsWon: (apiResult as any).chestDetails?.itemsWon || [],
              });
            } else {
              setModalOpen(true);
            }
          } else {
            setModalOpen(true);
          }

          playWinSound();
          notifyStardustChanged();
          fetchStatus();
          fetchStats();
          fetchHistory();
          return;
        }
      }

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);
  };

  const handleFreeSpin = async () => {
    if (spinning || !status?.canSpin) return;
    setSpinning(true);
    setSpinResult(null);
    getAudioContext();

    const spinPromise = apiFetch('/roulette/spin', { method: 'POST' });
    startSpinPhysics(spinPromise);
  };

  const handleStardustSpin = async () => {
    if (spinning) return;
    const cost = status?.stardustCostForExtraSpin || 50;
    if ((status?.userStardust || 0) < cost) {
      showToast(`No tienes suficiente Polvo Estelar (requieres ★ ${cost}).`, 'error');
      return;
    }

    setSpinning(true);
    setSpinResult(null);
    getAudioContext();

    const spinPromise = apiFetch('/roulette/spin-stardust', { method: 'POST' });
    startSpinPhysics(spinPromise);
  };

  if (isLoading || !user) {
    return (
      <div className="container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <span style={{ width: '40px', height: '40px', border: '3px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    );
  }

  const prizes = status?.prizes || [];
  const numSegments = prizes.length || 8;
  const segmentAngle = 360 / numSegments;

  const size = 360;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 160;

  return (
    <div className="container" style={{ paddingTop: '28px', paddingBottom: '50px', maxWidth: '950px' }}>
      {/* Top Banner: Streak & Stardust summary */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '16px',
        marginBottom: '24px',
        padding: '14px 20px',
        borderRadius: '16px',
        background: 'linear-gradient(135deg, rgba(139,92,246,0.15) 0%, rgba(245,158,11,0.15) 100%)',
        border: '1px solid rgba(139,92,246,0.3)',
      }}>
        {/* Left: Streak badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            fontSize: '1.6rem',
            padding: '8px 12px',
            borderRadius: '12px',
            background: 'rgba(245,158,11,0.2)',
            border: '1px solid rgba(245,158,11,0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Zap size={22} color="#F59E0B" fill="#F59E0B" />
          </div>
          <div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
              Racha de Giro: {status?.currentStreak || 0} {status?.currentStreak === 1 ? 'Día' : 'Días'}
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '8px',
                background: status?.rouletteTier === 3 ? 'linear-gradient(135deg, #9333EA, #EC4899)' : status?.rouletteTier === 2 ? 'linear-gradient(135deg, #3B82F6, #8B5CF6)' : 'rgba(255,255,255,0.1)',
                color: '#fff',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                boxShadow: status?.rouletteTier === 3 ? '0 0 12px rgba(147, 51, 234, 0.5)' : 'none',
              }}>
                ✦ Nivel {status?.rouletteTier || 1}: {status?.tierName || 'Estándar'}
              </span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              Bono activo: <span style={{ color: '#F59E0B', fontWeight: 700 }}>+{status?.streakBonusPercent || 0}% XP</span> (Racha Récord: {status?.bestStreak || 0}d)
            </div>
          </div>
        </div>

        {/* Right: User Stardust chip */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '20px',
            background: 'rgba(56, 189, 248, 0.15)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            fontSize: '0.9rem',
            fontWeight: 700,
            color: '#38BDF8',
          }}>
            <Star size={14} color="#38BDF8" fill="#38BDF8" style={{ display: 'inline-block', verticalAlign: 'text-bottom', marginRight: '4px' }} /> {status?.userStardust || 0} Polvo Estelar
          </div>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            title={soundEnabled ? 'Sonido activado' : 'Sonido desactivado'}
            className="btn btn--ghost"
            style={{ padding: '8px 12px', borderRadius: '50%', fontSize: '1.1rem' }}
          >
            {soundEnabled ? <Volume2 size={18} color="#38bdf8" /> : <VolumeX size={18} color="#94a3b8" />}
          </button>
        </div>
      </div>

      {/* Main Grid: Wheel + Sidebar */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
        gap: '32px',
        alignItems: 'start',
      }}>
        {/* Left Column: Roulette Wheel */}
        <div className="glass" style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: '28px 20px',
          position: 'relative',
          overflow: 'hidden',
          background: 'radial-gradient(circle at center, rgba(139,92,246,0.08) 0%, rgba(15,23,42,0.6) 100%)',
        }}>
          {/* Pointer Arrow with Physics Flick */}
          <div style={{
            position: 'relative',
            zIndex: 20,
            marginBottom: '-18px',
            filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.6))',
            transform: pointerFlick ? 'translateY(2px) rotate(-12deg)' : 'translateY(0) rotate(0deg)',
            transition: 'transform 0.06s ease-out',
            transformOrigin: 'top center',
          }}>
            <svg width="36" height="42" viewBox="0 0 36 42" fill="none">
              <path d="M18 42L0 6C0 2.68629 8.05887 0 18 0C27.9411 0 36 2.68629 36 6L18 42Z" fill="url(#pointer-grad)" />
              <path d="M18 36L4 6C7.5 2 13 1 18 1C23 1 28.5 2 32 6L18 36Z" fill="#FBBF24" />
              <defs>
                <linearGradient id="pointer-grad" x1="18" y1="0" x2="18" y2="42" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#F59E0B" />
                  <stop offset="1" stopColor="#D97706" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {/* SVG Wheel Box */}
          <div style={{
            position: 'relative',
            width: `min(${size}px, 100%)`,
            aspectRatio: '1 / 1',
            height: 'auto',
            maxWidth: '100%',
          }}>
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
                transform: `rotate(${rotationAngle}deg)`,
                transformOrigin: 'center center',
                filter: 'drop-shadow(0 12px 30px rgba(0,0,0,0.5))',
              }}
            >
              <defs>
                {prizes.map((p, i) => (
                  <radialGradient key={`grad-${i}`} id={`seg-grad-${i}`} cx="50%" cy="50%" r="50%">
                    <stop offset="30%" stopColor={p.color} />
                    <stop offset="100%" stopColor={adjustColorBrightness(p.color, -30)} />
                  </radialGradient>
                ))}
                <radialGradient id="hub-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="60%" stopColor="#1E1B4B" />
                  <stop offset="100%" stopColor="#0F172A" />
                </radialGradient>
              </defs>

              <circle cx={cx} cy={cy} r={radius + 16} fill="#0F172A" stroke="rgba(139,92,246,0.4)" strokeWidth="4" />
              <circle cx={cx} cy={cy} r={radius + 8} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2" />

              {/* 16 LED Bulbs on Rim */}
              {Array.from({ length: 16 }).map((_, idx) => {
                const angle = (idx * 360) / 16;
                const rad = (angle * Math.PI) / 180;
                const lx = cx + (radius + 12) * Math.cos(rad);
                const ly = cy + (radius + 12) * Math.sin(rad);
                const isActive = (idx + ledPhase) % 2 === 0;
                return (
                  <circle
                    key={`led-${idx}`}
                    cx={lx}
                    cy={ly}
                    r="4"
                    fill={isActive ? '#FBBF24' : '#4B5563'}
                    filter={isActive ? 'drop-shadow(0 0 6px #FBBF24)' : 'none'}
                  />
                );
              })}

              {/* Wheel Slices */}
              {prizes.map((prize, i) => {
                const startAngle = -90 - segmentAngle / 2 + i * segmentAngle;
                const endAngle = startAngle + segmentAngle;
                const midAngle = startAngle + segmentAngle / 2;

                const radStart = (startAngle * Math.PI) / 180;
                const radEnd = (endAngle * Math.PI) / 180;
                const radMid = (midAngle * Math.PI) / 180;

                const x1 = cx + radius * Math.cos(radStart);
                const y1 = cy + radius * Math.sin(radStart);
                const x2 = cx + radius * Math.cos(radEnd);
                const y2 = cy + radius * Math.sin(radEnd);

                const pathData = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2} Z`;

                const meta = PRIZE_META[prize.id] || { icon: '✦' };
                const labelLines = getWheelLabelLines(prize.label);

                // Position icon and text radially along the wedge bisector
                const iconR = radius * 0.84;
                const textR = radius * 0.55;

                const iconX = cx + iconR * Math.cos(radMid);
                const iconY = cy + iconR * Math.sin(radMid);
                const textX = cx + textR * Math.cos(radMid);
                const textY = cy + textR * Math.sin(radMid);

                // Radial angle so text stays upright and never collides with borders
                const normMid = ((midAngle % 360) + 360) % 360;
                const radialRot = normMid > 90 && normMid < 270 ? midAngle + 180 : midAngle;

                return (
                  <g key={prize.id}>
                    <path
                      d={pathData}
                      fill={`url(#seg-grad-${i})`}
                      stroke="rgba(255,255,255,0.2)"
                      strokeWidth="1.5"
                    />

                    {/* Outer Icon */}
                    <text
                      x={iconX}
                      y={iconY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      stroke="rgba(0,0,0,0.45)"
                      strokeWidth="1.5"
                      paintOrder="stroke"
                      fontSize="16"
                      transform={`rotate(${radialRot}, ${iconX}, ${iconY})`}
                      style={{ userSelect: 'none', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))' }}
                    >
                      {meta.icon}
                    </text>

                    {/* Clean Text Label (radial, upright, high contrast) */}
                    {labelLines.length === 1 ? (
                      <text
                        x={textX}
                        y={textY}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        stroke="rgba(0,0,0,0.6)"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        fontSize="11"
                        fontWeight="800"
                        transform={`rotate(${radialRot}, ${textX}, ${textY})`}
                        style={{
                          userSelect: 'none',
                          fontFamily: 'system-ui, sans-serif',
                        }}
                      >
                        {labelLines[0]}
                      </text>
                    ) : (
                      <text
                        x={textX}
                        y={textY}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        stroke="rgba(0,0,0,0.6)"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        fontSize="9.5"
                        fontWeight="800"
                        transform={`rotate(${radialRot}, ${textX}, ${textY})`}
                        style={{
                          userSelect: 'none',
                          fontFamily: 'system-ui, sans-serif',
                        }}
                      >
                        <tspan x={textX} dy="-5">{labelLines[0]}</tspan>
                        <tspan x={textX} dy="11">{labelLines[1]}</tspan>
                      </text>
                    )}
                  </g>
                );
              })}

              <circle cx={cx} cy={cy} r="34" fill="url(#hub-grad)" stroke="#FBBF24" strokeWidth="3" filter="drop-shadow(0 0 10px rgba(251,191,36,0.3))" />
              <circle cx={cx} cy={cy} r="22" fill="#0F172A" />

              <polygon
                points={`${cx},${cy - 12} ${cx + 3.5},${cy - 4} ${cx + 12},${cy - 3.5} ${cx + 5.5},${cy + 2} ${cx + 8},${cy + 10.5} ${cx},${cy + 5.5} ${cx - 8},${cy + 10.5} ${cx - 5.5},${cy + 2} ${cx - 12},${cy - 3.5} ${cx - 3.5},${cy - 4}`}
                fill="#FBBF24"
                filter="drop-shadow(0 0 6px rgba(251,191,36,0.6))"
              />
            </svg>
          </div>

          {/* Spin Buttons Section */}
          <div style={{ marginTop: '24px', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
            {/* Free Daily Spin Button */}
            {status?.canSpin ? (
              <button
                onClick={handleFreeSpin}
                disabled={spinning}
                className="btn btn--primary"
                style={{
                  width: '100%',
                  maxWidth: '300px',
                  padding: '14px 24px',
                  fontSize: '1.15rem',
                  fontWeight: 800,
                  borderRadius: '14px',
                  boxShadow: '0 0 24px rgba(139,92,246,0.5), inset 0 1px 0 rgba(255,255,255,0.3)',
                  opacity: spinning ? 0.65 : 1,
                  animation: !spinning ? 'roulette-pulse 2s ease-in-out infinite' : 'none',
                }}
              >
                {spinning ? 'Girando...' : 'GIRAR RULETA DIARIA'}
              </button>
            ) : (
              /* Stardust Spin Button when Free Spin is on Cooldown */
              <div style={{ width: '100%', maxWidth: '320px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  textAlign: 'center',
                  fontSize: '0.85rem',
                  color: 'var(--text-muted)',
                }}>
                  <Clock size={15} color="var(--primary)" style={{ display: 'inline-block', verticalAlign: 'text-bottom', marginRight: '6px' }} /> Próximo giro gratis en: <strong style={{ color: '#FFF' }}>{timeLeft}</strong>
                </div>

                <button
                  onClick={handleStardustSpin}
                  disabled={spinning || (status?.userStardust || 0) < (status?.stardustCostForExtraSpin || 50)}
                  className="btn"
                  style={{
                    width: '100%',
                    padding: '12px 20px',
                    fontSize: '1rem',
                    fontWeight: 700,
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #38BDF8 0%, #0284C7 100%)',
                    color: '#FFF',
                    opacity: spinning || (status?.userStardust || 0) < (status?.stardustCostForExtraSpin || 50) ? 0.5 : 1,
                    cursor: spinning || (status?.userStardust || 0) < (status?.stardustCostForExtraSpin || 50) ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Sparkles size={16} color="#FFF" style={{ display: 'inline-block', verticalAlign: 'text-bottom', marginRight: '6px' }} /> Giro Extra (50 Stardust)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Prizes & Stats */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* User Lifetime Stats Card */}
          <div className="glass" style={{ padding: '20px' }}>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              Mis Estadísticas en la Ruleta
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', textAlign: 'center' }}>
              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--primary)' }}>{stats?.totalSpins || 0}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Giros Totales</div>
              </div>

              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#10B981' }}>+{stats?.totalXpEarned || 0}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>XP Ganado</div>
              </div>

              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#F59E0B' }}>{stats?.highestXpWon || 0}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Máximo XP</div>
              </div>
            </div>
          </div>

          {/* Prizes Breakdown Card */}
          <div className="glass" style={{ padding: '22px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                Premios y Probabilidades
              </h2>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', background: 'rgba(255,255,255,0.05)', padding: '3px 8px', borderRadius: '6px' }}>
                {prizes.length} Recompensas
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', maxHeight: '320px', overflowY: 'auto', paddingRight: '4px' }}>
              {prizes.map((p) => {
                const meta = PRIZE_META[p.id] || { rarity: 'Especial', icon: '✦', badgeBg: 'rgba(255,255,255,0.1)', pct: '?' };
                const isLastWon = spinResult?.prize.id === p.id;

                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      background: isLastWon ? 'rgba(139, 92, 246, 0.2)' : 'rgba(255,255,255,0.03)',
                      border: isLastWon ? '1px solid rgba(139, 92, 246, 0.5)' : '1px solid rgba(255,255,255,0.04)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '8px',
                        background: p.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1.1rem',
                      }}>
                        {meta.icon}
                      </div>
                      <div>
                        <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{p.label}</div>
                        <span style={{
                          fontSize: '0.7rem',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: meta.badgeBg,
                          color: '#F3F4F6',
                        }}>
                          {meta.rarity}
                        </span>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--primary)' }}>
                        {meta.pct}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Probabilidad</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* History Drawer */}
          <div className="glass" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                Historial de Giros
              </h3>
              <button
                onClick={() => setShowHistory(!showHistory)}
                className="btn btn--ghost"
                style={{ fontSize: '0.8rem', padding: '4px 10px' }}
              >
                {showHistory ? 'Ocultar' : `Ver (${history.length})`}
              </button>
            </div>

            {showHistory && (
              <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '200px', overflowY: 'auto' }}>
                {history.length === 0 ? (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', padding: '12px' }}>
                    Aún no tienes giros registrados.
                  </p>
                ) : (
                  history.map((spin) => (
                    <div
                      key={spin.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        background: 'rgba(255,255,255,0.02)',
                        fontSize: '0.83rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>{spin.prizeValue > 0 ? '✦' : '✧'}</span>
                        <span style={{ fontWeight: 500 }}>{spin.prizeLabel}</span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {new Date(spin.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Victory Modal */}
      {mounted && modalOpen && spinResult && createPortal(
        <div
          onClick={() => setModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100dvh',
            background: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(8px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            animation: 'fadeIn 0.3s ease',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass"
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '420px',
              maxHeight: '90dvh',
              overflowY: 'auto',
              margin: 'auto',
              padding: '32px 24px',
              textAlign: 'center',
              borderRadius: '24px',
              border: '1px solid rgba(139, 92, 246, 0.4)',
              boxShadow: '0 20px 50px rgba(0,0,0,0.8), 0 0 30px rgba(139,92,246,0.3)',
              animation: 'scaleUp 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
            }}
          >
            {spinResult.prize.value > 0 && <ConfettiCanvas />}

            <div style={{ position: 'relative', zIndex: 2 }}>
              <div style={{
                fontSize: '3.5rem',
                marginBottom: '12px',
                filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.4))',
                animation: 'bounce 1s infinite alternate',
              }}>
                {PRIZE_META[spinResult.prize.id]?.icon || '✦'}
              </div>

              <h2 style={{ fontSize: '1.6rem', fontWeight: 800, marginBottom: '6px' }}>
                {spinResult.prize.id === 'nothing' ? '¡Vaya!' : '¡Felicidades!'}
              </h2>

              <p style={{ fontSize: '1rem', color: 'var(--text-muted)', marginBottom: '20px' }}>
                {spinResult.message}
              </p>

              {(spinResult.finalXp || spinResult.prize.value) > 0 && (
                <div style={{
                  display: 'inline-flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '12px 28px',
                  borderRadius: '24px',
                  background: 'linear-gradient(135deg, rgba(139,92,246,0.3) 0%, rgba(245,158,11,0.3) 100%)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  marginBottom: '24px',
                }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#FFF' }}>
                    ✦ +{spinResult.finalXp || spinResult.prize.value} XP
                  </div>
                  {(spinResult.streakBonusPercent || 0) > 0 && (
                    <div style={{ fontSize: '0.78rem', color: '#FBBF24', fontWeight: 700 }}>
                      Incluye +{spinResult.streakBonusPercent}% por tu racha diaria
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={() => setModalOpen(false)}
                className="btn btn--primary"
                style={{
                  width: '100%',
                  padding: '12px',
                  fontSize: '1rem',
                  fontWeight: 700,
                  borderRadius: '12px',
                }}
              >
                ¡Reclamar Recompensa!
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 3D Animated Chest Opening Modal */}
      <ChestOpeningModal
        isOpen={!!chestModalData}
        onClose={() => setChestModalData(null)}
        chestData={chestModalData}
      />

      {/* Global CSS animations */}
      <style>{`
        @keyframes roulette-pulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(139,92,246,0.4); }
          50% { box-shadow: 0 0 0 16px rgba(139,92,246,0); }
        }
        @keyframes scaleUp {
          from { opacity: 0; transform: scale(0.8); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes bounce {
          from { transform: translateY(0); }
          to { transform: translateY(-8px); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>
    </div>
  );
}

function adjustColorBrightness(hex: string, percent: number): string {
  let num = parseInt(hex.replace('#', ''), 16);
  if (isNaN(num)) return hex;
  let amt = Math.round(2.55 * percent);
  let R = (num >> 16) + amt;
  let G = ((num >> 8) & 0x00ff) + amt;
  let B = (num & 0x0000ff) + amt;

  return (
    '#' +
    (
      0x1000000 +
      (R < 255 ? (R < 1 ? 0 : R) : 255) * 0x10000 +
      (G < 255 ? (G < 1 ? 0 : G) : 255) * 0x100 +
      (B < 255 ? (B < 1 ? 0 : B) : 255)
    )
      .toString(16)
      .slice(1)
  );
}

export default function RoulettePage() {
  return (
    <ClientOnly>
      <RouletteContent />
    </ClientOnly>
  );
}
