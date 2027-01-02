import type {
  ImaxDirectStream,
  ImaxProviderStatus,
  ImaxSubtitleTrack,
} from '@/api/anilist';
import {
  OpenSubtitleResult,
  OpenSubtitlesSearchParams,
  searchOpenSubtitles,
} from '@/api/openSubtitles';
import type { ResolvedAnimeSource } from '@/constants/videoSources';
import {
  evaluateStreamVerification,
  PlaybackVerificationContext,
} from '@/utils/streamVerification';
import {
  DEFAULT_SUBTITLE_APPEARANCE,
  loadSubtitleAppearance,
  saveSubtitleAppearance,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_POSITION_OPTIONS,
  SUBTITLE_SIZE_MAX,
  SUBTITLE_SIZE_MIN,
  SUBTITLE_SIZE_STEP,
  SubtitleAppearance,
} from '@/utils/subtitlePreferences';
import { findActiveCueText, VttCue } from '@/utils/vttParser';
import { requireOptionalNativeModule } from 'expo';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import {
  useVideoPlayer,
  VideoView,
  type AudioTrack,
  type VideoTrack,
} from 'expo-video';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Download,
  FastForward,
  Gauge,
  Globe,
  Layers,
  Lock,
  Maximize2,
  Minus,
  Monitor,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Sun,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';
import { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type BrightnessModule = typeof import('expo-brightness');
let cachedBrightnessModule: BrightnessModule | null | undefined;

function getBrightnessModule(): BrightnessModule | null {
  if (cachedBrightnessModule !== undefined) return cachedBrightnessModule;
  try {
    if (!requireOptionalNativeModule('ExpoBrightness')) {
      cachedBrightnessModule = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedBrightnessModule = require('expo-brightness') as BrightnessModule;
  } catch {
    cachedBrightnessModule = null;
  }
  return cachedBrightnessModule;
}

export type VideoFitMode = 'contain' | 'cover' | 'fill';
export const NETFLIX_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const NETFLIX_FIT_OPTIONS: { value: VideoFitMode; label: string }[] = [
  { value: 'contain', label: 'Fit' },
  { value: 'cover', label: 'Zoom' },
  { value: 'fill', label: 'Fill' },
];

type ActiveSheet =
  | 'none'
  | 'audioSubs'
  | 'subCustomize'
  | 'openSubtitles'
  | 'speed'
  | 'quality'
  | 'episodes'
  | 'servers'
  | 'verification';

function formatVideoTrackLabel(track: VideoTrack | null | undefined): string | null {
  if (!track?.size?.height || track.size.height <= 0) return null;
  return `${track.size.height}p`;
}

function formatBitrateMbps(track: VideoTrack | null | undefined): string | null {
  const bps = track?.averageBitrate ?? track?.peakBitrate ?? track?.bitrate;
  if (!bps || !Number.isFinite(bps) || bps <= 0) return null;
  return `${(bps / 1_000_000).toFixed(1)} Mbps`;
}

interface ParsedPlaylistQualities {
  labels: string[];
  isSingleVariant: boolean;
}

function estimateQualityFromBandwidth(bps: number): { heightKey: number; label: string } | null {
  if (!Number.isFinite(bps) || bps <= 0) return null;
  if (bps >= 3_500_000) return { heightKey: 1080, label: '~1080p' };
  if (bps >= 1_500_000) return { heightKey: 720, label: '~720p' };
  if (bps >= 700_000) return { heightKey: 480, label: '~480p' };
  return { heightKey: 360, label: '~360p' };
}

function parseHlsPlaylistQualities(m3u8Text: string): ParsedPlaylistQualities {
  const byHeight = new Map<number, string>();
  const lines = m3u8Text.split(/\r?\n/);
  let hasStreamInf = false;

  for (const line of lines) {
    if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
    hasStreamInf = true;
    const resMatch = /RESOLUTION=\d+x(\d+)/i.exec(line);
    if (resMatch) {
      const h = Number(resMatch[1]);
      if (Number.isFinite(h) && h > 0) {
        byHeight.set(h, `${h}p`);
        continue;
      }
    }
    const bwMatch = /(?:AVERAGE-BANDWIDTH|BANDWIDTH)=(\d+)/i.exec(line);
    if (bwMatch) {
      const est = estimateQualityFromBandwidth(Number(bwMatch[1]));
      if (est && !byHeight.has(est.heightKey)) {
        byHeight.set(est.heightKey, est.label);
      }
    }
  }

  const labels = Array.from(byHeight.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([, label]) => label);

  return {
    labels,
    isSingleVariant: !hasStreamInf || labels.length <= 1,
  };
}

function extractVideoTrackLabels(
  tracks: VideoTrack[],
  active: VideoTrack | null
): string[] {
  const heights = new Set<number>();
  for (const t of tracks) {
    if (typeof t.size?.height === 'number' && t.size.height > 0) {
      heights.add(t.size.height);
    }
  }
  if (typeof active?.size?.height === 'number' && active.size.height > 0) {
    heights.add(active.size.height);
  }
  return Array.from(heights)
    .sort((a, b) => b - a)
    .map((h) => `${h}p`);
}

function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0:00';
  const s = Math.floor(totalSeconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface NetflixAudioOption {
  id: string;
  label: string;
}

export interface NetflixNativePlayerProps {
  stream: ImaxDirectStream;
  title: string;
  subtitleLine: string;
  isSeries: boolean;
  currentEpisode: number;
  audioOptions: NetflixAudioOption[];
  activeAudioId: string;
  subtitles: ImaxSubtitleTrack[];
  subtitleIndex: number;
  ccEnabled: boolean;
  cues: VttCue[];
  playbackSpeed: number;
  contentFit: VideoFitMode;
  fitLabel: string;
  streams: ImaxDirectStream[];
  providerStatuses?: ImaxProviderStatus[];
  mirrorIndex: number;
  sources: ResolvedAnimeSource[];
  activeSourceIndex: number;
  grabbedCount: number;
  openSubtitlesContext?: OpenSubtitlesSearchParams;
  verificationContext?: PlaybackVerificationContext;
  initialPositionSec?: number;
  onSaveProgress?: (
    positionSec: number,
    durationSec: number,
    options?: { flush?: boolean; completed?: boolean; forceReset?: boolean }
  ) => void;
  onClose: () => void;
  onOpenGrabber: () => void;
  onSelectAudio: (id: string) => void;
  onSelectSubtitle: (idx: number | null) => void;
  onAddExternalSubtitle?: (sub: OpenSubtitleResult) => void;
  onSelectSpeed: (spd: number) => void;
  onCycleFit: () => void;
  onSelectMirror: (idx: number) => void;
  onSelectSource: (idx: number) => void;
  onChangeEpisode: (ep: number) => void;
  onReady: () => void;
  onLoading: () => void;
  onStreamError: (msg: string) => void;
}

export default function NetflixNativePlayer({
  stream,
  title,
  subtitleLine,
  isSeries,
  currentEpisode,
  audioOptions,
  activeAudioId,
  subtitles,
  subtitleIndex,
  ccEnabled,
  cues,
  playbackSpeed,
  contentFit,
  fitLabel,
  streams,
  providerStatuses = [],
  mirrorIndex,
  sources,
  activeSourceIndex,
  grabbedCount,
  openSubtitlesContext,
  verificationContext,
  initialPositionSec = 0,
  onSaveProgress,
  onClose,
  onOpenGrabber,
  onSelectAudio,
  onSelectSubtitle,
  onAddExternalSubtitle,
  onSelectSpeed,
  onCycleFit,
  onSelectMirror,
  onSelectSource,
  onChangeEpisode,
  onReady,
  onLoading,
  onStreamError,
}: NetflixNativePlayerProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const maxVerifyScrollHeight = Math.max(160, Math.round(windowHeight * 0.72));
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockNoticeVisible, setUnlockNoticeVisible] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [isPlaying, setIsPlaying] = useState(true);
  const [bufferingState, setBufferingState] = useState<{ url: string; buffering: boolean }>({
    url: '',
    buffering: true,
  });
  const [slowServerUrl, setSlowServerUrl] = useState<string | null>(null);
  const autoSwitchedUrlsRef = useRef<Set<string>>(new Set());
  const isBuffering =
    bufferingState.url === stream.url ? bufferingState.buffering : true;
  const slowServerPromptVisible =
    slowServerUrl === stream.url && isBuffering;
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [scrubFraction, setScrubFraction] = useState<number | null>(null);
  const [seekFlash, setSeekFlash] = useState<{
    side: 'left' | 'right';
    label: string;
    nonce: number;
  } | null>(null);
  const [resumedBanner, setResumedBanner] = useState<string | null>(null);
  const [isHolding2x, setIsHolding2x] = useState(false);
  const [subPrefs, setSubPrefs] = useState<SubtitleAppearance>(
    DEFAULT_SUBTITLE_APPEARANCE
  );
  const [subDelaySec, setSubDelaySec] = useState(0);
  const [osQuery, setOsQuery] = useState(
    () => openSubtitlesContext?.title || title || ''
  );
  const [osResults, setOsResults] = useState<OpenSubtitleResult[]>([]);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState<string | null>(null);
  const [osLangFilter, setOsLangFilter] = useState<string>('All');
  const [maxQualityHeight, setMaxQualityHeight] = useState<number | null>(null);
  const [videoTrackState, setVideoTrackState] = useState<{
    streamUrl: string;
    tracks: VideoTrack[];
    active: VideoTrack | null;
  }>({ streamUrl: stream.url, tracks: [], active: null });
  const [audioTrackState, setAudioTrackState] = useState<{
    streamUrl: string;
    tracks: AudioTrack[];
    active: AudioTrack | null;
  }>({ streamUrl: stream.url, tracks: [], active: null });
  const didAutoSelectHindiRef = useRef(false);
  const streamProviderRef = useRef(stream.provider);
  const [qualitySheetTab, setQualitySheetTab] = useState<'current' | 'servers'>('current');
  const [serverQualitiesByUrl, setServerQualitiesByUrl] = useState<
    Record<string, ParsedPlaylistQualities | null>
  >({});
  const [playedQualitiesByUrl, setPlayedQualitiesByUrl] = useState<
    Record<string, string[]>
  >({});

  const availableVideoTracks = useMemo(
    () => (videoTrackState.streamUrl === stream.url ? videoTrackState.tracks : []),
    [videoTrackState, stream.url]
  );
  const activeVideoTrack =
    videoTrackState.streamUrl === stream.url ? videoTrackState.active : null;

  const availableAudioTracks = useMemo(
    () => (audioTrackState.streamUrl === stream.url ? audioTrackState.tracks : []),
    [audioTrackState, stream.url]
  );
  const activeAudioTrack =
    audioTrackState.streamUrl === stream.url ? audioTrackState.active : null;

  const effectiveAudioOptions = useMemo(() => {
    if (availableAudioTracks.length > 0) {
      return availableAudioTracks.map((track, idx) => ({
        id: track.id || `${track.language || 'und'}-${idx}`,
        label:
          track.label?.trim() ||
          track.language?.toUpperCase() ||
          `Audio ${idx + 1}`,
        track,
      }));
    }
    return audioOptions.map((opt) => ({ ...opt, track: null as AudioTrack | null }));
  }, [availableAudioTracks, audioOptions]);

  const effectiveActiveAudioId = useMemo(() => {
    if (availableAudioTracks.length > 0) {
      if (activeAudioTrack) {
        const matchIdx = availableAudioTracks.findIndex(
          (t) =>
            (t.id && activeAudioTrack.id && t.id === activeAudioTrack.id) ||
            (t.language === activeAudioTrack.language && t.label === activeAudioTrack.label)
        );
        if (matchIdx !== -1) {
          const matched = availableAudioTracks[matchIdx];
          return matched.id || `${matched.language || 'und'}-${matchIdx}`;
        }
      }
      const first = availableAudioTracks[0];
      return first.id || `${first.language || 'und'}-0`;
    }
    return activeAudioId;
  }, [availableAudioTracks, activeAudioTrack, activeAudioId]);

  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({
    time: 0,
    side: 'left',
  });
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasPlayingBeforeScrubRef = useRef(true);
  const osRequestSeqRef = useRef(0);
  const resumeAtSecRef = useRef(initialPositionSec > 5 ? initialPositionSec : 0);
  const hasBecomeReadyRef = useRef(false);
  const didInitialSeekRef = useRef(initialPositionSec <= 5);
  const suppressEarlySaveUntilRef = useRef(0);
  const latestPosRef = useRef({ currentTime: 0, duration: 0 });
  const lastSaveTickRef = useRef(0);
  const onSaveProgressRef = useRef(onSaveProgress);
  const isHolding2xRef = useRef(false);
  const playbackSpeedRef = useRef(playbackSpeed);
  const seekTrackRef = useRef<ComponentRef<typeof View>>(null);
  const seekMetricsRef = useRef<{ pageX: number; width: number }>({
    pageX: 0,
    width: 1,
  });
  const scrubFractionRef = useRef<number | null>(null);
  const seekGuardRef = useRef<{ targetSec: number; until: number } | null>(null);
  const { width: screenWidth } = useWindowDimensions();
  const streamUrlRef = useRef(stream.url);
  const brightnessRef = useRef(0.75);
  const didAdjustBrightnessRef = useRef(false);
  const volumeRef = useRef(1);
  const swipeHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const activeSwipeRef = useRef<{
    kind: 'brightness' | 'volume';
    startValue: number;
    startY: number;
  } | null>(null);
  const [swipeHud, setSwipeHud] = useState<{
    kind: 'brightness' | 'volume';
    value: number;
  } | null>(null);

  useEffect(() => {
    streamUrlRef.current = stream.url;
    streamProviderRef.current = stream.provider;
    didAutoSelectHindiRef.current = false;
  }, [stream.url, stream.provider]);

  useEffect(() => {
    let mounted = true;
    const syncBrightness = () => {
      const brightness = getBrightnessModule();
      if (!brightness) return;
      brightness
        .getBrightnessAsync()
        .then((val) => {
          if (mounted && typeof val === 'number' && Number.isFinite(val)) {
            brightnessRef.current = Math.max(0.05, Math.min(1, val));
          }
        })
        .catch(() => {});
    };
    syncBrightness();
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncBrightness();
    });
    return () => {
      mounted = false;
      appSub.remove();
      if (swipeHudTimerRef.current) clearTimeout(swipeHudTimerRef.current);
      if (didAdjustBrightnessRef.current) {
        getBrightnessModule()?.restoreSystemBrightnessAsync().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    onSaveProgressRef.current = onSaveProgress;
  }, [onSaveProgress]);

  const effectiveVerificationContext = useMemo<PlaybackVerificationContext>(
    () =>
      verificationContext ?? {
        displayTitle: title,
        mediaType: isSeries ? 'tv' : 'movie',
        episode: isSeries ? currentEpisode : undefined,
        tmdbId: openSubtitlesContext?.tmdbId,
        anilistId: openSubtitlesContext?.anilistId,
        malId: openSubtitlesContext?.malId,
        imdbId: openSubtitlesContext?.imdbId,
        season: openSubtitlesContext?.season,
      },
    [
      verificationContext,
      title,
      isSeries,
      currentEpisode,
      openSubtitlesContext?.tmdbId,
      openSubtitlesContext?.anilistId,
      openSubtitlesContext?.malId,
      openSubtitlesContext?.imdbId,
      openSubtitlesContext?.season,
    ]
  );

  const activeVerification = useMemo(
    () =>
      evaluateStreamVerification(
        stream.verification,
        effectiveVerificationContext,
        duration
      ),
    [stream.verification, effectiveVerificationContext, duration]
  );

  const mirrorEvaluations = useMemo(
    () =>
      streams.map((s, idx) => ({
        idx,
        stream: s,
        evaluation: evaluateStreamVerification(
          s.verification,
          effectiveVerificationContext,
          idx === mirrorIndex ? duration : 0
        ),
      })),
    [streams, effectiveVerificationContext, mirrorIndex, duration]
  );

  const activeSubtitle =
    !ccEnabled || cues.length === 0
      ? ''
      : findActiveCueText(cues, currentTime - subDelaySec);

  useEffect(() => {
    let cancelled = false;
    loadSubtitleAppearance().then((loaded) => {
      if (!cancelled) setSubPrefs(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSubPrefs = (patch: Partial<SubtitleAppearance>) => {
    setSubPrefs((prev) => {
      const next = { ...prev, ...patch };
      void saveSubtitleAppearance(next);
      return next;
    });
  };

  const adjustSubDelay = (delta: number) => {
    setSubDelaySec((prev) => Number(Math.max(-30, Math.min(30, prev + delta)).toFixed(1)));
  };

  const runOpenSubtitlesSearch = (overrideQuery?: string) => {
    const reqId = ++osRequestSeqRef.current;
    setOsLoading(true);
    setOsError(null);
    const trimmedOverride = typeof overrideQuery === 'string' ? overrideQuery.trim() : '';

    searchOpenSubtitles({
      mediaType: openSubtitlesContext?.mediaType || (isSeries ? 'tv' : 'movie'),
      title: openSubtitlesContext?.title || title,
      tmdbId: openSubtitlesContext?.tmdbId,
      imdbId: openSubtitlesContext?.imdbId,
      anilistId: openSubtitlesContext?.anilistId,
      malId: openSubtitlesContext?.malId,
      season: openSubtitlesContext?.season,
      episode: openSubtitlesContext?.episode ?? currentEpisode,
      query: trimmedOverride || undefined,
    })
      .then((list) => {
        if (osRequestSeqRef.current !== reqId) return;
        setOsResults(list);
        setOsLoading(false);
        if (list.length === 0) {
          setOsError('No OpenSubtitles results found. Try editing the search query above.');
        }
      })
      .catch(() => {
        if (osRequestSeqRef.current !== reqId) return;
        setOsLoading(false);
        setOsError('Could not reach OpenSubtitles right now.');
      });
  };

  const openOpenSubtitlesSheet = () => {
    const defaultQ = (openSubtitlesContext?.title || title || '').trim();
    setOsQuery(defaultQ);
    setOsLangFilter('All');
    setActiveSheet('openSubtitles');
    if (osResults.length === 0) {
      runOpenSubtitlesSearch();
    }
  };

  const osLanguages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of osResults) {
      counts.set(r.language, (counts.get(r.language) || 0) + 1);
    }
    return ['All', ...Array.from(counts.keys())];
  }, [osResults]);

  const filteredOsResults = useMemo(() => {
    if (osLangFilter === 'All') return osResults;
    return osResults.filter((r) => r.language === osLangFilter);
  }, [osResults, osLangFilter]);

  const playerContentType: 'dash' | 'hls' | 'progressive' | 'auto' =
    stream.format === 'dash'
      ? 'dash'
      : stream.format === 'hls'
        ? 'hls'
        : stream.format === 'mp4'
          ? 'progressive'
          : 'auto';

  const videoSource = useMemo(
    () => ({
      uri: stream.url,
      headers: stream.headers,
      contentType: playerContentType,
    }),
    [stream.url, stream.headers, playerContentType]
  );

  const player = useVideoPlayer(
    videoSource,
    (instance) => {
      instance.loop = false;
      instance.timeUpdateEventInterval = 0.25;
      instance.playbackRate = playbackSpeed;
      instance.bufferOptions = {
        minBufferForPlayback: 1,
        preferredForwardBufferDuration: 35,
        prioritizeTimeOverSizeThreshold: true,
      };
      if (resumeAtSecRef.current > 5) {
        suppressEarlySaveUntilRef.current = Date.now() + 1800;
        instance.currentTime = resumeAtSecRef.current;
      }
      instance.play();
    }
  );

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
    Reflect.set(player, 'playbackRate', isHolding2x ? 2 : playbackSpeed);
  }, [player, playbackSpeed, isHolding2x]);

  useEffect(() => {
    if (maxQualityHeight === null) {
      Reflect.set(player, 'maxResolution', null);
      return;
    }
    const matchingTrack = availableVideoTracks.find(
      (t) => t.size?.height === maxQualityHeight && t.size?.width > 0
    );
    const width = matchingTrack?.size?.width
      ? matchingTrack.size.width
      : Math.round((maxQualityHeight * 16) / 9);
    Reflect.set(player, 'maxResolution', { width, height: maxQualityHeight });
  }, [player, maxQualityHeight, availableVideoTracks]);

  const qualityChoices = useMemo(() => {
    const byHeight = new Map<number, VideoTrack>();
    for (const track of availableVideoTracks) {
      const h = track.size?.height;
      if (typeof h === 'number' && h > 0 && !byHeight.has(h)) {
        byHeight.set(h, track);
      }
    }
    const detectedHeights = Array.from(byHeight.keys()).sort((a, b) => b - a);
    if (detectedHeights.length <= 1) {
      return [];
    }

    return detectedHeights.map((height) => {
      const track = byHeight.get(height) ?? null;
      return {
        height,
        label: `${height}p`,
        bitrate: formatBitrateMbps(track),
      };
    });
  }, [availableVideoTracks]);

  const singleStreamQualityLabel = useMemo(() => {
    const fromActive = formatVideoTrackLabel(activeVideoTrack);
    if (fromActive) return fromActive;
    const fromTracks = formatVideoTrackLabel(availableVideoTracks[0]);
    if (fromTracks) return fromTracks;
    const reported = stream.quality?.trim();
    return reported ? reported : null;
  }, [activeVideoTrack, availableVideoTracks, stream.quality]);

  const activeQualityLabel = useMemo(() => {
    if (qualityChoices.length > 0 && maxQualityHeight !== null) {
      return `${maxQualityHeight}p`;
    }
    return singleStreamQualityLabel ? `Auto (${singleStreamQualityLabel})` : 'Auto';
  }, [qualityChoices.length, maxQualityHeight, singleStreamQualityLabel]);

  useEffect(() => {
    if (activeSheet !== 'quality' || qualitySheetTab !== 'servers') return;

    const pending = streams.filter(
      (s) => !(s.url in serverQualitiesByUrl)
    );
    if (pending.length === 0) return;

    let cancelled = false;
    const controller = new AbortController();

    Promise.all(
      pending.map(async (s) => {
        const played = playedQualitiesByUrl[s.url];
        if (played && played.length > 0) {
          return [
            s.url,
            { labels: played, isSingleVariant: played.length <= 1 } satisfies ParsedPlaylistQualities,
          ] as const;
        }

        const isHls =
          (s.format || '').toLowerCase() === 'hls' ||
          s.url.toLowerCase().includes('.m3u8');
        if (!isHls || s.probeOk === false) {
          return [
            s.url,
            { labels: [], isSingleVariant: true } satisfies ParsedPlaylistQualities,
          ] as const;
        }

        const timeoutId = setTimeout(() => controller.abort(), 4000);
        try {
          const res = await fetch(s.url, {
            headers: s.headers,
            signal: controller.signal,
          });
          if (!res.ok) return [s.url, null] as const;
          const text = await res.text();
          return [s.url, parseHlsPlaylistQualities(text)] as const;
        } catch {
          return [s.url, null] as const;
        } finally {
          clearTimeout(timeoutId);
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setServerQualitiesByUrl((prev) => {
        const next = { ...prev };
        for (const [url, parsed] of entries) {
          next[url] = parsed;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    activeSheet,
    qualitySheetTab,
    streams,
    playedQualitiesByUrl,
    serverQualitiesByUrl,
  ]);

  useEffect(() => {
    if (isLocked && isHolding2xRef.current) {
      isHolding2xRef.current = false;
      setIsHolding2x(false);
    }
  }, [isLocked]);

  useEffect(() => {
    if (
      !controlsVisible ||
      !isPlaying ||
      activeSheet !== 'none' ||
      scrubFraction !== null
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setControlsVisible(false);
    }, 3800);
    return () => clearTimeout(timer);
  }, [controlsVisible, isPlaying, activeSheet, scrubFraction]);

  useEffect(() => {
    if (!unlockNoticeVisible) return;
    const timer = setTimeout(() => {
      setUnlockNoticeVisible(false);
    }, 2600);
    return () => clearTimeout(timer);
  }, [unlockNoticeVisible]);

  useEffect(() => {
    if (!seekFlash) return;
    const timer = setTimeout(() => {
      setSeekFlash(null);
    }, 650);
    return () => clearTimeout(timer);
  }, [seekFlash]);

  useEffect(() => {
    if (!isBuffering) return;
    const total = streams.length;
    if (total <= 1) return;
    const warnTimer = setTimeout(() => {
      setSlowServerUrl(stream.url);
    }, 7000);
    const autoSwitchTimer = setTimeout(() => {
      if (!autoSwitchedUrlsRef.current.has(stream.url)) {
        autoSwitchedUrlsRef.current.add(stream.url);
        const nextIdx = (mirrorIndex + 1) % total;
        setSlowServerUrl(null);
        onSelectMirror(nextIdx);
      }
    }, 11000);
    return () => {
      clearTimeout(warnTimer);
      clearTimeout(autoSwitchTimer);
    };
  }, [isBuffering, stream.url, streams.length, mirrorIndex, onSelectMirror]);

  useEffect(() => {
    if (!resumedBanner) return;
    const timer = setTimeout(() => {
      setResumedBanner(null);
    }, 2600);
    return () => clearTimeout(timer);
  }, [resumedBanner]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const canPersist = (pos: number) =>
      hasBecomeReadyRef.current &&
      didInitialSeekRef.current &&
      !(Date.now() < suppressEarlySaveUntilRef.current && pos < 5);

    const statusSub = player.addListener('statusChange', (payload) => {
      if (payload.status === 'readyToPlay') {
        const dur =
          typeof player.duration === 'number' && player.duration > 0 ? player.duration : 0;
        if (dur > 0) {
          setDuration(dur);
          latestPosRef.current.duration = dur;
        }
        hasBecomeReadyRef.current = true;
        const readyTracks = Array.isArray(player.availableVideoTracks)
          ? player.availableVideoTracks
          : [];
        const readyActive = player.videoTrack ?? null;
        setVideoTrackState({
          streamUrl: streamUrlRef.current,
          tracks: readyTracks,
          active: readyActive,
        });
        const readyAudioTracks = Array.isArray(player.availableAudioTracks)
          ? player.availableAudioTracks
          : [];
        let readyActiveAudio = player.audioTrack ?? null;
        if (
          (streamProviderRef.current === 'AnimeSalt' ||
            streamProviderRef.current === 'ToonStream') &&
          !didAutoSelectHindiRef.current &&
          readyAudioTracks.length > 1
        ) {
          const hindiTrack = readyAudioTracks.find(
            (t) => /^(hi|hin)$/i.test(t.language || '') || /hindi/i.test(t.label || '')
          );
          if (hindiTrack) {
            didAutoSelectHindiRef.current = true;
            Reflect.set(player, 'audioTrack', hindiTrack);
            readyActiveAudio = hindiTrack;
          }
        }
        setAudioTrackState({
          streamUrl: streamUrlRef.current,
          tracks: readyAudioTracks,
          active: readyActiveAudio,
        });
        const readyLabels = extractVideoTrackLabels(readyTracks, readyActive);
        if (readyLabels.length > 0) {
          const urlKey = streamUrlRef.current;
          setPlayedQualitiesByUrl((prev) => {
            const existing = prev[urlKey];
            if (existing && existing.join(',') === readyLabels.join(',')) return prev;
            return { ...prev, [urlKey]: readyLabels };
          });
        }

        const targetResume = resumeAtSecRef.current;
        if (!didInitialSeekRef.current && targetResume > 5) {
          didInitialSeekRef.current = true;
          if (dur > 0 && targetResume >= dur - 8) {
            Reflect.set(player, 'currentTime', 0);
            latestPosRef.current.currentTime = 0;
            setCurrentTime(0);
          } else {
            suppressEarlySaveUntilRef.current = Date.now() + 1400;
            if (Math.abs(player.currentTime - targetResume) > 3) {
              Reflect.set(player, 'currentTime', targetResume);
            }
            latestPosRef.current.currentTime = targetResume;
            setCurrentTime(targetResume);
            setResumedBanner(`Resumed from ${formatClock(targetResume)}`);
          }
        }
        setBufferingState({ url: streamUrlRef.current, buffering: false });
        setSlowServerUrl(null);
        onReady();
      } else if (payload.status === 'loading') {
        setBufferingState({ url: streamUrlRef.current, buffering: true });
        onLoading();
      } else if (payload.status === 'error') {
        setBufferingState({ url: streamUrlRef.current, buffering: false });
        setSlowServerUrl(null);
        onStreamError(payload.error?.message || 'Direct stream playback failed.');
      }
    });

    const videoTrackSub = player.addListener('videoTrackChange', (payload) => {
      const nextTracks = Array.isArray(player.availableVideoTracks)
        ? player.availableVideoTracks
        : [];
      const nextActive = payload.videoTrack ?? null;
      setVideoTrackState({
        streamUrl: streamUrlRef.current,
        tracks: nextTracks,
        active: nextActive,
      });
      const nextLabels = extractVideoTrackLabels(nextTracks, nextActive);
      if (nextLabels.length > 0) {
        const urlKey = streamUrlRef.current;
        setPlayedQualitiesByUrl((prev) => {
          const existing = prev[urlKey];
          if (existing && existing.join(',') === nextLabels.join(',')) return prev;
          return { ...prev, [urlKey]: nextLabels };
        });
      }
    });

    const syncAudioTracks = (nextActiveOverride?: AudioTrack | null) => {
      const nextAudioTracks = Array.isArray(player.availableAudioTracks)
        ? player.availableAudioTracks
        : [];
      let nextActiveAudio =
        nextActiveOverride !== undefined ? nextActiveOverride : (player.audioTrack ?? null);
      if (
        streamProviderRef.current === 'AnimeSalt' &&
        !didAutoSelectHindiRef.current &&
        nextAudioTracks.length > 1
      ) {
        const hindiTrack = nextAudioTracks.find(
          (t) => /^(hi|hin)$/i.test(t.language || '') || /hindi/i.test(t.label || '')
        );
        if (hindiTrack) {
          didAutoSelectHindiRef.current = true;
          Reflect.set(player, 'audioTrack', hindiTrack);
          nextActiveAudio = hindiTrack;
        }
      }
      setAudioTrackState({
        streamUrl: streamUrlRef.current,
        tracks: nextAudioTracks,
        active: nextActiveAudio,
      });
    };

    const audioTracksAvailSub = player.addListener('availableAudioTracksChange', () => {
      syncAudioTracks();
    });
    const audioTrackSub = player.addListener('audioTrackChange', (payload) => {
      syncAudioTracks(payload.audioTrack ?? null);
    });

    const playSub = player.addListener('playingChange', (payload) => {
      setIsPlaying(payload.isPlaying);
      if (!payload.isPlaying && canPersist(latestPosRef.current.currentTime)) {
        onSaveProgressRef.current?.(
          latestPosRef.current.currentTime,
          latestPosRef.current.duration,
          { flush: true }
        );
      }
    });

    const timeSub = player.addListener('timeUpdate', (payload) => {
      const dur =
        typeof player.duration === 'number' && player.duration > 0
          ? player.duration
          : latestPosRef.current.duration;
      const guard = seekGuardRef.current;
      if (guard) {
        if (Date.now() < guard.until) {
          if (Math.abs(payload.currentTime - guard.targetSec) > 4) {
            return;
          }
        }
        seekGuardRef.current = null;
      }
      setCurrentTime(payload.currentTime);
      if (dur > 0) {
        setDuration(dur);
      }
      latestPosRef.current = { currentTime: payload.currentTime, duration: dur };
      const now = Date.now();
      if (canPersist(payload.currentTime) && now - lastSaveTickRef.current >= 4000) {
        lastSaveTickRef.current = now;
        onSaveProgressRef.current?.(payload.currentTime, dur);
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      const dur =
        latestPosRef.current.duration ||
        (typeof player.duration === 'number' ? player.duration : 0);
      latestPosRef.current = { currentTime: dur, duration: dur };
      onSaveProgressRef.current?.(dur, dur, { flush: true, completed: true });
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (isHolding2xRef.current) {
          isHolding2xRef.current = false;
          setIsHolding2x(false);
          Reflect.set(player, 'playbackRate', playbackSpeedRef.current);
        }
        if (canPersist(latestPosRef.current.currentTime)) {
          onSaveProgressRef.current?.(
            latestPosRef.current.currentTime,
            latestPosRef.current.duration,
            { flush: true }
          );
        }
      }
    });

    return () => {
      if (canPersist(latestPosRef.current.currentTime)) {
        onSaveProgressRef.current?.(
          latestPosRef.current.currentTime,
          latestPosRef.current.duration,
          { flush: true }
        );
      }
      statusSub.remove();
      videoTrackSub.remove();
      audioTracksAvailSub.remove();
      audioTrackSub.remove();
      playSub.remove();
      timeSub.remove();
      endSub.remove();
      appStateSub.remove();
    };
  }, [player, onReady, onLoading, onStreamError]);

  const seekToAbsolute = (rawTargetSec: number) => {
    const dur =
      latestPosRef.current.duration > 0 ? latestPosRef.current.duration : duration;
    const targetSec = Math.max(
      0,
      dur > 0 ? Math.min(dur - 0.5, rawTargetSec) : rawTargetSec
    );
    seekGuardRef.current = { targetSec, until: Date.now() + 2600 };
    Reflect.set(player, 'currentTime', targetSec);
    setCurrentTime(targetSec);
    latestPosRef.current.currentTime = targetSec;
    return targetSec;
  };

  const seekBy = (delta: number, flashSide?: 'left' | 'right') => {
    const guard = seekGuardRef.current;
    const baseSec =
      guard && Date.now() < guard.until
        ? guard.targetSec
        : latestPosRef.current.currentTime;
    seekToAbsolute(baseSec + delta);
    if (flashSide) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setSeekFlash({
        side: flashSide,
        label: delta > 0 ? `+${delta}s` : `${delta}s`,
        nonce: Date.now(),
      });
    }
  };

  const endSwipeGesture = () => {
    activeSwipeRef.current = null;
    swipeStartXRef.current = null;
    swipeStartYRef.current = null;
    swipeHudTimerRef.current = setTimeout(() => {
      setSwipeHud(null);
    }, 700);
  };

  const togglePlayPause = () => {
    setControlsVisible(true);
    Haptics.selectionAsync().catch(() => {});
    if (isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  };

  const handleHold2xStart = () => {
    if (isLocked || activeSheet !== 'none') return;
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    if (isHolding2xRef.current) return;
    isHolding2xRef.current = true;
    setIsHolding2x(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    Reflect.set(player, 'playbackRate', 2);
  };

  const handleHold2xEnd = () => {
    if (!isHolding2xRef.current) return;
    isHolding2xRef.current = false;
    setIsHolding2x(false);
    Reflect.set(player, 'playbackRate', playbackSpeedRef.current);
  };

  const handleVideoTap = (side: 'left' | 'right') => {
    if (isLocked) {
      setUnlockNoticeVisible(true);
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current.time < 260 && lastTapRef.current.side === side) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { time: 0, side };
      seekBy(side === 'left' ? -10 : 10, side);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      setControlsVisible((prev) => !prev);
      singleTapTimerRef.current = null;
    }, 240);
  };

  const measureSeekTrack = () => {
    seekTrackRef.current?.measureInWindow((x, _y, width) => {
      if (Number.isFinite(width) && width > 0) {
        seekMetricsRef.current = { pageX: x, width };
      }
    });
  };

  const clampPageX = (pageX?: number, fallbackLocationX?: number) => {
    const { pageX: trackX, width } = seekMetricsRef.current;
    if (width > 1 && typeof pageX === 'number' && Number.isFinite(pageX)) {
      return Math.max(0, Math.min(1, (pageX - trackX) / width));
    }
    const loc = typeof fallbackLocationX === 'number' ? fallbackLocationX : 0;
    return Math.max(0, Math.min(1, loc / Math.max(1, width)));
  };

  const handleScrubStart = (pageX?: number, locationX?: number) => {
    measureSeekTrack();
    wasPlayingBeforeScrubRef.current = isPlaying;
    if (isPlaying) player.pause();
    const frac = clampPageX(pageX, locationX);
    scrubFractionRef.current = frac;
    setScrubFraction(frac);
  };

  const handleScrubMove = (pageX?: number, locationX?: number) => {
    const frac = clampPageX(pageX, locationX);
    scrubFractionRef.current = frac;
    setScrubFraction(frac);
  };

  const handleScrubEnd = (pageX?: number, locationX?: number) => {
    const frac = scrubFractionRef.current ?? clampPageX(pageX, locationX);
    const dur =
      latestPosRef.current.duration > 0 ? latestPosRef.current.duration : duration;
    if (dur > 0) {
      const targetSec = seekToAbsolute(frac * dur);
      if (hasBecomeReadyRef.current && didInitialSeekRef.current) {
        onSaveProgressRef.current?.(targetSec, dur, {
          flush: true,
          forceReset: targetSec < 5,
        });
      }
    }
    scrubFractionRef.current = null;
    setScrubFraction(null);
    if (wasPlayingBeforeScrubRef.current) {
      player.play();
    }
  };

  const displayTime =
    scrubFraction !== null && duration > 0 ? scrubFraction * duration : currentTime;
  const remainingTime = Math.max(0, duration - displayTime);
  const progressPct =
    scrubFraction !== null
      ? scrubFraction * 100
      : duration > 0
        ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
        : 0;

  const showHud = controlsVisible && !isLocked && activeSheet === 'none';
  const leftPad = Math.max(insets.left, 16);
  const rightPad = Math.max(insets.right, 16);
  const episodeWindowStart = Math.max(1, currentEpisode - 5);
  const episodeNumbers = Array.from({ length: 18 }, (_, i) => episodeWindowStart + i);

  return (
    <View style={styles.nativeWrap}>
      <VideoView
        key={stream.url}
        player={player}
        style={styles.videoView}
        nativeControls={false}
        contentFit={contentFit}
        surfaceType="textureView"
        useExoShutter
        allowsPictureInPicture
      />

      <View
        style={styles.gestureRow}
        onTouchStart={(evt) => {
          swipeStartXRef.current = evt.nativeEvent.pageX;
          swipeStartYRef.current = evt.nativeEvent.pageY;
          if (evt.nativeEvent.pageX < screenWidth / 2) {
            getBrightnessModule()
              ?.getBrightnessAsync()
              .then((val) => {
                if (typeof val === 'number' && Number.isFinite(val) && !activeSwipeRef.current) {
                  brightnessRef.current = Math.max(0.05, Math.min(1, val));
                }
              })
              .catch(() => {});
          }
        }}
        onStartShouldSetResponder={() => false}
        onMoveShouldSetResponder={(evt) => {
          if (isLocked || isHolding2xRef.current) return false;
          const { pageX, pageY } = evt.nativeEvent;
          if (swipeStartXRef.current === null || swipeStartYRef.current === null) {
            swipeStartXRef.current = pageX;
            swipeStartYRef.current = pageY;
            return false;
          }
          const dx = Math.abs(pageX - swipeStartXRef.current);
          const dy = Math.abs(pageY - swipeStartYRef.current);
          return dy > 14 && dy > dx * 1.35;
        }}
        onResponderGrant={(evt) => {
          if (swipeHudTimerRef.current) {
            clearTimeout(swipeHudTimerRef.current);
            swipeHudTimerRef.current = null;
          }
          const { pageX, pageY } = evt.nativeEvent;
          const kind: 'brightness' | 'volume' =
            pageX < screenWidth / 2 ? 'brightness' : 'volume';
          const startValue =
            kind === 'brightness' ? brightnessRef.current : volumeRef.current;
          activeSwipeRef.current = {
            kind,
            startValue,
            startY: swipeStartYRef.current ?? pageY,
          };
          setSwipeHud({ kind, value: startValue });
        }}
        onResponderMove={(evt) => {
          const active = activeSwipeRef.current;
          if (!active) return;
          const dy = evt.nativeEvent.pageY - active.startY;
          const delta = -dy / 220;
          if (active.kind === 'brightness') {
            const next = Math.max(0.05, Math.min(1, active.startValue + delta));
            brightnessRef.current = next;
            didAdjustBrightnessRef.current = true;
            setSwipeHud({ kind: 'brightness', value: next });
            getBrightnessModule()?.setBrightnessAsync(next).catch(() => {});
          } else {
            const next = Math.max(0, Math.min(1, active.startValue + delta));
            volumeRef.current = next;
            setSwipeHud({ kind: 'volume', value: next });
            Reflect.set(player, 'volume', next);
            Reflect.set(player, 'muted', next <= 0.01);
          }
        }}
        onResponderRelease={endSwipeGesture}
        onResponderTerminate={endSwipeGesture}
      >
        <Pressable
          style={styles.gestureHalf}
          delayLongPress={320}
          onPress={() => handleVideoTap('left')}
          onLongPress={handleHold2xStart}
          onPressOut={handleHold2xEnd}
        />
        <Pressable
          style={styles.gestureHalf}
          delayLongPress={320}
          onPress={() => handleVideoTap('right')}
          onLongPress={handleHold2xStart}
          onPressOut={handleHold2xEnd}
        />
      </View>

      {swipeHud && (
        <View
          pointerEvents="none"
          style={[
            styles.swipeHudWrap,
            swipeHud.kind === 'brightness'
              ? styles.swipeHudRightSide
              : styles.swipeHudLeftSide,
          ]}
        >
          <View style={styles.swipeHudCard}>
            {swipeHud.kind === 'brightness' ? (
              <Sun size={18} color="#FFFFFF" />
            ) : swipeHud.value <= 0.01 ? (
              <VolumeX size={18} color="#EF4444" />
            ) : (
              <Volume2 size={18} color="#FFFFFF" />
            )}
            <View style={styles.swipeBarTrack}>
              <View
                style={[
                  styles.swipeBarFill,
                  { height: `${Math.round(swipeHud.value * 100)}%` },
                ]}
              />
            </View>
            <Text style={styles.swipeHudPercent}>
              {Math.round(swipeHud.value * 100)}%
            </Text>
          </View>
        </View>
      )}

      {isHolding2x && (
        <View
          pointerEvents="none"
          style={[styles.speedHoldPillWrap, { top: Math.max(insets.top, 14) + 12 }]}
        >
          <FastForward size={14} color="#84CC16" />
          <Text style={styles.speedHoldPillText}>2x Speed</Text>
        </View>
      )}

      {seekFlash && (
        <View
          pointerEvents="none"
          style={[
            styles.seekFlashWrap,
            seekFlash.side === 'left' ? styles.seekFlashLeft : styles.seekFlashRight,
          ]}
        >
          <View style={styles.seekFlashCircle}>
            {seekFlash.side === 'left' ? (
              <RotateCcw size={22} color="#FFFFFF" />
            ) : (
              <RotateCw size={22} color="#FFFFFF" />
            )}
            <Text style={styles.seekFlashText}>{seekFlash.label}</Text>
          </View>
        </View>
      )}

      {resumedBanner && !isHolding2x && (
        <View
          pointerEvents="none"
          style={[styles.resumedBannerWrap, { top: Math.max(insets.top, 14) + 12 }]}
        >
          <Text style={styles.resumedBannerText}>{resumedBanner}</Text>
        </View>
      )}

      {slowServerPromptVisible && !isHolding2x && streams.length > 1 && (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            autoSwitchedUrlsRef.current.add(stream.url);
            setSlowServerUrl(null);
            onSelectMirror((mirrorIndex + 1) % streams.length);
          }}
          style={[
            styles.slowServerPillWrap,
            { top: Math.max(insets.top, 14) + (resumedBanner ? 48 : 12) },
          ]}
        >
          <Server size={13} color="#84CC16" />
          <Text style={styles.resumedBannerText}>Slow server • Switch Mirror</Text>
        </Pressable>
      )}

      {ccEnabled && activeSubtitle ? (
        <View
          pointerEvents="none"
          style={[
            styles.subtitleOverlay,
            subPrefs.position === 'bottom' && {
              bottom: showHud ? 86 : Math.max(insets.bottom, 16) + 8,
            },
            subPrefs.position === 'lower' && {
              bottom: showHud ? 124 : '20%',
            },
            subPrefs.position === 'middle' && {
              top: 0,
              bottom: 0,
              justifyContent: 'center',
            },
            subPrefs.position === 'top' && {
              top: showHud ? 68 : Math.max(insets.top, 14) + 12,
              bottom: undefined,
            },
          ]}
        >
          <View style={[styles.subtitleBox, showHud && styles.subtitleBoxCompact]}>
            <Text
              style={[
                styles.subtitleText,
                {
                  color: subPrefs.color,
                  fontSize: showHud ? Math.max(11, subPrefs.fontSize - 3) : subPrefs.fontSize,
                },
              ]}
            >
              {activeSubtitle}
            </Text>
          </View>
        </View>
      ) : null}

      {isLocked && unlockNoticeVisible && (
        <View pointerEvents="box-none" style={styles.lockOverlayWrap}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setIsLocked(false);
              setUnlockNoticeVisible(false);
              setControlsVisible(true);
            }}
            style={styles.unlockPill}
          >
            <Unlock size={16} color="#000000" />
            <Text style={styles.unlockPillText}>Screen Locked  •  Tap to Unlock</Text>
          </Pressable>
        </View>
      )}

      {showHud && (
        <View pointerEvents="box-none" style={styles.inPlayerOverlay}>
          <View pointerEvents="box-none" style={styles.centerControlsLayer}>
            <View pointerEvents="box-none" style={styles.centerControls}>
              <Pressable onPress={() => seekBy(-10)} style={styles.nfSeekBtn} hitSlop={14}>
                <RotateCcw size={38} color="#FFFFFF" strokeWidth={1.7} />
                <View pointerEvents="none" style={styles.nfSeekNumWrap}>
                  <Text style={styles.nfSeekNum}>10</Text>
                </View>
              </Pressable>

              <Pressable onPress={togglePlayPause} style={styles.nfPlayBtn} hitSlop={18}>
                {isPlaying ? (
                  <Pause size={48} color="#FFFFFF" fill="#FFFFFF" />
                ) : (
                  <Play size={48} color="#FFFFFF" fill="#FFFFFF" />
                )}
              </Pressable>

              <Pressable onPress={() => seekBy(10)} style={styles.nfSeekBtn} hitSlop={14}>
                <RotateCw size={38} color="#FFFFFF" strokeWidth={1.7} />
                <View pointerEvents="none" style={styles.nfSeekNumWrap}>
                  <Text style={styles.nfSeekNum}>10</Text>
                </View>
              </Pressable>
            </View>
          </View>

          <LinearGradient
            colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.45)', 'transparent']}
            style={[
              styles.hudTopGradient,
              {
                paddingTop: Math.max(insets.top, 10),
                paddingLeft: leftPad,
                paddingRight: rightPad,
              },
            ]}
          >
            <View style={styles.hudTopLeft}>
              <Pressable onPress={onClose} hitSlop={12} style={styles.hudIconBtn}>
                <ArrowLeft size={24} color="#FFFFFF" />
              </Pressable>
              <View style={styles.hudTitleWrap}>
                <Text style={styles.hudTitle} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={styles.hudSubtitle} numberOfLines={1}>
                  {subtitleLine}
                </Text>
              </View>
            </View>

            <View style={styles.hudTopRight}>
              <Pressable
                onPress={onCycleFit}
                hitSlop={8}
                style={styles.hudPill}
                accessibilityLabel="Cycle aspect ratio"
              >
                <Maximize2 size={13} color="#FFFFFF" />
                <Text style={styles.hudPillText}>{fitLabel}</Text>
              </Pressable>

              <Pressable
                onPress={onOpenGrabber}
                hitSlop={8}
                style={styles.hudPill}
                accessibilityLabel="Open downloader"
              >
                <Download size={13} color={grabbedCount > 0 ? '#84CC16' : '#FFFFFF'} />
                {grabbedCount > 0 && (
                  <View style={styles.grabDotBadge}>
                    <Text style={styles.grabDotBadgeText}>{grabbedCount}</Text>
                  </View>
                )}
              </Pressable>

              <Pressable
                onPress={() => setActiveSheet('servers')}
                hitSlop={8}
                style={styles.hudPill}
              >
                <Server size={13} color="#FFFFFF" />
                <Text style={styles.hudPillText}>
                  {sources[activeSourceIndex]?.name || 'imax'}
                  {streams.length > 1 ? ` • ${mirrorIndex + 1}/${streams.length}` : ''} ▾
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setActiveSheet('verification')}
                hitSlop={8}
                style={[
                  styles.hudPill,
                  styles.verifyHudPill,
                  activeVerification.status === 'verified'
                    ? styles.verifyBadgeVerified
                    : activeVerification.status === 'mismatch'
                      ? styles.verifyBadgeMismatch
                      : styles.verifyBadgePartial,
                ]}
                accessibilityLabel="Inspect stream match verification"
              >
                {activeVerification.status === 'verified' ? (
                  <ShieldCheck size={13} color="#4ADE80" />
                ) : activeVerification.status === 'mismatch' ? (
                  <ShieldAlert size={13} color="#EF4444" />
                ) : (
                  <AlertCircle size={13} color="#FBBF24" />
                )}
                <Text
                  style={[
                    styles.hudPillText,
                    activeVerification.status === 'verified'
                      ? styles.verifyTextVerified
                      : activeVerification.status === 'mismatch'
                        ? styles.verifyTextMismatch
                        : styles.verifyTextPartial,
                  ]}
                  numberOfLines={1}
                >
                  {activeVerification.badgeLabel}
                </Text>
              </Pressable>
            </View>
          </LinearGradient>

          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.92)']}
            style={[
              styles.hudBottomGradient,
              {
                paddingBottom: Math.max(insets.bottom, 10),
                paddingLeft: leftPad,
                paddingRight: rightPad,
              },
            ]}
          >
            <View style={styles.seekRow}>
              <Text style={styles.timeText}>{formatClock(displayTime)}</Text>
              <View
                ref={seekTrackRef}
                style={styles.seekTrackWrap}
                onLayout={measureSeekTrack}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderTerminationRequest={() => false}
                onResponderGrant={(e) =>
                  handleScrubStart(e.nativeEvent.pageX, e.nativeEvent.locationX)
                }
                onResponderMove={(e) =>
                  handleScrubMove(e.nativeEvent.pageX, e.nativeEvent.locationX)
                }
                onResponderRelease={(e) =>
                  handleScrubEnd(e.nativeEvent.pageX, e.nativeEvent.locationX)
                }
                onResponderTerminate={() => handleScrubEnd()}
              >
                {scrubFraction !== null && duration > 0 && (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.scrubPreviewPill,
                      { left: `${Math.min(88, Math.max(2, progressPct - 6))}%` },
                    ]}
                  >
                    <Text style={styles.scrubPreviewText}>
                      {formatClock(scrubFraction * duration)}
                    </Text>
                  </View>
                )}
                <View pointerEvents="none" style={styles.seekTrackBg}>
                  <View style={[styles.seekTrackFill, { width: `${progressPct}%` }]} />
                </View>
                <View
                  pointerEvents="none"
                  style={[
                    styles.seekThumb,
                    scrubFraction !== null && styles.seekThumbActive,
                    { left: `${progressPct}%` },
                  ]}
                />
              </View>
              <Text style={styles.timeText}>
                {duration > 0 ? `-${formatClock(remainingTime)}` : '0:00'}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.nfActionRow}
            >
              <Pressable
                onPress={() => setActiveSheet('speed')}
                style={styles.nfActionItem}
              >
                <Gauge size={18} color="#FFFFFF" />
                <Text style={styles.nfActionLabel}>Speed ({playbackSpeed}x)</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setQualitySheetTab('current');
                  setActiveSheet('quality');
                }}
                style={styles.nfActionItem}
              >
                <Monitor size={18} color="#FFFFFF" />
                <Text style={styles.nfActionLabel}>
                  Quality ({qualityChoices.length > 0 && maxQualityHeight ? `${maxQualityHeight}p` : 'Auto'})
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setIsLocked(true);
                  setControlsVisible(false);
                  setUnlockNoticeVisible(true);
                }}
                style={styles.nfActionItem}
              >
                <Lock size={18} color="#FFFFFF" />
                <Text style={styles.nfActionLabel}>Lock</Text>
              </Pressable>

              {isSeries ? (
                <Pressable
                  onPress={() => setActiveSheet('episodes')}
                  style={styles.nfActionItem}
                >
                  <Layers size={18} color="#FFFFFF" />
                  <Text style={styles.nfActionLabel}>Episodes</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    Reflect.set(player, 'currentTime', 0);
                    setCurrentTime(0);
                    latestPosRef.current.currentTime = 0;
                    onSaveProgressRef.current?.(0, duration, {
                      flush: true,
                      forceReset: true,
                    });
                  }}
                  style={styles.nfActionItem}
                >
                  <RotateCcw size={18} color="#FFFFFF" />
                  <Text style={styles.nfActionLabel}>Restart</Text>
                </Pressable>
              )}

              <Pressable
                onPress={() => setActiveSheet('audioSubs')}
                style={styles.nfActionItem}
              >
                <Subtitles size={18} color="#FFFFFF" />
                <Text style={styles.nfActionLabel}>Audio & Subtitles</Text>
              </Pressable>

              {isSeries ? (
                <Pressable
                  onPress={() => onChangeEpisode(currentEpisode + 1)}
                  style={styles.nfActionItem}
                >
                  <SkipForward size={18} color="#FFFFFF" />
                  <Text style={styles.nfActionLabel}>Next Ep</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => setActiveSheet('servers')}
                  style={styles.nfActionItem}
                >
                  <Server size={18} color="#FFFFFF" />
                  <Text style={styles.nfActionLabel}>
                    {streams.length > 1
                      ? `Mirrors (${mirrorIndex + 1}/${streams.length})`
                      : 'Servers'}
                  </Text>
                </Pressable>
              )}
            </ScrollView>
          </LinearGradient>
        </View>
      )}

      {activeSheet === 'audioSubs' && (
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.sheetColumns}>
              <View style={styles.sheetCol}>
                <Text style={styles.sheetHeading}>Audio</Text>
                <ScrollView style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
                  {effectiveAudioOptions.map((opt) => {
                    const selected = effectiveActiveAudioId === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => {
                          if (opt.track) {
                            didAutoSelectHindiRef.current = true;
                            Reflect.set(player, 'audioTrack', opt.track);
                            setAudioTrackState((prev) => ({
                              ...prev,
                              active: opt.track,
                            }));
                          } else {
                            onSelectAudio(opt.id);
                          }
                          setActiveSheet('none');
                        }}
                        style={styles.sheetOptionRow}
                      >
                        <View style={styles.sheetCheckSlot}>
                          {selected && <Check size={16} color="#84CC16" />}
                        </View>
                        <Text
                          style={[
                            styles.sheetOptionText,
                            selected && styles.sheetOptionTextSelected,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.sheetDivider} />

              <View style={styles.sheetCol}>
                <View style={styles.sheetHeadingRow}>
                  <Text style={[styles.sheetHeading, { marginBottom: 0 }]}>Subtitles</Text>
                  <Pressable
                    onPress={() => setActiveSheet('subCustomize')}
                    style={styles.subActionChip}
                  >
                    <SlidersHorizontal size={12} color="#FFFFFF" />
                    <Text style={styles.subActionChipText}>Customize</Text>
                  </Pressable>
                </View>

                {onAddExternalSubtitle && (
                  <Pressable
                    onPress={openOpenSubtitlesSheet}
                    style={styles.openSubsBtn}
                  >
                    <Globe size={14} color="#FFFFFF" />
                    <Text style={styles.openSubsBtnText}>Search OpenSubtitles</Text>
                  </Pressable>
                )}

                {(() => {
                  const activeSub = ccEnabled ? subtitles[subtitleIndex] : null;
                  const isActiveFromOpenSubs = Boolean(
                    activeSub &&
                      (/^OpenSubtitles\b/i.test(activeSub.label || '') ||
                        /opensubtitles/i.test(activeSub.url || ''))
                  );
                  if (!isActiveFromOpenSubs || !activeSub) return null;
                  return (
                    <View style={styles.openSubsActivePill}>
                      <Check size={12} color="#22C55E" />
                      <Text style={styles.openSubsActivePillText} numberOfLines={1}>
                        OpenSubtitles Selected • {activeSub.language}
                      </Text>
                    </View>
                  );
                })()}

                <ScrollView style={styles.sheetScroll}>
                  <Pressable
                    onPress={() => {
                      onSelectSubtitle(null);
                      setActiveSheet('none');
                    }}
                    style={styles.sheetOptionRow}
                  >
                    <View style={styles.sheetCheckSlot}>
                      {!ccEnabled && <Check size={16} color="#84CC16" />}
                    </View>
                    <Text
                      style={[
                        styles.sheetOptionText,
                        !ccEnabled && styles.sheetOptionTextSelected,
                      ]}
                    >
                      Off
                    </Text>
                  </Pressable>

                  {subtitles.map((sub, idx) => {
                    const selected = ccEnabled && subtitleIndex === idx;
                    const isFromOpenSubs =
                      /^OpenSubtitles\b/i.test(sub.label || '') ||
                      /opensubtitles/i.test(sub.url || '');
                    const displayLabel = (sub.label || sub.language.toUpperCase()).replace(
                      /^OpenSubtitles\s*•\s*/i,
                      ''
                    );
                    return (
                      <Pressable
                        key={`${sub.url}-${idx}`}
                        onPress={() => {
                          onSelectSubtitle(idx);
                          setActiveSheet('none');
                        }}
                        style={styles.sheetOptionRow}
                      >
                        <View style={styles.sheetCheckSlot}>
                          {selected && <Check size={16} color="#84CC16" />}
                        </View>
                        <Text
                          style={[
                            styles.sheetOptionText,
                            selected && styles.sheetOptionTextSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {displayLabel}
                        </Text>
                        {isFromOpenSubs && (
                          <View style={styles.openSubsRowBadge}>
                            <Text style={styles.openSubsRowBadgeText}>OpenSubtitles</Text>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            </View>

            <Pressable
              onPress={() => setActiveSheet('none')}
              style={styles.sheetCloseBtn}
            >
              <X size={20} color="#000000" />
            </Pressable>
          </View>
        </View>
      )}

      {activeSheet === 'subCustomize' && (
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveSheet('none')}
        >
          <View
            style={styles.subCustomizeCard}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.sheetHeaderRow}>
              <View style={styles.subHeaderLeft}>
                <Pressable
                  onPress={() => setActiveSheet('audioSubs')}
                  hitSlop={8}
                  style={styles.subBackBtn}
                >
                  <ArrowLeft size={18} color="#FFFFFF" />
                </Pressable>
                <Text style={[styles.sheetHeading, { marginBottom: 0 }]}>
                  Customize Subtitles
                </Text>
              </View>
              <View style={styles.subCustomizeHeaderRight}>
                <Pressable
                  onPress={() => {
                    updateSubPrefs(DEFAULT_SUBTITLE_APPEARANCE);
                    setSubDelaySec(0);
                  }}
                  style={styles.subResetBtn}
                >
                  <Text style={styles.subResetBtnText}>Reset</Text>
                </Pressable>
                <Pressable
                  onPress={() => setActiveSheet('none')}
                  style={styles.subDoneBtn}
                >
                  <Text style={styles.subDoneBtnText}>Done</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.subPreviewBanner}>
              <Text
                style={[
                  styles.subPreviewSample,
                  { color: subPrefs.color, fontSize: subPrefs.fontSize },
                ]}
                numberOfLines={1}
              >
                Sample subtitle text ({subPrefs.fontSize}px • {subPrefs.position})
              </Text>
            </View>

            <ScrollView
              style={styles.subCustomizeScroll}
              contentContainerStyle={styles.subCustomizeContent}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.subSettingRow}>
                <Text style={styles.subSettingLabel}>Color</Text>
                <View style={styles.subColorRow}>
                  {SUBTITLE_COLOR_OPTIONS.map((opt) => {
                    const selected = subPrefs.color === opt.value;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => updateSubPrefs({ color: opt.value })}
                        style={[
                          styles.subColorSwatchWrap,
                          selected && styles.subColorSwatchSelected,
                        ]}
                      >
                        <View
                          style={[styles.subColorSwatch, { backgroundColor: opt.value }]}
                        />
                        <Text style={styles.subColorLabel}>{opt.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.subSettingRowSplit}>
                <View style={styles.subSettingHalf}>
                  <Text style={styles.subSettingLabel}>Size</Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() =>
                        updateSubPrefs({
                          fontSize: Math.max(
                            SUBTITLE_SIZE_MIN,
                            subPrefs.fontSize - SUBTITLE_SIZE_STEP
                          ),
                        })
                      }
                      style={styles.stepperBtn}
                    >
                      <Minus size={14} color="#FFFFFF" />
                    </Pressable>
                    <Text style={styles.stepperValue}>{subPrefs.fontSize}px</Text>
                    <Pressable
                      onPress={() =>
                        updateSubPrefs({
                          fontSize: Math.min(
                            SUBTITLE_SIZE_MAX,
                            subPrefs.fontSize + SUBTITLE_SIZE_STEP
                          ),
                        })
                      }
                      style={styles.stepperBtn}
                    >
                      <Plus size={14} color="#FFFFFF" />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.subSettingHalf}>
                  <Text style={styles.subSettingLabel}>Timing Delay</Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() => adjustSubDelay(-0.5)}
                      style={styles.stepperBtn}
                    >
                      <Text style={styles.stepperStepText}>-0.5s</Text>
                    </Pressable>
                    <Text style={styles.stepperValue}>
                      {subDelaySec > 0 ? `+${subDelaySec}s` : `${subDelaySec}s`}
                    </Text>
                    <Pressable
                      onPress={() => adjustSubDelay(0.5)}
                      style={styles.stepperBtn}
                    >
                      <Text style={styles.stepperStepText}>+0.5s</Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={styles.subSettingRow}>
                <Text style={styles.subSettingLabel}>Position</Text>
                <View style={styles.chipWrap}>
                  {SUBTITLE_POSITION_OPTIONS.map((pos) => {
                    const selected = subPrefs.position === pos.id;
                    return (
                      <Pressable
                        key={pos.id}
                        onPress={() => updateSubPrefs({ position: pos.id })}
                        style={[
                          styles.serverChip,
                          selected && styles.serverChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.serverChipText,
                            selected && styles.serverChipTextActive,
                          ]}
                        >
                          {pos.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          </View>
        </Pressable>
      )}

      {activeSheet === 'openSubtitles' && (
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveSheet('none')}
        >
          <View
            style={styles.openSubsSheet}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.sheetHeaderRow}>
              <View style={styles.subHeaderLeft}>
                <Pressable
                  onPress={() => setActiveSheet('audioSubs')}
                  hitSlop={8}
                  style={styles.subBackBtn}
                >
                  <ArrowLeft size={18} color="#FFFFFF" />
                </Pressable>
                <Text style={[styles.sheetHeading, { marginBottom: 0 }]}>
                  OpenSubtitles ({filteredOsResults.length})
                </Text>
              </View>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={8}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>

            <View style={styles.osSearchBar}>
              <TextInput
                value={osQuery}
                onChangeText={setOsQuery}
                placeholder="Search title on OpenSubtitles..."
                placeholderTextColor="#737373"
                returnKeyType="search"
                onSubmitEditing={() => runOpenSubtitlesSearch(osQuery)}
                style={styles.osSearchInput}
              />
              <Pressable
                onPress={() => runOpenSubtitlesSearch(osQuery)}
                style={styles.osSearchSubmit}
              >
                <Search size={14} color="#FFFFFF" />
                <Text style={styles.osSearchSubmitText}>Search</Text>
              </Pressable>
            </View>

            {osLanguages.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.osLangFilterRow}
                style={styles.osLangFilterScroll}
              >
                {osLanguages.map((lang) => {
                  const active = osLangFilter === lang;
                  return (
                    <Pressable
                      key={lang}
                      onPress={() => setOsLangFilter(lang)}
                      style={[styles.osLangChip, active && styles.osLangChipActive]}
                    >
                      <Text
                        style={[
                          styles.osLangChipText,
                          active && styles.osLangChipTextActive,
                        ]}
                      >
                        {lang}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {osLoading ? (
              <View style={styles.osCenterState}>
                <ActivityIndicator color="#84CC16" size="small" />
                <Text style={styles.osStateText}>Searching OpenSubtitles...</Text>
              </View>
            ) : osError && filteredOsResults.length === 0 ? (
              <View style={styles.osCenterState}>
                <Text style={styles.osStateText}>{osError}</Text>
              </View>
            ) : (
              <ScrollView style={styles.osResultList}>
                {filteredOsResults.map((item) => {
                  const isActive =
                    ccEnabled && subtitles[subtitleIndex]?.url === item.url;
                  const metaParts = [item.language];
                  if (item.fps) metaParts.push(`${item.fps} fps`);
                  if (item.downloads) metaParts.push(`${item.downloads} DLs`);
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        onAddExternalSubtitle?.(item);
                        setActiveSheet('none');
                      }}
                      style={[styles.osResultRow, isActive && styles.osResultRowActive]}
                    >
                      <View style={styles.osResultMeta}>
                        <Text style={styles.osResultLang} numberOfLines={1}>
                          {metaParts.join(' • ')}
                        </Text>
                        <Text style={styles.osResultFile} numberOfLines={2}>
                          {item.fileName}
                        </Text>
                      </View>
                      {isActive && <Check size={16} color="#84CC16" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </Pressable>
      )}

      {activeSheet === 'speed' && (
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveSheet('none')}
        >
          <View style={styles.compactSheet}>
            <Text style={styles.sheetHeading}>Playback Speed</Text>
            <View style={styles.speedRow}>
              {NETFLIX_SPEED_OPTIONS.map((spd) => {
                const selected = playbackSpeed === spd;
                return (
                  <Pressable
                    key={spd}
                    onPress={() => {
                      onSelectSpeed(spd);
                      setActiveSheet('none');
                    }}
                    style={[styles.speedPill, selected && styles.speedPillActive]}
                  >
                    <Text
                      style={[
                        styles.speedPillText,
                        selected && styles.speedPillTextActive,
                      ]}
                    >
                      {spd}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Pressable>
      )}

      {activeSheet === 'episodes' && (
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveSheet('none')}
        >
          <Pressable style={styles.compactSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetHeading}>
                Episodes (Current: E{currentEpisode})
              </Text>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={8}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>
            <View style={styles.epGrid}>
              {episodeNumbers.map((epNum) => {
                const active = epNum === currentEpisode;
                return (
                  <Pressable
                    key={epNum}
                    onPress={() => {
                      onChangeEpisode(epNum);
                      setActiveSheet('none');
                    }}
                    style={[styles.epBtn, active && styles.epBtnActive]}
                  >
                    <Text style={[styles.epBtnText, active && styles.epBtnTextActive]}>
                      E{epNum}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      )}

      {activeSheet === 'quality' && (
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveSheet('none')}
          />
          <View style={styles.serversSheet}>
            <View style={styles.sheetHeaderRow}>
              <View style={styles.verifyHeaderTitleWrap}>
                {qualitySheetTab === 'servers' && (
                  <Pressable
                    onPress={() => setQualitySheetTab('current')}
                    hitSlop={8}
                    style={{ marginRight: 4 }}
                  >
                    <ArrowLeft size={18} color="#FFFFFF" />
                  </Pressable>
                )}
                <Text style={styles.sheetHeading}>
                  {qualitySheetTab === 'current'
                    ? 'Video Quality'
                    : 'All Server Qualities'}
                </Text>
              </View>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={8}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>

            {qualitySheetTab === 'current' ? (
              <>
                <Text style={styles.mirrorHint}>
                  Current stream: {activeQualityLabel}
                </Text>
                <ScrollView
                  style={styles.serversScroll}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                >
                  <Pressable
                    onPress={() => {
                      setMaxQualityHeight(null);
                      setActiveSheet('none');
                    }}
                    style={[
                      styles.sheetOptionRow,
                      { justifyContent: 'space-between' },
                      (maxQualityHeight === null || qualityChoices.length === 0) &&
                        styles.sheetOptionRowActive,
                    ]}
                  >
                    <View>
                      <Text style={styles.sheetOptionText}>
                        {qualityChoices.length === 0 && singleStreamQualityLabel
                          ? `Auto (${singleStreamQualityLabel})`
                          : 'Auto'}
                      </Text>
                      <Text style={styles.qualitySubText}>
                        {qualityChoices.length > 0
                          ? singleStreamQualityLabel
                            ? `Adapts automatically (currently ${singleStreamQualityLabel})`
                            : 'Best quality for your connection'
                          : singleStreamQualityLabel
                            ? `${singleStreamQualityLabel} • Single-quality stream`
                            : 'Single-quality stream'}
                      </Text>
                    </View>
                    {(maxQualityHeight === null || qualityChoices.length === 0) && (
                      <Check size={16} color="#84CC16" />
                    )}
                  </Pressable>

                  {qualityChoices.map((opt) => {
                    const selected = maxQualityHeight === opt.height;
                    return (
                      <Pressable
                        key={`q-${opt.height}`}
                        onPress={() => {
                          setMaxQualityHeight(opt.height);
                          setActiveSheet('none');
                        }}
                        style={[
                          styles.sheetOptionRow,
                          { justifyContent: 'space-between' },
                          selected && styles.sheetOptionRowActive,
                        ]}
                      >
                        <View>
                          <Text style={styles.sheetOptionText}>{opt.label}</Text>
                          {opt.bitrate && (
                            <Text style={styles.qualitySubText}>{opt.bitrate}</Text>
                          )}
                        </View>
                        {selected && <Check size={16} color="#84CC16" />}
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {streams.length > 0 && (
                  <Pressable
                    onPress={() => setQualitySheetTab('servers')}
                    style={styles.allServersQualityBtn}
                  >
                    <Server size={15} color="#FFFFFF" />
                    <Text style={styles.allServersQualityBtnText}>
                      View Qualities from All Servers ({streams.length})
                    </Text>
                  </Pressable>
                )}
              </>
            ) : (
              <>
                <Text style={styles.mirrorHint}>
                  Tap any server below to switch to its stream quality.
                </Text>
                <ScrollView
                  style={styles.serversScroll}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                >
                  {mirrorEvaluations.map(({ idx, stream: s, evaluation }) => {
                    const active = mirrorIndex === idx;
                    const isOffline = s.probeOk === false;
                    const dotColor = isOffline
                      ? '#EF4444'
                      : evaluation.status === 'verified'
                        ? '#22C55E'
                        : evaluation.status === 'mismatch'
                          ? '#EF4444'
                          : '#F59E0B';
                    const serverName = s.server || s.provider || 'CDN';
                    const remembered = playedQualitiesByUrl[s.url];
                    const probed = serverQualitiesByUrl[s.url];
                    const hasChecked = s.url in serverQualitiesByUrl;
                    const baseReported = s.quality?.trim() || 'HD';
                    const qualityText =
                      remembered && remembered.length > 0
                        ? remembered.join(', ')
                        : probed && probed.labels.length > 0
                          ? probed.labels.join(', ')
                          : probed?.isSingleVariant
                            ? baseReported.toLowerCase().includes('single')
                              ? baseReported
                              : `${baseReported} (Single)`
                            : hasChecked
                              ? baseReported
                              : s.quality || 'Checking...';
                    const formatText = (s.format || 'hls').toUpperCase();

                    return (
                      <Pressable
                        key={`qs-${s.url}-${idx}`}
                        onPress={() => {
                          onSelectMirror(idx);
                          setActiveSheet('none');
                        }}
                        style={[
                          styles.sheetOptionRow,
                          { justifyContent: 'space-between' },
                          active && styles.sheetOptionRowActive,
                          isOffline && !active && { opacity: 0.6 },
                        ]}
                      >
                        <View style={styles.qualityServerRowLeft}>
                          <View
                            style={[
                              styles.serverStatusDot,
                              { backgroundColor: active ? '#FFFFFF' : dotColor },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.sheetOptionText}>
                              M{idx + 1}: {serverName}
                            </Text>
                            <Text style={styles.qualitySubText}>
                              {formatText} •{' '}
                              {isOffline ? 'Offline' : evaluation.badgeLabel}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.qualityBadgePill}>
                          <Text style={styles.qualityBadgeText}>
                            {qualityText}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      )}

      {activeSheet === 'servers' && (
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveSheet('none')}
          />
          <View style={styles.serversSheet}>
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetHeading}>Mirrors & Servers</Text>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={8}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>
            <Text style={styles.mirrorHint}>
              Mirrors switch between backup CDN streams for the same episode if one buffers.
            </Text>
            <ScrollView
              style={styles.serversScroll}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {streams.length > 0 && (
                <>
                  <Text style={styles.sectionSubLabel}>
                    imax Direct Mirrors (Native Player)
                  </Text>
                  <View style={styles.chipWrap}>
                    {mirrorEvaluations.map(({ idx, stream: s, evaluation }) => {
                      const active = mirrorIndex === idx;
                      const isOffline = s.probeOk === false;
                      const dotColor = isOffline
                        ? '#EF4444'
                        : evaluation.status === 'verified'
                          ? '#22C55E'
                          : evaluation.status === 'mismatch'
                            ? '#EF4444'
                            : '#F59E0B';
                      const healthTag = isOffline
                        ? 'Offline'
                        : s.probeOk === true
                          ? 'Online'
                          : 'Unchecked';
                      return (
                        <Pressable
                          key={`${s.url}-${idx}`}
                          onPress={() => {
                            onSelectMirror(idx);
                            setActiveSheet('none');
                          }}
                          style={[
                            styles.serverChip,
                            styles.serverChipWithDot,
                            isOffline && !active && styles.serverChipOffline,
                            active && styles.serverChipActive,
                          ]}
                        >
                          <View
                            style={[
                              styles.serverStatusDot,
                              { backgroundColor: active ? '#FFFFFF' : dotColor },
                            ]}
                          />
                          <Text
                            style={[
                              styles.serverChipText,
                              isOffline && !active && styles.serverChipTextOffline,
                              active && styles.serverChipTextActive,
                            ]}
                          >
                            M{idx + 1}: {s.server || s.quality || s.provider || 'CDN'} • {healthTag} •{' '}
                            {evaluation.badgeLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              {providerStatuses.length > 0 && (
                <>
                  <Text style={styles.sectionSubLabel}>Queried Servers Status</Text>
                  <View style={styles.chipWrap}>
                    {providerStatuses.map((ps) => {
                      const dotColor =
                        ps.status === 'ready' && ps.healthyCount > 0
                          ? '#22C55E'
                          : ps.status === 'ready'
                            ? '#F59E0B'
                            : ps.status === 'error'
                              ? '#EF4444'
                              : '#737373';
                      return (
                        <View key={`ps-${ps.provider}`} style={styles.providerStatusPill}>
                          <View style={[styles.serverStatusDot, { backgroundColor: dotColor }]} />
                          <Text style={styles.providerStatusText}>
                            {ps.provider} •{' '}
                            {ps.mirrorCount > 0
                              ? `${ps.healthyCount}/${ps.mirrorCount} online`
                              : ps.status === 'error'
                                ? 'Error'
                                : '0 mirrors'}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </>
              )}

              <Text style={styles.sectionSubLabel}>Fallback Embed Servers (WebView)</Text>
              <View style={styles.chipWrap}>
                {sources.map((src, idx) => {
                  const active = activeSourceIndex === idx;
                  return (
                    <Pressable
                      key={src.id}
                      onPress={() => {
                        onSelectSource(idx);
                        setActiveSheet('none');
                      }}
                      style={[styles.serverChip, active && styles.serverChipActive]}
                    >
                      <Text
                        style={[
                          styles.serverChipText,
                          active && styles.serverChipTextActive,
                        ]}
                      >
                        {src.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      )}

      {activeSheet === 'verification' && (
        <View style={[styles.sheetBackdrop, styles.verifyBackdrop]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveSheet('none')}
          />
          <View style={styles.verifySheetCard}>
            <View style={styles.sheetHeaderRow}>
              <View style={styles.verifyHeaderTitleWrap}>
                {activeVerification.status === 'verified' ? (
                  <ShieldCheck size={17} color="#4ADE80" />
                ) : activeVerification.status === 'mismatch' ? (
                  <ShieldAlert size={17} color="#EF4444" />
                ) : (
                  <AlertCircle size={17} color="#FBBF24" />
                )}
                <Text style={styles.verifyHeaderTitle}>Match & Verification</Text>
              </View>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={10}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>

            <ScrollView
              style={[styles.verifyScroll, { maxHeight: maxVerifyScrollHeight }]}
              contentContainerStyle={styles.verifyScrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
            >
              <View
                style={[
                  styles.verifyVerdictBanner,
                  activeVerification.status === 'verified'
                    ? styles.verifyVerdictVerified
                    : activeVerification.status === 'mismatch'
                      ? styles.verifyVerdictMismatch
                      : styles.verifyVerdictPartial,
                ]}
              >
                <View style={styles.verifyVerdictLeft}>
                  <Text style={styles.verifyVerdictTitle}>{activeVerification.headline}</Text>
                  <Text style={styles.verifyVerdictSummary} numberOfLines={2}>
                    {activeVerification.summary}
                  </Text>
                </View>
                <View
                  style={[
                    styles.verifyRuntimePill,
                    activeVerification.durationStatus === 'ok'
                      ? styles.verifyBadgeVerified
                      : activeVerification.durationStatus === 'mismatch'
                        ? styles.verifyBadgeMismatch
                        : styles.verifyBadgePartial,
                  ]}
                >
                  <Text
                    style={[
                      styles.verifyRuntimePillText,
                      activeVerification.durationStatus === 'ok'
                        ? styles.verifyTextVerified
                        : activeVerification.durationStatus === 'mismatch'
                          ? styles.verifyTextMismatch
                          : styles.verifyTextPartial,
                    ]}
                  >
                    {activeVerification.durationStatus === 'ok'
                      ? 'Runtime OK'
                      : activeVerification.durationStatus === 'mismatch'
                        ? 'Runtime Differs'
                        : activeVerification.durationStatus === 'pending'
                          ? 'Checking...'
                          : 'No Runtime'}
                  </Text>
                </View>
              </View>

              <View style={styles.verifyColumnsRow}>
                <View style={styles.verifyColCard}>
                  <Text style={styles.verifyCardLabel}>INTENDED</Text>
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Title</Text>
                    <Text style={styles.verifyV} numberOfLines={2}>
                      {effectiveVerificationContext.displayTitle}
                    </Text>
                  </View>
                  {effectiveVerificationContext.englishTitle &&
                    effectiveVerificationContext.englishTitle !==
                      effectiveVerificationContext.displayTitle && (
                      <View style={styles.verifyKVRow}>
                        <Text style={styles.verifyK}>English</Text>
                        <Text style={styles.verifyV} numberOfLines={1}>
                          {effectiveVerificationContext.englishTitle}
                        </Text>
                      </View>
                    )}
                  {(effectiveVerificationContext.romajiTitle ||
                    effectiveVerificationContext.nativeTitle) && (
                    <View style={styles.verifyKVRow}>
                      <Text style={styles.verifyK}>JP / Native</Text>
                      <Text style={styles.verifyV} numberOfLines={2}>
                        {[
                          effectiveVerificationContext.romajiTitle,
                          effectiveVerificationContext.nativeTitle &&
                          effectiveVerificationContext.nativeTitle !==
                            effectiveVerificationContext.romajiTitle
                            ? effectiveVerificationContext.nativeTitle
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' / ')}
                      </Text>
                    </View>
                  )}
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Expected</Text>
                    <Text style={styles.verifyVMuted} numberOfLines={1}>
                      {[
                        effectiveVerificationContext.mediaType === 'tv'
                          ? effectiveVerificationContext.season &&
                            !effectiveVerificationContext.anilistId
                            ? `S${effectiveVerificationContext.season} • E${effectiveVerificationContext.episode ?? 1}`
                            : `Episode ${effectiveVerificationContext.episode ?? 1}`
                          : 'Movie',
                        activeVerification.expectedDurationLabel,
                        effectiveVerificationContext.anilistId
                          ? `AL #${effectiveVerificationContext.anilistId}`
                          : effectiveVerificationContext.tmdbId
                            ? `TMDB #${effectiveVerificationContext.tmdbId}`
                            : null,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </Text>
                  </View>
                </View>

                <View style={styles.verifyColCard}>
                  <Text style={styles.verifyCardLabel}>SERVER MATCHED</Text>
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Mirror</Text>
                    <Text style={styles.verifyV} numberOfLines={1}>
                      {stream.server || stream.provider || 'imax'} (
                      {String(stream.format || 'hls').toUpperCase()}
                      {stream.quality ? ` • ${stream.quality}` : ''})
                    </Text>
                  </View>
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Matched</Text>
                    <Text style={styles.verifyV} numberOfLines={2}>
                      {activeVerification.upstreamTitleLabel}
                    </Text>
                  </View>
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Method</Text>
                    <Text style={styles.verifyV} numberOfLines={1}>
                      {activeVerification.matchBasisLabel}
                    </Text>
                  </View>
                  <View style={styles.verifyKVRow}>
                    <Text style={styles.verifyK}>Playing</Text>
                    <Text
                      style={[
                        styles.verifyV,
                        (activeVerification.episodeMismatch ||
                          activeVerification.durationStatus === 'mismatch') && {
                          color: '#FCA5A5',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {activeVerification.actualDurationLabel} •{' '}
                      {activeVerification.episodeCheckLabel}
                    </Text>
                  </View>
                </View>
              </View>

              {providerStatuses.length > 0 && (
                <View style={styles.verifyQuickRow}>
                  <Text style={styles.verifyCardLabel}>SERVERS QUERIED</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.verifyQuickScroll}
                  >
                    {providerStatuses.map((ps) => {
                      const dotColor =
                        ps.status === 'ready' && ps.healthyCount > 0
                          ? '#22C55E'
                          : ps.status === 'ready'
                            ? '#F59E0B'
                            : ps.status === 'error'
                              ? '#EF4444'
                              : '#737373';
                      return (
                        <View key={`v-ps-${ps.provider}`} style={styles.providerStatusPill}>
                          <View style={[styles.serverStatusDot, { backgroundColor: dotColor }]} />
                          <Text style={styles.providerStatusText}>
                            {ps.provider}:{' '}
                            {ps.mirrorCount > 0
                              ? `${ps.healthyCount}/${ps.mirrorCount} online`
                              : ps.status === 'error'
                                ? 'Error'
                                : '0 mirrors'}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {mirrorEvaluations.length > 0 && (
                <View style={styles.verifyQuickRow}>
                  <Text style={styles.verifyCardLabel}>QUICK MIRROR SWITCH</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.verifyQuickScroll}
                  >
                    {mirrorEvaluations.map(({ idx, stream: mStream, evaluation }) => {
                      const active = idx === mirrorIndex;
                      const dotColor =
                        evaluation.status === 'verified'
                          ? '#22C55E'
                          : evaluation.status === 'mismatch'
                            ? '#EF4444'
                            : '#F59E0B';
                      return (
                        <Pressable
                          key={`${mStream.url}-v-${idx}`}
                          onPress={() => {
                            onSelectMirror(idx);
                            setActiveSheet('none');
                          }}
                          style={[
                            styles.verifyMirrorChip,
                            active && styles.verifyMirrorChipActive,
                          ]}
                        >
                          <View
                            style={[
                              styles.serverStatusDot,
                              { backgroundColor: active ? '#FFFFFF' : dotColor },
                            ]}
                          />
                          <Text
                            style={[
                              styles.serverChipText,
                              active && styles.serverChipTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            M{idx + 1}: {mStream.provider || mStream.server || 'CDN'} •{' '}
                            {evaluation.badgeLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {sources.length > 1 && (
                <View style={styles.verifyQuickRow}>
                  <Text style={styles.verifyCardLabel}>FALLBACK SERVERS</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.verifyQuickScroll}
                  >
                    {sources.map((src, idx) => {
                      const active = activeSourceIndex === idx;
                      return (
                        <Pressable
                          key={`v-src-${src.id}`}
                          onPress={() => {
                            onSelectSource(idx);
                            setActiveSheet('none');
                          }}
                          style={[styles.serverChip, active && styles.serverChipActive]}
                        >
                          <Text
                            style={[
                              styles.serverChipText,
                              active && styles.serverChipTextActive,
                            ]}
                          >
                            {src.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  nativeWrap: {
    flex: 1,
    backgroundColor: '#000000',
    position: 'relative',
  },
  videoView: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  gestureRow: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
  },
  gestureHalf: {
    flex: 1,
  },
  seekFlashWrap: {
    position: 'absolute',
    top: '50%',
    marginTop: -36,
  },
  seekFlashLeft: {
    left: '16%',
  },
  seekFlashRight: {
    right: '16%',
  },
  seekFlashCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  seekFlashText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  lockOverlayWrap: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 38,
  },
  unlockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 24,
  },
  unlockPillText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  inPlayerOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  hudTopGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  hudTopLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 10,
    minWidth: 0,
  },
  hudIconBtn: {
    padding: 4,
  },
  hudTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  hudTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  verifyHudPill: {
    borderWidth: 1,
  },
  verifyBadgeVerified: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderColor: 'rgba(34, 197, 94, 0.5)',
  },
  verifyBadgePartial: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  verifyBadgeMismatch: {
    backgroundColor: 'rgba(101, 163, 13, 0.24)',
    borderColor: 'rgba(239, 68, 68, 0.72)',
  },
  verifyTextVerified: {
    color: '#4ADE80',
  },
  verifyTextPartial: {
    color: '#FBBF24',
  },
  verifyTextMismatch: {
    color: '#FCA5A5',
  },
  hudSubtitle: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  hudTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  grabDotBadge: {
    backgroundColor: '#65A30D',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabDotBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  hudPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  centerControlsLayer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 72,
  },
  nfSeekBtn: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  nfSeekNumWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 3,
  },
  nfSeekNum: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  nfPlayBtn: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudBottomGradient: {
    paddingTop: 28,
    gap: 8,
  },
  seekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  timeText: {
    color: '#F5F5F5',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    minWidth: 54,
    textAlign: 'center',
  },
  seekTrackWrap: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    position: 'relative',
  },
  seekTrackBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    overflow: 'hidden',
  },
  seekTrackFill: {
    height: '100%',
    backgroundColor: '#65A30D',
  },
  seekThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#65A30D',
    marginLeft: -7,
    top: 7,
  },
  seekThumbActive: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -9,
    top: 5,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  scrubPreviewPill: {
    position: 'absolute',
    top: -26,
    backgroundColor: 'rgba(20, 20, 20, 0.94)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#444444',
  },
  scrubPreviewText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  nfActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    flexGrow: 1,
    paddingTop: 2,
    gap: 4,
  },
  nfActionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  nfActionLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  subtitleOverlay: {
    position: 'absolute',
    bottom: 24,
    left: 24,
    right: 24,
    alignItems: 'center',
  },
  subtitleOverlayRaised: {
    bottom: 86,
  },
  subtitleBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 4,
    maxWidth: '88%',
  },
  subtitleBoxCompact: {
    maxWidth: '64%',
    paddingVertical: 3,
  },
  subtitleText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.95)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  subtitleTextCompact: {
    fontSize: 13,
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 40,
  },
  sheetCard: {
    width: '92%',
    maxWidth: 640,
    maxHeight: '86%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#303030',
    alignItems: 'center',
    gap: 16,
  },
  sheetColumns: {
    flexDirection: 'row',
    width: '100%',
    maxHeight: 220,
  },
  sheetCol: {
    flex: 1,
    paddingHorizontal: 12,
  },
  sheetDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: '#2E2E2E',
  },
  sheetScroll: {
    maxHeight: 175,
  },
  sheetHeading: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
  sheetOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },
  sheetOptionRowActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.16)',
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  sheetCheckSlot: {
    width: 18,
    alignItems: 'center',
  },
  sheetOptionText: {
    color: '#B3B3B3',
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  sheetOptionTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sheetCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactSheet: {
    width: '88%',
    maxWidth: 520,
    backgroundColor: '#161616',
    borderRadius: 12,
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    gap: 12,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  speedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  speedPill: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#262626',
  },
  speedPillActive: {
    backgroundColor: '#65A30D',
  },
  speedPillText: {
    color: '#D4D4D4',
    fontSize: 13,
    fontWeight: '700',
  },
  speedPillTextActive: {
    color: '#FFFFFF',
  },
  epGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  epBtn: {
    width: 52,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#262626',
    alignItems: 'center',
  },
  epBtnActive: {
    backgroundColor: '#65A30D',
  },
  epBtnText: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '700',
  },
  epBtnTextActive: {
    color: '#FFFFFF',
  },
  serversSheet: {
    width: '92%',
    maxWidth: 620,
    maxHeight: '85%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    gap: 8,
  },
  mirrorHint: {
    color: '#A3A3A3',
    fontSize: 12,
  },
  serversScroll: {
    maxHeight: 210,
  },
  sectionSubLabel: {
    color: '#E5E5E5',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  serverChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#242424',
  },
  serverChipWithDot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  serverStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  serverChipActive: {
    backgroundColor: '#65A30D',
  },
  serverChipOffline: {
    opacity: 0.65,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  serverChipText: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
  },
  serverChipTextOffline: {
    color: '#FCA5A5',
  },
  serverChipTextActive: {
    color: '#FFFFFF',
  },
  providerStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#1E1E1E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
  },
  providerStatusText: {
    color: '#E5E5E5',
    fontSize: 11.5,
    fontWeight: '600',
  },
  qualitySubText: {
    color: '#A3A3A3',
    fontSize: 11,
    marginTop: 2,
  },
  allServersQualityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#242424',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3A3A3A',
  },
  allServersQualityBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  qualityServerRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: 8,
  },
  qualityBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#2A2A2A',
    maxWidth: '48%',
    alignItems: 'flex-end',
  },
  qualityBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  sheetHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  subActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#262626',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#404040',
  },
  subActionChipText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  openSubsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#65A30D',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 8,
  },
  openSubsBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  openSubsActivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.35)',
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  openSubsActivePillText: {
    color: '#86EFAC',
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },
  openSubsRowBadge: {
    backgroundColor: 'rgba(101, 163, 13, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(101, 163, 13, 0.45)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  openSubsRowBadgeText: {
    color: '#FCA5A5',
    fontSize: 10,
    fontWeight: '700',
  },
  subCustomizeCard: {
    width: '92%',
    maxWidth: 640,
    maxHeight: '92%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    gap: 8,
  },
  subHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subBackBtn: {
    padding: 2,
  },
  subCustomizeHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subResetBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#262626',
  },
  subResetBtnText: {
    color: '#E5E5E5',
    fontSize: 11,
    fontWeight: '700',
  },
  subDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#65A30D',
  },
  subDoneBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  subPreviewBanner: {
    backgroundColor: '#000000',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2A2A2A',
  },
  subPreviewSample: {
    fontWeight: '700',
    textAlign: 'center',
  },
  subCustomizeScroll: {
    flexShrink: 1,
  },
  subCustomizeContent: {
    gap: 9,
    paddingBottom: 2,
  },
  subSettingRow: {
    gap: 6,
  },
  subSettingRowSplit: {
    flexDirection: 'row',
    gap: 12,
    flexWrap: 'wrap',
  },
  subSettingHalf: {
    flex: 1,
    minWidth: 200,
    gap: 6,
  },
  subSettingLabel: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '700',
  },
  subColorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  subColorSwatchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  subColorSwatchSelected: {
    borderColor: '#65A30D',
    backgroundColor: '#2F1518',
  },
  subColorSwatch: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  subColorLabel: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    minWidth: 44,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#262626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperStepText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  stepperValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    minWidth: 52,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  openSubsSheet: {
    width: '94%',
    maxWidth: 660,
    maxHeight: '92%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    gap: 8,
  },
  osSearchBar: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  osSearchInput: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#222222',
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 13,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#383838',
  },
  osSearchSubmit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#65A30D',
  },
  osSearchSubmitText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  osLangFilterScroll: {
    flexGrow: 0,
    flexShrink: 0,
    minHeight: 34,
  },
  osLangFilterRow: {
    gap: 6,
    alignItems: 'center',
    paddingVertical: 2,
  },
  osLangChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#242424',
  },
  osLangChipActive: {
    backgroundColor: '#65A30D',
  },
  osLangChipText: {
    color: '#D4D4D4',
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  osLangChipTextActive: {
    color: '#FFFFFF',
  },
  osCenterState: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  osStateText: {
    color: '#B3B3B3',
    fontSize: 13,
    textAlign: 'center',
  },
  osResultList: {
    flexShrink: 1,
    maxHeight: 210,
  },
  osResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#262626',
    gap: 10,
  },
  osResultRowActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.12)',
  },
  osResultMeta: {
    flex: 1,
    gap: 2,
  },
  osResultLang: {
    color: '#84CC16',
    fontSize: 11,
    fontWeight: '700',
  },
  osResultFile: {
    color: '#F5F5F5',
    fontSize: 12,
    fontWeight: '500',
  },
  resumedBannerWrap: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 8,
    backgroundColor: 'rgba(18, 18, 18, 0.88)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#404040',
  },
  resumedBannerText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  slowServerPillWrap: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(18, 18, 18, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#65A30D',
  },
  speedHoldPillWrap: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(18, 18, 18, 0.9)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(101, 163, 13, 0.7)',
  },
  speedHoldPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  swipeHudWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    zIndex: 12,
  },
  swipeHudLeftSide: {
    left: 28,
  },
  swipeHudRightSide: {
    right: 28,
  },
  swipeHudCard: {
    minWidth: 54,
    backgroundColor: 'rgba(18, 18, 18, 0.86)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 8,
  },
  swipeBarTrack: {
    width: 6,
    height: 110,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  swipeBarFill: {
    width: '100%',
    borderRadius: 3,
    backgroundColor: '#65A30D',
  },
  swipeHudPercent: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  verifyBackdrop: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  verifySheetCard: {
    width: '94%',
    maxWidth: 700,
    maxHeight: '94%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#303030',
    gap: 8,
  },
  verifyHeaderTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  verifyHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  verifyScroll: {
    flexShrink: 1,
  },
  verifyScrollContent: {
    gap: 8,
    paddingBottom: 2,
  },
  verifyVerdictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#1B1B1B',
    borderLeftWidth: 3,
  },
  verifyVerdictVerified: {
    borderLeftColor: '#22C55E',
    backgroundColor: 'rgba(34, 197, 94, 0.08)',
  },
  verifyVerdictPartial: {
    borderLeftColor: '#F59E0B',
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
  },
  verifyVerdictMismatch: {
    borderLeftColor: '#65A30D',
    backgroundColor: 'rgba(101, 163, 13, 0.12)',
  },
  verifyVerdictLeft: {
    flex: 1,
    gap: 1,
  },
  verifyVerdictTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  verifyVerdictSummary: {
    color: '#D4D4D4',
    fontSize: 11.5,
    lineHeight: 15,
  },
  verifyRuntimePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    flexShrink: 0,
  },
  verifyRuntimePillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  verifyColumnsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  verifyColCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#1A1A1A',
    borderRadius: 8,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2B2B2B',
    gap: 5,
  },
  verifyCardLabel: {
    color: '#8C8C8C',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 1,
  },
  verifyKVRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  verifyK: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '600',
    width: 62,
  },
  verifyV: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
    flex: 1,
  },
  verifyVMuted: {
    color: '#D4D4D4',
    fontSize: 11.5,
    fontWeight: '500',
    flex: 1,
  },
  verifyQuickRow: {
    gap: 5,
  },
  verifyQuickScroll: {
    gap: 7,
    alignItems: 'center',
  },
  verifyMirrorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#202020',
    borderWidth: 1,
    borderColor: '#2E2E2E',
  },
  verifyMirrorChipActive: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
});
