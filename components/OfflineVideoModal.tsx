import { ContentItem } from '@/api/getProviders';
import { useLibrary } from '@/hooks/useLibrary';
import { HlsOutputMode } from '@/utils/hlsDownloader';
import {
  getResumePositionSec,
  hydratePlaybackProgress,
  PlaybackIdentity,
  savePlaybackProgress,
} from '@/utils/playbackProgress';
import { useVideoPlayer, VideoView } from 'expo-video';
import { HardDrive, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface OfflineVideoModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  localUri: string;
  localFormat?: HlsOutputMode;
  sizeLabel?: string;
  item?: ContentItem;
  season?: number;
  episode?: number;
}

type BodyProps = Omit<OfflineVideoModalProps, 'visible'>;

function OfflinePlayerBody({
  onClose,
  title,
  localUri,
  localFormat = 'm3u8',
  sizeLabel,
  item,
  season,
  episode,
}: BodyProps) {
  const insets = useSafeAreaInsets();
  const { updateWatchProgress } = useLibrary();
  const [isBuffering, setIsBuffering] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const identity = useMemo<PlaybackIdentity>(
    () => ({
      mediaType: item?.media_type ?? 'movie',
      contentId: item?.id,
      anilistId: item?.anilist_id,
      malId: item?.mal_id,
      season,
      episode,
      localUri,
    }),
    [item?.media_type, item?.id, item?.anilist_id, item?.mal_id, season, episode, localUri]
  );

  const hasReadyRef = useRef(false);
  const didSeekRef = useRef(false);
  const latestPosRef = useRef({ currentTime: 0, duration: 0 });
  const lastSaveTickRef = useRef(0);
  const lastLibSyncRef = useRef(0);

  const player = useVideoPlayer(
    {
      uri: localUri,
      contentType: localFormat === 'm3u8' ? 'hls' : 'auto',
    },
    (instance) => {
      instance.loop = false;
      instance.timeUpdateEventInterval = 1;
      instance.play();
    }
  );

  useEffect(() => {
    let cancelled = false;
    const persistCurrent = (flush: boolean, completed = false) => {
      if (!hasReadyRef.current || !didSeekRef.current) return;
      const { currentTime, duration } = latestPosRef.current;
      savePlaybackProgress(identity, currentTime, duration, { flush, completed });
      if (item && (flush || completed || Date.now() - lastLibSyncRef.current >= 15000)) {
        lastLibSyncRef.current = Date.now();
        updateWatchProgress(item, {
          season,
          episode,
          positionSec: currentTime,
          durationSec: duration,
          completed,
        });
      }
    };

    const tryInitialSeek = () => {
      if (!hasReadyRef.current || didSeekRef.current) return;
      hydratePlaybackProgress().then(() => {
        if (cancelled || didSeekRef.current) return;
        didSeekRef.current = true;
        const resumeSec = getResumePositionSec(identity);
        const dur =
          typeof player.duration === 'number' && player.duration > 0 ? player.duration : 0;
        if (resumeSec > 5 && (dur <= 0 || resumeSec < dur - 8)) {
          Reflect.set(player, 'currentTime', resumeSec);
          latestPosRef.current = { currentTime: resumeSec, duration: dur };
        }
      });
    };

    const statusSub = player.addListener('statusChange', (payload) => {
      if (payload.status === 'readyToPlay') {
        setIsBuffering(false);
        setErrorMessage(null);
        hasReadyRef.current = true;
        if (typeof player.duration === 'number' && player.duration > 0) {
          latestPosRef.current.duration = player.duration;
        }
        tryInitialSeek();
      } else if (payload.status === 'loading') {
        setIsBuffering(true);
      } else if (payload.status === 'error') {
        setIsBuffering(false);
        setErrorMessage(
          payload.error?.message || 'Could not play this local offline file.'
        );
      }
    });

    const playSub = player.addListener('playingChange', (payload) => {
      if (!payload.isPlaying) persistCurrent(true);
    });

    const timeSub = player.addListener('timeUpdate', (payload) => {
      const dur =
        typeof player.duration === 'number' && player.duration > 0
          ? player.duration
          : latestPosRef.current.duration;
      latestPosRef.current = { currentTime: payload.currentTime, duration: dur };
      const now = Date.now();
      if (now - lastSaveTickRef.current >= 4000) {
        lastSaveTickRef.current = now;
        persistCurrent(false);
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      const dur =
        latestPosRef.current.duration ||
        (typeof player.duration === 'number' ? player.duration : 0);
      latestPosRef.current = { currentTime: dur, duration: dur };
      persistCurrent(true, true);
    });

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        persistCurrent(true);
      }
    });

    return () => {
      cancelled = true;
      persistCurrent(true);
      statusSub.remove();
      playSub.remove();
      timeSub.remove();
      endSub.remove();
      appSub.remove();
    };
  }, [player, identity, item, season, episode, updateWatchProgress]);

  const formatTag =
    localFormat === 'ts'
      ? 'COMPILED .TS'
      : localFormat === 'mp4'
        ? 'OFFLINE MP4'
        : 'LOCAL HLS';

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.titleCol}>
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.badgeRow}>
            <View style={styles.offlineBadge}>
              <HardDrive size={11} color="#4ADE80" />
              <Text style={styles.offlineBadgeText}>OFFLINE</Text>
            </View>
            <Text style={styles.metaText}>
              {formatTag}
              {sizeLabel ? ` • ${sizeLabel}` : ''}
            </Text>
          </View>
        </View>
        <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
          <X size={24} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={styles.videoWrap}>
        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls
          useExoShutter
          fullscreenOptions={{ enable: true }}
        />

        {isBuffering && !errorMessage && (
          <View pointerEvents="none" style={styles.overlay}>
            <ActivityIndicator size="large" color="#E50914" />
          </View>
        )}

        {errorMessage && (
          <View style={styles.overlay}>
            <Text style={styles.errorTitle}>Offline Playback Error</Text>
            <Text style={styles.errorText}>{errorMessage}</Text>
            <Pressable onPress={onClose} style={styles.doneBtn}>
              <Text style={styles.doneBtnText}>Close</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

export default function OfflineVideoModal({
  visible,
  onClose,
  title,
  localUri,
  localFormat = 'm3u8',
  sizeLabel,
  item,
  season,
  episode,
}: OfflineVideoModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && !!localUri && (
        <OfflinePlayerBody
          key={localUri}
          onClose={onClose}
          title={title}
          localUri={localUri}
          localFormat={localFormat}
          sizeLabel={sizeLabel}
          item={item}
          season={season}
          episode={episode}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#0D0D0D',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#242424',
  },
  titleCol: {
    flex: 1,
    marginRight: 12,
  },
  titleText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(34, 197, 94, 0.45)',
  },
  offlineBadgeText: {
    color: '#4ADE80',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  metaText: {
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '600',
  },
  closeBtn: {
    padding: 4,
  },
  videoWrap: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
  },
  video: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  errorText: {
    color: '#B3B3B3',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  doneBtn: {
    marginTop: 8,
    backgroundColor: '#E50914',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
