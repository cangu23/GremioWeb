'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { hasAnyRole, getPrimaryRole, getEffectivePlan } from '@gremio-estelar/shared';
import { useToast } from '@/lib/ToastContext';

export interface IDCardUser {
  id: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  role?: string | null;
  displayedRole?: string | null;
  plan?: string | null;
  level?: number | null;
  isVerified?: boolean;
  vtuberProfile?: { displayName?: string | null; avatarUrl?: string | null; isApproved?: boolean; isVerified?: boolean } | null;
  streamerProfile?: { displayName?: string | null; avatarUrl?: string | null; isApproved?: boolean; isVerified?: boolean } | null;
}

export function canUseCustomIDCard(user: IDCardUser | null | undefined): boolean {
  if (!user) return false;
  const plan = (user.plan || '').toUpperCase();
  if (['ASTRO', 'NOVA', 'STELLAR', 'ESTELAR', 'PREMIUM', 'VIP'].includes(plan)) return true;
  if (user.vtuberProfile?.isApproved === true || user.streamerProfile?.isApproved === true) return true;
  return hasAnyRole(user.role, [
    'VTUBER', 'STREAMER', 'MAID', 'ARTIST', 'CLIPPER', 'PARTNER',
    'STAFF', 'MODERATOR', 'MOD', 'ADMIN', 'OWNER',
  ]);
}

const THEMES = [
  {
    id: 'obsidian-gold',
    label: 'Obsidiana & Oro',
    bg1: '#0d0d14',
    bg2: '#1f1826',
    accent: '#fbbf24',
    accent2: '#c084fc',
  },
  {
    id: 'nebula-violet',
    label: 'Nebulosa Violeta',
    bg1: '#0f0a1f',
    bg2: '#2e1065',
    accent: '#a78bfa',
    accent2: '#38bdf8',
  },
  {
    id: 'stellar-cyan',
    label: 'Cian Estelar',
    bg1: '#07131e',
    bg2: '#0f2942',
    accent: '#38bdf8',
    accent2: '#818cf8',
  },
  {
    id: 'sakura-rose',
    label: 'Rosa Sakuya',
    bg1: '#1a0c18',
    bg2: '#3b102d',
    accent: '#f472b6',
    accent2: '#fbbf24',
  },
  {
    id: 'cafe-hoshizora',
    label: 'Café Hoshizora',
    bg1: '#1a1410',
    bg2: '#322419',
    accent: '#d4a030',
    accent2: '#f5e6d3',
  },
];

const BADGE_MODES = [
  { id: 'role', label: 'Rol principal' },
  { id: 'plan', label: 'Plan activo' },
  { id: 'level', label: 'Nivel' },
] as const;

type BadgeMode = (typeof BADGE_MODES)[number]['id'];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  user: IDCardUser | null | undefined;
}

export default function MemberIDCardModal({ isOpen, onClose, user }: Props) {
  const { showToast } = useToast();
  const [mounted, setMounted] = useState(false);
  const [themeId, setThemeId] = useState(THEMES[0].id);
  const [tagline, setTagline] = useState('Creador de Gremio Estelar');
  const [badgeMode, setBadgeMode] = useState<BadgeMode>('role');
  const [exporting, setExporting] = useState(false);

  const eligible = canUseCustomIDCard(user);
  const storageKey = user?.id ? `gremio_idcard_v1_${user.id}` : null;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.themeId && THEMES.some((t) => t.id === parsed.themeId)) setThemeId(parsed.themeId);
        if (typeof parsed.tagline === 'string') setTagline(parsed.tagline.slice(0, 44));
        if (['role', 'plan', 'level'].includes(parsed.badgeMode)) setBadgeMode(parsed.badgeMode);
      }
    } catch {}
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || !eligible || typeof window === 'undefined') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ themeId, tagline, badgeMode }));
    } catch {}
  }, [storageKey, eligible, themeId, tagline, badgeMode]);

  if (!isOpen || !mounted || !user) return null;

  const theme = THEMES.find((t) => t.id === themeId) || THEMES[0];
  const displayName =
    user.vtuberProfile?.displayName ||
    user.streamerProfile?.displayName ||
    user.displayName ||
    user.username;
  const avatarUrl =
    user.avatarUrl ||
    user.vtuberProfile?.avatarUrl ||
    user.streamerProfile?.avatarUrl ||
    null;
  const roleLabel = getPrimaryRole(user.role || 'USER', user.displayedRole || null);
  const planLabel = getEffectivePlan(user.plan || 'FREE', user.role || 'USER');
  const badgeText =
    badgeMode === 'plan'
      ? `PLAN ${planLabel}`
      : badgeMode === 'level'
      ? `NIVEL ${user.level || 1}`
      : roleLabel;
  const serial = `GE-${(user.id || '000000').slice(-6).toUpperCase()}`;

  const handleCopyProfile = () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/profile/${user.id}`;
    navigator.clipboard.writeText(url).then(() => {
      showToast('Enlace de tu perfil copiado', 'success');
    }).catch(() => {});
  };

  const handleDownloadPng = async () => {
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 675;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas no disponible');

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, 1200, 675);
      bg.addColorStop(0, theme.bg1);
      bg.addColorStop(1, theme.bg2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1200, 675);

      // Ambient glow orb
      const orb = ctx.createRadialGradient(980, 120, 40, 980, 120, 460);
      orb.addColorStop(0, `${theme.accent}44`);
      orb.addColorStop(1, 'transparent');
      ctx.fillStyle = orb;
      ctx.fillRect(0, 0, 1200, 675);

      // Subtle frame
      ctx.strokeStyle = `${theme.accent}88`;
      ctx.lineWidth = 4;
      ctx.strokeRect(36, 36, 1128, 603);

      // Header text
      ctx.fillStyle = theme.accent;
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('GREMIO ESTELAR // ID OFICIAL', 84, 102);

      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 20px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(serial, 1116, 102);
      ctx.textAlign = 'left';

      // Avatar circle
      const cx = 230;
      const cy = 345;
      const r = 132;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      let drewImg = false;
      if (avatarUrl) {
        const src = avatarUrl.startsWith('http')
          ? `/api/uploads/proxy?url=${encodeURIComponent(avatarUrl)}`
          : avatarUrl;
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('img'));
            img.src = src;
          });
          ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
          drewImg = true;
        } catch {}
      }
      if (!drewImg) {
        const avGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        avGrad.addColorStop(0, theme.accent);
        avGrad.addColorStop(1, theme.accent2);
        ctx.fillStyle = avGrad;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.fillStyle = '#0d0d14';
        ctx.font = '800 110px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((displayName || 'G').charAt(0).toUpperCase(), cx, cy + 6);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();

      // Badge pill
      ctx.fillStyle = `${theme.accent}28`;
      ctx.strokeStyle = `${theme.accent}aa`;
      ctx.lineWidth = 2;
      const badgeW = Math.max(170, badgeText.length * 16 + 44);
      ctx.beginPath();
      ctx.roundRect(420, 210, badgeW, 44, 22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.font = '800 20px system-ui, sans-serif';
      ctx.fillText(badgeText, 444, 239);

      // Name & handle
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 58px system-ui, -apple-system, sans-serif';
      ctx.fillText(displayName.slice(0, 22), 420, 324);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 30px system-ui, sans-serif';
      ctx.fillText(`@${user.username}`, 420, 372);

      // Tagline
      if (tagline.trim()) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '500 26px system-ui, sans-serif';
        ctx.fillText(tagline.trim().slice(0, 44), 420, 440);
      }

      // Footer line
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(84, 548);
      ctx.lineTo(1116, 548);
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.fillText('gremioestelar.com', 84, 594);

      ctx.fillStyle = theme.accent2;
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`NIVEL ${user.level || 1}  •  ${planLabel}`, 1116, 594);

      const link = document.createElement('a');
      link.download = `gremio-id-${user.username}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('ID Card descargada en PNG', 'success');
    } catch {
      showToast('No se pudo exportar la ID Card', 'error');
    } finally {
      setExporting(false);
    }
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10070,
        background: 'rgba(0,0,0,0.78)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 'min(620px, 100%)',
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: '24px',
          borderRadius: '22px',
          background: '#111220',
          border: '1px solid rgba(255,255,255,0.12)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          color: '#fff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900 }}>ID Card Estelar</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
              Credencial digital personalizable para creadores, staff y planes Premium.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: '50%', width: '32px', height: '32px', color: '#cbd5e1', cursor: 'pointer' }}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        {/* Live Preview */}
        <div
          style={{
            position: 'relative',
            borderRadius: '18px',
            padding: '20px',
            background: `linear-gradient(135deg, ${theme.bg1} 0%, ${theme.bg2} 100%)`,
            border: `1.5px solid ${theme.accent}88`,
            boxShadow: `0 12px 32px rgba(0,0,0,0.45), 0 0 24px ${theme.accent}22`,
            marginBottom: '18px',
            overflow: 'hidden',
            filter: eligible ? 'none' : 'grayscale(0.45) brightness(0.75)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.14em', color: theme.accent, marginBottom: '14px' }}>
            <span>GREMIO ESTELAR // ID OFICIAL</span>
            <span style={{ color: 'rgba(255,255,255,0.55)', fontFamily: 'monospace' }}>{serial}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div style={{
              width: '74px', height: '74px', borderRadius: '50%', flexShrink: 0,
              border: `3px solid ${theme.accent}`,
              background: avatarUrl ? `url("${avatarUrl}") center/cover` : `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: 900, fontSize: '1.8rem', color: '#0d0d14',
            }}>
              {!avatarUrl && (displayName || 'G').charAt(0).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{
                display: 'inline-block', padding: '2px 10px', borderRadius: '999px',
                background: `${theme.accent}22`, border: `1px solid ${theme.accent}88`,
                color: theme.accent, fontSize: '0.66rem', fontWeight: 800, marginBottom: '6px',
              }}>
                {badgeText}
              </span>
              <div style={{ fontSize: '1.3rem', fontWeight: 900, lineHeight: 1.15, wordBreak: 'break-word' }}>{displayName}</div>
              <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>@{user.username}</div>
              {tagline.trim() && (
                <div style={{ fontSize: '0.82rem', color: '#e2e8f0', marginTop: '6px' }}>{tagline}</div>
              )}
            </div>
          </div>
        </div>

        {!eligible ? (
          <div style={{
            padding: '16px', borderRadius: '14px',
            background: 'rgba(251, 191, 36, 0.08)',
            border: '1px solid rgba(251, 191, 36, 0.3)',
            textAlign: 'center',
          }}>
            <p style={{ margin: '0 0 12px', fontSize: '0.88rem', color: '#fde68a', fontWeight: 600 }}>
              La ID Card personalizable es exclusiva para planes Premium (Astro, Nova, Stellar), VTubers, Streamers y Staff.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link href="/premium" onClick={onClose} className="btn" style={{ padding: '10px 18px', borderRadius: '10px', background: 'linear-gradient(135deg, #fbbf24, #d97706)', color: '#000', fontWeight: 800, textDecoration: 'none' }}>
                Ver planes Premium
              </Link>
              <Link href="/postulaciones" onClick={onClose} className="btn" style={{ padding: '10px 18px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', textDecoration: 'none' }}>
                Postular como Creador
              </Link>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>Tema visual</label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '10px',
                      border: themeId === t.id ? `2px solid ${t.accent}` : '1px solid rgba(255,255,255,0.12)',
                      background: `linear-gradient(135deg, ${t.bg1}, ${t.bg2})`,
                      color: themeId === t.id ? t.accent : '#e2e8f0',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>
                  Lema ({tagline.length}/44)
                </label>
                <input
                  type="text"
                  maxLength={44}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="input"
                  style={{ width: '100%', boxSizing: 'border-box', fontSize: '0.86rem' }}
                  placeholder="Tu frase o especialidad"
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>Etiqueta destacada</label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {BADGE_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setBadgeMode(m.id)}
                      style={{
                        padding: '7px 10px',
                        borderRadius: '8px',
                        border: badgeMode === m.id ? `1.5px solid ${theme.accent}` : '1px solid rgba(255,255,255,0.12)',
                        background: badgeMode === m.id ? `${theme.accent}22` : 'rgba(255,255,255,0.03)',
                        color: badgeMode === m.id ? '#fff' : '#94a3b8',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownloadPng}
                className="btn"
                style={{
                  flex: 1,
                  minWidth: '180px',
                  padding: '12px 18px',
                  borderRadius: '12px',
                  border: 'none',
                  background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
                  color: '#0d0d14',
                  fontWeight: 900,
                  cursor: exporting ? 'wait' : 'pointer',
                }}
              >
                {exporting ? 'Generando PNG...' : 'Descargar ID Card (PNG)'}
              </button>
              <button
                type="button"
                onClick={handleCopyProfile}
                className="btn"
                style={{
                  padding: '12px 16px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.18)',
                  background: 'rgba(255,255,255,0.04)',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Copiar enlace
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
