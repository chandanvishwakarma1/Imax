import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { RefreshCw, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { WebView, WebViewNavigation } from 'react-native-webview';

interface VideoPlayerModalProps {
  visible: boolean;
  onClose: () => void;
  mediaType: 'movie' | 'tv';
  contentId: number;
  season?: number;
  episode?: number;
  title?: string;
}

const VIDEO_SOURCES = [
  { id: 'zxc', name: 'Server 1', domain: 'https://zxcstream.com/watch' },
  { id: 'vidzen', name: 'Server 7', domain: 'https://vidzen.fun' }, //2
  { id: 'videasy', name: 'Server 8', domain: 'https://videasy.xyz' }, //3
  { id: 'vaplyer', name: 'Server 9', domain: 'https://peachify.net/embed' }, //4
  { id: 'cinemaos', name: 'Server 2', domain: 'https://cinemaos.tech/player' },
  { id: 'vidlux', name: 'Server3', domain: 'https://vidlux.xyz/embed' },
  { id: 'vidsrcfyi', name: 'Server 4', domain: 'https://vidsrc.fyi/embed' },
  { id: 'vidluxsite', name: 'Server 5', domain: 'https://vidlux.site/embed' },
  { id: 'vidsrcsbs', name: 'Server 6', domain: 'https://vidsrc.sh/embed' },
];

export default function VideoPlayerModal({
  visible,
  onClose,
  mediaType,
  contentId,
  season = 1,
  episode = 1,
  title = 'Now Playing',
}: VideoPlayerModalProps) {
  const insets = useSafeAreaInsets();
  const [selectedSource, setSelectedSource] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const webViewRef = useRef<WebView<object>>(null);
  const [hasError, setHasError] = useState(false);
  const [failedCount, setFailedCount] = useState(0);



  useEffect(() => {
    if (visible) {
      activateKeepAwakeAsync().catch(() => { });
    } else {
      deactivateKeepAwake().catch(() => { });
    }
    return () => {
      deactivateKeepAwake().catch(() => { });
    };
  }, [visible]);

  const playerUrl = useMemo(() => {
    const base = VIDEO_SOURCES[selectedSource].domain;
    const isCinemaOS = base.toLowerCase().includes('cinemaos');
    if (mediaType === 'tv') {
      return isCinemaOS
        ? `${base}/${contentId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=E50914&autoplay=true`
        : `${base}/tv/${contentId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=E50914&autoplay=true`;
    }
    return isCinemaOS
      ? `${base}/${contentId}?overlay=true&color=E50914&autoplay=true`
      : `${base}/movie/${contentId}?overlay=true&color=E50914&autoplay=true`;
  }, [selectedSource, mediaType, contentId, season, episode]);

  const switchToNextSource = () => {
    setHasError(false);
    setIsLoading(true);
    setSelectedSource((prev) => (prev + 1) % VIDEO_SOURCES.length);
  };

  // Reset error when the user manually switches servers or URL changes
  useEffect(() => {
    setHasError(false);
    console.log(`[Player] Loading Server ${selectedSource + 1}:`, playerUrl);
    setIsLoading(true);
  }, [playerUrl]);

  useEffect(() => {
  if (visible) {
    setFailedCount(0);
    setSelectedSource(0);
  }
}, [visible, contentId, season, episode]);

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    try {
      const currentDomain = new URL(playerUrl).hostname;
      if (navState.url && !navState.url.includes(currentDomain) && navState.url !== 'about:blank') {
        webViewRef.current?.stopLoading();
      }
    } catch {
      // Ignore malformed URLs
    }
  };
  const handleWebViewError = (description: string) => {
  console.warn(`Server ${selectedSource + 1} error:`, description);
  setIsLoading(false);

  if (failedCount < VIDEO_SOURCES.length - 1) {
    setFailedCount((prev) => prev + 1);
    setSelectedSource((prev) => (prev + 1) % VIDEO_SOURCES.length);
  }
};
  const handleShouldStartLoad = (request: { url: string }) => {
    try {
      const currentDomain = new URL(playerUrl).hostname;
      const targetDomain = new URL(request.url).hostname;
      // Allow same domain or blank/data URLs; block random ad popups
      if (request.url === 'about:blank' || targetDomain.includes(currentDomain)) {
        return true;
      }
      return false;
    } catch {
      return true;
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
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
                  onPress={() => setSelectedSource(index)}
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
          {/* <WebView<object>
            key={playerUrl}
            ref={webViewRef}
            source={{ uri: playerUrl }}
            originWhitelist={['*']}
            domStorageEnabled
            javaScriptEnabled
            allowsInlineMediaPlayback
            style={styles.webview}
            onLoadStart={() => setIsLoading(true)}
            onLoadEnd={() => setIsLoading(false)}
            onNavigationStateChange={handleNavigationStateChange}
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            userAgent="Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
            androidLayerType="hardware"
          /> */}
          <WebView
            key={playerUrl}
            ref={webViewRef}
            source={{ uri: playerUrl }}
            originWhitelist={['*']}
            domStorageEnabled
            javaScriptEnabled
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            androidLayerType="hardware"
            style={styles.webview}
            onLoadStart={() => setIsLoading(true)}
            onLoadEnd={() => setIsLoading(false)}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onError={(e) => {
              console.warn('WebView error:', e.nativeEvent.description);
              handleWebViewError(e.nativeEvent.description)
              setIsLoading(false);
            }}
            renderError={(_, errorCode, errorDesc) => (
              <View style={styles.errorOverlay}>
                <Text style={styles.errorTitle}>Server timed out ({errorCode})</Text>
                <Text style={styles.errorSubtitle}>{errorDesc}</Text>
                <Pressable
                  style={styles.retryButton}
                  onPress={() =>
                    setSelectedSource((prev) => (prev + 1) % VIDEO_SOURCES.length)
                  }
                >
                  <Text style={styles.retryButtonText}>Try Next Server</Text>
                </Pressable>
              </View>
            )}
          />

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
        </View>
      </View>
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
    marginRight: 12,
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
    gap: 14,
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
