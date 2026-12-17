'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { apiFetch, clearApiCache } from '@/lib/api';
import { getSocket } from '@/lib/socket-client';
import type { Post } from '@gremio-estelar/shared';

// ==========================================================================
// Types
// ==========================================================================
export type FeedMode = 'for-you' | 'trending' | 'recent' | 'media' | 'following' | 'global';

interface UsePostsOptions {
  user?: { id: string } | null;
  initialFeedMode?: FeedMode;
  initialTag?: string | null;
  /** Whether to fetch immediately on mount (default: true) */
  autoFetch?: boolean;
}

interface UsePostsReturn {
  posts: Post[];
  setPosts: React.Dispatch<React.SetStateAction<Post[]>>;
  loading: boolean;
  error: string;
  page: number;
  hasMore: boolean;
  loadingMore: boolean;
  feedMode: FeedMode;
  setFeedMode: React.Dispatch<React.SetStateAction<FeedMode>>;
  switchFeedMode: (newMode: FeedMode) => void;
  filterTag: string | null;
  setFilterTag: (tag: string | null) => void;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  loadMore: () => void;
  handleLike: (postId: string, isLiked: boolean) => Promise<void>;
  refetch: () => void;
}

// ==========================================================================
// Hook
// ==========================================================================
export function usePosts(options?: UsePostsOptions): UsePostsReturn {
  const { user, initialFeedMode = 'for-you', initialTag = null, autoFetch = true } = options || {};

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(autoFetch);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedMode, setFeedMode] = useState<FeedMode>(initialFeedMode);
  const [filterTag, setFilterTagState] = useState<string | null>(initialTag || null);

  // Guard de secuencia: SOLO los fetches frescos (carga inicial, cambio de
  // feedMode, refetch) invalidan las respuestas en vuelo. Los append (loadMore)
  // NO incrementan la secuencia — de lo contrario, un loadMore en carrera con
  // la carga inicial descartaría la página base (feed mostrando solo pág. 2).
  const requestSeq = useRef(0);
  const pendingLikesRef = useRef<Set<string>>(new Set());
  const postsRef = useRef<Post[]>(posts);
  postsRef.current = posts;
  const userId = user?.id ?? null;
  const prevUserIdRef = useRef<string | null>(userId);

  const fetchFeed = useCallback(async (pageNum = 1, append = false) => {
    if (!append) requestSeq.current += 1;
    const seq = requestSeq.current;
    try {
      const endpoint = filterTag
        ? `/posts/hashtag/${encodeURIComponent(filterTag.replace(/^#/, ''))}?limit=20&page=${pageNum}`
        : `/posts?limit=20&page=${pageNum}&mode=${feedMode}`;
      const data = await apiFetch(endpoint, {});
      if (seq !== requestSeq.current) return; // respuesta obsoleta
      if (append) {
        setPosts(prev => [...prev, ...data]);
      } else {
        setPosts(data);
      }
      setHasMore(data.length === 20);
    } catch (err: unknown) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : 'Error al cargar feed');
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [feedMode, filterTag]);

  const loadMore = useCallback(() => {
    // Guard contra llamadas concurrentes: evita fetchear la misma página dos
    // veces (posts duplicados) con scroll rápido / doble clic.
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = page + 1;
    setPage(nextPage);
    fetchFeed(nextPage, true);
  }, [page, fetchFeed, loadingMore, hasMore]);

  const handleLike = useCallback(async (postId: string, isLiked: boolean) => {
    if (!user) return;
    if (pendingLikesRef.current.has(postId)) return;

    const snapshot = postsRef.current.find(p => p.id === postId);
    const prevLiked = snapshot ? Boolean(snapshot.isLikedByMe) : isLiked;
    const prevCount = snapshot?._count?.likes ?? 0;

    pendingLikesRef.current.add(postId);

    // Optimistic Update: update UI immediately
    setPosts(prev => prev.map(p => {
      if (p.id === postId) {
        return {
          ...p,
          isLikedByMe: !prevLiked,
          _count: { ...p._count, likes: prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1 },
        };
      }
      return p;
    }));

    try {
      const endpoint = prevLiked ? `/posts/${postId}/unlike` : `/posts/${postId}/like`;
      const res = await apiFetch<{ isLikedByMe?: boolean; likesCount?: number }>(endpoint, { method: 'POST' });

      if (typeof res?.likesCount === 'number' || typeof res?.isLikedByMe === 'boolean') {
        setPosts(prev => prev.map(p => {
          if (p.id !== postId) return p;
          return {
            ...p,
            isLikedByMe: typeof res.isLikedByMe === 'boolean' ? res.isLikedByMe : !prevLiked,
            _count: {
              ...p._count,
              likes: typeof res.likesCount === 'number' ? res.likesCount : p._count.likes,
            },
          };
        }));
      }
    } catch {
      // Revert to exact snapshot on failure
      setPosts(prev => prev.map(p => {
        if (p.id === postId) {
          return {
            ...p,
            isLikedByMe: prevLiked,
            _count: { ...p._count, likes: prevCount },
          };
        }
        return p;
      }));
    } finally {
      pendingLikesRef.current.delete(postId);
    }
  }, [user]);

  const setFilterTag = useCallback((tag: string | null) => {
    setFilterTagState(tag);
    setPage(1);
    setLoading(true);
    setError('');
  }, []);

  const switchFeedMode = useCallback((newMode: FeedMode) => {
    setFilterTagState(null);
    setFeedMode((current) => {
      if (current === newMode && !filterTag) return current;
      setPage(1);
      setLoading(true);
      setError('');
      return newMode;
    });
  }, [filterTag]);

  const refetch = useCallback(() => {
    setPage(1);
    setLoading(true);
    fetchFeed(1, false);
  }, [fetchFeed]);

  // Initial feed load — re-fetches when feedMode, filterTag, or authenticated user changes
  useEffect(() => {
    if (!autoFetch) return;
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId;
      clearApiCache();
    }
    setPage(1);
    setLoading(true);
    fetchFeed(1, false);
  }, [fetchFeed, autoFetch, userId]);

  // Real-time like count sync across sessions
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onLikeUpdated = (payload: { postId?: string; likesCount?: number }) => {
      if (!payload?.postId || typeof payload.likesCount !== 'number') return;
      if (pendingLikesRef.current.has(payload.postId)) return;
      setPosts(prev => prev.map(p => (
        p.id === payload.postId
          ? { ...p, _count: { ...p._count, likes: payload.likesCount! } }
          : p
      )));
    };
    socket.on('post:like-updated', onLikeUpdated);
    return () => {
      socket.off('post:like-updated', onLikeUpdated);
    };
  }, [userId]);

  return {
    posts,
    setPosts,
    loading,
    error,
    page,
    hasMore,
    loadingMore,
    feedMode,
    setFeedMode,
    switchFeedMode,
    filterTag,
    setFilterTag,
    setPage,
    loadMore,
    handleLike,
    refetch,
  };
}
