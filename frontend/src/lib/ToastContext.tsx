'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';

export interface ToastOptions {
  title?: string;
  href?: string;
  duration?: number;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
  title?: string;
  href?: string;
}

interface ToastContextType {
  showToast: (message: string, type?: Toast['type'], options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

let nextId = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const router = useRouter();

  const removeToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: Toast['type'] = 'success', options?: ToastOptions) => {
      const id = nextId++;
      const duration = options?.duration ?? 4200;
      setToasts((prev) => [...prev.slice(-3), { id, message, type, title: options?.title, href: options?.href }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {/* Floating notification container (top-right so it never covers bottom music player) */}
      <div className="gremio-toast-container" aria-live="polite">
        {toasts.map((toast) => {
          const accent =
            toast.type === 'success'
              ? 'var(--success)'
              : toast.type === 'error'
              ? 'var(--error)'
              : 'var(--primary)';

          return (
            <div
              key={toast.id}
              className="glass gremio-toast-item"
              style={{
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                borderRadius: '14px',
                background: 'rgba(15, 16, 28, 0.94)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderLeft: `4px solid ${accent}`,
                boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
                animation: 'gremioToastIn 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                cursor: toast.href ? 'pointer' : 'default',
                pointerEvents: 'auto',
              }}
              onClick={() => {
                if (toast.href) {
                  removeToast(toast.id);
                  router.push(toast.href);
                }
              }}
            >
              <span
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  background: `${accent}26`,
                  color: accent,
                  fontSize: '0.82rem',
                  fontWeight: 900,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '1px',
                }}
              >
                {toast.type === 'success' ? '✓' : toast.type === 'error' ? '✕' : 'i'}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                {toast.title && (
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#fff', marginBottom: '2px' }}>
                    {toast.title}
                  </div>
                )}
                <div style={{ fontSize: '0.84rem', color: toast.title ? '#cbd5e1' : '#f1f5f9', lineHeight: 1.4, wordBreak: 'break-word' }}>
                  {toast.message}
                </div>
                {toast.href && (
                  <div style={{ fontSize: '0.7rem', color: '#a78bfa', fontWeight: 700, marginTop: '4px' }}>
                    Toca para ver →
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Cerrar notificación"
                onClick={(e) => {
                  e.stopPropagation();
                  removeToast(toast.id);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '0.9rem',
                  lineHeight: 1,
                  padding: '2px 4px',
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
      <style jsx global>{`
        .gremio-toast-container {
          position: fixed;
          top: 76px;
          right: 16px;
          z-index: 10050;
          display: flex;
          flex-direction: column;
          gap: 8px;
          width: min(380px, calc(100vw - 24px));
          pointer-events: none;
        }
        @media (max-width: 768px) {
          .gremio-toast-container {
            top: 70px;
            left: 12px;
            right: 12px;
            width: auto;
          }
        }
        @keyframes gremioToastIn {
          from {
            transform: translateY(-10px) scale(0.97);
            opacity: 0;
          }
          to {
            transform: translateY(0) scale(1);
            opacity: 1;
          }
        }
      `}</style>
    </ToastContext.Provider>
  );
}

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    return { showToast: () => {} };
  }
  return context;
};
