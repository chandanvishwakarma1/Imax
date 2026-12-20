import { ContentItem } from '@/api/getProviders';
import { deleteOfflineDirectory } from '@/utils/hlsDownloader';
import { deletePublicFileBestEffort } from '@/utils/publicStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = '@imax_netflix_library_v1';

export interface ContinueWatchingEntry {
  item: ContentItem;
  season?: number;
  episode?: number;
  progress: number;
  updatedAt: number;
}

export interface ViewedEntry {
  item: ContentItem;
  viewCount: number;
  lastViewedAt: number;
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
  preferredLanguages: string[];
  tvRatio: number;
  preferredMinYear?: number;
  recentSearchQueries: string[];
  excludeKeys: string[];
  viewedKeys: string[];
  hasSignals: boolean;
}

interface StoredLibraryState {
  myList: ContentItem[];
  continueWatching: ContinueWatchingEntry[];
  likedKeys: Record<string, boolean>;
  likedItems: ContentItem[];
  downloads: DownloadEntry[];
  viewedItems: ViewedEntry[];
  recentSearches: string[];
  publicStorageRootUri?: string;
  publicStorageLabel?: string;
  storagePromptDismissed?: boolean;
}

interface LibraryContextValue {
  myList: ContentItem[];
  continueWatching: ContinueWatchingEntry[];
  likedItems: ContentItem[];
  downloads: DownloadEntry[];
  recentSearches: string[];
  publicStorageRootUri?: string;
  publicStorageLabel?: string;
  storagePromptDismissed: boolean;
  tasteProfile: TasteProfile;
  isInMyList: (id: number, mediaType: 'movie' | 'tv') => boolean;
  toggleMyList: (item: ContentItem) => void;
  isLiked: (id: number, mediaType: 'movie' | 'tv') => boolean;
  toggleLike: (item: ContentItem) => void;
  recordWatch: (item: ContentItem, season?: number, episode?: number) => void;
  recordView: (item: ContentItem) => void;
  removeContinueWatching: (id: number, mediaType: 'movie' | 'tv') => void;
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
  continueWatching: [],
  likedKeys: {},
  likedItems: [],
  downloads: [],
  viewedItems: [],
  recentSearches: [],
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

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<StoredLibraryState>;
          setState({
            myList: Array.isArray(parsed.myList) ? parsed.myList : [],
            continueWatching: Array.isArray(parsed.continueWatching) ? parsed.continueWatching : [],
            likedKeys:
              parsed.likedKeys && typeof parsed.likedKeys === 'object' ? parsed.likedKeys : {},
            likedItems: Array.isArray(parsed.likedItems) ? parsed.likedItems : [],
            downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
            viewedItems: Array.isArray(parsed.viewedItems) ? parsed.viewedItems : [],
            recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : [],
            publicStorageRootUri:
              typeof parsed.publicStorageRootUri === 'string'
                ? parsed.publicStorageRootUri
                : undefined,
            publicStorageLabel:
              typeof parsed.publicStorageLabel === 'string'
                ? parsed.publicStorageLabel
                : undefined,
            storagePromptDismissed: Boolean(parsed.storagePromptDismissed),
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
    };
  }, []);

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
    setState((prev) => {
      const exists = prev.myList.some(
        (entry) => entry.id === item.id && entry.media_type === item.media_type
      );
      const nextList = exists
        ? prev.myList.filter(
            (entry) => !(entry.id === item.id && entry.media_type === item.media_type)
          )
        : [item, ...prev.myList].slice(0, 60);
      return { ...prev, myList: nextList };
    });
  }, []);

  const isLiked = useCallback(
    (id: number, mediaType: 'movie' | 'tv') => !!state.likedKeys[itemKey(id, mediaType)],
    [state.likedKeys]
  );

  const toggleLike = useCallback((item: ContentItem) => {
    const key = itemKey(item.id, item.media_type);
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
      return {
        ...prev,
        likedKeys: { ...prev.likedKeys, [key]: nextLiked },
        likedItems: nextItems,
      };
    });
  }, []);

  const recordWatch = useCallback((item: ContentItem, season?: number, episode?: number) => {
    setState((prev) => {
      const existing = prev.continueWatching.find(
        (entry) => entry.item.id === item.id && entry.item.media_type === item.media_type
      );
      const nextProgress = existing ? Math.min(0.92, existing.progress + 0.15) : 0.28;
      const filtered = prev.continueWatching.filter(
        (entry) => !(entry.item.id === item.id && entry.item.media_type === item.media_type)
      );
      const nextEntry: ContinueWatchingEntry = {
        item,
        season,
        episode,
        progress: nextProgress,
        updatedAt: Date.now(),
      };
      return {
        ...prev,
        continueWatching: [nextEntry, ...filtered].slice(0, 20),
      };
    });
  }, []);

  const removeContinueWatching = useCallback((id: number, mediaType: 'movie' | 'tv') => {
    setState((prev) => ({
      ...prev,
      continueWatching: prev.continueWatching.filter(
        (entry) => !(entry.item.id === id && entry.item.media_type === mediaType)
      ),
    }));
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

  const tasteProfile = useMemo<TasteProfile>(() => {
    const genreScores = new Map<number, number>();
    const langScores = new Map<string, number>();
    const excludeSet = new Set<string>();
    const viewedSet = new Set<string>();
    const anchorCandidates = new Map<string, { item: ContentItem; score: number }>();

    let tvWeight = 0;
    let movieWeight = 0;
    let releaseYearSum = 0;
    let releaseYearWeight = 0;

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

    const recencyMultiplier = (timestamp?: number) => {
      if (!timestamp) return 1;
      const ageDays = Math.max(0, (now - timestamp) / (1000 * 60 * 60 * 24));
      return 1 / (1 + ageDays * 0.15);
    };

    const addSignal = (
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

      for (const gid of item.genre_ids || []) {
        genreScores.set(gid, (genreScores.get(gid) || 0) + weight);
      }
    };

    for (const item of state.likedItems) {
      addSignal(item, 4.0);
    }
    for (const entry of state.continueWatching) {
      addSignal(entry.item, 2.8 + entry.progress * 1.4, { timestamp: entry.updatedAt });
    }
    for (const dl of state.downloads) {
      addSignal(dl.item, 2.6, { timestamp: dl.downloadedAt });
    }
    for (const item of state.myList) {
      addSignal(item, 2.0);
    }
    for (const viewed of state.viewedItems) {
      addSignal(viewed.item, 1.0 + Math.min(viewed.viewCount, 4) * 0.35, {
        exclude: false,
        timestamp: viewed.lastViewedAt,
      });
    }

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

    const favoriteGenres = Array.from(genreScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([gid]) => gid);

    const preferredLanguages = Array.from(langScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([lang]) => lang);

    const totalMediaWeight = tvWeight + movieWeight;
    const tvRatio = totalMediaWeight > 0 ? tvWeight / totalMediaWeight : 0.5;

    let preferredMinYear: number | undefined;
    if (releaseYearWeight > 0) {
      const avgYear = releaseYearSum / releaseYearWeight;
      if (avgYear >= 2020) preferredMinYear = 2016;
      else if (avgYear >= 2012) preferredMinYear = 2008;
    }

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
      favoriteGenres,
      preferredLanguages,
      tvRatio,
      preferredMinYear,
      recentSearchQueries,
      excludeKeys: Array.from(excludeSet),
      viewedKeys: Array.from(viewedSet),
      hasSignals:
        sortedAnchors.length > 0 ||
        favoriteGenres.length > 0 ||
        recentSearchQueries.length > 0,
    };
  }, [
    state.likedItems,
    state.continueWatching,
    state.downloads,
    state.myList,
    state.viewedItems,
    state.recentSearches,
  ]);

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

  const value = useMemo<LibraryContextValue>(
    () => ({
      myList: state.myList,
      continueWatching: state.continueWatching,
      likedItems: state.likedItems,
      downloads: state.downloads,
      recentSearches: state.recentSearches,
      publicStorageRootUri: state.publicStorageRootUri,
      publicStorageLabel: state.publicStorageLabel,
      storagePromptDismissed: Boolean(state.storagePromptDismissed),
      tasteProfile,
      isInMyList,
      toggleMyList,
      isLiked,
      toggleLike,
      recordWatch,
      recordView,
      removeContinueWatching,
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
      state.recentSearches,
      state.publicStorageRootUri,
      state.publicStorageLabel,
      state.storagePromptDismissed,
      tasteProfile,
      isInMyList,
      toggleMyList,
      isLiked,
      toggleLike,
      recordWatch,
      recordView,
      removeContinueWatching,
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
