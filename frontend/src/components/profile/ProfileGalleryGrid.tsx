'use client';

import React from 'react';
import { Heart, MessageCircle, ZoomIn, Image as IconImage } from '@/components/ui/Icons';

export interface GalleryPostItem {
  id: string;
  mediaUrl?: string | null;
  content?: string | null;
  _count?: { likes: number; comments: number };
}

interface ProfileGalleryGridProps {
  posts: GalleryPostItem[];
  loading: boolean;
  themeColor?: string;
  emptyText?: string;
  onSelectImage: (url: string, index: number) => void;
}

const VIDEO_PATTERN = /\.(mp4|webm|ogg|mov)($|\?)/i;

export default function ProfileGalleryGrid({
  posts,
  loading,
  themeColor = 'var(--primary)',
  emptyText = 'Aún no hay imágenes en la galería.',
  onSelectImage,
}: ProfileGalleryGridProps) {
  if (loading) {
    return (
      <div
        className="glass"
        style={{
          padding: '56px 24px',
          borderRadius: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span
          style={{
            width: '26px',
            height: '26px',
            border: '2.5px solid rgba(255,255,255,0.1)',
            borderTopColor: themeColor,
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
            display: 'inline-block',
          }}
        />
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div
        className="glass"
        style={{
          padding: '56px 24px',
          borderRadius: '18px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '14px',
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <IconImage size={22} />
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', margin: 0 }}>{emptyText}</p>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
        gap: '14px',
      }}
    >
      {posts.map((post, index) => {
        const url = post.mediaUrl!;
        const isVideo = VIDEO_PATTERN.test(url);
        const likes = post._count?.likes ?? 0;
        const comments = post._count?.comments ?? 0;

        return (
          <button
            key={post.id}
            type="button"
            onClick={() => onSelectImage(url, index)}
            aria-label={post.content ? `Ver archivo: ${post.content.slice(0, 60)}` : `Ver elemento ${index + 1} de la galería`}
            style={{
              position: 'relative',
              aspectRatio: '1 / 1',
              borderRadius: '16px',
              overflow: 'hidden',
              cursor: 'pointer',
              padding: 0,
              background: '#0c0d18',
              border: '1px solid rgba(255, 255, 255, 0.09)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
              transition: 'transform 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease',
              display: 'block',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.borderColor = themeColor;
              e.currentTarget.style.boxShadow = `0 12px 28px rgba(0,0,0,0.42), 0 0 18px color-mix(in srgb, ${themeColor} 35%, transparent)`;
              const media = e.currentTarget.querySelector('.gallery-card-media') as HTMLElement | null;
              if (media) media.style.transform = 'scale(1.06)';
              const overlay = e.currentTarget.querySelector('.gallery-card-overlay') as HTMLElement | null;
              if (overlay) overlay.style.opacity = '1';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.09)';
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.28)';
              const media = e.currentTarget.querySelector('.gallery-card-media') as HTMLElement | null;
              if (media) media.style.transform = 'scale(1)';
              const overlay = e.currentTarget.querySelector('.gallery-card-overlay') as HTMLElement | null;
              if (overlay) overlay.style.opacity = '0';
            }}
          >
            {isVideo ? (
              <video
                src={url}
                muted
                playsInline
                preload="metadata"
                className="gallery-card-media"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  transition: 'transform 0.35s ease',
                }}
              />
            ) : (
              <img
                src={url}
                alt={post.content ? post.content.slice(0, 80) : ''}
                loading="lazy"
                className="gallery-card-media"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  transition: 'transform 0.35s ease',
                }}
              />
            )}

            {isVideo && (
              <span
                style={{
                  position: 'absolute',
                  top: '10px',
                  left: '10px',
                  padding: '3px 8px',
                  borderRadius: '999px',
                  background: 'rgba(10, 12, 24, 0.78)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#fff',
                  fontSize: '0.64rem',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  pointerEvents: 'none',
                }}
              >
                VIDEO
              </span>
            )}

            {/* Hover Overlay */}
            <div
              className="gallery-card-overlay"
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(180deg, rgba(6,7,14,0.12) 0%, rgba(6,7,14,0.72) 100%)',
                opacity: 0,
                transition: 'opacity 0.25s ease',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px',
                pointerEvents: 'none',
              }}
            >
              <div />
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  background: 'rgba(18, 19, 34, 0.78)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255,255,255,0.24)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                }}
              >
                <ZoomIn size={18} color="#fff" />
              </div>

              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: 'rgba(255,255,255,0.92)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Heart size={13} color="#fff" /> {likes}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <MessageCircle size={13} color="#fff" /> {comments}
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
