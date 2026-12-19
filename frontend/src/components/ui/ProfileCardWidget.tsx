'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { apiFetch } from '@/lib/api';
import Link from 'next/link';
import { useAuth } from '@/lib/AuthContext';
import UserAvatar, { getNoteBubbleStyle } from './UserAvatar';
import PetWidget from './PetWidget';
import RoleBadge from './RoleBadge';
import { getPrimaryRole, hasAnyRole, hasExactRole, parseUserRoles, isNewUser, canUseBannerImage, canUseBannerGif, canUseProfileBg, canUseProfileParticles, isAnimatedImageUrl } from '@gremio-estelar/shared';

const MediaLightbox = dynamic(() => import('@/components/posts/MediaLightbox'), { ssr: false });

// ── Types ──
interface ProfileCardData {
  id: string;
  username: string;
  role: string;
  displayedRole?: string | null;
  createdAt?: string | Date | null;
  xp: number;
  level: number;
  streak?: number;
  bestStreak?: number;
  displayName?: string | null;
  avatarUrl?: string | null;
  note?: string | null;
  noteColor?: string | null;
  noteUpdatedAt?: string | null;
  profilePet?: string | null;
  petName?: string | null;
  petImage2?: string | null;
  petLevel?: number | null;
  petExp?: number | null;
  petHunger?: number | null;
  vtuberProfile?: {
    displayName: string;
    avatarUrl: string | null;
    bannerUrl: string | null;
    description: string | null;
    isVerified: boolean;
    isApproved: boolean;
    isFeatured: boolean;
    isLive: boolean;
    themeColor: string | null;
    twitchUrl: string | null;
    youtubeUrl: string | null;
    twitterUrl: string | null;
    discordUrl: string | null;
    fanName: string | null;
    oshiMark: string | null;
  } | null;
  _count: { followers: number; following: number };
  isFollowedByMe: boolean;
  purchases?: any[];
}

interface ProfileCardWidgetProps {
  userId: string;
  onClose: () => void;
}

// ── Helpers ──
function getInitial(name: string): string {
  return name.charAt(0).toUpperCase();
}

// ── Component ──
export default function ProfileCardWidget({ userId, onClose }: ProfileCardWidgetProps) {
  const [profile, setProfile] = useState<ProfileCardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isFollowed, setIsFollowed] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);

  // Fetch profile data
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch(`/social/profile/${userId}`, {});
        if (!cancelled) {
          setProfile(data);
          setIsFollowed(data.isFollowedByMe);
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  // Close on ESC
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleFollow = async (e: React.MouseEvent) => {
    e.stopPropagation();
    // userId may be a username (mention links); always act on the RESOLVED id.
    const targetId = profile?.id;
    if (!targetId) return;
    setFollowLoading(true);
    try {
      if (isFollowed) {
        await apiFetch(`/social/unfollow/${targetId}`, { method: 'POST' });
        setIsFollowed(false);
        setProfile(prev => prev ? { ...prev, _count: { ...prev._count, followers: prev._count.followers - 1 } } : prev);
      } else {
        await apiFetch(`/social/follow/${targetId}`, { method: 'POST' });
        setIsFollowed(true);
        setProfile(prev => prev ? { ...prev, _count: { ...prev._count, followers: prev._count.followers + 1 } } : prev);
      }
    } catch { /* ignore */ }
    finally { setFollowLoading(false); }
  };

  // ── Render ──
  if (typeof window === 'undefined') return null;

  const overlayContent = (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 15000,
        background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'pcfFadeIn 0.15s ease-out',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '92%', maxWidth: '380px',
          borderRadius: '20px',
          background: profile && canUseProfileBg((profile as any)?.plan, profile.role, (profile as any)?.profileBg)
            ? ((profile as any).profileBg || '#1a1a2e')
            : '#1a1a2e',
          border: `1px solid ${(profile as any)?.bannerColor ? (profile as any)?.bannerColor + '40' : 'rgba(255,255,255,0.08)'}`,
          boxShadow: `0 32px 80px rgba(0,0,0,0.6), 0 0 50px ${(profile as any)?.bannerColor ? (profile as any)?.bannerColor + '30' : 'rgba(139,92,246,0.1)'}`,
          animation: 'pcfZoomIn 0.25s ease-out',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {loading ? (
          /* ── Loading skeleton ── */
          <div style={{ padding: '32px', textAlign: 'center' }}>
            <div style={{
              width: '60px', height: '60px', borderRadius: '50%',
              margin: '0 auto 12px',
              background: 'rgba(255,255,255,0.05)',
              animation: 'pcfPulse 1.5s ease-in-out infinite',
            }} />
            <div style={{
              height: '14px', width: '140px', margin: '0 auto 8px',
              borderRadius: '6px', background: 'rgba(255,255,255,0.04)',
            }} />
            <div style={{
              height: '10px', width: '100px', margin: '0 auto',
              borderRadius: '6px', background: 'rgba(255,255,255,0.03)',
            }} />
          </div>
        ) : error ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--error)', fontSize: '0.85rem' }}>
            {error}
          </div>
        ) : profile && (
          <CardContent
            profile={profile}
            isFollowed={isFollowed}
            followLoading={followLoading}
            handleFollow={handleFollow}
            onClose={onClose}
          />
        )}
      </div>

      <style>{`
        @keyframes pcfFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes pcfZoomIn {
          from { opacity: 0; transform: scale(0.92) translateY(12px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes pcfPulse {
          0%, 100% { opacity: 0.3; }
          50% { opacity: 0.6; }
        }
        @keyframes pcfGlow {
          0%, 100% { box-shadow: 0 0 20px rgba(139,92,246,0.1); }
          50% { box-shadow: 0 0 40px rgba(139,92,246,0.2); }
        }
        @keyframes pcfBubbleIn {
          from {
            opacity: 0;
            transform: scale(0.85) translateY(6px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
      `}</style>
    </div>
  );

  return createPortal(overlayContent, document.body);
}

// ── Card Content ──
function CardContent({
  profile, isFollowed, followLoading, handleFollow, onClose,
}: {
  profile: ProfileCardData;
  isFollowed: boolean;
  followLoading: boolean;
  handleFollow: (e: React.MouseEvent) => Promise<void>;
  onClose: () => void;
}) {
  const { user: currentUser } = useAuth();
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const isOwnProfile = currentUser?.id === profile.id;
  const vtuber = profile.vtuberProfile && (profile.vtuberProfile as any).isApproved !== false && !(profile.vtuberProfile as any).isHidden ? profile.vtuberProfile : null;
  const rawStreamer = (profile as any).streamerProfile;
  const streamer = rawStreamer && rawStreamer.isApproved !== false && !rawStreamer.isHidden ? rawStreamer : null;
  const isVtubers = hasExactRole(profile.role, ['VTUBER']) || !!vtuber;
  const isStreamer = hasExactRole(profile.role, ['STREAMER']) || !!streamer;
  // Insignia: respeta la elección del usuario (displayedRole, ver Ajustes) — incluso si
  // eligió un rol de creador que no está en su cadena de roles pero tiene el perfil aprobado —
  // y si su rol base es USER con perfil de creador aprobado, muestra VTUBER/STREAMER.
  const chosenRole = profile.displayedRole?.toUpperCase();
  const chosenIsValid = !!chosenRole && (
    parseUserRoles(profile.role).includes(chosenRole) ||
    (chosenRole === 'VTUBER' && isVtubers) ||
    (chosenRole === 'STREAMER' && isStreamer)
  );
  const badgeRole = chosenIsValid
    ? chosenRole!
    : isVtubers
      ? 'VTUBER'
      : isStreamer
        ? 'STREAMER'
        : getPrimaryRole(profile.role, null);
  const creator = vtuber || streamer;
  const parseItemData = (data: string | null) => {
    try { return data ? JSON.parse(data) : {}; } catch { return {}; }
  };

  const equippedItems = profile.purchases || [];
  const equippedBadge = equippedItems.find((p: any) => p.item?.type === 'BADGE');
  const equippedTitle = equippedItems.find((p: any) => p.item?.type === 'TITLE');
  const equippedFrame = equippedItems.find((p: any) =>
    p.equipped && p.item && (
      p.item.type === 'FRAME' ||
      p.item.type === 'AVATAR_FRAME' ||
      p.item.type === 'DECORATION' ||
      p.item.type === 'HOVER' ||
      p.item.type === 'EFFECT' ||
      p.item.type === 'COLOR'
    )
  );
  const equippedBanner = equippedItems.find((p: any) => p.item?.type === 'BANNER');
  const equippedColor = equippedItems.find((p: any) => p.item?.type === 'COLOR');

  const badgeData = equippedBadge ? parseItemData(equippedBadge.item.data) : null;
  const titleData = equippedTitle ? parseItemData(equippedTitle.item.data) : null;
  const frameData = equippedFrame ? parseItemData(equippedFrame.item.data) : null;
  const bannerData = equippedBanner ? parseItemData(equippedBanner.item.data) : null;
  const colorData = equippedColor ? parseItemData(equippedColor.item.data) : null;

  const displayName = profile.displayName || creator?.displayName || profile.username;
  const avatarUrl = profile.avatarUrl || creator?.avatarUrl;
  const activeFrameUrl = equippedFrame?.item?.imageUrl || frameData?.frameUrl || frameData?.imageUrl || frameData?.url;
  const activeEquippedFrame = frameData?.gradient || frameData?.borderColor || frameData?.color || frameData?.style || (typeof equippedFrame?.item?.data === 'string' ? equippedFrame.item.data : null);

  const userCanBanner = canUseBannerImage((profile as any)?.plan, profile.role);
  const userCanBannerGif = canUseBannerGif((profile as any)?.plan, profile.role);
  const customCandidate = userCanBanner ? ((profile as any).bannerUrl || creator?.bannerUrl || null) : null;
  const safeCustomBanner = customCandidate && (!isAnimatedImageUrl(customCandidate) || userCanBannerGif) ? customCandidate : null;
  const rawBannerUrl = bannerData?.bannerUrl || safeCustomBanner;
  const bannerUrl = rawBannerUrl ? rawBannerUrl.replace(/"/g, '\\"') : null;
  const themeColor = colorData?.color || colorData?.gradient || creator?.themeColor || (profile as any).bannerColor || 'var(--primary)';
  const hasCustomBanner = !!bannerUrl || !!(profile as any).bannerColor;
  const showCosmicParticles = canUseProfileParticles((profile as any)?.plan, profile.role) && (profile as any)?.profileParticles === 'COSMIC';
  const isVerified = creator?.isVerified || creator?.isApproved || (profile as any).isVerified;
  const isFeatured = creator?.isFeatured;
  const isLive = creator?.isLive;

  // Social links present
  const socialLinks = [
    creator?.twitchUrl && { url: creator.twitchUrl, label: 'Twitch', color: '#9146FF' },
    creator?.youtubeUrl && { url: creator.youtubeUrl, label: 'YouTube', color: '#FF0000' },
    creator?.kickUrl && { url: creator.kickUrl, label: 'Kick', color: '#53fc18' },
    creator?.twitterUrl && { url: creator.twitterUrl, label: 'X', color: '#1DA1F2' },
    creator?.discordUrl && { url: creator.discordUrl, label: 'Discord', color: '#5865F2' },
  ].filter(Boolean) as { url: string; label: string; color: string }[];

  return (
    <>
      {/* ── Close button ── */}
      <button
        onClick={onClose}
        style={{
          position: 'absolute', top: '12px', right: '12px', zIndex: 5,
          width: '28px', height: '28px', borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
          color: 'rgba(255,255,255,0.7)', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '0.8rem', transition: 'all 0.15s',
        }}
        onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; e.currentTarget.style.color = '#fff'; }}
        onMouseOut={e => { e.currentTarget.style.background = 'rgba(0,0,0,0.4)'; e.currentTarget.style.color = 'rgba(255,255,255,0.7)'; }}
      >
        ✕
      </button>

      {/* ── Banner wrapper ── */}
      <div style={{ position: 'relative' }}>
        {/* ── Banner section ── */}
        <div
          onClick={() => { if (rawBannerUrl) setLightboxSrc(rawBannerUrl); }}
          title={rawBannerUrl ? 'Ver banner completo' : undefined}
          style={{
            position: 'relative',
            height: hasCustomBanner ? '140px' : '100px',
            background: bannerUrl
              ? `url("${bannerUrl}") center/cover`
              : (profile as any).bannerColor
                ? (profile as any).bannerColor
                : `linear-gradient(135deg, ${themeColor}, rgba(0,0,0,0.4) 70%)`,
            overflow: 'hidden',
            cursor: rawBannerUrl ? 'pointer' : 'default',
          }}
        >
          {/* Cosmic particles (STELLAR) */}
          {showCosmicParticles && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 2 }}>
              {[
                { left: '12%', top: '24%', size: 4, delay: '0s', color: '#ffd700' },
                { left: '28%', top: '60%', size: 3, delay: '0.7s', color: '#c084fc' },
                { left: '52%', top: '20%', size: 4, delay: '1.2s', color: '#38bdf8' },
                { left: '72%', top: '54%', size: 3, delay: '0.4s', color: '#ffd700' },
                { left: '86%', top: '28%', size: 4, delay: '1.5s', color: '#c084fc' },
              ].map((pt, idx) => (
                <span
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: pt.left,
                    top: pt.top,
                    width: `${pt.size}px`,
                    height: `${pt.size}px`,
                    borderRadius: '50%',
                    background: pt.color,
                    boxShadow: `0 0 ${pt.size * 3}px ${pt.color}`,
                    animation: `pcfPulse 2.4s ease-in-out ${pt.delay} infinite`,
                  }}
                />
              ))}
            </div>
          )}
          {/* Decorative gradient overlay */}
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(180deg, transparent 50%, rgba(26,26,46,0.9) 100%)',
            zIndex: 1,
          }} />

          {/* Featured glow */}
          {isFeatured && (
            <div style={{
              position: 'absolute', top: '-30px', left: '50%', transform: 'translateX(-50%)',
              width: '120px', height: '120px', borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(255,215,0,0.2), transparent 70%)',
              zIndex: 0, animation: 'pcfGlow 3s ease-in-out infinite',
            }} />
          )}

          {/* Live badge */}
          {isLive && (
            <div style={{
              position: 'absolute', top: '12px', left: '12px', zIndex: 3,
              padding: '4px 12px', borderRadius: '12px',
              background: 'linear-gradient(135deg, #ff0055, #ff2a6d)',
              fontSize: '0.65rem', fontWeight: 800, color: '#fff',
              display: 'flex', alignItems: 'center', gap: '5px',
              boxShadow: '0 0 12px rgba(255,0,85,0.7)',
              letterSpacing: '0.04em',
            }}>
              <span style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: '#fff', animation: 'pcfPulse 1.5s ease-in-out infinite',
              }} />
              EN VIVO
            </div>
          )}
        </div>

        {/* Avatar — fuera del overflow:hidden del banner */}
        <div style={{
          position: 'absolute', bottom: '-40px', left: '50%', transform: 'translateX(-50%)',
          zIndex: 3,
          overflow: 'visible',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
        }}>
          {/* Note pill floating above avatar */}
          {profile.note && (() => {
            const cardNoteStyle = getNoteBubbleStyle(profile.noteColor);
            return (
              <div style={{
                marginBottom: '6px',
                padding: '5px 12px',
                borderRadius: '16px',
                background: cardNoteStyle.background,
                backdropFilter: 'blur(10px)',
                border: `1px solid ${cardNoteStyle.borderColor}`,
                boxShadow: cardNoteStyle.boxShadow,
                maxWidth: '180px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontSize: '0.74rem',
                fontWeight: 700,
                color: '#ffffff',
                textShadow: '0 1px 3px rgba(0,0,0,0.6)',
                position: 'relative',
                animation: 'pcfBubbleIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
              }}>
                {profile.note}
                {/* Tail pointing down to avatar */}
                <div style={{
                  position: 'absolute',
                  bottom: '-5px',
                  left: '50%',
                  transform: 'translateX(-50%) rotate(45deg)',
                  width: '8px', height: '8px',
                  background: cardNoteStyle.tailBackground,
                  borderRight: `1px solid ${cardNoteStyle.borderColor}`,
                  borderBottom: `1px solid ${cardNoteStyle.borderColor}`,
                  borderRadius: '0 0 2px 0',
                  zIndex: -1,
                }} />
              </div>
            );
          })()}

          <div
            role={avatarUrl ? 'button' : undefined}
            tabIndex={avatarUrl ? 0 : undefined}
            title={avatarUrl ? 'Ver foto de perfil' : undefined}
            onClick={(e) => {
              if (!avatarUrl) return;
              e.stopPropagation();
              setLightboxSrc(avatarUrl);
            }}
            onKeyDown={(e) => {
              if (avatarUrl && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                setLightboxSrc(avatarUrl);
              }
            }}
            style={{
              cursor: avatarUrl ? 'pointer' : 'default',
              borderRadius: '50%',
              transition: 'transform 0.2s ease',
            }}
            onMouseEnter={(e) => { if (avatarUrl) e.currentTarget.style.transform = 'scale(1.06)'; }}
            onMouseLeave={(e) => { if (avatarUrl) e.currentTarget.style.transform = 'scale(1)'; }}
          >
            <UserAvatar
              src={avatarUrl}
              alt={displayName}
              user={profile}
              purchases={profile.purchases}
              frameUrl={activeFrameUrl}
              equippedFrame={activeEquippedFrame}
              size={80}
              isVerified={isVerified}
              isLive={isLive}
            />
          </div>
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ padding: '48px 20px 20px', textAlign: 'center' }}>
        {/* Display name + badges */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: '8px', marginBottom: '4px', flexWrap: 'wrap',
        }}>
          <h3 style={{
            margin: 0, fontSize: '1.15rem', fontWeight: 700,
            color: 'var(--text)',
          }}>
            {displayName}
          </h3>

          <RoleBadge
            role={badgeRole}
            size="sm"
            isVerified={isVerified}
          />
        </div>

        {/* Username */}
        <p style={{
          margin: '0 0 4px', fontSize: '0.78rem', color: 'var(--text-muted)',
        }}>
          @{profile.username}
        </p>

        {/* Unified Streak Badge */}
        {profile.streak !== undefined && profile.streak > 0 && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '0.74rem',
            fontWeight: 700,
            color: '#f59e0b',
            background: 'rgba(245, 158, 11, 0.1)',
            border: '1px solid rgba(245, 158, 11, 0.25)',
            padding: '2px 10px',
            borderRadius: '999px',
            marginTop: '2px',
            marginBottom: '6px',
            letterSpacing: '0.02em',
          }}>
            <span>✦</span>
            <span>{profile.streak} {profile.streak === 1 ? 'día de racha' : 'días de racha'}</span>
          </div>
        )}

        {/* Compact Pet Badge if equipped */}
        {profile.profilePet && (
          <div style={{ marginTop: '4px', marginBottom: '8px' }}>
            <PetWidget
              compact
              petOwnerId={profile.id}
              petData={{
                profilePet: profile.profilePet,
                petName: profile.petName,
                petImage2: profile.petImage2,
                petLevel: profile.petLevel,
                petExp: profile.petExp,
                petHunger: profile.petHunger,
              }}
            />
          </div>
        )}

        {/* Equipped Title Tag */}
        {(equippedTitle || titleData?.title || titleData?.label) && (
          <div style={{
            margin: '2px auto 8px',
            display: 'inline-block',
            padding: '3px 12px',
            borderRadius: '12px',
            background: 'rgba(139, 92, 246, 0.25)',
            border: '1px solid rgba(167, 139, 250, 0.45)',
            color: '#f5f3ff',
            fontSize: '0.75rem',
            fontWeight: 700,
            textShadow: '0 1px 3px rgba(0,0,0,0.5)',
          }}>
            {titleData?.title || titleData?.label || equippedTitle?.item?.name}
          </div>
        )}

        {/* Oshi mark / fan name */}
        {(creator?.oshiMark || creator?.fanName) && (
          <p style={{
            margin: '0 0 8px', fontSize: '0.75rem', color: '#e2e8f0', fontWeight: 600,
          }}>
            {creator?.oshiMark && <span style={{ marginRight: '6px' }}>{creator.oshiMark}</span>}
            {creator?.fanName && <span style={{ color: '#c4b5fd' }}>✨ {creator.fanName}</span>}
          </p>
        )}

        {/* Description */}
        {creator?.description && (
          <p style={{
            margin: '0 auto 16px',
            fontSize: '0.82rem', lineHeight: 1.6,
            color: 'rgba(255,255,255,0.65)',
            maxWidth: '320px',
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}>
            {creator.description}
          </p>
        )}

        {/* ── Stats row ── */}
        <div style={{
          display: 'flex', justifyContent: 'center', gap: '0',
          marginBottom: '16px',
          background: 'rgba(255, 255, 255, 0.05)',
          borderRadius: '12px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.05)',
          overflow: 'hidden',
        }}>
          {[
            { value: (profile._count.followers || 0).toLocaleString('es-ES'), label: 'Seguidores' },
            { value: (profile._count.following || 0).toLocaleString('es-ES'), label: 'Siguiendo' },
            { value: (profile.level || 0).toLocaleString('es-ES'), label: 'Nivel' },
            { value: (profile.xp || 0).toLocaleString('es-ES'), label: 'XP' },
          ].map((stat, i) => (
            <div key={i} style={{
              flex: 1, textAlign: 'center', padding: '10px 4px',
              borderRight: i < 3 ? '1px solid rgba(255, 255, 255, 0.08)' : 'none',
              background: i % 2 === 1 ? 'rgba(255, 255, 255, 0.02)' : 'transparent',
            }}>
              <div style={{
                fontSize: '1.05rem',
                fontWeight: 800,
                color: '#ffffff',
                lineHeight: 1.2,
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.02em',
                textShadow: '0 2px 8px rgba(0,0,0,0.5)',
              }}>
                {stat.value}
              </div>
              <div style={{
                fontSize: '0.62rem',
                color: 'rgba(255, 255, 255, 0.7)',
                marginTop: '3px',
                fontWeight: 600,
                letterSpacing: '0.02em',
              }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        {/* ── Actions column (Follow button top, View profile bottom) ── */}
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
          width: '100%', marginBottom: '14px',
        }}>
          {!isOwnProfile ? (
            <button
              onClick={handleFollow}
              disabled={followLoading}
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                width: '100%', maxWidth: '240px',
                padding: '10px 20px', borderRadius: '12px',
                border: isFollowed ? '1px solid rgba(255,255,255,0.12)' : 'none',
                background: isFollowed
                  ? 'rgba(255,255,255,0.06)'
                  : `linear-gradient(135deg, ${themeColor}, var(--secondary))`,
                color: isFollowed ? 'var(--text-muted)' : '#fff',
                fontSize: '0.85rem', fontWeight: 700,
                cursor: followLoading ? 'not-allowed' : 'pointer',
                transition: 'all 0.2s',
                opacity: followLoading ? 0.6 : 1,
              }}
              onMouseOver={e => {
                if (!followLoading) {
                  if (isFollowed) {
                    e.currentTarget.style.background = 'rgba(245,158,11,0.12)';
                    e.currentTarget.style.borderColor = 'rgba(245,158,11,0.3)';
                  } else {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = `0 4px 20px rgba(0,0,0,0.3)`;
                  }
                }
              }}
              onMouseOut={e => {
                if (!followLoading) {
                  e.currentTarget.style.background = isFollowed ? 'rgba(255,255,255,0.06)' : `linear-gradient(135deg, ${themeColor}, var(--secondary))`;
                  e.currentTarget.style.borderColor = isFollowed ? 'rgba(255,255,255,0.12)' : 'none';
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = 'none';
                }
              }}
            >
              {followLoading ? (
                <span style={{
                  width: '14px', height: '14px', borderRadius: '50%',
                  border: '2px solid rgba(255,255,255,0.2)', borderTopColor: '#fff',
                  animation: 'pcfPulse 0.6s linear infinite',
                  display: 'inline-block',
                }} />
              ) : isFollowed ? '✓ Siguiendo' : (
                <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg> Seguir</>
              )}
            </button>
          ) : (
            <div style={{
              display: 'inline-block',
              padding: '6px 16px', borderRadius: '20px',
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.1)',
              fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600,
            }}>
              Tu perfil
            </div>
          )}

          {/* ── View profile link ── */}
          <Link
            href={`/profile/${profile.id}`}
            onClick={onClose}
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              width: '100%', maxWidth: '240px',
              padding: '9px 16px', borderRadius: '10px',
              fontSize: '0.82rem', color: '#ffffff', fontWeight: 600,
              background: 'rgba(255, 255, 255, 0.08)', border: '1px solid rgba(255, 255, 255, 0.15)',
              textDecoration: 'none', transition: 'all 0.15s',
            }}
            onMouseOver={e => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.18)';
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.28)';
            }}
            onMouseOut={e => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
            }}
          >
            Ver perfil completo
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
            </svg>
          </Link>
        </div>

        {/* ── Social links row ── */}
        {socialLinks.length > 0 && (
          <div style={{
            display: 'flex', justifyContent: 'center', gap: '8px',
            flexWrap: 'wrap',
          }}>
            {socialLinks.map(link => (
              <a
                key={link.label}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                title={link.label}
                style={{
                  width: '32px', height: '32px', borderRadius: '8px',
                  background: `${link.color}15`,
                  border: `1px solid ${link.color}25`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: link.color, fontSize: '0.65rem', fontWeight: 700,
                  textDecoration: 'none', transition: 'all 0.15s',
                }}
                onMouseOver={e => {
                  e.currentTarget.style.background = `${link.color}25`;
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }}
                onMouseOut={e => {
                  e.currentTarget.style.background = `${link.color}15`;
                  e.currentTarget.style.transform = 'none';
                }}
              >
                {/* Simple icon letter */}
                {link.label === 'Twitch' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z"/></svg>
                )}
                {link.label === 'YouTube' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
                )}
                {link.label === 'Kick' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path fillRule="evenodd" clipRule="evenodd" d="M3 2h5.5v6.5h3V4.5H16V2h5v6h-3.5v2.5H15v3h2.5V16H21v6h-5v-2.5h-4.5V15.5h-3V22H3V2z" />
                  </svg>
                )}
                {link.label === 'X' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                )}
                {link.label === 'Discord' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.3698a19.7913 19.7913 0 0 0-4.8851-1.5152.0741.0741 0 0 0-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3847-.4058-.8742-.6177-1.2495a.077.077 0 0 0-.0785-.0371 19.7363 19.7363 0 0 0-4.8852 1.515.0699.0699 0 0 0-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 0 0 .0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 0 0 .0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 0 0-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 0 1-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 0 1 .0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 0 1 .0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 0 1-.0066.1276 12.2986 12.2986 0 0 1-1.873.8914.0766.0766 0 0 0-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 0 0 .0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 0 0 .0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 0 0-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z"/></svg>
                )}
              </a>
            ))}
          </div>
        )}

        {/* Marca de agua Usuario Nuevo (auto-expira a los 7 días) */}
        {isNewUser(profile.createdAt) && (
          <div style={{
            marginTop: '12px',
            textAlign: 'center',
            fontSize: '0.68rem',
            letterSpacing: '0.08em',
            color: 'rgba(0, 229, 255, 0.7)',
            textTransform: 'uppercase',
            fontWeight: 700,
            userSelect: 'none',
          }}>
            ✦ Nuevo Viajero
          </div>
        )}
      </div>
      {lightboxSrc && (
        <MediaLightbox
          src={lightboxSrc}
          alt={displayName}
          onClose={() => setLightboxSrc(null)}
        />
      )}
    </>
  );
}
