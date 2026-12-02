import { Platform } from 'react-native';
import { buildApiUrl, resolveApiBase } from './api-url';

/**
 * Base URL of the Sklad API (ends in /api), inlined at build time from
 * EXPO_PUBLIC_API_URL. In development it defaults to this machine (the Android
 * emulator reaches it at 10.0.2.2); a release build without a valid https URL
 * shows a configuration error instead of calling localhost.
 */
export const API_CONFIG = resolveApiBase(process.env.EXPO_PUBLIC_API_URL, { dev: __DEV__, platform: Platform.OS });
export const API_BASE_URL: string = API_CONFIG.ok ? API_CONFIG.url : '';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  /** Skip the Authorization header (login / refresh). */
  anonymous?: boolean;
}

/**
 * Connection between the API client and the session. The session provider
 * installs these so plain functions (React Query fetchers) can call the API
 * without threading the token through every hook.
 */
interface SessionBridge {
  getAccessToken(): string | null;
  getLocale(): 'uz' | 'ru';
  /** Returns a new access token, or null when the session is over. */
  refresh(): Promise<string | null>;
  onUnauthorized(): void;
}

let bridge: SessionBridge = {
  getAccessToken: () => null,
  getLocale: () => 'uz',
  refresh: async () => null,
  onUnauthorized: () => {},
};

export function installSessionBridge(next: SessionBridge) {
  bridge = next;
}

async function send(endpoint: string, req: ApiRequest, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': bridge.getLocale(),
  };
  if (req.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token && !req.anonymous) headers.Authorization = `Bearer ${token}`;
  // Misconfigured release build: the root layout explains it; never guess a host.
  if (!API_CONFIG.ok) throw new ApiError(0, '');
  try {
    return await fetch(buildApiUrl(API_BASE_URL, endpoint, req.query), {
      method: req.method ?? 'GET',
      headers,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
  } catch {
    // Network failure: status 0, the screen shows the offline message.
    throw new ApiError(0, '');
  }
}

async function toError(res: Response): Promise<ApiError> {
  let message = '';
  try {
    const data = JSON.parse(await res.text());
    if (Array.isArray(data.details) && data.details.length) message = data.details.join('; ');
    else if (typeof data.message === 'string') message = data.message;
    else if (Array.isArray(data.message)) message = data.message.join('; ');
  } catch {
    // not JSON
  }
  return new ApiError(res.status, message);
}

export async function api<T>(endpoint: string, req: ApiRequest = {}): Promise<T> {
  let res = await send(endpoint, req, bridge.getAccessToken());

  // One refresh attempt for an expired access token.
  if (res.status === 401 && !req.anonymous) {
    const fresh = await bridge.refresh();
    if (fresh) res = await send(endpoint, req, fresh);
    if (res.status === 401) {
      bridge.onUnauthorized();
      throw await toError(res);
    }
  }

  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
