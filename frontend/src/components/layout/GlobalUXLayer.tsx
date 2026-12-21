'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const TOUR_STORAGE_KEY = 'gremio_welcome_tour_v1';

const TOUR_STEPS = [
  {
    title: 'Bienvenido a Gremio Estelar',
    body: 'Explora VTubers, Streamers, Eventos, Gremios y Noticias desde la barra superior o el menú móvil.',
  },
  {
    title: 'Buscador Instantáneo',
    body: 'Pulsa Ctrl+K o / en cualquier momento para buscar usuarios, gremios, hashtags y navegar con ↑↓ y Enter.',
  },
  {
    title: 'Polvo Estelar y Pase Estelar',
    body: 'Participa en la comunidad, reclama recompensas diarias y desbloquea cosméticos, audio de perfil y tu ID Card.',
  },
  {
    title: 'Atajos de Navegación',
    body: 'Pulsa ? cuando quieras para ver todos los atajos rápidos o volver a abrir esta guía.',
  },
];

const SHORTCUTS = [
  { keys: 'Ctrl+K / /', desc: 'Abrir buscador instantáneo' },
  { keys: '?', desc: 'Mostrar u ocultar estos atajos' },
  { keys: 'g h', desc: 'Ir al inicio / Feed' },
  { keys: 'g v', desc: 'Ir a VTubers' },
  { keys: 'g s', desc: 'Ir a Streamers' },
  { keys: 'g n', desc: 'Ir a Noticias' },
  { keys: 'g p', desc: 'Ir al Pase Estelar' },
  { keys: 'g l', desc: 'Ir a Clasificación' },
  { keys: 'g m', desc: 'Ir a Premium' },
  { keys: 'Esc', desc: 'Cerrar ventana o guía' },
];

const GO_ROUTES: Record<string, string> = {
  h: '/',
  v: '/vtubers',
  s: '/streamers',
  n: '/news',
  p: '/pass',
  l: '/leaderboard',
  m: '/premium',
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function GlobalUXLayer() {
  const pathname = usePathname();
  const router = useRouter();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const gArmedUntil = useRef(0);

  const isExcluded =
    pathname === '/login' || pathname === '/register' || pathname?.startsWith('/admin');

  useEffect(() => {
    if (isExcluded || typeof window === 'undefined') return;
    try {
      if (!localStorage.getItem(TOUR_STORAGE_KEY)) {
        const timer = window.setTimeout(() => setShowTour(true), 1200);
        return () => window.clearTimeout(timer);
      }
    } catch {}
  }, [isExcluded]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showShortcuts) setShowShortcuts(false);
        else if (showTour) {
          setShowTour(false);
          try { localStorage.setItem(TOUR_STORAGE_KEY, 'done'); } catch {}
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;

      const key = e.key.toLowerCase();
      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        window.dispatchEvent(new Event('open-global-search'));
        return;
      }

      const now = Date.now();
      if (now < gArmedUntil.current && GO_ROUTES[key]) {
        e.preventDefault();
        gArmedUntil.current = 0;
        router.push(GO_ROUTES[key]);
        return;
      }

      if (key === 'g') {
        gArmedUntil.current = now + 900;
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [router, showShortcuts, showTour]);

  const finishTour = () => {
    setShowTour(false);
    setTourStep(0);
    try { localStorage.setItem(TOUR_STORAGE_KEY, 'done'); } catch {}
  };

  if (isExcluded) return null;

  return (
    <>
      {showTour && (
        <aside
          aria-label="Guía de bienvenida"
          style={{
            position: 'fixed',
            right: '16px',
            bottom: '20px',
            zIndex: 10020,
            width: 'min(340px, calc(100vw - 24px))',
            padding: '18px',
            borderRadius: '18px',
            background: 'rgba(13, 14, 26, 0.96)',
            border: '1px solid rgba(139, 92, 246, 0.45)',
            boxShadow: '0 18px 46px rgba(0, 0, 0, 0.58), 0 0 24px rgba(139, 92, 246, 0.16)',
            backdropFilter: 'blur(16px)',
            color: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a78bfa', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
              Guía rápida · {tourStep + 1}/{TOUR_STEPS.length}
            </span>
            <button
              type="button"
              onClick={finishTour}
              style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: '2px 6px' }}
            >
              Saltar
            </button>
          </div>
          <h4 style={{ margin: '0 0 6px', fontSize: '0.98rem', fontWeight: 800 }}>
            {TOUR_STEPS[tourStep].title}
          </h4>
          <p style={{ margin: '0 0 14px', fontSize: '0.82rem', lineHeight: 1.5, color: '#cbd5e1' }}>
            {TOUR_STEPS[tourStep].body}
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '5px' }}>
              {TOUR_STEPS.map((_, idx) => (
                <span
                  key={idx}
                  style={{
                    width: idx === tourStep ? '16px' : '6px',
                    height: '6px',
                    borderRadius: '999px',
                    background: idx === tourStep ? '#8b5cf6' : 'rgba(255,255,255,0.2)',
                    transition: 'all 0.2s ease',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {tourStep > 0 && (
                <button
                  type="button"
                  onClick={() => setTourStep((s) => s - 1)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255,255,255,0.14)',
                    background: 'transparent',
                    color: '#e2e8f0',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Anterior
                </button>
              )}
              <button
                type="button"
                onClick={() => (tourStep < TOUR_STEPS.length - 1 ? setTourStep((s) => s + 1) : finishTour())}
                style={{
                  padding: '6px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#fff',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {tourStep < TOUR_STEPS.length - 1 ? 'Siguiente' : '¡Listo!'}
              </button>
            </div>
          </div>
        </aside>
      )}

      {showShortcuts && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10060,
            background: 'rgba(0,0,0,0.72)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setShowShortcuts(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(420px, 100%)',
              padding: '22px',
              borderRadius: '18px',
              background: 'rgba(15, 16, 28, 0.96)',
              border: '1px solid rgba(139, 92, 246, 0.35)',
              boxShadow: '0 22px 54px rgba(0,0,0,0.6)',
              color: '#f8fafc',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Atajos de teclado</h3>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1rem', cursor: 'pointer' }}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
              {SHORTCUTS.map((s) => (
                <div key={s.keys} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <span style={{ color: '#cbd5e1' }}>{s.desc}</span>
                  <kbd style={{ padding: '2px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.16)', color: '#e2e8f0', fontSize: '0.75rem', fontFamily: 'monospace' }}>
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowShortcuts(false);
                setTourStep(0);
                setShowTour(true);
              }}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                border: '1px solid rgba(139,92,246,0.45)',
                background: 'rgba(139,92,246,0.14)',
                color: '#c4b5fd',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Ver guía de bienvenida
            </button>
          </div>
        </div>
      )}
    </>
  );
}
