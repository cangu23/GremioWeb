"use client";

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { connectSocket, NOTIFICATION_EVENTS, DM_EVENTS } from '@/lib/socket-client';
import dynamic from 'next/dynamic';
import { useToast } from '@/lib/ToastContext';
import ClientOnly from '@/lib/ClientOnly';
import UserAvatar from '@/components/ui/UserAvatar';
import StardustCardButton from '@/components/ui/StardustCardButton';
import type { GiftData } from '@/components/ui/GiftEnvelopeModal';
import { hasAnyRole, hasExactRole, canAccessAdminPanel, canModerateContent, isAdminRole } from '@gremio-estelar/shared';
import styles from './Navbar.module.css';
import { Users, Calendar, Shield, FileText, MessageCircle, ShoppingBag, Award, BarChart, Bell, Backpack, Sparkles, Settings, LogOut, Key, Plus, Grid, TrendingUp, User, HelpCircle } from '@/components/ui/Icons';

const StardustStatsModal = dynamic(() => import('@/components/ui/StardustStatsModal'), { ssr: false });
const GiftEnvelopeModal = dynamic(() => import('@/components/ui/GiftEnvelopeModal'), { ssr: false });

// ==========================================================================
// SVG Icon components (unique to header)
// ==========================================================================

const Icons = {
  search: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  ),
  plus: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  message: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  ),
  bell: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  ),
  chevronDown: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  ),
  write: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  ),
  calendar: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  shield: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  ),
  user: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
    </svg>
  ),
  grid: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" />
    </svg>
  ),
  logout: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  shop: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
    </svg>
  ),
  close: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  trending: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" /><polyline points="17 6 23 6 23 12" />
    </svg>
  ),
};

// ==========================================================================
// Hook: shared navbar state (notification count, equipped badge, socket)
// Elevado al Navbar padre para evitar duplicación entre AuthNav mobile/desktop
// ==========================================================================
function useNavbarState(user: { id: string } | null, isLoading: boolean) {
  const { showToast } = useToast();
  const [unreadCount, setUnreadCount] = useState(0);
  const [dmUnreadCount, setDmUnreadCount] = useState(0);
  const [equippedBadge, setEquippedBadge] = useState<{ icon: string; label: string } | null>(null);

  // Equipped badge fetch
  useEffect(() => {
    if (isLoading || !user) { setEquippedBadge(null); return; }
    (async () => {
      try {
        const badge = await apiFetch(`/shop/badge/${user.id}`, {});
        if (badge?.item?.data) {
          const data = JSON.parse(badge.item.data);
          setEquippedBadge({ icon: data.icon || '✦', label: data.label || '' });
        } else {
          setEquippedBadge(null);
        }
      } catch { setEquippedBadge(null); }
    })();
    // `isLoading` en deps: sin él, el efecto corría antes de que terminara el
    // refresh de sesión (cuando el usuario cacheado aún estaba cargando) y la
    // insignia nunca se llegaba a fetchear hasta cambiar de user.
  }, [user, isLoading]);

  // Notification count: socket real-time + 5-min fallback only when tab is visible
  // Only runs when user is logged in
  useEffect(() => {
    if (isLoading || !user) { setUnreadCount(0); return; }

    let lastFetchedAt = 0;
    const fetchUnread = async () => {
      lastFetchedAt = Date.now();
      try { const data = await apiFetch('/notifications/unread-count', {}); setUnreadCount(data.count); } catch { }
    };
    fetchUnread();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchUnread();
    }, 300000); // Cada 5 min solo en pestaña visible (Socket.IO entrega en tiempo real)

    const handleVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt > 60000) {
        fetchUnread();
      }
    };
    document.addEventListener('visibilitychange', handleVisible);

    // Listen for custom event dispatched when user reads notifications (optimistic delta/all + server sync)
    const handleNotifsRead = (event: Event) => {
      const detail = (event as CustomEvent<{ all?: boolean; delta?: number; sync?: boolean }>).detail;
      if (detail?.all === true) {
        setUnreadCount(0);
      } else if (typeof detail?.delta === 'number') {
        const delta = detail.delta;
        setUnreadCount(prev => Math.max(0, prev + delta));
      } else {
        fetchUnread();
      }
    };
    window.addEventListener('notifications-read', handleNotifsRead);

    let sock: any;
    // Handler con nombre: `off(event)` sin handler borraría los listeners de
    // otros componentes (ej. la página /notifications) del socket compartido.
    const handleNewNotif = (notif: any) => {
      setUnreadCount(prev => prev + 1);
      const isPendingGift = Boolean(notif?.referenceId?.startsWith('GIFT_PENDING:'));
      if (isPendingGift) {
        showToast('¡Tienes un regalo de Polvo Estelar por abrir!', 'success', {
          title: 'Regalo recibido',
          href: '/notifications',
        });
        return;
      }
      showToast(notif?.message || 'Tienes una nueva notificación.', 'info', {
        title: notif?.title || 'Nueva notificación',
        href: '/notifications',
      });
      window.dispatchEvent(new CustomEvent('stardust:updated'));
      window.dispatchEvent(new CustomEvent('missions:updated'));
    };
    try {
      sock = connectSocket();
      sock.on(NOTIFICATION_EVENTS.NEW, handleNewNotif);
    } catch (err) {
      console.warn('[Socket] Could not connect for notifications:', err);
    }

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('notifications-read', handleNotifsRead);
      if (sock) sock.off(NOTIFICATION_EVENTS.NEW, handleNewNotif);
    };
  }, [user, showToast, isLoading]);

  // DM unread count: socket real-time + 5-min fallback only when tab is visible
  // Only runs when user is logged in
  useEffect(() => {
    if (isLoading || !user) { setDmUnreadCount(0); return; }

    let lastDmFetchedAt = 0;
    const fetchDmUnread = async () => {
      lastDmFetchedAt = Date.now();
      try { const data = await apiFetch('/dm/unread-count', {}); setDmUnreadCount(data.count || 0); } catch { }
    };
    fetchDmUnread();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchDmUnread();
    }, 300000); // Cada 5 min solo en pestaña visible (Socket.IO entrega al instante)

    const handleVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastDmFetchedAt > 60000) {
        fetchDmUnread();
      }
    };
    document.addEventListener('visibilitychange', handleVisible);

    const handleDmRead = () => {
      fetchDmUnread();
    };

    window.addEventListener('dm-read', handleDmRead);

    let sock: any;
    // Handler con nombre: `off(event)` sin handler borraría los listeners de la
    // página /chat del socket compartido y la insignia de DM se rompería sola.
    const handleNewDm = (msg: { receiverId: string }) => {
      if (msg.receiverId === user.id) {
        fetchDmUnread();
      }
    };
    try {
      sock = connectSocket();
      sock.on(DM_EVENTS.MESSAGE, handleNewDm);
    } catch (err) {
      console.warn('[Socket] Could not connect for DM count:', err);
    }

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('dm-read', handleDmRead);
      if (sock) sock.off(DM_EVENTS.MESSAGE, handleNewDm);
    };
  }, [user, isLoading]);

  return { unreadCount, dmUnreadCount, equippedBadge };
}

// ==========================================================================
// Global Search Modal
// ==========================================================================
const QUICK_ACCESS_LINKS = [
  { label: 'Noticias & Novedades', href: '/news' },
  { label: 'Estelar Forge (OBS)', href: '/estelar-forge' },
  { label: 'VTubers', href: '/vtubers' },
  { label: 'Streamers', href: '/streamers' },
  { label: 'Comisiones', href: '/artists' },
  { label: 'Eventos', href: '/events' },
  { label: 'Gremios', href: '/guilds' },
  { label: 'Clasificación', href: '/leaderboard' },
  { label: 'Premium', href: '/premium' },
  { label: 'Pase Estelar', href: '/pass' },
  { label: 'Tienda', href: '/shop' },
  { label: 'Hoshizora Maid', href: '/hoshizora-maid' },
];

const PUBLIC_NAV_LINKS = [
  { label: 'VTubers', href: '/vtubers' },
  { label: 'Streamers', href: '/streamers' },
  { label: 'Comisiones', href: '/artists' },
  { label: 'Eventos', href: '/events' },
  { label: 'Gremios', href: '/guilds' },
  { label: 'Noticias', href: '/news' },
  { label: 'Ranking', href: '/leaderboard' },
  { label: 'Premium', href: '/premium' },
];

function SearchModal({ onClose }: { onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [results, setResults] = useState<{
    users: any[];
    guilds: any[];
    posts: any[];
    events: any[];
    hashtags: any[];
  }>({ users: [], guilds: [], posts: [], events: [], hashtags: [] });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, results]);

  const filteredQuickLinks = query.trim()
    ? QUICK_ACCESS_LINKS.filter((item) =>
        item.label.toLowerCase().includes(query.trim().toLowerCase()) ||
        item.href.toLowerCase().includes(query.trim().toLowerCase())
      )
    : QUICK_ACCESS_LINKS;

  const flatTargets: string[] = [
    ...filteredQuickLinks.slice(0, query.trim() ? 4 : 11).map((item) => item.href),
    ...results.users.map((u) => `/profile/${u.id}`),
    ...results.guilds.map((g) => `/guilds/${g.id}`),
    ...results.hashtags.map((h) => `/?tag=${encodeURIComponent(h.name)}`),
    ...results.posts.map((p) => `/feed?post=${p.id}`),
  ];

  useEffect(() => {
    if (!query.trim()) {
      setResults({ users: [], guilds: [], posts: [], events: [], hashtags: [] });
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch(`/search?q=${encodeURIComponent(query.trim())}&limit=4`, {});
        setResults({
          users: data?.users || [],
          guilds: data?.guilds || [],
          posts: data?.posts || [],
          events: data?.events || [],
          hashtags: data?.hashtags || [],
        });
      } catch {
        setResults({ users: [], guilds: [], posts: [], events: [], hashtags: [] });
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (flatTargets.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatTargets.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + flatTargets.length) % flatTargets.length);
      } else if (e.key === 'Enter' && flatTargets[activeIndex]) {
        e.preventDefault();
        const dest = flatTargets[activeIndex];
        onClose();
        router.push(dest);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, flatTargets, activeIndex, router]);

  const totalResults =
    results.users.length +
    results.guilds.length +
    results.posts.length +
    results.events.length +
    results.hashtags.length;

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 2000,
        background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        paddingTop: '80px', paddingLeft: '16px', paddingRight: '16px',
        animation: 'fadeIn 0.15s ease',
      }}
      onClick={onClose}
    >
      <div
        className="glass"
        style={{
          width: '100%', maxWidth: '580px', padding: '16px', borderRadius: '16px',
          background: 'rgba(15, 15, 22, 0.95)', border: '1px solid var(--glass-border)',
          boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
          animation: 'slideDown 0.2s ease',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingBottom: '12px', borderBottom: '1px solid var(--glass-border)' }}>
          <span style={{ color: 'var(--primary)', display: 'inline-flex' }}>{Icons.search}</span>
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar usuarios, gremios, eventos o publicaciones..."
            style={{
              flex: 1, background: 'none', border: 'none', outline: 'none',
              color: 'var(--text)', fontSize: '0.95rem', fontFamily: 'inherit',
            }}
          />
          <button onClick={onClose} style={{
            background: 'none', border: 'none', color: 'var(--text-muted)',
            cursor: 'pointer', padding: '4px', display: 'inline-flex',
          }}>
            {Icons.close}
          </button>
        </div>

        {searching && (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <span style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block', marginRight: '8px' }} />
            Buscando en GremioWeb...
          </div>
        )}

        {!searching && query.trim() && totalResults === 0 && filteredQuickLinks.length === 0 && (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            No se encontraron resultados para &quot;{query}&quot;
          </div>
        )}

        {filteredQuickLinks.length > 0 && (
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', padding: '6px 0 10px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span>{query.trim() ? 'Secciones:' : 'Accesos rápidos:'}</span>
            {filteredQuickLinks.slice(0, query.trim() ? 4 : 11).map((q, idx) => (
              <Link
                key={q.href}
                href={q.href}
                onClick={onClose}
                style={{
                  padding: '4px 10px',
                  borderRadius: '12px',
                  background: activeIndex === idx ? 'rgba(139,92,246,0.28)' : 'rgba(255,255,255,0.05)',
                  border: activeIndex === idx ? '1px solid rgba(167,139,250,0.6)' : '1px solid transparent',
                  color: activeIndex === idx ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  textDecoration: 'none',
                }}
              >
                {q.label}
              </Link>
            ))}
          </div>
        )}

        {!searching && totalResults > 0 && (
          <div style={{ maxHeight: '380px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {results.users.length > 0 && (
              <div>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--primary)', marginBottom: '4px' }}>Usuarios</div>
                {results.users.map(u => (
                  <Link key={u.id} href={`/profile/${u.id}`} onClick={onClose} style={{
                    display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 8px', borderRadius: '6px',
                    textDecoration: 'none', color: 'var(--text)', fontSize: '0.85rem',
                  }}
                    onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                    onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <div style={{
                      width: '28px', height: '28px', borderRadius: '50%',
                      background: u.avatarUrl ? `url(${u.avatarUrl}) center/cover` : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '0.75rem', fontWeight: 'bold',
                    }}>
                      {!u.avatarUrl && u.username.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600 }}>{u.displayName || u.username}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>@{u.username}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {results.guilds.length > 0 && (
              <div>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#38bdf8', marginBottom: '4px' }}>Gremios</div>
                {results.guilds.map(g => (
                  <Link key={g.id} href={`/guilds/${g.id}`} onClick={onClose} style={{
                    display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 8px', borderRadius: '6px',
                    textDecoration: 'none', color: 'var(--text)', fontSize: '0.85rem',
                  }}
                    onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                    onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <div style={{
                      width: '28px', height: '28px', borderRadius: '6px',
                      background: g.logoUrl ? `url(${g.logoUrl}) center/cover` : 'linear-gradient(135deg, #38bdf8, #8b5cf6)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '0.75rem', fontWeight: 'bold',
                    }}>
                      {!g.logoUrl && g.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600 }}>{g.name}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{g._count?.members || 0} miembros</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {results.hashtags.length > 0 && (
              <div>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#c084fc', marginBottom: '6px' }}>Hashtags / Tendencias</div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {results.hashtags.map(h => (
                    <Link
                      key={h.id}
                      href={`/?tag=${encodeURIComponent(h.name)}`}
                      onClick={onClose}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        padding: '5px 12px', borderRadius: '999px',
                        background: 'rgba(139,92,246,0.14)', border: '1px solid rgba(139,92,246,0.3)',
                        color: '#c4b5fd', textDecoration: 'none', fontSize: '0.8rem', fontWeight: 700,
                      }}
                    >
                      <span>#{h.name}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', fontWeight: 600 }}>
                        {h._count?.posts || 0}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {results.posts.length > 0 && (
              <div>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#4caf50', marginBottom: '4px' }}>Publicaciones</div>
                {results.posts.map(p => (
                  <Link key={p.id} href={`/feed?post=${p.id}`} onClick={onClose} style={{
                    display: 'block', padding: '6px 8px', borderRadius: '6px',
                    textDecoration: 'none', color: 'var(--text)', fontSize: '0.82rem',
                  }}
                    onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                    onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.75rem' }}>@{p.user.username}: </span>
                    <span>{p.content}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
        <div style={{
          marginTop: '10px',
          paddingTop: '8px',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
          fontSize: '0.7rem',
          color: 'var(--text-muted)',
        }}>
          <span>↑↓ navegar · Enter abrir · Esc cerrar</span>
          <span>Atajo: Ctrl+K o /</span>
        </div>
      </div>
    </div>
  );
}

// ==========================================================================
// Notifications & Direct Messages Popovers
// ==========================================================================
function NotificationsDropdown({ unreadCount }: { unreadCount: number }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleToggle = async () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && user) {
      setLoading(true);
      try {
        const data = await apiFetch('/notifications?limit=10', {});
        setNotifs(Array.isArray(data) ? data : []);
      } catch {} finally {
        setLoading(false);
      }
    }
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={handleToggle}
        style={{
          padding: '7px', borderRadius: '8px', border: 'none',
          background: open ? 'rgba(255,255,255,0.06)' : 'transparent',
          color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex',
          transition: 'all 0.15s', position: 'relative',
        }}
        title="Notificaciones"
      >
        {Icons.bell}
        {unreadCount > 0 && (
          <span style={{
            position: 'absolute', top: '2px', right: '2px',
            minWidth: '16px', height: '16px', borderRadius: '8px',
            background: 'var(--primary)', color: '#fff', fontSize: '0.6rem',
            fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '0 4px', boxShadow: '0 0 6px var(--primary-glow)',
          }}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, marginTop: '8px',
          width: 'min(380px, calc(100vw - 24px))', zIndex: 1000,
          background: 'rgba(18,15,30,0.98)', backdropFilter: 'blur(24px)', border: '1px solid rgba(168,85,247,0.25)', borderRadius: '16px',
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)', padding: '12px',
          animation: 'slideDown 0.15s ease',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', paddingBottom: '8px', borderBottom: '1px solid rgba(255,255,255,0.08)', gap: '8px' }}>
            <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              Notificaciones
              {unreadCount > 0 && (
                <span style={{
                  fontSize: '0.68rem', fontWeight: 700, color: '#fff',
                  background: 'rgba(168,85,247,0.35)', border: '1px solid rgba(168,85,247,0.5)',
                  borderRadius: '999px', padding: '1px 7px', lineHeight: 1.4,
                }}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </span>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexShrink: 0 }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const prevNotifs = notifs;
                    setNotifs(prev => prev.map(item => ({ ...item, read: true })));
                    window.dispatchEvent(new CustomEvent('notifications-read', { detail: { all: true } }));
                    try {
                      await apiFetch('/notifications/read-all', { method: 'PUT' });
                    } catch {
                      setNotifs(prevNotifs);
                    } finally {
                      window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
                    }
                  }}
                  style={{
                    background: 'none', border: 'none', color: '#38bdf8',
                    fontSize: '0.72rem', cursor: 'pointer', fontWeight: 700, padding: 0,
                    whiteSpace: 'nowrap',
                  }}
                >
                  ✓ Marcar todas leídas
                </button>
              )}
              <Link href="/notifications" onClick={() => setOpen(false)} style={{ fontSize: '0.75rem', color: 'var(--primary)', textDecoration: 'none', fontWeight: 600, whiteSpace: 'nowrap' }}>
                Ver todas →
              </Link>
            </div>
          </div>

          {loading ? (
            <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cargando...</div>
          ) : notifs.length === 0 ? (
            <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Sin notificaciones recientes</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '420px', overflowY: 'auto', paddingRight: '2px' }}>
              {notifs.map(n => {
                const isGift = n.type === 'STARDUST_RECEIVED' || n.type === 'GIFT_PLAN_RECEIVED' || n.title?.includes('Regalo') || n.title?.includes('Polvo Estelar');
                const isPendingGift = isGift && Boolean(n.referenceId?.startsWith('GIFT_PENDING:'));
                return (
                <div
                  key={n.id}
                  onClick={async () => {
                    setOpen(false);
                    if (isGift) {
                      // Pending escrow gifts are only marked read once opened & claimed
                      if (!isPendingGift && !n.read) {
                        setNotifs(prev => prev.map(item => item.id === n.id ? { ...item, read: true } : item));
                        window.dispatchEvent(new CustomEvent('notifications-read', { detail: { delta: -1 } }));
                        await apiFetch(`/notifications/${n.id}/read`, { method: 'PUT' }).catch(() => {});
                        window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
                      }
                      window.dispatchEvent(new CustomEvent('open-gift-envelope', { detail: n }));
                    } else {
                      if (!n.read) {
                        setNotifs(prev => prev.map(item => item.id === n.id ? { ...item, read: true } : item));
                        window.dispatchEvent(new CustomEvent('notifications-read', { detail: { delta: -1 } }));
                        await apiFetch(`/notifications/${n.id}/read`, { method: 'PUT' }).catch(() => {});
                        window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
                      }
                      const type = (n.type || '').toUpperCase();
                      const ref = n.referenceId;
                      let link: string | null = null;
                      if (type.includes('FOLLOW') || type.includes('FRIEND') || type.includes('REFERRAL')) {
                        link = ref ? `/profile/${ref}` : '/feed';
                      } else if (type.includes('LIKE') || type.includes('COMMENT') || type.includes('MENTION')) {
                        link = ref ? `/feed?post=${ref}` : '/feed';
                      } else if (type.includes('EVENT')) {
                        link = ref ? `/events/${ref}` : '/events';
                      } else if (type.includes('GUILD')) {
                        link = ref ? `/guilds/${ref}` : '/guilds';
                      } else if (type.includes('DM')) {
                        link = '/chat';
                      } else if (type.includes('VTUBER')) {
                        link = '/vtuber-profile';
                      } else if (type.includes('STREAMER')) {
                        link = '/streamer-profile';
                      } else if (type.includes('COMMISSION')) {
                        link = '/commissions';
                      } else if (type.includes('PET') || type.includes('STARDUST')) {
                        link = '/inventory';
                      } else if (ref) {
                        link = `/feed?post=${ref}`;
                      }

                      if (link) {
                        router.push(link);
                      } else {
                        router.push('/notifications');
                      }
                    }
                  }}
                  style={{
                    padding: '9px 10px', borderRadius: '10px', cursor: 'pointer',
                    background: isPendingGift ? 'rgba(251,191,36,0.1)' : n.read ? 'transparent' : 'rgba(139,92,246,0.1)',
                    border: isPendingGift ? '1px solid rgba(251,191,36,0.3)' : '1px solid rgba(255,255,255,0.03)',
                    transition: 'all 0.15s',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
                  onMouseLeave={e => (e.currentTarget.style.background = isPendingGift ? 'rgba(251,191,36,0.1)' : n.read ? 'transparent' : 'rgba(139,92,246,0.1)')}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                    <div style={{
                      width: '32px', height: '32px', borderRadius: '50%',
                      background: n.read ? 'rgba(255,255,255,0.05)' : 'rgba(168,85,247,0.18)',
                      color: n.read ? 'var(--text-muted)' : '#c084fc',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      marginTop: '2px',
                      border: n.read ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(168,85,247,0.35)',
                    }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                      </svg>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                        <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#fff', wordBreak: 'break-word', lineHeight: 1.3 }}>{n.title}</div>
                        {isPendingGift ? (
                          <span style={{
                            fontSize: '0.62rem', fontWeight: 800, color: '#000',
                            background: 'linear-gradient(135deg, #fbbf24, #f59e0b)',
                            padding: '1px 6px', borderRadius: '999px', flexShrink: 0,
                          }}>
                            🎁 Sin abrir
                          </span>
                        ) : !n.read && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, marginTop: '1px' }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#c084fc', boxShadow: '0 0 6px #c084fc' }} />
                            <button
                              type="button"
                              title="Marcar como leída"
                              onClick={async (e) => {
                                e.stopPropagation();
                                setNotifs(prev => prev.map(item => item.id === n.id ? { ...item, read: true } : item));
                                window.dispatchEvent(new CustomEvent('notifications-read', { detail: { delta: -1 } }));
                                try {
                                  await apiFetch(`/notifications/${n.id}/read`, { method: 'PUT' });
                                } catch {
                                  setNotifs(prev => prev.map(item => item.id === n.id ? { ...item, read: false } : item));
                                } finally {
                                  window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
                                }
                              }}
                              style={{
                                background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)',
                                color: '#38bdf8', borderRadius: '6px', width: '20px', height: '20px',
                                fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                              }}
                            >
                              ✓
                            </button>
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.4, marginTop: '2px' }}>{n.message}</div>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MessagesDropdown({ dmUnreadCount }: { dmUnreadCount: number }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [convs, setConvs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleToggle = async () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && user) {
      setLoading(true);
      try {
        const data = await apiFetch('/dm/conversations', {});
        setConvs((data || []).slice(0, 5));
      } catch {} finally {
        setLoading(false);
      }
    }
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={handleToggle}
        style={{
          padding: '7px', borderRadius: '8px', border: 'none',
          background: open ? 'rgba(255,255,255,0.06)' : 'transparent',
          color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex',
          transition: 'all 0.15s', position: 'relative',
        }}
        title="Mensajes Directos"
      >
        {Icons.message}
        {dmUnreadCount > 0 && (
          <span style={{
            position: 'absolute', top: '2px', right: '2px',
            minWidth: '16px', height: '16px', borderRadius: '8px',
            background: 'var(--secondary)', color: '#fff', fontSize: '0.6rem',
            fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '0 4px', boxShadow: '0 0 6px rgba(255,0,127,0.5)',
          }}>
            {dmUnreadCount > 99 ? '99+' : dmUnreadCount}
          </span>
        )}
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, marginTop: '8px',
          width: '320px', zIndex: 1000,
          background: 'rgba(20,20,32,0.97)', backdropFilter: 'blur(20px)',
          border: '1px solid rgba(255,255,255,0.12)', borderRadius: '16px',
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)', padding: '12px',
          animation: 'slideDown 0.15s ease',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', paddingBottom: '8px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
            <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#fff' }}>Bandeja de Entrada</span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {dmUnreadCount > 0 && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      await apiFetch('/dm/read-all', { method: 'POST' });
                      window.dispatchEvent(new CustomEvent('dm-read'));
                    } catch {}
                  }}
                  style={{
                    background: 'none', border: 'none', color: '#38bdf8',
                    fontSize: '0.72rem', cursor: 'pointer', fontWeight: 700,
                  }}
                >
                  ✓ Leídos
                </button>
              )}
              <Link href="/chat" onClick={() => setOpen(false)} style={{ fontSize: '0.75rem', color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}>
                Ver chat →
              </Link>
            </div>
          </div>

          {loading ? (
            <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cargando chats...</div>
          ) : convs.length === 0 ? (
            <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>No tienes conversaciones recientes</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {convs.map(c => {
                const other = c.senderId === user?.id ? c.receiver : c.sender;
                const name = other.displayName || other.vtuberProfile?.displayName || other.username;
                return (
                  <div
                    key={c.id}
                    onClick={async () => {
                      setOpen(false);
                      try {
                        await apiFetch(`/dm/conversations/${other.id}/read`, { method: 'POST' });
                        window.dispatchEvent(new CustomEvent('dm-read'));
                      } catch {}
                      router.push(`/chat?user=${other.id}`);
                    }}
                    style={{
                      padding: '8px 10px', borderRadius: '10px', cursor: 'pointer',
                      background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.03)',
                      display: 'flex', alignItems: 'center', gap: '10px',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.02)')}
                  >
                    <UserAvatar src={other.avatarUrl || other.vtuberProfile?.avatarUrl} alt={name} size={34} user={other} userId={other.id} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#fff' }}>{name}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.content}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ==========================================================================
// Quick Create Dropdown (Post, Event, Guild)
// ==========================================================================
function CreateDropdown({ closeMenu }: { closeMenu?: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const canCreate = hasAnyRole(user?.role, ['VTUBER', 'STREAMER', 'MAID', 'ADMIN', 'MODERATOR', 'STAFF', 'MOD', 'OWNER']);

  const actions = [
    { icon: Icons.write, label: 'Nueva Publicación', href: '/', color: 'var(--primary)' },
    ...(canCreate ? [
      { icon: Icons.calendar, label: 'Nuevo Evento', href: '/events/create', color: 'var(--accent)' },
      { icon: Icons.shield, label: 'Nuevo Gremio', href: '/guilds/create', color: 'var(--success)' },
    ] : []),
  ];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          padding: '7px', borderRadius: '8px', border: 'none',
          background: open ? 'var(--primary-subtle)' : 'transparent',
          color: open ? 'var(--primary)' : 'var(--text-muted)',
          cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '2px',
          transition: 'all 0.15s',
        }}
        onMouseEnter={e => { if (!open) { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'var(--text)'; } }}
        onMouseLeave={e => { if (!open) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; } }}
        title="Crear"
      >
        {Icons.plus}
        <span style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', display: 'inline-flex' }}>
          {Icons.chevronDown}
        </span>
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: '0', marginTop: '6px',
          minWidth: '200px', zIndex: 100,
          background: 'rgba(20,20,30,0.96)', backdropFilter: 'blur(16px)',
          border: '1px solid var(--glass-border)', borderRadius: '12px',
          padding: '6px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          animation: 'slideDown 0.15s ease',
        }}>
          {actions.map(action => (
            <Link key={action.href} href={action.href}
              onClick={() => { setOpen(false); closeMenu?.(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                padding: '10px 12px', borderRadius: '8px', textDecoration: 'none',
                color: 'var(--text)', fontSize: '0.85rem', fontWeight: 500,
                transition: 'background 0.12s',
              }}
              onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
              onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
            >
              <span style={{ color: action.color, display: 'inline-flex' }}>{action.icon}</span>
              <span>{action.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// ==========================================================================
// User Menu Dropdown
// ==========================================================================
function UserMenu({ closeMenu, equippedBadge }: { closeMenu?: () => void; equippedBadge: { icon: string; label: string } | null }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (!user) return null;

  const avatarUrl = user.avatarUrl || user.vtuberProfile?.avatarUrl || (user as any).streamerProfile?.avatarUrl || '';
  const displayName = user.displayName || user.vtuberProfile?.displayName || (user as any).streamerProfile?.displayName || user.username;

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        title={displayName}
        style={{
          padding: 0, border: 'none', background: 'none', cursor: 'pointer',
          display: 'inline-flex', flexShrink: 0, borderRadius: '50%',
          outline: open ? '2px solid #d4a030' : '2px solid transparent',
          outlineOffset: '2px',
          boxShadow: open ? '0 0 12px rgba(212,160,48,0.4)' : 'none',
          transition: 'all 0.2s ease',
        }}
      >
        <UserAvatar
          src={avatarUrl}
          alt={displayName}
          user={user}
          size={34}
        />
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: '0', marginTop: '8px',
          width: '235px', zIndex: 100,
          background: 'rgba(18, 16, 23, 0.96)', backdropFilter: 'blur(20px)',
          border: '1px solid rgba(212, 160, 48, 0.25)', borderRadius: '16px',
          padding: '8px', boxShadow: '0 12px 40px rgba(0, 0, 0, 0.6), 0 0 20px rgba(212, 160, 48, 0.1)',
          animation: 'slideDown 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
        }}>
          {/* User Profile Header */}
          <div style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, rgba(212, 160, 48, 0.12), rgba(139, 92, 246, 0.08))',
            border: '1px solid rgba(212, 160, 48, 0.2)',
            marginBottom: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}>
            <UserAvatar src={avatarUrl} alt={displayName} user={user} size={36} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#f5e6d3', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span>{displayName}</span>
                {equippedBadge && (
                  <span title={`Insignia: ${equippedBadge.label}`} style={{ fontSize: '0.9rem' }}>
                    {equippedBadge.icon}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.72rem', color: '#b8a898', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                @{user.username}
              </div>
            </div>
          </div>

          {/* Nav Items */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Link href={`/profile/${user.id}`} onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(212,160,48,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#d4a030', display: 'inline-flex' }}>{Icons.user}</span>
              <span>Mi Perfil</span>
            </Link>

            <Link
              href={hasExactRole(user.role, ['VTUBER']) ? "/vtuber-profile" : hasExactRole(user.role, ['STREAMER']) ? "/streamer-profile" : hasExactRole(user.role, ['ARTIST']) ? "/artist-studio" : hasExactRole(user.role, ['MAID']) ? "/hoshizora-maid" : "/settings"}
              onClick={() => setOpen(false)}
              style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(168,85,247,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#a855f7', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </span>
              <span>{hasExactRole(user.role, ['VTUBER']) ? 'Perfil VTuber' : hasExactRole(user.role, ['STREAMER']) ? 'Perfil Streamer' : hasExactRole(user.role, ['ARTIST']) ? 'Estudio Artista' : hasExactRole(user.role, ['MAID']) ? 'Hoshizora Maid' : 'Configuración'}</span>
            </Link>

            <Link href="/commissions" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(167,139,250,0.12)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#a78bfa', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19l7-7 3 3-7 7-3-3z" />
                  <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
                  <path d="M2 2l7.586 7.586" />
                  <circle cx="11" cy="11" r="2" />
                </svg>
              </span>
              <span>Comisiones</span>
            </Link>

            <Link href="/dashboard" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(59,130,246,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#3b82f6', display: 'inline-flex' }}>{Icons.grid}</span>
              <span>Dashboard</span>
            </Link>

            <Link href="/estelar-forge" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(139,92,246,0.12)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#8b5cf6', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>Estelar Forge</span>
                <span style={{ fontSize: '9px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', background: 'var(--primary)', color: '#fff' }}>OBS</span>
              </span>
            </Link>

            <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />

            <Link href="/achievements" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(234,179,8,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#eab308', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="7" /><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" />
                </svg>
              </span>
              <span>Logros y Trofeos</span>
            </Link>

            <Link href="/invitar" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#10b981', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/>
                </svg>
              </span>
              <span>✦ Invitar (Gana Nitro)</span>
            </Link>

            <Link href="/pass" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(56,189,248,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#38bdf8', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="#38bdf8" stroke="#38bdf8" strokeWidth="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              </span>
              <span>Pase Estelar</span>
            </Link>

            <Link href="/premium" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(245,158,11,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#f59e0b', display: 'inline-flex' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>
              </span>
              <span>Planes Premium</span>
            </Link>

            <Link href="/shop" onClick={() => setOpen(false)} style={menuItemStyle}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(245,158,11,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
              <span style={{ color: '#f59e0b', display: 'inline-flex' }}>{Icons.shop}</span>
              <span>Observatorio Estelar</span>
            </Link>

            {canAccessAdminPanel(user.role) && (
              <>
                <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />
                <Link href="/admin" onClick={() => setOpen(false)} style={menuItemStyle}
                  onMouseOver={e => { e.currentTarget.style.background = 'rgba(236,72,153,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
                  onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}>
                  <span style={{ color: '#ec4899', display: 'inline-flex' }}>{Icons.trending}</span>
                  <span style={{ color: '#ec4899', fontWeight: 700 }}>{isAdminRole(user.role) ? 'Panel Admin' : canModerateContent(user.role) ? 'Panel Moderación' : 'Panel Soporte'}</span>
                </Link>
              </>
            )}

            <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />

            <button
              onClick={() => { setOpen(false); logout(); closeMenu?.(); }}
              style={{
                ...menuItemStyle, border: 'none', background: 'transparent', width: '100%',
                cursor: 'pointer', color: '#ef4444', fontWeight: 600,
              }}
              onMouseOver={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.1)'; e.currentTarget.style.transform = 'translateX(3px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.transform = 'translateX(0)'; }}
            >
              <span style={{ display: 'inline-flex' }}>{Icons.logout}</span>
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const menuItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  padding: '8px 12px',
  borderRadius: '8px',
  textDecoration: 'none',
  color: '#f5e6d3',
  fontSize: '0.85rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  transition: 'all 0.15s ease',
};

// ==========================================================================
// AuthNav — redesigned with unique icons, no sidebar duplicates
// ==========================================================================
function AuthNav({
  closeMenu,
  isMobile,
  unreadCount,
  dmUnreadCount,
  equippedBadge,
  onOpenSearch,
  onOpenStardust,
  theme,
  toggleTheme,
}: {
  closeMenu?: () => void;
  isMobile?: boolean;
  unreadCount: number;
  dmUnreadCount: number;
  equippedBadge: { icon: string; label: string } | null;
  onOpenSearch: () => void;
  onOpenStardust: () => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
}) {
  const { user, logout } = useAuth();

  const iconBtn: React.CSSProperties = {
    padding: '7px', borderRadius: '8px', border: 'none',
    background: 'transparent', color: 'var(--text-muted)',
    cursor: 'pointer', display: 'inline-flex',
    transition: 'all 0.15s', position: 'relative',
  };

  const mobileLink: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '10px',
    padding: '10px 12px', borderRadius: '8px', textDecoration: 'none',
    color: 'var(--text)', fontSize: '0.85rem', fontWeight: 500,
  };

  if (user) {
    // Mobile mode: renders vertical nav list (shown inside hamburger menu)
    if (isMobile) {
      return (
        <>
          <button onClick={() => { onOpenSearch(); closeMenu?.(); }} style={{
            ...mobileLink, border: 'none', background: 'transparent', width: '100%', cursor: 'pointer',
            color: 'var(--text-muted)',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'var(--text)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          >
            <span style={{ display: 'inline-flex', color: 'var(--text-muted)' }}>{Icons.search}</span>
            <span>Buscar</span>
          </button>

          <div style={{ marginBottom: '6px' }}>
            <StardustCardButton
              isMobile
              onClick={() => { onOpenStardust(); closeMenu?.(); }}
            />
          </div>

          {[
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>, label: 'Pase Estelar', href: '/pass' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 20h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2z"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M9 13h6"/><path d="M9 17h6"/></svg>, label: 'Inventario', href: '/inventory' },
            { icon: <Sparkles size={18} color="#c084fc" />, label: 'Planes VIP', href: '/premium' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>, label: 'Noticias & Novedades', href: '/news' },
            { icon: <Calendar size={18} />, label: 'Eventos', href: '/events' },
            { icon: <Shield size={18} />, label: 'Gremios', href: '/guilds' },
            { icon: <Users size={18} />, label: 'VTubers', href: '/vtubers' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/></svg>, label: 'Streamers', href: '/streamers' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>, label: 'Comisiones', href: '/artists' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>, label: '✦ Estelar Forge (OBS)', href: '/estelar-forge' },
            { icon: <MessageCircle size={18} />, label: 'Chat', href: '/chat', badge: dmUnreadCount > 0 ? dmUnreadCount : undefined },
            { icon: <ShoppingBag size={18} />, label: 'Observatorio Estelar', href: '/shop' },
            { icon: <Award size={18} />, label: 'Ranking', href: '/leaderboard' },
            { icon: <Award size={18} />, label: '✦ Invitar (Gana Nitro)', href: '/invitar' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>, label: 'Recompensas', href: '/daily-rewards' },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/></svg>, label: 'Ruleta', href: '/roulette' },
            { icon: <BarChart size={18} />, label: 'Dashboard', href: '/dashboard' },
            { icon: <Bell size={18} />, label: 'Notificaciones', href: '/notifications', badge: unreadCount > 0 ? unreadCount : undefined },
            { icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>, label: 'Hoshizora Maid', href: '/hoshizora-maid' },
          ].map(link => (
            <Link key={link.href} href={link.href} onClick={closeMenu} style={mobileLink}>
              <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}>{link.icon}</span>
              <span>{link.label}</span>
              {link.badge !== undefined && link.badge > 0 && (
                <span style={{
                  marginLeft: 'auto', background: 'var(--primary)', color: '#fff',
                  fontSize: '0.65rem', fontWeight: 700, padding: '1px 7px', borderRadius: '10px',
                }}>
                  {link.badge > 99 ? '99+' : link.badge}
                </span>
              )}
            </Link>
          ))}

          <div style={{ height: '1px', background: 'var(--glass-border)', margin: '4px 0' }} />

          <button
            type="button"
            onClick={() => toggleTheme()}
            style={{
              ...mobileLink, border: 'none', background: 'transparent', width: '100%', cursor: 'pointer',
              color: 'var(--text-secondary)',
            }}
          >
            <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}>
              {theme === 'dark' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                </svg>
              )}
            </span>
            <span>{theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}</span>
          </button>

          {canAccessAdminPanel(user.role) && (
            <Link href="/admin" onClick={closeMenu} style={{ ...mobileLink, color: 'var(--primary)', fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}><Settings size={18} color="var(--primary)" /></span>
              <span>{isAdminRole(user.role) ? 'Panel Admin' : canModerateContent(user.role) ? 'Panel Moderación' : 'Panel Soporte'}</span>
            </Link>
          )}

          <Link href={`/profile/${user.id}`} onClick={closeMenu} style={mobileLink}>
            <UserAvatar
              src={user.avatarUrl || user.vtuberProfile?.avatarUrl || (user as any).streamerProfile?.avatarUrl}
              alt={user.username}
              size={20}
              user={user}
              userId={user.id}
            />
            <span>Mi Perfil</span>
          </Link>

          <Link
            href={hasExactRole(user.role, ['VTUBER']) ? "/vtuber-profile" : hasExactRole(user.role, ['STREAMER']) ? "/streamer-profile" : hasExactRole(user.role, ['ARTIST']) ? "/artist-studio" : hasExactRole(user.role, ['MAID']) ? "/hoshizora-maid" : "/settings"}
            onClick={closeMenu}
            style={mobileLink}
          >
            <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center', color: 'var(--text-muted)' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </span>
            <span>{hasExactRole(user.role, ['VTUBER']) ? 'Perfil VTuber' : hasExactRole(user.role, ['STREAMER']) ? 'Perfil Streamer' : hasExactRole(user.role, ['ARTIST']) ? 'Estudio Artista' : hasExactRole(user.role, ['MAID']) ? 'Hoshizora Maid' : 'Configuración'}</span>
          </Link>

          <Link href="/commissions" onClick={closeMenu} style={mobileLink}>
            <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center', color: '#a78bfa' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19l7-7 3 3-7 7-3-3z" />
                <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
                <path d="M2 2l7.586 7.586" />
                <circle cx="11" cy="11" r="2" />
              </svg>
            </span>
            <span>Mis Comisiones</span>
          </Link>

          <button onClick={() => { logout(); closeMenu?.(); }} style={{
            ...mobileLink, border: 'none', background: 'transparent', width: '100%', cursor: 'pointer',
            color: 'var(--error)',
          }}>
            <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}><LogOut size={18} /></span>
            <span>Cerrar Sesión</span>
          </button>
        </>
      );
    }

    // Desktop mode: horizontal icon bar
    return (
      <>
        <StardustCardButton
          onClick={onOpenStardust}
        />

        <button
          onClick={onOpenSearch}
          style={iconBtn}
          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'var(--text)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          title="Buscar (Ctrl+K)"
          aria-label="Buscar en la plataforma"
        >
          {Icons.search}
        </button>

        {/* Theme Toggle (Dark / Light) */}
        <button
          onClick={toggleTheme}
          style={iconBtn}
          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'var(--text)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          aria-label="Cambiar tema de color"
        >
          {theme === 'dark' ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
            </svg>
          )}
        </button>

        <MessagesDropdown dmUnreadCount={dmUnreadCount} />
        <NotificationsDropdown unreadCount={unreadCount} />

        {/* Hoshizora Maid — Café link */}
        <Link href="/hoshizora-maid" style={{ ...iconBtn, textDecoration: 'none' }}
          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(212,160,48,0.12)'; e.currentTarget.style.color = '#d4a030'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          title="Hoshizora Maid Café"
          aria-label="Hoshizora Maid Café"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/>
            <line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>
          </svg>
        </Link>

        <div style={{ width: '1px', height: '20px', background: 'var(--glass-border)', margin: '0 4px' }} />

        <CreateDropdown closeMenu={closeMenu} />
        <UserMenu closeMenu={closeMenu} equippedBadge={equippedBadge} />
      </>
    );
  }

  // Non-authenticated
  if (isMobile) {
    return (
      <>
        {PUBLIC_NAV_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={closeMenu}
            style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '10px 12px', minHeight: '44px', boxSizing: 'border-box',
              borderRadius: '8px', textDecoration: 'none',
              color: 'var(--text-primary)', fontSize: '0.88rem', fontWeight: 500,
            }}
          >
            <span>{item.label}</span>
          </Link>
        ))}
        <div style={{ height: '1px', background: 'var(--glass-border)', margin: '6px 0' }} />
        <button onClick={() => { onOpenSearch(); closeMenu?.(); }} style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
          padding: '10px 12px', minHeight: '44px', boxSizing: 'border-box',
          borderRadius: '8px', border: 'none',
          background: 'transparent', color: 'var(--text-secondary)', fontSize: '0.88rem', fontWeight: 500, cursor: 'pointer',
        }}>
          <span style={{ display: 'inline-flex' }}>{Icons.search}</span>
          <span>Buscar</span>
        </button>
        <button type="button" onClick={() => toggleTheme()} style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
          padding: '10px 12px', minHeight: '44px', boxSizing: 'border-box',
          borderRadius: '8px', border: 'none',
          background: 'transparent', color: 'var(--text-secondary)', fontSize: '0.88rem', fontWeight: 500, cursor: 'pointer',
        }}>
          <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}>
            {theme === 'dark' ? '☀️' : '🌙'}
          </span>
          <span>{theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
        <Link href="/login" onClick={closeMenu} style={{
          display: 'flex', alignItems: 'center', gap: '10px',
          padding: '10px 12px', minHeight: '44px', boxSizing: 'border-box',
          borderRadius: '8px', textDecoration: 'none',
          color: 'var(--text-primary)', fontSize: '0.88rem', fontWeight: 600,
          border: '1px solid rgba(255,255,255,0.12)', marginTop: '4px',
        }}>
          <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}><Key size={18} /></span>
          <span>Iniciar Sesión</span>
        </Link>
        <Link href="/register" onClick={closeMenu} style={{
          display: 'flex', alignItems: 'center', gap: '10px',
          padding: '10px 12px', minHeight: '44px', boxSizing: 'border-box',
          borderRadius: '8px', textDecoration: 'none',
          color: '#fff', fontSize: '0.88rem', fontWeight: 700,
          background: 'var(--primary)', marginTop: '4px',
        }}>
          <span style={{ display: 'inline-flex', width: '20px', justifyContent: 'center' }}><Sparkles size={18} color="#fff" /></span>
          <span>Unirse al Gremio</span>
        </Link>
      </>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '2px', marginRight: '6px' }}>
        {PUBLIC_NAV_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={closeMenu}
            style={{
              color: item.href === '/premium' ? '#fbbf24' : 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: item.href === '/premium' ? 700 : 500,
              textDecoration: 'none',
              padding: '6px 9px',
              borderRadius: '6px',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; e.currentTarget.style.color = item.href === '/premium' ? '#fde68a' : '#fff'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = item.href === '/premium' ? '#fbbf24' : 'var(--text-secondary)'; }}
          >
            {item.label}
          </Link>
        ))}
      </div>

      <button onClick={onOpenSearch} style={{
        padding: '6px 10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)',
        background: 'rgba(255,255,255,0.04)', color: 'var(--text-secondary)',
        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px',
        fontSize: '0.75rem', transition: 'all 0.15s',
      }}
        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = '#fff'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
        title="Buscar (Ctrl+K o /)"
      >
        {Icons.search}
        <span style={{ opacity: 0.75, fontSize: '0.7rem' }}>Ctrl+K</span>
      </button>

      <div style={{ width: '1px', height: '20px', background: 'var(--glass-border)', margin: '0 8px' }} />

      <Link href="/login" style={{
        color: 'var(--text-primary)', fontSize: '0.82rem', fontWeight: 600,
        textDecoration: 'none', padding: '6px 12px', borderRadius: '6px',
        border: '1px solid rgba(255,255,255,0.14)', transition: 'all 0.2s ease',
        whiteSpace: 'nowrap',
      }} onClick={closeMenu}
        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.28)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.14)'; }}>
        Iniciar Sesión
      </Link>
      <Link href="/register" style={{
        padding: '6px 16px', fontSize: '0.82rem', fontWeight: 700,
        borderRadius: '6px', background: 'var(--primary)', color: '#fff', textDecoration: 'none',
        transition: 'all 0.2s ease', whiteSpace: 'nowrap',
      }} onClick={closeMenu}
        onMouseEnter={e => { e.currentTarget.style.background = 'var(--primary-hover)'; e.currentTarget.style.boxShadow = '0 2px 10px rgba(139,92,246,0.3)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.boxShadow = 'none'; }}>
        Unirse
      </Link>
    </>
  );
}

// ==========================================================================
// Navbar (shell with scroll effect)
// NOTE: AuthNav returns RAW buttons/icons (no wrapper classes).
// Navbar wraps them in desktopNav / mobileMenu for proper CSS layout.
// ==========================================================================
export default function Navbar() {
  const { user, isLoading } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showStardustModal, setShowStardustModal] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const { unreadCount, dmUnreadCount, equippedBadge } = useNavbarState(user, isLoading);

  const [globalGiftData, setGlobalGiftData] = useState<GiftData | null>(null);
  const [showGlobalEnvelope, setShowGlobalEnvelope] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem('gremio_theme') as 'dark' | 'light' | null;
    if (saved) {
      setTheme(saved);
      document.documentElement.setAttribute('data-theme', saved);
    }
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('gremio_theme', nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setShowSearch(prev => !prev);
      }
    };
    const handleOpenSearch = () => setShowSearch(true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('open-global-search', handleOpenSearch);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('open-global-search', handleOpenSearch);
    };
  }, []);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleGiftEvent = (e: any) => {
      if (e.detail) {
        const notif = e.detail;
        const isPendingGift = Boolean(notif.referenceId?.startsWith('GIFT_PENDING:'));
        let senderName = 'Amigo Estelar';
        let amount: string | number | undefined;
        let message: string | undefined;

        if (isPendingGift && notif.referenceId) {
          try {
            const parsed = JSON.parse(notif.referenceId.slice('GIFT_PENDING:'.length));
            if (parsed?.senderUsername) senderName = parsed.senderUsername;
            if (parsed?.amount) amount = parsed.amount;
            if (parsed?.message) message = parsed.message;
          } catch {}
        }

        if (senderName === 'Amigo Estelar') {
          const senderMatch = notif.message?.match(/@([a-zA-Z0-9_.-]+)/);
          if (senderMatch) senderName = senderMatch[1];
        }
        if (!message) {
          const msgMatch = notif.message?.match(/:\s*"([^"]+)"/);
          if (msgMatch) message = msgMatch[1];
        }
        if (!amount) {
          const amountMatch = notif.message?.match(/(?:⭐|✦|Stardust)\s*([\d,.]+)/i);
          if (amountMatch) amount = amountMatch[1];
        }

        setGlobalGiftData({
          id: notif.id,
          isAlreadyRead: isPendingGift ? false : notif.read,
          isPendingGift,
          title: notif.title,
          senderName,
          amount,
          message,
          giftType: notif.type === 'GIFT_PLAN_RECEIVED' ? 'PREMIUM' : 'STARDUST',
        });
        setShowGlobalEnvelope(true);
      }
    };
    window.addEventListener('open-gift-envelope' as any, handleGiftEvent);
    return () => window.removeEventListener('open-gift-envelope' as any, handleGiftEvent);
  }, []);

  return (
    <>
      <nav
        className={styles.navbar}
        style={{
          background: scrolled ? 'rgba(13, 13, 13, 0.92)' : 'rgba(13, 13, 13, 0.6)',
          backdropFilter: scrolled ? 'blur(20px)' : 'blur(12px)',
          borderBottom: scrolled ? '1px solid rgba(255,255,255,0.06)' : '1px solid transparent',
          transition: 'background 0.3s ease, backdrop-filter 0.3s ease, border-color 0.3s ease',
        }}
      >
        <div className={styles.navContainer}>
          <Link href="/" className={styles.logo} onClick={() => setMenuOpen(false)}>
            <Image src="/logo.png" alt="Gremio Estelar" width={0} height={0} sizes="100vw" priority style={{ height: '28px', width: 'auto' }} />
          </Link>

          <div className={styles.desktopNav}>
            <ClientOnly fallback={null}>
              <AuthNav
                unreadCount={unreadCount}
                dmUnreadCount={dmUnreadCount}
                equippedBadge={equippedBadge}
                onOpenSearch={() => setShowSearch(true)}
                onOpenStardust={() => setShowStardustModal(true)}
                theme={theme}
                toggleTheme={toggleTheme}
              />
            </ClientOnly>
          </div>

          <div className={styles.mobileQuickActions}>
            <button
              type="button"
              onClick={() => { setMenuOpen(false); setShowSearch(true); }}
              style={{
                padding: '7px', borderRadius: '8px', border: 'none',
                background: 'transparent', color: 'var(--text-muted)',
                cursor: 'pointer', display: 'inline-flex',
              }}
              aria-label="Buscar en la plataforma"
            >
              {Icons.search}
            </button>
            <ClientOnly fallback={null}>
              {user && <NotificationsDropdown unreadCount={unreadCount} />}
            </ClientOnly>
            <button
              className={styles.hamburger}
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Abrir navegación principal"
              aria-expanded={menuOpen}
              style={{ position: 'relative' }}
            >
              <span style={{ transform: menuOpen ? 'rotate(45deg) translate(5px, 5px)' : 'none' }} />
              <span style={{ opacity: menuOpen ? 0 : 1 }} />
              <span style={{ transform: menuOpen ? 'rotate(-45deg) translate(5px, -5px)' : 'none' }} />
              {!menuOpen && dmUnreadCount > 0 && (
                <span style={{
                  position: 'absolute', top: '-2px', right: '-2px',
                  width: '8px', height: '8px', borderRadius: '50%',
                  background: 'var(--secondary)', boxShadow: '0 0 6px rgba(255,0,127,0.6)',
                }} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile: AuthNav renders the mobile menu content directly */}
        {menuOpen && (
          <div className={styles.mobileMenu}>
            <ClientOnly fallback={null}>
              <AuthNav
                isMobile
                closeMenu={() => setMenuOpen(false)}
                unreadCount={unreadCount}
                dmUnreadCount={dmUnreadCount}
                equippedBadge={equippedBadge}
                onOpenSearch={() => setShowSearch(true)}
                onOpenStardust={() => setShowStardustModal(true)}
                theme={theme}
                toggleTheme={toggleTheme}
              />
            </ClientOnly>
          </div>
        )}
      </nav>

      {/* Modals lifted outside mobileMenu so closing the menu doesn't unmount them */}
      {showSearch && <SearchModal onClose={() => setShowSearch(false)} />}
      <StardustStatsModal isOpen={showStardustModal} onClose={() => setShowStardustModal(false)} />

      {/* Global Interactive Gift Envelope Modal */}
      <GiftEnvelopeModal
        isOpen={showGlobalEnvelope}
        onClose={() => setShowGlobalEnvelope(false)}
        giftData={globalGiftData}
        onClaimed={() => {
          window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
        }}
      />
    </>
  );
}
