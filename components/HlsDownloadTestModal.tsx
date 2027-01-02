import { useDownloadManager } from '@/hooks/useDownloadManager';
import { buildDownloadId, DownloadEntry, useLibrary } from '@/hooks/useLibrary';
import {
  formatDownloadSizeLabel,
  formatDuration,
  formatRemainingTime,
  formatSpeed,
  HlsDownloadProgress,
  HlsQualityTarget,
} from '@/utils/hlsDownloader';
import { CheckCircle2, Download, HardDrive, Play, Square, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SAMPLE_M3U8_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const SAMPLE_TITLE = 'Big Buck Bunny (Test HLS)';

const QUALITY_OPTIONS: { value: HlsQualityTarget; label: string; hint: string }[] = [
  { value: 240, label: '240p', hint: 'Fast test' },
  { value: 480, label: '480p', hint: 'Balanced' },
  { value: 720, label: '720p', hint: 'HD' },
  { value: 1080, label: '1080p', hint: 'Full HD' },
];

const PHASE_LABELS: Record<HlsDownloadProgress['phase'], string> = {
  manifest: 'Preparing...',
  downloading: 'Downloading...',
  compiling: 'Saving to imax folder...',
  done: 'Ready Offline',
};

interface HlsDownloadTestModalProps {
  visible: boolean;
  onClose: () => void;
  onPlayOffline: (entry: DownloadEntry) => void;
}

export default function HlsDownloadTestModal({
  visible,
  onClose,
  onPlayOffline,
}: HlsDownloadTestModalProps) {
  const insets = useSafeAreaInsets();
  const { downloads } = useLibrary();
  const { jobs, startDirectHlsDownload, cancelJob } = useDownloadManager();

  const [m3u8Url, setM3u8Url] = useState(SAMPLE_M3U8_URL);
  const [title, setTitle] = useState(SAMPLE_TITLE);
  const [quality, setQuality] = useState<HlsQualityTarget>(240);

  const [trackedJobId, setTrackedJobId] = useState<string | null>(null);
  const [trackedDownloadId, setTrackedDownloadId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const activeJob = useMemo(() => {
    if (trackedJobId) {
      const exact = jobs.find((j) => j.jobId === trackedJobId);
      if (exact) return exact;
    }
    return (
      jobs.find(
        (j) =>
          j.sourceKind === 'direct_hls' &&
          (j.phase === 'downloading' || j.phase === 'saving_storage')
      ) ?? null
    );
  }, [jobs, trackedJobId]);

  const isRunning = Boolean(
    activeJob &&
      (activeJob.phase === 'probing' ||
        activeJob.phase === 'downloading' ||
        activeJob.phase === 'saving_storage')
  );

  const completedEntry = useMemo(() => {
    if (activeJob?.completedEntry) return activeJob.completedEntry;
    if (trackedDownloadId && !isRunning) {
      return downloads.find((d) => d.id === trackedDownloadId) ?? null;
    }
    return null;
  }, [activeJob, downloads, isRunning, trackedDownloadId]);

  const handleClose = () => {
    // Closing via X keeps any running download alive in background (shown on IMAX tab)
    onClose();
  };

  const handleStart = async () => {
    if (isRunning) return;

    const trimmedUrl = m3u8Url.trim();
    if (!/^https?:\/\/\S+/i.test(trimmedUrl)) {
      setLocalError('Enter a valid http:// or https:// .m3u8 URL.');
      return;
    }

    Keyboard.dismiss();
    setLocalError(null);
    setTrackedJobId(null);
    setTrackedDownloadId(null);

    const jobId = await startDirectHlsDownload({
      title: title.trim() || SAMPLE_TITLE,
      m3u8Url: trimmedUrl,
      quality,
    });
    if (jobId) {
      setTrackedJobId(jobId);
      const syntheticMatch = /^hls_lab_(\d+)$/.exec(jobId);
      if (syntheticMatch) {
        setTrackedDownloadId(buildDownloadId(Number(syntheticMatch[1]), 'movie'));
      }
    }
  };

  const handleCancel = () => {
    if (activeJob) {
      cancelJob(activeJob.jobId);
    }
    setTrackedJobId(null);
    setTrackedDownloadId(null);
  };

  const progress = activeJob?.progress ?? null;
  const elapsedSec = activeJob?.elapsedSeconds ?? progress?.elapsedSeconds ?? 0;
  const errorText = localError || (activeJob?.phase === 'error' ? activeJob.errorText : null);
  const completedStats = activeJob?.completedStats ?? null;
  const isStartDisabled = !m3u8Url.trim();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View
        style={[
          styles.container,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <HardDrive size={20} color="#84CC16" />
            <Text style={styles.headerTitle}>Offline HLS Lab</Text>
          </View>
          <Pressable
            onPress={handleClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close modal"
            style={styles.closeBtn}
          >
            <X size={24} color="#FFFFFF" />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.helperText}>
            Downloads non-DRM VOD .m3u8 segments for instant in-app seeking and exports a
            single video into your phone&apos;s imax folder. Tapping X keeps downloading in
            background.
          </Text>

          <View style={styles.sampleRow}>
            <Pressable
              onPress={() => {
                setTitle(SAMPLE_TITLE);
                setM3u8Url(SAMPLE_M3U8_URL);
                setQuality(240);
                setLocalError(null);
              }}
              disabled={isRunning}
              style={styles.sampleChip}
            >
              <Text style={styles.sampleChipText}>Load Public Test .m3u8</Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Title</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            editable={!isRunning}
            placeholder="Video title"
            placeholderTextColor="#666666"
            style={styles.input}
          />

          <Text style={styles.label}>Direct .m3u8 Playlist URL</Text>
          <TextInput
            value={m3u8Url}
            onChangeText={setM3u8Url}
            editable={!isRunning}
            placeholder="https://.../playlist.m3u8"
            placeholderTextColor="#666666"
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, styles.urlInput]}
            multiline
          />

          <Text style={styles.label}>Target Quality</Text>
          <View style={styles.optionRow}>
            {QUALITY_OPTIONS.map((opt) => {
              const active = quality === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setQuality(opt.value)}
                  disabled={isRunning}
                  style={[styles.optionPill, active && styles.optionPillActive]}
                >
                  <Text
                    style={[
                      styles.optionPillLabel,
                      active && styles.optionPillLabelActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                  <Text style={styles.optionPillHint}>{opt.hint}</Text>
                </Pressable>
              );
            })}
          </View>

          {progress && activeJob && (
            <View style={styles.progressBox}>
              <View style={styles.progressHeader}>
                <Text style={styles.progressPhase}>
                  {activeJob.phase === 'saving_storage'
                    ? 'Saving to imax folder...'
                    : PHASE_LABELS[progress.phase] ?? 'Preparing...'}
                </Text>
                <View style={styles.progressMetrics}>
                  <Text style={styles.progressSpeed}>
                    {formatSpeed(
                      progress.phase === 'done'
                        ? completedStats?.avgBytesPerSec ?? progress.speedBytesPerSec
                        : progress.speedBytesPerSec
                    )}
                  </Text>
                  <Text style={styles.progressPct}>• {progress.percent}%</Text>
                </View>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[styles.progressFill, { width: `${progress.percent}%` }]}
                />
              </View>
              <View style={styles.progressFooter}>
                <Text style={styles.progressMsg} numberOfLines={1}>
                  {formatDownloadSizeLabel(
                    progress.downloadedBytes,
                    progress.totalBytes,
                    progress.isTotalEstimated
                  )}
                </Text>
                <Text style={styles.progressTime}>
                  {progress.phase === 'done'
                    ? formatDuration(completedStats?.elapsedSeconds ?? elapsedSec)
                    : `${formatRemainingTime(progress.estimatedRemainingSeconds)} • ${formatDuration(
                        elapsedSec
                      )}`}
                </Text>
              </View>
              <Text style={styles.progressSubMsg} numberOfLines={1}>
                {progress.message}
              </Text>
            </View>
          )}

          {errorText && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorText}</Text>
            </View>
          )}

          {completedEntry && (
            <View style={styles.successBox}>
              <CheckCircle2 size={20} color="#4ADE80" />
              <View style={styles.successBody}>
                <Text style={styles.successTitle}>Saved to IMAX Downloads</Text>
                <Text style={styles.successSub}>
                  {completedEntry.publicDisplayPath
                    ? `${completedEntry.publicDisplayPath} • ${completedEntry.sizeLabel}`
                    : `${completedEntry.localFormat === 'ts' ? 'Compiled .TS' : 'Local HLS'} • ${completedEntry.sizeLabel}`}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  onClose();
                  onPlayOffline(completedEntry);
                }}
                style={styles.playNowBtn}
              >
                <Play size={14} color="#000000" fill="#000000" />
                <Text style={styles.playNowText}>Play</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.actionRow}>
            {isRunning ? (
              <Pressable onPress={handleCancel} style={styles.cancelBtn}>
                <Square size={15} color="#FFFFFF" fill="#FFFFFF" />
                <Text style={styles.actionBtnText}>Cancel Download</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleStart()}
                disabled={isStartDisabled}
                style={[styles.startBtn, isStartDisabled && styles.startBtnDisabled]}
              >
                <Download size={16} color="#FFFFFF" />
                <Text style={styles.actionBtnText}>Download Offline HLS</Text>
              </Pressable>
            )}
          </View>

          <Text style={styles.noteText}>
            Note: Third-party embed pages often isolate streams in cross-origin iframes,
            rotate signed tokens, or use encryption/anti-bot walls, so automatic extraction
            from embed sites is unreliable and protected streams are rejected cleanly.
          </Text>
        </ScrollView>
      </View>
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
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#262626',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  helperText: {
    color: '#B3B3B3',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  sampleRow: {
    flexDirection: 'row',
    marginBottom: 14,
  },
  sampleChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#1E1E1E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3A3A3A',
  },
  sampleChipText: {
    color: '#E5E5E5',
    fontSize: 12,
    fontWeight: '600',
  },
  label: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 6,
  },
  input: {
    backgroundColor: '#141414',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    borderRadius: 8,
    color: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginBottom: 10,
  },
  urlInput: {
    minHeight: 56,
    textAlignVertical: 'top',
  },
  optionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  optionPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#161616',
    borderWidth: 1,
    borderColor: '#2A2A2A',
    alignItems: 'center',
  },
  optionPillActive: {
    borderColor: '#65A30D',
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
  },
  optionPillLabel: {
    color: '#D4D4D4',
    fontSize: 13,
    fontWeight: '700',
  },
  optionPillLabelActive: {
    color: '#FFFFFF',
  },
  optionPillHint: {
    color: '#737373',
    fontSize: 10,
    marginTop: 2,
  },
  progressBox: {
    backgroundColor: '#141414',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2E2E2E',
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressPhase: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  progressMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  progressSpeed: {
    color: '#E5E5E5',
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressPct: {
    color: '#4ADE80',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#2A2A2A',
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#65A30D',
    borderRadius: 3,
  },
  progressFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  progressMsg: {
    flex: 1,
    color: '#E5E5E5',
    fontSize: 12,
    fontWeight: '600',
  },
  progressSubMsg: {
    color: '#8C8C8C',
    fontSize: 11,
    marginTop: 4,
  },
  progressTime: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  errorBox: {
    backgroundColor: 'rgba(101, 163, 13, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(101, 163, 13, 0.5)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12.5,
    lineHeight: 18,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(34, 197, 94, 0.45)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  successBody: {
    flex: 1,
  },
  successTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  successSub: {
    color: '#86EFAC',
    fontSize: 12,
    marginTop: 2,
  },
  playNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
  },
  playNowText: {
    color: '#000000',
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionRow: {
    marginTop: 4,
    marginBottom: 18,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#65A30D',
    paddingVertical: 13,
    borderRadius: 8,
  },
  startBtnDisabled: {
    opacity: 0.5,
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2B2B2B',
    paddingVertical: 13,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#525252',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  noteText: {
    color: '#737373',
    fontSize: 11.5,
    lineHeight: 16,
  },
});