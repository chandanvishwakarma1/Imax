import { ContentItem } from '@/api/getProviders';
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
import { resolvePlayerUrl, VIDEO_SOURCES } from '@/constants/videoSources';
import {
  attachNativeStreamGrabber,
  buildHeadersFromNativeEvent,
  isNativeStreamGrabberAvailable,
  subscribeNativeInterceptedStreams,
} from '@/utils/nativeStreamGrabber';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Download, RefreshCw, ShieldAlert, ShieldCheck, ShieldOff, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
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

interface VideoPlayerModalProps {
  visible: boolean;
  onClose: () => void;
  mediaType: 'movie' | 'tv';
  contentId: number;
  season?: number;
  episode?: number;
  title?: string;
  item?: ContentItem;
}

type SessionProps = Omit<VideoPlayerModalProps, 'visible'>;

function VideoPlayerSession({
  onClose,
  mediaType,
  contentId,
  season = 1,
  episode = 1,
  title = 'Now Playing',
  item,
}: SessionProps) {
  const insets = useSafeAreaInsets();
  const [selectedSource, setSelectedSource] = useState(0);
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

  useEffect(() => {
    activateKeepAwakeAsync().catch(() => {});
    return () => {
      deactivateKeepAwake().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!blockedToast) return;
    const timer = setTimeout(() => {
      setBlockedToast(null);
    }, 1900);
    return () => clearTimeout(timer);
  }, [blockedToast]);

  const playerUrl = useMemo(
    () =>
      resolvePlayerUrl(
        VIDEO_SOURCES[selectedSource] ?? VIDEO_SOURCES[0],
        mediaType,
        contentId,
        season,
        episode
      ),
    [selectedSource, mediaType, contentId, season, episode]
  );

  const playerOrigin = useMemo(() => {
    try {
      return new URL(playerUrl).origin;
    } catch {
      return '';
    }
  }, [playerUrl]);

  const hasNativeGrabber = isNativeStreamGrabberAvailable();
  const grabberSessionId = `player_${mediaType}_${contentId}_${season}_${episode}_${selectedSource}`;
  const grabberNativeId = `imax_player_${grabberSessionId}`;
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
        title,
        name: mediaType === 'tv' ? title : undefined,
        overview: '',
        poster_path: '',
        vote_average: 0,
        vote_count: 0,
        genre_ids: [],
        media_type: mediaType,
      },
    [item, contentId, title, mediaType]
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
  }, [
    hasNativeGrabber,
    grabberSessionId,
    grabberNativeId,
    playerOrigin,
    captureStream,
  ]);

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
    setIsLoading(true);
    setGrabbedStreams([]);
    setDetectedIframes([]);
    setGrabberVisible(false);
    setSelectedSource(index);
  };

  useEffect(() => {
  console.log(`[${VIDEO_SOURCES[selectedSource].name}] Player URL:`, playerUrl);
}, [playerUrl, selectedSource]);


  const switchToNextSource = () => {
    setHasError(false);
    setIsLoading(true);
    setGrabbedStreams([]);
    setDetectedIframes([]);
    setSelectedSource((prev) => (prev + 1) % VIDEO_SOURCES.length);
  };

  const handleWebViewError = (description: string) => {
    console.warn(`Server ${selectedSource + 1} error:`, description);
    if (failedCount < VIDEO_SOURCES.length - 1) {
      setFailedCount((prev) => prev + 1);
      setHasError(false);
      setIsLoading(true);
      setGrabbedStreams([]);
      setDetectedIframes([]);
      setSelectedSource((prev) => (prev + 1) % VIDEO_SOURCES.length);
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
    webViewRef.current?.injectJavaScript(TRIGGER_GRABBER_RESCAN_SCRIPT);
    setGrabberVisible(true);
  };

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.topBar}>
        <View style={styles.titleCol}>
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
          {mediaType === 'tv' && (
            <Text style={styles.episodeText}>
              S{season} • E{episode}
            </Text>
          )}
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
              redirectBlockerEnabled ? styles.shieldBtnActive : styles.shieldBtnPaused,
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
                redirectBlockerEnabled ? styles.shieldTextActive : styles.shieldTextPaused,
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
          {VIDEO_SOURCES.map((source, index) => {
            const active = selectedSource === index;
            return (
              <Pressable
                key={source.id}
                style={[styles.sourceButton, active && styles.activeButton]}
                onPress={() => selectSource(index)}
              >
                <Text style={[styles.buttonText, active && styles.activeButtonText]}>
                  {source.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.playerContainer}>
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
            if (redirectBlockerEnabledRef.current && !isAllowedNavigationUrl(nav.url, playerUrl)) {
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

        {blockedToast && (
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
              {VIDEO_SOURCES[selectedSource].name} timed out or could not be reached.
            </Text>
            <Pressable style={styles.retryButton} onPress={switchToNextSource}>
              <Text style={styles.retryButtonText}>Try Next Server</Text>
            </Pressable>
          </View>
        )}

        {isLoading && (
          <View style={styles.loader}>
            <ActivityIndicator size="large" color="#E50914" />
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
          serverName={VIDEO_SOURCES[selectedSource].name}
          mediaType={mediaType}
          contentId={contentId}
          season={season}
          episode={episode}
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

export default function VideoPlayerModal({
  visible,
  onClose,
  mediaType,
  contentId,
  season = 1,
  episode = 1,
  title = 'Now Playing',
  item,
}: VideoPlayerModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && (
        <VideoPlayerSession
          key={`${mediaType}-${contentId}-${season}-${episode}`}
          onClose={onClose}
          mediaType={mediaType}
          contentId={contentId}
          season={season}
          episode={episode}
          title={title}
          item={item}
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
    backgroundColor: '#E50914',
    borderColor: '#E50914',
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
  },
  sourceButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#222222',
  },
  activeButton: {
    backgroundColor: '#E50914',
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
  loader: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
    paddingHorizontal: 24,
    gap: 10,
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
    backgroundColor: '#E50914',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
