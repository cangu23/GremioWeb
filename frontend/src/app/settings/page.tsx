'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { useRouter } from 'next/navigation';
import ClientOnly from '@/lib/ClientOnly';
import { useToast } from '@/lib/ToastContext';
import { useSocketMedia, type CropMetadata } from '@/lib/hooks/useSocketMedia';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import Link from 'next/link';
import {
  hasAnyRole,
  isStaffRole,
  parseUserRoles,
  getPrimaryRole,
  getEffectivePlan,
  getPlanLabel,
  planMeetsOrExceeds,
  canUseBannerImage,
  canUseAvatarGif,
  canUseBannerGif,
  canUseProfileParticles,
  canChangeDisplayName,
  canUseProfileBg,
  isAnimatedImageUrl,
  PROFILE_BG_DEFAULT,
  PROFILE_BG_PRESETS,
} from '@gremio-estelar/shared';

import RoleBadge from '@/components/ui/RoleBadge';
import ImageCropperModal from '@/components/ui/ImageCropperModal';
import ProfileAudioUploader from '@/components/profile/ProfileAudioUploader';
import { normalizeUsername } from '@/lib/user-display';
import { getPlanAvatarBorder } from '@/lib/plan-avatar-border';

const AURA_PRESETS = [
  { id: 'violet', label: 'Violeta Estelar', hex: '#8b5cf6' },
  { id: 'cyan', label: 'Cian Ciber', hex: '#06b6d4' },
  { id: 'crimson', label: 'Carmesí Eclipse', hex: '#dc2626' },
  { id: 'gold', label: 'Oro Solar', hex: '#f59e0b' },
  { id: 'emerald', label: 'Esmeralda', hex: '#10b981' },
  { id: 'sakura', label: 'Sakura Neón', hex: '#ec4899' },
  { id: 'indigo', label: 'Índigo Profundo', hex: '#4f46e5' },
  { id: 'obsidian', label: 'Obsidiana', hex: '#27272a' },
];

type SettingsTab = 'profile' | 'appearance' | 'account';
type PreviewMode = 'card' | 'profile';

function UserSettings() {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const { uploadAndWait } = useSocketMedia();

  const canBannerImg = canUseBannerImage(user?.plan, user?.role);
  const canAvatarGif = canUseAvatarGif(user?.plan, user?.role);
  const canBannerGif = canUseBannerGif(user?.plan, user?.role);
  const canParticles = canUseProfileParticles(user?.plan, user?.role);
  const canRename = canChangeDisplayName(user?.plan, user?.role);

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('card');
  const [showDirectUrls, setShowDirectUrls] = useState(false);

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [bannerColor, setBannerColor] = useState('#8b5cf6');
  const [bannerUrl, setBannerUrl] = useState('');
  const [displayedRole, setDisplayedRole] = useState('');
  const [profileBg, setProfileBg] = useState(PROFILE_BG_DEFAULT);
  const [profileParticles, setProfileParticles] = useState('OFF');

  const [saving, setSaving] = useState(false);
  const [togglingFrame, setTogglingFrame] = useState(false);

  // Upload & Cropper states
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperSrc, setCropperSrc] = useState<string | null>(null);
  const [cropperType, setCropperType] = useState<'avatar' | 'banner'>('avatar');
  const [cropperIsGif, setCropperIsGif] = useState(false);

  // Discord Connection states
  const [discordLink, setDiscordLink] = useState<{ connected: boolean; discordUsername?: string }>({ connected: false });
  const [connectingDiscord, setConnectingDiscord] = useState(false);
  const [unlinkingDiscord, setUnlinkingDiscord] = useState(false);

  // Delete account modal
  const [mounted, setMounted] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Handle Discord OAuth callback query params (?discord_connected=true / ?error=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('discord_connected');
    const oauthError = params.get('error');

    if (connected === 'true') {
      showToast('✦ Cuenta de Discord vinculada y sincronizada con el servidor oficial.', 'success');
      setActiveTab('account');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (oauthError) {
      const errorMap: Record<string, string> = {
        discord_connect_cancelled: 'Vinculación con Discord cancelada.',
        state_missing: 'La sesión de vinculación expiró. Intenta conectar Discord de nuevo.',
        state_invalid: 'Token de seguridad inválido. Intenta conectar Discord nuevamente.',
        state_mismatch: 'Error de verificación CSRF. Intenta conectar Discord nuevamente.',
      };
      showToast(errorMap[oauthError] || oauthError, 'error');
      setActiveTab('account');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ success: boolean; data: { connected: boolean; discordUsername?: string } }>('/ecosystem/discord-status')
      .then((res) => {
        if (res?.data) setDiscordLink(res.data);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      setDisplayName(user.displayName || '');
      setAvatarUrl(user.avatarUrl || '');
      setBio(user.bio || '');
      setBannerColor(user.bannerColor || '#8b5cf6');
      setBannerUrl((user as any).bannerUrl || user.vtuberProfile?.bannerUrl || (user as any).streamerProfile?.bannerUrl || '');
      setDisplayedRole(user.displayedRole || '');
      setProfileBg(user.profileBg || PROFILE_BG_DEFAULT);
      setProfileParticles(user.profileParticles || 'OFF');
    }
  }, [user, isLoading, router]);

  const handleConnectDiscord = async () => {
    setConnectingDiscord(true);
    try {
      const res = await apiFetch<{ connectUrl: string }>('/auth/discord/connect/init', {
        method: 'POST',
      });
      if (res?.connectUrl) {
        window.location.href = res.connectUrl;
        return;
      }
      showToast('No se pudo iniciar la conexión con Discord.', 'error');
    } catch (err: any) {
      showToast(err?.message || 'Error al iniciar la conexión con Discord.', 'error');
    } finally {
      setConnectingDiscord(false);
    }
  };

  const handleUnlinkDiscord = async () => {
    if (!confirm('¿Deseas desconectar tu cuenta de Discord?')) return;
    setUnlinkingDiscord(true);
    try {
      await apiFetch('/ecosystem/discord-link', { method: 'DELETE' });
      setDiscordLink({ connected: false });
      showToast('✦ Cuenta de Discord desconectada.', 'success');
    } catch (err: any) {
      showToast(`Error al desconectar: ${err?.message || err}`, 'error');
    } finally {
      setUnlinkingDiscord(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>, type: 'avatar' | 'banner' = 'avatar') => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
    if (isGif) {
      if (type === 'avatar' && !canAvatarGif) {
        showToast('Los avatares animados (GIF) son exclusivos de miembros Premium (Plan Astro o superior).', 'error');
        if (e.target) e.target.value = '';
        return;
      }
      if (type === 'banner' && !canBannerGif) {
        showToast('Los banners animados (GIF) son exclusivos de los Planes Nova Pro y Stellar Elite.', 'error');
        if (e.target) e.target.value = '';
        return;
      }
    }

    if (type === 'banner' && !canBannerImg) {
      showToast('Las imágenes de banner requieren Plan Astro o superior (o rol de Creador).', 'error');
      if (e.target) e.target.value = '';
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    setCropperSrc(tempUrl);
    setCropperType(type);
    setCropperIsGif(isGif);
    setCropperOpen(true);
    if (e.target) e.target.value = '';
  };

  const openCropperForExisting = (src: string, type: 'avatar' | 'banner') => {
    if (!src) return;
    const isGif = isAnimatedImageUrl(src);
    setCropperSrc(src);
    setCropperType(type);
    setCropperIsGif(isGif);
    setCropperOpen(true);
  };

  const handleCropComplete = async (croppedBlob: Blob, cropMeta?: CropMetadata) => {
    const type = cropperType;
    const setUploading = type === 'avatar' ? setUploadingAvatar : setUploadingBanner;
    const setUrl = type === 'avatar' ? setAvatarUrl : setBannerUrl;

    setUploading(true);
    try {
      const isGif = croppedBlob.type === 'image/gif';
      const ext = isGif ? 'gif' : 'webp';
      const mimeType = isGif ? 'image/gif' : 'image/webp';
      const croppedFile = new File([croppedBlob], `${type}_${Date.now()}.${ext}`, { type: mimeType });
      const url = await uploadAndWait(croppedFile, `/uploads/${type}`, { crop: cropMeta });
      setUrl(url);

      // Persistir inmediatamente en el perfil del usuario para confirmar el guardado real
      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(type === 'avatar' ? { avatarUrl: url } : { bannerUrl: url }),
      });

      window.dispatchEvent(new Event('user-refetched'));
      setCropperOpen(false);
      showToast(
        `✓ ${type === 'avatar' ? 'Foto de perfil guardada y aplicada' : 'Banner guardado y aplicado'}${isGif ? ' (GIF animado)' : ''}`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al subir o guardar la imagen';
      showToast(`Error: ${msg}`, 'error');
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setUploading(false);
    }
  };

  const togglePlanFrame = async () => {
    const nextHidden = !(user?.profileFrame === 'OFF');
    setTogglingFrame(true);
    try {
      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ profileFrame: nextHidden ? 'OFF' : 'PLAN' }),
      });
      showToast(nextHidden ? 'Marco del plan ocultado' : 'Marco del plan equipado', 'success');
      window.dispatchEvent(new Event('user-refetched'));
    } catch (err: unknown) {
      showToast(`Error: ${err instanceof Error ? err.message : 'Error desconocido'}`, 'error');
    } finally {
      setTogglingFrame(false);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user) return;

    const trimmedAvatar = avatarUrl.trim();
    const trimmedBanner = bannerUrl.trim();

    if (trimmedAvatar && trimmedAvatar !== (user.avatarUrl || '') && isAnimatedImageUrl(trimmedAvatar) && !canAvatarGif) {
      showToast('Los avatares animados (GIF) requieren Plan Astro o superior.', 'error');
      return;
    }

    if (trimmedBanner && !canBannerImg) {
      showToast('Las imágenes de banner requieren Plan Astro o superior.', 'error');
      return;
    }

    if (trimmedBanner && isAnimatedImageUrl(trimmedBanner) && !canBannerGif) {
      showToast('Los banners animados (GIF) requieren Plan Nova Pro o Stellar Elite.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        avatarUrl: trimmedAvatar || undefined,
        bio: bio.trim(),
        bannerColor: bannerColor || undefined,
        displayedRole: displayedRole || undefined,
      };

      if (canRename || !user.displayName) {
        payload.displayName = displayName.trim() || undefined;
      }

      if (canBannerImg) {
        payload.bannerUrl = trimmedBanner || null;
      } else {
        payload.bannerUrl = null;
      }

      // Only persist VIP canvas/particles if the user actually holds the required plan
      if (canUseProfileBg(user.plan, user.role, profileBg)) {
        payload.profileBg = profileBg;
      }

      if (canParticles) {
        payload.profileParticles = profileParticles || 'OFF';
      }

      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      const skippedPreviewFeatures =
        (!canUseProfileBg(user.plan, user.role, profileBg) && profileBg !== PROFILE_BG_DEFAULT) ||
        (!canParticles && profileParticles === 'COSMIC');

      showToast(
        skippedPreviewFeatures
          ? 'Perfil guardado. Los efectos en modo Vista Previa requieren mejorar tu plan para aplicarse.'
          : '✦ Perfil actualizado correctamente.',
        'success'
      );
      await apiFetch('/users/me').catch(() => null);
      window.dispatchEvent(new Event('user-refetched'));
      setTimeout(() => window.location.reload(), 700);
    } catch (err: unknown) {
      showToast(`Error: ${err instanceof Error ? err.message : 'Error desconocido'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    if (normalizeUsername(deleteConfirmName) !== user.username) {
      showToast('El nombre de usuario no coincide con tu cuenta', 'error');
      return;
    }
    setDeleting(true);
    try {
      await apiFetch('/users/me', { method: 'DELETE' });
      showToast('Tu cuenta ha sido eliminada. ¡Hasta pronto!', 'success');
      setDeleteOpen(false);
      await logout();
      router.push('/');
    } catch (err: unknown) {
      showToast(`Error: ${err instanceof Error ? err.message : 'Error al eliminar la cuenta'}`, 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="container" style={{ padding: '48px', textAlign: 'center' }}>
        <span
          style={{
            width: '28px',
            height: '28px',
            border: '2px solid rgba(255,255,255,0.1)',
            borderTopColor: 'var(--primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
            display: 'inline-block',
          }}
        />
      </div>
    );
  }
  if (!user) return null;

  const effectivePlan = getEffectivePlan(user.plan, user.role);
  const planLabel = getPlanLabel(user.plan, user.role);
  const canNovaCanvas = planMeetsOrExceeds(user.plan, user.role, 'NOVA');
  const planFrameHidden = user?.profileFrame === 'OFF';
  const planBorder = getPlanAvatarBorder(user?.plan, user?.role);

  const previewBgBlocked = !canUseProfileBg(user.plan, user.role, profileBg) && profileBg !== PROFILE_BG_DEFAULT;
  const previewParticlesBlocked = !canParticles && profileParticles === 'COSMIC';
  const isPreviewingLockedPerks = previewBgBlocked || previewParticlesBlocked;

  const accountRoles = parseUserRoles(user.role);
  const displayableRoles = Array.from(
    new Set([
      ...accountRoles,
      ...(user.vtuberProfile?.isApproved ? ['VTUBER'] : []),
      ...((user as any).streamerProfile?.isApproved ? ['STREAMER'] : []),
    ])
  );
  const effectiveShownRole =
    displayedRole ||
    (user.vtuberProfile?.isApproved
      ? 'VTUBER'
      : (user as any).streamerProfile?.isApproved
        ? 'STREAMER'
        : getPrimaryRole(user.role, null));

  const previewBanner = canBannerImg && bannerUrl ? bannerUrl : '';
  const showPreviewParticles = profileParticles === 'COSMIC';

  const planTierBadgeColor =
    effectivePlan === 'STELLAR'
      ? '#fbbf24'
      : effectivePlan === 'NOVA'
        ? '#c084fc'
        : effectivePlan === 'ASTRO'
          ? '#38bdf8'
          : '#94a3b8';

  const benefitsChecklist = [
    { label: 'Aura y cabecera', unlocked: true, req: 'Gratis' },
    { label: 'Cambiar nombre', unlocked: canRename, req: 'ASTRO+' },
    { label: 'Avatar GIF', unlocked: canAvatarGif, req: 'ASTRO+' },
    { label: 'Banner imagen', unlocked: canBannerImg, req: 'ASTRO+' },
    { label: 'Marco de plan', unlocked: effectivePlan !== 'FREE', req: 'ASTRO+' },
    { label: 'Banner GIF y Lienzos', unlocked: canNovaCanvas, req: 'NOVA+' },
    { label: 'Partículas e Imperial', unlocked: canParticles, req: 'STELLAR' },
  ];

  const unlockedPerks = benefitsChecklist.filter((b) => b.unlocked);
  const lockedPerks = benefitsChecklist.filter((b) => !b.unlocked);

  return (
    <div
      className="container"
      style={{
        paddingTop: '24px',
        paddingBottom: '56px',
        maxWidth: activeTab === 'account' ? '820px' : '1160px',
        margin: '0 auto',
        transition: 'max-width 0.25s ease',
      }}
    >
      {/* ── STUDIO HEADER ── */}
      <div
        className="glass"
        style={{
          padding: '22px 24px',
          borderRadius: '20px',
          marginBottom: '22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
          border: `1px solid ${planTierBadgeColor}33`,
          background: `radial-gradient(circle at top right, ${planTierBadgeColor}14, transparent 55%), var(--glass-bg)`,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 900, margin: 0, letterSpacing: '-0.02em' }}>
              Estudio de Perfil
            </h1>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                padding: '3px 10px',
                borderRadius: '999px',
                background: `${planTierBadgeColor}20`,
                border: `1px solid ${planTierBadgeColor}55`,
                color: planTierBadgeColor,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Plan {planLabel}
            </span>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>
            Personaliza tu identidad visual, encuadra tus imágenes o GIFs y gestiona tu cuenta.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <Link
            href="/inscripcion"
            className="btn btn--outline"
            style={{
              padding: '9px 14px',
              fontSize: '0.82rem',
              borderRadius: '10px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            📜 Carnet del Gremio
          </Link>
          <Link
            href={`/profile/${user.id}`}
            className="btn"
            style={{
              padding: '9px 16px',
              fontSize: '0.84rem',
              borderRadius: '10px',
              fontWeight: 700,
              background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            Ver mi perfil ↗
          </Link>
        </div>
      </div>

      {/* ── CREATOR PORTAL BANNER ── */}
      {hasAnyRole(user.role, ['VTUBER', 'STREAMER', 'MAID']) && (
        <div
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            marginBottom: '20px',
            background: 'rgba(56, 189, 248, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <span style={{ fontSize: '0.86rem', color: '#38bdf8', fontWeight: 600 }}>
            ✦ Eres creador oficial: edita tu lore, horarios y redes desde tu panel de creador.
          </span>
          <Link
            href={hasAnyRole(user.role, ['VTUBER', 'MAID']) ? '/vtuber-profile' : '/streamer-profile'}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              background: '#38bdf8',
              color: '#08101a',
              fontWeight: 800,
              fontSize: '0.8rem',
              textDecoration: 'none',
            }}
          >
            Ir a Perfil {hasAnyRole(user.role, ['VTUBER', 'MAID']) ? 'VTuber' : 'Streamer'} →
          </Link>
        </div>
      )}

      {/* ── NAVIGATION TABS ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '8px',
          marginBottom: '24px',
          padding: '6px',
          borderRadius: '16px',
          background: 'var(--glass-bg)',
          border: '1px solid var(--glass-border)',
        }}
      >
        {[
          { id: 'profile' as const, label: 'Perfil e Identidad', badge: null },
          { id: 'appearance' as const, label: 'Personalización y VIP', badge: effectivePlan === 'FREE' ? 'PRO' : effectivePlan },
          { id: 'account' as const, label: 'Cuenta y Discord', badge: discordLink.connected ? '✓' : null },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '11px 16px',
                borderRadius: '11px',
                background: active
                  ? 'linear-gradient(135deg, rgba(139,92,246,0.25), rgba(124,58,237,0.18))'
                  : 'transparent',
                border: active ? '1px solid rgba(139,92,246,0.45)' : '1px solid transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: 'pointer',
                transition: 'all 0.2s',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  style={{
                    fontSize: '0.64rem',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: tab.badge === '✓' ? 'rgba(56,189,248,0.2)' : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                    color: tab.badge === '✓' ? '#38bdf8' : '#fff',
                    fontWeight: 800,
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── MAIN WORKSPACE GRID ── */}
      <div
        className={activeTab === 'account' ? undefined : 'profile-studio-grid'}
        style={activeTab === 'account' ? { display: 'grid', gridTemplateColumns: '1fr', gap: '24px' } : undefined}
      >
        {/* LEFT COLUMN: CONTROLS */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0 }}>
          {activeTab === 'profile' && (
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* 1. VISUAL AVATAR & BANNER STUDIO */}
              <div
                className="glass"
                style={{
                  borderRadius: '20px',
                  overflow: 'hidden',
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(15, 16, 28, 0.72)',
                }}
              >
                {/* Interactive Banner Header */}
                <div
                  style={{
                    position: 'relative',
                    height: '164px',
                    background: previewBanner ? `url("${previewBanner}") center/cover no-repeat` : bannerColor || '#8b5cf6',
                    transition: 'background 0.25s ease',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(180deg, rgba(0,0,0,0.16) 0%, rgba(12,13,24,0.84) 100%)',
                    }}
                  />

                  {/* Top-left capability pill */}
                  <div
                    style={{
                      position: 'absolute',
                      top: '12px',
                      left: '14px',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      background: 'rgba(10,12,24,0.72)',
                      backdropFilter: 'blur(8px)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      color: canBannerGif ? '#34d399' : canBannerImg ? '#c4b5fd' : '#7dd3fc',
                      zIndex: 2,
                    }}
                  >
                    {canBannerGif
                      ? 'Banner HD / GIF ✓'
                      : canBannerImg
                        ? 'Banner HD ✓ (GIF: NOVA+)'
                        : 'Cabecera de color (Imagen: ASTRO+)'}
                  </div>

                  {/* Banner quick toolbar */}
                  <div
                    style={{
                      position: 'absolute',
                      top: '12px',
                      right: '12px',
                      display: 'flex',
                      gap: '8px',
                      flexWrap: 'wrap',
                      zIndex: 2,
                    }}
                  >
                    {canBannerImg ? (
                      <>
                        <button
                          type="button"
                          onClick={() => bannerInputRef.current?.click()}
                          disabled={uploadingBanner}
                          style={overlayActionBtnStyle}
                        >
                          {uploadingBanner ? 'Subiendo...' : 'Subir Banner'}
                        </button>
                        {bannerUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => openCropperForExisting(bannerUrl, 'banner')}
                              style={overlayActionBtnStyle}
                            >
                              Ajustar
                            </button>
                            <button
                              type="button"
                              onClick={() => setBannerUrl('')}
                              style={{ ...overlayActionBtnStyle, borderColor: 'rgba(239,68,68,0.5)', color: '#fca5a5' }}
                            >
                              Quitar
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <Link
                        href="/premium"
                        style={{
                          ...overlayActionBtnStyle,
                          textDecoration: 'none',
                          borderColor: 'rgba(56,189,248,0.5)',
                          color: '#7dd3fc',
                        }}
                      >
                        🔒 Banner con imagen: ASTRO+
                      </Link>
                    )}
                  </div>
                </div>

                {/* Avatar Overlap + Inputs */}
                <div style={{ padding: '0 22px 22px', marginTop: '-46px', position: 'relative', zIndex: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', flexWrap: 'wrap' }}>
                      <div
                        style={{
                          width: '90px',
                          height: '90px',
                          borderRadius: '50%',
                          padding: !planFrameHidden && planBorder ? '3px' : '0',
                          background: !planFrameHidden && planBorder ? planBorder.bg : 'transparent',
                          boxShadow: '0 10px 28px rgba(0,0,0,0.52)',
                          flexShrink: 0,
                        }}
                      >
                        <div
                          style={{
                            width: '100%',
                            height: '100%',
                            borderRadius: '50%',
                            background: avatarUrl
                              ? `url("${avatarUrl}") center/cover`
                              : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                            border: '3px solid #121324',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#fff',
                            fontWeight: 900,
                            fontSize: '1.85rem',
                          }}
                        >
                          {!avatarUrl && (displayName || user.username).charAt(0).toUpperCase()}
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '2px' }}>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <button
                            type="button"
                            onClick={() => avatarInputRef.current?.click()}
                            disabled={uploadingAvatar}
                            className="btn btn--outline"
                            style={{ padding: '8px 14px', fontSize: '0.82rem', borderRadius: '10px', fontWeight: 700 }}
                          >
                            {uploadingAvatar ? 'Subiendo...' : 'Cambiar Foto'}
                          </button>
                          {avatarUrl && (
                            <button
                              type="button"
                              onClick={() => openCropperForExisting(avatarUrl, 'avatar')}
                              style={{
                                padding: '8px 14px',
                                borderRadius: '10px',
                                border: '1px solid rgba(139,92,246,0.45)',
                                background: 'rgba(139,92,246,0.14)',
                                color: '#ddd6fe',
                                cursor: 'pointer',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                              }}
                            >
                              Ajustar / Encuadrar
                            </button>
                          )}
                          {avatarUrl && (
                            <button
                              type="button"
                              onClick={() => setAvatarUrl('')}
                              style={{
                                padding: '8px 12px',
                                borderRadius: '10px',
                                border: '1px solid rgba(239,68,68,0.3)',
                                background: 'rgba(239,68,68,0.08)',
                                color: '#f87171',
                                cursor: 'pointer',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                              }}
                            >
                              Quitar
                            </button>
                          )}
                        </div>
                        <span style={{ fontSize: '0.72rem', color: canAvatarGif ? '#34d399' : 'var(--text-muted)', fontWeight: 600 }}>
                          {canAvatarGif
                            ? '✓ GIF animado permitido en foto de perfil'
                            : 'Formato JPG, PNG o WebP (GIF animado: ASTRO+)'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowDirectUrls((v) => !v)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textDecoration: 'underline',
                        padding: '4px 0',
                      }}
                    >
                      {showDirectUrls ? 'Ocultar enlace URL' : 'Pegar URL directa'}
                    </button>
                  </div>

                  {/* Hidden File Inputs */}
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept={canAvatarGif ? 'image/jpeg,image/png,image/webp,image/gif' : 'image/jpeg,image/png,image/webp'}
                    style={{ display: 'none' }}
                    onChange={(e) => handleFileSelect(e, 'avatar')}
                  />
                  <input
                    ref={bannerInputRef}
                    type="file"
                    accept={canBannerGif ? 'image/jpeg,image/png,image/webp,image/gif' : 'image/jpeg,image/png,image/webp'}
                    style={{ display: 'none' }}
                    onChange={(e) => handleFileSelect(e, 'banner')}
                  />

                  {/* Collapsible URL Inputs (never clutters the UI by default) */}
                  {showDirectUrls && (
                    <div
                      className="profile-studio-2col"
                      style={{
                        marginTop: '14px',
                        paddingTop: '14px',
                        borderTop: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div>
                        <label className="form-label" style={{ fontSize: '0.78rem' }}>URL de Foto de Perfil</label>
                        <input
                          className="input"
                          value={avatarUrl}
                          onChange={(e) => setAvatarUrl(e.target.value)}
                          placeholder="https://..."
                        />
                      </div>
                      {canBannerImg && (
                        <div>
                          <label className="form-label" style={{ fontSize: '0.78rem' }}>URL de Banner</label>
                          <input
                            className="input"
                            value={bannerUrl}
                            onChange={(e) => setBannerUrl(e.target.value)}
                            placeholder="https://..."
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 2. BASIC IDENTITY INFO */}
              <div className="glass" style={{ padding: '22px', borderRadius: '20px' }}>
                <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '16px' }}>
                  Identidad y Biografía
                </h3>

                <div className="form-group">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                    <label className="form-label" style={{ margin: 0 }}>Nombre en el Gremio</label>
                    {!canRename && Boolean(user.displayName) && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: 'rgba(232, 199, 122, 0.12)',
                          border: '1px solid rgba(232, 199, 122, 0.3)',
                          color: '#E8C77A',
                          fontWeight: 700,
                        }}
                      >
                        🔒 Sellado (ASTRO+)
                      </span>
                    )}
                  </div>
                  <input
                    className="input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={user.username}
                    maxLength={50}
                    disabled={!canRename && Boolean(user.displayName)}
                    style={!canRename && Boolean(user.displayName) ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
                  />
                  {!canRename && Boolean(user.displayName) && (
                    <p style={{ fontSize: '0.75rem', color: 'rgba(232, 199, 122, 0.85)', marginTop: '6px' }}>
                      Para cambiar tu nombre grabado en el Gremio,{' '}
                      <Link href="/premium" style={{ color: '#E8C77A', textDecoration: 'underline', fontWeight: 700 }}>
                        mejora a Plan Astro o superior
                      </Link>.
                    </p>
                  )}
                </div>

                <div className="form-group" style={{ marginTop: '14px' }}>
                  <label className="form-label">Nombre de usuario (@handle)</label>
                  <input className="input" value={`@${user.username}`} disabled style={{ opacity: 0.6, cursor: 'not-allowed' }} />
                </div>

                <div className="form-group" style={{ marginTop: '14px' }}>
                  <label className="form-label">Biografía / Descripción</label>
                  <textarea
                    className="input"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Cuéntale a la comunidad quién eres..."
                    maxLength={500}
                    style={{ minHeight: '96px', resize: 'vertical', borderRadius: '12px' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    <span>{bio.length}/500 caracteres</span>
                    <span>Visible en tu perfil público y tarjeta</span>
                  </div>
                </div>
              </div>

              {/* 3. DISPLAYED ROLE BADGE */}
              {displayableRoles.length >= 2 && (
                <div className="glass" style={{ padding: '22px', borderRadius: '20px' }}>
                  <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '6px' }}>
                    Insignia Principal Visible
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                    Elige qué rol se mostrará junto a tu nombre en el feed, comentarios y tarjeta de perfil:
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: '10px' }}>
                    {displayableRoles.map((r) => {
                      const isSelected = effectiveShownRole === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setDisplayedRole(r)}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '12px',
                            border: isSelected ? '2px solid #d4a030' : '1px solid var(--glass-border)',
                            background: isSelected ? 'rgba(212,160,48,0.14)' : 'rgba(255,255,255,0.02)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <RoleBadge role={r} size="sm" />
                          {isSelected && <span style={{ color: '#d4a030', fontWeight: 800 }}>✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="btn"
                disabled={saving}
                style={{
                  padding: '14px 24px',
                  fontSize: '0.96rem',
                  fontWeight: 800,
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                  color: '#fff',
                  boxShadow: `0 6px 26px ${bannerColor}33`,
                }}
              >
                {saving ? 'Guardando cambios...' : 'Guardar Cambios de Perfil'}
              </button>
            </form>
          )}

          {activeTab === 'appearance' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* 1. COLOR & AURA */}
              <div className="glass" style={{ padding: '22px', borderRadius: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
                    Color de Cabecera & Aura
                  </h3>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#34d399', padding: '2px 8px', borderRadius: '6px', background: 'rgba(16,185,129,0.14)' }}>
                    DISPONIBLE
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                  Define el color de tu cabecera (si no usas imagen de banner) y el resplandor de tu tarjeta.
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '8px', marginBottom: '14px' }}>
                  {AURA_PRESETS.map((preset) => {
                    const isSelected = bannerColor.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setBannerColor(preset.hex)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '9px 11px',
                          borderRadius: '10px',
                          background: isSelected ? 'rgba(139,92,246,0.14)' : 'rgba(255,255,255,0.02)',
                          border: isSelected ? `1.5px solid ${preset.hex}` : '1px solid var(--glass-border)',
                          boxShadow: isSelected ? `0 0 14px ${preset.hex}44` : 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span
                          style={{
                            width: '14px',
                            height: '14px',
                            borderRadius: '50%',
                            background: preset.hex,
                            boxShadow: `0 0 8px ${preset.hex}`,
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: isSelected ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid var(--glass-border)',
                  }}
                >
                  <input
                    type="color"
                    value={bannerColor.startsWith('#') && bannerColor.length === 7 ? bannerColor : '#8b5cf6'}
                    onChange={(e) => setBannerColor(e.target.value)}
                    style={{ width: '36px', height: '36px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer', background: 'none' }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>Selector personalizado</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Elige cualquier color exacto</div>
                  </div>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.84rem', fontWeight: 800, color: bannerColor }}>
                    {bannerColor.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* 2. AVATAR PLAN FRAME — only shown directly when unlocked (ASTRO+) */}
              {effectivePlan !== 'FREE' && planBorder && (
                <div
                  className="glass"
                  style={{
                    padding: '22px',
                    borderRadius: '20px',
                    border: '1px solid rgba(56,189,248,0.22)',
                    background: 'rgba(15, 16, 28, 0.72)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px' }}>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
                      Marco de Avatar del Plan
                    </h3>
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px', background: 'rgba(251,191,36,0.16)', color: '#fbbf24' }}>
                      PLAN {effectivePlan} ✓
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', marginTop: '12px' }}>
                    <div
                      style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '50%',
                        padding: '3px',
                        background: planBorder.bg,
                        animation: planBorder.spin ? 'spin 4s linear infinite' : 'none',
                        boxShadow: `0 0 16px ${planBorder.glow}`,
                        opacity: planFrameHidden ? 0.35 : 1,
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          borderRadius: '50%',
                          background: avatarUrl ? `url("${avatarUrl}") center/cover` : '#1e1b4b',
                        }}
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: '170px' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {planFrameHidden ? 'Marco oculto' : 'Marco activo en tu avatar'}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        Se muestra alrededor de tu avatar si no llevas otro marco de tienda.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={togglePlanFrame}
                      disabled={togglingFrame}
                      className="btn btn--outline"
                      style={{ padding: '9px 18px', borderRadius: '10px', fontWeight: 800, fontSize: '0.82rem' }}
                    >
                      {togglingFrame ? '...' : planFrameHidden ? 'Equipar' : 'Quitar'}
                    </button>
                  </div>
                </div>
              )}

              {/* 3. CARD CANVAS THEME — unlocked directly for NOVA+ */}
              {canNovaCanvas && (
                <div
                  className="glass"
                  style={{
                    padding: '22px',
                    borderRadius: '20px',
                    border: '1px solid rgba(192,132,252,0.22)',
                    background: 'rgba(15, 16, 28, 0.72)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
                      Lienzo de Fondo de Tarjeta
                    </h3>
                    <span style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(56,189,248,0.15)', color: '#38bdf8', fontWeight: 800 }}>
                      DESBLOQUEADO ✓
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                    Gradiente del cuerpo de tu tarjeta VIP.
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '10px' }}>
                    {PROFILE_BG_PRESETS.map((preset) => {
                      const isSelected = profileBg === preset.value;
                      const unlocked = planMeetsOrExceeds(user.plan, user.role, preset.tier);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setProfileBg(preset.value)}
                          style={{
                            padding: '10px',
                            borderRadius: '12px',
                            background: isSelected ? 'rgba(139,92,246,0.14)' : 'rgba(255,255,255,0.02)',
                            border: isSelected ? '1.5px solid #38bdf8' : '1px solid var(--glass-border)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            opacity: unlocked ? 1 : 0.78,
                          }}
                        >
                          <div
                            style={{
                              height: '28px',
                              borderRadius: '7px',
                              marginBottom: '8px',
                              background: preset.value,
                              border: '1px solid rgba(255,255,255,0.12)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'flex-end',
                              padding: '0 6px',
                            }}
                          >
                            {!unlocked && <span style={{ fontSize: '0.68rem' }}>🔒</span>}
                          </div>
                          <div style={{ fontSize: '0.74rem', fontWeight: 800, color: isSelected ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                            {preset.label}
                          </div>
                          <div style={{ fontSize: '0.64rem', fontWeight: 800, marginTop: '2px', color: preset.tier === 'STELLAR' ? '#fbbf24' : '#38bdf8' }}>
                            {unlocked ? `✓ ${preset.tier}` : `🔒 ${preset.tier}`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. COSMIC PARTICLES — unlocked directly for STELLAR */}
              {canParticles && (
                <div
                  className="glass"
                  style={{
                    padding: '22px',
                    borderRadius: '20px',
                    border: '1px solid rgba(251,191,36,0.25)',
                    background: 'rgba(15, 16, 28, 0.72)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
                      Partículas Cósmicas
                    </h3>
                    <span style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(251,191,36,0.15)', color: '#fbbf24', fontWeight: 800 }}>
                      STELLAR ✓
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                    Destellos flotantes sobre la cabecera de tu perfil y tarjeta VIP.
                  </p>

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={() => setProfileParticles('OFF')}
                      style={{
                        flex: 1,
                        padding: '10px 14px',
                        borderRadius: '10px',
                        background: profileParticles === 'OFF' ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.02)',
                        border: profileParticles === 'OFF' ? '1.5px solid rgba(255,255,255,0.35)' : '1px solid var(--glass-border)',
                        color: profileParticles === 'OFF' ? 'var(--text-primary)' : 'var(--text-muted)',
                        fontSize: '0.8rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Desactivado
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileParticles('COSMIC')}
                      style={{
                        flex: 1,
                        padding: '10px 14px',
                        borderRadius: '10px',
                        background: profileParticles === 'COSMIC' ? 'rgba(251,191,36,0.16)' : 'rgba(255,255,255,0.02)',
                        border: profileParticles === 'COSMIC' ? '1.5px solid #fbbf24' : '1px solid var(--glass-border)',
                        color: profileParticles === 'COSMIC' ? '#fbbf24' : 'var(--text-muted)',
                        fontSize: '0.8rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      ✦ Activado
                    </button>
                  </div>
                </div>
              )}

              {/* 5. TIER-AWARE BENEFITS & PREVIEW DRAWER */}
              {effectivePlan === 'STELLAR' ? (
                <div
                  className="glass"
                  style={{
                    padding: '18px 22px',
                    borderRadius: '18px',
                    border: '1px solid rgba(251,191,36,0.3)',
                    background: 'linear-gradient(135deg, rgba(251,191,36,0.08), rgba(15,16,28,0.78))',
                  }}
                >
                  <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#fbbf24' }}>
                    ✦ Nivel Máximo — Todos los beneficios VIP desbloqueados
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Disfrutas de avatar y banner GIF, marco Stellar, lienzo imperial y partículas cósmicas sin restricciones.
                  </div>
                </div>
              ) : (
                <div
                  className="glass"
                  style={{
                    padding: '22px',
                    borderRadius: '20px',
                    border: '1px solid rgba(255,255,255,0.08)',
                    background: 'rgba(15, 16, 28, 0.72)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', gap: '10px', flexWrap: 'wrap' }}>
                    <div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>
                        Beneficios de tu Plan ({planLabel})
                      </h3>
                      <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', margin: '3px 0 0' }}>
                        Solo ves activos los controles de tu nivel. Puedes previsualizar funciones superiores aquí.
                      </p>
                    </div>
                    <Link
                      href="/premium"
                      className="btn"
                      style={{
                        padding: '7px 14px',
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                        color: '#fff',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                      }}
                    >
                      Mejorar Plan →
                    </Link>
                  </div>

                  {/* Unlocked summary chips */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: lockedPerks.length > 0 ? '14px' : 0 }}>
                    {unlockedPerks.map((b, i) => (
                      <span
                        key={i}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '999px',
                          background: 'rgba(16,185,129,0.1)',
                          border: '1px solid rgba(16,185,129,0.28)',
                          color: '#6ee7b7',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                        }}
                      >
                        ✓ {b.label}
                      </span>
                    ))}
                  </div>

                  {/* Locked higher-tier preview controls */}
                  {lockedPerks.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                      {lockedPerks.map((b, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            padding: '8px 12px',
                            borderRadius: '10px',
                            background: 'rgba(255,255,255,0.025)',
                            border: '1px solid rgba(255,255,255,0.06)',
                            fontSize: '0.76rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>🔒 {b.label}</span>
                          <span style={{ fontSize: '0.68rem', fontWeight: 800, color: b.req === 'STELLAR' ? '#fbbf24' : '#38bdf8' }}>
                            {b.req}
                          </span>
                        </div>
                      ))}

                      {(!canNovaCanvas || !canParticles) && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                          {!canNovaCanvas && (
                            <button
                              type="button"
                              onClick={() =>
                                setProfileBg((prev) =>
                                  prev === PROFILE_BG_DEFAULT
                                    ? PROFILE_BG_PRESETS.find((p) => p.tier === 'NOVA')?.value || PROFILE_BG_DEFAULT
                                    : PROFILE_BG_DEFAULT
                                )
                              }
                              style={{
                                padding: '7px 12px',
                                borderRadius: '9px',
                                border: '1px solid rgba(56,189,248,0.35)',
                                background: 'rgba(56,189,248,0.1)',
                                color: '#7dd3fc',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {previewBgBlocked ? 'Quitar vista previa Lienzo' : 'Probar Lienzo NOVA'}
                            </button>
                          )}
                          {!canParticles && (
                            <button
                              type="button"
                              onClick={() => setProfileParticles((prev) => (prev === 'COSMIC' ? 'OFF' : 'COSMIC'))}
                              style={{
                                padding: '7px 12px',
                                borderRadius: '9px',
                                border: '1px solid rgba(251,191,36,0.35)',
                                background: 'rgba(251,191,36,0.1)',
                                color: '#fcd34d',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {previewParticlesBlocked ? 'Quitar Partículas' : 'Probar Partículas STELLAR'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <ProfileAudioUploader
                plan={user.plan}
                role={user.role}
                currentMusic={(user as any).profileMusic || null}
                onSaved={(url) => {
                  try {
                    const updated = { ...(user as any), profileMusic: url };
                    localStorage.setItem('gremio_user', JSON.stringify(updated));
                  } catch {}
                }}
              />
            </div>
          )}

          {activeTab === 'account' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* DISCORD OFFICIAL SERVER CONNECTION */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  border: '1px solid rgba(88, 101, 242, 0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: '220px', flex: 1 }}>
                  <div
                    style={{
                      width: '46px',
                      height: '46px',
                      borderRadius: '12px',
                      background: 'rgba(88, 101, 242, 0.16)',
                      border: '1px solid rgba(88, 101, 242, 0.35)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="#5865F2">
                      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                    </svg>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.98rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span>Conexión con Discord</span>
                      {discordLink.connected && (
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            color: '#38bdf8',
                            background: 'rgba(56, 189, 248, 0.14)',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            border: '1px solid rgba(56, 189, 248, 0.3)',
                          }}
                        >
                          VERIFICADO
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px', lineHeight: 1.45 }}>
                      {discordLink.connected
                        ? `@${discordLink.discordUsername} • Sincronizado con el servidor oficial del Gremio`
                        : effectivePlan !== 'FREE'
                          ? `Conecta tu cuenta para verificar tu perfil y activar tu rol ${effectivePlan} en el servidor oficial.`
                          : 'Conecta tu cuenta para verificar tu perfil en el servidor oficial (+150 ★ la primera vez).'}
                    </div>
                  </div>
                </div>

                <div>
                  {discordLink.connected ? (
                    <button
                      type="button"
                      onClick={handleUnlinkDiscord}
                      disabled={unlinkingDiscord}
                      className="btn btn--outline"
                      style={{ padding: '9px 16px', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 700 }}
                    >
                      {unlinkingDiscord ? 'Desconectando...' : 'Desconectar Discord'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectDiscord}
                      disabled={connectingDiscord}
                      style={{
                        background: 'linear-gradient(135deg, #5865F2, #4752C4)',
                        border: 'none',
                        color: '#fff',
                        padding: '10px 18px',
                        borderRadius: '10px',
                        fontSize: '0.84rem',
                        fontWeight: 800,
                        cursor: connectingDiscord ? 'wait' : 'pointer',
                        boxShadow: '0 4px 16px rgba(88, 101, 242, 0.35)',
                      }}
                    >
                      {connectingDiscord ? 'Conectando...' : 'Conectar Discord'}
                    </button>
                  )}
                </div>
              </div>

              {/* CREATOR APPLICATION CARD */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  background: 'rgba(139,92,246,0.06)',
                  border: '1px solid rgba(139,92,246,0.2)',
                }}
              >
                <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '6px' }}>
                  ¿Eres VTuber o Streamer?
                </h3>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.55, marginBottom: '14px' }}>
                  Si creas contenido o tienes un modelo VTuber, puedes postular para obtener perfil de creador verificado, horarios y alertas en vivo.
                </p>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <Link
                    href="/postulaciones"
                    className="btn"
                    style={{
                      padding: '9px 18px',
                      borderRadius: '10px',
                      background: 'linear-gradient(135deg, #ff007f, #ff9800)',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: '0.84rem',
                      textDecoration: 'none',
                    }}
                  >
                    Ir a Postulaciones →
                  </Link>
                </div>
              </div>

              {/* DANGER ZONE */}
              {!isStaffRole(user.role) && (
                <div
                  className="glass"
                  style={{
                    padding: '22px',
                    borderRadius: '20px',
                    background: 'rgba(239,68,68,0.06)',
                    border: '1px solid rgba(239,68,68,0.3)',
                  }}
                >
                  <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '6px', color: '#f87171' }}>
                    Zona de Peligro
                  </h3>
                  <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '14px' }}>
                    Eliminar tu cuenta borrará <strong style={{ color: '#f87171' }}>permanentemente</strong> tu perfil,
                    publicaciones, comentarios, gremios, eventos y saldo de Stardust. Esta acción no se puede deshacer.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmName('');
                      setDeleteOpen(true);
                    }}
                    style={{
                      padding: '10px 18px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      background: 'rgba(239,68,68,0.16)',
                      color: '#f87171',
                      border: '1px solid rgba(239,68,68,0.45)',
                      fontWeight: 800,
                      fontSize: '0.84rem',
                    }}
                  >
                    Eliminar cuenta permanentemente
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: LIVE STICKY PREVIEW */}
        {activeTab !== 'account' && (
          <div className="profile-studio-preview-col">
            <div className="glass" style={{ padding: '18px', borderRadius: '20px', border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(15, 16, 28, 0.78)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', gap: '8px' }}>
                <span style={{ fontSize: '0.72rem', letterSpacing: '0.08em', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Vista Previa en Vivo
                </span>
                <div style={{ display: 'flex', gap: '4px', padding: '3px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)' }}>
                  {(['card', 'profile'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPreviewMode(mode)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: previewMode === mode ? 'var(--primary)' : 'transparent',
                        color: previewMode === mode ? '#fff' : 'var(--text-muted)',
                      }}
                    >
                      {mode === 'card' ? 'Tarjeta' : 'Perfil'}
                    </button>
                  ))}
                </div>
              </div>

              {isPreviewingLockedPerks && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '10px',
                    marginBottom: '12px',
                    background: 'rgba(245,158,11,0.12)',
                    border: '1px solid rgba(245,158,11,0.35)',
                    color: '#fbbf24',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  Vista previa de plan superior: los efectos con 🔒 no se aplicarán hasta adquirir el plan.
                </div>
              )}

              {/* LIVE SIMULATED CARD / PROFILE */}
              <div
                style={{
                  width: '100%',
                  maxWidth: previewMode === 'card' ? '360px' : '100%',
                  margin: '0 auto',
                  borderRadius: '18px',
                  background: previewMode === 'card' ? profileBg : '#121220',
                  border: `1px solid ${bannerColor}55`,
                  boxShadow: `0 24px 60px rgba(0,0,0,0.55), 0 0 36px ${bannerColor}2b`,
                  overflow: 'hidden',
                  position: 'relative',
                  transition: 'all 0.25s ease',
                }}
              >
                {/* Banner */}
                <div
                  style={{
                    position: 'relative',
                    height: previewMode === 'profile' ? '130px' : previewBanner ? '115px' : '88px',
                    background: previewBanner ? `url("${previewBanner}") center/cover no-repeat` : bannerColor,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(15,13,27,0.86) 100%)',
                    }}
                  />
                  {showPreviewParticles && (
                    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                      {[
                        { left: '14%', top: '28%', size: 4, color: '#ffd700' },
                        { left: '34%', top: '58%', size: 3, color: '#c084fc' },
                        { left: '56%', top: '24%', size: 4, color: '#38bdf8' },
                        { left: '78%', top: '52%', size: 3, color: '#ffd700' },
                        { left: '88%', top: '26%', size: 4, color: '#c084fc' },
                      ].map((pt, i) => (
                        <span
                          key={i}
                          style={{
                            position: 'absolute',
                            left: pt.left,
                            top: pt.top,
                            width: `${pt.size}px`,
                            height: `${pt.size}px`,
                            borderRadius: '50%',
                            background: pt.color,
                            boxShadow: `0 0 ${pt.size * 3}px ${pt.color}`,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Body */}
                <div style={{ padding: '0 20px 20px', textAlign: 'center', marginTop: '-38px', position: 'relative' }}>
                  <div
                    style={{
                      width: '76px',
                      height: '76px',
                      borderRadius: '50%',
                      margin: '0 auto 10px',
                      padding: !planFrameHidden && planBorder ? '3px' : '0',
                      background: !planFrameHidden && planBorder ? planBorder.bg : 'transparent',
                      boxShadow: `0 0 22px ${bannerColor}44`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        borderRadius: '50%',
                        background: avatarUrl
                          ? `url("${avatarUrl}") center/cover`
                          : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: '1.5rem',
                        border: '2px solid rgba(15,13,27,0.9)',
                      }}
                    >
                      {!avatarUrl && (displayName || user.username).charAt(0).toUpperCase()}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '1.05rem', fontWeight: 800, color: '#fff' }}>
                      {displayName || user.username}
                    </span>
                    <RoleBadge role={effectiveShownRole} size="sm" />
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'rgba(226,232,240,0.6)', marginTop: '2px' }}>
                    @{user.username}
                  </div>

                  {bio && (
                    <p
                      style={{
                        fontSize: '0.78rem',
                        color: 'rgba(255,255,255,0.78)',
                        margin: '10px auto 14px',
                        maxWidth: '280px',
                        lineHeight: 1.5,
                        display: '-webkit-box',
                        WebkitLineClamp: previewMode === 'profile' ? 3 : 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {bio}
                    </p>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'center',
                      margin: '14px 0',
                      background: 'rgba(255, 255, 255, 0.05)',
                      borderRadius: '12px',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      overflow: 'hidden',
                    }}
                  >
                    {[
                      { value: ((user as any)?._count?.followers || 0).toLocaleString('es-ES'), label: 'Seguidores' },
                      { value: ((user as any)?._count?.following || 0).toLocaleString('es-ES'), label: 'Siguiendo' },
                      { value: (((user as any)?.level || 1) as number).toLocaleString('es-ES'), label: 'Nivel' },
                      { value: (((user as any)?.xp || 0) as number).toLocaleString('es-ES'), label: 'XP' },
                    ].map((stat, i) => (
                      <div
                        key={i}
                        style={{
                          flex: 1,
                          textAlign: 'center',
                          padding: '9px 4px',
                          borderRight: i < 3 ? '1px solid rgba(255, 255, 255, 0.08)' : 'none',
                        }}
                      >
                        <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#ffffff', lineHeight: 1.2 }}>
                          {stat.value}
                        </div>
                        <div style={{ fontSize: '0.6rem', color: 'rgba(255, 255, 255, 0.68)', marginTop: '2px', fontWeight: 600 }}>
                          {stat.label}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div
                      style={{
                        padding: '9px 16px',
                        borderRadius: '10px',
                        background: `linear-gradient(135deg, ${bannerColor}, var(--secondary))`,
                        color: '#fff',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                      }}
                    >
                      Seguir
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleSave()}
                disabled={saving}
                className="btn"
                style={{
                  width: '100%',
                  marginTop: '16px',
                  padding: '13px 20px',
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                  boxShadow: `0 4px 24px ${bannerColor}40`,
                  color: '#fff',
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  letterSpacing: '0.03em',
                }}
              >
                {saving ? 'Guardando...' : 'Guardar Personalización'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Image Cropper Modal */}
      <ImageCropperModal
        isOpen={cropperOpen}
        imageSrc={cropperSrc}
        cropType={cropperType}
        isGif={cropperIsGif}
        title={cropperType === 'avatar' ? 'Ajustar Foto de Perfil' : 'Ajustar Banner de Perfil'}
        onCropComplete={handleCropComplete}
        onClose={() => setCropperOpen(false)}
      />

      {/* Delete Account Confirmation Modal */}
      {mounted && deleteOpen && user && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px',
          }}
          onClick={() => setDeleteOpen(false)}
        >
          <div
            className="glass"
            style={{
              padding: '32px',
              borderRadius: '24px',
              width: '100%',
              maxWidth: '460px',
              border: '1px solid rgba(239,68,68,0.4)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#f87171' }}>Eliminar mi cuenta</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Esta acción es permanente e irreversible.</p>
              </div>
              <button
                onClick={() => setDeleteOpen(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                background: 'rgba(239,68,68,0.08)',
                border: '1px solid rgba(239,68,68,0.3)',
                borderRadius: '14px',
                padding: '16px',
                marginBottom: '20px',
                fontSize: '0.88rem',
                color: '#fca5a5',
                lineHeight: 1.6,
              }}
            >
              Se eliminará permanentemente tu cuenta <strong>@{user.username}</strong> junto con todos tus
              posts, comentarios, likes, seguidores, amigos, mensajes, gremios, eventos, donaciones y saldo de ⭐.
              Esta acción <strong>no se puede deshacer</strong>.
            </div>

            <div className="form-group" style={{ marginBottom: '24px' }}>
              <label className="form-label" style={{ color: '#f87171', fontWeight: 800 }}>
                Escribe <span style={{ color: '#fff' }}>@{user.username}</span> para confirmar
              </label>
              <input
                className="input"
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={`@${user.username}`}
                autoFocus
                style={{ marginTop: '6px', borderColor: 'rgba(239,68,68,0.4)' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && normalizeUsername(deleteConfirmName) === user.username && !deleting) {
                    handleDeleteAccount();
                  }
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDeleteOpen(false)}
                className="btn"
                style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.2)' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleDeleteAccount}
                className="btn"
                disabled={deleting || normalizeUsername(deleteConfirmName) !== user.username}
                style={{
                  background: 'linear-gradient(135deg, #ef4444, #b91c1c)',
                  color: '#fff',
                  fontWeight: 800,
                  opacity: normalizeUsername(deleteConfirmName) === user.username ? 1 : 0.5,
                  cursor: normalizeUsername(deleteConfirmName) === user.username ? 'pointer' : 'not-allowed',
                }}
              >
                {deleting ? 'Eliminando...' : 'Eliminar permanentemente'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

const overlayActionBtnStyle: React.CSSProperties = {
  padding: '6px 12px',
  borderRadius: '8px',
  border: '1px solid rgba(255,255,255,0.28)',
  background: 'rgba(10, 10, 22, 0.72)',
  backdropFilter: 'blur(8px)',
  color: '#fff',
  fontSize: '0.76rem',
  fontWeight: 700,
  cursor: 'pointer',
};

export default function SettingsPage() {
  return (
    <ErrorBoundary>
      <ClientOnly fallback={<div className="container" style={{ padding: '40px', textAlign: 'center' }}>Cargando...</div>}>
        <UserSettings />
      </ClientOnly>
    </ErrorBoundary>
  );
}
