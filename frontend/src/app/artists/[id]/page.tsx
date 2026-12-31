'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import dynamicImport from 'next/dynamic';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/lib/ToastContext';
import { useSocketMedia } from '@/lib/hooks/useSocketMedia';
import ClientOnly from '@/lib/ClientOnly';
import UserAvatar from '@/components/ui/UserAvatar';
import {
  ARTIST_AVAILABILITY,
  COMMISSION_CATEGORIES,
  COMMISSION_STATUSES,
  type ArtistProfileDTO,
  type CommissionExtra,
  type CommissionReviewDTO,
  type CommissionServiceDTO,
  type PublicQueueItemDTO,
} from '@gremio-estelar/shared';

const MediaLightbox = dynamicImport(() => import('@/components/posts/MediaLightbox'), { ssr: false });

const CATEGORY_MAP = new Map<string, { label: string; icon: string }>(
  COMMISSION_CATEGORIES.map((c) => [c.id, { label: c.label, icon: c.icon }])
);

interface ArtistDetailResponse {
  artist: ArtistProfileDTO;
  services: CommissionServiceDTO[];
  publicQueue: PublicQueueItemDTO[];
  reviews: CommissionReviewDTO[];
}

function ArtistDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { uploadAndWait } = useSocketMedia();

  const [data, setData] = useState<ArtistDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState<'services' | 'queue' | 'portfolio' | 'reviews'>('services');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Request modal state
  const [selectedService, setSelectedService] = useState<CommissionServiceDTO | null>(null);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [brief, setBrief] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customBudget, setCustomBudget] = useState('25');
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [referenceUrls, setReferenceUrls] = useState<string[]>([]);
  const [isPublicInQueue, setIsPublicInQueue] = useState(true);
  const [isAnonymousClient, setIsAnonymousClient] = useState(false);
  const [creditOnProfile, setCreditOnProfile] = useState(true);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const refInputRef = useRef<HTMLInputElement>(null);

  const loadArtist = useCallback(async () => {
    if (!params?.id) return;
    setLoading(true);
    try {
      const res = await apiFetch<ArtistDetailResponse>(`/commissions/artists/${encodeURIComponent(params.id)}`, {});
      setData(res);
      setNotFound(false);
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [params?.id]);

  useEffect(() => {
    void loadArtist();
  }, [loadArtist]);

  const openRequestModal = (service: CommissionServiceDTO | null) => {
    if (!user) {
      router.push('/login');
      return;
    }
    setSelectedService(service);
    setBrief('');
    setCustomTitle('');
    setSelectedExtras([]);
    setReferenceUrls([]);
    setIsPublicInQueue(true);
    setIsAnonymousClient(false);
    setCreditOnProfile(true);
    setShowRequestModal(true);
  };

  const toggleExtra = (label: string) => {
    setSelectedExtras((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleUploadRef = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (referenceUrls.length >= 4) {
      showToast('Máximo 4 imágenes de referencia.', 'error');
      return;
    }
    setUploadingRef(true);
    try {
      const url = await uploadAndWait(file, '/uploads/image');
      setReferenceUrls((prev) => [...prev, url]);
    } catch (err: any) {
      showToast(err?.message || 'Error al subir referencia', 'error');
    } finally {
      setUploadingRef(false);
    }
  };

  const estimatedTotal = selectedService
    ? selectedService.priceUsd +
      selectedService.extras
        .filter((e: CommissionExtra) => selectedExtras.includes(e.label))
        .reduce((sum, e) => sum + Number(e.priceUsd || 0), 0)
    : Number(customBudget) || 0;

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.artist) return;
    if (brief.trim().length < 10) {
      showToast('Describe tu pedido con al menos 10 caracteres.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/commissions/orders', {
        method: 'POST',
        body: JSON.stringify({
          artistId: data.artist.id,
          serviceId: selectedService?.id || undefined,
          title: selectedService ? undefined : customTitle.trim() || 'Comisión personalizada',
          customBudgetUsd: selectedService ? undefined : Number(customBudget) || 25,
          brief: brief.trim(),
          referenceUrls,
          selectedExtras,
          isPublicInQueue,
          isAnonymousClient,
          creditOnProfile,
        }),
      });
      setShowRequestModal(false);
      showToast('¡Solicitud enviada! Puedes seguir el estado en Mis Pedidos.', 'success');
      router.push('/commissions');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo enviar la solicitud', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
        Cargando perfil del artista...
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div style={{ maxWidth: '640px', margin: '60px auto', padding: '32px', textAlign: 'center' }} className="glass">
        <h2 style={{ marginBottom: '10px' }}>Artista no encontrado</h2>
        <Link href="/artists" className="btn" style={{ textDecoration: 'none' }}>Volver al directorio</Link>
      </div>
    );
  }

  const { artist, services, publicQueue, reviews } = data;
  const avail = ARTIST_AVAILABILITY[artist.commissionStatus] || ARTIST_AVAILABILITY.OPEN;
  const isOwner = Boolean(user && user.id === artist.userId);
  const canRequest = artist.commissionStatus !== 'CLOSED' && !isOwner;
  const accent = artist.themeColor || '#8b5cf6';
  const slotPercent = Math.min(100, Math.round((artist.usedSlots / Math.max(1, artist.totalSlots)) * 100));

  return (
    <div style={{ maxWidth: '1140px', margin: '0 auto', padding: '20px 16px 72px' }}>
      <div style={{ marginBottom: '12px' }}>
        <Link href="/artists" style={{ color: 'var(--text-muted)', textDecoration: 'none', fontSize: '0.85rem' }}>
          ← Volver a Comisiones Estelares
        </Link>
      </div>

      {/* Hero Card */}
      <div className="glass" style={{ borderRadius: '20px', overflow: 'hidden', marginBottom: '20px', border: '1px solid rgba(255,255,255,0.08)' }}>
        <div
          style={{
            height: '180px',
            background: artist.bannerUrl
              ? `center/cover url(${artist.bannerUrl})`
              : `linear-gradient(135deg, ${accent}77, rgba(17,24,39,0.95))`,
          }}
        />
        <div style={{ padding: '0 24px 24px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', paddingTop: '14px', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
              <div style={{ borderRadius: '50%', border: '4px solid #11111b', background: '#11111b', overflow: 'hidden', marginTop: '-58px', position: 'relative', zIndex: 1, flexShrink: 0, lineHeight: 0 }}>
                <UserAvatar src={artist.avatarUrl || undefined} alt={artist.displayName} size={88} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h1 style={{ fontSize: '1.65rem', fontWeight: 900, margin: 0 }}>{artist.displayName}</h1>
                  {artist.isVerified && (
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: 'rgba(56,189,248,0.18)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.4)' }}>
                      ✦ ARTISTA VERIFICADO
                    </span>
                  )}
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', background: `${avail.color}22`, color: avail.color, border: `1px solid ${avail.color}55` }}>
                    ● {avail.label}
                  </span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginTop: '4px' }}>
                  @{artist.user?.username} · {artist.completedCount} completadas
                  {artist.avgRating !== null ? ` · ⭐ ${artist.avgRating} (${artist.reviewCount} reseñas)` : ''}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {isOwner ? (
                <Link href="/artist-studio" className="btn" style={{ textDecoration: 'none' }}>⚙️ Editar mi estudio</Link>
              ) : (
                <>
                  <Link href="/chat" className="btn" style={{ background: 'rgba(255,255,255,0.08)', textDecoration: 'none' }}>
                    💬 Contactar
                  </Link>
                  <button
                    type="button"
                    className="btn"
                    disabled={!canRequest}
                    onClick={() => openRequestModal(null)}
                  >
                    {artist.commissionStatus === 'CLOSED' ? 'Cerradas' : '✨ Pedido personalizado'}
                  </button>
                </>
              )}
            </div>
          </div>

          {artist.tagline && <p style={{ marginTop: '14px', fontSize: '1rem', fontWeight: 600 }}>{artist.tagline}</p>}
          {artist.bio && <p style={{ marginTop: '6px', color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{artist.bio}</p>}

          {/* Slots bar + Links */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', alignItems: 'center', marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ minWidth: '200px', flex: '0 1 260px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '5px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Cupos en cola</span>
                <strong>{artist.usedSlots} / {artist.totalSlots}</strong>
              </div>
              <div style={{ height: '7px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                <div style={{ width: `${slotPercent}%`, height: '100%', background: slotPercent >= 100 ? '#ef4444' : avail.color }} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {artist.kofiUrl && (
                <a href={artist.kofiUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.78rem', padding: '5px 10px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)', color: '#fff', textDecoration: 'none' }}>
                  ☕ Ko-fi ↗
                </a>
              )}
              {artist.twitterUrl && (
                <a href={artist.twitterUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.78rem', padding: '5px 10px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)', color: '#fff', textDecoration: 'none' }}>
                  𝕏 Twitter ↗
                </a>
              )}
              {artist.websiteUrl && (
                <a href={artist.websiteUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.78rem', padding: '5px 10px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)', color: '#fff', textDecoration: 'none' }}>
                  🌐 Web ↗
                </a>
              )}
              {artist.discordTag && (
                <span style={{ fontSize: '0.78rem', padding: '5px 10px', borderRadius: '8px', background: 'rgba(88,101,242,0.16)', color: '#a5b4fc' }}>
                  Discord: {artist.discordTag}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '18px' }}>
        {[
          { id: 'services', label: `Servicios (${services.length})` },
          { id: 'queue', label: `Cola en progreso (${publicQueue.length})` },
          { id: 'portfolio', label: `Portafolio (${artist.portfolioUrls.length})` },
          { id: 'reviews', label: `Reseñas (${reviews.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className="btn"
            onClick={() => setTab(t.id as any)}
            style={{
              background: tab === t.id ? 'var(--primary)' : 'rgba(255,255,255,0.05)',
              color: tab === t.id ? '#fff' : 'var(--text-muted)',
              padding: '8px 16px',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'services' && (
        services.length === 0 ? (
          <div className="glass" style={{ padding: '36px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
            Este artista aún no publicó servicios fijos, pero puedes enviarle un pedido personalizado si está abierto.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '16px' }}>
            {services.map((srv) => {
              const cat = CATEGORY_MAP.get(srv.category);
              return (
                <div key={srv.id} className="glass" style={{ borderRadius: '16px', overflow: 'hidden', display: 'flex', flexDirection: 'column', border: '1px solid rgba(255,255,255,0.08)' }}>
                  {srv.coverImageUrl && (
                    <img
                      src={srv.coverImageUrl}
                      alt={srv.title}
                      onClick={() => setLightboxImage(srv.coverImageUrl!)}
                      style={{ width: '100%', height: '185px', objectFit: 'cover', cursor: 'zoom-in', display: 'block' }}
                    />
                  )}
                  <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(139,92,246,0.16)', color: '#c4b5fd' }}>
                        {cat ? `${cat.icon} ${cat.label}` : srv.category}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>⏱ {srv.deliveryDays} días</span>
                    </div>
                    <h3 style={{ margin: 0, fontSize: '1.08rem' }}>{srv.title}</h3>
                    <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                      {srv.description}
                    </p>
                    {srv.extras.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                        {srv.extras.map((ex, i) => (
                          <span key={i} style={{ fontSize: '0.7rem', padding: '2px 7px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', color: 'var(--text-muted)' }}>
                            + {ex.label} (+${ex.priceUsd})
                          </span>
                        ))}
                      </div>
                    )}
                    {srv.sampleImages.length > 0 && (
                      <div style={{ display: 'flex', gap: '6px', overflowX: 'auto' }}>
                        {srv.sampleImages.map((img, i) => (
                          <img
                            key={i}
                            src={img}
                            alt=""
                            onClick={() => setLightboxImage(img)}
                            style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '8px', cursor: 'zoom-in', flexShrink: 0 }}
                          />
                        ))}
                      </div>
                    )}
                    <div style={{ marginTop: 'auto', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#34d399' }}>${srv.priceUsd} USD</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Pago directo · 0% comisión</div>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        disabled={!canRequest}
                        onClick={() => openRequestModal(srv)}
                        style={{ padding: '8px 16px', fontSize: '0.84rem' }}
                      >
                        {isOwner ? 'Tu servicio' : artist.commissionStatus === 'CLOSED' ? 'Cerradas' : 'Solicitar'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'queue' && (
        publicQueue.length === 0 ? (
          <div className="glass" style={{ padding: '36px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
            No hay trabajos públicos en progreso en este momento.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '16px' }}>
            {publicQueue.map((item) => {
              const st = COMMISSION_STATUSES[item.status] || COMMISSION_STATUSES.IN_PROGRESS;
              return (
                <div key={item.id} className="glass" style={{ borderRadius: '16px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
                  {item.latestWip?.imageUrl && (
                    <div style={{ position: 'relative', cursor: 'zoom-in' }} onClick={() => setLightboxImage(item.latestWip!.imageUrl!)}>
                      <img src={item.latestWip.imageUrl} alt={item.title} style={{ width: '100%', height: '175px', objectFit: 'cover', display: 'block' }} />
                      {item.latestWip.watermarked && (
                        <span style={{ position: 'absolute', bottom: '8px', right: '8px', fontSize: '0.65rem', fontWeight: 700, padding: '2px 7px', borderRadius: '6px', background: 'rgba(0,0,0,0.68)', color: '#fff' }}>
                          WIP protegido
                        </span>
                      )}
                    </div>
                  )}
                  <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: `${st.color}22`, color: st.color }}>
                        {st.shortLabel}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Para: {item.clientDisplayName}</span>
                    </div>
                    <div style={{ fontWeight: 700 }}>{item.title}</div>
                    {item.latestWip?.note && (
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>“{item.latestWip.note}”</p>
                    )}
                    <div style={{ height: '7px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                      <div style={{ width: `${item.progressPercent}%`, height: '100%', background: st.color }} />
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textAlign: 'right' }}>{item.progressPercent}% completado</div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'portfolio' && (
        artist.portfolioUrls.length === 0 ? (
          <div className="glass" style={{ padding: '36px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
            Este artista aún no subió imágenes a su portafolio.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
            {artist.portfolioUrls.map((url, idx) => (
              <img
                key={idx}
                src={url}
                alt={`Portafolio ${idx + 1}`}
                loading="lazy"
                onClick={() => setLightboxImage(url)}
                style={{ width: '100%', height: '220px', objectFit: 'cover', borderRadius: '14px', cursor: 'zoom-in', border: '1px solid rgba(255,255,255,0.08)' }}
              />
            ))}
          </div>
        )
      )}

      {tab === 'reviews' && (
        reviews.length === 0 ? (
          <div className="glass" style={{ padding: '36px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
            Todavía no hay reseñas verificadas.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {reviews.map((rev) => (
              <div key={rev.id} className="glass" style={{ padding: '16px', borderRadius: '14px', display: 'flex', gap: '12px' }}>
                <UserAvatar src={rev.client.avatarUrl || undefined} alt={rev.client.username} size={40} />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <strong>{rev.client.displayName || rev.client.username}</strong>
                    <span style={{ color: '#fbbf24', fontWeight: 700 }}>{'★'.repeat(rev.rating)}{'☆'.repeat(5 - rev.rating)}</span>
                  </div>
                  {rev.comment && <p style={{ margin: '6px 0 0', fontSize: '0.88rem', color: 'var(--text-muted)' }}>{rev.comment}</p>}
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                    {new Date(rev.createdAt).toLocaleDateString('es-ES')} · Comisión verificada
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Request Modal */}
      {showRequestModal && (
        <div
          onClick={() => setShowRequestModal(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(5,6,14,0.82)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitOrder}
            className="glass"
            style={{
              width: '100%', maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto',
              borderRadius: '18px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px',
              border: '1px solid rgba(139,92,246,0.35)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
                {selectedService ? `Solicitar: ${selectedService.title}` : `Pedido personalizado para ${artist.displayName}`}
              </h2>
              <button type="button" onClick={() => setShowRequestModal(false)} style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.2rem', cursor: 'pointer' }}>✕</button>
            </div>

            {artist.termsOfService && (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.28)', fontSize: '0.78rem', color: 'var(--text-muted)', maxHeight: '100px', overflowY: 'auto' }}>
                <strong style={{ color: '#fbbf24' }}>Términos del artista: </strong>
                {artist.termsOfService}
              </div>
            )}

            {!selectedService && (
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  className="input"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Título corto (ej. Emote saludando)"
                  style={{ flex: '1 1 200px' }}
                  required
                />
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={10000}
                  value={customBudget}
                  onChange={(e) => setCustomBudget(e.target.value)}
                  placeholder="Presupuesto USD"
                  style={{ flex: '0 0 130px' }}
                  required
                />
              </div>
            )}

            {selectedService && selectedService.extras.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Extras opcionales</div>
                {selectedService.extras.map((ex) => (
                  <label key={ex.label} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={selectedExtras.includes(ex.label)} onChange={() => toggleExtra(ex.label)} />
                    <span>{ex.label}</span>
                    <strong style={{ marginLeft: 'auto', color: '#34d399' }}>+${ex.priceUsd} USD</strong>
                  </label>
                ))}
              </div>
            )}

            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                Describe tu idea y detalles
              </label>
              <textarea
                className="input"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={4}
                maxLength={2500}
                placeholder="Expresión, pose, colores, fecha límite o detalles importantes..."
                required
                style={{ width: '100%', resize: 'vertical' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>Imágenes de referencia ({referenceUrls.length}/4)</span>
                <input ref={refInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleUploadRef} />
                <button
                  type="button"
                  onClick={() => refInputRef.current?.click()}
                  disabled={uploadingRef || referenceUrls.length >= 4}
                  style={{ fontSize: '0.78rem', padding: '5px 10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}
                >
                  {uploadingRef ? 'Subiendo...' : '+ Subir referencia'}
                </button>
              </div>
              {referenceUrls.length > 0 && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {referenceUrls.map((u, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                      <img src={u} alt="" style={{ width: '60px', height: '60px', objectFit: 'cover', borderRadius: '8px' }} />
                      <button
                        type="button"
                        onClick={() => setReferenceUrls((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ position: 'absolute', top: '-6px', right: '-6px', width: '18px', height: '18px', borderRadius: '50%', border: 'none', background: '#ef4444', color: '#fff', fontSize: '0.65rem', cursor: 'pointer' }}
                      >✕</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input type="checkbox" checked={isPublicInQueue} onChange={(e) => setIsPublicInQueue(e.target.checked)} />
                Mostrar avance en la cola pública «En progreso»
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input type="checkbox" checked={isAnonymousClient} onChange={(e) => setIsAnonymousClient(e.target.checked)} />
                Ocultar mi nombre en la cola pública (regalo / sorpresa)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input type="checkbox" checked={creditOnProfile} onChange={(e) => setCreditOnProfile(e.target.checked)} />
                Mostrar crédito del artista al completar
              </label>
            </div>

            <div style={{ paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total estimado (pago directo al aceptar)</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#34d399' }}>${estimatedTotal.toFixed(2)} USD</div>
              </div>
              <button type="submit" className="btn" disabled={submitting || uploadingRef}>
                {submitting ? 'Enviando...' : 'Enviar solicitud'}
              </button>
            </div>
          </form>
        </div>
      )}

      {lightboxImage && <MediaLightbox src={lightboxImage} onClose={() => setLightboxImage(null)} />}
    </div>
  );
}

export default function ArtistDetailPage() {
  return (
    <ClientOnly>
      <ArtistDetailContent />
    </ClientOnly>
  );
}
