'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import dynamicImport from 'next/dynamic';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/lib/ToastContext';
import { useSocketMedia } from '@/lib/hooks/useSocketMedia';
import ClientOnly from '@/lib/ClientOnly';
import UserAvatar from '@/components/ui/UserAvatar';
import {
  COMMISSION_PROGRESS_STEPS,
  COMMISSION_STATUSES,
  type CommissionOrderDTO,
  type CommissionStatus,
} from '@gremio-estelar/shared';

const MediaLightbox = dynamicImport(() => import('@/components/posts/MediaLightbox'), { ssr: false });

function CommissionsDashboardContent() {
  const { user, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { uploadAndWait } = useSocketMedia();

  const [scope, setScope] = useState<'client' | 'artist'>('client');
  const [orders, setOrders] = useState<CommissionOrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Artist WIP composer state per order
  const [activeWipOrderId, setActiveWipOrderId] = useState<string | null>(null);
  const [wipStage, setWipStage] = useState<'SKETCH' | 'IN_PROGRESS' | 'REVIEW'>('SKETCH');
  const [wipNote, setWipNote] = useState('');
  const [wipImageUrl, setWipImageUrl] = useState('');
  const [wipWatermarked, setWipWatermarked] = useState(true);
  const [wipProgress, setWipProgress] = useState(40);
  const [uploadingWip, setUploadingWip] = useState(false);
  const wipFileRef = useRef<HTMLInputElement>(null);

  // Final delivery state
  const [activeDeliveryOrderId, setActiveDeliveryOrderId] = useState<string | null>(null);
  const [deliveryUrl, setDeliveryUrl] = useState('');
  const deliveryFileRef = useRef<HTMLInputElement>(null);

  // Review state
  const [activeReviewOrderId, setActiveReviewOrderId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const loadOrders = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await apiFetch<CommissionOrderDTO[]>(`/commissions/orders?scope=${scope}`, {});
      setOrders(Array.isArray(data) ? data : []);
    } catch {
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [user, scope]);

  useEffect(() => {
    if (!authLoading && user) void loadOrders();
    if (!authLoading && !user) setLoading(false);
  }, [authLoading, user, loadOrders]);

  const patchOrder = async (orderId: string, body: Record<string, any>, successMsg: string) => {
    try {
      const updated = await apiFetch<CommissionOrderDTO>(`/commissions/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      showToast(successMsg, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Error al actualizar pedido', 'error');
    }
  };

  const handleUploadWipImage = async (e: React.ChangeEvent<HTMLInputElement>, target: 'wip' | 'delivery') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingWip(true);
    try {
      const url = await uploadAndWait(file, '/uploads/image');
      if (target === 'wip') setWipImageUrl(url);
      else setDeliveryUrl(url);
    } catch (err: any) {
      showToast(err?.message || 'Error al subir imagen', 'error');
    } finally {
      setUploadingWip(false);
    }
  };

  const handleSendWip = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    if (!wipNote.trim()) return;
    try {
      const updated = await apiFetch<CommissionOrderDTO>(`/commissions/orders/${orderId}/wip`, {
        method: 'POST',
        body: JSON.stringify({
          stage: wipStage,
          note: wipNote.trim(),
          imageUrl: wipImageUrl || undefined,
          watermarked: wipWatermarked,
          progressPercent: wipProgress,
        }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      setActiveWipOrderId(null);
      setWipNote('');
      setWipImageUrl('');
      showToast('Avance publicado y cliente notificado.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo publicar el avance', 'error');
    }
  };

  const handleApproveWip = async (orderId: string, wipId: string) => {
    try {
      const updated = await apiFetch<CommissionOrderDTO>(`/commissions/orders/${orderId}/wip/${wipId}/approve`, {
        method: 'POST',
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      showToast('¡Avance aprobado!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo aprobar el avance', 'error');
    }
  };

  const handleSendReview = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    try {
      await apiFetch(`/commissions/orders/${orderId}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment.trim() || undefined }),
      });
      setActiveReviewOrderId(null);
      setReviewComment('');
      showToast('¡Gracias por tu reseña verificada!', 'success');
      void loadOrders();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo guardar la reseña', 'error');
    }
  };

  if (!authLoading && !user) {
    return (
      <div style={{ maxWidth: '560px', margin: '60px auto', padding: '32px', textAlign: 'center' }} className="glass">
        <h2 style={{ marginBottom: '8px' }}>Inicia sesión para ver tus comisiones</h2>
        <Link href="/login" className="btn" style={{ textDecoration: 'none' }}>Iniciar sesión</Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', padding: '24px 16px 72px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 900 }}>📋 Mis Comisiones</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Controla el progreso, pagos directos y avances (WIP) de cada obra.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Link href="/artists" className="btn" style={{ background: 'rgba(255,255,255,0.06)', textDecoration: 'none' }}>
            Explorar artistas
          </Link>
          <Link href="/artist-studio" className="btn" style={{ textDecoration: 'none' }}>
            🎨 Mi estudio
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '18px' }}>
        <button
          type="button"
          className="btn"
          onClick={() => setScope('client')}
          style={{
            background: scope === 'client' ? 'var(--primary)' : 'rgba(255,255,255,0.05)',
            color: scope === 'client' ? '#fff' : 'var(--text-muted)',
          }}
        >
          🛒 Mis pedidos (Cliente)
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setScope('artist')}
          style={{
            background: scope === 'artist' ? 'var(--primary)' : 'rgba(255,255,255,0.05)',
            color: scope === 'artist' ? '#fff' : 'var(--text-muted)',
          }}
        >
          🎨 Pedidos recibidos (Artista)
        </button>
      </div>

      {loading ? (
        <div className="glass" style={{ padding: '40px', textAlign: 'center', borderRadius: '16px', color: 'var(--text-muted)' }}>
          Cargando comisiones...
        </div>
      ) : orders.length === 0 ? (
        <div className="glass" style={{ padding: '40px', textAlign: 'center', borderRadius: '16px' }}>
          <p style={{ color: 'var(--text-muted)', marginBottom: '14px' }}>
            {scope === 'client'
              ? 'Todavía no has solicitado ninguna comisión.'
              : 'Todavía no has recibido pedidos como artista.'}
          </p>
          <Link href={scope === 'client' ? '/artists' : '/artist-studio'} className="btn" style={{ textDecoration: 'none' }}>
            {scope === 'client' ? 'Explorar artistas' : 'Configurar mi estudio'}
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {orders.map((order) => {
            const st = COMMISSION_STATUSES[order.status] || COMMISSION_STATUSES.REQUESTED;
            const stepIdx = COMMISSION_PROGRESS_STEPS.indexOf(
              order.status === 'REVIEW' ? 'IN_PROGRESS' : order.status
            );
            const paymentUrl = order.artist.paymentInfo && /^https?:\/\//i.test(order.artist.paymentInfo.trim())
              ? order.artist.paymentInfo.trim()
              : null;

            return (
              <div key={order.id} className="glass" style={{ borderRadius: '16px', padding: '20px', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <UserAvatar
                      src={(scope === 'client' ? order.artist.avatarUrl : order.client.avatarUrl) || undefined}
                      alt={scope === 'client' ? order.artist.displayName : order.client.username}
                      size={44}
                    />
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{order.title}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {scope === 'client'
                          ? `Artista: ${order.artist.displayName}`
                          : `Cliente: ${order.client.displayName || order.client.username} (@${order.client.username})`}
                        {order.isAnonymousClient ? ' · Anónimo en cola' : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '3px 10px', borderRadius: '999px', background: `${st.color}22`, color: st.color, border: `1px solid ${st.color}55` }}>
                      {st.label}
                    </span>
                    <div style={{ fontWeight: 900, color: '#34d399', marginTop: '4px' }}>${order.agreedPriceUsd} USD</div>
                  </div>
                </div>

                {/* Progress Stepper */}
                {order.status !== 'CANCELLED' && (
                  <div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${COMMISSION_PROGRESS_STEPS.length}, 1fr)`, gap: '4px', marginBottom: '6px' }}>
                      {COMMISSION_PROGRESS_STEPS.map((step, i) => {
                        const done = stepIdx >= i;
                        return (
                          <div key={step} style={{ textAlign: 'center' }}>
                            <div style={{ height: '5px', borderRadius: '999px', background: done ? st.color : 'rgba(255,255,255,0.08)', marginBottom: '3px' }} />
                            <span style={{ fontSize: '0.64rem', color: done ? '#fff' : 'var(--text-muted)' }}>
                              {COMMISSION_STATUSES[step].shortLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Brief */}
                <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', fontSize: '0.86rem', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                  {order.brief}
                  {order.selectedExtras.length > 0 && (
                    <div style={{ marginTop: '6px', fontSize: '0.76rem', color: '#c4b5fd' }}>
                      Extras: {order.selectedExtras.map((e) => `${e.label} (+$${e.priceUsd})`).join(', ')}
                    </div>
                  )}
                  {order.referenceUrls.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                      {order.referenceUrls.map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt={`Ref ${idx + 1}`}
                          onClick={() => setLightboxImage(url)}
                          style={{ width: '58px', height: '58px', objectFit: 'cover', borderRadius: '8px', cursor: 'zoom-in' }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Direct Payment box (0% commission) */}
                {order.status === 'ACCEPTED' && !order.paymentConfirmed && (
                  <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.35)', fontSize: '0.86rem' }}>
                    <strong style={{ color: '#38bdf8' }}>💳 Pago directo al artista (0% comisión de plataforma)</strong>
                    <div style={{ marginTop: '4px', color: 'var(--text-muted)' }}>
                      {order.artist.paymentInfo ? (
                        paymentUrl ? (
                          <a href={paymentUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7dd3fc', textDecoration: 'underline' }}>
                            {paymentUrl} ↗
                          </a>
                        ) : (
                          <span>{order.artist.paymentInfo}</span>
                        )
                      ) : order.artist.kofiUrl ? (
                        <a href={order.artist.kofiUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7dd3fc', textDecoration: 'underline' }}>
                          {order.artist.kofiUrl} ↗
                        </a>
                      ) : (
                        'Coordina el método de pago por chat privado con el artista.'
                      )}
                    </div>
                  </div>
                )}

                {/* WIP Timeline */}
                {order.wipUpdates.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#c4b5fd' }}>🖌️ Avances (WIP)</div>
                    {order.wipUpdates.map((w) => {
                      const wst = COMMISSION_STATUSES[w.stage];
                      return (
                        <div key={w.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.22)', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {w.imageUrl && (
                            <img
                              src={w.imageUrl}
                              alt="Avance WIP"
                              onClick={() => setLightboxImage(w.imageUrl!)}
                              style={{ width: '92px', height: '92px', objectFit: 'cover', borderRadius: '8px', cursor: 'zoom-in', flexShrink: 0 }}
                            />
                          )}
                          <div style={{ flex: 1, minWidth: '180px' }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}>
                              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: wst.color }}>{wst.shortLabel}</span>
                              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{new Date(w.createdAt).toLocaleString('es-ES')}</span>
                            </div>
                            <div style={{ fontSize: '0.86rem' }}>{w.note}</div>
                            {w.clientApproved && (
                              <span style={{ display: 'inline-block', marginTop: '4px', fontSize: '0.72rem', color: '#34d399', fontWeight: 700 }}>
                                ✓ Aprobado por el cliente
                              </span>
                            )}
                          </div>
                          {scope === 'client' && !w.clientApproved && order.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              className="btn"
                              onClick={() => handleApproveWip(order.id, w.id)}
                              style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                            >
                              ✓ Aprobar avance
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Final delivery */}
                {order.finalDeliveryUrl && (
                  <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                    <span style={{ color: '#34d399', fontWeight: 700, fontSize: '0.88rem' }}>🎉 Entrega final disponible</span>
                    <a href={order.finalDeliveryUrl} target="_blank" rel="noopener noreferrer" className="btn" style={{ textDecoration: 'none', padding: '7px 14px', fontSize: '0.8rem' }}>
                      Abrir / Descargar obra ↗
                    </a>
                  </div>
                )}

                {/* Action Bars */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  {scope === 'artist' && order.status !== 'COMPLETED' && order.status !== 'CANCELLED' && (
                    <>
                      {order.status === 'REQUESTED' && (
                        <>
                          <button type="button" className="btn" onClick={() => patchOrder(order.id, { status: 'ACCEPTED' }, 'Solicitud aceptada')}>
                            ✓ Aceptar solicitud
                          </button>
                          <button type="button" className="btn" onClick={() => patchOrder(order.id, { status: 'CANCELLED' }, 'Solicitud rechazada')} style={{ background: 'rgba(239,68,68,0.2)', color: '#f87171' }}>
                            ✕ Rechazar
                          </button>
                        </>
                      )}
                      {order.status === 'ACCEPTED' && !order.paymentConfirmed && (
                        <button type="button" className="btn" onClick={() => patchOrder(order.id, { paymentConfirmed: true, status: 'PAID' }, 'Pago confirmado')}>
                          💰 Confirmar pago recibido
                        </button>
                      )}
                      {['PAID', 'SKETCH', 'IN_PROGRESS', 'REVIEW'].includes(order.status) && (
                        <>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setActiveWipOrderId(activeWipOrderId === order.id ? null : order.id);
                              setWipProgress(Math.max(order.progressPercent, 40));
                            }}
                          >
                            🖌️ Publicar avance (WIP)
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setActiveDeliveryOrderId(activeDeliveryOrderId === order.id ? null : order.id);
                              setDeliveryUrl('');
                            }}
                            style={{ background: 'rgba(16,185,129,0.2)', color: '#34d399', border: '1px solid rgba(16,185,129,0.4)' }}
                          >
                            🎉 Entregar y completar
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {scope === 'client' && (
                    <>
                      {['REQUESTED', 'ACCEPTED'].includes(order.status) && !order.paymentConfirmed && (
                        <button type="button" className="btn" onClick={() => patchOrder(order.id, { status: 'CANCELLED' }, 'Solicitud cancelada')} style={{ background: 'rgba(239,68,68,0.18)', color: '#f87171' }}>
                          Cancelar solicitud
                        </button>
                      )}
                      {order.status === 'COMPLETED' && !order.review && (
                        <button type="button" className="btn" onClick={() => setActiveReviewOrderId(activeReviewOrderId === order.id ? null : order.id)}>
                          ⭐ Dejar reseña verificada
                        </button>
                      )}
                      {order.review && (
                        <span style={{ fontSize: '0.8rem', color: '#fbbf24' }}>
                          Reseña enviada: {'★'.repeat(order.review.rating)}
                        </span>
                      )}
                    </>
                  )}
                </div>

                {/* Inline WIP Composer */}
                {activeWipOrderId === order.id && (
                  <form onSubmit={(e) => handleSendWip(e, order.id)} style={{ padding: '14px', borderRadius: '12px', background: 'rgba(0,0,0,0.25)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <select className="input" value={wipStage} onChange={(e) => setWipStage(e.target.value as any)} style={{ flex: '0 0 180px' }}>
                        <option value="SKETCH">Boceto</option>
                        <option value="IN_PROGRESS">En progreso</option>
                        <option value="REVIEW">En revisión</option>
                      </select>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem' }}>
                        Progreso: {wipProgress}%
                        <input type="range" min={10} max={95} value={wipProgress} onChange={(e) => setWipProgress(Number(e.target.value))} />
                      </label>
                    </div>
                    <textarea
                      className="input"
                      value={wipNote}
                      onChange={(e) => setWipNote(e.target.value)}
                      rows={2}
                      placeholder="Nota del avance (ej. Primer boceto de la pose, dime si quieres cambios)..."
                      required
                    />
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input ref={wipFileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUploadWipImage(e, 'wip')} />
                      <button type="button" onClick={() => wipFileRef.current?.click()} disabled={uploadingWip} className="btn" style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem', padding: '6px 12px' }}>
                        {uploadingWip ? 'Subiendo...' : wipImageUrl ? 'Cambiar imagen WIP' : '+ Subir captura WIP'}
                      </button>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        <input type="checkbox" checked={wipWatermarked} onChange={(e) => setWipWatermarked(e.target.checked)} />
                        Marca de agua automática
                      </label>
                      <button type="submit" className="btn" style={{ marginLeft: 'auto', padding: '7px 16px', fontSize: '0.82rem' }}>
                        Publicar avance
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline Final Delivery */}
                {activeDeliveryOrderId === order.id && (
                  <div style={{ padding: '14px', borderRadius: '12px', background: 'rgba(16,185,129,0.08)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <input
                        className="input"
                        value={deliveryUrl}
                        onChange={(e) => setDeliveryUrl(e.target.value)}
                        placeholder="Pega enlace de descarga (Drive, Mega, etc.) o sube imagen final"
                        style={{ flex: '1 1 260px' }}
                      />
                      <input ref={deliveryFileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleUploadWipImage(e, 'delivery')} />
                      <button type="button" onClick={() => deliveryFileRef.current?.click()} className="btn" style={{ background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem' }}>
                        {uploadingWip ? 'Subiendo...' : 'Subir archivo'}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          await patchOrder(
                            order.id,
                            { status: 'COMPLETED', finalDeliveryUrl: deliveryUrl.trim() || undefined },
                            '¡Comisión entregada y completada!'
                          );
                          setActiveDeliveryOrderId(null);
                        }}
                      >
                        Confirmar entrega
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Review Form */}
                {activeReviewOrderId === order.id && (
                  <form onSubmit={(e) => handleSendReview(e, order.id)} style={{ padding: '14px', borderRadius: '12px', background: 'rgba(251,191,36,0.08)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          style={{ background: 'none', border: 'none', fontSize: '1.4rem', cursor: 'pointer', color: star <= reviewRating ? '#fbbf24' : 'rgba(255,255,255,0.2)' }}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                    <textarea
                      className="input"
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="¿Qué tal la experiencia y calidad final?"
                    />
                    <button type="submit" className="btn" style={{ alignSelf: 'flex-end' }}>Publicar reseña</button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {lightboxImage && <MediaLightbox src={lightboxImage} onClose={() => setLightboxImage(null)} />}
    </div>
  );
}

export default function CommissionsPage() {
  return (
    <ClientOnly>
      <CommissionsDashboardContent />
    </ClientOnly>
  );
}
