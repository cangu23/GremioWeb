'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/lib/ToastContext';
import { useSocketMedia } from '@/lib/hooks/useSocketMedia';
import ClientOnly from '@/lib/ClientOnly';
import {
  COMMISSION_CATEGORIES,
  type ArtistAvailabilityStatus,
  type ArtistProfileDTO,
  type CommissionCategory,
  type CommissionExtra,
  type CommissionServiceDTO,
} from '@gremio-estelar/shared';

interface MyProfileResponse {
  profile: ArtistProfileDTO | null;
  services: CommissionServiceDTO[];
  maxServices: number;
  defaults?: { displayName: string; avatarUrl: string | null };
}

function ArtistStudioContent() {
  const { user, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { uploadAndWait } = useSocketMedia();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [maxServices, setMaxServices] = useState(4);
  const [services, setServices] = useState<CommissionServiceDTO[]>([]);

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [tagline, setTagline] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [themeColor, setThemeColor] = useState('#8b5cf6');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [commissionStatus, setCommissionStatus] = useState<ArtistAvailabilityStatus>('OPEN');
  const [totalSlots, setTotalSlots] = useState(5);
  const [paymentInfo, setPaymentInfo] = useState('');
  const [termsOfService, setTermsOfService] = useState('');
  const [portfolioUrls, setPortfolioUrls] = useState<string[]>([]);
  const [twitterUrl, setTwitterUrl] = useState('');
  const [kofiUrl, setKofiUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [discordTag, setDiscordTag] = useState('');

  // Service form
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [srvTitle, setSrvTitle] = useState('');
  const [srvCategory, setSrvCategory] = useState<CommissionCategory>('EMOTES');
  const [srvDescription, setSrvDescription] = useState('');
  const [srvPrice, setSrvPrice] = useState('15');
  const [srvDays, setSrvDays] = useState('7');
  const [srvCover, setSrvCover] = useState('');
  const [srvSamples, setSrvSamples] = useState<string[]>([]);
  const [srvExtras, setSrvExtras] = useState<CommissionExtra[]>([]);
  const [savingService, setSavingService] = useState(false);

  const avatarRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const portfolioRef = useRef<HTMLInputElement>(null);
  const srvCoverRef = useRef<HTMLInputElement>(null);
  const srvSampleRef = useRef<HTMLInputElement>(null);

  const loadStudio = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await apiFetch<MyProfileResponse>('/commissions/me/profile', {});
      setMaxServices(res.maxServices || 4);
      setServices(res.services || []);
      if (res.profile) {
        const p = res.profile;
        setProfileId(p.id);
        setDisplayName(p.displayName || '');
        setTagline(p.tagline || '');
        setBio(p.bio || '');
        setAvatarUrl(p.avatarUrl || '');
        setBannerUrl(p.bannerUrl || '');
        setThemeColor(p.themeColor || '#8b5cf6');
        setSpecialties(p.specialties || []);
        setCommissionStatus(p.commissionStatus || 'OPEN');
        setTotalSlots(p.totalSlots || 5);
        setPaymentInfo(p.paymentInfo || '');
        setTermsOfService(p.termsOfService || '');
        setPortfolioUrls(p.portfolioUrls || []);
        setTwitterUrl(p.twitterUrl || '');
        setKofiUrl(p.kofiUrl || '');
        setWebsiteUrl(p.websiteUrl || '');
        setDiscordTag(p.discordTag || '');
      } else if (res.defaults) {
        setDisplayName(res.defaults.displayName || '');
        setAvatarUrl(res.defaults.avatarUrl || '');
      }
    } catch {
      showToast('No se pudo cargar tu estudio de artista.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (!authLoading && user) void loadStudio();
    if (!authLoading && !user) setLoading(false);
  }, [authLoading, user, loadStudio]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>, onDone: (url: string) => void) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadAndWait(file, '/uploads/image');
      onDone(url);
    } catch (err: any) {
      showToast(err?.message || 'Error al subir imagen', 'error');
    } finally {
      setUploading(false);
    }
  };

  const toggleSpecialty = (catId: string) => {
    setSpecialties((prev) =>
      prev.includes(catId) ? prev.filter((s) => s !== catId) : [...prev, catId]
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<MyProfileResponse>('/commissions/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName: displayName.trim(),
          tagline: tagline.trim() || null,
          bio: bio.trim() || null,
          avatarUrl: avatarUrl || null,
          bannerUrl: bannerUrl || null,
          themeColor,
          specialties,
          commissionStatus,
          totalSlots: Number(totalSlots) || 5,
          paymentInfo: paymentInfo.trim() || null,
          termsOfService: termsOfService.trim() || null,
          portfolioUrls,
          twitterUrl: twitterUrl.trim() || null,
          kofiUrl: kofiUrl.trim() || null,
          websiteUrl: websiteUrl.trim() || null,
          discordTag: discordTag.trim() || null,
        }),
      });
      if (res.profile) setProfileId(res.profile.id);
      showToast('¡Perfil de artista guardado!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Error al guardar perfil', 'error');
    } finally {
      setSaving(false);
    }
  };

  const resetServiceForm = () => {
    setEditingServiceId(null);
    setSrvTitle('');
    setSrvCategory('EMOTES');
    setSrvDescription('');
    setSrvPrice('15');
    setSrvDays('7');
    setSrvCover('');
    setSrvSamples([]);
    setSrvExtras([]);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileId) {
      showToast('Primero guarda tu perfil de artista arriba.', 'error');
      return;
    }
    setSavingService(true);
    try {
      const body = {
        title: srvTitle.trim(),
        category: srvCategory,
        description: srvDescription.trim(),
        priceUsd: Number(srvPrice) || 1,
        deliveryDays: Number(srvDays) || 7,
        coverImageUrl: srvCover || null,
        sampleImages: srvSamples,
        extras: srvExtras.filter((ex) => ex.label.trim()),
      };
      if (editingServiceId) {
        const updated = await apiFetch<CommissionServiceDTO>(`/commissions/me/services/${editingServiceId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
        setServices((prev) => prev.map((s) => (s.id === editingServiceId ? updated : s)));
        showToast('Servicio actualizado.', 'success');
      } else {
        const created = await apiFetch<CommissionServiceDTO>('/commissions/me/services', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        setServices((prev) => [...prev, created]);
        showToast('Servicio publicado.', 'success');
      }
      resetServiceForm();
    } catch (err: any) {
      showToast(err?.message || 'Error al guardar servicio', 'error');
    } finally {
      setSavingService(false);
    }
  };

  const handleEditService = (s: CommissionServiceDTO) => {
    setEditingServiceId(s.id);
    setSrvTitle(s.title);
    setSrvCategory(s.category);
    setSrvDescription(s.description);
    setSrvPrice(String(s.priceUsd));
    setSrvDays(String(s.deliveryDays));
    setSrvCover(s.coverImageUrl || '');
    setSrvSamples(s.sampleImages || []);
    setSrvExtras(s.extras || []);
  };

  const handleToggleService = async (s: CommissionServiceDTO) => {
    try {
      const updated = await apiFetch<CommissionServiceDTO>(`/commissions/me/services/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      setServices((prev) => prev.map((item) => (item.id === s.id ? updated : item)));
    } catch (err: any) {
      showToast(err?.message || 'No se pudo actualizar', 'error');
    }
  };

  const handleDeleteService = async (id: string) => {
    if (!confirm('¿Eliminar este servicio?')) return;
    try {
      await apiFetch(`/commissions/me/services/${id}`, { method: 'DELETE' });
      setServices((prev) => prev.filter((s) => s.id !== id));
      showToast('Servicio eliminado.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Error al eliminar', 'error');
    }
  };

  if (!authLoading && !user) {
    return (
      <div style={{ maxWidth: '560px', margin: '60px auto', padding: '32px', textAlign: 'center' }} className="glass">
        <h2 style={{ marginBottom: '8px' }}>Inicia sesión para abrir tu estudio de artista</h2>
        <Link href="/login" className="btn" style={{ textDecoration: 'none' }}>Iniciar sesión</Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1040px', margin: '0 auto', padding: '24px 16px 72px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 900 }}>🎨 Estudio de Artista</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Configura tu vitrina de comisiones, cobros directos (0% comisión) y cola en vivo.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {profileId && (
            <Link href={`/artists/${profileId}`} className="btn" style={{ background: 'rgba(255,255,255,0.08)', textDecoration: 'none' }}>
              👁 Ver mi perfil público
            </Link>
          )}
          <Link href="/commissions" className="btn" style={{ textDecoration: 'none' }}>
            📋 Pedidos recibidos
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="glass" style={{ padding: '40px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
          Cargando estudio...
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Profile Form */}
          <form onSubmit={handleSaveProfile} className="glass" style={{ padding: '24px', borderRadius: '18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>1. Mi Perfil y Disponibilidad</h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Nombre artístico</label>
                <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Estado de comisiones</label>
                <select className="input" value={commissionStatus} onChange={(e) => setCommissionStatus(e.target.value as ArtistAvailabilityStatus)} style={{ width: '100%' }}>
                  <option value="OPEN">🟢 Comisiones abiertas</option>
                  <option value="WAITLIST">🟡 Lista de espera</option>
                  <option value="CLOSED">🔴 Cerradas</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Cupos simultáneos (1-20)</label>
                <input className="input" type="number" min={1} max={20} value={totalSlots} onChange={(e) => setTotalSlots(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Color de acento</label>
                <input className="input" type="color" value={themeColor} onChange={(e) => setThemeColor(e.target.value)} style={{ width: '100%', height: '40px', padding: '4px' }} />
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Frase corta (tagline)</label>
              <input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={140} placeholder="Ej: Especialista en modelos Live2D y emotes anime ✨" style={{ width: '100%' }} />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Biografía</label>
              <textarea className="input" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={2000} style={{ width: '100%' }} />
            </div>

            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px' }}>Especialidades</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {COMMISSION_CATEGORIES.map((cat) => {
                  const active = specialties.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleSpecialty(cat.id)}
                      style={{
                        padding: '5px 11px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.12)',
                        background: active ? 'var(--primary)' : 'rgba(255,255,255,0.04)',
                        color: active ? '#fff' : 'var(--text-muted)',
                        fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
                      }}
                    >
                      {cat.icon} {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                💳 Enlace o instrucciones de pago directo (0% comisión)
              </label>
              <input
                className="input"
                value={paymentInfo}
                onChange={(e) => setPaymentInfo(e.target.value)}
                placeholder="Ej: https://paypal.me/tu_usuario o https://ko-fi.com/tu_usuario"
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Términos de servicio (TOS)</label>
              <textarea
                className="input"
                value={termsOfService}
                onChange={(e) => setTermsOfService(e.target.value)}
                rows={3}
                maxLength={3000}
                placeholder="Qué dibujas / qué no dibujas, revisiones incluidas, tiempos de entrega..."
                style={{ width: '100%' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
              <input className="input" value={kofiUrl} onChange={(e) => setKofiUrl(e.target.value)} placeholder="URL de Ko-fi" />
              <input className="input" value={twitterUrl} onChange={(e) => setTwitterUrl(e.target.value)} placeholder="URL de X / Twitter" />
              <input className="input" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="Sitio web / VGen / Carrd" />
              <input className="input" value={discordTag} onChange={(e) => setDiscordTag(e.target.value)} placeholder="Usuario de Discord" />
            </div>

            {/* Images */}
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input ref={avatarRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUpload(e, setAvatarUrl)} />
              <input ref={bannerRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUpload(e, setBannerUrl)} />
              <input ref={portfolioRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUpload(e, (url) => setPortfolioUrls((p) => [...p, url].slice(0, 12)))} />
              <button type="button" className="btn" onClick={() => avatarRef.current?.click()} disabled={uploading} style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.8rem' }}>
                {avatarUrl ? 'Cambiar avatar' : '+ Subir avatar'}
              </button>
              <button type="button" className="btn" onClick={() => bannerRef.current?.click()} disabled={uploading} style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.8rem' }}>
                {bannerUrl ? 'Cambiar banner' : '+ Subir banner'}
              </button>
              <button type="button" className="btn" onClick={() => portfolioRef.current?.click()} disabled={uploading || portfolioUrls.length >= 12} style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.8rem' }}>
                + Añadir al portafolio ({portfolioUrls.length}/12)
              </button>
            </div>

            {portfolioUrls.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {portfolioUrls.map((u, idx) => (
                  <div key={idx} style={{ position: 'relative' }}>
                    <img src={u} alt="" style={{ width: '68px', height: '68px', objectFit: 'cover', borderRadius: '8px' }} />
                    <button
                      type="button"
                      onClick={() => setPortfolioUrls((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ position: 'absolute', top: '-6px', right: '-6px', width: '18px', height: '18px', borderRadius: '50%', border: 'none', background: '#ef4444', color: '#fff', fontSize: '0.65rem', cursor: 'pointer' }}
                    >✕</button>
                  </div>
                ))}
              </div>
            )}

            <button type="submit" className="btn" disabled={saving || uploading} style={{ alignSelf: 'flex-end' }}>
              {saving ? 'Guardando...' : 'Guardar perfil de artista'}
            </button>
          </form>

          {/* Services Manager */}
          <div className="glass" style={{ padding: '24px', borderRadius: '18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '1.2rem' }}>2. Mis Servicios</h2>
              <span style={{ fontSize: '0.8rem', padding: '4px 10px', borderRadius: '999px', background: 'rgba(139,92,246,0.16)', color: '#c4b5fd', fontWeight: 700 }}>
                {services.length} / {maxServices} servicios (tu plan)
              </span>
            </div>

            <form onSubmit={handleSaveService} style={{ padding: '16px', borderRadius: '14px', background: 'rgba(0,0,0,0.22)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                {editingServiceId ? 'Editar servicio' : '+ Nuevo servicio'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <input className="input" value={srvTitle} onChange={(e) => setSrvTitle(e.target.value)} placeholder="Título (ej. Pack 3 Emotes)" required />
                <select className="input" value={srvCategory} onChange={(e) => setSrvCategory(e.target.value as CommissionCategory)}>
                  {COMMISSION_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.icon} {c.label}</option>
                  ))}
                </select>
                <input className="input" type="number" min={1} max={10000} value={srvPrice} onChange={(e) => setSrvPrice(e.target.value)} placeholder="Precio USD" required />
                <input className="input" type="number" min={1} max={180} value={srvDays} onChange={(e) => setSrvDays(e.target.value)} placeholder="Días de entrega" required />
              </div>
              <textarea className="input" value={srvDescription} onChange={(e) => setSrvDescription(e.target.value)} rows={2} placeholder="Qué incluye este servicio, formato de entrega y revisiones..." required />

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input ref={srvCoverRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUpload(e, setSrvCover)} />
                <input ref={srvSampleRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUpload(e, (u) => setSrvSamples((p) => [...p, u].slice(0, 6)))} />
                <button type="button" onClick={() => srvCoverRef.current?.click()} className="btn" style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem' }}>
                  {srvCover ? 'Cambiar portada' : '+ Portada'}
                </button>
                <button type="button" onClick={() => srvSampleRef.current?.click()} disabled={srvSamples.length >= 6} className="btn" style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem' }}>
                  + Muestra ({srvSamples.length}/6)
                </button>
                <button type="button" onClick={() => setSrvExtras((p) => [...p, { label: '', priceUsd: 10 }])} disabled={srvExtras.length >= 8} className="btn" style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem' }}>
                  + Extra (ej. Uso comercial)
                </button>
              </div>

              {srvExtras.map((ex, idx) => (
                <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    className="input"
                    value={ex.label}
                    onChange={(e) => setSrvExtras((p) => p.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))}
                    placeholder="Nombre del extra"
                    style={{ flex: 1 }}
                  />
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={5000}
                    value={ex.priceUsd}
                    onChange={(e) => setSrvExtras((p) => p.map((item, i) => (i === idx ? { ...item, priceUsd: Number(e.target.value) } : item)))}
                    style={{ width: '100px' }}
                  />
                  <button type="button" onClick={() => setSrvExtras((p) => p.filter((_, i) => i !== idx))} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>✕</button>
                </div>
              ))}

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                {editingServiceId && (
                  <button type="button" className="btn" onClick={resetServiceForm} style={{ background: 'rgba(255,255,255,0.08)' }}>
                    Cancelar
                  </button>
                )}
                <button type="submit" className="btn" disabled={savingService || uploading}>
                  {savingService ? 'Guardando...' : editingServiceId ? 'Actualizar servicio' : 'Publicar servicio'}
                </button>
              </div>
            </form>

            {services.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
                {services.map((s) => (
                  <div key={s.id} style={{ padding: '14px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {s.coverImageUrl && (
                      <img src={s.coverImageUrl} alt={s.title} style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: '8px' }} />
                    )}
                    <div style={{ fontWeight: 800 }}>{s.title}</div>
                    <div style={{ fontSize: '0.82rem', color: '#34d399', fontWeight: 700 }}>${s.priceUsd} USD · {s.deliveryDays} días</div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: 'auto' }}>
                      <button type="button" onClick={() => handleEditService(s)} className="btn" style={{ padding: '5px 10px', fontSize: '0.74rem', background: 'rgba(255,255,255,0.08)' }}>Editar</button>
                      <button type="button" onClick={() => handleToggleService(s)} className="btn" style={{ padding: '5px 10px', fontSize: '0.74rem', background: s.isActive ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.18)', color: s.isActive ? '#fbbf24' : '#34d399' }}>
                        {s.isActive ? 'Pausar' : 'Activar'}
                      </button>
                      <button type="button" onClick={() => handleDeleteService(s.id)} className="btn" style={{ padding: '5px 10px', fontSize: '0.74rem', background: 'rgba(239,68,68,0.18)', color: '#f87171' }}>Eliminar</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ArtistStudioPage() {
  return (
    <ClientOnly>
      <ArtistStudioContent />
    </ClientOnly>
  );
}
