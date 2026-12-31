'use client';

import { useEffect, useState, useRef } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch, clearApiCache } from '@/lib/api';
import { connectSocket } from '@/lib/socket-client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { Socket } from 'socket.io-client';
import PostCard from '@/components/posts/PostCard';
import CreatePost from '@/components/posts/CreatePost';
import SkeletonPostCard from '@/components/posts/SkeletonPostCard';
import UserAvatar from '@/components/ui/UserAvatar';
import StardustProgressBar from '@/components/ui/StardustProgressBar';
import PlanBadge from '@/components/ui/PlanBadge';
import { hasAnyRole } from '@gremio-estelar/shared';
import { usePosts } from '@/lib/hooks/usePosts';
import { Kick } from '@/components/ui/Icons';
import type { GuildItem, TrendingHashtag, LiveVTuberProfile, LiveStreamerProfile, FollowingUser, EventItem } from '@gremio-estelar/shared';

// Twitch helper
function extractTwitchChannel(url: string | null): string | null {
  if (!url) return null;
  const match = url.match(/(?:twitch\.tv\/)([a-zA-Z0-9_]+)/);
  return match ? match[1].toLowerCase() : null;
}

const NavIcons = {
  feed: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v4H4z"/><path d="M4 12h16v8H4z"/></svg>,
  events: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
  guilds: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  vtubers: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
  chat: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
  shop: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>,
  leaderboard: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>,
  notifications: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>,
  dashboard: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>,
};

function HomeContent() {
  const { user, isLoading } = useAuth();

  // Left sidebar data
  const [myGuilds, setMyGuilds] = useState<GuildItem[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  const searchParams = useSearchParams();
  const tagFromUrl = searchParams?.get('tag') || null;

  // Center - Feed
  const {
    posts, setPosts, loading, error, hasMore, loadingMore,
    feedMode, setFeedMode, switchFeedMode, filterTag, setFilterTag, setPage, loadMore, handleLike,
  } = usePosts({ user, initialTag: tagFromUrl });

  const prevUrlTagRef = useRef<string | null>(tagFromUrl);
  useEffect(() => {
    const currentTag = searchParams?.get('tag') || null;
    if (currentTag !== prevUrlTagRef.current) {
      prevUrlTagRef.current = currentTag;
      setFilterTag(currentTag);
    }
  }, [searchParams, setFilterTag]);

  const [newPostsQueue, setNewPostsQueue] = useState<any[]>([]);
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>({});

  // Right sidebar data
  const [trendingHashtags, setTrendingHashtags] = useState<TrendingHashtag[]>([]);
  const [liveVtubers, setLiveVtubers] = useState<LiveVTuberProfile[]>([]);
  const [liveStreamers, setLiveStreamers] = useState<LiveStreamerProfile[]>([]);
  const [followingUsers, setFollowingUsers] = useState<FollowingUser[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<EventItem[]>([]);
  const [newestUsers, setNewestUsers] = useState<any[]>([]);
  const [onlineFriendIds, setOnlineFriendIds] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());

  // Sentinel ref for infinite scroll
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || loadingMore || loading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: '300px' }
    );

    const el = sentinelRef.current;
    if (el) observer.observe(el);
    return () => {
      if (el) observer.unobserve(el);
      observer.disconnect();
    };
  }, [hasMore, loadingMore, loading, loadMore]);

  // Tick every 60s for real-time countdown
  useEffect(() => {
    const interval = setInterval(() => { setNow(Date.now()); }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Fetch sidebar data + poll live VTubers
  useEffect(() => {
    if (!user) return;

    const fetchSidebarData = async () => {
      // Parallelize sidebar queries simultaneously
      const [guildsRes, tagsRes, notifsRes, liveRes, liveStreamersRes, followingRes, eventsRes, newestRes] = await Promise.allSettled([
        apiFetch('/guilds', {}),
        apiFetch('/posts/hashtags/trending?limit=8', {}),
        apiFetch('/notifications/unread-count', {}),
        apiFetch('/vtubers/live', {}),
        apiFetch('/streamers/live', {}),
        apiFetch(`/social/mutuals/${user.id}`, {}),
        apiFetch('/events?status=UPCOMING&limit=5', {}),
        apiFetch('/users/newest?limit=6', {}),
      ]);

      if (guildsRes.status === 'fulfilled' && Array.isArray(guildsRes.value)) {
        setMyGuilds(guildsRes.value.filter((g: GuildItem) => g.isMember));
      }
      if (tagsRes.status === 'fulfilled' && Array.isArray(tagsRes.value)) {
        setTrendingHashtags(tagsRes.value);
      }
      if (notifsRes.status === 'fulfilled' && notifsRes.value) {
        setUnreadNotifs(notifsRes.value.count || 0);
      }
      if (liveRes.status === 'fulfilled' && Array.isArray(liveRes.value)) {
        setLiveVtubers(liveRes.value.slice(0, 5));
      }
      if (liveStreamersRes.status === 'fulfilled' && Array.isArray(liveStreamersRes.value)) {
        setLiveStreamers(liveStreamersRes.value.slice(0, 5));
      }
      if (followingRes.status === 'fulfilled' && Array.isArray(followingRes.value)) {
        setFollowingUsers(followingRes.value.slice(0, 8));
      }
      if (eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value)) {
        setUpcomingEvents(eventsRes.value.slice(0, 4));
      }
      if (newestRes.status === 'fulfilled' && Array.isArray(newestRes.value)) {
        setNewestUsers(newestRes.value.slice(0, 6));
      }
    };

    fetchSidebarData();

    // Poll live VTubers & Streamers every 3 min only while tab is visible (backend caches for 60s)
    const livePollInterval = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const [vtubersData, streamersData] = await Promise.allSettled([
          apiFetch('/vtubers/live', {}),
          apiFetch('/streamers/live', {}),
        ]);
        if (vtubersData.status === 'fulfilled' && Array.isArray(vtubersData.value)) {
          setLiveVtubers(vtubersData.value.slice(0, 5));
        }
        if (streamersData.status === 'fulfilled' && Array.isArray(streamersData.value)) {
          setLiveStreamers(streamersData.value.slice(0, 5));
        }
      } catch {}
    }, 180000);

    return () => {
      clearInterval(livePollInterval);
    };
  }, [user]);

  // Connect to socket for real-time friend presence
  useEffect(() => {
    if (!user) return;

    let sock: Socket;
    // Handlers con nombre: `off(event)` sin handler borraría los listeners de
    // otros componentes (ej. la página /chat) del socket singleton compartido.
    const handleOnlineList = (data: { onlineIds: string[] }) => {
      setOnlineFriendIds(new Set(data.onlineIds));
    };

    // User came online
    const handleOnline = (data: { userId: string }) => {
      setOnlineFriendIds(prev => {
        const next = new Set(prev);
        next.add(data.userId);
        return next;
      });
    };

    // Real-time notification count increment
    const handleNotifNew = () => {
      setUnreadNotifs(prev => prev + 1);
    };

    const handleNotifsRead = async (event: Event) => {
      const detail = (event as CustomEvent<{ all?: boolean; delta?: number; sync?: boolean }>).detail;
      if (detail?.all === true) {
        setUnreadNotifs(0);
      } else if (typeof detail?.delta === 'number') {
        const delta = detail.delta;
        setUnreadNotifs(prev => Math.max(0, prev + delta));
      } else {
        try {
          const data = await apiFetch('/notifications/unread-count', {});
          if (typeof data?.count === 'number') setUnreadNotifs(data.count);
        } catch {}
      }
    };

    window.addEventListener('notifications-read', handleNotifsRead);

    // Real-time new post broadcast
    const handlePostNew = (data: { id: string; authorId: string; post: any }) => {
      if (!data || !data.post) return;
      if (data.authorId !== user.id) {
        setNewPostsQueue(prev => {
          if (prev.some(p => p.id === data.id)) return prev;
          return [data.post, ...prev];
        });
      }
    };

    // User went offline
    const handleOffline = (data: { userId: string }) => {
      setOnlineFriendIds(prev => {
        const next = new Set(prev);
        next.delete(data.userId);
        return next;
      });
    };

    try {
      sock = connectSocket();

      // Receive full list of currently online users
      sock.on('user:online-list', handleOnlineList);
      sock.on('user:online', handleOnline);
      sock.on('notification:new', handleNotifNew);
      sock.on('user:offline', handleOffline);
      sock.on('post:new', handlePostNew);
    } catch (err) {
      console.warn('[Socket] Could not connect for presence:', err);
    }

    return () => {
      window.removeEventListener('notifications-read', handleNotifsRead);
      if (sock) {
        sock.off('user:online-list', handleOnlineList);
        sock.off('user:online', handleOnline);
        sock.off('notification:new', handleNotifNew);
        sock.off('user:offline', handleOffline);
        sock.off('post:new', handlePostNew);
      }
    };
  }, [user]);

  const handleFollowCreator = async (creatorId: string) => {
    try {
      await apiFetch(`/social/follow/${creatorId}`, { method: 'POST' });
      setFollowingMap(prev => ({ ...prev, [creatorId]: true }));
      // Reload feed to show followed creator posts
      setPage(1);
    } catch (err) {
      console.warn('Failed to follow creator:', err);
    }
  };

  const handlePostCreated = (post: any) => {
    setPosts(prev => [post, ...prev]);
    if (typeof post?.content === 'string' && post.content.includes('#')) {
      clearApiCache();
      apiFetch('/posts/hashtags/trending?limit=8', {})
        .then((tags) => {
          if (Array.isArray(tags)) setTrendingHashtags(tags);
        })
        .catch(() => {});
    }
  };

  if (isLoading) {
    return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', color: 'var(--text-muted)', flexDirection: 'column', gap: '16px' }}>
      <span style={{ width: '32px', height: '32px', border: '3px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <p>Cargando...</p>
    </div>;
  }

  if (!user) return null;

  const displayName = user.displayName || user.vtuberProfile?.displayName || user.username;
  const avatarUrl = user.avatarUrl || user.vtuberProfile?.avatarUrl || '';

  // ==========================================================================
  // LEFT SIDEBAR
  // ==========================================================================
  const sidebarLinks = [
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>, label: 'Noticias & Novedades', href: '/news', color: '#c084fc' },
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="#38bdf8" stroke="#38bdf8" strokeWidth="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>, label: 'Pase Estelar', href: '/pass', color: '#38bdf8' },
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>, label: 'Planes Premium', href: '/premium', color: '#fbbf24' },
    { icon: NavIcons.events, label: 'Eventos', href: '/events' },
    { icon: NavIcons.guilds, label: 'Gremios', href: '/guilds' },
    { icon: NavIcons.vtubers, label: 'VTubers', href: '/vtubers' },
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><polyline points="6 1 3 4"/><polyline points="10 1 7 4"/><polyline points="14 1 11 4"/><polyline points="18 1 15 4"/></svg>, label: 'Streamers', href: '/streamers', color: '#22d3ee' },
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="#a78bfa"/><circle cx="17.5" cy="10.5" r=".5" fill="#a78bfa"/><circle cx="8.5" cy="7.5" r=".5" fill="#a78bfa"/><circle cx="6.5" cy="12.5" r=".5" fill="#a78bfa"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.92 0 1.5-.72 1.5-1.5 0-.4-.15-.78-.42-1.07-.27-.29-.43-.68-.43-1.08 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.97-4.48-9-10-9z"/></svg>, label: 'Comisiones', href: '/artists', color: '#a78bfa' },
    { icon: NavIcons.chat, label: 'Chat', href: '/chat' },
    { icon: NavIcons.shop, label: 'Observatorio Estelar', href: '/shop', color: 'var(--warm)' },
    { icon: NavIcons.leaderboard, label: 'Ranking', href: '/leaderboard' },
    { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>, label: 'Postulaciones', href: '/postulaciones', color: '#f59e0b' },
    { icon: NavIcons.dashboard, label: 'Dashboard', href: '/dashboard' },
  ];

  // ==========================================================================
  // RIGHT SIDEBAR
  // ==========================================================================
  const RightSidebar = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '16px' }}>
      {/* Welcome card */}
      <div className="glass" style={{ padding: '16px', textAlign: 'center' }}>
        <Link href={`/profile/${user.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
            <UserAvatar
              src={avatarUrl}
              alt={displayName}
              user={user}
              size={56}
              style={{ margin: '0 auto' }}
            />
          </div>
          <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{displayName}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>@{user.username}</div>
        </Link>
        {(hasAnyRole(user.role, ['VTUBER', 'MAID']) || hasAnyRole(user.role, ['STREAMER'])) && (
          <Link href={hasAnyRole(user.role, ['VTUBER', 'MAID']) ? "/vtuber-profile" : "/streamer-profile"} className="btn" style={{ marginTop: '10px', padding: '6px 14px', fontSize: '0.78rem', width: '100%' }}>
            {hasAnyRole(user.role, ['VTUBER', 'MAID']) ? 'Editar Perfil VTuber' : 'Editar Perfil Streamer'}
          </Link>
        )}
        <Link href={`/profile/${user.id}`} className="btn btn--outline" style={{ marginTop: '6px', padding: '6px 14px', fontSize: '0.78rem', width: '100%' }}>
          Ver Perfil
        </Link>
      </div>

      {/* Live VTubers & Streamers */}
      {(liveVtubers.length > 0 || liveStreamers.length > 0) && (
        <div className="glass" style={{ padding: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <h4 style={{ fontSize: '0.85rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--primary)', animation: 'pulse 1.5s ease-in-out infinite' }} />
              En Vivo
            </h4>
            <Link href={liveStreamers.length > 0 && liveVtubers.length === 0 ? '/streamers' : '/vtubers'} style={{ fontSize: '0.7rem', color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
              Ver todos
            </Link>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {liveVtubers.map(v => (
              <Link key={v.id} href={`/profile/${v.userId}`} style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '6px 8px', borderRadius: '8px', textDecoration: 'none', color: 'inherit',
                fontSize: '0.82rem', transition: 'background 0.15s',
              }}
                onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                <UserAvatar
                  src={v.avatarUrl}
                  alt={v.displayName}
                  userId={v.userId}
                  isLive={true}
                  size={28}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {v.displayName}
                    {v.isVerified && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="#8B5CF6" stroke="none" aria-label="Verificado">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                      </svg>
                    )}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--primary)', fontWeight: 600 }}>EN VIVO</div>
                </div>
                <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                  {(v.twitchUrl || v.youtubeUrl) && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                      )}
                </span>
              </Link>
            ))}
            {/* Separador sutil si hay ambos tipos */}
            {liveVtubers.length > 0 && liveStreamers.length > 0 && (
              <div style={{ margin: '4px 0 2px', height: '1px', background: 'rgba(255,255,255,0.06)' }} />
            )}
            {liveStreamers.map(v => (
              <Link key={v.id} href={`/profile/${v.userId}`} style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '6px 8px', borderRadius: '8px', textDecoration: 'none', color: 'inherit',
                fontSize: '0.82rem', transition: 'background 0.15s',
              }}
                onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                <UserAvatar
                  src={v.avatarUrl}
                  alt={v.displayName}
                  userId={v.userId}
                  isLive={true}
                  size={28}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {v.displayName}
                    {v.isVerified && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="#22d3ee" stroke="none" aria-label="Verificado">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="8 12 11 15 16 9" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: '#22d3ee', fontWeight: 600 }}>EN VIVO</div>
                </div>
                <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                  {(v.twitchUrl || v.youtubeUrl) && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#22d3ee" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <polygon points="5 3 19 12 5 21 5 3"/>
                        </svg>
                      )}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Amigos (amistades mutuas) */}
      {followingUsers.length > 0 && (
        <div className="glass" style={{ padding: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <h4 style={{ fontSize: '0.85rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              Amigos
            </h4>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500 }}>
              {followingUsers.length} ·{' '}
              <span style={{ color: '#00e676', fontWeight: 600 }}>
                {(() => {
                  let online = 0;
                  for (const f of followingUsers) {
                    if (onlineFriendIds.has(f.id) || liveVtubers.some(lv => lv.userId === f.id) || liveStreamers.some(ls => ls.userId === f.id)) online++;
                  }
                  return `${online} en línea`;
                })()}
              </span>
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {followingUsers.map(friend => {
              const displayName = friend.displayName || friend.vtuberProfile?.displayName || friend.username;
              const avatarUrl = friend.avatarUrl || friend.vtuberProfile?.avatarUrl || '';
              const isVerified = Boolean((friend as any).isVerified || friend.vtuberProfile?.isVerified);
              // Check if this friend is currently live (cross-reference with liveVtubers & liveStreamers)
              const liveInfo = liveVtubers.find(lv => lv.userId === friend.id) || liveStreamers.find(ls => ls.userId === friend.id);
              const isLive = !!liveInfo;
              // Check if this friend is online via WebSocket presence
              const isOnline = onlineFriendIds.has(friend.id);
              // Priority: live > online > offline
              const statusColor = isLive ? 'var(--primary)' : isOnline ? '#00e676' : 'rgba(255,255,255,0.15)';
              const statusText = isLive ? 'EN VIVO' : isOnline ? 'En línea' : `@${friend.username}`;
              const statusWeight = isLive ? 600 : isOnline ? 500 : 400;
              const nameColor = isLive ? 'var(--text)' : isOnline ? 'var(--text)' : 'var(--text-secondary)';

              return (
                <Link key={friend.id} href={`/profile/${friend.id}`} style={{
                  display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '6px 8px', borderRadius: '8px', textDecoration: 'none', color: 'inherit',
                  fontSize: '0.82rem', transition: 'background 0.15s',
                }}
                  onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                  <div style={{ position: 'relative', width: '28px', height: '28px', flexShrink: 0 }}>
                    <div style={{
                      width: '100%', height: '100%', borderRadius: '50%',
                      background: avatarUrl
                        ? `url(${avatarUrl}) center/cover`
                        : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'white', fontWeight: 'bold', fontSize: '0.65rem',
                      overflow: 'hidden',
                    }}>
                      {!avatarUrl && displayName.charAt(0).toUpperCase()}
                    </div>
                    {/* Status dot: live (purple) > online (green) > offline (gray) */}
                    <div style={{
                      position: 'absolute', bottom: '-2px', right: '-2px',
                      width: '10px', height: '10px', borderRadius: '50%',
                      background: statusColor,
                      border: '2px solid var(--bg-deep)',
                      boxShadow: isLive ? `0 0 6px var(--primary-glow)` : 'none',
                      zIndex: 2,
                    }} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{
                      fontWeight: 600, fontSize: '0.82rem',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      display: 'flex', alignItems: 'center', gap: '4px',
                      color: nameColor,
                    }}>
                      {displayName}
                      {isVerified && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="#8B5CF6" stroke="none" aria-label="Verificado">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                        </svg>
                      )}
                    </div>
                    <div style={{
                      fontSize: '0.68rem',
                      color: isLive ? 'var(--primary)' : isOnline ? '#00e676' : 'var(--text-muted)',
                      fontWeight: statusWeight,
                    }}>
                      {statusText}
                    </div>
                  </div>
                  {isLive && liveInfo && (
                    <span style={{ color: 'var(--text-muted)', flexShrink: 0, fontSize: '0.72rem' }}>
                      {(liveInfo.twitchUrl || liveInfo.youtubeUrl) && (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="#e91e63" stroke="none" style={{ flexShrink: 0 }}>
                          <circle cx="12" cy="12" r="10"/>
                        </svg>
                      )}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Trending Hashtags */}
      {trendingHashtags.length > 0 && (
        <div className="glass" style={{ padding: '14px' }}>
          <h4 style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>
            Tendencias
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {trendingHashtags.map((tag, i) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => {
                  prevUrlTagRef.current = tag.name;
                  setFilterTag(tag.name);
                  if (typeof window !== 'undefined') {
                    window.history.pushState(null, '', `/?tag=${encodeURIComponent(tag.name)}`);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '6px 8px', borderRadius: '6px', border: 'none',
                  background: filterTag === tag.name ? 'rgba(139,92,246,0.18)' : 'transparent',
                  color: 'var(--text)',
                  fontSize: '0.82rem', transition: 'all 0.15s ease',
                  cursor: 'pointer', width: '100%', textAlign: 'left',
                }}
                onMouseOver={e => { if (filterTag !== tag.name) e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
                onMouseOut={e => { if (filterTag !== tag.name) e.currentTarget.style.background = 'transparent'; }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', minWidth: '16px' }}>#{i + 1}</span>
                  <span style={{ color: filterTag === tag.name ? '#c084fc' : 'var(--primary)', fontWeight: 600 }}>#{tag.name}</span>
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{tag._count.posts}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Nuevos Viajeros / Descubrimiento de Miembros Recientes */}
      {newestUsers.length > 0 && (
        <div className="glass" style={{ padding: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <h4 style={{ fontSize: '0.85rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', color: '#00e5ff' }}>
              <span style={{ fontSize: '0.9rem' }}>✦</span>
              Nuevos Viajeros
            </h4>
            <span style={{ fontSize: '0.68rem', color: 'rgba(0, 229, 255, 0.7)', fontWeight: 600 }}>
              Últimos 7 días
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {newestUsers.map(nu => {
              const nuDisplayName = nu.displayName || nu.vtuberProfile?.displayName || nu.username;
              const nuAvatar = nu.avatarUrl || nu.vtuberProfile?.avatarUrl;
              return (
                <Link
                  key={nu.id}
                  href={`/profile/${nu.id}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '8px',
                    padding: '6px 8px', borderRadius: '8px', textDecoration: 'none', color: 'inherit',
                    fontSize: '0.82rem', transition: 'all 0.15s ease',
                  }}
                  onMouseOver={e => (e.currentTarget.style.background = 'rgba(0, 229, 255, 0.06)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <div style={{
                    width: '28px', height: '28px', borderRadius: '50%',
                    background: nuAvatar
                      ? `url(${nuAvatar}) center/cover`
                      : 'linear-gradient(135deg, #00e5ff, #8b5cf6)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontWeight: 'bold', fontSize: '0.65rem',
                    flexShrink: 0,
                    border: '1px solid rgba(0, 229, 255, 0.3)',
                  }}>
                    {!nuAvatar && nuDisplayName.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{
                      fontWeight: 600, fontSize: '0.82rem',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      display: 'flex', alignItems: 'center', gap: '4px',
                    }}>
                      {nuDisplayName}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      @{nu.username}
                    </div>
                  </div>
                  <span style={{
                    fontSize: '0.62rem',
                    fontWeight: 700,
                    color: '#00e5ff',
                    background: 'rgba(0, 229, 255, 0.1)',
                    border: '1px solid rgba(0, 229, 255, 0.25)',
                    padding: '2px 6px',
                    borderRadius: '8px',
                    letterSpacing: '0.04em',
                    flexShrink: 0,
                  }}>
                    ✦ NUEVO
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Upcoming Events */}
      {upcomingEvents.length > 0 && (
        <div className="glass" style={{ padding: '14px' }}>
          <h4 style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            Próximos Eventos
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {upcomingEvents.map(event => (
              <Link key={event.id} href={`/events/${event.id}`} style={{
                display: 'flex', gap: '10px', padding: '8px', borderRadius: '8px',
                textDecoration: 'none', color: 'inherit', transition: 'background 0.15s',
              }}
                onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                <div style={{
                  width: '40px', height: '40px', borderRadius: '8px', flexShrink: 0,
                  background: 'linear-gradient(135deg, rgba(139,92,246,0.15), rgba(124,58,237,0.1))',
                  border: '1px solid rgba(139,92,246,0.2)',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  lineHeight: 1.1,
                }}>
                  <span style={{ fontSize: '0.55rem', fontWeight: 600, color: 'var(--primary)', textTransform: 'uppercase' }}>
                    {new Date(event.date).toLocaleDateString('es-ES', { month: 'short' })}
                  </span>
                  <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--text)' }}>
                    {new Date(event.date).getDate()}
                  </span>
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{event.title}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    por @{event.creator.username} · {event._count.attendees} asistentes
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Hoshizora Maid — Coming Soon Widget */}
      <div className="glass" style={{
        overflow: 'hidden',
        background: 'linear-gradient(135deg, rgba(212,160,48,0.08), rgba(196,149,106,0.04))',
        border: '1px solid rgba(212,160,48,0.2)',
      }}>
        <Link href="/hoshizora-maid" style={{
          padding: '14px', display: 'flex', alignItems: 'center', gap: '12px',
          textDecoration: 'none', color: 'inherit',
          transition: 'all 0.3s ease',
        }}
          onMouseOver={e => {
            e.currentTarget.style.background = 'rgba(212,160,48,0.05)';
          }}
          onMouseOut={e => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <div style={{
            width: '42px', height: '42px', borderRadius: '12px', flexShrink: 0,
            background: 'linear-gradient(135deg, rgba(212,160,48,0.25), rgba(196,149,106,0.12))',
            border: '1px solid rgba(212,160,48,0.3)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d4a030" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/>
              <line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#d4a030' }}>Hoshizora Maid</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Cafetería estelar en VRChat</div>
          </div>
          <span style={{
            fontSize: '0.68rem', fontWeight: 800, color: '#d4a030',
            background: 'rgba(212,160,48,0.12)', border: '1px solid rgba(212,160,48,0.25)',
            padding: '3px 8px', borderRadius: '8px', flexShrink: 0,
          }}>
            ✦ Próximamente
          </span>
        </Link>
      </div>

      {/* Notifications */}
      <Link href="/notifications" className="glass" style={{
        padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px',
        textDecoration: 'none', color: 'inherit', fontSize: '0.85rem', fontWeight: 500,
        transition: 'all 0.15s',
      }}
        onMouseOver={e => (e.currentTarget.style.borderColor = 'rgba(139,92,246,0.2)')}
        onMouseOut={e => (e.currentTarget.style.borderColor = 'var(--glass-border)')}>
        <span style={{ display: 'inline-flex', color: unreadNotifs > 0 ? 'var(--primary)' : 'var(--text-muted)', position: 'relative' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          {unreadNotifs > 0 && <span style={{ position: 'absolute', top: '-2px', right: '-4px', width: '8px', height: '8px', borderRadius: '50%', background: 'var(--primary)' }} />}
        </span>
        <span style={{ flex: 1 }}>Notificaciones</span>
        {unreadNotifs > 0 && (
          <span style={{ background: 'var(--primary)', color: '#fff', fontSize: '0.65rem', fontWeight: 700, padding: '1px 7px', borderRadius: '10px', minWidth: '18px', textAlign: 'center' }}>
            {unreadNotifs > 99 ? '99+' : unreadNotifs}
          </span>
        )}
      </Link>
    </div>
  );

  return (
    <div className="home-layout">
      {/* ===== LEFT SIDEBAR ===== */}
      <div className="home-sidebar-left">
        {/* User quick profile */}
        <Link href={`/profile/${user.id}`} className="glass" style={{
          padding: '12px', display: 'flex', alignItems: 'center', gap: '10px',
          textDecoration: 'none', color: 'inherit', transition: 'all 0.2s',
        }}
          onMouseOver={e => (e.currentTarget.style.borderColor = 'rgba(139,92,246,0.2)')}
          onMouseOut={e => (e.currentTarget.style.borderColor = 'var(--glass-border)')}>
          <div style={{
            width: '36px', height: '36px', borderRadius: '50%', flexShrink: 0,
            background: avatarUrl ? `url(${avatarUrl}) center/cover` : 'linear-gradient(135deg, var(--primary), var(--secondary))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'white', fontWeight: 'bold', fontSize: '0.9rem',
          }}>
            {!avatarUrl && displayName.charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              @{user.username}
            </div>
          </div>
        </Link>

        {/* Navigation */}
        <div className="glass" style={{ padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {sidebarLinks.map(link => (
            <Link key={link.href} href={link.href} style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '8px 10px', borderRadius: '8px', textDecoration: 'none',
              color: 'var(--text)', fontSize: '0.85rem', fontWeight: 500,
              transition: 'all 0.15s',
            }}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = link.color || 'var(--text)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text)'; }}>
              <span style={{ color: link.color || 'var(--text-muted)', display: 'inline-flex', flexShrink: 0 }}>{link.icon}</span>
              <span>{link.label}</span>
            </Link>
          ))}
        </div>

        {/* My Guilds */}
        {myGuilds.length > 0 && (
          <div className="glass" style={{ padding: '10px 6px' }}>
            <h4 style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '6px', padding: '0 6px' }}>
              Mis Gremios
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {myGuilds.slice(0, 5).map(guild => (
                <Link key={guild.id} href={`/guilds/${guild.id}`} style={{
                  display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '6px 8px', borderRadius: '6px', textDecoration: 'none', color: 'var(--text)',
                  fontSize: '0.8rem', transition: 'background 0.15s',
                }}
                  onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                  <div style={{
                    width: '24px', height: '24px', borderRadius: '6px', flexShrink: 0,
                    background: guild.logoUrl ? `url(${guild.logoUrl}) center/cover` : 'linear-gradient(135deg, var(--secondary), var(--primary))',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontSize: '0.65rem', fontWeight: 'bold',
                  }}>
                    {!guild.logoUrl && guild.name.charAt(0).toUpperCase()}
                  </div>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{guild.name}</span>
                </Link>
              ))}
              <Link href="/guilds" style={{
                textAlign: 'center', padding: '6px', fontSize: '0.75rem',
                color: 'var(--primary)', borderRadius: '6px', transition: 'background 0.15s',
              }}
                onMouseOver={e => (e.currentTarget.style.background = 'rgba(139,92,246,0.06)')}
                onMouseOut={e => (e.currentTarget.style.background = 'transparent')}>
                Ver todos los gremios →
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* ===== CENTER FEED ===== */}
      <div className="home-feed-center" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Mobile/Tablet Trending Hashtags Strip */}
        {trendingHashtags.length > 0 && (
          <div className="glass mobile-trending-strip">
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
              Tendencias:
            </span>
            {trendingHashtags.map((tag) => {
              const isActive = filterTag === tag.name;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    prevUrlTagRef.current = tag.name;
                    setFilterTag(tag.name);
                    if (typeof window !== 'undefined') {
                      window.history.pushState(null, '', `/?tag=${encodeURIComponent(tag.name)}`);
                    }
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: isActive ? '1px solid var(--primary)' : '1px solid rgba(139,92,246,0.28)',
                    background: isActive ? 'rgba(139,92,246,0.25)' : 'rgba(139,92,246,0.1)',
                    color: isActive ? '#fff' : '#c4b5fd',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: 'pointer',
                  }}
                >
                  #{tag.name}
                  <span style={{ opacity: 0.7, marginLeft: '5px', fontWeight: 600 }}>{tag._count.posts}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Tag Filter Banner */}
        {filterTag && (
          <div
            className="glass"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 18px',
              borderRadius: '14px',
              marginBottom: '16px',
              border: '1px solid rgba(139, 92, 246, 0.35)',
              background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.15), rgba(34, 211, 238, 0.08))',
              animation: 'fadeIn 0.2s ease-out',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.3rem', color: '#c084fc' }}>✦</span>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#ffffff' }}>
                  Publicaciones con #{filterTag}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Mostrando publicaciones etiquetadas con esta temática
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                prevUrlTagRef.current = null;
                setFilterTag(null);
                if (typeof window !== 'undefined') {
                  window.history.pushState(null, '', '/');
                }
              }}
              className="btn btn--sm"
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                padding: '6px 14px',
                fontSize: '0.8rem',
                borderRadius: '8px',
                color: '#ffffff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              ✕ Quitar filtro
            </button>
          </div>
        )}

        {/* Feed mode toggle */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '2px',
          maxWidth: '100%',
        }}>
          <h1 style={{
            fontSize: '1.35rem',
            fontWeight: 700,
            margin: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexShrink: 0,
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 4h16v4H4z"/><path d="M4 12h16v8H4z"/>
            </svg>
            Inicio
          </h1>
          <div className="feed-mode-tabs" style={{
            display: 'flex',
            alignItems: 'center',
            background: 'rgba(255, 255, 255, 0.035)',
            borderRadius: '12px',
            padding: '3px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            gap: '2px',
            flexShrink: 0,
          }}>
            <button
              type="button"
              onClick={() => switchFeedMode('for-you')}
              style={{
                padding: '6px 14px',
                fontSize: '0.82rem',
                borderRadius: '9px',
                border: 'none',
                background: !filterTag && feedMode === 'for-you' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                color: !filterTag && feedMode === 'for-you' ? '#ffffff' : 'var(--text-muted)',
                cursor: 'pointer',
                fontWeight: !filterTag && feedMode === 'for-you' ? 600 : 500,
                transition: 'all 0.15s ease',
              }}
            >
              Para ti
            </button>
            <button
              type="button"
              onClick={() => switchFeedMode('following')}
              style={{
                padding: '6px 14px',
                fontSize: '0.82rem',
                borderRadius: '9px',
                border: 'none',
                background: !filterTag && feedMode === 'following' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                color: !filterTag && feedMode === 'following' ? '#ffffff' : 'var(--text-muted)',
                cursor: 'pointer',
                fontWeight: !filterTag && feedMode === 'following' ? 600 : 500,
                transition: 'all 0.15s ease',
              }}
            >
              Siguiendo
            </button>
            <button
              type="button"
              onClick={() => switchFeedMode('trending')}
              style={{
                padding: '6px 14px',
                fontSize: '0.82rem',
                borderRadius: '9px',
                border: 'none',
                background: !filterTag && feedMode === 'trending' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                color: !filterTag && feedMode === 'trending' ? '#ffffff' : 'var(--text-muted)',
                cursor: 'pointer',
                fontWeight: !filterTag && feedMode === 'trending' ? 600 : 500,
                transition: 'all 0.15s ease',
              }}
            >
              Tendencias
            </button>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div style={{ padding: '10px', borderRadius: '8px', background: 'rgba(255,77,79,0.1)', color: 'var(--error)', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        {/* Stardust & Missions Progress Bar */}
        <StardustProgressBar />

        <CreatePost
          compact
          onPostCreated={handlePostCreated}
        />

        {/* ═══ LIVE STREAMERS — tarjetas con embed directo ═══ */}
        {liveStreamers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {liveStreamers.map((v, idx) => (
              <div key={v.id} className="glass" style={{
                borderRadius: '16px',
                border: '1px solid rgba(34,211,238,0.2)',
                boxShadow: '0 0 30px rgba(34,211,238,0.07)',
                overflow: 'hidden',
                transition: 'all 0.3s ease',
                animation: `fadeInUp 0.5s ease ${idx * 0.1}s forwards`,
                opacity: 0,
              }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = 'rgba(34,211,238,0.45)';
                  e.currentTarget.style.boxShadow = '0 0 40px rgba(34,211,238,0.12)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = 'rgba(34,211,238,0.2)';
                  e.currentTarget.style.boxShadow = '0 0 30px rgba(34,211,238,0.07)';
                }}
              >
                {/* ██████ HEADER con info del streamer ██████ */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '10px',
                  padding: '12px 16px',
                  background: 'linear-gradient(135deg, rgba(34,211,238,0.1), rgba(124,58,237,0.05))',
                  borderBottom: '1px solid rgba(34,211,238,0.12)',
                }}>
                  {/* Avatar */}
                  <Link href={`/profile/${v.userId}`} style={{ flexShrink: 0, textDecoration: 'none' }}>
                    <div style={{
                      width: '36px', height: '36px', borderRadius: '50%',
                      background: v.avatarUrl
                        ? `url(${v.avatarUrl}) center/cover`
                        : 'linear-gradient(135deg, #0891b2, #7c3aed)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'white', fontWeight: 'bold', fontSize: '0.8rem',
                      overflow: 'hidden',
                      position: 'relative',
                    }}>
                      {!v.avatarUrl && v.displayName.charAt(0).toUpperCase()}
                      {v.avatarUrl && (
                        <img src={v.avatarUrl} alt={v.displayName}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      )}
                      <div style={{
                        position: 'absolute', inset: -2, borderRadius: '50%',
                        border: '2px solid rgba(34,211,238,0.6)',
                        animation: 'pulse 2s ease-in-out infinite',
                        pointerEvents: 'none',
                      }} />
                    </div>
                  </Link>

                  {/* Name + platform */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <Link href={`/profile/${v.userId}`} style={{ color: 'var(--text)', textDecoration: 'none' }}>
                        {v.displayName}
                      </Link>
                      {v.isVerified && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="#22d3ee" stroke="none" aria-label="Verificado">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="8 12 11 15 16 9" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        marginLeft: '6px',
                        padding: '2px 8px', borderRadius: '10px',
                        background: 'rgba(34,211,238,0.15)',
                        fontSize: '0.65rem', fontWeight: 700, color: '#22d3ee',
                        textTransform: 'uppercase', letterSpacing: '0.04em',
                      }}>
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#22d3ee', animation: 'pulse 1.5s ease-in-out infinite', display: 'inline-block' }} />
                        En vivo
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '1px' }}>
                      @{v.user.username} ·{' '}
                      <span style={{ color: v.twitchUrl ? '#9146FF' : (v as any).kickUrl ? '#53fc18' : '#FF0000', fontWeight: 600 }}>
                        {v.twitchUrl ? 'Twitch' : (v as any).kickUrl ? 'Kick' : 'YouTube'}
                      </span>
                    </div>
                  </div>

                  {/* Ir al perfil */}
                  <Link href={`/profile/${v.userId}`} style={{
                    fontSize: '0.75rem', color: '#22d3ee', fontWeight: 600,
                    textDecoration: 'none', padding: '4px 10px', borderRadius: '6px',
                    transition: 'background 0.15s', flexShrink: 0,
                  }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(34,211,238,0.1)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    Ver perfil →
                  </Link>
                </div>

                {/* ██████ TWITCH EMBED — iframe del directo ██████ */}
                {v.twitchUrl && (() => {
                  const channel = extractTwitchChannel(v.twitchUrl);
                  if (!channel) return null;
                  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
                  return (
                    <div style={{
                      position: 'relative',
                      width: '100%',
                      paddingTop: '56.25%',
                      background: '#0a0a0a',
                      borderBottom: '1px solid rgba(34,211,238,0.1)',
                    }}>
                      <iframe
                        src={`https://player.twitch.tv/?channel=${channel}&parent=${host}&muted=true`}
                        style={{
                          position: 'absolute',
                          top: 0, left: 0,
                          width: '100%', height: '100%',
                          border: 'none',
                        }}
                        allowFullScreen
                        title={`${v.displayName} en vivo`}
                      />
                    </div>
                  );
                })()}

                {/* ██████ YOUTUBE FALLBACK — si no tiene Twitch ██████ */}
                {!v.twitchUrl && v.youtubeUrl && (
                  <div style={{
                    padding: '40px 20px', textAlign: 'center',
                    background: 'rgba(10,10,10,0.5)',
                    borderBottom: '1px solid rgba(34,211,238,0.1)',
                  }}>
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FF0000" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
                      <rect x="2" y="3" width="20" height="18" rx="3" ry="3"/>
                    </svg>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '8px', marginBottom: '12px' }}>
                      Stream en YouTube
                    </p>
                    <a href={v.youtubeUrl} target="_blank" rel="noopener noreferrer"
                      className="btn"
                      style={{
                        padding: '10px 24px', fontSize: '0.85rem', fontWeight: 700,
                        borderRadius: '10px',
                        background: '#FF0000', color: '#fff',
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        textDecoration: 'none',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#cc0000'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#FF0000'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
                      </svg>
                      Ver en YouTube
                    </a>
                  </div>
                )}

                {/* ██████ FOOTER — interacción ██████ */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '12px 16px',
                  borderTop: '1px solid var(--glass-border)',
                }}>
                  {/* Ver en Twitch */}
                  {v.twitchUrl && (
                    <a
                      href={v.twitchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '6px 14px', borderRadius: '8px',
                        background: '#9146FF', color: '#fff',
                        fontSize: '0.78rem', fontWeight: 600,
                        textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#7c3aed'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#9146FF'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.428l-3 3v-3H6.857V1.714h13.714z"/>
                      </svg>
                      Ver en Twitch
                    </a>
                  )}

                  {/* Ver en Kick */}
                  {!v.twitchUrl && (v as any).kickUrl && (
                    <a
                      href={(v as any).kickUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '6px 14px', borderRadius: '8px',
                        background: '#53fc18', color: '#000',
                        fontSize: '0.78rem', fontWeight: 700,
                        textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#45db10'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#53fc18'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <Kick size={14} color="#000" fill="#000" />
                      Ver en Kick
                    </a>
                  )}

                  {/* Seguidores / reacción */}
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: '14px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    <Link href={`/profile/${v.userId}`} style={{
                      color: 'var(--text-muted)', textDecoration: 'none',
                      display: 'flex', alignItems: 'center', gap: '4px',
                      padding: '4px 8px', borderRadius: '6px',
                      fontSize: '0.78rem',
                      transition: 'all 0.15s',
                    }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'var(--text)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/>
                        <circle cx="12" cy="7" r="4"/>
                      </svg>
                      Perfil
                    </Link>
                    <Link href={`/chat?user=${v.userId}`} style={{
                      color: 'var(--text-muted)', textDecoration: 'none',
                      display: 'flex', alignItems: 'center', gap: '4px',
                      padding: '4px 8px', borderRadius: '6px',
                      transition: 'all 0.15s',
                    }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'var(--text)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                      </svg>
                      Mensaje
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ═══ LIVE VTUBERS — tarjetas con embed directo ═══ */}
        {liveVtubers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {liveVtubers.map((v, idx) => (
              <div key={v.id} className="glass" style={{
                borderRadius: '16px',
                border: '1px solid rgba(233,30,99,0.15)',
                boxShadow: '0 0 30px rgba(233,30,99,0.06)',
                overflow: 'hidden',
                transition: 'all 0.3s ease',
                animation: `fadeInUp 0.5s ease ${idx * 0.1}s forwards`,
                opacity: 0,
              }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = 'rgba(233,30,99,0.35)';
                  e.currentTarget.style.boxShadow = '0 0 40px rgba(233,30,99,0.1)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = 'rgba(233,30,99,0.15)';
                  e.currentTarget.style.boxShadow = '0 0 30px rgba(233,30,99,0.06)';
                }}
              >
                {/* ██████ HEADER con info del streamer ██████ */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '10px',
                  padding: '12px 16px',
                  background: 'linear-gradient(135deg, rgba(233,30,99,0.08), rgba(145,65,255,0.04))',
                  borderBottom: '1px solid rgba(233,30,99,0.1)',
                }}>
                  {/* Avatar */}
                  <Link href={`/profile/${v.userId}`} style={{ flexShrink: 0, textDecoration: 'none' }}>
                    <div style={{
                      width: '36px', height: '36px', borderRadius: '50%',
                      background: v.avatarUrl
                        ? `url(${v.avatarUrl}) center/cover`
                        : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'white', fontWeight: 'bold', fontSize: '0.8rem',
                      overflow: 'hidden',
                      position: 'relative',
                    }}>
                      {!v.avatarUrl && v.displayName.charAt(0).toUpperCase()}
                      {v.avatarUrl && (
                        <img src={v.avatarUrl} alt={v.displayName}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      )}
                      <div style={{
                        position: 'absolute', inset: -2, borderRadius: '50%',
                        border: '2px solid rgba(233,30,99,0.5)',
                        animation: 'pulse 2s ease-in-out infinite',
                        pointerEvents: 'none',
                      }} />
                    </div>
                  </Link>

                  {/* Name + platform */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <Link href={`/profile/${v.userId}`} style={{ color: 'var(--text)', textDecoration: 'none' }}>
                        {v.displayName}
                      </Link>
                      {v.isVerified && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="#8B5CF6" stroke="none" aria-label="Verificado">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                        </svg>
                      )}
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        marginLeft: '6px',
                        padding: '2px 8px', borderRadius: '10px',
                        background: 'rgba(233,30,99,0.15)',
                        fontSize: '0.65rem', fontWeight: 700, color: '#e91e63',
                        textTransform: 'uppercase', letterSpacing: '0.04em',
                      }}>
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#e91e63', animation: 'pulse 1.5s ease-in-out infinite', display: 'inline-block' }} />
                        En vivo
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '1px' }}>
                      @{v.user.username} ·{' '}
                      <span style={{ color: v.twitchUrl ? '#9146FF' : (v as any).kickUrl ? '#53fc18' : '#FF0000', fontWeight: 600 }}>
                        {v.twitchUrl ? 'Twitch' : (v as any).kickUrl ? 'Kick' : 'YouTube'}
                      </span>
                    </div>
                  </div>

                  {/* Ir al perfil */}
                  <Link href={`/profile/${v.userId}`} style={{
                    fontSize: '0.75rem', color: 'var(--primary)', fontWeight: 600,
                    textDecoration: 'none', padding: '4px 10px', borderRadius: '6px',
                    transition: 'background 0.15s', flexShrink: 0,
                  }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(139,92,246,0.1)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    Ver perfil →
                  </Link>
                </div>

                {/* ██████ TWITCH EMBED — iframe del directo ██████ */}
                {v.twitchUrl && (() => {
                  const channel = extractTwitchChannel(v.twitchUrl);
                  if (!channel) return null;
                  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
                  return (
                    <div style={{
                      position: 'relative',
                      width: '100%',
                      paddingTop: '56.25%',
                      background: '#0a0a0a',
                      borderBottom: '1px solid rgba(233,30,99,0.08)',
                    }}>
                      <iframe
                        src={`https://player.twitch.tv/?channel=${channel}&parent=${host}&muted=true`}
                        style={{
                          position: 'absolute',
                          top: 0, left: 0,
                          width: '100%', height: '100%',
                          border: 'none',
                        }}
                        allowFullScreen
                        title={`${v.displayName} en vivo`}
                      />
                    </div>
                  );
                })()}

                {/* ██████ YOUTUBE FALLBACK — si no tiene Twitch ██████ */}
                {!v.twitchUrl && v.youtubeUrl && (
                  <div style={{
                    padding: '40px 20px', textAlign: 'center',
                    background: 'rgba(10,10,10,0.5)',
                    borderBottom: '1px solid rgba(233,30,99,0.08)',
                  }}>
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FF0000" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
                      <rect x="2" y="3" width="20" height="18" rx="3" ry="3"/>
                    </svg>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '8px', marginBottom: '12px' }}>
                      Stream en YouTube
                    </p>
                    <a href={v.youtubeUrl} target="_blank" rel="noopener noreferrer"
                      className="btn"
                      style={{
                        padding: '10px 24px', fontSize: '0.85rem', fontWeight: 700,
                        borderRadius: '10px',
                        background: '#FF0000', color: '#fff',
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        textDecoration: 'none',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#cc0000'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#FF0000'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
                      </svg>
                      Ver en YouTube
                    </a>
                  </div>
                )}

                {/* ██████ FOOTER — interacción ██████ */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '12px 16px',
                  borderTop: '1px solid var(--glass-border)',
                }}>
                  {/* Ver en Twitch */}
                  {v.twitchUrl && (
                    <a
                      href={v.twitchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '6px 14px', borderRadius: '8px',
                        background: '#9146FF', color: '#fff',
                        fontSize: '0.78rem', fontWeight: 600,
                        textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#7c3aed'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#9146FF'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.428l-3 3v-3H6.857V1.714h13.714z"/>
                      </svg>
                      Ver en Twitch
                    </a>
                  )}

                  {/* Ver en Kick */}
                  {!v.twitchUrl && (v as any).kickUrl && (
                    <a
                      href={(v as any).kickUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '6px 14px', borderRadius: '8px',
                        background: '#53fc18', color: '#000',
                        fontSize: '0.78rem', fontWeight: 700,
                        textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#45db10'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#53fc18'; e.currentTarget.style.transform = 'translateY(0)'; }}
                    >
                      <Kick size={14} color="#000" fill="#000" />
                      Ver en Kick
                    </a>
                  )}

                  {/* Seguidores / reacción */}
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: '14px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    <Link href={`/profile/${v.userId}`} style={{
                      color: 'var(--text-muted)', textDecoration: 'none',
                      display: 'flex', alignItems: 'center', gap: '4px',
                      padding: '4px 8px', borderRadius: '6px',
                      fontSize: '0.78rem',
                      transition: 'all 0.15s',
                    }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'var(--text)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/>
                        <circle cx="12" cy="7" r="4"/>
                      </svg>
                      Perfil
                    </Link>
                    <Link href={`/chat?user=${v.userId}`} style={{
                      color: 'var(--text-muted)', textDecoration: 'none',
                      display: 'flex', alignItems: 'center', gap: '4px',
                      padding: '4px 8px', borderRadius: '6px',
                      transition: 'all 0.15s',
                    }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'var(--text)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                      </svg>
                      Mensaje
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Real-time New Posts Banner (Bluesky/X style) */}
        {newPostsQueue.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', position: 'sticky', top: '70px', zIndex: 30, marginBottom: '8px' }}>
            <button
              onClick={() => {
                setPosts(prev => [...newPostsQueue, ...prev]);
                setNewPostsQueue([]);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="btn"
              style={{
                padding: '9px 20px',
                borderRadius: '24px',
                background: 'linear-gradient(135deg, var(--primary), #ec4899)',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.84rem',
                border: '1px solid rgba(255,255,255,0.2)',
                boxShadow: '0 8px 24px rgba(236,72,153,0.35)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; }}
            >
              <span style={{ fontSize: '0.9rem', color: '#ffd700' }}>✦</span>
              <span>{newPostsQueue.length === 1 ? '1 publicación nueva disponible' : `${newPostsQueue.length} publicaciones nuevas`}</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Feed */}
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <SkeletonPostCard />
            <SkeletonPostCard withImage />
            <SkeletonPostCard />
            <SkeletonPostCard withImage />
          </div>
        ) : posts.length === 0 ? (
          feedMode === 'following' ? (
            <div className="glass" style={{ padding: '32px 24px', textAlign: 'center', borderRadius: '16px', border: '1px solid rgba(56,189,248,0.2)' }}>
              <div style={{ width: '48px', height: '48px', margin: '0 auto 14px', borderRadius: '50%', background: 'rgba(56,189,248,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: '1.4rem', color: '#38bdf8' }}>✦</span>
              </div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 6px', color: '#f0f0f5' }}>Tu feed de seguidos está tranquilo</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: '420px', margin: '0 auto 20px', lineHeight: 1.5 }}>
                Aún no sigues a creadores o no han publicado hoy. Sigue a estos VTubers y Streamers para llenar tu feed con sus transmisiones y momentos:
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', textAlign: 'left', marginBottom: '16px' }}>
                {[...liveVtubers, ...liveStreamers].slice(0, 3).map((creator) => {
                  const isFollowing = followingMap[creator.userId];
                  return (
                    <div key={creator.id} style={{
                      padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', gap: '10px',
                    }}>
                      <div style={{
                        width: '38px', height: '38px', borderRadius: '50%',
                        background: creator.avatarUrl ? `url(${creator.avatarUrl}) center/cover` : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                        flexShrink: 0,
                      }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {creator.displayName}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          @{creator.user?.username}
                        </div>
                      </div>
                      <button
                        onClick={() => handleFollowCreator(creator.userId)}
                        disabled={isFollowing}
                        className="btn"
                        style={{
                          padding: '5px 12px', fontSize: '0.75rem', borderRadius: '8px',
                          background: isFollowing ? 'rgba(255,255,255,0.1)' : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                          color: isFollowing ? 'var(--text-muted)' : '#ffffff',
                          border: 'none', fontWeight: 600,
                        }}
                      >
                        {isFollowing ? 'Siguiendo' : 'Seguir'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                onClick={() => switchFeedMode('for-you')}
                className="btn"
                style={{
                  padding: '8px 18px', fontSize: '0.82rem', borderRadius: '10px',
                  background: 'rgba(255,255,255,0.05)', color: 'var(--text-muted)',
                  border: '1px solid rgba(255,255,255,0.1)', fontWeight: 600,
                }}
              >
                Explorar el feed «Para Ti» →
              </button>
            </div>
          ) : (
            <div className="glass" style={{ padding: '40px 20px', textAlign: 'center' }}>
              <div style={{ fontSize: '3rem', marginBottom: '12px', opacity: 0.3, display: 'flex', justifyContent: 'center' }}>
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <polyline points="8 12 11 15 16 9"/>
                  <line x1="3" y1="6" x2="5" y2="8"/>
                  <line x1="19" y1="16" x2="21" y2="18"/>
                  <line x1="6" y1="19" x2="8" y2="17"/>
                </svg>
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: '1rem', marginBottom: '4px' }}>No hay publicaciones aún.</p>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>¡Comparte algo con la comunidad estelar!</p>
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {posts.map(post => (
              <PostCard key={post.id} post={post} onLike={handleLike} currentUserId={user.id} currentUserRole={user.role} currentUserPlan={(user as any).plan} onDelete={(id) => setPosts(prev => prev.filter(p => p.id !== id))} />
            ))}
            {hasMore && (
              <div ref={sentinelRef} style={{ width: '100%', padding: '8px 0' }}>
                {loadingMore ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <SkeletonPostCard />
                  </div>
                ) : (
                  <button onClick={loadMore} className="btn btn--outline" style={{
                    padding: '12px', width: '100%', justifyContent: 'center', fontSize: '0.85rem',
                  }}>
                    Cargar más publicaciones ↓
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ===== RIGHT SIDEBAR ===== */}
      <div className="home-sidebar-right">
        <RightSidebar />
      </div>
    </div>
  );
}

export default HomeContent;
