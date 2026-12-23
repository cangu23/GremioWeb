'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/lib/ToastContext';
import Link from 'next/link';
import ClientOnly from '@/lib/ClientOnly';
import GiftPlanModal from '@/components/ui/GiftPlanModal';
import CreatorCodeInput from '@/components/ui/CreatorCodeInput';
import { Gift } from '@/components/ui/Icons';
import { KOFI_MEMBERSHIPS_URL } from '@/lib/kofi';

interface PlanInfo {
  name: string;
  price: number;
  description: string;
  stardustMultiplier: number;
  xpMultiplier: number;
  maxImagesPerDay: number;
  badgeColor: string;
  benefits: string[];
}

interface TrialInfo {
  eligible: boolean;
  used: boolean;
  active: boolean;
  plan: string;
  durationDays: number;
  referralBonusDays: number;
  maxBonusDays: number;
  bonusDaysEarned: number;
  endsAt: string | null;
  daysRemaining: number;
}

export default function PremiumPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [plans, setPlans] = useState<Record<string, PlanInfo>>({});
  const [currentPlan, setCurrentPlan] = useState<string>('FREE');
  const [trialInfo, setTrialInfo] = useState<TrialInfo | null>(null);
  const [activatingTrial, setActivatingTrial] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [loadingVerified, setLoadingVerified] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [creatorCode, setCreatorCode] = useState('');

  const handleBuyVerified = async () => {
    if (!user) {
      showToast('Debes iniciar sesión para comprar la verificación', 'info');
      return;
    }
    setLoadingVerified(true);
    try {
      showToast('Abriendo pasarela segura de PayPal para tu insignia de verificación...', 'info');
      const res = await apiFetch('/payments/paypal/create-order', {
        method: 'POST',
        body: JSON.stringify({ amount: 1.5, type: 'VERIFICATION', creatorCode: creatorCode?.trim() || undefined }),
      });
      if (res?.approveUrl) {
        window.location.href = res.approveUrl;
      } else {
        showToast('No se pudo generar la pasarela de PayPal.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error al conectar con PayPal', 'error');
    } finally {
      setLoadingVerified(false);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      try {
        const [plansRes, myPlanRes] = await Promise.all([
          apiFetch('/ecosystem/plans').catch(() => null),
          user ? apiFetch('/ecosystem/plan').catch(() => null) : null,
        ]);

        if (plansRes?.data) setPlans(plansRes.data);
        if (myPlanRes?.data?.plan) setCurrentPlan(myPlanRes.data.plan);
        if (myPlanRes?.data?.trial) setTrialInfo(myPlanRes.data.trial);
        if (myPlanRes?.data?.plan === 'STELLAR') {
          setIsVerified(true);
        } else if (user) {
          // Verificado comprado por separado (verifiedUntil vigente)
          const me = await apiFetch('/users/me').catch(() => null);
          if (me?.verifiedUntil && new Date(me.verifiedUntil).getTime() > Date.now()) setIsVerified(true);
        }
      } catch (err) {
        console.error('Error loading plans:', err);
      }
    };
    loadData();
  }, [user]);

  const handleActivateTrial = async () => {
    if (!user) {
      showToast('Crea tu cuenta o inicia sesión para activar los 7 días gratis', 'info');
      return;
    }
    setActivatingTrial(true);
    try {
      const res = await apiFetch('/ecosystem/plan/trial', { method: 'POST' });
      showToast(
        res?.data?.message || '¡Prueba gratis de 7 días de Stellar Elite activada! Invita amigos para sumar +2 días extra.',
        'success'
      );
      setTimeout(() => window.location.reload(), 1000);
    } catch (err: any) {
      showToast(err?.message || 'No se pudo activar la prueba gratuita', 'error');
    } finally {
      setActivatingTrial(false);
    }
  };

  const handleActivate = async (planKey: string) => {
    if (!user) {
      showToast('Debes iniciar sesión para activar un plan', 'info');
      return;
    }
    setLoadingPlan(true);
    try {
      if (planKey === 'FREE') {
        await apiFetch('/ecosystem/plan/cancel', { method: 'POST' });
        setCurrentPlan('FREE');
        showToast('Has vuelto al plan Explorer gratuito', 'info');
        setTimeout(() => window.location.reload(), 1000);
      } else {
        const priceMap: Record<string, number> = { ASTRO: 2.99, NOVA: 5.99, STELLAR: 12.99 };
        const price = plans[planKey]?.price || priceMap[planKey] || 5.99;

        showToast(`Abriendo pasarela segura de PayPal para Plan ${planKey}...`, 'info');

        const res = await apiFetch('/payments/paypal/create-order', {
          method: 'POST',
          body: JSON.stringify({
            amount: price,
            type: 'PLAN_SUSCRIPTION',
            planKey,
            creatorCode: creatorCode?.trim() || undefined,
          }),
        });

        if (res?.approveUrl) {
          window.location.href = res.approveUrl;
        } else {
          showToast('No se pudo generar la pasarela de PayPal.', 'error');
        }
      }
    } catch (err: any) {
      showToast(err?.message || 'Error al conectar con PayPal', 'error');
    } finally {
      setLoadingPlan(false);
    }
  };

  const CARD_THEMES: Record<string, { border: string; glow: string; badgeBg: string; gradient: string }> = {
    FREE: {
      border: '1px solid rgba(255,255,255,0.1)',
      glow: 'none',
      badgeBg: '#4b5563',
      gradient: 'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(0,0,0,0.2) 100%)',
    },
    ASTRO: {
      border: '1px solid rgba(56, 189, 248, 0.4)',
      glow: '0 0 25px rgba(56, 189, 248, 0.15)',
      badgeBg: '#0284c7',
      gradient: 'linear-gradient(180deg, rgba(56, 189, 248, 0.08) 0%, rgba(2, 132, 199, 0.15) 100%)',
    },
    NOVA: {
      border: '1px solid rgba(192, 132, 252, 0.5)',
      glow: '0 0 30px rgba(192, 132, 252, 0.2)',
      badgeBg: '#9333ea',
      gradient: 'linear-gradient(180deg, rgba(192, 132, 252, 0.1) 0%, rgba(147, 51, 234, 0.2) 100%)',
    },
    STELLAR: {
      border: '1px solid rgba(251, 191, 36, 0.6)',
      glow: '0 0 35px rgba(251, 191, 36, 0.25)',
      badgeBg: 'linear-gradient(135deg, #f59e0b, #d97706)',
      gradient: 'linear-gradient(180deg, rgba(251, 191, 36, 0.12) 0%, rgba(217, 119, 6, 0.22) 100%)',
    },
  };

  return (
    <ClientOnly>
      <div style={{ maxWidth: '1200px', width: '100%', boxSizing: 'border-box', overflowX: 'clip', margin: '0 auto', padding: '32px 16px', color: '#fff' }}>
        {/* HERO BANNER */}
        <div style={{
          textAlign: 'center',
          padding: 'clamp(24px, 5vw, 48px) clamp(16px, 4vw, 24px)',
          borderRadius: '24px',
          background: 'radial-gradient(circle at 50% 30%, rgba(138, 43, 226, 0.25) 0%, rgba(10, 5, 25, 0.9) 70%)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          marginBottom: '48px',
          boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
          boxSizing: 'border-box',
        }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 16px',
            borderRadius: '999px',
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.15)',
            fontSize: '0.85rem',
            fontWeight: 600,
            marginBottom: '16px',
            color: '#fbbf24',
          }}>
            <span>MEMBRESÍAS DE PLATAFORMA</span>
          </div>
          <h1 style={{
            fontSize: 'clamp(1.75rem, 6vw, 2.8rem)',
            fontWeight: 900,
            marginBottom: '16px',
            background: 'linear-gradient(135deg, #fff 30%, #c084fc 70%, #fbbf24 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '-1px',
            overflowWrap: 'break-word',
          }}>
            Potencia tu Experiencia en Gremio Estelar
          </h1>
          <p style={{
            fontSize: 'clamp(0.95rem, 2.8vw, 1.1rem)',
            color: 'var(--text-muted, #a1a1aa)',
            maxWidth: '640px',
            margin: '0 auto 24px',
            lineHeight: 1.6,
          }}>
            Nuestra filosofía: <strong style={{ color: '#fff' }}>El usuario gratuito disfruta todo el contenido</strong>. Los planes Premium multiplican tu Stardust, potencian tus niveles y desbloquean prestigio visual épico.
          </p>

          <button
            onClick={() => setShowGiftModal(true)}
            className="btn"
            style={{
              padding: '12px 28px',
              fontSize: '0.95rem',
              fontWeight: 800,
              borderRadius: '999px',
              background: 'linear-gradient(135deg, rgba(147, 51, 234, 0.3), rgba(192, 132, 252, 0.3))',
              border: '1.5px solid #c084fc',
              color: '#fff',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 0 20px rgba(147, 51, 234, 0.3)',
              transition: 'all 0.25s ease',
            }}
          >
            <Gift size={18} /> Regalar Plan Premium a un Amigo
          </button>
        </div>

        {/* FREE TRIAL MARKETING BANNER */}
        {(!user || trialInfo?.eligible || trialInfo?.active) && (
          <div style={{
            borderRadius: '20px',
            background: trialInfo?.active
              ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.14) 0%, rgba(251, 191, 36, 0.12) 100%)'
              : 'linear-gradient(135deg, rgba(251, 191, 36, 0.16) 0%, rgba(147, 51, 234, 0.18) 100%)',
            border: trialInfo?.active
              ? '1px solid rgba(16, 185, 129, 0.45)'
              : '1px solid rgba(251, 191, 36, 0.5)',
            boxShadow: trialInfo?.active
              ? '0 0 28px rgba(16, 185, 129, 0.14)'
              : '0 0 32px rgba(251, 191, 36, 0.16)',
            padding: '24px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '18px',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '28px',
            boxSizing: 'border-box',
          }}>
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.74rem',
                fontWeight: 800,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: trialInfo?.active ? '#34d399' : '#fbbf24',
                marginBottom: '6px',
              }}>
                {trialInfo?.active ? '✦ PRUEBA ACTIVA' : '✦ PRUEBA GRATUITA DE 7 DÍAS'}
              </div>
              {trialInfo?.active ? (
                <>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#fff', marginBottom: '4px' }}>
                    Prueba gratis de Stellar Elite activa · Te {trialInfo.daysRemaining === 1 ? 'queda 1 día' : `quedan ${trialInfo.daysRemaining} días`}
                    {trialInfo.endsAt && (
                      <span style={{ fontWeight: 600, color: '#cbd5e1', fontSize: '0.9rem' }}>
                        {' '}(hasta el {new Date(trialInfo.endsAt).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })})
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.86rem', color: 'var(--text-muted, #cbd5e1)', lineHeight: 1.5 }}>
                    Disfrutas acceso total sin tarjeta.
                    {trialInfo.bonusDaysEarned > 0
                      ? ` Ya sumaste +${trialInfo.bonusDaysEarned} días extra por invitaciones.`
                      : ' Comparte tu enlace para sumar días gratis.'}
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#fff', marginBottom: '4px' }}>
                    Prueba Stellar Elite GRATIS por 7 días — Sin tarjeta · Acceso total a todo
                  </div>
                  <div style={{ fontSize: '0.86rem', color: '#e4e4e7', lineHeight: 1.5 }}>
                    +2 días gratis por cada amigo invitado (hasta +14 días extra). Una vez por cuenta; al terminar vuelves automáticamente al plan gratuito sin cargos.
                  </div>
                </>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {!user ? (
                <Link
                  href="/register"
                  style={{
                    padding: '12px 24px',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #fbbf24, #d97706)',
                    color: '#000',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    textDecoration: 'none',
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    boxSizing: 'border-box',
                    boxShadow: '0 4px 16px rgba(251, 191, 36, 0.35)',
                  }}
                >
                  Crear cuenta y probar gratis
                </Link>
              ) : trialInfo?.active ? (
                <Link
                  href="/invitar"
                  style={{
                    padding: '12px 22px',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    textDecoration: 'none',
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    boxSizing: 'border-box',
                  }}
                >
                  +2 días gratis invitando amigos →
                </Link>
              ) : (
                <button
                  onClick={handleActivateTrial}
                  disabled={activatingTrial}
                  style={{
                    padding: '12px 24px',
                    borderRadius: '12px',
                    border: 'none',
                    cursor: activatingTrial ? 'wait' : 'pointer',
                    background: 'linear-gradient(135deg, #fbbf24, #d97706)',
                    color: '#000',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    minHeight: '44px',
                    boxShadow: '0 4px 16px rgba(251, 191, 36, 0.35)',
                  }}
                >
                  {activatingTrial ? 'Activando prueba...' : '✦ Activar 7 días gratis (Sin tarjeta)'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* VERIFICATION BADGE CARD */}
        <div style={{
          borderRadius: '20px',
          background: 'linear-gradient(180deg, rgba(29, 155, 240, 0.1) 0%, rgba(2, 132, 199, 0.15) 100%)',
          border: '1px solid rgba(29, 155, 240, 0.45)',
          boxShadow: '0 0 25px rgba(29, 155, 240, 0.15)',
          padding: '28px 24px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '20px',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '32px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flex: '1 1 240px', minWidth: 0 }}>
            <div style={{
              width: '56px', height: '56px', borderRadius: '50%', flexShrink: 0,
              background: 'radial-gradient(circle at 30% 30%, #1d9bf0, #0b6bc0)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 0 20px rgba(29, 155, 240, 0.5)',
            }}>
              <svg width="26" height="26" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" fill="rgba(255,255,255,0.15)"/>
                <polyline points="7.5 12.5 10.5 15.5 16.5 8.5" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#fff', marginBottom: '4px' }}>
                Insignia de Verificación Oficial <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1d9bf0' }}>— para cualquier usuario</span>
              </div>
              <div style={{ fontSize: '0.88rem', color: 'var(--text-muted, #a1a1aa)' }}>
                Insignia azul oficial junto a tu nombre en posts, chats, perfiles y líderes. Renovable mensualmente.
                {currentPlan === 'STELLAR' && ' Ya incluida con tu Plan Stellar Elite.'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            {currentPlan === 'STELLAR' || isVerified ? (
              <span style={{ color: '#00e676', fontWeight: 800, fontSize: '0.95rem' }}>✓ Verificado activo</span>
            ) : (
              <>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#fff' }}>$1.50</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>/mes</div>
                </div>
                <button
                  onClick={handleBuyVerified}
                  disabled={loadingVerified}
                  style={{
                    padding: '12px 24px', borderRadius: '12px', border: 'none', cursor: 'pointer',
                    fontWeight: 800, fontSize: '0.95rem', color: '#fff',
                    background: 'linear-gradient(135deg, #1d9bf0, #0b6bc0)',
                    boxShadow: '0 4px 14px rgba(29, 155, 240, 0.35)',
                    transition: 'all 0.2s ease',
                  }}
                >
                  {loadingVerified ? 'Abriendo PayPal...' : 'Obtener Verificación'}
                </button>
                <a
                  href={KOFI_MEMBERSHIPS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    padding: '12px 18px', borderRadius: '12px',
                    border: '1px solid rgba(255, 94, 91, 0.45)',
                    background: 'rgba(255, 94, 91, 0.12)',
                    color: '#fff', fontWeight: 800, fontSize: '0.9rem',
                    textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px',
                    minHeight: '44px', boxSizing: 'border-box',
                  }}
                >
                  ☕ Pagar con Ko-fi / Tarjeta
                </a>
              </>
            )}
          </div>
        </div>

        {/* CREATOR CODE SECTION */}
        <div style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          padding: '18px 22px',
          marginBottom: '28px',
          maxWidth: '560px',
          marginLeft: 'auto',
          marginRight: 'auto',
        }}>
          <CreatorCodeInput
            value={creatorCode}
            onChange={setCreatorCode}
          />
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted, #a1a1aa)', margin: '10px 0 0', textAlign: 'center' }}>
            ¿Pagas con Ko-fi? Usa tu mismo correo o escribe tu <strong>@usuario</strong>
            {creatorCode?.trim() ? <> y <strong>codigo:{creatorCode.trim()}</strong></> : <> y <strong>codigo:TU_CODIGO</strong></>} en el mensaje.
          </p>
        </div>

        {/* PLAN CARDS GRID */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))',
          gap: '24px',
          marginBottom: '64px',
        }}>
          {['FREE', 'ASTRO', 'NOVA', 'STELLAR'].map((key) => {
            const plan = plans[key];
            const theme = CARD_THEMES[key];
            const isCurrent = currentPlan === key;

            return (
              <div
                key={key}
                style={{
                  borderRadius: '20px',
                  background: theme.gradient,
                  border: theme.border,
                  boxShadow: theme.glow,
                  padding: '28px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  position: 'relative',
                  transition: 'transform 0.25s ease, box-shadow 0.25s ease',
                }}
              >
                {key === 'STELLAR' && (
                  <div style={{
                    position: 'absolute',
                    top: '-12px',
                    right: '20px',
                    background: 'linear-gradient(135deg, #fbbf24, #f59e0b)',
                    color: '#000',
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    padding: '4px 12px',
                    borderRadius: '999px',
                    boxShadow: '0 4px 12px rgba(251, 191, 36, 0.4)',
                    textTransform: 'uppercase',
                  }}>
                    MÁS POPULAR
                  </div>
                )}

                <div>
                  <div style={{
                    display: 'inline-flex',
                    padding: '4px 12px',
                    borderRadius: '8px',
                    background: theme.badgeBg,
                    color: '#fff',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    marginBottom: '16px',
                  }}>
                    {plan?.name || key}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '2.4rem', fontWeight: 900, color: '#fff' }}>
                      {key === 'FREE' ? 'Gratis' : `$${plan?.price || '0'}`}
                    </span>
                    {key !== 'FREE' && (
                      <span style={{ color: 'var(--text-muted, #a1a1aa)', fontSize: '0.9rem' }}>/mes</span>
                    )}
                  </div>

                  <p style={{ fontSize: '0.88rem', color: 'var(--text-muted, #a1a1aa)', marginBottom: '24px', minHeight: '40px' }}>
                    {plan?.description || 'Plan de plataforma'}
                  </p>

                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '20px', marginBottom: '24px' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#fbbf24', marginBottom: '12px' }}>
                      BENEFICIOS DESTACADOS:
                    </div>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {plan?.benefits?.map((b, idx) => (
                        <li key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '0.84rem', color: '#e4e4e7' }}>
                          <span style={{ color: plan?.badgeColor || '#38bdf8', fontWeight: 900 }}>✓</span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {key === 'STELLAR' && !isCurrent && trialInfo?.eligible && (
                    <button
                      disabled={activatingTrial || loadingPlan}
                      onClick={handleActivateTrial}
                      style={{
                        width: '100%',
                        padding: '12px',
                        borderRadius: '12px',
                        border: '1px solid rgba(251, 191, 36, 0.6)',
                        fontWeight: 800,
                        fontSize: '0.9rem',
                        cursor: activatingTrial ? 'wait' : 'pointer',
                        background: 'rgba(251, 191, 36, 0.14)',
                        color: '#fbbf24',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      {activatingTrial ? 'Activando...' : '✦ Probar 7 días gratis'}
                    </button>
                  )}
                  <button
                    disabled={loadingPlan || (isCurrent && !(key === 'STELLAR' && trialInfo?.active))}
                    onClick={() => {
                      if (key === 'STELLAR' && isCurrent && trialInfo?.active) {
                        handleActivate('STELLAR');
                        return;
                      }
                      handleActivate(key);
                    }}
                    style={{
                      width: '100%',
                      padding: '14px',
                      borderRadius: '12px',
                      border: 'none',
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      cursor: isCurrent && !(key === 'STELLAR' && trialInfo?.active) ? 'default' : 'pointer',
                      background: isCurrent && !(key === 'STELLAR' && trialInfo?.active)
                        ? 'rgba(255,255,255,0.1)'
                        : key === 'STELLAR'
                        ? 'linear-gradient(135deg, #fbbf24, #d97706)'
                        : key === 'NOVA'
                        ? 'linear-gradient(135deg, #c084fc, #9333ea)'
                        : key === 'ASTRO'
                        ? 'linear-gradient(135deg, #38bdf8, #0284c7)'
                        : 'rgba(255,255,255,0.15)',
                      color: isCurrent && !(key === 'STELLAR' && trialInfo?.active) ? '#a1a1aa' : key === 'STELLAR' ? '#000' : '#fff',
                      boxShadow: isCurrent && !(key === 'STELLAR' && trialInfo?.active) ? 'none' : '0 4px 14px rgba(0,0,0,0.3)',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    {key === 'STELLAR' && isCurrent && trialInfo?.active
                      ? `Prueba activa (${trialInfo.daysRemaining} días) · Asegurar mes`
                      : isCurrent
                      ? 'Plan Actual'
                      : key === 'FREE'
                      ? 'Elegir Gratuito'
                      : `Activar Plan ${key}`}
                  </button>
                  {key !== 'FREE' && (!isCurrent || (key === 'STELLAR' && trialInfo?.active)) && (
                    <a
                      href={KOFI_MEMBERSHIPS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '12px',
                        border: '1px solid rgba(255, 94, 91, 0.45)',
                        background: 'rgba(255, 94, 91, 0.12)',
                        color: '#fff',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        textDecoration: 'none',
                        textAlign: 'center',
                        boxSizing: 'border-box',
                      }}
                    >
                      ☕ Pagar con Ko-fi / Tarjeta
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* COMPARISON TABLE */}
        <div style={{
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '20px',
          padding: 'clamp(16px, 4vw, 32px)',
          maxWidth: '100%',
          boxSizing: 'border-box',
        }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '24px', textAlign: 'center' }}>
            Comparativa Completa de Beneficios
          </h2>
          <div style={{ width: '100%', maxWidth: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>Característica</th>
                  <th style={{ padding: '12px 16px', color: '#888' }}>FREE</th>
                  <th style={{ padding: '12px 16px', color: '#38bdf8' }}>ASTRO</th>
                  <th style={{ padding: '12px 16px', color: '#c084fc' }}>NOVA</th>
                  <th style={{ padding: '12px 16px', color: '#fbbf24' }}>STELLAR</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { feature: 'Multiplicador de Stardust (Moneda)', free: '×1.0', astro: '×1.2 (+20%)', nova: '×1.5 (+50%)', stellar: '×2.0 (+100%)' },
                  { feature: 'Multiplicador de Experiencia (XP)', free: '×1.0', astro: '×1.5', nova: '×2.0', stellar: '×3.0' },
                  { feature: 'Límite de imágenes por día', free: '20', astro: '100', nova: '100', stellar: '500' },
                  { feature: 'Badge de Plan exclusivo', free: '—', astro: 'Azul', nova: 'Morado', stellar: 'Dorado Animado' },
                  { feature: 'Borde de avatar personalizado', free: 'Estático', astro: 'Azul neón', nova: 'Morado pulsante', stellar: 'Dorado animado' },
                  { feature: 'Personalización de Banner', free: 'Color Base', astro: 'Gradiente / Imagen', nova: 'Banner GIF Animado', stellar: 'Video / Animado' },
                  { feature: 'Efectos de Partículas en Perfil', free: '—', astro: '—', nova: '—', stellar: 'Cósmicas' },
                  { feature: 'Mascota Virtual Acompañante', free: '—', astro: '—', nova: '—', stellar: 'Incluido' },
                  { feature: 'Publicaciones y chats', free: 'Ilimitados', astro: 'Ilimitados', nova: 'Ilimitados', stellar: 'Ilimitados' },
                ].map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                    <td style={{ padding: '14px 16px', fontWeight: 600 }}>{row.feature}</td>
                    <td style={{ padding: '14px 16px', color: '#a1a1aa' }}>{row.free}</td>
                    <td style={{ padding: '14px 16px', color: '#38bdf8' }}>{row.astro}</td>
                    <td style={{ padding: '14px 16px', color: '#c084fc' }}>{row.nova}</td>
                    <td style={{ padding: '14px 16px', color: '#fbbf24', fontWeight: 700 }}>{row.stellar}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <GiftPlanModal
        isOpen={showGiftModal}
        onClose={() => setShowGiftModal(false)}
      />
    </ClientOnly>
  );
}
