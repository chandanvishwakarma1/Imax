interface PrefetchEntry {
  promise: Promise<unknown>;
  createdAt: number;
}

const PREFETCH_TTL_MS = 2 * 60 * 1000;
const MAX_PREFETCH_ENTRIES = 8;
const PREFETCH_CACHE = new Map<string, PrefetchEntry>();

export function getMediaPrefetchKey(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
}): string {
  const s = params.mediaType === 'tv' ? Math.max(1, params.season || 1) : 0;
  const e = params.mediaType === 'tv' ? Math.max(1, params.episode || 1) : 0;
  return `media:${params.mediaType}:${params.tmdbId}:${s}:${e}`;
}

export function getAnimePrefetchKey(params: {
  anilistId?: number;
  title: string;
  episode?: number;
  mode?: 'sub' | 'dub';
}): string {
  const ep = Math.max(1, params.episode || 1);
  const mode = params.mode === 'dub' ? 'dub' : 'sub';
  const idPart = params.anilistId
    ? `al:${params.anilistId}`
    : `t:${params.title.trim().toLowerCase()}`;
  return `anime:${idPart}:${ep}:${mode}`;
}

export function registerPrefetch<T>(key: string, promise: Promise<T>): Promise<T> {
  if (PREFETCH_CACHE.size >= MAX_PREFETCH_ENTRIES) {
    const oldestKey = PREFETCH_CACHE.keys().next().value;
    if (oldestKey) PREFETCH_CACHE.delete(oldestKey);
  }
  PREFETCH_CACHE.set(key, { promise, createdAt: Date.now() });
  return promise;
}

export function hasPrefetch(key: string): boolean {
  const entry = PREFETCH_CACHE.get(key);
  if (!entry) return false;
  if (Date.now() - entry.createdAt > PREFETCH_TTL_MS) {
    PREFETCH_CACHE.delete(key);
    return false;
  }
  return true;
}

export function consumePrefetch<T>(key: string): Promise<T> | null {
  const entry = PREFETCH_CACHE.get(key);
  if (!entry) return null;
  PREFETCH_CACHE.delete(key);
  if (Date.now() - entry.createdAt > PREFETCH_TTL_MS) {
    return null;
  }
  return entry.promise as Promise<T>;
}

export function clearPrefetch(key: string | null | undefined): void {
  if (!key) return;
  PREFETCH_CACHE.delete(key);
}
