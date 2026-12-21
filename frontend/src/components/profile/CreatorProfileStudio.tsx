'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { useToast } from '@/lib/ToastContext';
import { useSocketMedia, type CropMetadata } from '@/lib/hooks/useSocketMedia';
import {
  type VTuberProfile,
  type StreamerProfile,
  getEffectivePlan,
  getPlanLabel,
  getPrimaryRole,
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
import Link from 'next/link';
import RoleBadge from '@/components/ui/RoleBadge';
import ImageCropperModal from '@/components/ui/ImageCropperModal';
import ProfileAudioUploader from '@/components/profile/ProfileAudioUploader';
import { Kick } from '@/components/ui/Icons';
import { getPlanAvatarBorder } from '@/lib/plan-avatar-border';

interface CreatorProfileStudioProps {
  mode: 'vtuber' | 'streamer';
}

type StudioTab = 'identity' | 'streams' | 'style';
type PreviewMode = 'card' | 'profile';

const OSHI_MARKS = ['🌸', '🌟', '🌙', '🔮', '🎮', '⚡', '🦊', '🐱', '🎀', '💎', '🦋', '🎧', '🪽', '🔥'];

const CONTENT_TYPES = [
  'Just Chatting / Charla',
  'Gaming / Variedad',
  'Arte / Ilustración',
  'Música / Karaoke',
  'Roleplay / Lore',
  'ASMR / Relax',
  'Shooters / Competitivo',
  'Desarrollo / Tech',
];

const SCHEDULE_PRESETS = [
  'Lun–Vie 20:00',
  'Mar / Jue / Sáb 19:00',
  'Fines de semana 18:00',
  'Horario sorpresa',
];

const THEME_PRESETS = [
  { id: 'purple', label: 'Violeta Estelar', hex: '#8b5cf6' },
  { id: 'cyan', label: 'Cian Ciber', hex: '#06b6d4' },
  { id: 'rose', label: 'Sakura Neón', hex: '#ec4899' },
  { id: 'emerald', label: 'Esmeralda', hex: '#10b981' },
  { id: 'amber', label: 'Oro Solar', hex: '#f59e0b' },
  { id: 'crimson', label: 'Carmesí', hex: '#ef4444' },
  { id: 'indigo', label: 'Índigo Profundo', hex: '#4f46e5' },
  { id: 'slate', label: 'Obsidiana', hex: '#334155' },
];

export default function CreatorProfileStudio({ mode }: CreatorProfileStudioProps) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const { uploadAndWait } = useSocketMedia();

  const defaultAccent = mode === 'vtuber' ? '#8b5cf6' : '#06b6d4';
  const secondaryAccent = mode === 'vtuber' ? '#ec4899' : '#7c3aed';
  const creatorTitle = mode === 'vtuber' ? 'Estudio VTuber' : 'Estudio Streamer';

  const [activeTab, setActiveTab] = useState<StudioTab>('identity');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('profile');
  const [showDirectUrls, setShowDirectUrls] = useState(false);

  // Core Identity
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [description, setDescription] = useState('');
  const [lore, setLore] = useState('');
  const [fanName, setFanName] = useState('');
  const [oshiMark, setOshiMark] = useState('');
  const [contentType, setContentType] = useState('');
  const [streamSchedule, setStreamSchedule] = useState('');

  // Stream & Socials
  const [isLive, setIsLive] = useState(false);
  const [twitchUrl, setTwitchUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [kickUrl, setKickUrl] = useState('');
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [twitterUrl, setTwitterUrl] = useState('');
  const [discordUrl, setDiscordUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [kofiUrl, setKofiUrl] = useState('');
  const [languagesInput, setLanguagesInput] = useState('');
  const [hashtagsInput, setHashtagsInput] = useState('');

  // Style & Plan Benefits
  const [themeColor, setThemeColor] = useState(defaultAccent);
  const [profileBg, setProfileBg] = useState(PROFILE_BG_DEFAULT);
  const [profileParticles, setProfileParticles] = useState('OFF');
  const [saving, setSaving] = useState(false);
  const [togglingFrame, setTogglingFrame] = useState(false);

  // Media Upload & Cropper
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperSrc, setCropperSrc] = useState<string | null>(null);
  const [cropperType, setCropperType] = useState<'avatar' | 'banner'>('avatar');
  const [cropperIsGif, setCropperIsGif] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (!user) return;

    const rawProfile =
      mode === 'vtuber'
        ? (user.vtuberProfile as VTuberProfile | null | undefined)
        : ((user as any).streamerProfile as StreamerProfile | null | undefined);

    if (rawProfile) {
      setDisplayName(rawProfile.displayName || user.displayName || '');
      setAvatarUrl(rawProfile.avatarUrl || user.avatarUrl || '');
      setBannerUrl(rawProfile.bannerUrl || (user as any).bannerUrl || '');
      setDescription(rawProfile.description || '');
      setLore(rawProfile.lore || '');
      setFanName(rawProfile.fanName || '');
      setOshiMark(rawProfile.oshiMark || '');
      setThemeColor(rawProfile.themeColor || user.bannerColor || defaultAccent);
      setContentType(rawProfile.contentType || '');
      setStreamSchedule(rawProfile.streamSchedule || '');
      setTwitchUrl(rawProfile.twitchUrl || '');
      setYoutubeUrl(rawProfile.youtubeUrl || '');
      setKickUrl(rawProfile.kickUrl || '');
      setTiktokUrl(rawProfile.tiktokUrl || '');
      setTwitterUrl(rawProfile.twitterUrl || '');
      setDiscordUrl(rawProfile.discordUrl || '');
      setWebsiteUrl(rawProfile.websiteUrl || '');
      setKofiUrl((rawProfile as any).kofiUrl || '');
      setIsLive(Boolean(rawProfile.isLive));

      try {
        const langs = rawProfile.languages ? JSON.parse(rawProfile.languages) : [];
        setLanguagesInput(Array.isArray(langs) ? langs.join(', ') : '');
      } catch {
        setLanguagesInput('');
      }
      try {
        const tags = rawProfile.hashtags ? JSON.parse(rawProfile.hashtags) : [];
        setHashtagsInput(Array.isArray(tags) ? tags.join(', ') : '');
      } catch {
        setHashtagsInput('');
      }
    } else {
      setDisplayName(user.displayName || '');
      setAvatarUrl(user.avatarUrl || '');
      setBannerUrl((user as any).bannerUrl || '');
      setThemeColor(user.bannerColor || defaultAccent);
    }

    setProfileBg(user.profileBg || PROFILE_BG_DEFAULT);
    setProfileParticles(user.profileParticles || 'OFF');
  }, [user, isLoading, router, mode, defaultAccent]);

  if (isLoading) {
    return (
      <div className="container" style={{ padding: '48px', textAlign: 'center' }}>
        <span
          style={{
            width: '28px',
            height: '28px',
            border: '2px solid rgba(255,255,255,0.1)',
            borderTopColor: defaultAccent,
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
  const canBannerImg = canUseBannerImage(user.plan, user.role);
  const canAvatarGif = canUseAvatarGif(user.plan, user.role);
  const canBannerGif = canUseBannerGif(user.plan, user.role);
  const canNovaCanvas = planMeetsOrExceeds(user.plan, user.role, 'NOVA');
  const canParticles = canUseProfileParticles(user.plan, user.role);
  const canRename = mode === 'streamer' ? true : canChangeDisplayName(user.plan, user.role);
  const planFrameHidden = user.profileFrame === 'OFF';
  const planBorder = getPlanAvatarBorder(user.plan, user.role);

  const previewBgBlocked = !canUseProfileBg(user.plan, user.role, profileBg) && profileBg !== PROFILE_BG_DEFAULT;
  const previewParticlesBlocked = !canParticles && profileParticles === 'COSMIC';
  const isPreviewingLockedPerks = previewBgBlocked || previewParticlesBlocked;

  const activeAccent = themeColor || defaultAccent;
  const shownRole = getPrimaryRole(user.role, user.displayedRole);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>, type: 'avatar' | 'banner') => {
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
      showToast('Las imágenes de banner requieren Plan Astro o rol de Creador.', 'error');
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
    setCropperSrc(src);
    setCropperType(type);
    setCropperIsGif(isAnimatedImageUrl(src));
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

      // Persistir inmediatamente en el perfil del creador para confirmar el guardado real
      const endpoint = mode === 'vtuber' ? '/users/me' : '/streamers/me';
      await apiFetch(endpoint, {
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
    const nextHidden = !(user.profileFrame === 'OFF');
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

    const trimmedAvatar = avatarUrl.trim();
    const trimmedBanner = bannerUrl.trim();
    const existingAvatar = mode === 'vtuber' ? (user.vtuberProfile?.avatarUrl || user.avatarUrl || '') : ((user as any).streamerProfile?.avatarUrl || user.avatarUrl || '');
    const existingBanner = mode === 'vtuber' ? (user.vtuberProfile?.bannerUrl || (user as any).bannerUrl || '') : ((user as any).streamerProfile?.bannerUrl || (user as any).bannerUrl || '');

    if (trimmedAvatar && trimmedAvatar !== existingAvatar && isAnimatedImageUrl(trimmedAvatar) && !canAvatarGif) {
      showToast('Los avatares animados (GIF) requieren Plan Astro o superior.', 'error');
      return;
    }

    if (trimmedBanner && trimmedBanner !== existingBanner && isAnimatedImageUrl(trimmedBanner) && !canBannerGif) {
      showToast('Los banners animados (GIF) requieren Plan Nova Pro o Stellar Elite.', 'error');
      return;
    }

    setSaving(true);
    try {
      const languages = languagesInput.split(',').map((s) => s.trim()).filter(Boolean);
      const hashtags = hashtagsInput.split(',').map((s) => s.trim()).filter(Boolean);

      const commonCreatorFields: Record<string, unknown> = {
        avatarUrl: trimmedAvatar || undefined,
        bannerUrl: canBannerImg ? (trimmedBanner || null) : null,
        description: description.trim(),
        lore: lore.trim(),
        fanName: fanName.trim(),
        oshiMark: oshiMark.trim(),
        themeColor: activeAccent || undefined,
        contentType: contentType.trim(),
        streamSchedule: streamSchedule.trim(),
        twitchUrl: twitchUrl.trim(),
        youtubeUrl: youtubeUrl.trim(),
        kickUrl: kickUrl.trim(),
        tiktokUrl: tiktokUrl.trim(),
        twitterUrl: twitterUrl.trim(),
        discordUrl: discordUrl.trim(),
        websiteUrl: websiteUrl.trim(),
        kofiUrl: kofiUrl.trim(),
        isLive,
        languages,
        hashtags,
      };

      if (mode === 'vtuber') {
        const allowNameChange =
          canRename ||
          !user.displayName ||
          displayName.trim().toLowerCase() === (user.displayName || '').trim().toLowerCase();

        if (allowNameChange) {
          commonCreatorFields.displayName = displayName.trim() || undefined;
        }
        commonCreatorFields.bannerColor = activeAccent || undefined;

        if (canUseProfileBg(user.plan, user.role, profileBg)) {
          commonCreatorFields.profileBg = profileBg;
        }
        if (canParticles) {
          commonCreatorFields.profileParticles = profileParticles || 'OFF';
        }

        await apiFetch('/users/me', {
          method: 'PATCH',
          body: JSON.stringify(commonCreatorFields),
        });
      } else {
        commonCreatorFields.displayName = displayName.trim() || undefined;
        await apiFetch('/streamers/me', {
          method: 'PATCH',
          body: JSON.stringify(commonCreatorFields),
        });

        // Also sync shared visual VIP fields on User record
        const userVisualPayload: Record<string, unknown> = {
          bannerColor: activeAccent || undefined,
        };
        if (canUseProfileBg(user.plan, user.role, profileBg)) {
          userVisualPayload.profileBg = profileBg;
        }
        if (canParticles) {
          userVisualPayload.profileParticles = profileParticles || 'OFF';
        }
        await apiFetch('/users/me', {
          method: 'PATCH',
          body: JSON.stringify(userVisualPayload),
        });
      }

      const skippedPreviewFeatures =
        (!canUseProfileBg(user.plan, user.role, profileBg) && profileBg !== PROFILE_BG_DEFAULT) ||
        (!canParticles && profileParticles === 'COSMIC');

      showToast(
        skippedPreviewFeatures
          ? 'Perfil guardado. Los efectos en modo Vista Previa requieren mejorar tu plan.'
          : '✦ Perfil de creador actualizado correctamente.',
        'success'
      );

      await apiFetch('/users/me').catch(() => null);
      window.dispatchEvent(new Event('user-refetched'));
      setTimeout(() => window.location.reload(), 650);
    } catch (err: unknown) {
      showToast(`Error: ${err instanceof Error ? err.message : 'Error al guardar'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeSocials = [
    { label: 'Twitch', url: twitchUrl, color: '#9146FF', short: 'TW' },
    { label: 'YouTube', url: youtubeUrl, color: '#FF0000', short: 'YT' },
    { label: 'Kick', url: kickUrl, color: '#53fc18', short: 'KC' },
    { label: 'TikTok', url: tiktokUrl, color: '#00f2ea', short: 'TK' },
    { label: 'X', url: twitterUrl, color: '#38bdf8', short: 'X' },
    { label: 'Discord', url: discordUrl, color: '#5865F2', short: 'DC' },
    { label: 'Web', url: websiteUrl, color: activeAccent, short: 'WEB' },
    { label: 'Ko-fi', url: kofiUrl, color: '#fb7185', short: 'KF' },
  ].filter((item) => Boolean(item.url?.trim()));

  const languagesList = languagesInput.split(',').map((s) => s.trim()).filter(Boolean);
  const hashtagsList = hashtagsInput.split(',').map((s) => s.trim()).filter(Boolean);

  const planTierBadgeColor =
    effectivePlan === 'STELLAR'
      ? '#fbbf24'
      : effectivePlan === 'NOVA'
        ? '#c084fc'
        : effectivePlan === 'ASTRO'
          ? '#38bdf8'
          : '#94a3b8';

  // Build strict tier-aware benefits list so different plans don't see cluttered irrelevant locks
  const missingUpgrades: Array<{ tier: string; color: string; title: string; desc: string }> = [];
  if (!canAvatarGif) {
    missingUpgrades.push({
      tier: 'ASTRO+',
      color: '#38bdf8',
      title: 'Avatar animado (GIF) y Marco luminoso',
      desc: 'Lleva tu avatar con movimiento y un aro exclusivo alrededor.',
    });
  }
  if (!canBannerGif) {
    missingUpgrades.push({
      tier: 'NOVA+',
      color: '#c084fc',
      title: 'Banner animado (GIF) y Lienzos Nova',
      desc: 'Personaliza el cuerpo completo de tu tarjeta VIP con gradientes oscuros.',
    });
  }
  if (!canParticles) {
    missingUpgrades.push({
      tier: 'STELLAR',
      color: '#fbbf24',
      title: 'Lienzo Royal Imperial y Partículas Cósmicas',
      desc: 'Destellos dorados flotantes sobre tu cabecera de perfil y tarjeta.',
    });
  }

  return (
    <div className="container" style={{ paddingTop: '24px', paddingBottom: '64px', maxWidth: '1180px', margin: '0 auto' }}>
      {/* ── STUDIO HEADER ── */}
      <div
        className="glass"
        style={{
          padding: '22px 24px',
          borderRadius: '22px',
          marginBottom: '22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
          border: `1px solid ${activeAccent}40`,
          background: `radial-gradient(circle at top right, ${activeAccent}1f, transparent 58%), rgba(15, 16, 28, 0.78)`,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 900, margin: 0, letterSpacing: '-0.02em' }}>
              {creatorTitle}
            </h1>
            <RoleBadge role={mode === 'vtuber' ? 'VTUBER' : 'STREAMER'} size="sm" />
            <span
              style={{
                fontSize: '0.7rem',
                fontWeight: 800,
                padding: '3px 10px',
                borderRadius: '999px',
                background: `${planTierBadgeColor}1f`,
                border: `1px solid ${planTierBadgeColor}55`,
                color: planTierBadgeColor,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Plan {planLabel}
            </span>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', margin: 0 }}>
            Personaliza tu identidad de creador, encuadra tus GIFs o imágenes y configura tus directos en vivo.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Quick Single-Source Live Status Pill */}
          <button
            type="button"
            onClick={() => setIsLive((prev) => !prev)}
            style={{
              padding: '8px 14px',
              borderRadius: '10px',
              border: isLive ? '1px solid rgba(239,68,68,0.6)' : '1px solid rgba(255,255,255,0.14)',
              background: isLive ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.04)',
              color: isLive ? '#fca5a5' : 'var(--text-muted)',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              transition: 'all 0.2s',
            }}
            title="Activar o desactivar insignia EN VIVO"
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: isLive ? '#ef4444' : '#64748b',
                boxShadow: isLive ? '0 0 10px #ef4444' : 'none',
              }}
            />
            {isLive ? 'EN VIVO ACTIVADO' : 'Estado: Offline'}
          </button>

          <Link
            href="/settings"
            className="btn btn--outline"
            style={{
              padding: '9px 14px',
              fontSize: '0.82rem',
              borderRadius: '10px',
              fontWeight: 700,
            }}
          >
            Ajustes y Discord
          </Link>

          <Link
            href={`/profile/${user.id}`}
            className="btn"
            style={{
              padding: '9px 16px',
              fontSize: '0.84rem',
              borderRadius: '10px',
              fontWeight: 800,
              background: `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
              color: '#fff',
              boxShadow: `0 6px 20px ${activeAccent}33`,
            }}
          >
            Ver perfil público ↗
          </Link>
        </div>
      </div>

      {/* ── NAVIGATION TABS ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '8px',
          marginBottom: '24px',
          padding: '6px',
          borderRadius: '16px',
          background: 'rgba(15, 16, 28, 0.72)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        {[
          {
            id: 'identity' as const,
            label: 'Identidad y Multimedia',
            icon: (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" />
              </svg>
            ),
          },
          {
            id: 'streams' as const,
            label: 'Redes y Directos',
            icon: (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
              </svg>
            ),
          },
          {
            id: 'style' as const,
            label: `Estilo y Beneficios`,
            icon: (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            ),
          },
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
                  ? `linear-gradient(135deg, ${activeAccent}35, ${secondaryAccent}22)`
                  : 'transparent',
                border: active ? `1px solid ${activeAccent}70` : '1px solid transparent',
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
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── MAIN ASYMMETRIC WORKSPACE GRID ── */}
      <div className="profile-studio-grid">
        {/* LEFT COLUMN: FORM */}
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0 }}>
          {activeTab === 'identity' && (
            <>
              {/* 1. HERO MEDIA CARD */}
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
                    height: '176px',
                    background: canBannerImg && bannerUrl
                      ? `url("${bannerUrl}") center/cover no-repeat`
                      : `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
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

                  {/* Top-left tier badge */}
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
                      color: canBannerGif ? '#34d399' : '#c4b5fd',
                      zIndex: 2,
                    }}
                  >
                    {canBannerGif ? 'Banner HD / GIF ✓' : 'Banner HD (GIF: NOVA+)'}
                  </div>

                  {/* Banner floating toolbar */}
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
                  </div>
                </div>

                {/* Overlapping Avatar + Controls */}
                <div style={{ padding: '0 22px 22px', marginTop: '-46px', position: 'relative', zIndex: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', flexWrap: 'wrap' }}>
                      <div
                        style={{
                          width: '92px',
                          height: '92px',
                          borderRadius: '50%',
                          padding: !planFrameHidden && planBorder ? '3px' : '0',
                          background: !planFrameHidden && planBorder ? planBorder.bg : 'transparent',
                          boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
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
                              : `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
                            border: '3px solid #121324',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#fff',
                            fontWeight: 900,
                            fontSize: '1.9rem',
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
                                border: `1px solid ${activeAccent}66`,
                                background: `${activeAccent}1f`,
                                color: '#e2e8f0',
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
                                border: '1px solid rgba(239,68,68,0.32)',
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
                            ? '✓ GIF animado permitido en tu foto de perfil'
                            : 'Formato JPG, PNG o WebP (GIF animado requiere ASTRO+)'}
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
                      {showDirectUrls ? 'Ocultar enlaces URL' : 'Pegar URL directa'}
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
                      <div>
                        <label className="form-label" style={{ fontSize: '0.78rem' }}>URL de Banner</label>
                        <input
                          className="input"
                          value={bannerUrl}
                          onChange={(e) => setBannerUrl(e.target.value)}
                          placeholder="https://..."
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. CREATOR IDENTITY */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(15, 16, 28, 0.72)',
                }}
              >
                <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '16px', marginTop: 0 }}>
                  Identidad y Presentación
                </h3>

                <div className="profile-studio-2col">
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '6px' }}>
                      <label className="form-label" style={{ margin: 0 }}>Nombre de Creador</label>
                      {!canRename && Boolean(user.displayName) && (
                        <span style={{ fontSize: '0.68rem', color: '#E8C77A', fontWeight: 700 }}>🔒 ASTRO+</span>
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
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Nombre del Fandom</label>
                    <input
                      className="input"
                      value={fanName}
                      onChange={(e) => setFanName(e.target.value)}
                      placeholder="Ej: Estrellitas, Nakamas..."
                      maxLength={40}
                    />
                  </div>
                </div>

                <div className="profile-studio-2col" style={{ marginTop: '14px' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Oshi Mark</label>
                    <input
                      className="input"
                      value={oshiMark}
                      onChange={(e) => setOshiMark(e.target.value)}
                      placeholder="🌟🌙"
                      maxLength={12}
                    />
                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '8px' }}>
                      {OSHI_MARKS.map((mark) => (
                        <button
                          key={mark}
                          type="button"
                          onClick={() => setOshiMark((prev) => (prev.length < 10 ? prev + mark : mark))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '8px',
                            border: '1px solid rgba(255,255,255,0.1)',
                            background: 'rgba(255,255,255,0.03)',
                            cursor: 'pointer',
                            fontSize: '0.88rem',
                          }}
                        >
                          {mark}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Tipo de Contenido</label>
                    <select
                      className="input"
                      value={contentType}
                      onChange={(e) => setContentType(e.target.value)}
                    >
                      <option value="">Selecciona una categoría...</option>
                      {CONTENT_TYPES.map((ct) => (
                        <option key={ct} value={ct}>{ct}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group" style={{ marginTop: '14px' }}>
                  <label className="form-label">Descripción corta</label>
                  <textarea
                    className="input"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Presenta tu canal y qué hace especial tu comunidad..."
                    maxLength={500}
                    style={{ minHeight: '88px', resize: 'vertical', borderRadius: '12px' }}
                  />
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '4px', textAlign: 'right' }}>
                    {description.length}/500
                  </div>
                </div>

                <div className="form-group" style={{ marginTop: '10px', marginBottom: 0 }}>
                  <label className="form-label">Lore / Historia del Personaje o Canal</label>
                  <textarea
                    className="input"
                    value={lore}
                    onChange={(e) => setLore(e.target.value)}
                    placeholder="Cuenta el origen o trasfondo de tu personaje / comunidad..."
                    maxLength={1200}
                    style={{ minHeight: '110px', resize: 'vertical', borderRadius: '12px' }}
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'streams' && (
            <>
              {/* 1. LIVE STATUS CARD (Single source of truth) */}
              <div
                className="glass"
                style={{
                  padding: '20px 22px',
                  borderRadius: '20px',
                  border: isLive ? '1px solid rgba(239,68,68,0.45)' : '1px solid rgba(255,255,255,0.08)',
                  background: isLive
                    ? 'linear-gradient(135deg, rgba(239,68,68,0.12), rgba(15,16,28,0.82))'
                    : 'rgba(15, 16, 28, 0.72)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '14px',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.98rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        background: isLive ? '#ef4444' : '#64748b',
                        boxShadow: isLive ? '0 0 12px #ef4444' : 'none',
                      }}
                    />
                    <span>Estado de Transmisión</span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                    Muestra la etiqueta <strong style={{ color: isLive ? '#fca5a5' : 'var(--text-primary)' }}>EN VIVO</strong> en el directorio de creadores y en tu tarjeta.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsLive((prev) => !prev)}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '12px',
                    border: isLive ? '1px solid rgba(239,68,68,0.65)' : '1px solid rgba(255,255,255,0.16)',
                    background: isLive ? '#ef4444' : 'rgba(255,255,255,0.06)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  {isLive ? 'Desactivar EN VIVO' : 'Marcar EN VIVO'}
                </button>
              </div>

              {/* 2. SOCIAL PLATFORMS */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(15, 16, 28, 0.72)',
                }}
              >
                <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '14px', marginTop: 0 }}>
                  Plataformas y Redes Sociales
                </h3>
                <div className="profile-studio-2col">
                  {[
                    { label: 'Twitch', value: twitchUrl, setter: setTwitchUrl, dot: '#9146FF', placeholder: 'https://twitch.tv/...' },
                    { label: 'YouTube', value: youtubeUrl, setter: setYoutubeUrl, dot: '#FF0000', placeholder: 'https://youtube.com/@...' },
                    { label: 'Kick', value: kickUrl, setter: setKickUrl, dot: '#53fc18', placeholder: 'https://kick.com/...' },
                    { label: 'TikTok', value: tiktokUrl, setter: setTiktokUrl, dot: '#00f2ea', placeholder: 'https://tiktok.com/@...' },
                    { label: 'X / Twitter', value: twitterUrl, setter: setTwitterUrl, dot: '#38bdf8', placeholder: 'https://x.com/...' },
                    { label: 'Discord', value: discordUrl, setter: setDiscordUrl, dot: '#5865F2', placeholder: 'https://discord.gg/...' },
                    { label: 'Sitio Web', value: websiteUrl, setter: setWebsiteUrl, dot: activeAccent, placeholder: 'https://...' },
                    { label: 'Ko-fi / Donaciones', value: kofiUrl, setter: setKofiUrl, dot: '#fb7185', placeholder: 'https://ko-fi.com/...' },
                  ].map((field) => (
                    <div key={field.label} className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: field.dot }} />
                        {field.label}
                      </label>
                      <input
                        className="input"
                        value={field.value}
                        onChange={(e) => field.setter(e.target.value)}
                        placeholder={field.placeholder}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. SCHEDULE & TAGS */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(15, 16, 28, 0.72)',
                }}
              >
                <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '14px', marginTop: 0 }}>
                  Horarios, Idiomas y Etiquetas
                </h3>

                <div className="form-group">
                  <label className="form-label">Horario habitual</label>
                  <input
                    className="input"
                    value={streamSchedule}
                    onChange={(e) => setStreamSchedule(e.target.value)}
                    placeholder="Ej: Lun–Vie 20:00 GMT-5"
                  />
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                    {SCHEDULE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setStreamSchedule(preset)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: streamSchedule === preset ? `1px solid ${activeAccent}` : '1px solid rgba(255,255,255,0.1)',
                          background: streamSchedule === preset ? `${activeAccent}22` : 'rgba(255,255,255,0.03)',
                          color: streamSchedule === preset ? '#fff' : 'var(--text-muted)',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="profile-studio-2col" style={{ marginTop: '14px' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Idiomas (separados por coma)</label>
                    <input
                      className="input"
                      value={languagesInput}
                      onChange={(e) => setLanguagesInput(e.target.value)}
                      placeholder="Español, Inglés, Japonés"
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Hashtags (separados por coma)</label>
                    <input
                      className="input"
                      value={hashtagsInput}
                      onChange={(e) => setHashtagsInput(e.target.value)}
                      placeholder="#VTuberES, #Gaming, #Lore"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'style' && (
            <>
              {/* 1. ALWAYS AVAILABLE: THEME COLOR & AURA */}
              <div
                className="glass"
                style={{
                  padding: '22px',
                  borderRadius: '20px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(15, 16, 28, 0.72)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
                    Color de Tema & Aura
                  </h3>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#34d399', padding: '2px 8px', borderRadius: '6px', background: 'rgba(16,185,129,0.14)' }}>
                    INCLUIDO
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                  Define el color insignia de tu perfil de creador, bordes luminosos y botones.
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '8px', marginBottom: '14px' }}>
                  {THEME_PRESETS.map((preset) => {
                    const isSelected = activeAccent.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setThemeColor(preset.hex)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '9px 11px',
                          borderRadius: '10px',
                          background: isSelected ? `${preset.hex}20` : 'rgba(255,255,255,0.02)',
                          border: isSelected ? `1.5px solid ${preset.hex}` : '1px solid var(--glass-border)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: preset.hex, boxShadow: `0 0 8px ${preset.hex}`, flexShrink: 0 }} />
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: isSelected ? '#fff' : 'var(--text-muted)' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderRadius: '12px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                  <input
                    type="color"
                    value={activeAccent.startsWith('#') && activeAccent.length === 7 ? activeAccent : defaultAccent}
                    onChange={(e) => setThemeColor(e.target.value)}
                    style={{ width: '36px', height: '36px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer', background: 'none' }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>Selector personalizado</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Cualquier color HEX exacto</div>
                  </div>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.84rem', fontWeight: 800, color: activeAccent }}>
                    {activeAccent.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* 2. ASTRO+ UNLOCKED CONTROL: PLAN AVATAR FRAME */}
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
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>Marco de Avatar del Plan</h3>
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px', background: 'rgba(56,189,248,0.16)', color: '#38bdf8' }}>
                      PLAN {effectivePlan} ✓
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                    <div
                      style={{
                        width: '58px',
                        height: '58px',
                        borderRadius: '50%',
                        padding: '3px',
                        background: planBorder.bg,
                        boxShadow: `0 0 16px ${planBorder.glow}`,
                        opacity: planFrameHidden ? 0.35 : 1,
                        flexShrink: 0,
                      }}
                    >
                      <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: avatarUrl ? `url("${avatarUrl}") center/cover` : '#1e1b4b' }} />
                    </div>
                    <div style={{ flex: 1, minWidth: '170px' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>{planFrameHidden ? 'Marco oculto' : 'Marco luminoso equipado'}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Aro exclusivo visible en publicaciones y tarjeta de creador.</div>
                    </div>
                    <button
                      type="button"
                      onClick={togglePlanFrame}
                      disabled={togglingFrame}
                      className="btn btn--outline"
                      style={{ padding: '8px 16px', borderRadius: '10px', fontWeight: 800, fontSize: '0.82rem' }}
                    >
                      {togglingFrame ? '...' : planFrameHidden ? 'Equipar' : 'Quitar'}
                    </button>
                  </div>
                </div>
              )}

              {/* 3. NOVA+ UNLOCKED CONTROL: CARD CANVAS */}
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
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>Lienzo de Fondo de Tarjeta</h3>
                    <span style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(192,132,252,0.16)', color: '#c084fc', fontWeight: 800 }}>
                      DESBLOQUEADO ✓
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '14px' }}>
                    Gradiente del cuerpo completo de tu tarjeta emergente VIP.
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
                            background: isSelected ? `${activeAccent}22` : 'rgba(255,255,255,0.02)',
                            border: isSelected ? `1.5px solid ${activeAccent}` : '1px solid var(--glass-border)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            opacity: unlocked ? 1 : 0.75,
                          }}
                        >
                          <div style={{ height: '26px', borderRadius: '7px', marginBottom: '8px', background: preset.value, border: '1px solid rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0 6px' }}>
                            {!unlocked && <span style={{ fontSize: '0.68rem' }}>🔒</span>}
                          </div>
                          <div style={{ fontSize: '0.74rem', fontWeight: 800, color: isSelected ? '#fff' : 'var(--text-muted)' }}>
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

              {/* 4. STELLAR UNLOCKED CONTROL: COSMIC PARTICLES */}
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
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>Partículas Cósmicas</h3>
                    <span style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(251,191,36,0.16)', color: '#fbbf24', fontWeight: 800 }}>
                      STELLAR ✓
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    Destellos animados sobre la cabecera de tu perfil público y tarjeta.
                  </p>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    {(['OFF', 'COSMIC'] as const).map((val) => {
                      const active = profileParticles === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setProfileParticles(val)}
                          style={{
                            flex: 1,
                            padding: '10px 14px',
                            borderRadius: '10px',
                            background: active ? 'rgba(251,191,36,0.16)' : 'rgba(255,255,255,0.02)',
                            border: active ? '1.5px solid #fbbf24' : '1px solid var(--glass-border)',
                            color: active ? '#fbbf24' : 'var(--text-muted)',
                            fontSize: '0.82rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {val === 'OFF' ? 'Desactivado' : '✦ Activado'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4b. CUSTOM PROFILE AMBIENT AUDIO */}
              <ProfileAudioUploader
                plan={user.plan}
                role={user.role}
                currentMusic={(user as any).profileMusic || null}
                onSaved={() => {}}
              />

              {/* 5. TAILORED PLAN BENEFITS & UPGRADE SHOWCASE */}
              {effectivePlan === 'STELLAR' ? (
                <div
                  className="glass"
                  style={{
                    padding: '18px 22px',
                    borderRadius: '18px',
                    border: '1px solid rgba(251,191,36,0.3)',
                    background: 'linear-gradient(135deg, rgba(251,191,36,0.08), rgba(15,16,28,0.78))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#fbbf24' }}>
                      ✦ Nivel Máximo — Todos los beneficios VIP activos
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Tu perfil disfruta de avatares GIF, banner GIF, marco Stellar, lienzo imperial y partículas cósmicas.
                    </div>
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
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                    <div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>
                        Mejora tu Estudio ({planLabel})
                      </h3>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '3px 0 0' }}>
                        Como creador ya tienes banner HD y estudio completo. Desbloquea efectos VIP según tu plan:
                      </p>
                    </div>
                    <Link
                      href="/premium"
                      className="btn"
                      style={{
                        padding: '8px 14px',
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, #8b5cf6, #ec4899)',
                        color: '#fff',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                      }}
                    >
                      Ver Planes →
                    </Link>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {missingUpgrades.map((upg) => (
                      <div
                        key={upg.tier}
                        style={{
                          padding: '11px 14px',
                          borderRadius: '12px',
                          background: 'rgba(255,255,255,0.025)',
                          border: '1px solid rgba(255,255,255,0.07)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            🔒 {upg.title}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {upg.desc}
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: `${upg.color}1a`,
                            border: `1px solid ${upg.color}44`,
                            color: upg.color,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {upg.tier}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Bottom Save Button (especially handy on mobile) */}
          <button
            type="submit"
            disabled={saving}
            className="btn"
            style={{
              padding: '14px 24px',
              fontSize: '0.96rem',
              fontWeight: 800,
              borderRadius: '14px',
              background: `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
              color: '#fff',
              boxShadow: `0 8px 28px ${activeAccent}38`,
            }}
          >
            {saving ? 'Guardando cambios...' : 'Guardar Cambios de Creador'}
          </button>
        </form>

        {/* RIGHT COLUMN: STICKY LIVE PREVIEW */}
        <div className="profile-studio-preview-col">
          <div
            className="glass"
            style={{
              padding: '18px',
              borderRadius: '20px',
              border: '1px solid rgba(255,255,255,0.08)',
              background: 'rgba(15, 16, 28, 0.78)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', gap: '8px' }}>
              <span style={{ fontSize: '0.72rem', letterSpacing: '0.08em', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Vista Previa en Vivo
              </span>
              <div style={{ display: 'flex', gap: '4px', padding: '3px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)' }}>
                {(['card', 'profile'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPreviewMode(pm)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      background: previewMode === pm ? activeAccent : 'transparent',
                      color: previewMode === pm ? '#fff' : 'var(--text-muted)',
                    }}
                  >
                    {pm === 'card' ? 'Tarjeta' : 'Perfil'}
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
                Vista previa de plan superior: los efectos con 🔒 requieren mejorar tu plan.
              </div>
            )}

            {/* SIMULATED PROFILE / CARD */}
            <div
              style={{
                width: '100%',
                maxWidth: previewMode === 'card' ? '360px' : '100%',
                margin: '0 auto',
                borderRadius: '18px',
                background: previewMode === 'card' ? profileBg : '#111221',
                border: `1px solid ${activeAccent}55`,
                boxShadow: `0 22px 54px rgba(0,0,0,0.58), 0 0 32px ${activeAccent}2a`,
                overflow: 'hidden',
                position: 'relative',
                transition: 'all 0.25s ease',
              }}
            >
              {/* Banner */}
              <div
                style={{
                  position: 'relative',
                  height: previewMode === 'profile' ? '142px' : '112px',
                  background: canBannerImg && bannerUrl
                    ? `url("${bannerUrl}") center/cover no-repeat`
                    : `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(180deg, rgba(0,0,0,0.06) 0%, rgba(14,15,28,0.86) 100%)',
                  }}
                />
                {isLive && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '10px',
                      left: '10px',
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background: 'rgba(239,68,68,0.9)',
                      color: '#fff',
                      fontSize: '0.66rem',
                      fontWeight: 900,
                      letterSpacing: '0.05em',
                      boxShadow: '0 0 12px rgba(239,68,68,0.6)',
                    }}
                  >
                    ● EN VIVO
                  </span>
                )}
                {profileParticles === 'COSMIC' && (
                  <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                    {[
                      { left: '16%', top: '30%', size: 4, color: '#ffd700' },
                      { left: '38%', top: '62%', size: 3, color: '#c084fc' },
                      { left: '62%', top: '26%', size: 4, color: '#38bdf8' },
                      { left: '84%', top: '54%', size: 3, color: '#ffd700' },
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

              {/* Avatar & Details (cleanly layered OUTSIDE overflow:hidden banner) */}
              <div style={{ padding: '0 18px 20px', textAlign: 'center', marginTop: '-42px', position: 'relative', zIndex: 5 }}>
                <div
                  style={{
                    width: '82px',
                    height: '82px',
                    borderRadius: '50%',
                    margin: '0 auto 10px',
                    padding: !planFrameHidden && planBorder ? '3px' : '0',
                    background: !planFrameHidden && planBorder ? planBorder.bg : 'transparent',
                    boxShadow: `0 0 24px ${activeAccent}4a`,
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
                        : `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: '1.6rem',
                      border: '2.5px solid #121324',
                    }}
                  >
                    {!avatarUrl && (displayName || user.username).charAt(0).toUpperCase()}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '1.08rem', fontWeight: 900, color: '#fff' }}>
                    {displayName || user.username}
                  </span>
                  {oshiMark && <span style={{ fontSize: '0.95rem' }}>{oshiMark}</span>}
                  <RoleBadge role={shownRole} size="sm" />
                </div>

                <div style={{ fontSize: '0.75rem', color: 'rgba(226,232,240,0.6)', marginTop: '2px' }}>
                  @{user.username}
                  {fanName && ` • Fans: ${fanName}`}
                </div>

                {(contentType || streamSchedule) && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
                    {contentType && (
                      <span style={{ fontSize: '0.68rem', padding: '3px 9px', borderRadius: '999px', background: `${activeAccent}22`, border: `1px solid ${activeAccent}44`, color: '#e2e8f0', fontWeight: 700 }}>
                        {contentType}
                      </span>
                    )}
                    {streamSchedule && (
                      <span style={{ fontSize: '0.68rem', padding: '3px 9px', borderRadius: '999px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.78)', fontWeight: 600 }}>
                        {streamSchedule}
                      </span>
                    )}
                  </div>
                )}

                {description && (
                  <p
                    style={{
                      fontSize: '0.78rem',
                      color: 'rgba(255,255,255,0.8)',
                      margin: '12px auto 10px',
                      maxWidth: '300px',
                      lineHeight: 1.5,
                      display: '-webkit-box',
                      WebkitLineClamp: previewMode === 'profile' ? 3 : 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {description}
                  </p>
                )}

                {previewMode === 'profile' && lore && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ fontSize: '0.66rem', fontWeight: 800, color: activeAccent, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '4px' }}>
                      Lore
                    </div>
                    <p
                      style={{
                        fontSize: '0.74rem',
                        color: 'rgba(255,255,255,0.72)',
                        margin: 0,
                        lineHeight: 1.45,
                        display: '-webkit-box',
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {lore}
                    </p>
                  </div>
                )}

                {activeSocials.length > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '12px' }}>
                    {activeSocials.map((soc) => (
                      <span
                        key={soc.label}
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '4px 9px',
                          borderRadius: '8px',
                          background: `${soc.color}1c`,
                          border: `1px solid ${soc.color}44`,
                          color: soc.color,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        {soc.label === 'Kick' ? <Kick size={11} color="#53fc18" /> : null}
                        {soc.label}
                      </span>
                    ))}
                  </div>
                )}

                {previewMode === 'profile' && (languagesList.length > 0 || hashtagsList.length > 0) && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '5px', flexWrap: 'wrap', marginTop: '10px' }}>
                    {languagesList.slice(0, 3).map((lang) => (
                      <span key={lang} style={{ fontSize: '0.66rem', padding: '2px 7px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.72)' }}>
                        {lang}
                      </span>
                    ))}
                    {hashtagsList.slice(0, 3).map((tag) => (
                      <span key={tag} style={{ fontSize: '0.66rem', color: activeAccent, fontWeight: 700 }}>
                        {tag.startsWith('#') ? tag : `#${tag}`}
                      </span>
                    ))}
                  </div>
                )}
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
                background: `linear-gradient(135deg, ${activeAccent}, ${secondaryAccent})`,
                boxShadow: `0 6px 24px ${activeAccent}3d`,
                color: '#fff',
                fontSize: '0.88rem',
                fontWeight: 800,
              }}
            >
              {saving ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </div>
      </div>

      <ImageCropperModal
        isOpen={cropperOpen}
        imageSrc={cropperSrc}
        cropType={cropperType}
        isGif={cropperIsGif}
        title={cropperType === 'avatar' ? 'Ajustar Foto de Perfil' : 'Ajustar Banner de Creador'}
        onCropComplete={handleCropComplete}
        onClose={() => setCropperOpen(false)}
      />
    </div>
  );
}

const overlayActionBtnStyle: React.CSSProperties = {
  padding: '6px 12px',
  borderRadius: '8px',
  border: '1px solid rgba(255,255,255,0.28)',
  background: 'rgba(10, 12, 24, 0.75)',
  backdropFilter: 'blur(8px)',
  color: '#fff',
  fontSize: '0.76rem',
  fontWeight: 700,
  cursor: 'pointer',
};
