'use client';

import React, { useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/lib/ToastContext';
import { apiFetch } from '@/lib/api';
import { FourPointStar, Sparkles, Shield, Check } from '@/components/ui/Icons';
import { hasAnyRole } from '@gremio-estelar/shared';
import Link from 'next/link';
import styles from './desktop-authorize.module.css';

export default function DesktopAuthorizePage() {
  return (
    <React.Suspense
      fallback={
        <div className={styles.loadingState}>
          <Sparkles size={36} className={styles.loadingIcon} />
          <p>Consultando las estrellas del Gremio...</p>
        </div>
      }
    >
      <DesktopAuthorizeContent />
    </React.Suspense>
  );
}

function DesktopAuthorizeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { showToast } = useToast();

  const port = searchParams?.get('port') || '48123';
  const isValidPort = /^\d{1,5}$/.test(port) && Number(port) >= 1024 && Number(port) <= 65535;
  const state = searchParams?.get('state') || '';
  const clientName = searchParams?.get('client') || 'Estelar Forge';

  const isCreator =
    user &&
    (hasAnyRole(user.role, [
      'VTUBER',
      'STREAMER',
      'PARTNER',
      'STAFF',
      'MODERATOR',
      'MOD',
      'ADMIN',
      'OWNER',
      'SYSADMIN',
    ]) ||
      Boolean((user as any).vtuberProfile) ||
      Boolean((user as any).streamerProfile));

  const [authorizing, setAuthorizing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleAuthorize = async () => {
    if (!user) return;
    if (!isValidPort) {
      showToast('Puerto de redirección local inválido.', 'error');
      return;
    }
    setAuthorizing(true);
    try {
      const res = await apiFetch<{ token: string; user: any }>('/auth/desktop-token', {
        method: 'POST',
      });

      if (!res.token) {
        throw new Error('No se pudo generar el token de autorización.');
      }

      setIssuedToken(res.token);
      setSuccess(true);
      showToast('✦ Acceso concedido a Estelar Forge', 'success');

      // Redirigir al servidor loopback de la app de escritorio
      const callbackUrl = `http://127.0.0.1:${port}/callback?token=${encodeURIComponent(
        res.token
      )}&state=${encodeURIComponent(state)}`;

      // Intentar redirigir automáticamente
      window.location.href = callbackUrl;
    } catch (err: any) {
      console.error('Error al autorizar aplicación:', err);
      showToast(err.message || 'Error al conectar con Estelar Forge', 'error');
    } finally {
      setAuthorizing(false);
    }
  };

  const copyToken = () => {
    if (!issuedToken) return;
    navigator.clipboard.writeText(issuedToken);
    setCopied(true);
    showToast('Clave de autorización copiada al portapapeles', 'info');
    setTimeout(() => setCopied(false), 3000);
  };

  if (isLoading) {
    return (
      <div className={styles.loadingState}>
        <Sparkles size={36} className={styles.loadingIcon} />
        <p>Consultando las estrellas del Gremio...</p>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        {/* Glow de fondo */}
        <div className={styles.glowTopRight} aria-hidden="true" />
        <div className={styles.glowBottomLeft} aria-hidden="true" />

        {/* Encabezado */}
        <div className={styles.header}>
          <div className={styles.headerIcon}>
            <FourPointStar size={28} className={styles.pulseSoft} />
          </div>
          <h1 className={styles.title}>
            Vincular con {clientName}
          </h1>
          <p className={styles.subtitle}>
            Herramienta exclusiva de automatización de OBS para miembros de{' '}
            <span className={styles.brandAccent}>Gremio Estelar</span>.
          </p>
        </div>

        {/* Estado según autenticación */}
        {!user ? (
          <div className={styles.body}>
            <div className={styles.guestBox}>
              <Shield size={24} className={styles.guestIcon} />
              <p className={styles.guestTitle}>Inicia sesión en el Gremio</p>
              <p className={styles.guestDesc}>
                Para acceder a Estelar Forge debes tener una cuenta activa de aventurero.
              </p>
            </div>
            <Link
              href={`/login?redirect=${encodeURIComponent(
                typeof window !== 'undefined' ? window.location.pathname + window.location.search : ''
              )}`}
              className={styles.btnPrimary}
            >
              <span>✦</span> Iniciar Sesión en el Gremio
            </Link>
          </div>
        ) : success ? (
          <div className={styles.successWrap}>
            <div className={styles.successIcon}>
              <Check size={28} />
            </div>
            <div>
              <h2 className={styles.successTitle}>¡Autorización Completada!</h2>
              <p className={styles.successDesc}>
                Hemos enviado la confirmación a <strong>{clientName}</strong>. Ya puedes cerrar esta ventana y volver a la aplicación.
              </p>
            </div>

            <div className={styles.manualBox}>
              <p className={styles.manualHint}>¿La aplicación no se desbloqueó automáticamente?</p>
              <button
                type="button"
                onClick={copyToken}
                className={styles.btnSecondary}
              >
                {copied ? '✔ Clave Copiada' : 'Copiar clave de autorización manual'}
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.body}>
            {/* Tarjeta de miembro actual */}
            <div className={styles.userCard}>
              <div className={styles.avatarWrap}>
                <img
                  src={user.avatarUrl || '/hoshi.png'}
                  alt={user.displayName || user.username}
                  className={styles.avatar}
                  onError={(e) => {
                    const img = e.target as HTMLImageElement;
                    if (!img.src.endsWith('/hoshi.png')) img.src = '/hoshi.png';
                  }}
                />
                <span className={styles.onlineDot} />
              </div>
              <div className={styles.userMeta}>
                <div className={styles.userNameRow}>
                  <span className={styles.userName}>
                    {user.displayName || user.username}
                  </span>
                  <span className={styles.roleBadge}>
                    {user.role || 'MIEMBRO'}
                  </span>
                </div>
                <div className={styles.username}>@{user.username}</div>
              </div>
            </div>

            {/* Permisos concedidos / Bloqueo por rol */}
            {!isCreator ? (
              <div className={styles.lockedBox}>
                <div className={styles.lockedTitle}>
                  <Shield size={16} /> Requiere Rango de Creador
                </div>
                <p className={styles.lockedText}>
                  Estelar Forge es una herramienta de grado profesional reservada para <strong>VTubers y Streamers</strong> acreditados del Gremio Estelar.
                </p>
                <p className={styles.lockedHint}>
                  Tu cuenta actual (@{user.username}) tiene rango regular. Postúlate como creador en la plataforma para recibir tu acreditación y desbloquear la forja.
                </p>
                <Link
                  href="/postulaciones"
                  className={`${styles.btnPrimary} ${styles.btnPrimaryCompact}`}
                >
                  <span>✦</span> Postularme como Creador (VTuber / Streamer)
                </Link>
              </div>
            ) : (
              <div className={styles.permissionsBox}>
                <div className={styles.permissionsTitle}>
                  <Shield size={14} color="#a78bfa" /> Permisos solicitados:
                </div>
                <ul className={styles.permissionsList}>
                  <li className={styles.permissionsItem}>
                    <span className={styles.permissionCheck}>✔</span>
                    <span>Emitir licencia de Creador para Estelar Forge.</span>
                  </li>
                  <li className={styles.permissionsItem}>
                    <span className={styles.permissionCheck}>✔</span>
                    <span>Configurar automáticamente escenas y audio para tu canal.</span>
                  </li>
                  <li className={styles.permissionsItem}>
                    <span className={styles.permissionCheck}>✔</span>
                    <span>Activar soporte nativo de canal alfa para tu modelo VTuber.</span>
                  </li>
                </ul>
              </div>
            )}

            {/* Botones de acción */}
            <div className={styles.actions}>
              {isCreator ? (
                <button
                  type="button"
                  onClick={handleAuthorize}
                  disabled={authorizing}
                  className={styles.btnPrimary}
                >
                  {authorizing ? (
                    <>
                      <Sparkles size={16} className={styles.spinIcon} /> Concediendo bendición estelar...
                    </>
                  ) : (
                    <>
                      <span>✦</span> Conceder Licencia de Creador y Abrir Estelar Forge
                    </>
                  )}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => router.push('/')}
                className={styles.btnGhost}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
