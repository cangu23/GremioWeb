'use client';

export const dynamic = 'force-dynamic';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

interface MatrixColumn {
  id: string;
  label: string;
  color: string;
}

interface MatrixItem {
  id: string;
  name: string;
  description: string;
  allowedRoles: string[];
}

interface MatrixCategory {
  category: string;
  items: MatrixItem[];
}

interface MatrixPayload {
  columns: MatrixColumn[];
  categories: MatrixCategory[];
}

export default function PermissionMatrixPage() {
  const [matrix, setMatrix] = useState<MatrixPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('ALL');

  useEffect(() => {
    let active = true;
    apiFetch('/admin/permissions')
      .then((res) => {
        if (!active) return;
        if (res?.data?.columns && res?.data?.categories) {
          setMatrix(res.data);
        } else {
          setError('No se pudo cargar la matriz de permisos.');
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Error al cargar la matriz de permisos.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const columns = matrix?.columns ?? [];
  const categories = matrix?.categories ?? [];
  const query = search.trim().toLowerCase();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#fff', margin: 0 }}>
            Matriz Real de Permisos
          </h1>
          <p style={{ fontSize: '0.82rem', color: '#a0a0a0', margin: '4px 0 0' }}>
            Vista de solo lectura alimentada directamente desde las reglas de seguridad que aplica el servidor.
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

      {/* Filters Bar */}
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', background: '#0d0d12', padding: '14px', borderRadius: '8px', border: '1px solid #1a1a20' }}>
        <input
          type="text"
          placeholder="Buscar permiso por nombre o ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            flex: '1 1 240px', padding: '8px 14px', background: '#050505',
            border: '1px solid #262626', color: '#fff', fontSize: '0.85rem', borderRadius: '6px', outline: 'none',
          }}
        />
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          style={{
            padding: '8px 14px', background: '#050505',
            border: '1px solid #262626', color: '#fff', fontSize: '0.85rem', borderRadius: '6px', outline: 'none',
          }}
        >
          <option value="ALL">Todas las Categorías</option>
          {categories.map((c) => (
            <option key={c.category} value={c.category}>{c.category}</option>
          ))}
        </select>
      </div>

      {/* Legend Bar */}
      <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 700, background: '#08080c', padding: '10px 16px', borderRadius: '6px', border: '1px solid #1a1a20' }}>
        <span style={{ color: '#34d399', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: '#34d399' }} /> PERMITIDO
        </span>
        <span style={{ color: '#71717a', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: '#3f3f46' }} /> NO PERMITIDO
        </span>
      </div>

      {loading && (
        <div style={{ padding: '32px', textAlign: 'center', color: '#a0a0a0', background: '#0d0d12', border: '1px solid #1a1a20', borderRadius: '8px' }}>
          Cargando reglas reales del servidor...
        </div>
      )}

      {!loading && error && (
        <div style={{ padding: '20px', color: '#f87171', background: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.35)', borderRadius: '8px' }}>
          {error}
        </div>
      )}

      {!loading && !error && (
        <div style={{ overflowX: 'auto', background: '#0d0d12', border: '1px solid #1a1a20', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', color: '#fff' }}>
            <thead>
              <tr style={{ background: '#050505', borderBottom: '2px solid #1a1a20' }}>
                <th style={{ textAlign: 'left', padding: '14px 16px', minWidth: '260px', position: 'sticky', left: 0, background: '#050505', zIndex: 2 }}>
                  Permiso en Backend
                </th>
                {columns.map((col) => (
                  <th key={col.id} style={{ padding: '12px 10px', textAlign: 'center', color: col.color, fontWeight: 900, minWidth: '88px' }}>
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => {
                if (filterCat !== 'ALL' && filterCat !== cat.category) return null;
                const filteredItems = cat.items.filter((item) =>
                  !query ||
                  item.name.toLowerCase().includes(query) ||
                  item.description.toLowerCase().includes(query) ||
                  item.id.toLowerCase().includes(query)
                );
                if (filteredItems.length === 0) return null;

                return (
                  <React.Fragment key={cat.category}>
                    <tr style={{ background: 'rgba(255,255,255,0.03)', borderTop: '1px solid #262626', borderBottom: '1px solid #262626' }}>
                      <td colSpan={columns.length + 1} style={{ padding: '10px 16px', fontWeight: 800, color: '#fbbf24', fontSize: '0.85rem' }}>
                        {cat.category}
                      </td>
                    </tr>
                    {filteredItems.map((item) => {
                      const allowedSet = new Set(item.allowedRoles);
                      return (
                        <tr key={item.id} style={{ borderBottom: '1px solid #1a1a20' }}>
                          <td style={{ padding: '10px 16px', position: 'sticky', left: 0, background: '#0d0d12', zIndex: 1, borderRight: '1px solid #1a1a20' }}>
                            <div style={{ fontWeight: 700, color: '#fff' }}>{item.name}</div>
                            <div style={{ fontSize: '0.70rem', color: '#71717a', marginTop: '2px' }}>{item.description}</div>
                          </td>
                          {columns.map((col) => {
                            const allowed = allowedSet.has(col.id);
                            return (
                              <td key={col.id} style={{ padding: '8px', textAlign: 'center' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    minWidth: '58px',
                                    padding: '5px 6px',
                                    borderRadius: '6px',
                                    background: allowed ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                                    border: `1px solid ${allowed ? 'rgba(16, 185, 129, 0.4)' : 'rgba(255, 255, 255, 0.08)'}`,
                                    color: allowed ? '#34d399' : '#71717a',
                                    fontWeight: 800,
                                    fontSize: '0.68rem',
                                  }}
                                >
                                  {allowed ? 'SÍ' : 'NO'}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
