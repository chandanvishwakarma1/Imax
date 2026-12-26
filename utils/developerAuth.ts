import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { setDeveloperNsfwSession } from './contentFilter';

const DEV_SESSION_STORE_KEY = 'imax_dev_session_jwt_v1';

export function getDevAuthBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_DEV_AUTH_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const extraUrl = Constants.expoConfig?.extra?.devAuthUrl;
  if (typeof extraUrl === 'string' && extraUrl.trim()) {
    return extraUrl.trim().replace(/\/+$/, '');
  }
  return '';
}

function decodeJwtExpSeconds(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const json = globalThis.atob(`${base64}${pad}`);
    const payload = JSON.parse(json) as { exp?: number; role?: string };
    if (payload.role !== 'developer' || typeof payload.exp !== 'number') return null;
    return payload.exp;
  } catch {
    return null;
  }
}

async function safeGetStoredToken(): Promise<string | null> {
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return null;
    return await SecureStore.getItemAsync(DEV_SESSION_STORE_KEY);
  } catch {
    return null;
  }
}

async function safeSetStoredToken(token: string): Promise<boolean> {
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return false;
    await SecureStore.setItemAsync(DEV_SESSION_STORE_KEY, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    return true;
  } catch {
    return false;
  }
}

export async function safeDeleteStoredToken(): Promise<void> {
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return;
    await SecureStore.deleteItemAsync(DEV_SESSION_STORE_KEY);
  } catch {
    // Ignore deletion errors
  }
}

export interface DeveloperVerifyResult {
  authorized: boolean;
  token: string | null;
}

/**
 * Loads the developer JWT from encrypted Android Keystore / iOS Keychain (`expo-secure-store`)
 * and verifies it against the Vercel backend. Fails closed for any unauthorized/revoked state.
 */
export async function verifyStoredDeveloperSession(): Promise<DeveloperVerifyResult> {
  const token = await safeGetStoredToken();
  if (!token) {
    setDeveloperNsfwSession(null, false);
    return { authorized: false, token: null };
  }

  const exp = decodeJwtExpSeconds(token);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!exp || exp <= nowSec) {
    await safeDeleteStoredToken();
    setDeveloperNsfwSession(null, false);
    return { authorized: false, token: null };
  }

  const baseUrl = getDevAuthBaseUrl();
  if (!baseUrl) {
    setDeveloperNsfwSession(null, false);
    return { authorized: false, token: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${baseUrl}/api/dev/verify`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.authorized === true && data?.allowNsfw === true) {
      setDeveloperNsfwSession(token, true);
      return { authorized: true, token };
    }

    // Explicitly unauthorized, expired, or revoked on server: wipe local token
    if (res.status === 401 || res.status === 403 || data?.authorized === false) {
      await safeDeleteStoredToken();
      setDeveloperNsfwSession(null, false);
      return { authorized: false, token: null };
    }

    setDeveloperNsfwSession(null, false);
    return { authorized: false, token: null };
  } catch {
    // Network offline: retain unexpired Keystore-verified session only on the authorized device
    setDeveloperNsfwSession(token, true);
    return { authorized: true, token };
  } finally {
    clearTimeout(timer);
  }
}

export async function unlockDeveloperWithPassphrase(
  passphrase: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trimmed = passphrase.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter your developer passphrase.' };
  }

  const baseUrl = getDevAuthBaseUrl();
  if (!baseUrl) {
    return {
      ok: false,
      error: 'Developer auth server URL (EXPO_PUBLIC_DEV_AUTH_URL) is not configured.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${baseUrl}/api/dev/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ passphrase: trimmed }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.authorized !== true || typeof data?.token !== 'string') {
      return {
        ok: false,
        error: typeof data?.error === 'string' ? data.error : 'Verification failed.',
      };
    }

    const stored = await safeSetStoredToken(data.token);
    if (!stored) {
      return {
        ok: false,
        error: 'SecureStore is unavailable on this runtime. Use a built APK with Keystore support.',
      };
    }

    setDeveloperNsfwSession(data.token, true);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach verification server. Check your connection.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function lockDeveloperSession(): Promise<void> {
  setDeveloperNsfwSession(null, false);
  await safeDeleteStoredToken();
}
