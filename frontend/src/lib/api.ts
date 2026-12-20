export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

let currentAccessToken: string | null = null;
let refreshPromise: Promise<RefreshResult> | null = null;

// ── Resultado del refresh de sesión ────────────────────────────────────────
// `rejected` indica si el servidor RECHAZÓ explícitamente el refresh token
// (401/403 o "no hay sesión"). Si es false pero accessToken es null, fue un
// fallo TRANSITORIO (red, timeout, cold start): la sesión sigue viva y no hay
// que cerrarla.
export type RefreshResult = {
  accessToken: string | null;
  rejected: boolean;
};

// Cuánto esperar a que el backend responda al refresh. En hosts que duermen
// (Render free tier → cold start de decenas de segundos) es mejor no bloquear
// la app ni tirar la sesión por una espera larga: un timeout se trata como
// fallo transitorio y el siguiente intento se recupera solo.
const REFRESH_TIMEOUT_MS = 20000;

// ── Cortafuegos anti-torrente de 401 ──────────────────────────────────────
// Cuando la sesión expira (el refresh falla, o el token renovado también es
// rechazado), entramos en un periodo de enfriamiento en el que las peticiones
// autenticadas fallan al instante SIN golpear el servidor. Sin esto, los
// polls huérfanos (dm/unread-count, notifications/unread-count, gamification,
// etc.) martillean la API con 401 cada pocos segundos hasta el infinito.
const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/google', '/auth/refresh', '/auth/logout'];
let authCooldownUntil = 0;

// ── Persistencia de refresh token para navegadores cross-site ─────────────
// Si el navegador bloquea cookies de terceros (Chrome, Safari, Opera GX, Brave),
// guardamos también el refresh token en localStorage (si rememberMe=true) o en
// sessionStorage (si rememberMe=false) y lo enviamos como fallback en /auth/refresh.
const REFRESH_TOKEN_KEY = 'gremio_rt_v1';
const REMEMBER_ME_KEY = 'gremio_remember_me';

export const getRememberMePreference = (): boolean => {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(REMEMBER_ME_KEY) !== '0';
  } catch {
    return true;
  }
};

export const setStoredRefreshToken = (token: string | null, rememberMe = getRememberMePreference()) => {
  if (typeof window === 'undefined') return;
  try {
    if (!token) {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      sessionStorage.removeItem(REFRESH_TOKEN_KEY);
      return;
    }
    localStorage.setItem(REMEMBER_ME_KEY, rememberMe ? '1' : '0');
    if (rememberMe) {
      localStorage.setItem(REFRESH_TOKEN_KEY, token);
      sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    } else {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      sessionStorage.setItem(REFRESH_TOKEN_KEY, token);
    }
  } catch {
    /* storage blocked or full */
  }
};

export const getStoredRefreshToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
};

export const clearStoredSessionTokens = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    /* noop */
  }
};

// In production, Next.js rewrites /api/* to the Express backend (port 4001).
// In development, the Next.js dev server proxies to the Express backend (port 4000).
// Set NEXT_PUBLIC_API_BASE_URL to '/api' for production, or the full URL for dev.
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '/api';

// In-memory cache for GET requests
const apiCache = new Map<string, { data: any; timestamp: number }>();
const CACHE_TTL_MS = 15000; // 15 seconds cache

export const clearApiCache = () => {
  apiCache.clear();
};

function isJwtExpiringSoon(token: string, bufferSeconds = 30): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    const payload = JSON.parse(json) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return Date.now() / 1000 >= payload.exp - bufferSeconds;
  } catch {
    return true;
  }
}

export const setAccessToken = (token: string | null) => {
  const changed = token !== currentAccessToken;
  currentAccessToken = token;
  if (changed) {
    clearApiCache();
  }
  if (token) {
    authCooldownUntil = 0; // nueva sesión → reactivar peticiones
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:token', { detail: { token } }));
    }
  }
};

export const getAccessToken = () => currentAccessToken;

export async function performRefresh(): Promise<RefreshResult> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async (): Promise<RefreshResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);

    // Sesión muerta: el servidor rechazó explícitamente el token.
    const markRejected = (): RefreshResult => {
      setAccessToken(null);
      clearStoredSessionTokens();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth:unauthorized'));
      }
      return { accessToken: null, rejected: true };
    };

    try {
      const attempt = async (): Promise<{
        status: number;
        accessToken: string | null;
        refreshToken: string | null;
        rememberMe?: boolean;
      }> => {
        const storedRefreshToken = getStoredRefreshToken();
        const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(storedRefreshToken ? { refreshToken: storedRefreshToken } : {}),
          signal: controller.signal,
        });
        if (!refreshRes.ok) {
          return { status: refreshRes.status, accessToken: null, refreshToken: null };
        }
        const data = await refreshRes.json().catch(() => null);
        return {
          status: refreshRes.status,
          accessToken: data?.accessToken ?? null,
          refreshToken: data?.refreshToken ?? null,
          rememberMe: typeof data?.rememberMe === 'boolean' ? data.rememberMe : undefined,
        };
      };

      let result = await attempt();

      // ── Rotación concurrente entre pestañas ──────────────────────────────
      if ((result.status === 401 || result.status === 403) && !controller.signal.aborted) {
        await new Promise((r) => setTimeout(r, 300));
        result = await attempt();
      }

      if (result.accessToken) {
        setAccessToken(result.accessToken);
        if (result.refreshToken) {
          setStoredRefreshToken(result.refreshToken, result.rememberMe ?? getRememberMePreference());
        }
        return { accessToken: result.accessToken, rejected: false };
      }

      // 5xx / 429 / 408 = fallo TRANSITORIO (cold start, saturación o caída breve):
      // NO cerramos la sesión; el usuario sigue logueado hasta recuperarse.
      if (result.status >= 500 || result.status === 429 || result.status === 408) {
        return { accessToken: null, rejected: false };
      }

      // 200 sin token o 401/403 tras retry = token ausente, expirado o revocado.
      return markRejected();
    } catch {
      // Fallo TRANSITORIO (red, timeout, cold start del backend): NO cerramos
      // la sesión ni tocamos el access token en memoria. El siguiente intento
      // puede recuperarse sin que el usuario "se salga solo".
      return { accessToken: null, rejected: false };
    } finally {
      clearTimeout(timer);
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export const notifyStardustChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('stardust:updated'));
    window.dispatchEvent(new Event('stardust-updated'));
    window.dispatchEvent(new CustomEvent('user-refetched'));
  }
};

export const notifyMissionsChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('missions:updated'));
    notifyStardustChanged();
  }
};

const inflightGets = new Map<string, Promise<any>>();

export async function apiFetch<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const url = `${API_BASE_URL}${endpoint}`;
  const isAuthRoute = AUTH_ENDPOINTS.some(e => endpoint.startsWith(e));
  const hadSessionHint = Boolean(currentAccessToken || getStoredRefreshToken());

  // Sesión expirada recientemente: cortar antes de hacer red (los endpoints
  // de auth quedan exentos para permitir volver a iniciar sesión).
  if (hadSessionHint && Date.now() < authCooldownUntil && !isAuthRoute) {
    throw new Error('Session expired');
  }

  // Asegurar que el access token esté fresco ANTES de leer caché o enviar la petición.
  if (!isAuthRoute) {
    if (refreshPromise) {
      await refreshPromise;
    } else if (
      (currentAccessToken && isJwtExpiringSoon(currentAccessToken)) ||
      (!currentAccessToken && getStoredRefreshToken())
    ) {
      await performRefresh();
    }
  }

  // Return cached response for GET requests if fresh
  if (method === 'GET' && apiCache.has(endpoint)) {
    const cached = apiCache.get(endpoint)!;
    if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
    apiCache.delete(endpoint);
  }

  // Deduplicate identical concurrent GET requests
  if (method === 'GET' && inflightGets.has(endpoint)) {
    return inflightGets.get(endpoint) as Promise<T>;
  }

  const runRequest = async (): Promise<T> => {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (currentAccessToken) {
    headers.set('Authorization', `Bearer ${currentAccessToken}`);
  }

  let finalOptions = options;
  if (endpoint === '/auth/logout' && !options.body) {
    const rt = getStoredRefreshToken();
    if (rt) {
      finalOptions = { ...options, body: JSON.stringify({ refreshToken: rt }) };
    }
  }

  let response = await fetch(url, {
    ...finalOptions,
    headers,
    credentials: 'include',
  });

  // The refresh token is stored only in an HttpOnly cookie by the backend (with storage fallback).
  if (response.status === 401 && endpoint !== '/auth/refresh' && endpoint !== '/auth/login' && endpoint !== '/auth/register') {
    const refreshResult = await performRefresh();

    if (refreshResult.accessToken) {
      // Retry original request with new access token
      headers.set('Authorization', `Bearer ${refreshResult.accessToken}`);
      response = await fetch(url, {
        ...finalOptions,
        headers,
        credentials: 'include',
      });
      // Si el token recién renovado TAMBIÉN da 401 (usuario borrado/baneado
      // o secreto rotado), la sesión está muerta: activar cortafuegos + emitir
      // logout global. Sin esto el bucle 401 se repite infinitamente en cada poll.
      if (response.status === 401) {
        authCooldownUntil = Date.now() + 60_000;
        clearStoredSessionTokens();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('auth:unauthorized'));
        }
        throw new Error('Session expired');
      }
    } else {
      // Solo activar cooldown global si el usuario realmente tenía sesión
      if (hadSessionHint) {
        authCooldownUntil = Date.now() + (refreshResult.rejected ? 60_000 : 15_000);
      }
      throw new Error('Session expired');
    }
  }

  // Handle empty responses (like 204 No Content for logout)
  if (response.status === 204) {
    if (method !== 'GET') clearApiCache();
    return null as T;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg = data?.message || (response.status === 404 ? 'Recurso no encontrado' : response.status === 403 ? 'Acceso denegado' : 'Ocurrió un error en la solicitud');
    throw new ApiError(errorMsg, response.status, data);
  }

  // Cache GET responses
  if (method === 'GET') {
    apiCache.set(endpoint, { data, timestamp: Date.now() });
  } else {
    // Clear GET cache on mutations
    clearApiCache();
  }

  // Auto-dispatch real-time updates for score/reward modifying routes
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
    if (endpoint.includes('/claim') || endpoint.includes('/missions') || endpoint.includes('/like') || endpoint.includes('/comment') || endpoint.includes('/feed') || endpoint.includes('/stardust') || endpoint.includes('/buy') || endpoint.includes('/equip')) {
      notifyMissionsChanged();
    }
  }

  return data;
  };

  if (method === 'GET') {
    const promise = runRequest().finally(() => {
      inflightGets.delete(endpoint);
    });
    inflightGets.set(endpoint, promise);
    return promise;
  }

  return runRequest();
}

