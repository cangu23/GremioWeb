'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/AuthContext';
import { FourPointStar, Sparkles, Shield, Award, Check } from '@/components/ui/Icons';
import { hasAnyRole } from '@gremio-estelar/shared';
import styles from './estelar-forge.module.css';

export default function EstelarForgePage() {
  const { user, isLoading } = useAuth();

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

  return (
    <div className={styles.page}>
      {/* Luces y nebulosa de fondo */}
      <div className={styles.glowTop} aria-hidden="true" />
      <div className={styles.glowRight} aria-hidden="true" />

      <div className={styles.container}>
        {/* HERO SECTION */}
        <section className={styles.hero}>
          <div className={styles.eyebrow}>
            <Sparkles size={14} className={styles.pulseIcon} />
            <span>EXCLUSIVO PARA CREADORES DEL GREMIO · VTUBERS &amp; STREAMERS</span>
          </div>

          <h1 className={styles.title}>
            Configura tu OBS en segundos.<br />
            <span className={styles.titleGradient}>
              Hecho para VTubers y Streamers.
            </span>
          </h1>

          <p className={styles.subtitle}>
            <strong>Estelar Forge</strong> automatiza la conexión con OBS Studio, aísla tus canales de audio quirúrgicamente, optimiza el bitrate según tu hardware y configura tu avatar VTuber con transparencia real.
          </p>

          {/* CONTROL DE ACCESO EXCLUSIVO PARA CREADORES */}
          <div className={styles.licenseWrap}>
            {isLoading ? (
              <div className={`${styles.licenseBox} ${styles.licenseLoading}`}>
                <Sparkles size={16} className={styles.spinFast} />
                <span>Comprobando tu licencia de creador...</span>
              </div>
            ) : !user ? (
              <div className={`${styles.licenseBox} ${styles.licenseGuest}`}>
                <div className={`${styles.licenseBadge} ${styles.badgeWarm}`}>
                  <Shield size={16} /> Acceso Exclusivo para Creadores
                </div>
                <p className={styles.licenseText}>
                  Esta herramienta está restringida a <strong>VTubers y Streamers</strong> acreditados del Gremio Estelar. Inicia sesión para comprobar tu licencia.
                </p>
                <div className={styles.actionsRow}>
                  <Link
                    href="/login?redirect=/estelar-forge"
                    className={styles.btnPrimary}
                  >
                    <span>✦</span> Iniciar Sesión como Creador
                  </Link>
                  <Link
                    href="/postulaciones"
                    className={styles.btnSecondary}
                  >
                    Postularme como Creador
                  </Link>
                </div>
              </div>
            ) : !isCreator ? (
              <div className={`${styles.licenseBox} ${styles.licenseLocked}`}>
                <div className={`${styles.licenseBadge} ${styles.badgeError}`}>
                  <Shield size={16} /> Licencia Bloqueada: Requiere Rango de Creador
                </div>
                <p className={`${styles.licenseText} ${styles.licenseTextLocked}`}>
                  Hola, <strong>@{user.username}</strong>. Tu cuenta tiene rango regular ({user.role || 'MIEMBRO'}). Estelar Forge solo puede activarse con una acreditación de VTuber o Streamer.
                </p>
                <Link
                  href="/postulaciones"
                  className={styles.btnPrimary}
                >
                  <span>✦</span> Solicitar Rango de Creador (VTuber / Streamer)
                </Link>
              </div>
            ) : (
              <div className={`${styles.licenseBox} ${styles.licenseActive}`}>
                <div className={`${styles.licenseBadge} ${styles.badgeSuccess}`}>
                  <Check size={16} /> Licencia Habilitada: @{user.username} ({user.role || 'CREADOR'})
                </div>
                <p className={styles.licenseText}>
                  Tu acreditación de creador ha sido verificada. Tienes acceso completo a la Forja Estelar.
                </p>
                <button
                  type="button"
                  disabled
                  className={`${styles.btnPrimary} ${styles.btnPrimaryLg}`}
                  style={{ opacity: 0.65, cursor: 'not-allowed' }}
                >
                  <span>✦</span> Próximamente — Instalador Windows en preparación
                </button>
              </div>
            )}
          </div>

          <div className={styles.specsRow}>
            <span className={styles.specPill}>
              <Check size={14} className={styles.checkIcon} /> OBS Studio 28+ compatible
            </span>
            <span className={styles.specPill}>
              <Check size={14} className={styles.checkIcon} /> NVENC / AMF / QuickSync
            </span>
            <span className={styles.specPill}>
              <Check size={14} className={styles.checkIcon} /> Cero pantalla verde para VTubers
            </span>
            <span className={styles.specPill}>
              <Check size={14} className={styles.checkIcon} /> 100% Libre de costo
            </span>
          </div>
        </section>

        {/* PREVIEW INTERACTIVO / MOCKUP */}
        <section className={styles.windowCard}>
          <div className={styles.windowBar}>
            <div className={styles.windowDotsGroup}>
              <span className={styles.dotRed} />
              <span className={styles.dotYellow} />
              <span className={styles.dotGreen} />
              <span className={styles.windowMeta}>
                <span className={styles.liveDot} />
                Estelar Forge v0.1.0 · Conexión WebSocket Activa
              </span>
            </div>
            <div className={styles.authGuardBadge}>
              <FourPointStar size={14} /> Gremio Estelar Auth Guard
            </div>
          </div>

          <div className={styles.stepsGrid}>
            <div className={`${styles.stepCard} ${styles.stepCardPrimary}`}>
              <div className={`${styles.stepLabel} ${styles.stepLabelPrimary}`}>Paso 1</div>
              <h3 className={styles.stepTitle}>Autodiagnóstico de Hardware</h3>
              <p className={styles.stepDesc}>
                Lee tu GPU, núcleos de CPU y mide tu velocidad real de subida para calcular la resolución (1080p60) y tasa de bits perfecta.
              </p>
            </div>
            <div className={`${styles.stepCard} ${styles.stepCardAccent}`}>
              <div className={`${styles.stepLabel} ${styles.stepLabelAccent}`}>Paso 2</div>
              <h3 className={styles.stepTitle}>Lienzo y Modo VTuber</h3>
              <p className={styles.stepDesc}>
                Arrastra tu cámara, chat y juego. Para VTubers (VTube Studio, VNyan, Warudo), activa transparencia nativa sin chroma key.
              </p>
            </div>
            <div className={`${styles.stepCard} ${styles.stepCardWarm}`}>
              <div className={`${styles.stepLabel} ${styles.stepLabelWarm}`}>Paso 3</div>
              <h3 className={styles.stepTitle}>Inyección Quirúrgica</h3>
              <p className={styles.stepDesc}>
                Crea una colección de escenas dedicada en OBS con audio aislado por procesos y filtros de voz de red neuronal integrados.
              </p>
            </div>
          </div>
        </section>

        {/* CARACTERÍSTICAS PRINCIPALES */}
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>
              ¿Por qué Estelar Forge es diferente?
            </h2>
            <p className={styles.sectionSubtitle}>
              Desarrollado específicamente para creadores que no quieren perder horas configurando escenas.
            </p>
          </div>

          <div className={styles.featuresGrid}>
            <article className={styles.featureCard}>
              <div className={`${styles.iconBox} ${styles.iconPrimary}`}>
                <Sparkles size={20} />
              </div>
              <h3 className={styles.featureTitle}>Especial para VTubers &amp; PNGTubers</h3>
              <p className={styles.featureDesc}>
                Olvídate de fondos verdes con bordes pixelados. Estelar Forge captura tu modelo directamente mediante canal alfa transparente, integrando tu avatar perfectamente sobre el gameplay.
              </p>
            </article>

            <article className={styles.featureCard}>
              <div className={`${styles.iconBox} ${styles.iconAccent}`}>
                <Shield size={20} />
              </div>
              <h3 className={styles.featureTitle}>Blindaje de Audio por Procesos</h3>
              <p className={styles.featureDesc}>
                Separa tu micrófono, juego, Discord y Spotify en 4 canales aislados. Apaga el audio global de escritorio para que jamás se filtre un sonido privado o una notificación de Windows.
              </p>
            </article>

            <article className={styles.featureCard}>
              <div className={`${styles.iconBox} ${styles.iconWarm}`}>
                <Award size={20} />
              </div>
              <h3 className={styles.featureTitle}>Recomendación Matemática Inteligente</h3>
              <p className={styles.featureDesc}>
                Clasifica tu tarjeta gráfica (NVIDIA GeForce, AMD Radeon, Intel Arc) y calcula el bitrate exacto dejando un 35% de margen de seguridad para evitar lag en el juego o pérdida de cuadros.
              </p>
            </article>

            <article className={styles.featureCard}>
              <div className={`${styles.iconBox} ${styles.iconSuccess}`}>
                <FourPointStar size={20} />
              </div>
              <h3 className={styles.featureTitle}>No invasivo &amp; Seguro</h3>
              <p className={styles.featureDesc}>
                Crea copias de seguridad de tu <code className={styles.inlineCode}>global.ini</code> y genera un perfil y colección independientes llamados <em>Estelar Forge</em>. Tus escenas previas quedan intactas.
              </p>
            </article>
          </div>
        </section>

        {/* CTA FINAL DE DESCARGA */}
        <section className={styles.ctaCard}>
          <div className={styles.ctaTopLine} aria-hidden="true" />
          <div className={styles.ctaIcon}>
            <FourPointStar size={26} className={styles.spinSlow} />
          </div>
          <h2 className={styles.ctaTitle}>
            Forja tu stream como un Creador Legendario
          </h2>
          <p className={styles.ctaDesc}>
            Herramienta creada exclusivamente para la familia de creadores, VTubers y streamers de Gremio Estelar.
          </p>
          <div className={styles.ctaActions}>
            {isLoading ? (
              <div className={styles.btnSecondary}>
                <Sparkles size={15} className={styles.spinFast} />
                <span>Verificando licencia...</span>
              </div>
            ) : !user ? (
              <Link
                href="/login?redirect=/estelar-forge"
                className={`${styles.btnPrimary} ${styles.btnPrimaryLg}`}
              >
                <span>✦</span> Iniciar Sesión para Obtener Licencia
              </Link>
            ) : !isCreator ? (
              <Link
                href="/postulaciones"
                className={`${styles.btnPrimary} ${styles.btnPrimaryLg}`}
              >
                <span>✦</span> Postularme como Creador Acreditado
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className={`${styles.btnPrimary} ${styles.btnPrimaryLg}`}
                style={{ opacity: 0.65, cursor: 'not-allowed' }}
              >
                <span>✦</span> Próximamente — Instalador Windows en preparación
              </button>
            )}
          </div>
          <div className={styles.ctaFooter}>
            Versión 0.1.0 · Requisitos: Windows 10/11 · OBS Studio 28+ · Licencia Exclusiva para Creadores
          </div>
        </section>
      </div>
    </div>
  );
}
