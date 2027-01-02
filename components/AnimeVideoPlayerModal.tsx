import {
  fetchImaxAnimeStreams,
  ImaxDirectStream,
  ImaxProviderStatus,
  ImaxSubtitleTrack,
  resolveAniListIdsByTitle,
  resolveAniListMetaById,
} from '@/api/anilist';
import { ContentItem, resolveTmdbMatchForAnime } from '@/api/getProviders';
import type { OpenSubtitleResult } from '@/api/openSubtitles';
import NetflixNativePlayer, {
  NETFLIX_FIT_OPTIONS,
} from '@/components/NetflixNativePlayer';
import StreamGrabberSheet from '@/components/StreamGrabberSheet';
import {
  extractHostname,
  formatBlockedTargetLabel,
  isAllowedNavigationUrl,
  REDIRECT_BLOCKER_POST_LOAD_SCRIPT,
} from '@/constants/redirectBlocker';
import {
  buildStreamGrabberBeforeLoadScript,
  DetectedIframeCandidate,
  DetectedStreamCandidate,
  TRIGGER_GRABBER_RESCAN_SCRIPT,
} from '@/constants/streamGrabber';
import {
  AnimeAudioTrack,
  getAnimePlayerSources,
} from '@/constants/videoSources';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { useLibrary } from '@/hooks/useLibrary';
import { isNsfwFilterEnabled } from '@/utils/contentFilter';
import {
  attachNativeStreamGrabber,
  buildHeadersFromNativeEvent,
  isNativeStreamGrabberAvailable,
  subscribeNativeInterceptedStreams,
} from '@/utils/nativeStreamGrabber';
import {
  getResumePositionSec,
  hydratePlaybackProgress,
  PlaybackIdentity,
  savePlaybackProgress,
} from '@/utils/playbackProgress';
import type { PlaybackVerificationContext } from '@/utils/streamVerification';
import { setVideoImmersiveMode } from '@/utils/systemBars';
import { parseWebVtt, VttCue } from '@/utils/vttParser';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
import {
  ArrowLeft,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  WebView,
  WebViewMessageEvent,
  WebViewNavigation,
} from 'react-native-webview';

interface AnimeVideoPlayerModalProps {
  visible: boolean;
  onClose: () => void;
  mediaType: 'movie' | 'tv';
  contentId: number;
  season?: number;
  episode?: number;
  title?: string;
  item?: ContentItem;
  tmdbId?: number;
  tmdbMediaType?: 'movie' | 'tv';
  expectedDurationMin?: number;
}

type SessionProps = Omit<AnimeVideoPlayerModalProps, 'visible'>;

const ANIME_AUDIO_OPTIONS = [
  { id: 'sub', label: 'Japanese [Original]' },
  { id: 'dub', label: 'English [Dub]' },
];

function AnimeVideoPlayerSession({
  onClose,
  mediaType,
  contentId,
  season = 1,
  episode = 1,
  title = 'Now Playing',
  item,
  tmdbId,
  tmdbMediaType,
  expectedDurationMin: expectedDurationProp,
}: SessionProps) {
  const insets = useSafeAreaInsets();
  const { isDeveloper } = useDeveloperAccess();
  const includeAdultServers = isDeveloper && !isNsfwFilterEnabled();
  const { updateWatchProgress } = useLibrary();
  const [progressHydrated, setProgressHydrated] = useState(false);
  const [selectedSource, setSelectedSource] = useState(0);
  const [track, setTrack] = useState<AnimeAudioTrack>('sub');
  const [currentEpisode, setCurrentEpisode] = useState(() => Math.max(1, episode));
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [failedCount, setFailedCount] = useState(0);

  const [redirectBlockerEnabled, setRedirectBlockerEnabled] = useState(true);
  const [blockedCount, setBlockedCount] = useState(0);
  const [blockedToast, setBlockedToast] = useState<{ label: string; id: number } | null>(
    null
  );
  const [grabberVisible, setGrabberVisible] = useState(false);
  const [grabbedStreams, setGrabbedStreams] = useState<DetectedStreamCandidate[]>([]);
  const [detectedIframes, setDetectedIframes] = useState<DetectedIframeCandidate[]>([]);
  const [grabberAttachedKey, setGrabberAttachedKey] = useState<string | null>(null);

  const webViewRef = useRef<WebView<object>>(null);
  const redirectBlockerEnabledRef = useRef(true);
  const lastBlockedRef = useRef<{ url: string; at: number }>({ url: '', at: 0 });
  const lastLibrarySyncRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    hydratePlaybackProgress().then(() => {
      if (!cancelled) setProgressHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    activateKeepAwakeAsync().catch(() => {});
    return () => {
      deactivateKeepAwake().catch(() => {});
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => {}
      );
    };
  }, []);

  useEffect(() => {
    setVideoImmersiveMode(true);
    return () => {
      setVideoImmersiveMode(false);
    };
  }, []);

  useEffect(() => {
    if (!blockedToast) return;
    const timer = setTimeout(() => {
      setBlockedToast(null);
    }, 1900);
    return () => clearTimeout(timer);
  }, [blockedToast]);

  const hasDirectMalId = Boolean(item?.mal_id);
  const needsAliasOrRuntime =
    !item?.english_title || !item?.romaji_title || !item?.runtime_minutes;
  const [resolvedIds, setResolvedIds] = useState<{
    anilistId?: number;
    malId?: number;
    englishTitle?: string;
    romajiTitle?: string;
    nativeTitle?: string;
    synonyms?: string[];
    durationMin?: number;
    done: boolean;
  }>({ done: false });

  useEffect(() => {
    if (hasDirectMalId && !needsAliasOrRuntime) return;
    let cancelled = false;
    const lookup = item?.anilist_id
      ? resolveAniListMetaById(item.anilist_id).then((meta) => ({
          anilistId: item.anilist_id,
          ...meta,
        }))
      : resolveAniListIdsByTitle(
          item?.native_title || item?.name || item?.title || title
        );

    lookup
      .then((res) => {
        if (!cancelled) {
          setResolvedIds({ ...res, done: true });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedIds({ done: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    hasDirectMalId,
    needsAliasOrRuntime,
    item?.anilist_id,
    item?.native_title,
    item?.name,
    item?.title,
    title,
  ]);

  const anilistId = item?.anilist_id ?? resolvedIds.anilistId;
  const malId = item?.mal_id ?? resolvedIds.malId;
  const idsReady = hasDirectMalId || Boolean(item?.anilist_id) || resolvedIds.done;
  const effectiveEpisode = mediaType === 'movie' ? 1 : Math.max(1, currentEpisode);
  const resolverTitle = (item?.name || item?.title || title || '').trim();
  const effectiveEnglishTitle = item?.english_title ?? resolvedIds.englishTitle;
  const effectiveRomajiTitle = item?.romaji_title ?? resolvedIds.romajiTitle;
  const effectiveNativeTitle = item?.native_title ?? resolvedIds.nativeTitle;
  const effectiveSynonyms = item?.title_synonyms ?? resolvedIds.synonyms;
  const expectedDurationMin =
    expectedDurationProp ??
    item?.episode_runtime_minutes ??
    item?.runtime_minutes ??
    resolvedIds.durationMin;

  const propOrContentTmdbId =
    tmdbId && tmdbId > 0 ? tmdbId : !item?.anilist_id ? contentId : undefined;
  const [resolvedTmdb, setResolvedTmdb] = useState<{
    id: number;
    media_type: 'movie' | 'tv';
  } | null>(null);

  useEffect(() => {
    if (propOrContentTmdbId) return;
    const queryTitle = (
      effectiveEnglishTitle ||
      resolverTitle ||
      effectiveRomajiTitle ||
      ''
    ).trim();
    if (!queryTitle) return;
    let cancelled = false;
    resolveTmdbMatchForAnime(
      queryTitle,
      effectiveNativeTitle || effectiveRomajiTitle,
      mediaType
    )
      .then((match) => {
        if (!cancelled && match) {
          setResolvedTmdb(match);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    propOrContentTmdbId,
    effectiveEnglishTitle,
    resolverTitle,
    effectiveRomajiTitle,
    effectiveNativeTitle,
    mediaType,
  ]);

  const effectiveTmdbId = propOrContentTmdbId ?? resolvedTmdb?.id;
  const effectiveTmdbMediaType = tmdbMediaType ?? resolvedTmdb?.media_type;

  const sources = useMemo(
    () =>
      getAnimePlayerSources({
        anilistId,
        malId,
        title: resolverTitle,
        isAdult: Boolean(item?.adult),
        includeAdultSources: includeAdultServers,
        tmdbId: effectiveTmdbId,
        tmdbMediaType: effectiveTmdbMediaType,
        fallbackContentId: contentId,
        mediaType,
        season,
        episode: effectiveEpisode,
        track,
      }),
    [
      anilistId,
      malId,
      resolverTitle,
      item?.adult,
      includeAdultServers,
      effectiveTmdbId,
      effectiveTmdbMediaType,
      contentId,
      mediaType,
      season,
      effectiveEpisode,
      track,
    ]
  );

  const activeSourceIndex = selectedSource < sources.length ? selectedSource : 0;
  const activeSource = sources[activeSourceIndex];
  const isDirectImax = Boolean(activeSource?.isDirectStream);
  const playerUrl = idsReady ? (activeSource?.url ?? 'about:blank') : 'about:blank';

  useEffect(() => {
    const lock = isDirectImax
      ? ScreenOrientation.OrientationLock.LANDSCAPE
      : ScreenOrientation.OrientationLock.PORTRAIT_UP;
    ScreenOrientation.lockAsync(lock).catch(() => {});
  }, [isDirectImax]);

  const [directStreams, setDirectStreams] = useState<ImaxDirectStream[]>([]);
  const [providerStatuses, setProviderStatuses] = useState<ImaxProviderStatus[]>([]);
  const [directSubtitles, setDirectSubtitles] = useState<ImaxSubtitleTrack[]>([]);
  const [subtitleIndex, setSubtitleIndex] = useState(0);
  const [ccEnabled, setCcEnabled] = useState(true);
  const [vttCues, setVttCues] = useState<VttCue[]>([]);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [fitIndex, setFitIndex] = useState(0);
  const [directStreamIndex, setDirectStreamIndex] = useState(0);
  const [directError, setDirectError] = useState<string | null>(null);
  const [directRefreshNonce, setDirectRefreshNonce] = useState(0);

  const activeDirectStream = directStreams[directStreamIndex] ?? null;
  const activeSubtitleTrack = directSubtitles[subtitleIndex] ?? null;
  const contentFitOption = NETFLIX_FIT_OPTIONS[fitIndex] ?? NETFLIX_FIT_OPTIONS[0];

  const playerOrigin = useMemo(() => {
    if (isDirectImax) {
      return (
        activeDirectStream?.headers?.Origin ||
        activeDirectStream?.headers?.Referer ||
        ''
      );
    }
    try {
      return new URL(playerUrl).origin;
    } catch {
      return '';
    }
  }, [isDirectImax, activeDirectStream, playerUrl]);

  const hasNativeGrabber = !isDirectImax && isNativeStreamGrabberAvailable();
  const grabberSessionId = `anime_${anilistId}_${malId ?? 0}_${effectiveEpisode}_${track}_${activeSourceIndex}`;
  const grabberNativeId = `imax_anime_${grabberSessionId}`;
  const isWebViewReady = !hasNativeGrabber || grabberAttachedKey === grabberSessionId;

  const beforeLoadScript = useMemo(() => {
    const allowedHost = extractHostname(playerUrl);
    return buildStreamGrabberBeforeLoadScript(allowedHost, {
      includeRedirectBlocker: true,
    });
  }, [playerUrl]);

  const resolvedItem = useMemo<ContentItem>(
    () =>
      item ?? {
        id: contentId,
        anilist_id: anilistId,
        mal_id: malId,
        title,
        name: mediaType === 'tv' ? title : undefined,
        overview: '',
        poster_path: '',
        vote_average: 0,
        vote_count: 0,
        genre_ids: [16],
        media_type: mediaType,
        original_language: 'ja',
      },
    [item, contentId, anilistId, malId, title, mediaType]
  );

  const resolvedTmdbForProgress = tmdbId ?? (!item?.anilist_id ? contentId : undefined);

  const playbackIdentity = useMemo<PlaybackIdentity>(
    () => ({
      mediaType,
      contentId,
      tmdbId: resolvedTmdbForProgress,
      anilistId,
      malId,
      season,
      episode: effectiveEpisode,
    }),
    [mediaType, contentId, resolvedTmdbForProgress, anilistId, malId, season, effectiveEpisode]
  );

  const initialResumeSec =
    progressHydrated && activeDirectStream
      ? getResumePositionSec(playbackIdentity)
      : 0;

  const handleSaveProgress = useCallback(
    (
      positionSec: number,
      durationSec: number,
      options?: { flush?: boolean; completed?: boolean; forceReset?: boolean }
    ) => {
      savePlaybackProgress(playbackIdentity, positionSec, durationSec, options);
      const now = Date.now();
      if (
        options?.flush ||
        options?.completed ||
        options?.forceReset ||
        now - lastLibrarySyncRef.current >= 15000
      ) {
        lastLibrarySyncRef.current = now;
        updateWatchProgress(resolvedItem, {
          season: mediaType === 'tv' ? season : undefined,
          episode: mediaType === 'tv' ? effectiveEpisode : undefined,
          positionSec,
          durationSec,
          completed: options?.completed,
          tmdbId: playbackIdentity.tmdbId,
        });
      }
    },
    [
      playbackIdentity,
      updateWatchProgress,
      resolvedItem,
      mediaType,
      season,
      effectiveEpisode,
    ]
  );

  const captureStream = useCallback((candidate: DetectedStreamCandidate) => {
    setGrabbedStreams((prev) => {
      const idx = prev.findIndex((s) => s.url === candidate.url);
      if (idx === -1) return [...prev, candidate];
      if (!prev[idx].capturedHeaders && candidate.capturedHeaders) {
        const next = [...prev];
        next[idx] = { ...prev[idx], ...candidate };
        return next;
      }
      return prev;
    });
  }, []);

  useEffect(() => {
    if (!hasNativeGrabber) return;
    let cancelled = false;
    const unsub = subscribeNativeInterceptedStreams(grabberSessionId, (evt) => {
      captureStream({
        url: evt.url,
        kind: evt.kind === 'hls' ? 'hls' : 'mp4',
        via: evt.isMainFrame ? 'native' : 'native-iframe',
        pageOrigin: evt.origin ?? (playerOrigin || undefined),
        capturedHeaders: buildHeadersFromNativeEvent(evt, playerOrigin),
        isNativeProbe: evt.kind === 'probe',
        isSubFrame: !evt.isMainFrame,
      });
    });

    void attachNativeStreamGrabber(grabberNativeId, grabberSessionId).finally(() => {
      if (!cancelled) {
        setGrabberAttachedKey(grabberSessionId);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [hasNativeGrabber, grabberSessionId, grabberNativeId, playerOrigin, captureStream]);

  const captureIframe = useCallback((frame: DetectedIframeCandidate) => {
    setDetectedIframes((prev) =>
      prev.some((f) => f.url === frame.url) ? prev : [...prev, frame]
    );
  }, []);

  const recordBlockedRedirect = useCallback((rawUrl: string) => {
    const now = Date.now();
    const clean = (rawUrl || 'popup').trim();
    if (
      lastBlockedRef.current.url === clean &&
      now - lastBlockedRef.current.at < 350
    ) {
      return;
    }
    lastBlockedRef.current = { url: clean, at: now };
    setBlockedCount((prev) => prev + 1);
    setBlockedToast({ label: formatBlockedTargetLabel(clean), id: now });
  }, []);

  const selectSource = (index: number) => {
    setHasError(false);
    setDirectError(null);
    setDirectStreams([]);
    setDirectStreamIndex(0);
    setIsLoading(true);
    setGrabbedStreams([]);
    setDetectedIframes([]);
    setGrabberVisible(false);
    setSelectedSource(index);
  };

  const selectTrack = (nextTrack: AnimeAudioTrack) => {
    if (nextTrack === track) return;
    setHasError(false);
    setDirectError(null);
    setDirectStreams([]);
    setDirectStreamIndex(0);
    setIsLoading(true);
    setGrabbedStreams([]);
    setDetectedIframes([]);
    setGrabberVisible(false);
    setFailedCount(0);
    setTrack(nextTrack);
  };

  useEffect(() => {
    if (activeSource) {
      console.log(
        `[Anime:${activeSource.name} (${track.toUpperCase()})] Player URL:`,
        playerUrl
      );
    }
  }, [playerUrl, activeSource, track]);

  const switchToNextSource = () => {
    if (sources.length === 0) return;
    setHasError(false);
    setIsLoading(true);
    setGrabbedStreams([]);
    setDetectedIframes([]);
    setSelectedSource((prev) => (prev + 1) % sources.length);
  };

  const handleWebViewError = (description: string) => {
    console.warn(`Anime server ${activeSourceIndex + 1} error:`, description);
    if (sources.length > 1 && failedCount < sources.length - 1) {
      setFailedCount((prev) => prev + 1);
      setHasError(false);
      setIsLoading(true);
      setGrabbedStreams([]);
      setDetectedIframes([]);
      setSelectedSource((prev) => (prev + 1) % sources.length);
    } else {
      setIsLoading(false);
      setHasError(true);
    }
  };

  const toggleRedirectBlocker = () => {
    const next = !redirectBlockerEnabled;
    redirectBlockerEnabledRef.current = next;
    setRedirectBlockerEnabled(next);
    if (!next) {
      setBlockedToast(null);
    }
    webViewRef.current?.injectJavaScript(
      `window.__IMAX_BLOCK_REDIRECTS__ = ${next}; true;`
    );
  };

  const handleOpenWindow = (event: { nativeEvent: { targetUrl: string } }) => {
    const targetUrl = event?.nativeEvent?.targetUrl ?? '';
    if (!redirectBlockerEnabledRef.current && targetUrl) {
      webViewRef.current?.injectJavaScript(
        `window.location.href = ${JSON.stringify(targetUrl)}; true;`
      );
      return;
    }
    recordBlockedRedirect(targetUrl || 'popup');
  };

  const restoreIfHijacked = (targetUrl: string, canGoBack: boolean) => {
    if (!redirectBlockerEnabledRef.current) return;
    if (!targetUrl || isAllowedNavigationUrl(targetUrl, playerUrl)) return;

    webViewRef.current?.stopLoading();
    recordBlockedRedirect(targetUrl);
    if (canGoBack) {
      webViewRef.current?.goBack();
    } else {
      webViewRef.current?.injectJavaScript(
        `window.location.replace(${JSON.stringify(playerUrl)}); true;`
      );
    }
  };

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    restoreIfHijacked(navState.url, navState.canGoBack);
  };

  const handleShouldStartLoad = (request: { url: string }) => {
    if (!redirectBlockerEnabledRef.current) {
      const lower = request.url.trim().toLowerCase();
      return (
        lower === 'about:blank' ||
        lower.startsWith('http://') ||
        lower.startsWith('https://') ||
        lower.startsWith('blob:')
      );
    }
    if (isAllowedNavigationUrl(request.url, playerUrl)) {
      return true;
    }
    recordBlockedRedirect(request.url);
    return false;
  };

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data);
      if (payload?.type === 'redirect_blocked') {
        recordBlockedRedirect(String(payload.url ?? 'popup'));
      } else if (payload?.type === 'stream_found' && payload.url) {
        captureStream({
          url: String(payload.url),
          kind: payload.kind === 'mp4' ? 'mp4' : 'hls',
          via: String(payload.via || 'player'),
          pageOrigin:
            typeof payload.pageOrigin === 'string' ? payload.pageOrigin : undefined,
        });
      } else if (payload?.type === 'iframe_detected' && payload.host && payload.url) {
        captureIframe({
          host: String(payload.host),
          url: String(payload.url),
        });
      }
    } catch {
      // Ignore unrelated WebView messages from player pages
    }
  };

  const openGrabberSheet = () => {
    if (!isDirectImax) {
      webViewRef.current?.injectJavaScript(TRIGGER_GRABBER_RESCAN_SCRIPT);
    }
    setGrabberVisible(true);
  };

  useEffect(() => {
    if (!isDirectImax || !idsReady || !resolverTitle) return;
    let cancelled = false;

    fetchImaxAnimeStreams({
      title: resolverTitle,
      englishTitle: effectiveEnglishTitle,
      romajiTitle: effectiveRomajiTitle,
      nativeTitle: effectiveNativeTitle,
      synonyms: effectiveSynonyms,
      isAdult: Boolean(item?.adult),
      includeAdultServers,
      malId,
      anilistId,
      tmdbId,
      episode: effectiveEpisode,
      mode: track,
    })
      .then(({ streams, subtitles, providerStatuses: nextStatuses }) => {
        if (cancelled) return;
        setProviderStatuses(nextStatuses ?? []);
        if (streams.length === 0) {
          setDirectStreams([]);
          setDirectSubtitles([]);
          setVttCues([]);
          if (track === 'dub') {
            const zokoIdx = sources.findIndex((s) => s.id === 'zokoanime-mal');
            if (zokoIdx !== -1) {
              setSelectedSource(zokoIdx);
              setIsLoading(true);
              setHasError(false);
              return;
            }
          }
          setIsLoading(false);
          setHasError(true);
          setDirectError(
            `No ${track.toUpperCase()} direct streams found for episode ${effectiveEpisode}.`
          );
          return;
        }
        setHasError(false);
        setDirectError(null);
        setDirectStreams(streams);
        setDirectSubtitles(subtitles);
        setSubtitleIndex(0);
        setDirectStreamIndex(0);
        setGrabbedStreams(
          streams.map((s) => ({
            url: s.url,
            kind: s.format === 'mp4' ? 'mp4' : 'hls',
            via: `imax/${s.provider || 'stream'}`,
            pageOrigin: s.headers?.Origin || s.headers?.Referer,
            capturedHeaders: s.headers,
          }))
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setDirectStreams([]);
        setDirectSubtitles([]);
        setVttCues([]);
        if (track === 'dub') {
          const zokoIdx = sources.findIndex((s) => s.id === 'zokoanime-mal');
          if (zokoIdx !== -1) {
            setSelectedSource(zokoIdx);
            setIsLoading(true);
            setHasError(false);
            return;
          }
        }
        setIsLoading(false);
        setHasError(true);
        setDirectError(
          err instanceof Error ? err.message : 'Failed to resolve imax stream.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [
    isDirectImax,
    idsReady,
    resolverTitle,
    effectiveEnglishTitle,
    effectiveRomajiTitle,
    effectiveNativeTitle,
    effectiveSynonyms,
    item?.adult,
    includeAdultServers,
    malId,
    anilistId,
    tmdbId,
    effectiveEpisode,
    track,
    directRefreshNonce,
    sources,
  ]);

  useEffect(() => {
    if (!activeSubtitleTrack?.url) return;
    let cancelled = false;
    fetch(activeSubtitleTrack.url, {
      headers: activeSubtitleTrack.headers,
    })
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (!cancelled) {
          setVttCues(parseWebVtt(text));
        }
      })
      .catch(() => {
        if (!cancelled) setVttCues([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubtitleTrack]);

  const changeEpisode = (nextEp: number) => {
    const safe = Math.max(1, nextEp);
    if (safe === currentEpisode) return;
    setCurrentEpisode(safe);
    setHasError(false);
    setDirectError(null);
    setDirectStreams([]);
    setDirectSubtitles([]);
    setVttCues([]);
    setDirectStreamIndex(0);
    setIsLoading(true);
    setGrabbedStreams([]);
  };

  const handleSelectSubtitle = (idx: number | null) => {
    if (idx === null) {
      setCcEnabled(false);
    } else {
      setCcEnabled(true);
      setSubtitleIndex(idx);
    }
  };

  const handleAddExternalSubtitle = useCallback(
    (sub: OpenSubtitleResult) => {
      const existingIdx = directSubtitles.findIndex((s) => s.url === sub.url);
      if (existingIdx !== -1) {
        setCcEnabled(true);
        setSubtitleIndex(existingIdx);
        return;
      }
      const shortName =
        sub.fileName.length > 28 ? `${sub.fileName.slice(0, 28)}...` : sub.fileName;
      const newTrack: ImaxSubtitleTrack = {
        url: sub.url,
        language: sub.language,
        label: `OpenSubtitles • ${sub.language} (${shortName})`,
      };
      const nextIdx = directSubtitles.length;
      setDirectSubtitles((prev) => [...prev, newTrack]);
      setCcEnabled(true);
      setSubtitleIndex(nextIdx);
    },
    [directSubtitles]
  );

  const handleSelectMirror = (idx: number) => {
    if (idx < 0 || idx >= directStreams.length) return;
    setIsLoading(true);
    setDirectStreamIndex(idx);
  };

  const handleDirectReady = useCallback(() => {
    setIsLoading(false);
    setHasError(false);
    setDirectError(null);
  }, []);

  const handleDirectLoading = useCallback(() => {
    setIsLoading(true);
  }, []);

  const handleDirectStreamError = useCallback(
    (msg: string) => {
      console.warn('imax stream error:', msg);
      if (directStreamIndex + 1 < directStreams.length) {
        setDirectStreamIndex((prev) => prev + 1);
        setIsLoading(true);
      } else {
        setIsLoading(false);
        setHasError(true);
        setDirectError(msg);
      }
    },
    [directStreamIndex, directStreams.length]
  );

  return (
    <View
      style={[
        styles.container,
        !isDirectImax && { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <StatusBar hidden />

      {!isDirectImax && (
        <>
          <View style={styles.topBar}>
            <View style={styles.titleCol}>
              <Text style={styles.titleText} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.episodeText}>
                {mediaType === 'movie'
                  ? `Anime Movie • ${track.toUpperCase()}`
                  : `Episode ${effectiveEpisode} • ${track.toUpperCase()}`}
              </Text>
            </View>

            <View style={styles.controls}>
              <Pressable
                onPress={openGrabberSheet}
                hitSlop={8}
                style={[
                  styles.grabBtn,
                  grabbedStreams.length > 0 && styles.grabBtnDetected,
                ]}
                accessibilityLabel="Open video stream grabber"
              >
                <Download
                  size={14}
                  color={grabbedStreams.length > 0 ? '#FFFFFF' : '#D4D4D4'}
                />
                {grabbedStreams.length > 0 && (
                  <Text style={styles.grabCountText}>{grabbedStreams.length}</Text>
                )}
              </Pressable>

              <Pressable
                onPress={toggleRedirectBlocker}
                hitSlop={8}
                style={[
                  styles.shieldBtn,
                  redirectBlockerEnabled
                    ? styles.shieldBtnActive
                    : styles.shieldBtnPaused,
                ]}
              >
                {redirectBlockerEnabled ? (
                  <ShieldCheck size={14} color="#22C55E" />
                ) : (
                  <ShieldOff size={14} color="#A3A3A3" />
                )}
                <Text
                  style={[
                    styles.shieldText,
                    redirectBlockerEnabled
                      ? styles.shieldTextActive
                      : styles.shieldTextPaused,
                  ]}
                >
                  {redirectBlockerEnabled
                    ? blockedCount > 0
                      ? `Blocked ${blockedCount}`
                      : 'Shield ON'
                    : 'Shield OFF'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => webViewRef.current?.reload()}
                hitSlop={10}
                style={styles.iconBtn}
              >
                <RefreshCw size={20} color="#FFFFFF" />
              </Pressable>
              <Pressable onPress={onClose} hitSlop={10} style={styles.iconBtn}>
                <X size={24} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          <View style={styles.sourceStrip}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.sourceList}
            >
              <View style={styles.trackToggle}>
                {(['sub', 'dub'] as AnimeAudioTrack[]).map((option) => {
                  const isSelected = track === option;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => selectTrack(option)}
                      style={[styles.trackBtn, isSelected && styles.trackBtnActive]}
                    >
                      <Text
                        style={[styles.trackText, isSelected && styles.trackTextActive]}
                      >
                        {option.toUpperCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {sources.map((source, index) => {
                const active = activeSourceIndex === index;
                return (
                  <Pressable
                    key={source.id}
                    style={[styles.sourceButton, active && styles.activeButton]}
                    onPress={() => selectSource(index)}
                  >
                    <Text
                      style={[styles.buttonText, active && styles.activeButtonText]}
                    >
                      {source.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </>
      )}

      <View style={styles.playerContainer}>
        {isDirectImax ? (
          activeDirectStream && progressHydrated ? (
            <NetflixNativePlayer
              key={`${activeDirectStream.url}-${directRefreshNonce}`}
              stream={activeDirectStream}
              title={title}
              subtitleLine={
                mediaType === 'movie'
                  ? `Anime Movie • ${track.toUpperCase()}`
                  : `Episode ${effectiveEpisode} • ${track.toUpperCase()}`
              }
              isSeries={mediaType === 'tv'}
              currentEpisode={effectiveEpisode}
              audioOptions={ANIME_AUDIO_OPTIONS}
              activeAudioId={track}
              subtitles={directSubtitles}
              subtitleIndex={subtitleIndex}
              ccEnabled={ccEnabled}
              cues={vttCues}
              playbackSpeed={playbackSpeed}
              contentFit={contentFitOption.value}
              fitLabel={contentFitOption.label}
              streams={directStreams}
              providerStatuses={providerStatuses}
              mirrorIndex={directStreamIndex}
              sources={sources}
              activeSourceIndex={activeSourceIndex}
              grabbedCount={grabbedStreams.length}
              initialPositionSec={initialResumeSec}
              onSaveProgress={handleSaveProgress}
              openSubtitlesContext={{
                title: resolverTitle || title,
                mediaType,
                malId,
                anilistId,
                tmdbId: tmdbId ?? (!item?.anilist_id ? contentId : undefined),
                season,
                episode: effectiveEpisode,
              }}
              verificationContext={{
                displayTitle: resolverTitle || title,
                englishTitle: effectiveEnglishTitle,
                romajiTitle: effectiveRomajiTitle,
                nativeTitle: effectiveNativeTitle,
                synonyms: effectiveSynonyms,
                mediaType,
                season,
                episode: effectiveEpisode,
                anilistId,
                malId,
                tmdbId: tmdbId ?? (!item?.anilist_id ? contentId : undefined),
                expectedDurationMin,
              } satisfies PlaybackVerificationContext}
              onClose={onClose}
              onOpenGrabber={openGrabberSheet}
              onSelectAudio={(id) => selectTrack(id === 'dub' ? 'dub' : 'sub')}
              onSelectSubtitle={handleSelectSubtitle}
              onAddExternalSubtitle={handleAddExternalSubtitle}
              onSelectSpeed={setPlaybackSpeed}
              onCycleFit={() => setFitIndex((prev) => (prev + 1) % NETFLIX_FIT_OPTIONS.length)}
              onSelectMirror={handleSelectMirror}
              onSelectSource={selectSource}
              onChangeEpisode={changeEpisode}
              onReady={handleDirectReady}
              onLoading={handleDirectLoading}
              onStreamError={handleDirectStreamError}
            />
          ) : (
            <View style={styles.webview} />
          )
        ) : (
          <WebView
            key={grabberSessionId}
            nativeID={grabberNativeId}
            ref={webViewRef}
            source={{ uri: isWebViewReady ? playerUrl : 'about:blank' }}
            originWhitelist={['*']}
            domStorageEnabled
            javaScriptEnabled
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            androidLayerType="hardware"
            setSupportMultipleWindows
            javaScriptCanOpenWindowsAutomatically={false}
            injectedJavaScriptBeforeContentLoaded={beforeLoadScript}
            injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
            injectedJavaScript={REDIRECT_BLOCKER_POST_LOAD_SCRIPT}
            injectedJavaScriptForMainFrameOnly={false}
            onOpenWindow={handleOpenWindow}
            onMessage={handleWebViewMessage}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadStart={(e) => {
              const nav = e.nativeEvent;
              if (nav.url === 'about:blank') return;
              if (
                redirectBlockerEnabledRef.current &&
                !isAllowedNavigationUrl(nav.url, playerUrl)
              ) {
                restoreIfHijacked(nav.url, nav.canGoBack);
                return;
              }
              setIsLoading(true);
            }}
            onLoadEnd={(e) => {
              if (e.nativeEvent.url === 'about:blank') return;
              setIsLoading(false);
              webViewRef.current?.injectJavaScript(
                `window.__IMAX_BLOCK_REDIRECTS__ = ${redirectBlockerEnabledRef.current}; true;`
              );
            }}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onError={(e) => {
              handleWebViewError(e.nativeEvent.description);
            }}
            renderError={(_, errorCode, errorDesc) => (
              <View style={styles.errorOverlay}>
                <Text style={styles.errorTitle}>Server timed out ({errorCode})</Text>
                <Text style={styles.errorSubtitle}>{errorDesc}</Text>
                <Pressable style={styles.retryButton} onPress={switchToNextSource}>
                  <Text style={styles.retryButtonText}>Try Next Server</Text>
                </Pressable>
              </View>
            )}
            style={styles.webview}
          />
        )}

        {blockedToast && !isDirectImax && (
          <View pointerEvents="none" style={styles.blockedToastWrap}>
            <View style={styles.blockedToast}>
              <ShieldAlert size={14} color="#22C55E" />
              <Text style={styles.blockedToastText} numberOfLines={1}>
                Blocked redirect ({blockedToast.label})
              </Text>
            </View>
          </View>
        )}

        {hasError && (
          <View style={styles.errorOverlay}>
            <Text style={styles.errorTitle}>Server unavailable</Text>
            <Text style={styles.errorSubtitle}>
              {directError ||
                `${activeSource?.name ?? 'Anime server'} timed out or could not be reached.`}
            </Text>
            <View style={styles.errorActionRow}>
              {isDirectImax && (
                <Pressable
                  style={[styles.retryButton, styles.retrySecondary]}
                  onPress={() => {
                    setIsLoading(true);
                    setHasError(false);
                    setDirectRefreshNonce((n) => n + 1);
                  }}
                >
                  <Text style={styles.retryButtonText}>Retry imax</Text>
                </Pressable>
              )}
              <Pressable style={styles.retryButton} onPress={switchToNextSource}>
                <Text style={styles.retryButtonText}>Try Next Server</Text>
              </Pressable>
            </View>
          </View>
        )}

        {isLoading && (
          <View pointerEvents="box-none" style={styles.loaderOverlay}>
            <ActivityIndicator size="large" color="#84CC16" />
            {isDirectImax && (
              <Pressable onPress={onClose} style={styles.loaderBackBtn}>
                <ArrowLeft size={22} color="#FFFFFF" />
              </Pressable>
            )}
          </View>
        )}

        <StreamGrabberSheet
          key={playerUrl}
          visible={grabberVisible}
          onClose={() => setGrabberVisible(false)}
          onRescanPlayer={() =>
            webViewRef.current?.injectJavaScript(TRIGGER_GRABBER_RESCAN_SCRIPT)
          }
          playerUrl={playerUrl}
          serverName={
            activeSource ? `${activeSource.name} (${track.toUpperCase()})` : 'Anime'
          }
          mediaType={
            activeSource?.isAnimeNative ? mediaType : (effectiveTmdbMediaType ?? mediaType)
          }
          contentId={
            activeSource?.isAnimeNative
              ? (anilistId ?? contentId)
              : effectiveTmdbId && effectiveTmdbId > 0
                ? effectiveTmdbId
                : contentId
          }
          season={season}
          episode={effectiveEpisode}
          title={title}
          item={resolvedItem}
          streams={grabbedStreams}
          iframes={detectedIframes}
          onStreamCaptured={captureStream}
          onIframeCaptured={captureIframe}
        />
      </View>
    </View>
  );
}

export default function AnimeVideoPlayerModal({
  visible,
  onClose,
  mediaType,
  contentId,
  season = 1,
  episode = 1,
  title = 'Now Playing',
  item,
  tmdbId,
  tmdbMediaType,
  expectedDurationMin,
}: AnimeVideoPlayerModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      supportedOrientations={[
        'portrait',
        'landscape',
        'landscape-left',
        'landscape-right',
      ]}
      statusBarTranslucent
      navigationBarTranslucent
      backdropColor="#000000"
      onRequestClose={onClose}
    >
      {visible && (
        <AnimeVideoPlayerSession
          key={`anime-${mediaType}-${item?.anilist_id ?? contentId}-${season}-${episode}`}
          onClose={onClose}
          mediaType={mediaType}
          contentId={contentId}
          season={season}
          episode={episode}
          title={title}
          item={item}
          tmdbId={tmdbId}
          tmdbMediaType={tmdbMediaType}
          expectedDurationMin={expectedDurationMin}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#0D0D0D',
  },
  titleCol: {
    flex: 1,
    marginRight: 10,
  },
  titleText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  episodeText: {
    color: '#A3A3A3',
    fontSize: 12,
    marginTop: 2,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  grabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#202020',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3A3A3A',
  },
  grabBtnDetected: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
  grabCountText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  shieldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  shieldBtnActive: {
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderColor: 'rgba(34, 197, 94, 0.45)',
  },
  shieldBtnPaused: {
    backgroundColor: '#222222',
    borderColor: '#404040',
  },
  shieldText: {
    fontSize: 11,
    fontWeight: '700',
  },
  shieldTextActive: {
    color: '#4ADE80',
  },
  shieldTextPaused: {
    color: '#A3A3A3',
  },
  iconBtn: {
    padding: 4,
  },
  sourceStrip: {
    backgroundColor: '#0D0D0D',
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#242424',
  },
  sourceList: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  trackToggle: {
    flexDirection: 'row',
    backgroundColor: '#1B1B1B',
    borderRadius: 16,
    padding: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
  },
  trackBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
  },
  trackBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  trackText: {
    color: '#A3A3A3',
    fontSize: 11,
    fontWeight: '700',
  },
  trackTextActive: {
    color: '#000000',
  },
  sourceButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#222222',
  },
  activeButton: {
    backgroundColor: '#65A30D',
  },
  buttonText: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
  },
  activeButtonText: {
    color: '#FFFFFF',
  },
  playerContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  webview: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  blockedToastWrap: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 20,
  },
  blockedToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(18, 18, 18, 0.9)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(34, 197, 94, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    maxWidth: '90%',
  },
  blockedToastText: {
    color: '#E5E5E5',
    fontSize: 12,
    fontWeight: '600',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  loaderBackBtn: {
    position: 'absolute',
    top: 18,
    left: 20,
    padding: 8,
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
    paddingHorizontal: 24,
    gap: 10,
  },
  errorActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  errorSubtitle: {
    color: '#A3A3A3',
    fontSize: 13,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 8,
    backgroundColor: '#65A30D',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  retrySecondary: {
    backgroundColor: '#2A2A2A',
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
