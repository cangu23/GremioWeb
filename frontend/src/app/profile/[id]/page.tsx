'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/lib/ToastContext';
import ClientOnly from '@/lib/ClientOnly';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import nextDynamic from 'next/dynamic';

const MediaLightbox = nextDynamic(() => import('@/components/posts/MediaLightbox'), { ssr: false });
import ProfileGalleryGrid from '@/components/profile/ProfileGalleryGrid';
import { Star, Users, Heart, MessageCircle, BookOpen, Link2, Calendar, Globe, Twitch, Youtube, Twitter, Discord, Music, ZoomIn, Image as IconImage, ExternalLink, Gift , Kick } from '@/components/ui/Icons';
import FriendButton from '@/components/social/FriendButton';
import NoteModal from '@/components/ui/NoteModal';
import GiftPlanModal from '@/components/ui/GiftPlanModal';
import SendStardustModal from '@/components/ui/SendStardustModal';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import KofiWidget from '@/components/ui/KofiWidget';
import { SkeletonProfile } from '@/components/ui/Skeleton';
import { getNoteBubbleStyle } from '@/components/ui/UserAvatar';
import PetWidget from '@/components/ui/PetWidget';
import ProfileMusicPlayer from '@/components/ui/ProfileMusicPlayer';
import MemberIDCardModal, { canUseCustomIDCard } from '@/components/profile/MemberIDCardModal';
import RoleBadge from '@/components/ui/RoleBadge';
import { parseUserRoles, getPrimaryRole, planMeetsOrExceeds, getEffectivePlan, isNewUser, canUseBannerImage, canUseBannerGif, canUseProfileParticles, isAnimatedImageUrl } from '@gremio-estelar/shared';

// ===== PROFILE MUSIC — ENABLED FOR PREMIUM / CREATORS / STAFF =====
const PROFILE_MUSIC_ENABLED = true;

interface SocialUser {
  id: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  vtuberProfile?: { displayName: string; avatarUrl: string | null; isVerified?: boolean } | null;
  streamerProfile?: { displayName: string; avatarUrl: string | null; isVerified?: boolean } | null;
}

interface Post {
  id: string;
  content: string;
  mediaUrl: string | null;
  createdAt: string;
  _count: { comments: number; likes: number };
  hashtags: string[];
}

interface SocialProfile {
  id: string;
  username: string;
  email: string;
  role: string;
  displayedRole?: string | null;
  status: string;
  provider: string;
  createdAt: string;
  xp: number;
  level: number;
  note: string | null;
  noteColor?: string | null;
  noteUpdatedAt: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  bannerColor?: string | null;
  profileMusic?: string | null;
  profilePet?: string | null;
  petName?: string | null;
  petImage2?: string | null;
  petLevel?: number | null;
  petExp?: number | null;
  petHunger?: number | null;
  lastFedAt?: string | null;
  vtuberProfile?: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    bannerUrl: string | null;
    description: string | null;
    lore: string | null;
    fanName: string | null;
    oshiMark: string | null;
    contentType: string | null;
    streamSchedule: string | null;
    languages: string | null;
    themeColor?: string | null;
    isLive: boolean;
    isVerified: boolean;
    isApproved: boolean;
    isFeatured: boolean;
    twitchUrl: string | null;
    youtubeUrl: string | null;
    kickUrl: string | null;
    tiktokUrl: string | null;
    twitterUrl: string | null;
    discordUrl: string | null;
    websiteUrl: string | null;
  } | null;
  streamerProfile?: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    bannerUrl: string | null;
    description: string | null;
    lore: string | null;
    fanName: string | null;
    oshiMark: string | null;
    contentType: string | null;
    streamSchedule: string | null;
    languages: string | null;
    themeColor?: string | null;
    isLive: boolean;
    isVerified: boolean;
    isApproved: boolean;
    isFeatured: boolean;
    twitchUrl: string | null;
    youtubeUrl: string | null;
    kickUrl: string | null;
    tiktokUrl: string | null;
    twitterUrl: string | null;
    discordUrl: string | null;
    websiteUrl: string | null;
  } | null;
  _count: { followers: number; following: number };
  isFollowedByMe: boolean;
}

function formatTimeAgo(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return 'ahora';
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

function ProfileContent() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const [profile, setProfile] = useState<SocialProfile | null>(null);
  const [error, setError] = useState('');
  const [followLoading, setFollowLoading] = useState(false);
  const [isFollowed, setIsFollowed] = useState(false);
  const [showLore, setShowLore] = useState(false);
  const [showFollowers, setShowFollowers] = useState(false);
  const [showFollowing, setShowFollowing] = useState(false);
  const [showDonate, setShowDonate] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [showSendStardustModal, setShowSendStardustModal] = useState(false);
  const [donateAmount, setDonateAmount] = useState(5);
  const [donateMessage, setDonateMessage] = useState('');
  const [donateLoading, setDonateLoading] = useState(false);
  const [donateSuccess, setDonateSuccess] = useState('');
  const [followers, setFollowers] = useState<SocialUser[]>([]);
  const [following, setFollowing] = useState<SocialUser[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [mediaPosts, setMediaPosts] = useState<Post[]>([]);
  const [mediaPostsLoading, setMediaPostsLoading] = useState(true);
  const [galleryImage, setGalleryImage] = useState<string | null>(null);
  const [galleryLightboxIndex, setGalleryLightboxIndex] = useState<number | null>(null);
  const [activeContentTab, setActiveContentTab] = useState<'posts' | 'gallery'>('posts');
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [showIDCard, setShowIDCard] = useState(false);
  const [equippedItems, setEquippedItems] = useState<any[]>([]);
  const [mounted, setMounted] = useState(false);

  // Advanced profile stats (NOVA+)
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [statsData, setStatsData] = useState<any>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const canSeeStats = planMeetsOrExceeds((currentUser as any)?.plan, (currentUser as any)?.role, 'NOVA');

  const loadProfileStats = async () => {
    if (!currentUser) { router.push('/login'); return; }
    setShowStatsModal(true);
    setStatsLoading(true);
    try {
      const targetId = profile?.id ?? id;
      const data = await apiFetch(`/users/${targetId}/stats`);
      setStatsData(data);
    } catch {
      setStatsData(null);
    } finally {
      setStatsLoading(false);
    }
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  // ── Data loading ──
  // The route param may be a user ID OR a username (mention links use
  // @username → /profile/username). The backend resolves it to the real
  // profile; every follow-up call must use the RESOLVED id (profile.id).
  useEffect(() => {
    let cancelled = false;
    // Reset transient states so navigating between profiles never shows the
    // previous user's error or posts while the new one loads.
    setError('');
    setPostsLoading(true);
    setMediaPostsLoading(true);
    (async () => {
      let data: SocialProfile;
      try {
        data = await apiFetch(`/social/profile/${id}`);
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Error');
        return;
      }
      if (cancelled) return;
      setProfile(data);
      setIsFollowed(data.isFollowedByMe);
      const uid = data.id;

      apiFetch(`/shop/inventory/public/${uid}`)
        .then((d) => { if (!cancelled) setEquippedItems(d || []); })
        .catch(() => {});
      apiFetch(`/posts/user/${uid}?limit=5`, {})
        .then((d) => { if (!cancelled) setPosts(d); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setPostsLoading(false); });
      apiFetch(`/posts/user/${uid}?limit=50`, {})
        .then((d) => { if (!cancelled) setMediaPosts(d.filter((p: Post) => p.mediaUrl)); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setMediaPostsLoading(false); });
    })();
    return () => { cancelled = true; };
  }, [id]);

  const handleFollow = async () => {
    if (!currentUser) { router.push('/login'); return; }
    const targetId = profile?.id ?? id;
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
    } catch (err: unknown) { showToast(err instanceof Error ? err.message : 'Error al seguir', 'error'); }
    finally { setFollowLoading(false); }
  };

  const handleDonate = async () => {
    if (!currentUser) { router.push('/login'); return; }
    setDonateLoading(true);
    try {
      showToast('Abriendo pasarela segura de PayPal...', 'info');
      const res = await apiFetch('/payments/paypal/create-order', {
        method: 'POST',
        body: JSON.stringify({
          recipientId: String(profile?.id ?? id),
          amount: donateAmount,
          message: donateMessage || undefined,
          type: 'DONATION',
        }),
      });

      if (res?.approveUrl) {
        window.location.href = res.approveUrl;
      } else {
        showToast('No se pudo abrir el checkout de PayPal.', 'error');
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Error al procesar la donación con PayPal', 'error');
    } finally { setDonateLoading(false); }
  };

  const loadFollowers = async () => {
    setShowFollowers(true);
    const targetId = profile?.id ?? id;
    try { const data = await apiFetch(`/social/followers/${targetId}`); setFollowers(data); } catch {}
  };
  const loadFollowing = async () => {
    setShowFollowing(true);
    const targetId = profile?.id ?? id;
    try { const data = await apiFetch(`/social/following/${targetId}`); setFollowing(data); } catch {}
  };

  if (error) return <div className="container" style={{ padding: '40px', textAlign: 'center' }}><p style={{ color: 'var(--error)' }}>Error: {error}</p></div>;
  if (!profile) return <div className="container" style={{ padding: '40px 20px', width: '100%' }}><SkeletonProfile /></div>;

  const parseItemData = (data: string | null) => {
    try { return data ? JSON.parse(data) : {}; } catch { return {}; }
  };

  const isOwnProfile = currentUser?.id === profile.id;
  // El perfil público unifica vtuberProfile y streamerProfile: ambos comparten
  // la misma estructura de campos, así que el resto de la página los consume
  // de forma idéntica (avatar, banner, redes, horario, verificado, etc.).
  const approvedVtuber = profile.vtuberProfile && (profile.vtuberProfile as any).isApproved !== false && !(profile.vtuberProfile as any).isHidden ? profile.vtuberProfile : null;
  const approvedStreamer = profile.streamerProfile && (profile.streamerProfile as any).isApproved !== false && !(profile.streamerProfile as any).isHidden ? profile.streamerProfile : null;
  const vtuber = approvedVtuber || approvedStreamer;
  const isVtuber = !!approvedVtuber;
  const isStreamer = !!approvedStreamer && !isVtuber;
  const editHref = isVtuber ? '/vtuber-profile' : isStreamer ? '/streamer-profile' : '/settings';
  const editLabel = isVtuber ? 'Editar Perfil VTuber' : isStreamer ? 'Editar Perfil Streamer' : 'Editar Perfil';
  const avatarUrl = profile.avatarUrl || vtuber?.avatarUrl;
  const displayName = profile.displayName || vtuber?.displayName || profile.username;
  const bio = vtuber?.description || profile.bio;

  // Equipped shop items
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

  const activeFrameUrl = equippedFrame?.item?.imageUrl || frameData?.frameUrl || frameData?.imageUrl || frameData?.url;
  const activeEquippedFrame = frameData?.gradient || frameData?.style || frameData?.borderColor || frameData?.color || (typeof equippedFrame?.item?.data === 'string' ? equippedFrame.item.data : null);

  const userCanBanner = canUseBannerImage((profile as any)?.plan, profile.role);
  const userCanBannerGif = canUseBannerGif((profile as any)?.plan, profile.role);
  const customCandidate = userCanBanner ? ((profile as any).bannerUrl || vtuber?.bannerUrl || null) : null;
  const safeCustomBanner = customCandidate && (!isAnimatedImageUrl(customCandidate) || userCanBannerGif) ? customCandidate : null;
  const rawBannerUrl = bannerData?.bannerUrl || safeCustomBanner;
  const bannerUrl = rawBannerUrl ? rawBannerUrl.replace(/"/g, '\\"') : null;
  const themeColor = colorData?.color || vtuber?.themeColor || profile.bannerColor || 'var(--primary)';

  // Partículas cósmicas flotantes: beneficio del Plan Stellar Elite.
  const isStellarProfile = canUseProfileParticles((profile as any)?.plan, profile.role) && (profile as any)?.profileParticles !== 'OFF';
  const cosmicParticles = Array.from({ length: 14 }, (_, i) => ({
    left: `${(i * 7.3 + 4) % 100}%`,
    top: `${(i * 13.7 + 8) % 90}%`,
    size: 2 + (i % 3) * 1.5,
    delay: `${(i % 7) * 0.9}s`,
    duration: `${5 + (i % 5) * 2}s`,
    opacity: 0.3 + (i % 4) * 0.15,
  }));

  // Parse languages
  let languagesList: string[] = [];
  try { if (vtuber?.languages) languagesList = JSON.parse(vtuber.languages); } catch {}

  // Social link configs
  const socialLinks = [
    { url: vtuber?.twitchUrl, label: 'Twitch', icon: <Twitch size={18} color="#9146FF" strokeWidth={2} />, color: '#9146FF', bg: 'rgba(145,65,255,0.15)' },
    { url: vtuber?.youtubeUrl, label: 'YouTube', icon: <Youtube size={18} color="#FF0000" strokeWidth={2} />, color: '#FF0000', bg: 'rgba(255,0,0,0.12)' },
    { url: vtuber?.kickUrl, label: 'Kick', icon: <Kick size={18} color="#53fc18" />, color: '#53fc18', bg: 'rgba(83,252,24,0.12)' },
    { url: vtuber?.tiktokUrl, label: 'TikTok', icon: <Music size={18} color="#00f2ea" strokeWidth={2} />, color: '#00f2ea', bg: 'rgba(0,242,234,0.12)' },
    { url: vtuber?.twitterUrl, label: 'Twitter/X', icon: <Twitter size={18} color="#1DA1F2" strokeWidth={2} />, color: '#1DA1F2', bg: 'rgba(29,161,242,0.12)' },
    { url: vtuber?.discordUrl, label: 'Discord', icon: <Discord size={18} color="#5865F2" strokeWidth={2} />, color: '#5865F2', bg: 'rgba(88,101,242,0.12)' },
    { url: vtuber?.websiteUrl, label: 'Sitio Web', icon: <Globe size={18} color="var(--primary)" strokeWidth={2} />, color: 'var(--primary)', bg: 'rgba(138,43,226,0.1)' },
  ].filter(s => s.url);

  return (
    <>
      {/* ===== BANNER WRAPPER ===== */}
      <div style={{ position: 'relative' }}>
        {/* ===== BANNER SECTION ===== */}
        <div
          onClick={() => { if (rawBannerUrl) setGalleryImage(rawBannerUrl); }}
          title={rawBannerUrl ? 'Ver banner completo' : undefined}
          style={{
            position: 'relative',
            width: '100%',
            height: 'clamp(200px, 30vw, 360px)',
            background: bannerUrl
              ? `url("${bannerUrl}") center/cover`
              : profile.bannerColor
                ? profile.bannerColor
                : 'linear-gradient(135deg, #1a1040, #302b63, #1a1040)',
            overflow: 'hidden',
            cursor: rawBannerUrl ? 'pointer' : 'default',
          }}
        >
          {/* Cosmic particles (STELLAR) */}
          {isStellarProfile && (
            <>
              {cosmicParticles.map((p, i) => (
                <div
                  key={i}
                  style={{
                    position: 'absolute',
                    left: p.left, top: p.top,
                    width: `${p.size}px`, height: `${p.size}px`,
                    borderRadius: '50%',
                    background: i % 3 === 0 ? '#ffd700' : i % 3 === 1 ? '#c084fc' : '#38bdf8',
                    boxShadow: `0 0 ${p.size * 2}px ${i % 3 === 0 ? 'rgba(255,215,0,0.8)' : i % 3 === 1 ? 'rgba(192,132,252,0.8)' : 'rgba(56,189,248,0.8)'}`,
                    opacity: p.opacity,
                    animation: `cosmicFloat ${p.duration} ease-in-out ${p.delay} infinite`,
                    zIndex: 0,
                    pointerEvents: 'none',
                  }}
                />
              ))}
              <style>{`
                @keyframes cosmicFloat {
                  0%, 100% { transform: translateY(0) translateX(0) scale(1); }
                  25% { transform: translateY(-16px) translateX(6px) scale(1.15); }
                  50% { transform: translateY(-6px) translateX(-8px) scale(0.9); }
                  75% { transform: translateY(-20px) translateX(4px) scale(1.05); }
                }
              `}</style>
            </>
          )}

          {/* Decorative rings */}
          <div style={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: 'min(80vw, 500px)', height: 'min(80vw, 500px)',
            borderRadius: '50%',
            border: '1px solid rgba(138,43,226,0.08)',
            pointerEvents: 'none', zIndex: 0,
          }} />
          <div style={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: 'min(60vw, 380px)', height: 'min(60vw, 380px)',
            borderRadius: '50%',
            border: '1px solid rgba(138,43,226,0.06)',
            pointerEvents: 'none', zIndex: 0,
          }} />

          {/* Gradient overlay */}
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(180deg, transparent 30%, rgba(0,0,0,0.3) 70%, var(--background) 100%)',
            zIndex: 1,
          }} />

          {/* Animated glow */}
          <div style={{
            position: 'absolute', top: '10%', left: '50%', transform: 'translateX(-50%)',
            width: '300px', height: '300px', borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(138,43,226,0.12), transparent 70%)',
            pointerEvents: 'none', zIndex: 0,
          }} />

          {/* Verified badge floating */}
          {(vtuber?.isVerified || (profile as any)?.isVerified) && (
            <div style={{
              position: 'absolute', top: '20px', right: '20px', zIndex: 2,
              padding: '6px 14px', borderRadius: '20px',
              background: 'rgba(10, 18, 32, 0.8)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(56, 189, 248, 0.55)',
              fontSize: '0.8rem', fontWeight: 700, color: '#7dd3fc',
              boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
              display: 'flex', alignItems: 'center', gap: '6px',
            }}>
              ✓ Verificado
            </div>
          )}

          {/* Marca de agua Usuario Nuevo (auto-expira a los 7 días) */}
          {isNewUser(profile.createdAt) && (
            <div style={{
              position: 'absolute', bottom: '12px', right: '16px', zIndex: 2,
              padding: '3px 8px', borderRadius: '6px',
              background: 'rgba(0,0,0,0.5)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(0, 229, 255, 0.3)',
              fontSize: '0.68rem', fontWeight: 700, color: '#00e5ff',
              letterSpacing: '0.06em', textTransform: 'uppercase',
              pointerEvents: 'none', userSelect: 'none',
              display: 'inline-flex', alignItems: 'center', gap: '4px',
              boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
            }}>
              <span>✦</span>
              <span>Usuario Nuevo</span>
            </div>
          )}
        </div>

        {/* Avatar — fuera del overflow:hidden para que sobresalga del banner */}
        <div style={{
          position: 'absolute', bottom: '-60px', left: '50%', transform: 'translateX(-50%)',
          zIndex: 3, textAlign: 'center',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          overflow: 'visible',
        }}>
          {/* Note bubble floating above avatar */}
          {profile.note && (() => {
            const pageNoteStyle = getNoteBubbleStyle(profile.noteColor);
            return (
              <div style={{
                marginBottom: '8px',
                padding: '6px 16px',
                borderRadius: '18px',
                background: pageNoteStyle.background,
                backdropFilter: 'blur(12px)',
                border: `1px solid ${pageNoteStyle.borderColor}`,
                boxShadow: pageNoteStyle.boxShadow,
                maxWidth: '230px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: '#ffffff',
                textShadow: '0 1px 3px rgba(0,0,0,0.6)',
                position: 'relative',
              }}>
                {profile.note}
                {/* Tail */}
                <div style={{
                  position: 'absolute',
                  bottom: '-5px', left: '50%',
                  transform: 'translateX(-50%) rotate(45deg)',
                  width: '9px', height: '9px',
                  background: pageNoteStyle.tailBackground,
                  borderRight: `1px solid ${pageNoteStyle.borderColor}`,
                  borderBottom: `1px solid ${pageNoteStyle.borderColor}`,
                  borderRadius: '0 0 2px 0',
                  zIndex: -1,
                }} />
              </div>
            );
          })()}

          {/* Avatar Container with Frame Support */}
          <div style={{
            position: 'relative',
            width: 'clamp(100px, 15vw, 140px)',
            height: 'clamp(100px, 15vw, 140px)',
            margin: '0 auto 16px',
            overflow: 'visible',
          }}>
            {/* FRAME Effect / Image Overlay (if equipped) */}
            {activeFrameUrl ? (
              <div
                style={{
                  position: 'absolute',
                  top: '-18%', left: '-18%',
                  width: '136%', height: '136%',
                  pointerEvents: 'none',
                  zIndex: 4,
                  backgroundImage: `url(${activeFrameUrl})`,
                  backgroundPosition: 'center',
                  backgroundSize: 'contain',
                  backgroundRepeat: 'no-repeat',
                }}
              />
            ) : activeEquippedFrame ? (
              <div style={{
                position: 'absolute',
                inset: '-6px',
                borderRadius: '50%',
                background: activeEquippedFrame,
                boxShadow: `0 0 20px ${activeEquippedFrame.startsWith('#') || activeEquippedFrame.startsWith('rgb') ? activeEquippedFrame : 'rgba(138,43,226,0.6)'}`,
                zIndex: 0,
                animation: (activeEquippedFrame.includes('gradient') || activeEquippedFrame.includes('conic')) ? 'spin 8s linear infinite' : 'none',
              }} />
            ) : null}

            <div
              role={avatarUrl ? 'button' : undefined}
              tabIndex={avatarUrl ? 0 : undefined}
              title={avatarUrl ? 'Ver foto de perfil' : undefined}
              onClick={() => { if (avatarUrl) setGalleryImage(avatarUrl); }}
              onKeyDown={(e) => {
                if (avatarUrl && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  setGalleryImage(avatarUrl);
                }
              }}
              style={{
                position: 'relative',
                zIndex: 1,
                width: '100%', height: '100%',
                borderRadius: '50%',
                background: avatarUrl
                  ? 'transparent'
                  : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                border: '4px solid var(--background)',
                boxShadow: '0 8px 40px rgba(0,0,0,0.4), 0 0 40px rgba(138,43,226,0.15)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 'clamp(2rem, 4vw, 3.5rem)', color: 'white', fontWeight: 'bold',
                overflow: 'hidden',
                cursor: avatarUrl ? 'pointer' : 'default',
                transition: 'transform 0.3s ease, box-shadow 0.3s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'scale(1.05)';
                if (avatarUrl) e.currentTarget.style.boxShadow = '0 12px 48px rgba(138,43,226,0.4), 0 0 0 2px rgba(139,92,246,0.6)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'scale(1)';
                e.currentTarget.style.boxShadow = '0 8px 40px rgba(0,0,0,0.4), 0 0 40px rgba(138,43,226,0.15)';
              }}
            >
              {avatarUrl ? (
                <Image
                  src={avatarUrl}
                  alt={displayName}
                  width={0}
                  height={0}
                  sizes="100vw"
                  unoptimized
                  style={{
                    width: '100%', height: '100%', objectFit: 'cover',
                    display: 'block',
                  }}
                />
              ) : (
                displayName.charAt(0).toUpperCase()
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ===== PROFILE HEADER ===== */}
      <div className="container" style={{ paddingTop: '80px', paddingBottom: '40px' }}>
        <div style={{ maxWidth: '850px', margin: '0 auto 28px', textAlign: 'center' }}>
          {/* Display name with badges */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '10px', flexWrap: 'wrap', marginBottom: '8px',
          }}>
            <h1 style={{
              fontSize: 'clamp(2rem, 4.5vw, 3rem)',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <span>{displayName}</span>
              {!!(vtuber?.isVerified || (profile as any)?.isVerified) && (
                <svg width="24" height="24" viewBox="0 0 24 24" aria-label="Verificado" style={{ flexShrink: 0, filter: 'drop-shadow(0 0 6px rgba(29, 155, 240, 0.6))' }}>
                  <circle cx="12" cy="12" r="10" fill="#1d9bf0"/>
                  <polyline points="8 12 11 15 16 9" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
              {/* Equipped Shop Badge */}
              {badgeData?.icon && (
                <span
                  title={equippedBadge.item.name}
                  style={{
                    fontSize: '1.5rem',
                    filter: 'drop-shadow(0 0 8px rgba(255,215,0,0.5))',
                    cursor: 'default',
                  }}
                >
                  {badgeData.icon}
                </span>
              )}
            </h1>
            {getPrimaryRole(profile.role, profile.displayedRole) !== 'USER' && (
              <RoleBadge
                role={getPrimaryRole(profile.role, profile.displayedRole)}
                size="lg"
              />
            )}
            {vtuber?.isFeatured && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: '4px',
                fontSize: '0.85rem', fontWeight: 700, color: '#ffd700',
                padding: '4px 12px', borderRadius: '20px',
                background: 'rgba(255,215,0,0.1)',
                border: '1px solid rgba(255,215,0,0.3)',
              }}>
                <Star size={14} color="#ffd700" fill="#ffd700" strokeWidth={2.5} />
                DESTACADO
              </span>
            )}
            {vtuber?.isLive && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px',
                padding: '4px 14px', borderRadius: '20px',
                background: 'linear-gradient(135deg, #ff0055, #ff2a6d)',
                boxShadow: '0 0 14px rgba(255,0,85,0.6)',
                fontSize: '0.8rem', fontWeight: 800, color: '#fff',
                letterSpacing: '0.04em',
              }}>
                <span style={{
                  width: '8px', height: '8px', borderRadius: '50%',
                  background: '#fff',
                  animation: 'pulse 1.5s ease-in-out infinite',
                }} />
                EN VIVO AHORA
              </span>
            )}
          </div>

          {/* Handle, Title Tag, Oshi Mark, Content Type & Fan Name in horizontal meta row */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '12px', flexWrap: 'wrap', marginBottom: '14px',
            color: 'var(--text-muted)', fontSize: '1rem',
          }}>
            <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>@{profile.username}</span>

            {titleData?.text && (
              <span style={{
                fontSize: '0.82rem', fontWeight: 800,
                padding: '3px 12px', borderRadius: '20px',
                background: titleData.gradient || 'linear-gradient(90deg, #ffd700, #ff6b35)',
                WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                border: '1px solid rgba(255,255,255,0.15)',
                boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
              }}>
                {titleData.text}
              </span>
            )}

            {vtuber?.oshiMark && <span style={{ fontSize: '1.1rem' }}>{vtuber.oshiMark}</span>}

            {vtuber?.fanName && (
              <span style={{ fontSize: '0.9rem' }}>
                Fans: <strong style={{ color: 'var(--primary)' }}>{vtuber.fanName}</strong>
              </span>
            )}

            {vtuber?.contentType && (
              <span style={{
                padding: '3px 12px', borderRadius: '20px',
                background: 'rgba(138,43,226,0.12)', border: '1px solid rgba(138,43,226,0.25)',
                fontSize: '0.78rem', color: 'var(--primary)', fontWeight: 600,
              }}>
                {vtuber.contentType}
              </span>
            )}
          </div>

          {/* Roles Showcase & Note Trigger in inline flex row */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '10px', flexWrap: 'wrap',
          }}>
            {(() => {
              const allRoles = parseUserRoles(profile.role);
              if (allRoles.length <= 1) return null;
              return allRoles.map((r, idx) => (
                <RoleBadge
                  key={idx}
                  role={r}
                  size="sm"
                  isVerified={(r === 'VTUBER' || r === 'STREAMER') ? !!(vtuber?.isVerified || (profile as any)?.isVerified) : false}
                />
              ));
            })()}

            {isOwnProfile && (
              <button
                onClick={() => setShowNoteModal(true)}
                style={{
                  background: profile.note ? 'rgba(139,92,246,0.08)' : 'rgba(139,92,246,0.06)',
                  border: profile.note ? '1px solid rgba(139,92,246,0.25)' : '1px dashed rgba(139,92,246,0.3)',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '4px 12px',
                  borderRadius: '20px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  transition: 'all 0.2s',
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.background = 'rgba(139,92,246,0.15)';
                  e.currentTarget.style.borderColor = 'rgba(139,92,246,0.5)';
                  e.currentTarget.style.color = 'var(--primary)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = profile.note ? 'rgba(139,92,246,0.08)' : 'rgba(139,92,246,0.06)';
                  e.currentTarget.style.borderColor = profile.note ? 'rgba(139,92,246,0.25)' : 'rgba(139,92,246,0.3)';
                  e.currentTarget.style.color = 'var(--text-muted)';
                }}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
                </svg>
                {profile.note ? 'Editar nota' : 'Agregar nota'}
              </button>
            )}

            {/* Distintivo Usuario Nuevo (expira automáticamente a los 7 días) */}
            {isNewUser(profile.createdAt) && (
              <span
                title="Usuario registrado recientemente en Gremio Estelar"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 12px',
                  borderRadius: '20px',
                  background: 'rgba(0, 229, 255, 0.08)',
                  border: '1px solid rgba(0, 229, 255, 0.28)',
                  color: '#00e5ff',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                }}
              >
                <span>✦</span>
                <span>Usuario Nuevo</span>
              </span>
            )}
          </div>

          {PROFILE_MUSIC_ENABLED && (
            <ProfileMusicPlayer
              musicUrl={profile?.profileMusic}
              displayName={displayName}
              accentColor={themeColor}
            />
          )}
        </div>

        {/* ===== STATS ROW (CLEAN & FRAMELESS) ===== */}
        <div className="profile-stats-grid">
          <button onClick={loadFollowers} style={{
            background: 'none', border: 'none', borderRight: '1px solid rgba(255,255,255,0.08)',
            color: 'var(--text)', cursor: 'pointer',
            textAlign: 'center', padding: '12px 16px', borderRadius: '12px',
            transition: 'all 0.2s ease', position: 'relative',
          }}
            onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
            onMouseOut={e => { e.currentTarget.style.background = 'transparent'; }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, background: 'linear-gradient(135deg, var(--primary), var(--secondary))', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              {profile._count.followers}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px', fontWeight: 600, letterSpacing: '0.02em' }}>Seguidores</div>
          </button>
          <button onClick={loadFollowing} style={{
            background: 'none', border: 'none', borderRight: '1px solid rgba(255,255,255,0.08)',
            color: 'var(--text)', cursor: 'pointer',
            textAlign: 'center', padding: '12px 16px', borderRadius: '12px',
            transition: 'all 0.2s ease',
          }}
            onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
            onMouseOut={e => { e.currentTarget.style.background = 'transparent'; }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, background: 'linear-gradient(135deg, var(--primary), var(--secondary))', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              {profile._count.following}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px', fontWeight: 600, letterSpacing: '0.02em' }}>Siguiendo</div>
          </button>
          <div style={{ textAlign: 'center', padding: '12px 16px', borderRight: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px' }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, background: 'linear-gradient(135deg, var(--primary), var(--secondary))', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              {profile.level || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px', fontWeight: 600, letterSpacing: '0.02em' }}>Nivel</div>
          </div>
          <div style={{ textAlign: 'center', padding: '12px 16px', borderRadius: '12px' }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, background: 'linear-gradient(135deg, var(--primary), var(--secondary))', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              {profile.xp || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px', fontWeight: 600, letterSpacing: '0.02em' }}>XP</div>
          </div>
        </div>

        {/* Advanced stats trigger (NOVA+) */}
        {canSeeStats ? (
          <div style={{ maxWidth: '800px', margin: '0 auto 28px', textAlign: 'center' }}>
            <button
              onClick={loadProfileStats}
              style={{
                padding: '8px 18px', borderRadius: '20px',
                border: '1px solid rgba(192,132,252,0.35)',
                background: 'rgba(147,51,234,0.1)',
                color: '#c084fc', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', gap: '6px',
                transition: 'all 0.2s',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(147,51,234,0.2)'; e.currentTarget.style.borderColor = '#c084fc'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'rgba(147,51,234,0.1)'; e.currentTarget.style.borderColor = 'rgba(192,132,252,0.35)'; }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
              Estadísticas avanzadas
            </button>
          </div>
        ) : (
          <div style={{ maxWidth: '800px', margin: '0 auto 28px', textAlign: 'center' }}>
            <Link href="/premium" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>
              Estadísticas de perfil: Nova Pro o Stellar →
            </Link>
          </div>
        )}

        {/* ===== ACTION BUTTONS ===== */}
        {donateSuccess && (
          <div style={{
            maxWidth: '600px', margin: '0 auto 20px',
            padding: '14px 20px', borderRadius: '12px',
            background: 'rgba(0,230,118,0.1)', border: '1px solid rgba(0,230,118,0.2)',
            color: 'var(--success)', fontSize: '0.95rem', fontWeight: 600,
            textAlign: 'center',
          }}>
            {donateSuccess}
          </div>
        )}

        <div className="profile-actions-row">
          {!isOwnProfile ? (
            <>
              <button
                onClick={handleFollow}
                disabled={followLoading}
                className="btn"
                style={{
                  padding: '14px 36px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: isFollowed
                    ? 'rgba(255,255,255,0.08)'
                    : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                  border: isFollowed ? '1px solid var(--glass-border)' : 'none',
                  color: isFollowed ? 'var(--text-muted)' : '#fff',
                  minWidth: '160px',
                  transition: 'all 0.3s ease',
                }}
                onMouseEnter={(e) => {
                  if (isFollowed) {
                    e.currentTarget.style.background = 'rgba(245,158,11,0.15)';
                    e.currentTarget.style.borderColor = 'rgba(245,158,11,0.3)';
                    e.currentTarget.textContent = 'Dejar de seguir';
                  }
                }}
                onMouseLeave={(e) => {
                  if (isFollowed) {
                    e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                    e.currentTarget.style.borderColor = 'var(--glass-border)';
                    e.currentTarget.textContent = 'Siguiendo';
                  }
                }}
              >
                {followLoading ? '...' : isFollowed ? 'Siguiendo' : (
                    <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> Seguir</>)}
              </button>
              <FriendButton targetUserId={profile.id} size="md" />
              <button
                onClick={() => setShowDonate(true)}
                className="btn"
                style={{
                  padding: '14px 28px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: 'transparent',
                  border: '2px solid rgba(255,215,0,0.4)',
                  color: '#ffd700',
                  transition: 'all 0.3s ease',
                  display: 'flex', alignItems: 'center', gap: '8px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255,215,0,0.1)';
                  e.currentTarget.style.borderColor = '#ffd700';
                  e.currentTarget.style.boxShadow = '0 0 20px rgba(255,215,0,0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.borderColor = 'rgba(255,215,0,0.4)';
                  e.currentTarget.style.boxShadow = 'none';
                }}>
                <Heart size={18} /> Donar
              </button>
              <button
                onClick={() => setShowGiftModal(true)}
                className="btn"
                style={{
                  padding: '14px 28px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, rgba(147, 51, 234, 0.2), rgba(192, 132, 252, 0.2))',
                  border: '2px solid rgba(192, 132, 252, 0.5)',
                  color: '#c084fc',
                  transition: 'all 0.3s ease',
                  display: 'flex', alignItems: 'center', gap: '8px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'linear-gradient(135deg, rgba(147, 51, 234, 0.35), rgba(192, 132, 252, 0.35))';
                  e.currentTarget.style.borderColor = '#c084fc';
                  e.currentTarget.style.boxShadow = '0 0 20px rgba(192, 132, 252, 0.3)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'linear-gradient(135deg, rgba(147, 51, 234, 0.2), rgba(192, 132, 252, 0.2))';
                  e.currentTarget.style.borderColor = 'rgba(192, 132, 252, 0.5)';
                  e.currentTarget.style.boxShadow = 'none';
                }}>
                <Gift size={18} /> Regalar Plan
              </button>
              <button
                onClick={() => setShowSendStardustModal(true)}
                className="btn"
                style={{
                  padding: '14px 28px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.2), rgba(217, 119, 6, 0.2))',
                  border: '2px solid rgba(251, 191, 36, 0.5)',
                  color: '#fbbf24',
                  transition: 'all 0.3s ease',
                  display: 'flex', alignItems: 'center', gap: '8px',
                  boxShadow: '0 0 15px rgba(245, 158, 11, 0.15)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'linear-gradient(135deg, rgba(245, 158, 11, 0.35), rgba(217, 119, 6, 0.35))';
                  e.currentTarget.style.borderColor = '#fbbf24';
                  e.currentTarget.style.boxShadow = '0 0 25px rgba(245, 158, 11, 0.35)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'linear-gradient(135deg, rgba(245, 158, 11, 0.2), rgba(217, 119, 6, 0.2))';
                  e.currentTarget.style.borderColor = 'rgba(251, 191, 36, 0.5)';
                  e.currentTarget.style.boxShadow = '0 0 15px rgba(245, 158, 11, 0.15)';
                }}>
                <Star size={18} color="#fbbf24" fill="#fbbf24" /> Regalar Stardust
              </button>
              <Link
                href={`/chat?user=${profile.id}`}
                className="btn"
                style={{
                  padding: '14px 28px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: 'transparent',
                  border: '2px solid rgba(0,212,255,0.3)',
                  color: 'var(--accent)',
                  transition: 'all 0.3s ease',
                  display: 'flex', alignItems: 'center', gap: '8px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(0,212,255,0.1)';
                  e.currentTarget.style.borderColor = 'var(--accent)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.borderColor = 'rgba(0,212,255,0.3)';
                }}>
                <MessageCircle size={18} /> Mensaje
              </Link>
            </>
          ) : (
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link
                href={editHref}
                className="btn"
                style={{
                  padding: '14px 36px', fontSize: '1rem', fontWeight: 700,
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="M15 5l4 4"/></svg> {editLabel}
              </Link>
              <button
                type="button"
                onClick={() => setShowIDCard(true)}
                className="btn"
                style={{
                  padding: '14px 24px', fontSize: '0.95rem', fontWeight: 800,
                  borderRadius: '14px',
                  background: 'rgba(251,191,36,0.12)',
                  border: '1.5px solid rgba(251,191,36,0.45)',
                  color: '#fde68a',
                  cursor: 'pointer',
                }}
              >
                {canUseCustomIDCard(profile) ? 'Mi ID Card' : 'ID Card 🔒'}
              </button>
            </div>
          )}
        </div>

        {/* ===== MAIN CONTENT GRID ===== */}
        <div className="profile-content-grid">
          {/* ===== LEFT COLUMN ===== */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Note Modal */}
          <NoteModal
            isOpen={showNoteModal}
            currentNote={profile.note || ''}
            currentNoteColor={profile.noteColor}
            onClose={() => setShowNoteModal(false)}
            onSave={async (note: string, durationHours?: number, noteColor?: string) => {
              const data = await apiFetch('/user/note', {
                method: 'PUT',
                body: JSON.stringify({ note: note || null, durationHours, noteColor }),
              });
              setProfile(prev => prev ? { ...prev, note: data.note, noteColor: data.noteColor, noteUpdatedAt: data.noteUpdatedAt } : prev);
              setShowNoteModal(false);
            }}
          />

          {/* Description / Bio */}
            {bio && (
              <div className="glass" style={{
                padding: '24px', borderRadius: '16px',
                borderLeft: `3px solid ${themeColor}`,
              }}>
                <h3 style={{
                    fontSize: '0.85rem', fontWeight: 700, marginBottom: '12px',
                    textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)',
                    display: 'flex', alignItems: 'center', gap: '8px',
                  }}>
                    <BookOpen size={16} /> {vtuber ? 'Descripción' : 'Biografía'}
                  </h3>
                <p style={{
                  fontSize: '0.95rem', lineHeight: 1.8, color: 'var(--text)',
                  whiteSpace: 'pre-wrap',
                }}>
                  {bio}
                </p>
              </div>
            )}

            {/* Lore */}
            {vtuber?.lore && (
              <div className="glass" style={{
                padding: '24px', borderRadius: '16px',
                borderLeft: `3px solid ${themeColor}`,
              }}>
                <button
                  onClick={() => setShowLore(!showLore)}
                  style={{
                    background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer',
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    fontSize: '1rem', fontWeight: 700, padding: 0,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)' }}>
                    <BookOpen size={16} /> Lore / Historia
                  </span>
                  <span style={{
                    fontSize: '0.85rem', color: themeColor, fontWeight: 600,
                    transition: 'transform 0.3s',
                    transform: showLore ? 'rotate(180deg)' : 'rotate(0deg)',
                  }}>
                    ▼
                  </span>
                </button>
                {showLore && (
                  <div style={{
                    marginTop: '16px', paddingTop: '16px',
                    borderTop: '1px solid var(--glass-border)',
                    animation: 'fadeIn 0.3s ease',
                  }}>
                    <p style={{
                      fontSize: '0.95rem', lineHeight: 1.8, color: 'var(--text)',
                      whiteSpace: 'pre-wrap', fontStyle: 'italic',
                    }}>
                      {vtuber.lore}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Social Links */}
            {socialLinks.length > 0 && (
              <div className="glass" style={{ padding: '24px', borderRadius: '16px', borderTop: `3px solid ${themeColor}` }}>
                <h3 style={{
                  fontSize: '0.85rem', fontWeight: 700, marginBottom: '14px',
                  textTransform: 'uppercase', letterSpacing: '0.05em',
                  display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)',
                }}>
                  <Link2 size={16} /> Redes Sociales
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {socialLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'flex', alignItems: 'center', gap: '12px',
                        padding: '12px 16px', borderRadius: '12px',
                        background: link.bg, color: link.color,
                        textDecoration: 'none', fontWeight: 600, fontSize: '0.9rem',
                        transition: 'all 0.2s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateX(4px)';
                        e.currentTarget.style.filter = 'brightness(1.2)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'translateX(0)';
                        e.currentTarget.style.filter = 'brightness(1)';
                      }}
                    >
                      <span style={{ display: 'flex' }}>{link.icon}</span>
                      <span>{link.label}</span>
                      <span style={{ marginLeft: 'auto', fontSize: '0.75rem', opacity: 0.6 }}>
                        <ExternalLink size={12} />
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Stream Info */}
            {(vtuber?.streamSchedule || languagesList.length > 0) && (
              <div className="glass" style={{ padding: '24px', borderRadius: '16px', borderLeft: `3px solid ${themeColor}` }}>                  <h3 style={{
                    fontSize: '0.85rem', fontWeight: 700, marginBottom: '14px',
                    textTransform: 'uppercase', letterSpacing: '0.05em',
                    display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)',
                  }}>
                    <Calendar size={16} /> Stream
                  </h3>
                {vtuber?.streamSchedule && (
                  <div style={{ marginBottom: languagesList.length > 0 ? '14px' : 0 }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '4px', fontWeight: 600 }}>
                      HORARIO
                    </div>
                    <p style={{ fontSize: '0.9rem', color: 'var(--text)' }}>
                      {vtuber.streamSchedule}
                    </p>
                  </div>
                )}
                {languagesList.length > 0 && (
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>
                      IDIOMAS
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {languagesList.map((lang) => (
                        <span key={lang} style={{
                          padding: '4px 12px', borderRadius: '20px',
                          background: 'rgba(0,212,255,0.1)',
                          border: '1px solid rgba(0,212,255,0.2)',
                          fontSize: '0.8rem', color: 'var(--accent)', fontWeight: 500,
                        }}>
                          {lang}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* Companion Pet (relocated cleanly into left column) */}
            {profile.profilePet && (
              <div className="glass" style={{ padding: '16px', borderRadius: '16px', borderLeft: `3px solid ${themeColor}` }}>
                <PetWidget
                  frameless
                  petOwnerId={profile.id}
                  petOwnerUsername={profile.username}
                  petData={{
                    profilePet: profile.profilePet,
                    petName: profile.petName,
                    petImage2: profile.petImage2,
                    petLevel: profile.petLevel,
                    petExp: profile.petExp,
                    petHunger: profile.petHunger,
                    lastFedAt: profile.lastFedAt,
                  }}
                  onPetUpdated={(updatedPet) => {
                    setProfile((prev) => prev ? { ...prev, ...updatedPet } : null);
                  }}
                />
              </div>
            )}
          </div>

          {/* ===== RIGHT COLUMN — TABS (POSTS / GALLERY) ===== */}
          <div style={{ borderLeft: `3px solid ${themeColor}`, paddingLeft: '16px', minWidth: 0 }}>

            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              marginBottom: '18px', gap: '12px', flexWrap: 'wrap',
            }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px',
                  borderRadius: '14px',
                  background: 'rgba(15, 16, 28, 0.72)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                {([
                  { id: 'posts' as const, label: 'Publicaciones', count: posts.length },
                  { id: 'gallery' as const, label: 'Galería', count: mediaPosts.length },
                ]).map((tab) => {
                  const active = activeContentTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveContentTab(tab.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '7px',
                        padding: '8px 14px',
                        borderRadius: '10px',
                        border: active ? `1px solid ${themeColor}` : '1px solid transparent',
                        background: active ? `color-mix(in srgb, ${themeColor} 22%, rgba(255,255,255,0.03))` : 'transparent',
                        color: active ? '#fff' : 'var(--text-muted)',
                        fontSize: '0.86rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      {tab.id === 'gallery' && <IconImage size={15} />}
                      <span>{tab.label}</span>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          padding: '1px 7px',
                          borderRadius: '999px',
                          background: active ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)',
                          color: active ? '#fff' : 'var(--text-muted)',
                        }}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <Link href={`/feed?user=${profile.id}`} style={{
                fontSize: '0.84rem', color: themeColor, fontWeight: 600, whiteSpace: 'nowrap',
              }}>
                Ver todas →
              </Link>
            </div>

            {activeContentTab === 'gallery' ? (
              <ProfileGalleryGrid
                posts={mediaPosts}
                loading={mediaPostsLoading}
                themeColor={themeColor}
                emptyText={
                  isOwnProfile
                    ? 'Aún no has subido imágenes o videos en tus publicaciones.'
                    : `${displayName} aún no tiene elementos en su galería.`
                }
                onSelectImage={(url, idx) => {
                  setGalleryLightboxIndex(idx);
                  setGalleryImage(url);
                }}
              />
            ) : postsLoading ? (
              <div className="glass" style={{
                padding: '40px', textAlign: 'center', borderRadius: '16px',
                display: 'flex', justifyContent: 'center',
              }}>
                <span style={{
                  width: '20px', height: '20px',
                  border: '2px solid rgba(255,255,255,0.1)',
                  borderTopColor: 'var(--primary)',
                  borderRadius: '50%',
                  animation: 'spin 0.8s linear infinite',
                }} />
              </div>
            ) : posts.length === 0 ? (
              <div className="glass" style={{
                padding: '40px', textAlign: 'center', borderRadius: '16px',
              }}>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                  {isOwnProfile
                    ? 'No has publicado nada aún. ¡Comparte algo con la comunidad!'
                    : `${displayName} aún no ha publicado nada.`}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {posts.map((post, idx) => (
                  <div
                    key={post.id}
                    className="glass"
                    style={{
                      borderRadius: '16px', padding: '20px',
                      transition: 'all 0.3s ease',
                      animation: `fadeInUp 0.5s ease ${idx * 0.08}s forwards`,
                      opacity: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 12px 40px rgba(0,0,0,0.3)';
                      e.currentTarget.style.borderColor = 'rgba(138,43,226,0.2)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'translateY(0)';
                      e.currentTarget.style.boxShadow = '0 8px 32px 0 rgba(0, 0, 0, 0.37)';
                      e.currentTarget.style.borderColor = 'var(--glass-border)';
                    }}
                  >
                    {/* Post header */}
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '10px',
                      marginBottom: '10px',
                    }}>
                      <div style={{
                        width: '30px', height: '30px', borderRadius: '50%',
                        background: avatarUrl
                          ? `url(${avatarUrl}) center/cover`
                          : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: 'white', fontWeight: 'bold', fontSize: '0.7rem',
                        overflow: 'hidden', flexShrink: 0,
                      }}>
                        {!avatarUrl && displayName.charAt(0).toUpperCase()}
                      </div>
                      <div style={{ fontSize: '0.85rem' }}>
                        <span style={{ fontWeight: 600 }}>{displayName}</span>
                        <span style={{ color: 'var(--text-muted)', marginLeft: '6px' }}>
                          · {formatTimeAgo(post.createdAt)}
                        </span>
                      </div>
                    </div>

                    {/* Content */}
                    {post.content && post.content !== '(imagen)' && post.content !== '[imagen]' && post.content.trim() !== '' && (
                      <p style={{
                        fontSize: '0.9rem', lineHeight: 1.6,
                        whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                        marginBottom: post.mediaUrl ? '10px' : 0,
                      }}>
                        {post.content.length > 280
                          ? post.content.slice(0, 280) + '...'
                          : post.content}
                      </p>
                    )}

                    {/* Media */}
                    {post.mediaUrl && (
                      <div
                        onClick={() => {
                          setGalleryLightboxIndex(null);
                          setGalleryImage(post.mediaUrl!);
                        }}
                        style={{ borderRadius: '10px', overflow: 'hidden', marginBottom: '10px', background: 'rgba(0,0,0,0.3)', cursor: 'pointer' }}
                      >
                        <Image src={post.mediaUrl} alt="" width={0} height={0} sizes="100vw" unoptimized style={{ width: '100%', maxHeight: '550px', objectFit: 'contain', display: 'block' }} />
                      </div>
                    )}

                    {/* Hashtags */}
                    {post.hashtags.length > 0 && (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                        {post.hashtags.map((tag) => (
                          <Link key={tag} href={`/feed?tag=${tag}`} style={{
                            fontSize: '0.78rem', color: 'var(--primary)', textDecoration: 'none', fontWeight: 500,
                          }}>
                            #{tag}
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Stats */}
                    <div style={{
                      display: 'flex', gap: '16px', borderTop: '1px solid var(--glass-border)',
                      paddingTop: '10px', fontSize: '0.8rem', color: 'var(--text-muted)',
                    }}>
                      <span>Likes {post._count.likes}</span>
                      <span>Comments {post._count.comments}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Marca de agua al pie del perfil para usuarios nuevos (expira automáticamente) */}
      {isNewUser(profile.createdAt) && (
        <div style={{
          textAlign: 'center',
          padding: '24px 16px 40px',
          userSelect: 'none',
          pointerEvents: 'none',
        }}>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.7rem',
            fontWeight: 600,
            color: 'rgba(0, 229, 255, 0.45)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            padding: '4px 14px',
            borderRadius: '12px',
            background: 'rgba(0, 229, 255, 0.03)',
            border: '1px solid rgba(0, 229, 255, 0.08)',
          }}>
            <span>✦</span>
            <span>Usuario Nuevo · Recién llegado al Gremio</span>
          </span>
        </div>
      )}

      {/* ===== ADVANCED STATS MODAL (NOVA+) ===== */}
      {mounted && showStatsModal && createPortal(
        <div
          onClick={() => setShowStatsModal(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '24px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: '520px',
              background: '#181828', border: '1px solid rgba(192,132,252,0.25)',
              borderRadius: '20px', padding: '26px',
              boxShadow: '0 24px 80px rgba(0,0,0,0.6)',
              animation: 'scaleIn 0.25s ease',
              maxHeight: '85vh', overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                Estadísticas de {displayName}
              </h3>
              <button
                onClick={() => setShowStatsModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.3rem', cursor: 'pointer', padding: '4px' }}
              >
                ✕
              </button>
            </div>

            {statsLoading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
                <span style={{ width: '26px', height: '26px', border: '3px solid rgba(255,255,255,0.08)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              </div>
            ) : !statsData ? (
              <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '30px', fontSize: '0.9rem' }}>
                No se pudieron cargar las estadísticas.
              </p>
            ) : (
              <>
                {/* Views section */}
                <div style={{ marginBottom: '22px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    👁️ Visualizaciones de perfil
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                    {[
                      { label: 'Hoy', value: statsData.views.today },
                      { label: '7 días', value: statsData.views.last7Days },
                      { label: 'Total', value: statsData.views.total },
                      { label: 'Visitantes únicos', value: statsData.views.uniqueViewers },
                    ].map(stat => (
                      <div key={stat.label} style={{ padding: '12px 8px', borderRadius: '12px', background: 'rgba(147,51,234,0.08)', border: '1px solid rgba(147,51,234,0.15)', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#c084fc' }}>{stat.value}</div>
                        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>{stat.label}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Content section */}
                <div style={{ marginBottom: '22px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    📝 Contenido
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    {[
                      { label: 'Publicaciones', value: statsData.content.posts },
                      { label: 'Comentarios', value: statsData.content.comments },
                      { label: 'Likes recibidos', value: statsData.content.likesReceived },
                    ].map(stat => (
                      <div key={stat.label} style={{ padding: '12px 8px', borderRadius: '12px', background: 'rgba(56,189,248,0.06)', border: '1px solid rgba(56,189,248,0.12)', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#38bdf8' }}>{stat.value}</div>
                        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>{stat.label}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Social section */}
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    🤝 Social
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                    {[
                      { label: 'Seguidores', value: statsData.social.followers },
                      { label: 'Siguiendo', value: statsData.social.following },
                    ].map(stat => (
                      <div key={stat.label} style={{ padding: '12px 8px', borderRadius: '12px', background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.12)', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fbbf24' }}>{stat.value}</div>
                        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>{stat.label}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '20px', textAlign: 'center' }}>
                  ✨ Beneficio de los Planes Nova Pro y Stellar Elite
                </p>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* ===== GALLERY LIGHTBOX ===== */}
      {mounted && galleryImage && (
        <MediaLightbox
          src={galleryImage}
          alt="Galería"
          items={galleryLightboxIndex !== null ? mediaPosts.map((p) => p.mediaUrl!).filter(Boolean) : undefined}
          initialIndex={galleryLightboxIndex ?? 0}
          onClose={() => {
            setGalleryImage(null);
            setGalleryLightboxIndex(null);
          }}
        />
      )}

      {/* ===== DONATE MODAL ===== */}
      {mounted && showDonate && createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 10000,
        }}
          onClick={() => setShowDonate(false)}>
          <div className="glass" style={{
            padding: '30px', width: '90%', maxWidth: '400px',
            borderRadius: '20px',
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: '1.3rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Heart size={24} color="#ffd700" /> Donar a {displayName}
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '24px' }}>
              Apoya a tu VTuber favorito con una donación
            </p>

            {/* Amount presets */}
            <div className="form-group">
              <label className="form-label">Monto (USD)</label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                {[1, 3, 5, 10, 20].map(a => (
                  <button key={a} onClick={() => setDonateAmount(a)}
                    style={{
                      padding: '10px 20px', borderRadius: '10px',
                      border: donateAmount === a ? '2px solid var(--primary)' : '1px solid var(--glass-border)',
                      background: donateAmount === a ? 'rgba(138,43,226,0.2)' : 'rgba(255,255,255,0.05)',
                      color: 'var(--text)', cursor: 'pointer', fontWeight: 700,
                      transition: 'all 0.2s', fontSize: '0.95rem',
                    }}>
                    ${a}
                  </button>
                ))}
              </div>
              <input type="number" className="input"
                value={donateAmount}
                onChange={e => setDonateAmount(Math.max(1, Number(e.target.value)))}
                min={1} max={1000}
                style={{ width: '100%' }} />
            </div>

            {/* Message */}
            <div className="form-group">
              <label className="form-label">Mensaje (opcional)</label>
              <textarea className="input"
                value={donateMessage}
                onChange={e => setDonateMessage(e.target.value)}
                placeholder="Escribe un mensaje..."
                style={{ minHeight: '80px', resize: 'vertical' }} />
            </div>

            {/* Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '24px' }}>
              <button onClick={handleDonate} className="btn" style={{
                width: '100%', padding: '12px', background: 'linear-gradient(135deg, #0070ba, #1546a0)',
                color: '#fff', fontWeight: 800, borderRadius: '12px', border: 'none',
              }} disabled={donateLoading}>
                {donateLoading ? 'Procesando PayPal...' : `🅿️ Donar $${donateAmount} con PayPal`}
              </button>

              <div style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-muted)', margin: '4px 0' }}>o también</div>

              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <KofiWidget kofiId={(profile?.vtuberProfile as any)?.kofiUrl || profile?.vtuberProfile?.websiteUrl || profile?.username} label={`Ko-fi de ${displayName} ☕`} />
              </div>

              <button onClick={() => setShowDonate(false)} className="btn" style={{
                width: '100%', marginTop: '6px', padding: '8px', background: 'transparent',
                border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)', fontSize: '0.82rem',
              }}>
                Cancelar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ===== FOLLOWERS MODAL ===== */}
      {mounted && showFollowers && createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 10000,
        }}
          onClick={() => setShowFollowers(false)}>
          <div className="glass" style={{
            padding: '24px', width: '90%', maxWidth: '420px',
            maxHeight: '60vh', overflow: 'auto', borderRadius: '20px',
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={20} /> Seguidores <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 400 }}>({profile._count.followers})</span>
            </h3>
            {followers.length === 0
              ? <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '20px' }}>Sin seguidores aún.</p>
              : followers.map(f => (
                <Link key={f.id} href={`/profile/${f.id}`} style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '10px 12px', borderRadius: '12px',
                  color: 'var(--text)', textDecoration: 'none',
                  transition: 'background 0.2s',
                }}
                  onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                  onClick={() => setShowFollowers(false)}>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%',
                    background: (f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl) ? `url(${f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl}) center/cover` : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontWeight: 'bold', fontSize: '1.1rem',
                    overflow: 'hidden',
                  }}>
                    {!(f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl) && (f.displayName || f.vtuberProfile?.displayName || (f as any).streamerProfile?.displayName || f.username).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      {f.displayName || f.vtuberProfile?.displayName || (f as any).streamerProfile?.displayName || f.username}
                      {!!(f.vtuberProfile?.isVerified || (f as any).streamerProfile?.isVerified || (f as any).isVerified) && (
                        <svg width="14" height="14" viewBox="0 0 24 24" aria-label="Verificado">
                          <circle cx="12" cy="12" r="10" fill="#1d9bf0"/>
                          <polyline points="8 12 11 15 16 9" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      )}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>@{f.username}</div>
                  </div>
                </Link>
              ))}
            <button onClick={() => setShowFollowers(false)} className="btn" style={{
              width: '100%', marginTop: '16px', padding: '10px',
              background: 'rgba(255,255,255,0.05)', color: 'var(--text)',
              border: '1px solid var(--glass-border)',
            }}>
              Cerrar
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* ===== FOLLOWING MODAL ===== */}
      {mounted && showFollowing && createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 10000,
        }}
          onClick={() => setShowFollowing(false)}>
          <div className="glass" style={{
            padding: '24px', width: '90%', maxWidth: '420px',
            maxHeight: '60vh', overflow: 'auto', borderRadius: '20px',
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={20} /> Siguiendo <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 400 }}>({profile._count.following})</span>
            </h3>
            {following.length === 0
              ? <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '20px' }}>No sigue a nadie aún.</p>
              : following.map(f => (
                <Link key={f.id} href={`/profile/${f.id}`} style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '10px 12px', borderRadius: '12px',
                  color: 'var(--text)', textDecoration: 'none',
                  transition: 'background 0.2s',
                }}
                  onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                  onClick={() => setShowFollowing(false)}>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%',
                    background: (f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl) ? `url(${f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl}) center/cover` : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontWeight: 'bold', fontSize: '1.1rem',
                    overflow: 'hidden',
                  }}>
                    {!(f.avatarUrl || f.vtuberProfile?.avatarUrl || (f as any).streamerProfile?.avatarUrl) && (f.displayName || f.vtuberProfile?.displayName || (f as any).streamerProfile?.displayName || f.username).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{f.displayName || f.vtuberProfile?.displayName || (f as any).streamerProfile?.displayName || f.username}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>@{f.username}</div>
                  </div>
                </Link>
              ))}
            <button onClick={() => setShowFollowing(false)} className="btn" style={{
              width: '100%', marginTop: '16px', padding: '10px',
              background: 'rgba(255,255,255,0.05)', color: 'var(--text)',
              border: '1px solid var(--glass-border)',
            }}>
              Cerrar
            </button>
          </div>
        </div>,
        document.body
      )}
      {/* MODAL REGALAR PLAN */}
      <GiftPlanModal
        isOpen={showGiftModal}
        onClose={() => setShowGiftModal(false)}
        recipientId={profile?.id}
        recipientName={displayName}
      />

      {/* MODAL REGALAR STARDUST */}
      <SendStardustModal
        isOpen={showSendStardustModal}
        onClose={() => setShowSendStardustModal(false)}
        recipient={
          profile
            ? {
                id: profile.id,
                username: profile.username,
                displayName: displayName,
                avatarUrl: avatarUrl,
              }
            : null
        }
      />

      {isOwnProfile && <MemberIDCardModal isOpen={showIDCard} onClose={() => setShowIDCard(false)} user={profile} />}
    </>
  );
}

export default function ProfilePage() {
  return (
    <ErrorBoundary>
      <ClientOnly fallback={<div className="container" style={{ padding: '40px', textAlign: 'center' }}>Cargando perfil...</div>}>
        <ProfileContent />
      </ClientOnly>
    </ErrorBoundary>
  );
}
