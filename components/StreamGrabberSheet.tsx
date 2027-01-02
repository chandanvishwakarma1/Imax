import { ContentItem } from '@/api/getProviders';
import IdmAddDownloadModal, { IdmPendingTarget } from '@/components/IdmAddDownloadModal';
import { extractHostname, isAllowedNavigationUrl } from '@/constants/redirectBlocker';
import {
  buildStreamGrabberBeforeLoadScript,
  DetectedIframeCandidate,
  DetectedStreamCandidate,
  TRIGGER_GRABBER_RESCAN_SCRIPT,
} from '@/constants/streamGrabber';
import { VIDEO_SOURCES } from '@/constants/videoSources';
import { useDownloadManager } from '@/hooks/useDownloadManager';
import {
  formatDuration,
  GrabbedStreamInspection,
  GrabbedStreamOption,
  inspectGrabbedStream,
} from '@/utils/hlsDownloader';
import { isNativeStreamGrabberAvailable } from '@/utils/nativeStreamGrabber';
import {
  Download,
  Film,
  Layers,
  Link2,
  RefreshCw,
  Search,
  X,
  Zap,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

interface StreamGrabberSheetProps {
  visible: boolean;
  onClose: () => void;
  onRescanPlayer: () => void;
  playerUrl: string;
  serverName: string;
  mediaType: 'movie' | 'tv';
  contentId?: number;
  season?: number;
  episode?: number;
  title: string;
  item?: ContentItem;
  streams: DetectedStreamCandidate[];
  iframes: DetectedIframeCandidate[];
  onStreamCaptured: (candidate: DetectedStreamCandidate) => void;
  onIframeCaptured: (candidate: DetectedIframeCandidate) => void;
  allowServerAutoTest?: boolean;
  refreshModeLabel?: string;
  onRefreshCaptured?: (
    streamUrl: string,
    headers: Record<string, string> | undefined,
    kind: 'hls' | 'mp4'
  ) => void;
  onDownloadStarted?: (jobId: string | null) => void;
}

export default function StreamGrabberSheet({
  visible,
  onClose,
  onRescanPlayer,
  playerUrl,
  serverName,
  mediaType,
  contentId,
  season,
  episode,
  title,
  item,
  streams,
  iframes,
  onStreamCaptured,
  onIframeCaptured,
  allowServerAutoTest = true,
  refreshModeLabel,
  onRefreshCaptured,
  onDownloadStarted,
}: StreamGrabberSheetProps) {
  const { startSmartDownload } = useDownloadManager();

  const [inspections, setInspections] = useState<
    Record<string, { loading: boolean; data?: GrabbedStreamInspection }>
  >({});
  const [scanningIframe, setScanningIframe] = useState<DetectedIframeCandidate | null>(null);
  const [pendingTarget, setPendingTarget] = useState<IdmPendingTarget | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const subWebViewRef = useRef<WebView<object>>(null);
  const inspectedUrlsRef = useRef<Set<string>>(new Set());

  const parentOrigin = useMemo(() => {
    try {
      return new URL(playerUrl).origin;
    } catch {
      return '';
    }
  }, [playerUrl]);

  const getHeadersForStream = useCallback(
    (candidate: DetectedStreamCandidate): Record<string, string> | undefined => {
      if (candidate.capturedHeaders && Object.keys(candidate.capturedHeaders).length > 0) {
        return candidate.capturedHeaders;
      }
      const origin = candidate.pageOrigin || parentOrigin;
      if (!origin) return undefined;
      return {
        Referer: `${origin.replace(/\/+$/, '')}/`,
        Origin: origin.replace(/\/+$/, ''),
      };
    },
    [parentOrigin]
  );

  const visibleStreams = useMemo(
    () =>
      streams.filter((candidate) => {
        if (!candidate.isNativeProbe) return true;
        const state = inspections[candidate.url];
        if (!state || state.loading) return true;
        return Boolean(state.data?.downloadable);
      }),
    [inspections, streams]
  );

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;

    for (const candidate of streams) {
      if (inspectedUrlsRef.current.has(candidate.url)) continue;
      inspectedUrlsRef.current.add(candidate.url);

      const headers = getHeadersForStream(candidate);
      inspectGrabbedStream({ streamUrl: candidate.url, headers })
        .then((res) => {
          if (cancelled) return;
          setInspections((prev) => ({
            ...prev,
            [candidate.url]: { loading: false, data: res },
          }));
        })
        .catch(() => {
          if (cancelled) return;
          setInspections((prev) => ({
            ...prev,
            [candidate.url]: {
              loading: false,
              data: {
                downloadable: false,
                kind: candidate.kind,
                reason: 'Inspection failed',
                options: [],
              },
            },
          }));
        });
    }

    return () => {
      cancelled = true;
    };
  }, [visible, streams, getHeadersForStream]);

  const subFrameScript = useMemo(() => {
    if (!scanningIframe) return '';
    return buildStreamGrabberBeforeLoadScript(extractHostname(scanningIframe.url), {
      includeRedirectBlocker: true,
    });
  }, [scanningIframe]);

  if (!visible) return null;

  const openDownloadDialogFor = (params: {
    url: string;
    kind: 'hls' | 'mp4';
    headers?: Record<string, string>;
    opt?: GrabbedStreamOption;
    insp?: GrabbedStreamInspection;
    sourceName?: string;
  }) => {
    if (onRefreshCaptured) {
      onRefreshCaptured(params.url, params.headers, params.kind);
      onClose();
      return;
    }
    setPendingTarget({
      streamUrl: params.url,
      kind: params.kind,
      headers: params.headers,
      title,
      suggestedFileName:
        title !== '1DM Browser Video'
          ? title
          : params.insp?.suggestedFileName || title,
      qualityTarget: params.opt?.qualityTarget ?? 720,
      estimatedBytes: params.opt?.estimatedBytes ?? params.insp?.estimatedBytes,
      durationSeconds: params.insp?.durationSeconds,
      resumable: params.insp?.resumable,
      sourceName: params.sourceName || `${serverName} Grabber`,
      refererUrl: playerUrl,
      contentId,
      mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      item,
    });
  };

  const handleDownloadOption = (
    candidate: DetectedStreamCandidate,
    opt: GrabbedStreamOption,
    insp?: GrabbedStreamInspection
  ) => {
    openDownloadDialogFor({
      url: opt.url,
      kind: opt.kind,
      headers: getHeadersForStream(candidate),
      opt,
      insp,
    });
  };

  const handleRawDirectDownload = (
    candidate: DetectedStreamCandidate,
    insp?: GrabbedStreamInspection
  ) => {
    openDownloadDialogFor({
      url: candidate.url,
      kind: candidate.kind,
      headers: getHeadersForStream(candidate),
      insp,
    });
  };

  const handleManualPasteDownload = () => {
    const clean = manualUrl.trim();
    if (!/^https?:\/\//i.test(clean)) {
      setManualError('Enter a valid http:// or https:// .m3u8 or .mp4 URL.');
      return;
    }
    setManualError(null);
    const kind: 'hls' | 'mp4' = /\.mp4(\?|$|#)/i.test(clean) ? 'mp4' : 'hls';
    openDownloadDialogFor({
      url: clean,
      kind,
      sourceName: 'Direct Stream URL',
    });
  };

  const handleAutoAllServers = () => {
    if (!contentId || !item) return;
    onClose();
    void startSmartDownload({
      contentId,
      mediaType,
      title,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      quality: '720p',
      sizeLabel: '~800 MB',
      item,
    });
  };

  const handleSubFrameMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data);
      if (payload?.type === 'stream_found' && payload.url) {
        onStreamCaptured({
          url: String(payload.url),
          kind: payload.kind === 'mp4' ? 'mp4' : 'hls',
          via: String(payload.via || 'iframe'),
          pageOrigin:
            typeof payload.pageOrigin === 'string'
              ? payload.pageOrigin
              : scanningIframe?.url,
        });
      } else if (payload?.type === 'iframe_detected' && payload.host && payload.url) {
        onIframeCaptured({
          host: String(payload.host),
          url: String(payload.url),
        });
      }
    } catch {
      // Ignore unrelated postMessages
    }
  };

  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <View style={styles.sheetHeader}>
          <View style={styles.sheetTitleWrap}>
            <Download size={18} color="#84CC16" />
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>
                {refreshModeLabel ? 'Select Fresh Link' : 'Stream Grabber'}
              </Text>
              <Text style={styles.sheetSub} numberOfLines={1}>
                {refreshModeLabel ||
                  `${serverName} • ${visibleStreams.length} video${visibleStreams.length === 1 ? '' : 's'} detected`}
              </Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => {
                onRescanPlayer();
                subWebViewRef.current?.injectJavaScript(TRIGGER_GRABBER_RESCAN_SCRIPT);
              }}
              hitSlop={8}
              style={styles.rescanBtn}
            >
              <RefreshCw size={14} color="#FFFFFF" />
              <Text style={styles.rescanText}>Rescan</Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
              <X size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollBody}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {scanningIframe && (
            <View style={styles.subScannerBox}>
              <View style={styles.subScannerHead}>
                <Text style={styles.subScannerTitle} numberOfLines={1}>
                  Scanning Frame: {scanningIframe.host}
                </Text>
                <Pressable onPress={() => setScanningIframe(null)} hitSlop={8}>
                  <Text style={styles.subScannerClose}>Stop</Text>
                </Pressable>
              </View>
              <Text style={styles.subScannerHint}>
                Tap Play inside the box below if the video does not auto-load — detected streams
                appear above right away.
              </Text>
              <View style={styles.subWebWrap}>
                <WebView
                  key={scanningIframe.url}
                  ref={subWebViewRef}
                  source={{
                    uri: scanningIframe.url,
                    headers: playerUrl ? { Referer: playerUrl } : undefined,
                  }}
                  originWhitelist={['*']}
                  javaScriptEnabled
                  domStorageEnabled
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  mixedContentMode="always"
                  setSupportMultipleWindows
                  javaScriptCanOpenWindowsAutomatically={false}
                  injectedJavaScriptBeforeContentLoaded={subFrameScript}
                  onOpenWindow={() => {}}
                  onShouldStartLoadWithRequest={(req) =>
                    isAllowedNavigationUrl(req.url, scanningIframe.url)
                  }
                  onMessage={handleSubFrameMessage}
                  style={styles.subWeb}
                />
              </View>
            </View>
          )}

          {visibleStreams.length === 0 ? (
            <View style={styles.emptyCard}>
              <Film size={22} color="#A3A3A3" />
              <Text style={styles.emptyTitle}>No Direct Stream Captured Yet</Text>
              <Text style={styles.emptySub}>
                Start playing the video first, then tap Rescan.{' '}
                {isNativeStreamGrabberAvailable()
                  ? 'Native 1DM subresource interception is active across all iframes.'
                  : 'If the player wraps its video inside an external iframe below, tap Scan Frame on it.'}
              </Text>
            </View>
          ) : (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>Detected Video Streams</Text>
              {visibleStreams.map((candidate) => {
                const state = inspections[candidate.url];
                const hostLabel = extractHostname(candidate.url) || candidate.kind.toUpperCase();
                const insp = state?.data;

                return (
                  <View key={candidate.url} style={styles.streamCard}>
                    <View style={styles.streamTop}>
                      <View style={styles.kindBadge}>
                        <Text style={styles.kindBadgeText}>
                          {insp?.kind ? insp.kind.toUpperCase() : candidate.kind.toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.streamHost} numberOfLines={1}>
                          {hostLabel}
                          {candidate.isSubFrame ? '  • Sub-Frame' : ''}
                          {insp?.durationSeconds ? `  • ${formatDuration(insp.durationSeconds)}` : ''}
                        </Text>
                        <Text style={styles.streamUrl} numberOfLines={1}>
                          {candidate.url}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => void Share.share({ message: candidate.url })}
                        hitSlop={8}
                        style={styles.copyIconBtn}
                        accessibilityLabel="Copy or share stream link"
                      >
                        <Link2 size={14} color="#D4D4D4" />
                      </Pressable>
                    </View>

                    {!state || state.loading ? (
                      <View style={styles.inspectRow}>
                        <ActivityIndicator size="small" color="#84CC16" />
                        <Text style={styles.inspectLoadingText}>
                          Checking qualities, headers & file size...
                        </Text>
                      </View>
                    ) : insp && !insp.downloadable ? (
                      <View style={styles.rejectedRow}>
                        <Text style={styles.rejectedText}>
                          Blocked / unsupported: {insp.reason || 'Cannot download'}
                        </Text>
                      </View>
                    ) : insp && insp.options.length > 0 ? (
                      <View style={styles.optionsList}>
                        {insp.options.map((opt) => (
                          <Pressable
                            key={`${opt.url}-${opt.label}`}
                            onPress={() => handleDownloadOption(candidate, opt, insp)}
                            style={({ pressed }) => [
                              styles.optionDownloadRow,
                              pressed && { opacity: 0.85 },
                            ]}
                          >
                            <View style={{ flex: 1, marginRight: 8 }}>
                              <Text style={styles.optionLabel} numberOfLines={1}>
                                {opt.label}
                              </Text>
                              <Text style={styles.optionSubMeta} numberOfLines={1}>
                                {insp.resumable ? 'Resumable (Multi-part)' : 'Direct Stream'}
                                {candidate.capturedHeaders?.Referer ? ' • Auth Headers Ready' : ''}
                              </Text>
                            </View>
                            <View style={styles.optionDlPill}>
                              <Download size={12} color="#FFFFFF" />
                              <Text style={styles.optionDlText}>
                                {onRefreshCaptured ? 'Use Link' : 'Download'}
                              </Text>
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => handleRawDirectDownload(candidate, insp)}
                        style={styles.optionDownloadRow}
                      >
                        <Text style={styles.optionLabel}>Download Stream</Text>
                        <View style={styles.optionDlPill}>
                          <Download size={12} color="#FFFFFF" />
                          <Text style={styles.optionDlText}>
                            {onRefreshCaptured ? 'Use Link' : 'Download'}
                          </Text>
                        </View>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {iframes.length > 0 && (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>Embedded Player Frames</Text>
              {iframes.map((frame) => {
                const isScanningThis = scanningIframe?.url === frame.url;
                return (
                  <View key={frame.url} style={styles.iframeCard}>
                    <Layers size={16} color="#F59E0B" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.iframeHost} numberOfLines={1}>
                        {frame.host}
                      </Text>
                      <Text style={styles.iframeHint} numberOfLines={1}>
                        Cross-origin frame — tap Scan Frame to capture inside it
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => setScanningIframe(frame)}
                      style={[styles.scanFrameBtn, isScanningThis && styles.scanFrameBtnActive]}
                    >
                      <Search size={12} color="#FFFFFF" />
                      <Text style={styles.scanFrameText}>
                        {isScanningThis ? 'Scanning' : 'Scan Frame'}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}

          <View style={styles.fallbackSection}>
            {allowServerAutoTest && Boolean(contentId && item) && (
              <Pressable onPress={handleAutoAllServers} style={styles.autoAllBtn}>
                <Zap size={14} color="#000000" fill="#000000" />
                <Text style={styles.autoAllText}>
                  Test All {VIDEO_SOURCES.length} Servers (Fastest Speed)
                </Text>
              </Pressable>
            )}

            <Text style={styles.manualHeading}>Or Paste .m3u8 / .mp4 Link</Text>
            <View style={styles.manualRow}>
              <TextInput
                value={manualUrl}
                onChangeText={setManualUrl}
                placeholder="https://.../stream.m3u8 or video.mp4"
                placeholderTextColor="#666666"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.manualInput}
              />
              <Pressable onPress={handleManualPasteDownload} style={styles.manualGoBtn}>
                <Download size={16} color="#FFFFFF" />
              </Pressable>
            </View>
            {manualError && <Text style={styles.manualError}>{manualError}</Text>}
          </View>

          <Text style={styles.techNote}>
            {isNativeStreamGrabberAvailable()
              ? 'Native Android shouldInterceptRequest grabber active (captures main + cross-origin iframe streams & cookies). Encrypted #EXT-X-KEY manifests remain unsupported.'
              : 'Running without native interceptor (Expo Go mode). Build/install the custom APK to intercept cross-origin iframe subresources automatically.'}
          </Text>
        </ScrollView>
      </View>

      <IdmAddDownloadModal
        visible={Boolean(pendingTarget)}
        target={pendingTarget}
        onClose={() => setPendingTarget(null)}
        openProgressModalOnStart={Boolean(contentId && item)}
        onStarted={(jobId) => {
          onClose();
          onDownloadStarted?.(jobId);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
    zIndex: 40,
  },
  sheet: {
    maxHeight: '86%',
    backgroundColor: '#121212',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderColor: '#2B2B2B',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#262626',
  },
  sheetTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 8,
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  sheetSub: {
    color: '#A3A3A3',
    fontSize: 11.5,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rescanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#242424',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  rescanText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  scrollBody: {
    padding: 14,
    paddingBottom: 28,
  },
  subScannerBox: {
    backgroundColor: '#181818',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    padding: 10,
    marginBottom: 14,
  },
  subScannerHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  subScannerTitle: {
    flex: 1,
    color: '#FBBF24',
    fontSize: 12.5,
    fontWeight: '700',
  },
  subScannerClose: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '700',
  },
  subScannerHint: {
    color: '#A3A3A3',
    fontSize: 11,
    marginBottom: 8,
  },
  subWebWrap: {
    height: 190,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  subWeb: {
    flex: 1,
    backgroundColor: '#000000',
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: '#171717',
    borderRadius: 10,
    padding: 16,
    marginBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2B2B2B',
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 8,
  },
  emptySub: {
    color: '#9CA3AF',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: 4,
  },
  sectionBlock: {
    marginBottom: 14,
    gap: 8,
  },
  sectionTitle: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  streamCard: {
    backgroundColor: '#171717',
    borderRadius: 10,
    padding: 11,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2D2D2D',
  },
  streamTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 8,
  },
  kindBadge: {
    backgroundColor: 'rgba(101, 163, 13, 0.2)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(101, 163, 13, 0.55)',
  },
  kindBadgeText: {
    color: '#FCA5A5',
    fontSize: 10,
    fontWeight: '800',
  },
  streamHost: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  streamUrl: {
    color: '#737373',
    fontSize: 10.5,
    marginTop: 1,
  },
  inspectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  inspectLoadingText: {
    color: '#A3A3A3',
    fontSize: 11.5,
  },
  rejectedRow: {
    backgroundColor: 'rgba(101, 163, 13, 0.1)',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 6,
  },
  rejectedText: {
    color: '#FCA5A5',
    fontSize: 11.5,
  },
  optionsList: {
    gap: 6,
  },
  optionDownloadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#202020',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 7,
  },
  optionLabel: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
  },
  optionDlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#65A30D',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  optionDlText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  iframeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#171717',
    borderRadius: 9,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2E2E2E',
  },
  iframeHost: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  iframeHint: {
    color: '#8C8C8C',
    fontSize: 11,
    marginTop: 1,
  },
  scanFrameBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#262626',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
  },
  scanFrameBtnActive: {
    backgroundColor: '#65A30D',
  },
  scanFrameText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  fallbackSection: {
    marginTop: 4,
    marginBottom: 12,
    gap: 8,
  },
  autoAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    borderRadius: 8,
  },
  autoAllText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  manualHeading: {
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 4,
  },
  manualRow: {
    flexDirection: 'row',
    gap: 8,
  },
  manualInput: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    borderRadius: 7,
    color: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
  },
  manualGoBtn: {
    width: 42,
    backgroundColor: '#65A30D',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualError: {
    color: '#FCA5A5',
    fontSize: 11.5,
  },
  techNote: {
    color: '#737373',
    fontSize: 11,
    lineHeight: 16,
  },
  copyIconBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#242424',
  },
  optionSubMeta: {
    color: '#8C8C8C',
    fontSize: 10.5,
    marginTop: 2,
  },
});
