'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import dynamicImport from 'next/dynamic';
import { apiFetch } from '@/lib/api';
import ClientOnly from '@/lib/ClientOnly';
import UserAvatar from '@/components/ui/UserAvatar';
import {
  ARTIST_AVAILABILITY,
  COMMISSION_CATEGORIES,
  COMMISSION_STATUSES,
  type ArtistProfileDTO,
  type PublicQueueItemDTO,
} from '@gremio-estelar/shared';

const MediaLightbox = dynamicImport(() => import('@/components/posts/MediaLightbox'), { ssr: false });

const CATEGORY_MAP = new Map<string, { label: string; icon: string }>(
  COMMISSION_CATEGORIES.map((c) => [c.id, { label: c.label, icon: c.icon }])
);

function ArtistsMarketplaceContent() {
  const [tab, setTab] = useState<'artists' | 'wip'>('artists');
  const [artists, setArtists] = useState<ArtistProfileDTO[]>([]);
  const [wipItems, setWipItems] = useState<PublicQueueItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const loadArtists = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '24' });
      if (search.trim()) params.set('search', search.trim());
      if (category !== 'ALL') params.set('category', category);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await apiFetch<{ data?: ArtistProfileDTO[] }>(`/commissions/artists?${params}`, {});
      setArtists(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setArtists([]);
    } finally {
      setLoading(false);
    }
  }, [search, category, statusFilter]);

  const loadWipBoard = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '30' });
      if (category !== 'ALL') params.set('category', category);
      const res = await apiFetch<PublicQueueItemDTO[]>(`/commissions/wip-board?${params}`, {});
      setWipItems(Array.isArray(res) ? res : []);
    } catch {
      setWipItems([]);
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (tab === 'artists') void loadArtists();
      else void loadWipBoard();
    }, 200);
    return () => clearTimeout(t);
  }, [tab, loadArtists, loadWipBoard]);

  const openCount = artists.filter((a) => a.commissionStatus === 'OPEN').length;

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '24px 16px 64px' }}>
      {/* Hero */}
      <div
        className="glass"
        style={{
          padding: '28px 24px',
          borderRadius: '20px',
          marginBottom: '22px',
          background: 'linear-gradient(135deg, rgba(139,92,246,0.16), rgba(56,189,248,0.08))',
          border: '1px solid rgba(139,92,246,0.28)',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '20px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ maxWidth: '640px' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.08em', color: '#c084fc', textTransform: 'uppercase', marginBottom: '6px' }}>
            ✦ Mercado Oficial · 0% Comisión de Plataforma
          </div>
          <h1 style={{ fontSize: 'clamp(1.7rem, 3vw, 2.3rem)', fontWeight: 900, marginBottom: '8px', lineHeight: 1.15 }}>
            Comisiones Estelares
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            Contrata artistas, riggers e ilustradores para tu modelo Live2D, emotes, overlays o arte original.
            Trato directo con el artista y seguimiento público paso a paso de cada avance «En progreso».
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link href="/commissions" className="btn" style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', textDecoration: 'none' }}>
            📋 Mis pedidos
          </Link>
          <Link href="/artist-studio" className="btn" style={{ textDecoration: 'none' }}>
            🎨 Soy artista · Abrir estudio
          </Link>
        </div>
      </div>

      {/* Mode Tabs */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setTab('artists')}
            className="btn"
            style={{
              background: tab === 'artists' ? 'var(--primary)' : 'rgba(255,255,255,0.05)',
              color: tab === 'artists' ? '#fff' : 'var(--text-muted)',
              padding: '9px 18px',
            }}
          >
            🎨 Explorar Artistas ({artists.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('wip')}
            className="btn"
            style={{
              background: tab === 'wip' ? 'linear-gradient(135deg, #ec4899, #8b5cf6)' : 'rgba(255,255,255,0.05)',
              color: tab === 'wip' ? '#fff' : 'var(--text-muted)',
              padding: '9px 18px',
            }}
          >
            🖌️ En Progreso Ahora {tab === 'wip' ? `(${wipItems.length})` : ''}
          </button>
        </div>
        {tab === 'artists' && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {openCount} artista{openCount === 1 ? '' : 's'} con comisiones abiertas
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="glass" style={{ padding: '14px', borderRadius: '14px', marginBottom: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {tab === 'artists' && (
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar artista por nombre o especialidad..."
              style={{ flex: '1 1 240px' }}
            />
            <select
              className="input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ flex: '0 0 210px' }}
            >
              <option value="ALL">Todos los estados</option>
              <option value="OPEN">🟢 Comisiones abiertas</option>
              <option value="WAITLIST">🟡 Lista de espera</option>
            </select>
          </div>
        )}

        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
          <button
            type="button"
            onClick={() => setCategory('ALL')}
            style={{
              padding: '5px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.1)',
              background: category === 'ALL' ? 'var(--primary)' : 'rgba(255,255,255,0.04)',
              color: category === 'ALL' ? '#fff' : 'var(--text-muted)',
              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            ✨ Todas
          </button>
          {COMMISSION_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              style={{
                padding: '5px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.1)',
                background: category === cat.id ? 'var(--primary)' : 'rgba(255,255,255,0.04)',
                color: category === cat.id ? '#fff' : 'var(--text-muted)',
                fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
              }}
            >
              {cat.icon} {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '16px' }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="glass" style={{ height: '270px', borderRadius: '16px', opacity: 0.5 }} />
          ))}
        </div>
      ) : tab === 'artists' ? (
        artists.length === 0 ? (
          <div className="glass" style={{ padding: '48px 20px', textAlign: 'center', borderRadius: '18px' }}>
            <div style={{ fontSize: '2.4rem', marginBottom: '10px' }}>🎨</div>
            <h3 style={{ marginBottom: '6px' }}>Aún no hay artistas publicados en esta categoría</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '16px' }}>
              Sé de los primeros en abrir tu catálogo de comisiones sin comisiones de plataforma.
            </p>
            <Link href="/artist-studio" className="btn" style={{ textDecoration: 'none' }}>
              Abrir mi estudio de artista
            </Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '16px' }}>
            {artists.map((artist) => {
              const avail = ARTIST_AVAILABILITY[artist.commissionStatus] || ARTIST_AVAILABILITY.OPEN;
              const accent = artist.themeColor || '#8b5cf6';
              return (
                <Link
                  key={artist.id}
                  href={`/artists/${artist.id}`}
                  className="glass"
                  style={{
                    borderRadius: '16px',
                    overflow: 'hidden',
                    textDecoration: 'none',
                    color: 'inherit',
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1px solid rgba(255,255,255,0.08)',
                    transition: 'transform 0.18s ease, border-color 0.18s ease',
                  }}
                >
                  {/* Banner */}
                  <div
                    style={{
                      height: '86px',
                      position: 'relative',
                      background: artist.bannerUrl
                        ? `center/cover url(${artist.bannerUrl})`
                        : `linear-gradient(135deg, ${accent}66, rgba(15,23,42,0.9))`,
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute', top: '10px', right: '10px',
                        fontSize: '0.7rem', fontWeight: 700, padding: '3px 9px', borderRadius: '999px',
                        background: 'rgba(10,10,18,0.82)', color: avail.color, border: `1px solid ${avail.color}66`,
                      }}
                    >
                      ● {avail.label}
                    </span>
                  </div>

                  {/* Body */}
                  <div style={{ padding: '0 16px 16px', flex: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', paddingTop: '10px' }}>
                      <div style={{ borderRadius: '50%', border: '3px solid #12121e', overflow: 'hidden', background: '#12121e', marginTop: '-36px', position: 'relative', zIndex: 1, flexShrink: 0, lineHeight: 0 }}>
                        <UserAvatar src={artist.avatarUrl || undefined} alt={artist.displayName} size={52} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '1rem' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {artist.displayName}
                          </span>
                          {artist.isVerified && (
                            <span title="Artista verificado" style={{ color: '#38bdf8', fontSize: '0.85rem' }}>✦</span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          Cupos: <strong style={{ color: '#fff' }}>{artist.usedSlots}/{artist.totalSlots}</strong>
                          {artist.avgRating !== null ? ` · ⭐ ${artist.avgRating} (${artist.reviewCount})` : ''}
                        </div>
                      </div>
                    </div>

                    {artist.tagline && (
                      <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary, var(--text-muted))', lineHeight: 1.4, margin: 0 }}>
                        {artist.tagline}
                      </p>
                    )}

                    {/* Sample strip */}
                    {artist.sampleImages && artist.sampleImages.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                        {artist.sampleImages.slice(0, 3).map((img, i) => (
                          <img
                            key={`${artist.id}-sample-${i}`}
                            src={img}
                            alt=""
                            loading="lazy"
                            style={{ width: '100%', height: '68px', objectFit: 'cover', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}
                          />
                        ))}
                      </div>
                    )}

                    {/* Specialties */}
                    {artist.specialties.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                        {artist.specialties.slice(0, 3).map((spec) => {
                          const meta = CATEGORY_MAP.get(spec);
                          return (
                            <span
                              key={spec}
                              style={{
                                fontSize: '0.7rem', padding: '2px 8px', borderRadius: '999px',
                                background: 'rgba(139,92,246,0.14)', color: '#c4b5fd',
                                border: '1px solid rgba(139,92,246,0.28)',
                              }}
                            >
                              {meta ? `${meta.icon} ${meta.label}` : spec}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div style={{ marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {artist.activeServicesCount ?? 0} servicio{(artist.activeServicesCount ?? 0) === 1 ? '' : 's'}
                      </span>
                      <span style={{ fontWeight: 800, color: '#34d399' }}>
                        {artist.minPriceUsd ? `Desde $${artist.minPriceUsd} USD` : 'A consultar'}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : wipItems.length === 0 ? (
        <div className="glass" style={{ padding: '48px 20px', textAlign: 'center', borderRadius: '18px' }}>
          <div style={{ fontSize: '2.4rem', marginBottom: '10px' }}>🖌️</div>
          <h3 style={{ marginBottom: '6px' }}>No hay obras públicas «En progreso» ahora mismo</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Cuando los artistas acepten pedidos y suban avances (WIP), aparecerán aquí en vivo con marca de agua.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '16px' }}>
          {wipItems.map((item) => {
            const st = COMMISSION_STATUSES[item.status] || COMMISSION_STATUSES.IN_PROGRESS;
            const cat = CATEGORY_MAP.get(item.category);
            return (
              <div
                key={item.id}
                className="glass"
                style={{ borderRadius: '16px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column' }}
              >
                {item.latestWip?.imageUrl && (
                  <div
                    onClick={() => setLightboxImage(item.latestWip!.imageUrl!)}
                    style={{ position: 'relative', height: '180px', cursor: 'zoom-in', background: 'rgba(0,0,0,0.35)' }}
                  >
                    <img
                      src={item.latestWip.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                    {item.latestWip.watermarked && (
                      <span style={{
                        position: 'absolute', bottom: '8px', right: '8px',
                        fontSize: '0.65rem', fontWeight: 700, padding: '2px 7px', borderRadius: '6px',
                        background: 'rgba(0,0,0,0.68)', color: 'rgba(255,255,255,0.88)',
                      }}>
                        WIP protegido
                      </span>
                    )}
                  </div>
                )}
                <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{
                      fontSize: '0.7rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px',
                      background: `${st.color}22`, color: st.color, border: `1px solid ${st.color}55`,
                    }}>
                      {st.shortLabel}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {cat ? `${cat.icon} ${cat.label}` : item.category}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{item.title}</div>
                  {item.latestWip?.note && (
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
                      “{item.latestWip.note}”
                    </p>
                  )}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                      <span>Progreso</span>
                      <strong style={{ color: '#fff' }}>{item.progressPercent}%</strong>
                    </div>
                    <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                      <div style={{ width: `${item.progressPercent}%`, height: '100%', background: st.color, transition: 'width 0.3s ease' }} />
                    </div>
                  </div>
                  <div style={{ marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem' }}>
                    <Link href={`/artists/${item.artistId}`} style={{ display: 'flex', alignItems: 'center', gap: '6px', textDecoration: 'none', color: '#fff', fontWeight: 600 }}>
                      <UserAvatar src={item.artistAvatarUrl || undefined} alt={item.artistDisplayName || 'Artista'} size={22} />
                      <span>{item.artistDisplayName || 'Artista'}</span>
                    </Link>
                    <span style={{ color: 'var(--text-muted)' }}>Para: {item.clientDisplayName}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lightboxImage && <MediaLightbox src={lightboxImage} onClose={() => setLightboxImage(null)} />}
    </div>
  );
}

export default function ArtistsPage() {
  return (
    <ClientOnly>
      <ArtistsMarketplaceContent />
    </ClientOnly>
  );
}
