'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  apiFetch,
  setAccessToken,
  getAccessToken,
  performRefresh,
  setStoredRefreshToken,
  getStoredRefreshToken,
  clearStoredSessionTokens,
  getRememberMePreference
} from './api';
import { UserProfile, LoginPayload, RegisterPayload } from '@gremio-estelar/shared';
import { useToast } from './ToastContext';

interface AuthContextType {
  user: UserProfile | null;
  isLoading: boolean;
  login: (data: LoginPayload & { rememberMe?: boolean }) => Promise<void>;
  googleLogin: (credential: string, ref?: string, rememberMe?: boolean) => Promise<void>;
  register: (data: RegisterPayload & { ref?: string; rememberMe?: boolean }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// ─── User cache (sessionStorage + localStorage) ─────────────────────
const SESSION_CACHE_KEY = 'gremio_user_v2';

function getCachedUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY) || sessionStorage.getItem(SESSION_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setCachedUser(user: UserProfile | null, rememberMe = getRememberMePreference()) {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      const serialized = JSON.stringify(user);
      sessionStorage.setItem(SESSION_CACHE_KEY, serialized);
      if (rememberMe) {
        localStorage.setItem(SESSION_CACHE_KEY, serialized);
      } else {
        localStorage.removeItem(SESSION_CACHE_KEY);
      }
    } else {
      localStorage.removeItem(SESSION_CACHE_KEY);
      sessionStorage.removeItem(SESSION_CACHE_KEY);
    }
  } catch { /* storage full or blocked */ }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const initialCheckDone = useRef(false);
  const isRefreshing = useRef(false);
  const lastRefreshAtRef = useRef<number>(0);

  // ─── Backend auth refresh ──────────────────────────────────────────
  const refreshAuth = useCallback(async (): Promise<boolean> => {
    if (isRefreshing.current) return true;
    isRefreshing.current = true;
    try {
      const { accessToken, rejected } = await performRefresh();

      if (accessToken) {
        lastRefreshAtRef.current = Date.now();
        try {
          const profile = await apiFetch('/users/me');
          if (profile?.id) {
            if (profile?.dailyRewardClaimed?.message) {
              showToast(`🔥 ${profile.dailyRewardClaimed.message}`, 'success');
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('stardust-updated'));
              }
            }
            setUser(profile);
            setCachedUser(profile);
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'Session expired') {
            setAccessToken(null);
            clearStoredSessionTokens();
            setUser(null);
            setCachedUser(null);
            return false;
          }
        }
        return true;
      }

      if (rejected) {
        // El servidor rechazó explícitamente el refresh token → sesión muerta.
        setAccessToken(null);
        clearStoredSessionTokens();
        setUser(null);
        setCachedUser(null);
        return false;
      }

      // Fallo transitorio (cold start, red): la sesión sigue viva; conservamos
      // el user cacheado y el siguiente intento se recupera solo.
      return true;
    } catch {
      return true;
    } finally {
      isRefreshing.current = false;
    }
  }, [showToast]);

  // ─── Initial check + global event listeners ────────────────────────
  useEffect(() => {
    // Guard: only run once even if React StrictMode double-invokes effects
    if (initialCheckDone.current) return;
    initialCheckDone.current = true;

    // ── Capturar refresh token desde fragmento URL (#rt=...&rm=...) en OAuth Discord ──
    try {
      if (window.location.hash && window.location.hash.includes('rt=')) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const rt = hashParams.get('rt');
        const rm = hashParams.get('rm');
        if (rt) {
          setStoredRefreshToken(rt, rm !== '0');
          hashParams.delete('rt');
          hashParams.delete('rm');
          const remaining = hashParams.toString();
          const cleanUrl = `${window.location.pathname}${window.location.search}${remaining ? `#${remaining}` : ''}`;
          window.history.replaceState(null, '', cleanUrl);
        }
      }
    } catch {
      /* ignore URL hash parsing issues */
    }

    // ── 1. Handle 401 interceptor from api.ts  ─────────────────────────
    const handleUnauthorized = () => {
      isRefreshing.current = false;
      setAccessToken(null);
      clearStoredSessionTokens();
      setUser(null);
      setCachedUser(null);
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);

    const handleRefetchUser = async () => {
      try {
        const res = await apiFetch('/users/me');
        const fresh = res?.user || res?.data?.user || res?.data || res;
        if (fresh && fresh.id) {
          setUser(fresh);
          setCachedUser(fresh);
        }
      } catch {}
    };
    window.addEventListener('stardust-updated', handleRefetchUser);
    window.addEventListener('stardust:updated', handleRefetchUser);
    window.addEventListener('user-refetched', handleRefetchUser);

    // ── 2. Render inmediato ────────────────────────────────────────────
    const cached = getCachedUser();
    if (cached) setUser(cached);
    setIsLoading(false);

    const loadUser = async () => {
      const ok = await refreshAuth();
      if (!ok) {
        setAccessToken(null);
        clearStoredSessionTokens();
        setUser(null);
        setCachedUser(null);
      }
      setIsLoading(false);
    };

    loadUser();

    // ── 3. Proactive keep-alive refresh (cada 45 min solo en pestaña visible, y al volver a la pestaña) ──
    const keepAliveInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && (getCachedUser() || getStoredRefreshToken())) {
        refreshAuth();
      }
    }, 45 * 60 * 1000);

    const handleResumeRefresh = () => {
      if (document.visibilityState === 'visible' && (getCachedUser() || getStoredRefreshToken())) {
        const elapsed = Date.now() - lastRefreshAtRef.current;
        if (!getAccessToken() || elapsed > 10 * 60 * 1000) {
          refreshAuth();
        }
      }
    };
    document.addEventListener('visibilitychange', handleResumeRefresh);
    window.addEventListener('online', handleResumeRefresh);

    // ── 4. Sincronización de cierre de sesión entre pestañas ──────────
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === SESSION_CACHE_KEY && e.newValue === null) {
        setAccessToken(null);
        setUser(null);
      }
    };
    window.addEventListener('storage', handleStorageSync);

    // ── 5. BFCache — browser back/forward cache ───────────────────────
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setIsLoading(true);
        refreshAuth().then(ok => {
          if (!ok) {
            setAccessToken(null);
            clearStoredSessionTokens();
            setUser(null);
            setCachedUser(null);
          }
          setIsLoading(false);
        });
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      clearInterval(keepAliveInterval);
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      window.removeEventListener('stardust-updated', handleRefetchUser);
      window.removeEventListener('stardust:updated', handleRefetchUser);
      window.removeEventListener('user-refetched', handleRefetchUser);
      document.removeEventListener('visibilitychange', handleResumeRefresh);
      window.removeEventListener('online', handleResumeRefresh);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [refreshAuth]);

  // ─── Helpers ────────────────────────────────────────────────────────
  const setUserAndCache = useCallback((newUser: UserProfile | null, rememberMe = getRememberMePreference()) => {
    setUser(newUser);
    setCachedUser(newUser, rememberMe);
  }, []);

  const login = async (data: LoginPayload & { rememberMe?: boolean }) => {
    const rememberMe = data.rememberMe !== false;
    const res = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ ...data, rememberMe })
    });
    setAccessToken(res.accessToken);
    if (res.refreshToken) {
      setStoredRefreshToken(res.refreshToken, rememberMe);
    }
    lastRefreshAtRef.current = Date.now();
    setUserAndCache(res.user, rememberMe);
  };

  const googleLogin = async (credential: string, ref?: string, rememberMe = true) => {
    const res = await apiFetch('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential, ref, rememberMe })
    });
    setAccessToken(res.accessToken);
    if (res.refreshToken) {
      setStoredRefreshToken(res.refreshToken, rememberMe);
    }
    lastRefreshAtRef.current = Date.now();
    setUserAndCache(res.user, rememberMe);
  };

  const register = async (data: RegisterPayload & { ref?: string; rememberMe?: boolean }) => {
    const rememberMe = data.rememberMe !== false;
    const res = await apiFetch('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...data, rememberMe })
    });
    setAccessToken(res.accessToken);
    if (res.refreshToken) {
      setStoredRefreshToken(res.refreshToken, rememberMe);
    }
    lastRefreshAtRef.current = Date.now();
    setUserAndCache(res.user, rememberMe);
    showToast('¡Bienvenido a Gremio Estelar!', 'success');
  };

  const logout = async () => {
    const rt = getStoredRefreshToken();
    await apiFetch('/auth/logout', {
      method: 'POST',
      body: JSON.stringify(rt ? { refreshToken: rt } : {}),
    }).catch(() => {});
    setAccessToken(null);
    clearStoredSessionTokens();
    setUserAndCache(null);
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, googleLogin, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    if (typeof window === 'undefined') {
      return {
        user: null,
        isLoading: true,
        login: async () => { throw new Error('Auth not available during SSR'); },
        googleLogin: async () => { throw new Error('Auth not available during SSR'); },
        register: async () => { throw new Error('Auth not available during SSR'); },
        logout: async () => { throw new Error('Auth not available during SSR'); },
      };
    }
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
