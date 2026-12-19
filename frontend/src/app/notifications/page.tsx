'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { useRouter } from 'next/navigation';
import ClientOnly from '@/lib/ClientOnly';
import { ShimmerBlock } from '@/components/ui/Skeleton';
import { connectSocket, NOTIFICATION_EVENTS } from '@/lib/socket-client';
import { useToast } from '@/lib/ToastContext';
import GiftEnvelopeModal, { GiftData } from '@/components/ui/GiftEnvelopeModal';

interface Notification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  referenceId: string | null;
  read: boolean;
  createdAt: string;
}

const LIMIT = 30;
type FilterTab = 'ALL' | 'UNREAD' | 'SOCIAL' | 'INTERACTION' | 'STELLAR';

function NotificationsContent() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [totalUnread, setTotalUnread] = useState<number>(0);
  const [showGiftEnvelope, setShowGiftEnvelope] = useState(false);
  const [giftEnvelopeData, setGiftEnvelopeData] = useState<GiftData | null>(null);

  const fetchUnreadTotal = useCallback(async () => {
    try {
      const data = await apiFetch('/notifications/unread-count', {});
      if (typeof data?.count === 'number') setTotalUnread(data.count);
    } catch {}
  }, []);

  const fetchNotifications = useCallback(async (pageNum: number, append = false) => {
    try {
      const data = await apiFetch(`/notifications?limit=${LIMIT}&page=${pageNum}`, {});
      setNotifications(prev => append ? [...prev, ...data] : data);
      if (Array.isArray(data) && data.length < LIMIT) {
        setHasMore(false);
      } else {
        setHasMore(true);
        setPage(pageNum);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al cargar notificaciones');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      fetchNotifications(1);
      fetchUnreadTotal();
    }
  }, [user, isLoading, router, fetchNotifications, fetchUnreadTotal]);

  // Socket listener for real-time notifications
  useEffect(() => {
    if (!user) return;
    let sock: any;
    // Handler con nombre: `off(event)` sin handler borraría los listeners del
    // Navbar en el socket compartido (el contador de notificaciones se rompería).
    const handleNewNotif = (notif: Notification) => {
      setNotifications(prev => [notif, ...prev]);
      setTotalUnread(prev => prev + 1);
      showToast(notif.title, 'info');
    };
    try {
      sock = connectSocket();
      sock.on(NOTIFICATION_EVENTS.NEW, handleNewNotif);
    } catch {}
    return () => {
      if (sock) sock.off(NOTIFICATION_EVENTS.NEW, handleNewNotif);
    };
  }, [user, showToast]);

  const handleMarkAsRead = useCallback(async (id: string) => {
    const target = notifications.find(n => n.id === id);
    const wasUnread = Boolean(target && !target.read);
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, read: true } : n)));
    if (wasUnread) {
      setTotalUnread(prev => Math.max(0, prev - 1));
      window.dispatchEvent(new CustomEvent('notifications-read', { detail: { delta: -1 } }));
    }
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PUT' });
    } catch {
      if (wasUnread) {
        setNotifications(prev => prev.map(n => (n.id === id ? { ...n, read: false } : n)));
      }
      await fetchUnreadTotal();
    } finally {
      window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
    }
  }, [notifications, fetchUnreadTotal]);

  const handleMarkAllAsRead = useCallback(async () => {
    const prevNotifications = notifications;
    const prevUnread = totalUnread;
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setTotalUnread(0);
    window.dispatchEvent(new CustomEvent('notifications-read', { detail: { all: true } }));
    try {
      await apiFetch('/notifications/read-all', { method: 'PUT' });
      showToast('Todas las notificaciones marcadas como leídas', 'success');
    } catch {
      setNotifications(prevNotifications);
      setTotalUnread(prevUnread);
      await fetchUnreadTotal();
    } finally {
      window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
    }
  }, [notifications, totalUnread, fetchUnreadTotal, showToast]);

  const handleDeleteNotification = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = notifications.find(n => n.id === id);
    const wasUnread = Boolean(target && !target.read);
    try {
      await apiFetch(`/notifications/${id}`, { method: 'DELETE' });
      setNotifications(prev => prev.filter(n => n.id !== id));
      if (wasUnread) {
        setTotalUnread(prev => Math.max(0, prev - 1));
        window.dispatchEvent(new CustomEvent('notifications-read', { detail: { delta: -1 } }));
      }
      window.dispatchEvent(new CustomEvent('notifications-read', { detail: { sync: true } }));
    } catch {}
  }, [notifications]);

  const handleClearRead = useCallback(async () => {
    try {
      await apiFetch('/notifications/clear-read', { method: 'DELETE' });
      setNotifications(prev => prev.filter(n => !n.read));
      showToast('Notificaciones leídas eliminadas', 'success');
    } catch {}
  }, [showToast]);

  const handleLoadMore = useCallback(async () => {
    setLoadingMore(true);
    await fetchNotifications(page + 1, true);
  }, [page, fetchNotifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter(n => {
      const normalizedType = (n.type || '').toLowerCase();
      if (activeTab === 'UNREAD') return !n.read;
      if (activeTab === 'SOCIAL') {
        return ['follow', 'friend_request', 'friend_accept', 'referral_join', 'referral_welcome'].includes(normalizedType);
      }
      if (activeTab === 'INTERACTION') {
        return ['like', 'comment', 'mention', 'dm', 'group_dm', 'reaction', 'pet_fed'].includes(normalizedType);
      }
      if (activeTab === 'STELLAR') {
        return [
          'achievement', 'level_up', 'event_attend', 'event_created',
          'guild_joined', 'guild_join_request', 'guild_request_approved', 'guild_request_rejected',
          'vtuber_approved', 'vtuber_rejected', 'vtuber_verified', 'vtuber_request',
          'streamer_request', 'streamer_approved', 'streamer_rejected', 'streamer_verified',
          'stardust_received', 'gift_plan_received', 'admin_stardust_grant', 'stardust_grant', 'stardust_admin_grant', 'system',
        ].includes(normalizedType);
      }
      return true;
    });
  }, [notifications, activeTab]);

  const loadedUnreadCount = useMemo(() => notifications.filter(n => !n.read).length, [notifications]);
  const unreadCount = Math.max(totalUnread, loadedUnreadCount);

  const getNotificationLink = (n: Notification): string | null => {
    const type = (n.type || '').toUpperCase();
    const ref = n.referenceId;

    switch (type) {
      case 'FOLLOW':
      case 'FRIEND_REQUEST':
      case 'FRIEND_ACCEPT':
      case 'REFERRAL_JOIN':
        return ref ? `/profile/${ref}` : (n.userId ? `/profile/${n.userId}` : '/feed');

      case 'LIKE':
      case 'COMMENT':
      case 'MENTION':
      case 'POST_DELETED':
      case 'COMMENT_DELETED':
        return ref ? `/feed?post=${ref}` : '/feed';

      case 'EVENT_ATTEND':
      case 'EVENT_CREATED':
        return ref ? `/events/${ref}` : '/events';

      case 'GUILD_JOINED':
      case 'GUILD_JOIN_REQUEST':
      case 'GUILD_REQUEST_APPROVED':
      case 'GUILD_REQUEST_REJECTED':
        return ref ? `/guilds/${ref}` : '/guilds';

      case 'ACHIEVEMENT':
      case 'LEVEL_UP':
        return '/pass';

      case 'DM':
        return '/chat';

      case 'VTUBER_REQUEST':
        return '/admin/vtuber-requests';

      case 'STREAMER_REQUEST':
        return '/admin/streamer-requests';

      case 'VTUBER_APPROVED':
      case 'VTUBER_REJECTED':
      case 'VTUBER_VERIFIED':
        return '/vtuber-profile';

      case 'STREAMER_APPROVED':
      case 'STREAMER_REJECTED':
      case 'STREAMER_VERIFIED':
        return '/streamer-profile';

      case 'PET_REQUEST_APPROVED':
      case 'PET_REQUEST_REJECTED':
      case 'STARDUST_GRANT':
      case 'STARDUST_ADMIN_GRANT':
        return '/inventory';

      case 'GIFT_PLAN_RECEIVED':
      case 'STARDUST_RECEIVED':
        return '/inventory';

      default:
        if (ref) return `/feed?post=${ref}`;
        return null;
    }
  };

  const getTypeIcon = (type: string) => {
    const icons: Record<string, { icon: React.ReactNode; color: string }> = {
      follow: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6"/><path d="M23 11h-6"/></svg>,
        color: '#38bdf8',
      },
      like: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>,
        color: '#ff4d6a',
      },
      comment: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
        color: '#8b5cf6',
      },
      mention: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>,
        color: '#ec4899',
      },
      achievement: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>,
        color: '#f59e0b',
      },
      level_up: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 18 12 7 1 18"/><polyline points="23 13 12 2 1 13"/></svg>,
        color: '#10b981',
      },
      event_created: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
        color: '#00d4aa',
      },
      guild_joined: {
        icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
        color: '#9b6bff',
      },
    };
    return icons[(type || '').toLowerCase()] || {
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>,
      color: 'var(--primary)',
    };
  };

  return (
    <>
      {/* HEADER BAR */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '2.4rem', fontWeight: 800 }}>Notificaciones</h1>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0 0', fontSize: '0.95rem' }}>
            {unreadCount > 0 ? `Tienes ${unreadCount} notificación${unreadCount !== 1 ? 'es' : ''} sin leer` : 'Estás al día con tus notificaciones'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllAsRead}
              className="btn"
              style={{ padding: '8px 14px', fontSize: '0.82rem', background: 'rgba(139,92,246,0.15)', border: '1px solid rgba(139,92,246,0.3)', color: 'var(--primary)' }}
            >
              ✓ Leer todas
            </button>
          )}

          {notifications.some(n => n.read) && (
            <button
              onClick={handleClearRead}
              style={{
                padding: '8px 14px', fontSize: '0.82rem', borderRadius: '8px',
                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
                color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 0.2s',
              }}
              title="Borrar notificaciones ya leídas"
            >
              Limpiar leídas
            </button>
          )}
        </div>
      </div>

      {/* FILTER TABS */}
      <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px', marginBottom: '20px' }}>
        {[
          { key: 'ALL', label: 'Todas' },
          { key: 'UNREAD', label: `Sin leer ${unreadCount > 0 ? `(${unreadCount})` : ''}` },
          { key: 'SOCIAL', label: 'Social' },
          { key: 'INTERACTION', label: 'Interacciones' },
          { key: 'STELLAR', label: 'Comunidad & Estelar' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as FilterTab)}
            style={{
              padding: '8px 16px',
              borderRadius: '20px',
              border: activeTab === tab.key ? '1px solid var(--primary)' : '1px solid rgba(255,255,255,0.08)',
              background: activeTab === tab.key ? 'rgba(139,92,246,0.18)' : 'rgba(255,255,255,0.03)',
              color: activeTab === tab.key ? 'var(--primary)' : 'var(--text-muted)',
              fontWeight: activeTab === tab.key ? 700 : 500,
              fontSize: '0.82rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.2s ease',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* LIST */}
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="glass" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '16px', borderRadius: '14px' }}>
              <ShimmerBlock width="42px" height="42px" borderRadius="50%" />
              <div style={{ flex: 1 }}>
                <ShimmerBlock width="140px" height="16px" borderRadius="4px" />
                <ShimmerBlock width="80%" height="14px" borderRadius="4px" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="glass" style={{ padding: '40px', textAlign: 'center', color: 'var(--error)', borderRadius: '16px' }}>
          Error: {error}
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="glass" style={{ padding: '50px 20px', textAlign: 'center', color: 'var(--text-muted)', borderRadius: '16px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)', margin: '0 auto 14px' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
          </div>
          No tienes notificaciones en esta categoría.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filteredNotifications.map((n) => {
            const link = getNotificationLink(n);
            const { icon, color } = getTypeIcon(n.type);

            const isGift = n.type === 'STARDUST_RECEIVED' || n.type === 'GIFT_PLAN_RECEIVED' || Boolean(n.title?.includes('Regalo')) || Boolean(n.title?.includes('Polvo Estelar'));
            const isPendingGift = isGift && Boolean(n.referenceId?.startsWith('GIFT_PENDING:'));

            const handleClick = async () => {
              if (isGift) {
                let senderName = 'Amigo Estelar';
                let amount: string | number | undefined;
                let message: string | undefined;

                if (isPendingGift && n.referenceId) {
                  try {
                    const parsed = JSON.parse(n.referenceId.slice('GIFT_PENDING:'.length));
                    if (parsed?.senderUsername) senderName = parsed.senderUsername;
                    if (parsed?.amount) amount = parsed.amount;
                    if (parsed?.message) message = parsed.message;
                  } catch {}
                }

                if (!amount) {
                  const amountMatch = n.message?.match(/(?:⭐|✦|Stardust)\s*([\d,.]+)/i);
                  if (amountMatch) amount = amountMatch[1];
                }
                if (senderName === 'Amigo Estelar') {
                  const senderMatch = n.message?.match(/@([a-zA-Z0-9_.-]+)/);
                  if (senderMatch) senderName = senderMatch[1];
                }
                if (!message) {
                  const msgMatch = n.message?.match(/:\s*"([^"]+)"/);
                  if (msgMatch) message = msgMatch[1];
                }

                // Do NOT mark pending escrow gifts as read before opening the envelope
                if (!isPendingGift && !n.read) await handleMarkAsRead(n.id);

                setGiftEnvelopeData({
                  id: n.id,
                  isAlreadyRead: isPendingGift ? false : n.read,
                  isPendingGift,
                  title: n.title,
                  senderName,
                  amount,
                  message,
                  giftType: n.type === 'GIFT_PLAN_RECEIVED' ? 'PREMIUM' : 'STARDUST',
                });
                setShowGiftEnvelope(true);
                return;
              }
              if (!n.read) await handleMarkAsRead(n.id);
              if (link) router.push(link);
            };

            return (
              <div
                key={n.id}
                className="glass"
                style={{
                  padding: '16px 20px',
                  borderRadius: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  cursor: link || isGift ? 'pointer' : 'default',
                  borderLeft: isPendingGift ? '3px solid #fbbf24' : n.read ? '3px solid transparent' : `3px solid ${color}`,
                  background: isPendingGift ? 'rgba(251,191,36,0.08)' : n.read ? 'rgba(255,255,255,0.02)' : `${color}0d`,
                  opacity: n.read && !isPendingGift ? 0.72 : 1,
                  transition: 'all 0.2s ease',
                  position: 'relative',
                }}
                onClick={handleClick}
              >
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '50%',
                    background: `${color}22`,
                    color: color,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    boxShadow: !n.read ? `0 0 12px ${color}33` : 'none',
                  }}
                >
                  {icon}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.95rem', color: '#fff', wordBreak: 'break-word' }}>{n.title}</strong>
                    {isPendingGift && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          color: '#000',
                          background: 'linear-gradient(135deg, #fbbf24, #f59e0b)',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          flexShrink: 0,
                        }}
                      >
                        🎁 Toca para abrir
                      </span>
                    )}
                    {!n.read && !isPendingGift && (
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: color,
                          flexShrink: 0,
                        }}
                      />
                    )}
                  </div>
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.86rem', lineHeight: 1.4, wordBreak: 'break-word' }}>
                    {n.message}
                  </p>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px', opacity: 0.8 }}>
                    {new Date(n.createdAt).toLocaleDateString('es-ES', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  {!n.read && !isPendingGift && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMarkAsRead(n.id);
                      }}
                      style={{
                        background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)',
                        color: '#38bdf8', cursor: 'pointer', padding: '5px 8px', borderRadius: '6px',
                        fontSize: '0.78rem', fontWeight: 700, transition: 'all 0.2s',
                      }}
                      title="Marcar como leída"
                    >
                      ✓
                    </button>
                  )}

                  {!isPendingGift && (
                    <button
                      onClick={(e) => handleDeleteNotification(n.id, e)}
                      style={{
                        background: 'none', border: 'none', color: 'var(--text-muted)',
                        cursor: 'pointer', padding: '6px', borderRadius: '6px',
                        fontSize: '0.85rem', opacity: 0.5, transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = '#ff4d6a'; }}
                      onMouseLeave={e => { e.currentTarget.style.opacity = '0.5'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                      title="Eliminar notificación"
                    >
                      🗑️
                    </button>
                  )}

                  {link && !isPendingGift && (
                    <span style={{ color: color, fontSize: '0.9rem', fontWeight: 700 }}>
                      →
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {hasMore && (
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="btn"
              style={{
                padding: '12px', fontSize: '0.85rem', width: '100%', marginTop: '10px',
                background: 'transparent', border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '12px', cursor: 'pointer', color: 'var(--text-muted)',
                transition: 'all 0.2s',
              }}
            >
              {loadingMore ? 'Cargando...' : 'Cargar más notificaciones ↓'}
            </button>
          )}
        </div>
      )}

      {/* Interactive Gift Envelope Modal */}
      <GiftEnvelopeModal
        isOpen={showGiftEnvelope}
        onClose={() => setShowGiftEnvelope(false)}
        giftData={giftEnvelopeData}
        onClaimed={(notifId) => {
          const target = notifications.find(item => item.id === notifId);
          setNotifications(prev =>
            prev.map(item =>
              item.id === notifId
                ? { ...item, read: true, referenceId: 'GIFT_CLAIMED' }
                : item
            )
          );
          if (target && !target.read) {
            setTotalUnread(prev => Math.max(0, prev - 1));
          }
        }}
      />
    </>
  );
}

export default function NotificationsPage() {
  return (
    <div className="container" style={{ paddingBottom: '40px', paddingTop: '20px', maxWidth: '750px' }}>
      <ClientOnly fallback={<div className="container" style={{ paddingTop: '20px', maxWidth: '750px' }}>Cargando...</div>}>
        <NotificationsContent />
      </ClientOnly>
    </div>
  );
}
