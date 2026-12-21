'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/lib/ToastContext';
import {
  canUseProfileMusic,
  isSpotifyUrl,
  parseProfileMusic,
  formatProfileMusic,
} from '@gremio-estelar/shared';

interface ProfileAudioUploaderProps {
  plan?: string | null;
  role?: string | null;
  currentMusic?: string | null;
  onSaved: (url: string | null) => void;
}

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_DURATION_SEC = 45;

export default function ProfileAudioUploader({
  plan,
  role,
  currentMusic,
  onSaved,
}: ProfileAudioUploaderProps) {
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const parsed = parseProfileMusic(currentMusic);
  const [activeUrl, setActiveUrl] = useState<string | null>(parsed.url);
  const [customTitle, setCustomTitle] = useState<string>(parsed.title || '');
  const [spotifyInput, setSpotifyInput] = useState(isSpotifyUrl(parsed.url) ? parsed.url || '' : '');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = parseProfileMusic(currentMusic);
    setActiveUrl(next.url);
    setCustomTitle(next.title || '');
    if (isSpotifyUrl(next.url)) {
      setSpotifyInput(next.url || '');
    }
  }, [currentMusic]);

  const eligible = canUseProfileMusic(plan, role);

  const saveMusic = async (musicUrl: string | null, titleOverride?: string) => {
    setSaving(true);
    try {
      const value = musicUrl ? formatProfileMusic(musicUrl, titleOverride ?? customTitle) : null;
      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ profileMusic: value }),
      });
      setActiveUrl(musicUrl);
      onSaved(value);
      showToast(value ? 'Audio de perfil guardado' : 'Audio de perfil eliminado', 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo guardar el audio de perfil', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_BYTES) {
      showToast('El audio supera el máximo permitido de 3 MB.', 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const duration = await new Promise<number>((resolve, reject) => {
        const audio = new Audio();
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => resolve(audio.duration || 0);
        audio.onerror = () => reject(new Error('invalid-audio'));
        audio.src = objectUrl;
      });
      if (duration > MAX_DURATION_SEC) {
        showToast(`El clip debe durar máximo ${MAX_DURATION_SEC} segundos (este dura ${Math.round(duration)}s).`, 'error');
        return;
      }
    } catch {
      showToast('No se pudo leer el archivo de audio. Usa MP3, OGG, WAV o M4A.', 'error');
      return;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('audio', file);
      const data = await apiFetch<{ status?: string; url?: string; message?: string }>('/uploads/profile-audio', {
        method: 'POST',
        body: formData,
      });
      if (!data?.url) {
        throw new Error(data?.message || 'Error al subir el audio');
      }
      const defaultTitle = customTitle.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 60);
      setCustomTitle(defaultTitle);
      setSpotifyInput('');
      await saveMusic(data.url, defaultTitle);
    } catch (err: any) {
      showToast(err?.message || 'Error al subir el audio', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (!eligible) {
    return (
      <div
        className="glass"
        style={{
          padding: '18px 20px',
          borderRadius: '18px',
          border: '1px solid rgba(251,191,36,0.28)',
          background: 'rgba(15, 16, 28, 0.72)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#fde68a' }}>
            Audio personalizado de perfil 🔒
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            Sube un clip corto (hasta 45 s / 3 MB) o enlaza Spotify con nombre personalizado. Exclusivo de Premium, Creadores y Staff.
          </div>
        </div>
        <Link
          href="/premium"
          className="btn"
          style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(251,191,36,0.16)', border: '1px solid rgba(251,191,36,0.45)', color: '#fde68a', fontSize: '0.78rem', fontWeight: 800, textDecoration: 'none' }}
        >
          Ver planes →
        </Link>
      </div>
    );
  }

  return (
    <div
      className="glass"
      style={{
        padding: '20px',
        borderRadius: '18px',
        border: '1px solid rgba(192,132,252,0.28)',
        background: 'rgba(15, 16, 28, 0.72)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800 }}>Audio Ambiental del Perfil</h3>
        <span style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(192,132,252,0.16)', color: '#c084fc', fontWeight: 800 }}>
          MÁX 45s / 3MB
        </span>
      </div>

      <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        Aparecerá como un nombre limpio y clicable en tu perfil, con ondas luminosas del color de tu tema en la parte inferior de la pantalla.
      </p>

      {/* Nombre personalizable (aplica a audio subido y Spotify) */}
      <div>
        <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>
          Nombre visible de la canción o audio ({customTitle.length}/60)
        </label>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="text"
            maxLength={60}
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Ej: Mi intro estelar (opcional en Spotify)"
            className="input"
            style={{ flex: 1, minWidth: 'min(100%, 200px)', fontSize: '0.82rem' }}
          />
          {activeUrl && (
            <button
              type="button"
              disabled={saving || uploading}
              onClick={() => saveMusic(activeUrl, customTitle)}
              className="btn"
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid rgba(139,92,246,0.45)',
                background: 'rgba(139,92,246,0.2)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Guardar nombre
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/ogg,audio/wav,audio/mp4,audio/x-m4a,audio/webm"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={uploading || saving}
          onClick={() => fileRef.current?.click()}
          className="btn"
          style={{
            padding: '10px 16px',
            borderRadius: '10px',
            border: '1px solid rgba(192,132,252,0.5)',
            background: 'rgba(139,92,246,0.2)',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: uploading || saving ? 'wait' : 'pointer',
          }}
        >
          {uploading ? 'Subiendo audio...' : 'Subir clip corto'}
        </button>

        {activeUrl && (
          <button
            type="button"
            disabled={uploading || saving}
            onClick={() => {
              setSpotifyInput('');
              setCustomTitle('');
              saveMusic(null, '');
            }}
            className="btn"
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1px solid rgba(239,68,68,0.4)',
              background: 'rgba(239,68,68,0.1)',
              color: '#fca5a5',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            Quitar audio
          </button>
        )}
      </div>

      {activeUrl && !isSpotifyUrl(activeUrl) && (
        <audio controls src={activeUrl} style={{ width: '100%', height: '36px' }} />
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <input
          type="url"
          value={spotifyInput}
          onChange={(e) => setSpotifyInput(e.target.value)}
          placeholder="O pega un enlace de Spotify..."
          className="input"
          style={{ flex: 1, minWidth: 'min(100%, 200px)', fontSize: '0.82rem' }}
        />
        <button
          type="button"
          disabled={saving || !spotifyInput.trim()}
          onClick={() => saveMusic(spotifyInput.trim(), customTitle)}
          className="btn"
          style={{
            padding: '8px 14px',
            borderRadius: '10px',
            border: '1px solid rgba(29,185,84,0.45)',
            background: 'rgba(29,185,84,0.14)',
            color: '#86efac',
            fontWeight: 700,
            fontSize: '0.8rem',
            cursor: 'pointer',
          }}
        >
          Guardar Spotify
        </button>
      </div>
    </div>
  );
}
