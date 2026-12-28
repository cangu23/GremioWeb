'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import ProfileCardWidget from '@/components/ui/ProfileCardWidget';

// ==========================================================================
// Types
// ==========================================================================
export interface CustomSticker {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  type: 'emoji' | 'sticker';
}

// ==========================================================================
// Standard Emoji Shortcodes (Spanish + English)
// ==========================================================================
const STANDARD_EMOJIS: Record<string, string> = {
  hola: '👋', wave: '👋', saludo: '👋',
  corazon: '❤️', heart: '❤️', amor: '❤️',
  fuego: '🔥', fire: '🔥',
  estrella: '⭐', star: '⭐',
  sonrisa: '😊', smile: '😊',
  risas: '😂', lol: '😂', joy: '😂', rofl: '🤣',
  fiesta: '🎉', party: '🎉', tada: '🎉',
  brillos: '✨', sparkles: '✨',
  cohete: '🚀', rocket: '🚀',
  ok: '👍', like: '👍', thumbsup: '👍',
  aplauso: '👏', clap: '👏',
  gato: '🐱', cat: '🐱',
  perro: '🐶', dog: '🐶',
  pensativo: '🤔', thinking: '🤔',
  triste: '😢', sad: '😢',
  enojado: '😡', angry: '😡',
  ojos: '👀', eyes: '👀',
  destello: '✨', gremio: '✨',
  '100': '💯',
  maid: '🧹',
  vtuber: '🎤',
  gaming: '🎮',
  musica: '🎵', music: '🎵',
  arte: '🎨', art: '🎨',
  beso: '💋', kiss: '💋',
  monoculo: '🧐',
  robot: '🤖',
  alien: '👽',
  fantasma: '👻', ghost: '👻',
  calavera: '💀', skull: '💀',
  corona: '👑', crown: '👑',
  gema: '💎', gem: '💎',
  guiño: '😉', wink: '😉',
  fuerza: '💪', muscle: '💪',
  sol: '☀️', sun: '☀️',
  luna: '🌙', moon: '🌙',
  flor: '🌸', flower: '🌸',
  dulce: '🍬', candy: '🍬',
};

// ==========================================================================
// Custom Stickers Global Cache
// ==========================================================================
let globalStickersMap: Record<string, CustomSticker> | null = null;
let fetchPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function loadStickersCache(): Promise<void> {
  if (globalStickersMap) return Promise.resolve();
  if (fetchPromise) return fetchPromise;

  fetchPromise = apiFetch('/stickers', {})
    .then((data: any) => {
      const list = (Array.isArray(data) ? data : data?.data || data?.stickers || []) as CustomSticker[];
      const map: Record<string, CustomSticker> = {};
      list.forEach(s => {
        if (s.name) map[s.name.toLowerCase()] = s;
      });
      globalStickersMap = map;
      listeners.forEach(fn => fn());
    })
    .catch(() => {
      globalStickersMap = {};
    });

  return fetchPromise;
}

export function refreshStickersCache(): Promise<void> {
  globalStickersMap = null;
  fetchPromise = null;
  return loadStickersCache();
}

// Hook to ensure stickers cache is loaded in client components
export function useStickersCache() {
  const [stickersMap, setStickersMap] = useState<Record<string, CustomSticker> | null>(globalStickersMap);

  useEffect(() => {
    loadStickersCache().then(() => {
      setStickersMap(globalStickersMap);
    });
    const update = () => setStickersMap(globalStickersMap ? { ...globalStickersMap } : null);
    listeners.add(update);
    return () => { listeners.delete(update); };
  }, []);

  return stickersMap;
}

export function partitionContentTokens(
  text: string,
  stickersMap: Record<string, CustomSticker> | null
): { inlineParts: string[]; stickers: CustomSticker[]; hasText: boolean } {
  const parts = text.split(/(#[\p{L}\p{N}_]+|@[\w.]+|:[a-zA-Z0-9_.-]+:)/gu);
  const rawInline: string[] = [];
  const stickers: CustomSticker[] = [];

  for (const part of parts) {
    if (part.startsWith(':') && part.endsWith(':') && part.length > 2) {
      const code = part.slice(1, -1).toLowerCase();
      const custom = !STANDARD_EMOJIS[code] ? stickersMap?.[code] : undefined;
      if (custom && custom.type !== 'emoji') {
        stickers.push(custom);
        continue;
      }
    }
    rawInline.push(part);
  }

  let inlineParts = rawInline;
  if (stickers.length > 0) {
    const isToken = (p: string) =>
      (p.startsWith('#') && p.length > 1) ||
      (p.startsWith('@') && p.length > 1) ||
      (p.startsWith(':') && p.endsWith(':') && p.length > 2);

    const merged: string[] = [];
    for (const part of rawInline) {
      if (!part) continue;
      if (!isToken(part) && merged.length > 0 && !isToken(merged[merged.length - 1])) {
        merged[merged.length - 1] += part;
      } else {
        merged.push(part);
      }
    }

    inlineParts = merged.map(p =>
      isToken(p) ? p : p.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n')
    );

    if (inlineParts.length > 0 && !isToken(inlineParts[0])) {
      inlineParts[0] = inlineParts[0].trimStart();
    }
    if (inlineParts.length > 0 && !isToken(inlineParts[inlineParts.length - 1])) {
      inlineParts[inlineParts.length - 1] = inlineParts[inlineParts.length - 1].trimEnd();
    }
    inlineParts = inlineParts.filter(p => p.length > 0);
  }

  const hasText = inlineParts.some(p => p.trim().length > 0);
  return { inlineParts, stickers, hasText };
}

// ==========================================================================
// Main Content Renderer (Mentions, Hashtags, Emojis & Custom Stickers)
// ==========================================================================
export function renderFormattedContent(
  text: string,
  options?: {
    hashtagLink?: string;
    mentionLinkPrefix?: string;
    stickerSize?: string | number;
  }
): React.ReactNode[] {
  if (!text) return [];

  // Ensure background cache fetch is initiated
  if (!globalStickersMap) {
    loadStickersCache();
  }

  const { inlineParts, stickers, hasText } = partitionContentTokens(text, globalStickersMap);

  const nodes: React.ReactNode[] = inlineParts.map((part, i) => {
    // 1. Hashtags (#tag)
    if (part.startsWith('#') && part.length > 1) {
      const tag = part.slice(1);
      return (
        <Link
          key={i}
          href={options?.hashtagLink ? `${options.hashtagLink}${encodeURIComponent(tag)}` : `/?tag=${encodeURIComponent(tag)}`}
          style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}
        >
          {part}
        </Link>
      );
    }

    // 2. Mentions (@username) — clicking opens the profile card widget (same
    // behavior as avatars); the link still points to /profile/<username>,
    // which the backend resolves by id or username.
    if (part.startsWith('@') && part.length > 1) {
      const username = part.slice(1);
      if (options?.mentionLinkPrefix) {
        return (
          <Link
            key={i}
            href={`${options.mentionLinkPrefix}${username}`}
            style={{ color: 'var(--secondary)', fontWeight: 600, textDecoration: 'none' }}
          >
            {part}
          </Link>
        );
      }
      return <MentionLink key={i} username={username}>{part}</MentionLink>;
    }

    // 3. Shortcodes (:name:)
    if (part.startsWith(':') && part.endsWith(':') && part.length > 2) {
      const code = part.slice(1, -1).toLowerCase();

      // a) Check standard emojis
      if (STANDARD_EMOJIS[code]) {
        return <span key={i} title={part} style={{ margin: '0 1px', fontSize: '1.1em' }}>{STANDARD_EMOJIS[code]}</span>;
      }

      // b) Check custom inline emojis from database cache
      if (globalStickersMap && globalStickersMap[code]) {
        const custom = globalStickersMap[code];
        const customSize = options?.stickerSize
          ? (typeof options.stickerSize === 'number' ? `${options.stickerSize}px` : options.stickerSize)
          : '1.5em';
        return (
          <img
            key={i}
            src={custom.imageUrl}
            alt={part}
            title={`:${custom.name}:`}
            style={{
              width: customSize,
              height: customSize,
              verticalAlign: '-0.25em',
              objectFit: 'contain',
              display: 'inline-block',
              margin: '0 2px',
            }}
          />
        );
      }

      // c) Shortcode badge fallback for unmapped custom shortcodes
      return (
        <span
          key={i}
          title={part}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '1px 6px',
            borderRadius: '6px',
            background: 'rgba(138,43,226,0.12)',
            border: '1px solid rgba(138,43,226,0.2)',
            color: 'var(--primary)',
            fontSize: '0.85em',
            fontWeight: 600,
            margin: '0 2px',
          }}
        >
          {part}
        </span>
      );
    }

    // Regular text
    return part;
  });

  // Render full stickers below text inside a flex span (callers wrap output in <p>)
  if (stickers.length > 0) {
    const stickerDim = options?.stickerSize
      ? (typeof options.stickerSize === 'number' ? `${options.stickerSize}px` : options.stickerSize)
      : '96px';
    nodes.push(
      <span
        key="sticker-tray"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '8px',
          marginTop: hasText ? '10px' : '0',
        }}
      >
        {stickers.map((custom, idx) => (
          <img
            key={`sticker-${custom.id}-${idx}`}
            src={custom.imageUrl}
            alt={`:${custom.name}:`}
            title={`:${custom.name}:`}
            style={{
              width: stickerDim,
              height: stickerDim,
              objectFit: 'contain',
              display: 'block',
              borderRadius: '10px',
              filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.35))',
            }}
          />
        ))}
      </span>
    );
  }

  return nodes;
}

// ==========================================================================
// Mention chip: click → profile card widget (modal), like avatars do.
// ==========================================================================
function MentionLink({ username, children }: { username: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && <ProfileCardWidget userId={username} onClose={() => setOpen(false)} />}
      <Link
        href={`/profile/${username}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        style={{ color: 'var(--secondary)', fontWeight: 600, textDecoration: 'none' }}
      >
        {children}
      </Link>
    </>
  );
}

// React component wrapper to ensure reactive re-renders when stickers load
export function FormattedText({
  text,
  options,
}: {
  text: string;
  options?: { hashtagLink?: string; mentionLinkPrefix?: string; stickerSize?: string | number };
}) {
  useStickersCache();
  return <>{renderFormattedContent(text, options)}</>;
}
