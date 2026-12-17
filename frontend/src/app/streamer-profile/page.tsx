'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/AuthContext';
import { apiFetch } from '@/lib/api';
import { useRouter } from 'next/navigation';
import ClientOnly from '@/lib/ClientOnly';
import { useToast } from '@/lib/ToastContext';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { STREAMER_SURVEY_QUESTIONS, type SurveyAnswers, hasAnyRole } from '@gremio-estelar/shared';
import Link from 'next/link';
import CreatorProfileStudio from '@/components/profile/CreatorProfileStudio';

function StreamerProfileEditor() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();

  const [mounted, setMounted] = useState(false);
  const [showSurvey, setShowSurvey] = useState(false);
  const [surveyAnswers, setSurveyAnswers] = useState<SurveyAnswers>({});
  const [submittingRequest, setSubmittingRequest] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return (
      <div className="container" style={{ padding: '48px', textAlign: 'center' }}>
        <span
          style={{
            width: '26px',
            height: '26px',
            border: '2px solid rgba(255,255,255,0.1)',
            borderTopColor: 'var(--primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
            display: 'inline-block',
          }}
        />
      </div>
    );
  }
  if (!user) return null;

  const isOfficialStreamer =
    hasAnyRole(user.role, ['STREAMER', 'MAID', 'ADMIN', 'MODERATOR', 'STAFF', 'MOD', 'OWNER']) ||
    (user as any).streamerProfile?.isApproved === true;

  if (isOfficialStreamer) {
    return <CreatorProfileStudio mode="streamer" />;
  }

  return (
    <>
      <div
        className="container"
        style={{
          paddingTop: '64px',
          paddingBottom: '48px',
          maxWidth: '600px',
          margin: '0 auto',
          textAlign: 'center',
        }}
      >
        <div
          className="glass"
          style={{
            padding: '40px 28px',
            borderRadius: '24px',
            border: '1px solid rgba(6, 182, 212, 0.28)',
            background: 'radial-gradient(circle at top, rgba(6,182,212,0.12), transparent 65%), rgba(15, 16, 28, 0.78)',
          }}
        >
          <div style={{ fontSize: '2.8rem', marginBottom: '16px' }}>🎙️</div>
          <h1 style={{ fontSize: '1.9rem', fontWeight: 900, marginBottom: '12px' }}>
            ¿Quieres ser Streamer Oficial?
          </h1>
          <p
            style={{
              color: 'var(--text-muted)',
              fontSize: '0.96rem',
              lineHeight: 1.7,
              marginBottom: '28px',
            }}
          >
            Esta sección es exclusiva para streamers oficiales del Gremio. Si transmites contenido y quieres unirte al grupo, envía tu solicitud y los administradores la evaluarán.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setShowSurvey(true)}
              className="btn"
              style={{
                padding: '13px 28px',
                fontSize: '1rem',
                fontWeight: 800,
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #06b6d4, #7c3aed)',
                color: '#fff',
                boxShadow: '0 8px 28px rgba(6,182,212,0.28)',
              }}
            >
              Solicitar ser Streamer Oficial
            </button>
            <Link
              href="/"
              className="btn btn--outline"
              style={{
                padding: '10px 22px',
                fontSize: '0.88rem',
                borderRadius: '10px',
              }}
            >
              Volver al inicio
            </Link>
          </div>
        </div>
      </div>

      {mounted &&
        showSurvey &&
        createPortal(
          <div
            onClick={() => setShowSurvey(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(5, 6, 14, 0.8)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10000,
              padding: '20px',
            }}
          >
            <div
              className="glass"
              onClick={(e) => e.stopPropagation()}
              style={{
                padding: '28px',
                borderRadius: '22px',
                width: '100%',
                maxWidth: '640px',
                maxHeight: '88dvh',
                overflowY: 'auto',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h2 style={{ fontSize: '1.28rem', fontWeight: 800, margin: 0 }}>Cuestionario Streamer</h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: '4px', marginBottom: 0 }}>
                    Responde estas preguntas para que los admins evalúen tu solicitud
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSurvey(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.4rem', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '24px' }}>
                {STREAMER_SURVEY_QUESTIONS.map((q) => (
                  <div key={q.id} className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.9rem', marginBottom: '6px' }}>
                      {q.question}
                      {q.required && <span style={{ color: 'var(--warm)', marginLeft: '4px' }}>*</span>}
                    </label>
                    {q.type === 'textarea' ? (
                      <textarea
                        className="input"
                        value={surveyAnswers[q.id] || ''}
                        onChange={(e) => setSurveyAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder={q.placeholder}
                        style={{ minHeight: '72px', resize: 'vertical', borderRadius: '10px' }}
                      />
                    ) : (
                      <input
                        className="input"
                        value={surveyAnswers[q.id] || ''}
                        onChange={(e) => setSurveyAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder={q.placeholder}
                      />
                    )}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setShowSurvey(false)}
                  className="btn btn--outline"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const missing = STREAMER_SURVEY_QUESTIONS.filter((q) => q.required && !surveyAnswers[q.id]?.trim()).map(
                      (q) => q.question
                    );
                    if (missing.length > 0) {
                      showToast(`Responde: ${missing[0].substring(0, 50)}...`, 'error');
                      return;
                    }

                    setSubmittingRequest(true);
                    try {
                      await apiFetch('/streamers/request', {
                        method: 'POST',
                        body: JSON.stringify({
                          type: 'STREAMER',
                          displayName: user.displayName || user.username,
                          avatarUrl: user.avatarUrl || undefined,
                          surveyAnswers,
                        }),
                      });
                      showToast('Solicitud enviada. Los admins la evaluarán y recibirás una notificación.', 'success');
                      setSurveyAnswers({});
                      setShowSurvey(false);
                    } catch (err: unknown) {
                      showToast(`Error: ${err instanceof Error ? err.message : 'Error desconocido'}`, 'error');
                    } finally {
                      setSubmittingRequest(false);
                    }
                  }}
                  disabled={submittingRequest}
                  className="btn"
                  style={{
                    background: 'linear-gradient(135deg, #06b6d4, #7c3aed)',
                    color: '#fff',
                    fontWeight: 800,
                  }}
                >
                  {submittingRequest ? 'Enviando...' : 'Enviar Solicitud'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default function StreamerProfilePage() {
  return (
    <ErrorBoundary>
      <ClientOnly fallback={<div suppressHydrationWarning className="container" style={{ padding: '40px', textAlign: 'center' }}>Cargando...</div>}>
        <StreamerProfileEditor />
      </ClientOnly>
    </ErrorBoundary>
  );
}
