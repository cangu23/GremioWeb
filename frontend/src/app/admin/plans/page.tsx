'use client';

export const dynamic = 'force-dynamic';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

interface PlanBenefitInfo {
  name: string;
  price: number;
  description: string;
  stardustMultiplier: number;
  xpMultiplier: number;
  maxImagesPerDay: number;
  badgeColor: string;
  benefits: string[];
}

const PLAN_ORDER = ['FREE', 'ASTRO', 'NOVA', 'STELLAR'];

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<Record<string, PlanBenefitInfo> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch('/ecosystem/plans')
      .then((res) => {
        if (!active) return;
        if (res?.data && typeof res.data === 'object') {
          setPlans(res.data);
        } else {
          setError('No se pudieron cargar los planes desde el servidor.');
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Error al consultar los planes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const orderedKeys = plans
    ? [...PLAN_ORDER.filter((k) => plans[k]), ...Object.keys(plans).filter((k) => !PLAN_ORDER.includes(k))]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#fff', margin: 0 }}>
            Planes Premium (Configuración Real)
          </h1>
          <p style={{ fontSize: '0.82rem', color: '#a0a0a0', margin: '4px 0 0' }}>
            Vista de solo lectura sincronizada directamente con los precios, multiplicadores y límites activos en el servidor.
          </p>
        </div>

        <span style={{
          padding: '8px 14px',
          borderRadius: '8px',
          background: 'rgba(16, 185, 129, 0.14)',
          border: '1px solid rgba(16, 185, 129, 0.4)',
          color: '#34d399',
          fontWeight: 800,
          fontSize: '0.75rem',
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
        }}>
          Fuente: Backend en vivo
        </span>
      </div>

      {loading && (
        <div style={{ padding: '32px', textAlign: 'center', color: '#a0a0a0', background: '#0d0d12', border: '1px solid #1a1a20', borderRadius: '8px' }}>
          Cargando planes activos...
        </div>
      )}

      {!loading && error && (
        <div style={{ padding: '20px', color: '#f87171', background: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.35)', borderRadius: '8px' }}>
          {error}
        </div>
      )}

      {!loading && !error && plans && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
          {orderedKeys.map((key) => {
            const p = plans[key];
            const accent = p.badgeColor || '#a0a0a0';
            return (
              <div
                key={key}
                style={{
                  background: '#0d0d12',
                  border: `1px solid ${accent}55`,
                  borderRadius: '10px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: accent, fontWeight: 800, letterSpacing: '0.08em' }}>{key}</div>
                    <h2 style={{ margin: '2px 0 0', fontSize: '1.1rem', color: '#fff', fontWeight: 800 }}>{p.name}</h2>
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 900, color: accent }}>
                    ${p.price.toFixed(2)}<span style={{ fontSize: '0.7rem', color: '#a0a0a0', fontWeight: 600 }}>/mes</span>
                  </div>
                </div>

                <p style={{ margin: 0, fontSize: '0.8rem', color: '#a0a0a0' }}>{p.description}</p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', background: '#050505', border: '1px solid #1a1a20', borderRadius: '6px', padding: '10px', textAlign: 'center' }}>
                  <div>
                    <div style={{ fontSize: '0.66rem', color: '#71717a', textTransform: 'uppercase' }}>Stardust</div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#fbbf24' }}>×{p.stardustMultiplier}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.66rem', color: '#71717a', textTransform: 'uppercase' }}>XP</div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#38bdf8' }}>×{p.xpMultiplier}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.66rem', color: '#71717a', textTransform: 'uppercase' }}>Imgs/día</div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#34d399' }}>{p.maxImagesPerDay}</div>
                  </div>
                </div>

                <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.78rem', color: '#d4d4d8' }}>
                  {p.benefits.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
