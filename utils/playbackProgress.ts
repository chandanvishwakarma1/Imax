import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@imax_playback_progress_v1';
const MAX_ENTRIES = 300;
const MIN_RESUME_SECONDS = 5;

export interface PlaybackIdentity {
  mediaType: 'movie' | 'tv';
  contentId?: number;
  tmdbId?: number;
  anilistId?: number;
  malId?: number;
  season?: number;
  episode?: number;
  localUri?: string;
}

export interface PlaybackProgressEntry {
  key: string;
  positionSec: number;
  durationSec: number;
  progress: number;
  completed: boolean;
  updatedAt: number;
  season?: number;
  episode?: number;
}

const memoryMap = new Map<string, PlaybackProgressEntry>();
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastDiskWriteAt = 0;

function normalizeEpisode(val?: number): number {
  return typeof val === 'number' && val > 0 ? Math.floor(val) : 1;
}

export function buildPlaybackKeys(identity: PlaybackIdentity): string[] {
  const keys: string[] = [];
  const media = identity.mediaType === 'tv' ? 'tv' : 'movie';
  const epSuffix =
    media === 'tv'
      ? `:s${normalizeEpisode(identity.season)}e${normalizeEpisode(identity.episode)}`
      : '';

  const candidateIds = [
    identity.contentId,
    identity.tmdbId,
    identity.anilistId,
    identity.malId,
  ];
  for (const rawId of candidateIds) {
    if (typeof rawId === 'number' && Number.isFinite(rawId) && rawId > 0) {
      const k = `${media}:${Math.floor(rawId)}${epSuffix}`;
      if (!keys.includes(k)) keys.push(k);
    }
  }

  if (identity.localUri && identity.localUri.trim()) {
    const localKey = `local:${identity.localUri.trim()}`;
    if (!keys.includes(localKey)) keys.push(localKey);
  }

  return keys;
}

export function isPlaybackCompleted(positionSec: number, durationSec: number): boolean {
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return false;
  }
  if (durationSec >= 120) {
    return positionSec >= durationSec - 25 || positionSec / durationSec >= 0.96;
  }
  if (durationSec > 20) {
    return positionSec / durationSec >= 0.95;
  }
  return false;
}

function pruneMemoryMap(): void {
  if (memoryMap.size <= MAX_ENTRIES) return;
  const sorted = Array.from(memoryMap.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  memoryMap.clear();
  for (const entry of sorted.slice(0, MAX_ENTRIES)) {
    memoryMap.set(entry.key, entry);
  }
}

async function writeToDiskNow(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  lastDiskWriteAt = Date.now();
  pruneMemoryMap();
  const obj: Record<string, PlaybackProgressEntry> = {};
  for (const [k, v] of memoryMap.entries()) {
    obj[k] = v;
  }
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Non-fatal persistence error
  }
}

function scheduleDiskWrite(immediate: boolean): void {
  const now = Date.now();
  if (immediate || now - lastDiskWriteAt >= 4500) {
    void writeToDiskNow();
    return;
  }
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void writeToDiskNow();
  }, 4500);
}

/**
 * Loads saved playback positions into memory once so lookups inside players are instant.
 */
export function hydratePlaybackProgress(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydratePromise) return hydratePromise;

  hydratePromise = AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      hydrated = true;
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, PlaybackProgressEntry>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, entry] of Object.entries(parsed)) {
        if (
          entry &&
          typeof entry.positionSec === 'number' &&
          Number.isFinite(entry.positionSec)
        ) {
          const existing = memoryMap.get(k);
          if (!existing || entry.updatedAt > existing.updatedAt) {
            memoryMap.set(k, { ...entry, key: entry.key || k });
          }
        }
      }
    })
    .catch(() => {
      hydrated = true;
    })
    .finally(() => {
      hydratePromise = null;
    });

  return hydratePromise;
}

export function getPlaybackProgress(
  identity: PlaybackIdentity
): PlaybackProgressEntry | null {
  const keys = buildPlaybackKeys(identity);
  let best: PlaybackProgressEntry | null = null;
  for (const key of keys) {
    const entry = memoryMap.get(key);
    if (entry && (!best || entry.updatedAt > best.updatedAt)) {
      best = entry;
    }
  }
  return best;
}

export function getResumePositionSec(identity: PlaybackIdentity): number {
  const entry = getPlaybackProgress(identity);
  if (!entry || entry.completed || entry.positionSec < MIN_RESUME_SECONDS) {
    return 0;
  }
  if (entry.durationSec > 0 && isPlaybackCompleted(entry.positionSec, entry.durationSec)) {
    return 0;
  }
  if (entry.durationSec > 10 && entry.positionSec >= entry.durationSec - 8) {
    return Math.max(0, Math.floor(entry.durationSec - 10));
  }
  return Math.floor(entry.positionSec);
}

export function savePlaybackProgress(
  identity: PlaybackIdentity,
  positionSec: number,
  durationSec: number,
  options?: { flush?: boolean; completed?: boolean; forceReset?: boolean }
): PlaybackProgressEntry | null {
  const keys = buildPlaybackKeys(identity);
  if (keys.length === 0) return null;

  const safePos = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
  const safeDur = Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;
  const existing = getPlaybackProgress(identity);

  // Never let a spurious pre-seek 0..3s tick clobber real saved progress
  if (
    !options?.forceReset &&
    !options?.completed &&
    safePos < 3 &&
    existing &&
    !existing.completed &&
    existing.positionSec >= MIN_RESUME_SECONDS
  ) {
    return existing;
  }

  const completed = Boolean(
    options?.completed || (safeDur > 0 && isPlaybackCompleted(safePos, safeDur))
  );
  const progress = options?.forceReset
    ? 0
    : completed
      ? 1
      : safeDur > 0
        ? Math.max(0.01, Math.min(0.99, safePos / safeDur))
        : existing?.progress ?? 0.02;

  const nowTs = Date.now();
  const baseEntry: PlaybackProgressEntry = {
    key: keys[0],
    positionSec: options?.forceReset ? 0 : Math.floor(safePos),
    durationSec: safeDur > 0 ? Math.floor(safeDur) : existing?.durationSec ?? 0,
    progress,
    completed,
    updatedAt: nowTs,
    season: identity.mediaType === 'tv' ? normalizeEpisode(identity.season) : undefined,
    episode: identity.mediaType === 'tv' ? normalizeEpisode(identity.episode) : undefined,
  };

  for (const k of keys) {
    memoryMap.set(k, { ...baseEntry, key: k });
  }

  scheduleDiskWrite(Boolean(options?.flush || options?.completed || options?.forceReset));
  return baseEntry;
}
