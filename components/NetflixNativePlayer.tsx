import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';
import {
  OpenSubtitleResult,
  OpenSubtitlesSearchParams,
  searchOpenSubtitles,
} from '@/api/openSubtitles';
import type { ResolvedAnimeSource } from '@/constants/videoSources';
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
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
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
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Server,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Unlock,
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
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  | 'episodes'
  | 'servers';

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
  mirrorIndex: number;
  sources: ResolvedAnimeSource[];
  activeSourceIndex: number;
  grabbedCount: number;
  openSubtitlesContext?: OpenSubtitlesSearchParams;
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
  mirrorIndex,
  sources,
  activeSourceIndex,
  grabbedCount,
  openSubtitlesContext,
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
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockNoticeVisible, setUnlockNoticeVisible] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [isPlaying, setIsPlaying] = useState(true);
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

  useEffect(() => {
    onSaveProgressRef.current = onSaveProgress;
  }, [onSaveProgress]);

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

  const playerContentType =
    stream.format === 'dash'
      ? 'dash'
      : stream.format === 'hls'
        ? 'hls'
        : 'auto';

  const player = useVideoPlayer(
    {
      uri: stream.url,
      headers: stream.headers,
      contentType: playerContentType,
    },
    (instance) => {
      instance.loop = false;
      instance.timeUpdateEventInterval = 0.25;
      instance.playbackRate = playbackSpeed;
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
        onReady();
      } else if (payload.status === 'loading') {
        onLoading();
      } else if (payload.status === 'error') {
        onStreamError(payload.error?.message || 'Direct stream playback failed.');
      }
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
        player={player}
        style={styles.videoView}
        nativeControls={false}
        contentFit={contentFit}
        surfaceType="textureView"
        useExoShutter
        allowsPictureInPicture
      />

      <View style={styles.gestureRow}>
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

      {isHolding2x && (
        <View
          pointerEvents="none"
          style={[styles.speedHoldPillWrap, { top: Math.max(insets.top, 14) + 12 }]}
        >
          <FastForward size={14} color="#E50914" />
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
                <Download size={13} color={grabbedCount > 0 ? '#E50914' : '#FFFFFF'} />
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

            <View style={styles.nfActionRow}>
              <Pressable
                onPress={() => setActiveSheet('speed')}
                style={styles.nfActionItem}
              >
                <Gauge size={18} color="#FFFFFF" />
                <Text style={styles.nfActionLabel}>Speed ({playbackSpeed}x)</Text>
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
            </View>
          </LinearGradient>
        </View>
      )}

      {activeSheet === 'audioSubs' && (
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.sheetColumns}>
              <View style={styles.sheetCol}>
                <Text style={styles.sheetHeading}>Audio</Text>
                {audioOptions.map((opt) => {
                  const selected = activeAudioId === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        onSelectAudio(opt.id);
                        setActiveSheet('none');
                      }}
                      style={styles.sheetOptionRow}
                    >
                      <View style={styles.sheetCheckSlot}>
                        {selected && <Check size={16} color="#E50914" />}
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

                <ScrollView style={styles.sheetScroll}>
                  <Pressable
                    onPress={() => {
                      onSelectSubtitle(null);
                      setActiveSheet('none');
                    }}
                    style={styles.sheetOptionRow}
                  >
                    <View style={styles.sheetCheckSlot}>
                      {!ccEnabled && <Check size={16} color="#E50914" />}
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
                          {selected && <Check size={16} color="#E50914" />}
                        </View>
                        <Text
                          style={[
                            styles.sheetOptionText,
                            selected && styles.sheetOptionTextSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {sub.label || sub.language.toUpperCase()}
                        </Text>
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
                <ActivityIndicator color="#E50914" size="small" />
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
                      {isActive && <Check size={16} color="#E50914" />}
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

      {activeSheet === 'servers' && (
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveSheet('none')}
        >
          <Pressable style={styles.serversSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetHeading}>Mirrors & Servers</Text>
              <Pressable onPress={() => setActiveSheet('none')} hitSlop={8}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>
            <Text style={styles.mirrorHint}>
              Mirrors switch between backup CDN streams for the same episode if one buffers.
            </Text>
            <ScrollView style={styles.serversScroll}>
              {streams.length > 0 && (
                <>
                  <Text style={styles.sectionSubLabel}>
                    imax Direct Mirrors (Native Player)
                  </Text>
                  <View style={styles.chipWrap}>
                    {streams.map((s, idx) => {
                      const active = mirrorIndex === idx;
                      return (
                        <Pressable
                          key={`${s.url}-${idx}`}
                          onPress={() => {
                            onSelectMirror(idx);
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
                            Mirror {idx + 1} ({s.server || s.quality || s.provider || 'CDN'})
                          </Text>
                        </Pressable>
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
          </Pressable>
        </Pressable>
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
    gap: 12,
    marginRight: 12,
  },
  hudIconBtn: {
    padding: 4,
  },
  hudTitleWrap: {
    flex: 1,
  },
  hudTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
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
    gap: 8,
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
    backgroundColor: '#E50914',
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
    backgroundColor: '#E50914',
  },
  seekThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#E50914',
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
    paddingTop: 2,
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
    backgroundColor: '#E50914',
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
    backgroundColor: '#E50914',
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
  serverChipActive: {
    backgroundColor: '#E50914',
  },
  serverChipText: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
  },
  serverChipTextActive: {
    color: '#FFFFFF',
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
    backgroundColor: '#E50914',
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
    backgroundColor: '#E50914',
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
    borderColor: '#E50914',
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
    backgroundColor: '#E50914',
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
    backgroundColor: '#E50914',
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
    backgroundColor: 'rgba(229, 9, 20, 0.12)',
  },
  osResultMeta: {
    flex: 1,
    gap: 2,
  },
  osResultLang: {
    color: '#E50914',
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
    borderColor: 'rgba(229, 9, 20, 0.7)',
  },
  speedHoldPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
