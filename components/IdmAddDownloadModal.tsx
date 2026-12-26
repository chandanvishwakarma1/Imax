import { ContentItem } from '@/api/getProviders';
import { useDownloadManager } from '@/hooks/useDownloadManager';
import { useLibrary } from '@/hooks/useLibrary';
import {
  formatBytes,
  formatDuration,
  HlsQualityTarget,
  inspectGrabbedStream,
} from '@/utils/hlsDownloader';
import { formatPublicFolderLabel, isPublicDirectoryAccessible } from '@/utils/publicStorage';
import {
  Clock,
  Download,
  FolderOpen,
  Layers,
  Link2,
  Pause,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface IdmPendingTarget {
  streamUrl: string;
  kind: 'hls' | 'mp4';
  headers?: Record<string, string>;
  title: string;
  suggestedFileName?: string;
  qualityTarget?: HlsQualityTarget;
  estimatedBytes?: number;
  durationSeconds?: number;
  resumable?: boolean;
  sourceName?: string;
  refererUrl?: string;
  contentId?: number;
  mediaType?: 'movie' | 'tv';
  season?: number;
  episode?: number;
  item?: ContentItem;
}

interface IdmAddDownloadModalProps {
  visible: boolean;
  target: IdmPendingTarget | null;
  onClose: () => void;
  onStarted?: (jobId: string | null) => void;
  openProgressModalOnStart?: boolean;
}

const THREAD_CHOICES = [1, 4, 6, 8, 12, 16];

function buildDefaultFileName(target: IdmPendingTarget): string {
  return (
    target.suggestedFileName ||
    `${target.title}${
      target.mediaType === 'tv' && target.season && target.episode
        ? ` S${String(target.season).padStart(2, '0')}E${String(target.episode).padStart(2, '0')}`
        : ''
    }`
  );
}

function IdmAddDownloadBody({
  target,
  onClose,
  onStarted,
  openProgressModalOnStart = false,
}: {
  target: IdmPendingTarget;
  onClose: () => void;
  onStarted?: (jobId: string | null) => void;
  openProgressModalOnStart?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { publicStorageRootUri, publicStorageLabel } = useLibrary();
  const { idmSettings, startGrabbedStreamDownload, choosePhoneStorageFolder } =
    useDownloadManager();

  const [fileName, setFileName] = useState(() => buildDefaultFileName(target));
  const [streamUrl, setStreamUrl] = useState(() => target.streamUrl);
  const [threads, setThreads] = useState(() => idmSettings.defaultThreads || 6);
  const needsMetaProbe =
    target.estimatedBytes === undefined || target.resumable === undefined;
  const [probingMeta, setProbingMeta] = useState(needsMetaProbe);
  const [metaSize, setMetaSize] = useState<number | undefined>(() => target.estimatedBytes);
  const [metaResumable, setMetaResumable] = useState<boolean | undefined>(() => target.resumable);
  const [metaDuration, setMetaDuration] = useState<number | undefined>(
    () => target.durationSeconds
  );

  useEffect(() => {
    if (!needsMetaProbe) return;
    let cancelled = false;
    inspectGrabbedStream({
      streamUrl: target.streamUrl,
      headers: target.headers,
    })
      .then((res) => {
        if (cancelled) return;
        if (res.estimatedBytes) setMetaSize(res.estimatedBytes);
        if (res.resumable !== undefined) setMetaResumable(res.resumable);
        if (res.durationSeconds) setMetaDuration(res.durationSeconds);
        if (res.suggestedFileName && !target.suggestedFileName && !target.title) {
          setFileName(res.suggestedFileName);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProbingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needsMetaProbe, target.headers, target.streamUrl, target.suggestedFileName, target.title]);

  const hasPublicFolder = Boolean(
    publicStorageRootUri && isPublicDirectoryAccessible(publicStorageRootUri)
  );
  const savePathLabel = hasPublicFolder
    ? publicStorageLabel || formatPublicFolderLabel(publicStorageRootUri)
    : 'App Offline Storage (tap to link phone imax folder)';

  const detectedKind: 'hls' | 'mp4' = /\.mp4|\.m4v|\.webm|\.mkv|\.mov/i.test(streamUrl)
    ? 'mp4'
    : target.kind;

  const headerTags: string[] = [];
  if (target.headers?.Referer) headerTags.push('Referer');
  if (target.headers?.Origin) headerTags.push('Origin');
  if (target.headers?.Cookie) headerTags.push('Cookies');
  if (target.headers?.['User-Agent']) headerTags.push('User-Agent');

  const launchDownload = async (startPaused: boolean) => {
    const cleanUrl = streamUrl.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const cleanName = fileName.trim() || target.title || 'IMAX Download';
    onClose();
    const jobId = await startGrabbedStreamDownload({
      contentId: target.contentId,
      mediaType: target.mediaType,
      title: cleanName,
      fileName: cleanName,
      season: target.season,
      episode: target.episode,
      qualityTarget: target.qualityTarget ?? 720,
      sizeLabel: metaSize ? formatBytes(metaSize) : 'Auto',
      estimatedBytes: metaSize,
      resumable: metaResumable,
      item: target.item,
      streamUrl: cleanUrl,
      kind: detectedKind,
      headers: target.headers,
      sourceName: target.sourceName || '1DM Grabber',
      refererUrl: target.refererUrl,
      threads,
      startPaused,
      openModal: openProgressModalOnStart && !startPaused,
    });
    onStarted?.(jobId);
  };

  return (
    <View style={[styles.backdrop, { paddingBottom: Math.max(16, insets.bottom) }]}>
      <View style={styles.dialog}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.logoBadge}>
              <Download size={16} color="#FFFFFF" />
            </View>
            <View>
              <Text style={styles.headerTitle}>Download Options</Text>
              <Text style={styles.headerSub}>
                {detectedKind.toUpperCase()} •{' '}
                {target.qualityTarget ? `${target.qualityTarget}p` : 'Direct Stream'}
              </Text>
            </View>
          </View>
          <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
            <X size={20} color="#A3A3A3" />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.fieldLabel}>File Name</Text>
          <TextInput
            value={fileName}
            onChangeText={setFileName}
            placeholder="Enter file name"
            placeholderTextColor="#666666"
            style={styles.input}
          />

          <View style={styles.urlLabelRow}>
            <Text style={styles.fieldLabel}>Download Link</Text>
            <Pressable
              onPress={() => void Share.share({ message: streamUrl })}
              hitSlop={6}
              style={styles.copyLinkPill}
            >
              <Link2 size={12} color="#E5E5E5" />
              <Text style={styles.copyLinkText}>Share / Copy</Text>
            </Pressable>
          </View>
          <TextInput
            value={streamUrl}
            onChangeText={setStreamUrl}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            style={[styles.input, styles.urlInput]}
          />

          <View style={styles.metaGrid}>
            <View style={styles.metaTile}>
              <Text style={styles.metaKey}>File Size</Text>
              {probingMeta && !metaSize ? (
                <ActivityIndicator size="small" color="#E50914" />
              ) : (
                <Text style={styles.metaVal}>
                  {metaSize ? formatBytes(metaSize) : 'Unknown'}
                </Text>
              )}
            </View>

            <View style={styles.metaTile}>
              <Text style={styles.metaKey}>Resumable</Text>
              <Text
                style={[
                  styles.metaVal,
                  metaResumable === true
                    ? styles.greenText
                    : metaResumable === false
                      ? styles.amberText
                      : undefined,
                ]}
              >
                {metaResumable === true
                  ? 'Yes (Range/HLS)'
                  : metaResumable === false
                    ? 'Single Stream'
                    : 'Checking'}
              </Text>
            </View>

            {metaDuration ? (
              <View style={styles.metaTile}>
                <Text style={styles.metaKey}>Duration</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} color="#D4D4D4" />
                  <Text style={styles.metaVal}>{formatDuration(metaDuration)}</Text>
                </View>
              </View>
            ) : null}
          </View>

          {headerTags.length > 0 && (
            <View style={styles.authBadgeRow}>
              <ShieldCheck size={14} color="#4ADE80" />
              <Text style={styles.authBadgeText}>
                Captured Auth: {headerTags.join(' • ')}
              </Text>
            </View>
          )}

          <Text style={styles.fieldLabel}>Save Destination</Text>
          <Pressable
            onPress={() => void choosePhoneStorageFolder()}
            style={styles.folderRow}
          >
            <FolderOpen size={16} color={hasPublicFolder ? '#4ADE80' : '#E50914'} />
            <Text style={styles.folderText} numberOfLines={1}>
              {savePathLabel}
            </Text>
            <Text style={styles.folderChangeText}>
              {hasPublicFolder ? 'Change' : 'Choose'}
            </Text>
          </Pressable>

          <View style={styles.threadsHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Layers size={14} color="#A3A3A3" />
              <Text style={styles.fieldLabel}>Connections / Parts</Text>
            </View>
            <Text style={styles.threadsValue}>{threads} parallel threads</Text>
          </View>
          <View style={styles.threadsRow}>
            {THREAD_CHOICES.map((count) => {
              const active = threads === count;
              return (
                <Pressable
                  key={count}
                  onPress={() => setThreads(count)}
                  style={[styles.threadChip, active && styles.threadChipActive]}
                >
                  <Text
                    style={[
                      styles.threadChipText,
                      active && styles.threadChipTextActive,
                    ]}
                  >
                    {count}x
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.actions}>
          <Pressable
            onPress={() => void launchDownload(true)}
            style={({ pressed }) => [styles.laterBtn, pressed && { opacity: 0.85 }]}
          >
            <Pause size={14} color="#FFFFFF" />
            <Text style={styles.laterText}>Queue (Paused)</Text>
          </Pressable>
          <Pressable
            onPress={() => void launchDownload(false)}
            style={({ pressed }) => [styles.startBtn, pressed && { opacity: 0.88 }]}
          >
            <Play size={14} color="#FFFFFF" fill="#FFFFFF" />
            <Text style={styles.startText}>Start Download</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export default function IdmAddDownloadModal({
  visible,
  target,
  onClose,
  onStarted,
  openProgressModalOnStart = false,
}: IdmAddDownloadModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && target ? (
        <IdmAddDownloadBody
          key={`${target.streamUrl}-${target.title}`}
          target={target}
          onClose={onClose}
          onStarted={onStarted}
          openProgressModalOnStart={openProgressModalOnStart}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  dialog: {
    maxHeight: '88%',
    backgroundColor: '#121212',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#282828',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2B2B2B',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#E50914',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  headerSub: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 1,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    padding: 16,
    gap: 10,
  },
  fieldLabel: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#0A0A0A',
    borderWidth: 1,
    borderColor: '#2C2C2C',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  urlLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  copyLinkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#242424',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
  },
  copyLinkText: {
    color: '#E5E5E5',
    fontSize: 11,
    fontWeight: '600',
  },
  urlInput: {
    maxHeight: 74,
    fontSize: 11.5,
    color: '#D4D4D4',
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  metaTile: {
    flexGrow: 1,
    minWidth: '45%',
    backgroundColor: '#1C1C1C',
    borderRadius: 8,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2A2A2A',
    gap: 3,
  },
  metaKey: {
    color: '#8C8C8C',
    fontSize: 11,
  },
  metaVal: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  greenText: {
    color: '#4ADE80',
  },
  amberText: {
    color: '#FBBF24',
  },
  authBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  authBadgeText: {
    color: '#86EFAC',
    fontSize: 11.5,
    fontWeight: '600',
  },
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#1C1C1C',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2E2E2E',
  },
  folderText: {
    flex: 1,
    color: '#E5E5E5',
    fontSize: 12.5,
    fontWeight: '600',
  },
  folderChangeText: {
    color: '#E50914',
    fontSize: 12,
    fontWeight: '700',
  },
  threadsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  threadsValue: {
    color: '#E50914',
    fontSize: 12,
    fontWeight: '700',
  },
  threadsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  threadChip: {
    flex: 1,
    backgroundColor: '#1E1E1E',
    borderRadius: 15,
    paddingVertical: 7,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#333333',
  },
  threadChipActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  threadChipText: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '600',
  },
  threadChipTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#2B2B2B',
  },
  laterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#242424',
    borderRadius: 4,
    paddingVertical: 12,
  },
  laterText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  startBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#E50914',
    borderRadius: 4,
    paddingVertical: 12,
  },
  startText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
