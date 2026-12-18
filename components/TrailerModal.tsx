import { VideoInfo } from '@/api/getProviders';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { RefreshCw, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

const { width } = Dimensions.get('window');

interface TrailerModalProps {
  visible: boolean;
  video: VideoInfo | null;
  title?: string;
  onClose: () => void;
}

interface TrailerContentProps {
  video: VideoInfo;
  title: string;
  onClose: () => void;
}

function TrailerContent({ video, title, onClose }: TrailerContentProps) {
  const insets = useSafeAreaInsets();
  const [isLoading, setIsLoading] = useState(true);
  const webViewRef = useRef<WebView<object>>(null);

  useEffect(() => {
    activateKeepAwakeAsync().catch(() => {});
    return () => {
      deactivateKeepAwake().catch(() => {});
    };
  }, []);

  const htmlContent = useMemo(() => {
    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; background: #000; overflow: hidden; }
    iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: #000; }
  </style>
</head>
<body>
  <iframe
    src="https://www.youtube.com/embed/${video.key}?autoplay=1&rel=0&controls=1&modestbranding=1&playsinline=1"
    allow="autoplay; encrypted-media; fullscreen; gyroscope; picture-in-picture"
    allowfullscreen
    referrerpolicy="strict-origin-when-cross-origin">
  </iframe>
</body>
</html>`;
  }, [video.key]);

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
          <Text style={styles.subtitleText} numberOfLines={1}>
            {video.name}
          </Text>
        </View>

        <View style={styles.controls}>
          <Pressable
            onPress={() => {
              setIsLoading(true);
              webViewRef.current?.reload();
            }}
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

      <View style={styles.playerWrap}>
        <View style={styles.playerBox}>
          <WebView<object>
            ref={webViewRef}
            style={styles.webview}
            source={{
              html: htmlContent,
              baseUrl: 'https://www.youtube.com',
            }}
            javaScriptEnabled
            domStorageEnabled
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            originWhitelist={['*']}
            setSupportMultipleWindows={false}
            onLoadStart={() => setIsLoading(true)}
            onLoadEnd={() => setIsLoading(false)}
            userAgent="Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36"
          />
          {isLoading && (
            <View style={styles.loader}>
              <ActivityIndicator size="large" color="#E50914" />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

export default function TrailerModal({
  visible,
  video,
  title = 'Trailer',
  onClose,
}: TrailerModalProps) {
  return (
    <Modal
      visible={visible && Boolean(video)}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && video ? (
        <TrailerContent
          key={video.key}
          video={video}
          title={title}
          onClose={onClose}
        />
      ) : null}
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
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#242424',
  },
  titleCol: {
    flex: 1,
    marginRight: 12,
  },
  titleText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  subtitleText: {
    color: '#A3A3A3',
    fontSize: 12.5,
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
  playerWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  playerBox: {
    width,
    height: Math.round(width * (9 / 16)),
    backgroundColor: '#0A0A0A',
    position: 'relative',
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
});
