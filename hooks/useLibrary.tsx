import { ContentItem } from '@/api/getProviders';
import { deleteOfflineDirectory } from '@/utils/hlsDownloader';
import type { UserGender } from '@/utils/dicebear';
import { buildRotationSeed, ImpressionEntry } from '@/utils/feedRotation';
import {
  getPlaybackProgress,
  hydratePlaybackProgress,
  isPlaybackCompleted,
} from '@/utils/playbackProgress';
import { deletePublicFileBestEffort } from '@/utils/publicStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = '@imax_netflix_library_v1';

export interface ContinueWatchingEntry {
  item: ContentItem;
  season?: number;
  episode?: number;
  progress: number;
  positionSec?: number;
  durationSec?: number;
  updatedAt: number;
}

export interface ViewedEntry {
  item: ContentItem;
  viewCount: number;
  lastViewedAt: number;
}

export interface DismissedEntry {
  item: ContentItem;
  dismissedAt: number;
}

export interface CategorySignalEntry {
  count: number;
  lastClickedAt: number;
}

export interface ScopedTasteSignals {
  favoriteGenres: number[];
  genreWeights: Record<number, number>;
  topGenrePairs: [number, number][];
  dislikedGenreWeights: Record<number, number>;
  preferredLanguages: string[];
  tvRatio: number;
  preferredMinYear?: number;
  preferredEraYear?: number;
  avgPreferredVote?: number;
  avgPreferredPopularity?: number;
}

export interface DownloadEntry {
  id: string;
  item: ContentItem;
  quality: '480p' | '720p' | '1080p';
  season?: number;
  episode?: number;
  episodeName?: string;
  sizeLabel: string;
  downloadedAt: number;
  localUri?: string;
  localDirUri?: string;
  localFormat?: 'm3u8' | 'ts' | 'mp4';
  publicUri?: string;
  publicDisplayPath?: string;
  sourceM3u8Url?: string;
  bytesSize?: number;
}

export interface TasteProfile {
  anchorItems: ContentItem[];
  primaryAnchor: ContentItem | null;
  anchorReason: string;
  kdramaAnchorItems: ContentItem[];
  kdramaPrimaryAnchor: ContentItem | null;
  kdramaAnchorReason: string;
  animeAnchorItems: ContentItem[];
  animePrimaryAnchor: ContentItem | null;
  animeAnchorReason: string;
  favoriteGenres: number[];
  genreWeights: Record<number, number>;
  topGenrePairs: [number, number][];
  dislikedGenreWeights: Record<number, number>;
  preferredLanguages: string[];
  tvRatio: number;
  preferredMinYear?: number;
  preferredEraYear?: number;
  avgPreferredVote?: number;
  avgPreferredPopularity?: number;
  kdramaSignals: ScopedTasteSignals;
  animeSignals: ScopedTasteSignals;
  recentSearchQueries: string[];
  excludeKeys: string[];
  viewedKeys: string[];
  hasSignals: boolean;
}

interface StoredLibraryState {
  myList: ContentItem[];
  myListTimestamps?: Record<string, number>;
  continueWatching: ContinueWatchingEntry[];
  likedKeys: Record<string, boolean>;
  likedItems: ContentItem[];
  likedTimestamps?: Record<string, number>;
  downloads: DownloadEntry[];
  viewedItems: ViewedEntry[];
  dismissedItems?: DismissedEntry[];
  categoryClicks?: Record<string, CategorySignalEntry>;
  recentSearches: string[];
  sessionCount?: number;
  shownHistory?: Record<string, ImpressionEntry>;
  publicStorageRootUri?: string;
  publicStorageLabel?: string;
  storagePromptDismissed?: boolean;
  userName?: string;
  userGender?: UserGender;
  userAvatarUrl?: string;
  namePromptDismissed?: boolean;
  onboardingCompleted?: boolean;
}

interface LibraryContextValue {
  myList: ContentItem[];
  continueWatching: ContinueWatchingEntry[];
  likedItems: ContentItem[];
  downloads: DownloadEntry[];
  viewedItems: ViewedEntry[];
  sessionCount: number;
  recentSearches: string[];
  publicStorageRootUri?: string;
  publicStorageLabel?: string;
  storagePromptDismissed: boolean;
  isHydrated: boolean;
  userName: string;
  userGender: UserGender;
  userAvatarUrl: string;
  hasCompletedOnboarding: boolean;
  saveUserProfile: (profile: {
    name?: string;
    gender: UserGender;
    avatarUrl: string;
  }) => void;
  setUserName: (name: string) => void;
  skipNamePrompt: () => void;
  tasteProfile: TasteProfile;
  rotationSeed: number;
  sessionShownSnapshot: Record<string, ImpressionEntry>;
  sessionReferenceNowMs: number;
  bumpRotationSession: () => void;
  recordFeedImpressions: (items: ContentItem[]) => void;
  isInMyList: (id: number, mediaType: 'movie' | 'tv') => boolean;
  toggleMyList: (item: ContentItem) => void;
  isLiked: (id: number, mediaType: 'movie' | 'tv') => boolean;
  toggleLike: (item: ContentItem) => void;
  recordWatch: (item: ContentItem, season?: number, episode?: number) => void;
  updateWatchProgress: (
    item: ContentItem,
    params: {
      season?: number;
      episode?: number;
      positionSec: number;
      durationSec: number;
      completed?: boolean;
      tmdbId?: number;
    }
  ) => void;
  recordView: (item: ContentItem) => void;
  recordCategorySignal: (genreId: number) => void;
  removeContinueWatching: (id: number, mediaType: 'movie' | 'tv') => void;
  removeFromWatchHistory: (
    keys: { id: number; mediaType: 'movie' | 'tv' }[]
  ) => void;
  isDownloaded: (id: number, mediaType: 'movie' | 'tv', season?: number, episode?: number) => boolean;
  addDownload: (entry: Omit<DownloadEntry, 'id' | 'downloadedAt'>) => void;
  updateDownloadPublicInfo: (downloadId: string, publicUri: string, publicDisplayPath: string) => void;
  removeDownload: (downloadId: string) => void;
  setPublicStorageFolder: (rootUri?: string, label?: string) => void;
  dismissStoragePrompt: () => void;
  addRecentSearch: (query: string) => void;
  removeRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
}

const DEFAULT_STATE: StoredLibraryState = {
  myList: [],
  myListTimestamps: {},
  continueWatching: [],
  likedKeys: {},
  likedItems: [],
  likedTimestamps: {},
  downloads: [],
  viewedItems: [],
  dismissedItems: [],
  categoryClicks: {},
  recentSearches: [],
  sessionCount: 1,
  shownHistory: {},
};

const itemKey = (id: number, mediaType: 'movie' | 'tv') => `${mediaType}:${id}`;
export const buildDownloadId = (
  id: number,
  mediaType: 'movie' | 'tv',
  season?: number,
  episode?: number
) => (mediaType === 'tv' && season && episode ? `${mediaType}:${id}:s${season}e${episode}` : `${mediaType}:${id}`);

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StoredLibraryState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [sessionShownSnapshot, setSessionShownSnapshot] = useState<Record<string, ImpressionEntry>>({});
  const [sessionReferenceNowMs, setSessionReferenceNowMs] = useState<number>(() => Date.now());
  const sessionRecordedKeysRef = useRef<Set<string>>(new Set());
  const pendingImpressionKeysRef = useRef<Set<string>>(new Set());
  const impressionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownHistoryRef = useRef<Record<string, ImpressionEntry>>({});

  useEffect(() => {
    let mounted = true;
    void hydratePlaybackProgress();
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!mounted) return;
        if (!raw) {
          setSessionReferenceNowMs(Date.now());
          return;
        }
        try {
          const parsed = JSON.parse(raw) as Partial<StoredLibraryState>;
          const loadedHistory =
            parsed.shownHistory && typeof parsed.shownHistory === 'object'
              ? parsed.shownHistory
              : {};
          const nextSessionCount = Math.max(1, (Number(parsed.sessionCount) || 0) + 1);
          shownHistoryRef.current = loadedHistory;
          setSessionShownSnapshot(loadedHistory);
          setSessionReferenceNowMs(Date.now());
          setState({
            myList: Array.isArray(parsed.myList) ? parsed.myList : [],
            myListTimestamps:
              parsed.myListTimestamps && typeof parsed.myListTimestamps === 'object'
                ? parsed.myListTimestamps
                : {},
            continueWatching: Array.isArray(parsed.continueWatching) ? parsed.continueWatching : [],
            likedKeys:
              parsed.likedKeys && typeof parsed.likedKeys === 'object' ? parsed.likedKeys : {},
            likedItems: Array.isArray(parsed.likedItems) ? parsed.likedItems : [],
            likedTimestamps:
              parsed.likedTimestamps && typeof parsed.likedTimestamps === 'object'
                ? parsed.likedTimestamps
                : {},
            downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
            viewedItems: Array.isArray(parsed.viewedItems) ? parsed.viewedItems : [],
            dismissedItems: Array.isArray(parsed.dismissedItems) ? parsed.dismissedItems : [],
            categoryClicks:
              parsed.categoryClicks && typeof parsed.categoryClicks === 'object'
                ? parsed.categoryClicks
                : {},
            recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : [],
            sessionCount: nextSessionCount,
            shownHistory: loadedHistory,
            publicStorageRootUri:
              typeof parsed.publicStorageRootUri === 'string'
                ? parsed.publicStorageRootUri
                : undefined,
            publicStorageLabel:
              typeof parsed.publicStorageLabel === 'string'
                ? parsed.publicStorageLabel
                : undefined,
            storagePromptDismissed: Boolean(parsed.storagePromptDismissed),
            userName:
              typeof parsed.userName === 'string' ? parsed.userName : undefined,
            userGender:
              parsed.userGender === 'male' ||
              parsed.userGender === 'female' ||
              parsed.userGender === 'other'
                ? parsed.userGender
                : undefined,
            userAvatarUrl:
              typeof parsed.userAvatarUrl === 'string'
                ? parsed.userAvatarUrl
                : undefined,
            namePromptDismissed: Boolean(parsed.namePromptDismissed),
            onboardingCompleted: Boolean(
              parsed.onboardingCompleted || parsed.namePromptDismissed
            ),
          });
        } catch {
          // Ignore malformed persisted data
        }
      })
      .finally(() => {
        if (mounted) setHydrated(true);
      });
    return () => {
      mounted = false;
      if (impressionTimerRef.current) clearTimeout(impressionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    shownHistoryRef.current = state.shownHistory ?? {};
  }, [state.shownHistory]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [state, hydrated]);

  const myListSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of state.myList) {
      set.add(itemKey(item.id, item.media_type));
    }
    return set;
  }, [state.myList]);

  const isInMyList = useCallback(
    (id: number, mediaType: 'movie' | 'tv') => myListSet.has(itemKey(id, mediaType)),
    [myListSet]
  );

  const toggleMyList = useCallback((item: ContentItem) => {
    const key = itemKey(item.id, item.media_type);
    const nowTs = Date.now();
    setState((prev) => {
      const exists = prev.myList.some(
        (entry) => entry.id === item.id && entry.media_type === item.media_type
      );
      const nextList = exists
        ? prev.myList.filter(
            (entry) => !(entry.id === item.id && entry.media_type === item.media_type)
          )
        : [item, ...prev.myList].slice(0, 60);
      const nextTimestamps = { ...(prev.myListTimestamps ?? {}) };
      if (exists) {
        delete nextTimestamps[key];
      } else {
        nextTimestamps[key] = nowTs;
      }
      const nextDismissed = exists
        ? prev.dismissedItems ?? []
        : (prev.dismissedItems ?? []).filter(
            (d) => !(d.item.id === item.id && d.item.media_type === item.media_type)
          );
      return {
        ...prev,
        myList: nextList,
        myListTimestamps: nextTimestamps,
        dismissedItems: nextDismissed,
      };
    });
  }, []);

  const isLiked = useCallback(
    (id: number, mediaType: 'movie' | 'tv') => !!state.likedKeys[itemKey(id, mediaType)],
    [state.likedKeys]
  );

  const toggleLike = useCallback((item: ContentItem) => {
    const key = itemKey(item.id, item.media_type);
    const nowTs = Date.now();
    setState((prev) => {
      const nextLiked = !prev.likedKeys[key];
      const nextItems = nextLiked
        ? [
            item,
            ...prev.likedItems.filter(
              (entry) => !(entry.id === item.id && entry.media_type === item.media_type)
            ),
          ].slice(0, 60)
        : prev.likedItems.filter(
            (entry) => !(entry.id === item.id && entry.media_type === item.media_type)
          );
      const nextTimestamps = { ...(prev.likedTimestamps ?? {}) };
      if (nextLiked) {
        nextTimestamps[key] = nowTs;
      } else {
        delete nextTimestamps[key];
      }
      const filteredDismissed = (prev.dismissedItems ?? []).filter(
        (d) => !(d.item.id === item.id && d.item.media_type === item.media_type)
      );
      const nextDismissed = nextLiked
        ? filteredDismissed
        : [{ item, dismissedAt: nowTs }, ...filteredDismissed].slice(0, 40);
      return {
        ...prev,
        likedKeys: { ...prev.likedKeys, [key]: nextLiked },
        likedItems: nextItems,
        likedTimestamps: nextTimestamps,
        dismissedItems: nextDismissed,
      };
    });
  }, []);

  const recordWatch = useCallback((item: ContentItem, season?: number, episode?: number) => {
    const nowTs = Date.now();
    const saved = getPlaybackProgress({
      mediaType: item.media_type,
      contentId: item.id,
      anilistId: item.anilist_id,
      malId: item.mal_id,
      season,
      episode,
    });
    setState((prev) => {
      const existing = prev.continueWatching.find(
        (entry) => entry.item.id === item.id && entry.item.media_type === item.media_type
      );
      const sameEpisode =
        existing &&
        (item.media_type === 'movie' ||
          ((existing.season ?? 1) === (season ?? 1) &&
            (existing.episode ?? 1) === (episode ?? 1)));
      const nextProgress =
        saved && !saved.completed && saved.progress > 0
          ? saved.progress
          : sameEpisode && existing.progress > 0
            ? existing.progress
            : 0.03;
      const filtered = prev.continueWatching.filter(
        (entry) => !(entry.item.id === item.id && entry.item.media_type === item.media_type)
      );
      const nextEntry: ContinueWatchingEntry = {
        item,
        season,
        episode,
        progress: nextProgress,
        positionSec:
          saved && !saved.completed
            ? saved.positionSec
            : sameEpisode
              ? existing?.positionSec
              : 0,
        durationSec:
          saved && saved.durationSec > 0
            ? saved.durationSec
            : sameEpisode
              ? existing?.durationSec
              : undefined,
        updatedAt: nowTs,
      };
      return {
        ...prev,
        continueWatching: [nextEntry, ...filtered].slice(0, 20),
        dismissedItems: (prev.dismissedItems ?? []).filter(
          (d) => !(d.item.id === item.id && d.item.media_type === item.media_type)
        ),
      };
    });
  }, []);

  const updateWatchProgress = useCallback(
    (
      item: ContentItem,
      params: {
        season?: number;
        episode?: number;
        positionSec: number;
        durationSec: number;
        completed?: boolean;
        tmdbId?: number;
      }
    ) => {
      const nowTs = Date.now();
      const safePos = Math.max(0, Math.floor(params.positionSec));
      const safeDur = Math.max(0, Math.floor(params.durationSec));
      const finished = Boolean(
        params.completed || (safeDur > 0 && isPlaybackCompleted(safePos, safeDur))
      );
      setState((prev) => {
        const existing = prev.continueWatching.find(
          (entry) => entry.item.id === item.id && entry.item.media_type === item.media_type
        );
        const filtered = prev.continueWatching.filter(
          (entry) => !(entry.item.id === item.id && entry.item.media_type === item.media_type)
        );
        const computedProgress = finished
          ? 1
          : safeDur > 0
            ? Math.max(0.02, Math.min(0.99, safePos / safeDur))
            : existing?.progress ?? 0.03;

        const nextEntry: ContinueWatchingEntry = {
          item,
          season: item.media_type === 'tv' ? params.season ?? existing?.season ?? 1 : undefined,
          episode:
            item.media_type === 'tv' ? params.episode ?? existing?.episode ?? 1 : undefined,
          progress: computedProgress,
          positionSec: finished ? 0 : safePos,
          durationSec: safeDur > 0 ? safeDur : existing?.durationSec,
          updatedAt: nowTs,
        };
        return {
          ...prev,
          continueWatching: [nextEntry, ...filtered].slice(0, 20),
          dismissedItems: (prev.dismissedItems ?? []).filter(
            (d) => !(d.item.id === item.id && d.item.media_type === item.media_type)
          ),
        };
      });
    },
    []
  );

  const removeContinueWatching = useCallback((id: number, mediaType: 'movie' | 'tv') => {
    const nowTs = Date.now();
    setState((prev) => {
      const removed = prev.continueWatching.find(
        (entry) => entry.item.id === id && entry.item.media_type === mediaType
      );
      const filteredDismissed = (prev.dismissedItems ?? []).filter(
        (d) => !(d.item.id === id && d.item.media_type === mediaType)
      );
      const nextDismissed = removed
        ? [{ item: removed.item, dismissedAt: nowTs }, ...filteredDismissed].slice(0, 40)
        : filteredDismissed;
      return {
        ...prev,
        continueWatching: prev.continueWatching.filter(
          (entry) => !(entry.item.id === id && entry.item.media_type === mediaType)
        ),
        dismissedItems: nextDismissed,
      };
    });
  }, []);

  const downloadSet = useMemo(() => {
    const set = new Set<string>();
    for (const d of state.downloads) {
      set.add(d.id);
    }
    return set;
  }, [state.downloads]);

  const isDownloaded = useCallback(
    (id: number, mediaType: 'movie' | 'tv', season?: number, episode?: number) =>
      downloadSet.has(buildDownloadId(id, mediaType, season, episode)),
    [downloadSet]
  );

  const addDownload = useCallback(
    (entry: Omit<DownloadEntry, 'id' | 'downloadedAt'>) => {
      const downloadId = buildDownloadId(
        entry.item.id,
        entry.item.media_type,
        entry.season,
        entry.episode
      );
      setState((prev) => {
        const filtered = prev.downloads.filter((d) => d.id !== downloadId);
        const nextEntry: DownloadEntry = {
          ...entry,
          id: downloadId,
          downloadedAt: Date.now(),
        };
        return {
          ...prev,
          downloads: [nextEntry, ...filtered].slice(0, 60),
        };
      });
    },
    []
  );

  const downloadsRef = useRef<DownloadEntry[]>([]);

  useEffect(() => {
    downloadsRef.current = state.downloads;
  }, [state.downloads]);

  const updateDownloadPublicInfo = useCallback(
    (downloadId: string, publicUri: string, publicDisplayPath: string) => {
      setState((prev) => ({
        ...prev,
        downloads: prev.downloads.map((d) =>
          d.id === downloadId ? { ...d, publicUri, publicDisplayPath } : d
        ),
      }));
    },
    []
  );

  const removeDownload = useCallback((downloadId: string) => {
    const existing = downloadsRef.current.find((d) => d.id === downloadId);
    if (existing?.localDirUri) {
      deleteOfflineDirectory(existing.localDirUri);
    }
    if (existing?.publicUri) {
      deletePublicFileBestEffort(existing.publicUri);
    }
    setState((prev) => ({
      ...prev,
      downloads: prev.downloads.filter((d) => d.id !== downloadId),
    }));
  }, []);

  const setPublicStorageFolder = useCallback((rootUri?: string, label?: string) => {
    setState((prev) => ({
      ...prev,
      publicStorageRootUri: rootUri,
      publicStorageLabel: label,
      storagePromptDismissed: rootUri ? false : prev.storagePromptDismissed,
    }));
  }, []);

  const dismissStoragePrompt = useCallback(() => {
    setState((prev) => ({ ...prev, storagePromptDismissed: true }));
  }, []);

  const recordView = useCallback((item: ContentItem) => {
    setState((prev) => {
      const existing = prev.viewedItems.find(
        (v) => v.item.id === item.id && v.item.media_type === item.media_type
      );
      const filtered = prev.viewedItems.filter(
        (v) => !(v.item.id === item.id && v.item.media_type === item.media_type)
      );
      const nextEntry: ViewedEntry = {
        item,
        viewCount: existing ? Math.min(10, existing.viewCount + 1) : 1,
        lastViewedAt: Date.now(),
      };
      return {
        ...prev,
        viewedItems: [nextEntry, ...filtered].slice(0, 40),
      };
    });
  }, []);

  const removeFromWatchHistory = useCallback(
    (keys: { id: number; mediaType: 'movie' | 'tv' }[]) => {
      if (keys.length === 0) return;
      const keySet = new Set(keys.map((k) => `${k.mediaType}:${k.id}`));
      setState((prev) => ({
        ...prev,
        viewedItems: prev.viewedItems.filter(
          (v) => !keySet.has(`${v.item.media_type}:${v.item.id}`)
        ),
      }));
    },
    []
  );

  const recordCategorySignal = useCallback((genreId: number) => {
    if (!Number.isInteger(genreId) || genreId <= 0) return;
    const key = String(genreId);
    const nowTs = Date.now();
    setState((prev) => {
      const prevClicks = prev.categoryClicks ?? {};
      const existing = prevClicks[key];
      const nextEntry: CategorySignalEntry = {
        count: existing ? Math.min(20, existing.count + 1) : 1,
        lastClickedAt: nowTs,
      };
      return {
        ...prev,
        categoryClicks: {
          ...prevClicks,
          [key]: nextEntry,
        },
      };
    });
  }, []);

  const tasteProfile = useMemo<TasteProfile>(() => {
    const excludeSet = new Set<string>();
    const viewedSet = new Set<string>();
    const anchorCandidates = new Map<string, { item: ContentItem; score: number }>();

    let now = 0;
    for (const entry of state.continueWatching) {
      if (entry.updatedAt > now) now = entry.updatedAt;
    }
    for (const dl of state.downloads) {
      if (dl.downloadedAt > now) now = dl.downloadedAt;
    }
    for (const viewed of state.viewedItems) {
      if (viewed.lastViewedAt > now) now = viewed.lastViewedAt;
    }
    for (const ts of Object.values(state.likedTimestamps ?? {})) {
      if (ts > now) now = ts;
    }
    for (const ts of Object.values(state.myListTimestamps ?? {})) {
      if (ts > now) now = ts;
    }
    for (const dis of state.dismissedItems ?? []) {
      if (dis.dismissedAt > now) now = dis.dismissedAt;
    }
    for (const cat of Object.values(state.categoryClicks ?? {})) {
      if (cat.lastClickedAt > now) now = cat.lastClickedAt;
    }

    const recencyMultiplier = (timestamp?: number, decayRate = 0.14) => {
      if (!timestamp || now <= 0) return 1;
      const ageDays = Math.max(0, (now - timestamp) / (1000 * 60 * 60 * 24));
      return 1 / (1 + ageDays * decayRate);
    };

    interface WeightedSignalRecord {
      item: ContentItem;
      weight: number;
    }
    const allPositiveRecords: WeightedSignalRecord[] = [];
    const negativeRecords: WeightedSignalRecord[] = [];

    const pushPositive = (
      item: ContentItem,
      baseWeight: number,
      {
        exclude = true,
        timestamp,
      }: {
        exclude?: boolean;
        timestamp?: number;
      } = {}
    ) => {
      const key = itemKey(item.id, item.media_type);
      const weight = baseWeight * recencyMultiplier(timestamp);

      if (exclude) {
        excludeSet.add(key);
      } else {
        viewedSet.add(key);
      }

      const prevAnchor = anchorCandidates.get(key);
      if (prevAnchor) {
        prevAnchor.score += weight;
      } else {
        anchorCandidates.set(key, { item, score: weight });
      }
      allPositiveRecords.push({ item, weight });
    };

    for (const item of state.likedItems) {
      const key = itemKey(item.id, item.media_type);
      pushPositive(item, 4.2, { timestamp: state.likedTimestamps?.[key] });
    }
    for (const entry of state.continueWatching) {
      const seasonDepth = Math.max(0, (entry.season ?? 1) - 1) * 0.16;
      const episodeDepth = Math.min(10, Math.max(0, (entry.episode ?? 1) - 1)) * 0.035;
      const bingeMultiplier = 1 + Math.min(0.5, seasonDepth + episodeDepth);
      pushPositive(entry.item, (2.8 + entry.progress * 1.6) * bingeMultiplier, {
        timestamp: entry.updatedAt,
      });
    }
    for (const dl of state.downloads) {
      pushPositive(dl.item, 2.75, { timestamp: dl.downloadedAt });
    }
    for (const item of state.myList) {
      const key = itemKey(item.id, item.media_type);
      pushPositive(item, 2.1, { timestamp: state.myListTimestamps?.[key] });
    }
    for (const viewed of state.viewedItems) {
      pushPositive(viewed.item, 1.0 + Math.min(viewed.viewCount, 5) * 0.35, {
        exclude: false,
        timestamp: viewed.lastViewedAt,
      });
    }
    for (const dis of state.dismissedItems ?? []) {
      const key = itemKey(dis.item.id, dis.item.media_type);
      excludeSet.add(key);
      const negWeight = 2.0 * recencyMultiplier(dis.dismissedAt, 0.05);
      negativeRecords.push({ item: dis.item, weight: negWeight });
    }

    const computeScopedSignals = (
      predicate?: (item: ContentItem) => boolean,
      includeCategoryClicks = true
    ): ScopedTasteSignals => {
      const genreScores = new Map<number, number>();
      const pairScores = new Map<string, { pair: [number, number]; score: number }>();
      const negGenreScores = new Map<number, number>();
      const langScores = new Map<string, number>();

      let tvWeight = 0;
      let movieWeight = 0;
      let releaseYearSum = 0;
      let releaseYearWeight = 0;
      let voteSum = 0;
      let voteWeight = 0;
      let popSum = 0;
      let popWeight = 0;

      const scopedPos = predicate
        ? allPositiveRecords.filter((r) => predicate(r.item))
        : allPositiveRecords;
      const effectivePos = scopedPos.length >= 2 ? scopedPos : allPositiveRecords;

      for (const { item, weight } of effectivePos) {
        if (item.media_type === 'tv') {
          tvWeight += weight;
        } else {
          movieWeight += weight;
        }

        if (item.original_language) {
          langScores.set(
            item.original_language,
            (langScores.get(item.original_language) || 0) + weight
          );
        }

        const dateStr =
          item.media_type === 'movie' ? item.release_date : item.first_air_date;
        const yearNum = dateStr ? parseInt(dateStr.split('-')[0], 10) : NaN;
        if (Number.isFinite(yearNum) && yearNum > 1950) {
          releaseYearSum += yearNum * weight;
          releaseYearWeight += weight;
        }

        if (typeof item.vote_average === 'number' && item.vote_average > 0) {
          voteSum += item.vote_average * weight;
          voteWeight += weight;
        }

        if (typeof item.popularity === 'number' && item.popularity > 0) {
          popSum += Math.log10(item.popularity + 1) * weight;
          popWeight += weight;
        }

        const uniqueGenres = Array.from(new Set(item.genre_ids || [])).sort((a, b) => a - b);
        for (const gid of uniqueGenres) {
          genreScores.set(gid, (genreScores.get(gid) || 0) + weight);
        }
        for (let i = 0; i < uniqueGenres.length; i += 1) {
          for (let j = i + 1; j < uniqueGenres.length; j += 1) {
            const a = uniqueGenres[i];
            const b = uniqueGenres[j];
            const pairKey = `${a}:${b}`;
            const prevPair = pairScores.get(pairKey);
            if (prevPair) {
              prevPair.score += weight;
            } else {
              pairScores.set(pairKey, { pair: [a, b], score: weight });
            }
          }
        }
      }

      if (includeCategoryClicks) {
        for (const [gidStr, entry] of Object.entries(state.categoryClicks ?? {})) {
          const gid = Number.parseInt(gidStr, 10);
          if (!Number.isInteger(gid) || gid <= 0) continue;
          const browseWeight =
            0.75 * Math.min(entry.count, 6) * recencyMultiplier(entry.lastClickedAt, 0.2);
          genreScores.set(gid, (genreScores.get(gid) || 0) + browseWeight);
        }
      }

      const scopedNeg = predicate
        ? negativeRecords.filter((r) => predicate(r.item))
        : negativeRecords;
      for (const { item, weight } of scopedNeg) {
        for (const gid of item.genre_ids || []) {
          negGenreScores.set(gid, (negGenreScores.get(gid) || 0) + weight);
        }
      }

      const sortedGenres = Array.from(genreScores.entries()).sort((a, b) => b[1] - a[1]);
      const maxGenreScore = sortedGenres[0]?.[1] || 0;
      const favoriteGenres = sortedGenres.slice(0, 6).map(([gid]) => gid);
      const genreWeights: Record<number, number> = {};
      if (maxGenreScore > 0) {
        for (const [gid, rawScore] of sortedGenres.slice(0, 8)) {
          genreWeights[gid] = Number((rawScore / maxGenreScore).toFixed(3));
        }
      }

      const topGenreSet = new Set(favoriteGenres.slice(0, 2));
      const dislikedGenreWeights: Record<number, number> = {};
      const maxNegScore = Math.max(0, ...Array.from(negGenreScores.values()));
      if (maxNegScore > 0) {
        for (const [gid, rawNeg] of negGenreScores.entries()) {
          const posRaw = genreScores.get(gid) || 0;
          if (!topGenreSet.has(gid) && rawNeg >= posRaw * 0.65) {
            dislikedGenreWeights[gid] = Number(Math.min(1, rawNeg / maxNegScore).toFixed(3));
          }
        }
      }

      const topGenrePairs = Array.from(pairScores.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((entry) => entry.pair);

      const preferredLanguages = Array.from(langScores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([lang]) => lang);

      const totalMediaWeight = tvWeight + movieWeight;
      const tvRatio = totalMediaWeight > 0 ? tvWeight / totalMediaWeight : 0.5;

      let preferredEraYear: number | undefined;
      let preferredMinYear: number | undefined;
      if (releaseYearWeight > 0) {
        const avgYear = releaseYearSum / releaseYearWeight;
        preferredEraYear = Math.round(avgYear);
        if (avgYear >= 2020) preferredMinYear = 2016;
        else if (avgYear >= 2012) preferredMinYear = 2008;
      }

      return {
        favoriteGenres,
        genreWeights,
        topGenrePairs,
        dislikedGenreWeights,
        preferredLanguages,
        tvRatio,
        preferredMinYear,
        preferredEraYear,
        avgPreferredVote:
          voteWeight > 0 ? Number((voteSum / voteWeight).toFixed(2)) : undefined,
        avgPreferredPopularity:
          popWeight > 0 ? Number((popSum / popWeight).toFixed(2)) : undefined,
      };
    };

    const rankedAnchorEntries = Array.from(anchorCandidates.values()).sort(
      (a, b) => b.score - a.score
    );
    const sortedAnchors = rankedAnchorEntries.slice(0, 3).map((entry) => entry.item);

    const isKDrama = (item: ContentItem) => item.original_language === 'ko';
    const isAnime = (item: ContentItem) =>
      item.original_language === 'ja' && (item.genre_ids || []).includes(16);

    const kdramaAnchorItems = rankedAnchorEntries
      .map((entry) => entry.item)
      .filter(isKDrama)
      .slice(0, 3);
    const animeAnchorItems = rankedAnchorEntries
      .map((entry) => entry.item)
      .filter(isAnime)
      .slice(0, 3);

    const globalSignals = computeScopedSignals(undefined, true);
    const kdramaSignals = computeScopedSignals(isKDrama, false);
    const animeSignals = computeScopedSignals(isAnime, false);

    const pickPrimary = (predicate?: (item: ContentItem) => boolean) => {
      const match = (item: ContentItem) => (predicate ? predicate(item) : true);
      const getLabel = (item: ContentItem) =>
        item.media_type === 'movie' ? item.title : item.name || item.title;

      const liked = state.likedItems.find(match);
      if (liked) return { item: liked, reason: `Because You Liked ${getLabel(liked)}` };

      const watched = state.continueWatching.find((e) => match(e.item));
      if (watched) {
        return { item: watched.item, reason: `Because You Watched ${getLabel(watched.item)}` };
      }

      const downloaded = state.downloads.find((d) => match(d.item));
      if (downloaded) {
        return {
          item: downloaded.item,
          reason: `Because You Downloaded ${getLabel(downloaded.item)}`,
        };
      }

      const saved = state.myList.find(match);
      if (saved) return { item: saved, reason: `Inspired by ${getLabel(saved)}` };

      const viewed = state.viewedItems.find((v) => match(v.item));
      if (viewed) return { item: viewed.item, reason: `More Like ${getLabel(viewed.item)}` };

      return { item: null, reason: 'Recommended for You' };
    };

    const globalPrimary = pickPrimary();
    const kdramaPrimary = pickPrimary(isKDrama);
    const animePrimary = pickPrimary(isAnime);

    const recentSearchQueries = state.recentSearches.slice(0, 2);

    return {
      anchorItems: sortedAnchors,
      primaryAnchor: globalPrimary.item,
      anchorReason: globalPrimary.reason,
      kdramaAnchorItems,
      kdramaPrimaryAnchor: kdramaPrimary.item,
      kdramaAnchorReason: kdramaPrimary.reason,
      animeAnchorItems,
      animePrimaryAnchor: animePrimary.item,
      animeAnchorReason: animePrimary.reason,
      favoriteGenres: globalSignals.favoriteGenres,
      genreWeights: globalSignals.genreWeights,
      topGenrePairs: globalSignals.topGenrePairs,
      dislikedGenreWeights: globalSignals.dislikedGenreWeights,
      preferredLanguages: globalSignals.preferredLanguages,
      tvRatio: globalSignals.tvRatio,
      preferredMinYear: globalSignals.preferredMinYear,
      preferredEraYear: globalSignals.preferredEraYear,
      avgPreferredVote: globalSignals.avgPreferredVote,
      avgPreferredPopularity: globalSignals.avgPreferredPopularity,
      kdramaSignals,
      animeSignals,
      recentSearchQueries,
      excludeKeys: Array.from(excludeSet),
      viewedKeys: Array.from(viewedSet),
      hasSignals:
        sortedAnchors.length > 0 ||
        globalSignals.favoriteGenres.length > 0 ||
        recentSearchQueries.length > 0,
    };
  }, [
    state.likedItems,
    state.likedTimestamps,
    state.continueWatching,
    state.downloads,
    state.myList,
    state.myListTimestamps,
    state.viewedItems,
    state.dismissedItems,
    state.categoryClicks,
    state.recentSearches,
  ]);

  const saveUserProfile = useCallback(
    (profile: { name?: string; gender: UserGender; avatarUrl: string }) => {
      const trimmed = (profile.name ?? '').trim().slice(0, 32);
      setState((prev) => ({
        ...prev,
        userName: trimmed || undefined,
        userGender: profile.gender,
        userAvatarUrl: profile.avatarUrl,
        namePromptDismissed: true,
        onboardingCompleted: true,
      }));
    },
    []
  );

  const setUserName = useCallback((name: string) => {
    const trimmed = name.trim().slice(0, 32);
    setState((prev) => ({
      ...prev,
      userName: trimmed || undefined,
      namePromptDismissed: true,
      onboardingCompleted: true,
    }));
  }, []);

  const skipNamePrompt = useCallback(() => {
    setState((prev) => ({
      ...prev,
      namePromptDismissed: true,
      onboardingCompleted: true,
    }));
  }, []);

  const addRecentSearch = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setState((prev) => {
      const filtered = prev.recentSearches.filter(
        (s) => s.toLowerCase() !== trimmed.toLowerCase()
      );
      return {
        ...prev,
        recentSearches: [trimmed, ...filtered].slice(0, 10),
      };
    });
  }, []);

  const removeRecentSearch = useCallback((query: string) => {
    setState((prev) => ({
      ...prev,
      recentSearches: prev.recentSearches.filter((s) => s !== query),
    }));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setState((prev) => ({ ...prev, recentSearches: [] }));
  }, []);

  const recordFeedImpressions = useCallback((items: ContentItem[]) => {
    if (!items || items.length === 0) return;
    let addedNew = false;
    for (const item of items) {
      if (!item?.id) continue;
      const key = itemKey(item.id, item.media_type);
      if (sessionRecordedKeysRef.current.has(key)) continue;
      sessionRecordedKeysRef.current.add(key);
      pendingImpressionKeysRef.current.add(key);
      addedNew = true;
    }
    if (!addedNew || impressionTimerRef.current) return;

    impressionTimerRef.current = setTimeout(() => {
      impressionTimerRef.current = null;
      const batch = Array.from(pendingImpressionKeysRef.current);
      pendingImpressionKeysRef.current.clear();
      if (batch.length === 0) return;

      const nowTs = Date.now();
      setState((prev) => {
        const nextHistory: Record<string, ImpressionEntry> = {
          ...(prev.shownHistory ?? {}),
        };
        for (const key of batch) {
          const existing = nextHistory[key];
          nextHistory[key] = {
            lastShownAt: nowTs,
            count: existing ? Math.min(50, existing.count + 1) : 1,
          };
        }
        const entries = Object.entries(nextHistory);
        if (entries.length > 350) {
          entries.sort((a, b) => b[1].lastShownAt - a[1].lastShownAt);
          return {
            ...prev,
            shownHistory: Object.fromEntries(entries.slice(0, 350)),
          };
        }
        return {
          ...prev,
          shownHistory: nextHistory,
        };
      });
    }, 1_500);
  }, []);

  const rotationSeed = useMemo(
    () => buildRotationSeed(state.sessionCount ?? 1, refreshCounter),
    [state.sessionCount, refreshCounter]
  );

  const bumpRotationSession = useCallback(() => {
    sessionRecordedKeysRef.current.clear();
    setSessionShownSnapshot({ ...shownHistoryRef.current });
    setSessionReferenceNowMs(Date.now());
    setRefreshCounter((c) => c + 1);
  }, []);

  const value = useMemo<LibraryContextValue>(
    () => ({
      myList: state.myList,
      continueWatching: state.continueWatching,
      likedItems: state.likedItems,
      downloads: state.downloads,
      viewedItems: state.viewedItems,
      sessionCount: state.sessionCount ?? 1,
      recentSearches: state.recentSearches,
      publicStorageRootUri: state.publicStorageRootUri,
      publicStorageLabel: state.publicStorageLabel,
      storagePromptDismissed: Boolean(state.storagePromptDismissed),
      isHydrated: hydrated,
      userName: state.userName ?? '',
      userGender: state.userGender ?? 'other',
      userAvatarUrl: state.userAvatarUrl ?? '',
      hasCompletedOnboarding: Boolean(state.onboardingCompleted),
      saveUserProfile,
      setUserName,
      skipNamePrompt,
      tasteProfile,
      rotationSeed,
      sessionShownSnapshot,
      sessionReferenceNowMs,
      bumpRotationSession,
      recordFeedImpressions,
      isInMyList,
      toggleMyList,
      isLiked,
      toggleLike,
      recordWatch,
      updateWatchProgress,
      recordView,
      recordCategorySignal,
      removeContinueWatching,
      removeFromWatchHistory,
      isDownloaded,
      addDownload,
      updateDownloadPublicInfo,
      removeDownload,
      setPublicStorageFolder,
      dismissStoragePrompt,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
    }),
    [
      state.myList,
      state.continueWatching,
      state.likedItems,
      state.downloads,
      state.viewedItems,
      state.sessionCount,
      state.recentSearches,
      state.publicStorageRootUri,
      state.publicStorageLabel,
      state.storagePromptDismissed,
      hydrated,
      state.userName,
      state.userGender,
      state.userAvatarUrl,
      state.onboardingCompleted,
      saveUserProfile,
      setUserName,
      skipNamePrompt,
      tasteProfile,
      rotationSeed,
      sessionShownSnapshot,
      sessionReferenceNowMs,
      bumpRotationSession,
      recordFeedImpressions,
      isInMyList,
      toggleMyList,
      isLiked,
      toggleLike,
      recordWatch,
      updateWatchProgress,
      recordView,
      recordCategorySignal,
      removeContinueWatching,
      removeFromWatchHistory,
      isDownloaded,
      addDownload,
      updateDownloadPublicInfo,
      removeDownload,
      setPublicStorageFolder,
      dismissStoragePrompt,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
    ]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) {
    throw new Error('useLibrary must be used within LibraryProvider');
  }
  return ctx;
}
