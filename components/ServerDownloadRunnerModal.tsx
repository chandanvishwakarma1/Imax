import { NetflixRibbon } from '@/components/NetflixBrand';
import { VIDEO_SOURCES } from '@/constants/videoSources';
import {
  ActiveDownloadJob,
  useDownloadManager,
} from '@/hooks/useDownloadManager';
import {
  formatDownloadSizeLabel,
  formatDuration,
  formatRemainingTime,
  formatSpeed,
} from '@/utils/hlsDownloader';
import {
  CheckCircle2,
  Download,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  X,
  Zap,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function RunnerBody({ job }: { job: ActiveDownloadJob }) {
  const insets = useSafeAreaInsets();
  const {
    closeJobModal,
    cancelJob,
    pauseJob,
    resumeJob,
    retryJob,
    skipCurrentServer,
    downloadFastestServerNow,
    startManualUrlForJob,
    saveBookmarkForJob,
  } = useDownloadManager();

  const [manualUrl, setManualUrl] = useState('');

  const {
    target,
    fileName,
    threads,
    rows,
    phase,
    probeIndex,
    winner,
    progress,
    elapsedSeconds,
    errorText,
    publicExportNote,
    completedEntry,
    completedStats,
  } = job;

  const readyRows = rows.filter(
    (r) => r.status === 'ready' && r.streamUrl && (r.speedBytesPerSec ?? 0) > 0
  );
  const fastestReady =
    readyRows.length > 0
      ? [...readyRows].sort(
          (a, b) => (b.speedBytesPerSec ?? 0) - (a.speedBytesPerSec ?? 0)
        )[0]
      : null;

  const totalServerCount = rows.length || VIDEO_SOURCES.length;
  const testedCount = rows.filter(
    (r) => r.status !== 'pending' && r.status !== 'checking'
  ).length;

  const isActive =
    phase === 'probing' ||
    phase === 'queued' ||
    phase === 'downloading' ||
    phase === 'paused' ||
    phase === 'saving_storage';

  const displayTitle = fileName || target.title;
  const subtitleLabel =
    target.mediaType === 'tv' && target.season && target.episode
      ? `S${target.season} : E${target.episode} • ${target.quality} • ${threads}x${
          target.episodeName ? ` — ${target.episodeName}` : ''
        }`
      : `Movie • ${target.quality} • ${threads}x`;

  const progressPhaseTitle =
    phase === 'done'
      ? `Completed • ${winner?.name ?? 'Server'}`
      : phase === 'paused'
        ? `Paused • ${winner?.name ?? 'Download'}`
        : phase === 'queued'
          ? `Queued • ${winner?.name ?? 'Download'}`
          : phase === 'saving_storage'
            ? 'Saving to phone imax folder...'
            : `${winner?.name ?? 'Fastest Server'}`;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      {/* Netflix-Aligned Modal Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <NetflixRibbon width={16} height={28} />
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {displayTitle}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {subtitleLabel}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={closeJobModal}
          hitSlop={10}
          style={styles.closeBtn}
          accessibilityLabel={isActive ? 'Minimize download to background' : 'Close'}
        >
          <X size={24} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {isActive && (
          <View style={styles.bgNoticeRow}>
            <Minimize2 size={13} color="#8C8C8C" />
            <Text style={styles.bgNoticeText}>
              Hiding keeps this download running in the background.
            </Text>
          </View>
        )}

        {phase === 'probing' && (
          <View style={styles.bannerCard}>
            <View style={styles.bannerRow}>
              <ActivityIndicator size="small" color="#84CC16" />
              <Text style={styles.bannerTitle}>
                Testing Servers ({Math.min(probeIndex + 1, totalServerCount)} of {totalServerCount})
              </Text>
            </View>
            <Text style={styles.bannerSub}>
              {fastestReady
                ? `Fastest ready: ${fastestReady.name} (${formatSpeed(fastestReady.speedBytesPerSec ?? 0)})`
                : 'Scanning player servers for the fastest unencrypted video source.'}
            </Text>
            <View style={styles.bannerActions}>
              <Pressable
                onPress={() => skipCurrentServer(job.jobId)}
                style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.85 }]}
              >
                <SkipForward size={14} color="#FFFFFF" />
                <Text style={styles.skipBtnText}>Skip</Text>
              </Pressable>
              {fastestReady && (
                <Pressable
                  onPress={() => downloadFastestServerNow(job.jobId)}
                  style={({ pressed }) => [styles.useFastestBtn, pressed && { opacity: 0.88 }]}
                >
                  <Zap size={14} color="#000000" fill="#000000" />
                  <Text style={styles.useFastestText}>
                    Download {fastestReady.name}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        {(phase === 'downloading' ||
          phase === 'paused' ||
          phase === 'queued' ||
          phase === 'saving_storage' ||
          phase === 'done') &&
          progress && (
            <View style={styles.progressBox}>
              <View style={styles.progressHeader}>
                <Text style={styles.progressPhase} numberOfLines={1}>
                  {progressPhaseTitle}
                </Text>
                <View style={styles.progressMetrics}>
                  <Text style={styles.progressSpeed}>
                    {formatSpeed(
                      phase === 'done' && completedStats
                        ? completedStats.avgBytesPerSec
                        : progress.speedBytesPerSec
                    )}
                  </Text>
                  <Text
                    style={[
                      styles.progressPct,
                      phase === 'done' && styles.progressPctDone,
                    ]}
                  >
                    {progress.percent}%
                  </Text>
                </View>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${progress.percent}%` },
                    phase === 'paused' && styles.progressFillPaused,
                    phase === 'done' && styles.progressFillDone,
                  ]}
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
                  {phase === 'done' && completedStats
                    ? formatDuration(completedStats.elapsedSeconds)
                    : `${formatRemainingTime(progress.estimatedRemainingSeconds)} • ${formatDuration(
                        elapsedSeconds || progress.elapsedSeconds
                      )}`}
                </Text>
              </View>
              <Text style={styles.progressSubMsg} numberOfLines={1}>
                {progress.message}
              </Text>
            </View>
          )}

        {phase === 'done' && completedEntry && (
          <View style={styles.successBox}>
            <CheckCircle2 size={20} color="#4ADE80" />
            <View style={{ flex: 1 }}>
              <Text style={styles.successTitle}>Saved Offline</Text>
              <Text style={styles.successSub}>
                {winner?.name} • {completedEntry.sizeLabel}
                {completedStats
                  ? ` • ${formatDuration(completedStats.elapsedSeconds)} (${formatSpeed(completedStats.avgBytesPerSec)})`
                  : ''}
              </Text>
              {publicExportNote && (
                <Text style={styles.successPathNote} numberOfLines={2}>
                  {publicExportNote}
                </Text>
              )}
            </View>
            <Pressable
              onPress={closeJobModal}
              style={({ pressed }) => [styles.doneBtn, pressed && { opacity: 0.88 }]}
            >
              <Play size={13} color="#000000" fill="#000000" />
              <Text style={styles.doneBtnText}>Done</Text>
            </Pressable>
          </View>
        )}

        {(phase === 'no_stream' || phase === 'error') && (
          <View style={styles.fallbackBox}>
            <Text style={styles.fallbackTitle}>
              {phase === 'error'
                ? 'Download Interrupted'
                : 'No Direct Stream Found'}
            </Text>
            <Text style={styles.fallbackSub}>
              {errorText ||
                `Checked ${testedCount} servers. Open the title in the player and use Stream Grabber while playing, or paste a direct stream link below.`}
            </Text>

            <View style={styles.fallbackButtons}>
              {phase === 'error' && winner?.streamUrl && (
                <Pressable
                  onPress={() => retryJob(job.jobId)}
                  style={({ pressed }) => [styles.primaryWhiteBtn, pressed && { opacity: 0.88 }]}
                >
                  <RotateCcw size={15} color="#000000" />
                  <Text style={styles.primaryWhiteBtnText}>Resume Partial</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => saveBookmarkForJob(job.jobId)}
                style={({ pressed }) => [styles.bookmarkBtn, pressed && { opacity: 0.88 }]}
              >
                <Download size={15} color="#FFFFFF" />
                <Text style={styles.bookmarkBtnText}>Bookmark</Text>
              </Pressable>
            </View>

            <Text style={styles.manualLabel}>Direct .m3u8 or .mp4 URL</Text>
            <TextInput
              value={manualUrl}
              onChangeText={setManualUrl}
              placeholder="https://.../stream.m3u8 or video.mp4"
              placeholderTextColor="#666666"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.manualInput}
            />
            <Pressable
              onPress={() => void startManualUrlForJob(job.jobId, manualUrl)}
              style={({ pressed }) => [styles.manualBtn, pressed && { opacity: 0.88 }]}
            >
              <Text style={styles.manualBtnText}>Download URL</Text>
            </Pressable>
          </View>
        )}

        {rows.length > 0 && (
          <>
            <View style={styles.listHeadingRow}>
              <Text style={styles.listHeading}>Server Benchmark</Text>
              <Text style={styles.listHeadingCount}>
                {readyRows.length} ready • {totalServerCount} total
              </Text>
            </View>
            <View style={styles.serverList}>
              {rows.map((row) => {
                const isWinner = winner?.id === row.id;
                const isChecking =
                  row.status === 'checking' || row.status === 'benchmarking';
                return (
                  <View
                    key={row.id}
                    style={[
                      styles.serverRow,
                      isChecking && styles.serverRowActive,
                      isWinner && styles.serverRowWinner,
                    ]}
                  >
                    <View
                      style={[
                        styles.serverIndicatorBar,
                        isChecking && styles.indicatorActive,
                        row.status === 'ready' && styles.indicatorReady,
                        isWinner && styles.indicatorWinner,
                      ]}
                    />

                    <View style={styles.serverInfoCol}>
                      <View style={styles.serverNameRow}>
                        <Text style={styles.serverName} numberOfLines={1}>
                          {row.name}
                        </Text>
                        {isWinner && (
                          <View style={styles.winnerPill}>
                            <Text style={styles.winnerPillText}>Fastest</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.serverDetail} numberOfLines={1}>
                        {row.detail || row.domain}
                      </Text>
                    </View>

                    <Text
                      style={[
                        styles.serverStatusText,
                        row.status === 'ready' && styles.statusReady,
                        isChecking && styles.statusChecking,
                        row.status === 'skipped' && styles.statusSkipped,
                      ]}
                    >
                      {row.status === 'ready'
                        ? formatSpeed(row.speedBytesPerSec ?? 0)
                        : row.status === 'checking'
                          ? 'Probing'
                          : row.status === 'benchmarking'
                            ? 'Speed test'
                            : row.status === 'skipped'
                              ? 'Skipped'
                              : 'Queued'}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        )}

        {isActive && (
          <View style={styles.footerBtnsRow}>
            {phase === 'downloading' && (
              <Pressable
                onPress={() => pauseJob(job.jobId)}
                style={({ pressed }) => [styles.minimizeBtn, pressed && { opacity: 0.85 }]}
              >
                <Pause size={14} color="#FFFFFF" />
                <Text style={styles.minimizeText}>Pause</Text>
              </Pressable>
            )}
            {(phase === 'paused' || phase === 'queued') && (
              <Pressable
                onPress={() => resumeJob(job.jobId, true)}
                style={({ pressed }) => [styles.primaryFooterWhiteBtn, pressed && { opacity: 0.88 }]}
              >
                <Play size={14} color="#000000" fill="#000000" />
                <Text style={styles.primaryFooterWhiteText}>
                  {phase === 'queued' ? 'Start Now' : 'Resume'}
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={closeJobModal}
              style={({ pressed }) => [styles.minimizeBtn, pressed && { opacity: 0.85 }]}
            >
              <Minimize2 size={14} color="#FFFFFF" />
              <Text style={styles.minimizeText}>Hide</Text>
            </Pressable>
            <Pressable
              onPress={() => cancelJob(job.jobId)}
              style={({ pressed }) => [styles.cancelAllBtn, pressed && { opacity: 0.88 }]}
            >
              <Square size={12} color="#FFFFFF" fill="#FFFFFF" />
              <Text style={styles.cancelAllText}>Cancel</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

export default function ServerDownloadRunnerModal() {
  const { runnerModalJob, closeJobModal } = useDownloadManager();

  if (!runnerModalJob) return null;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={closeJobModal}
    >
      <RunnerBody job={runnerModalJob} />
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
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#222222',
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginRight: 10,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  headerSub: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 38,
  },
  bgNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#121212',
    borderRadius: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#242424',
  },
  bgNoticeText: {
    flex: 1,
    color: '#9CA3AF',
    fontSize: 11.5,
  },
  bannerCard: {
    backgroundColor: '#141414',
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#282828',
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  bannerSub: {
    color: '#A3A3A3',
    fontSize: 12.5,
    marginTop: 6,
    lineHeight: 18,
  },
  bannerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#242424',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 4,
  },
  skipBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  useFastestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 4,
  },
  useFastestText: {
    color: '#000000',
    fontSize: 12.5,
    fontWeight: '700',
  },
  progressBox: {
    backgroundColor: '#141414',
    borderRadius: 8,
    padding: 13,
    marginBottom: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#282828',
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    gap: 8,
  },
  progressPhase: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  progressMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressSpeed: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  progressPct: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressPctDone: {
    color: '#4ADE80',
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: '#2B2B2B',
    overflow: 'hidden',
    marginBottom: 9,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#65A30D',
    borderRadius: 2,
  },
  progressFillPaused: {
    backgroundColor: '#737373',
  },
  progressFillDone: {
    backgroundColor: '#4ADE80',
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
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#141414',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.35)',
    borderRadius: 8,
    padding: 13,
    marginBottom: 16,
  },
  successTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  successSub: {
    color: '#4ADE80',
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  successPathNote: {
    color: '#A3A3A3',
    fontSize: 11,
    marginTop: 4,
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 4,
  },
  doneBtnText: {
    color: '#000000',
    fontSize: 12.5,
    fontWeight: '700',
  },
  fallbackBox: {
    backgroundColor: '#141414',
    borderRadius: 8,
    padding: 14,
    marginBottom: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2E2E2E',
  },
  fallbackTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    marginBottom: 6,
  },
  fallbackSub: {
    color: '#A3A3A3',
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 14,
  },
  fallbackButtons: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  primaryWhiteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    borderRadius: 4,
  },
  primaryWhiteBtnText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  bookmarkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#65A30D',
    paddingVertical: 10,
    borderRadius: 4,
  },
  bookmarkBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  manualLabel: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  manualInput: {
    backgroundColor: '#0A0A0A',
    borderWidth: 1,
    borderColor: '#2C2C2C',
    borderRadius: 6,
    color: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12.5,
    marginBottom: 8,
  },
  manualBtn: {
    backgroundColor: '#242424',
    paddingVertical: 10,
    borderRadius: 4,
    alignItems: 'center',
  },
  manualBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  listHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  listHeading: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  listHeadingCount: {
    color: '#8C8C8C',
    fontSize: 12,
    fontWeight: '600',
  },
  serverList: {
    gap: 8,
    marginBottom: 16,
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#121212',
    borderRadius: 6,
    paddingRight: 12,
    paddingLeft: 0,
    paddingVertical: 10,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#222222',
  },
  serverRowActive: {
    borderColor: 'rgba(101, 163, 13, 0.5)',
    backgroundColor: '#171213',
  },
  serverRowWinner: {
    borderColor: 'rgba(255, 255, 255, 0.25)',
    backgroundColor: '#161616',
  },
  serverIndicatorBar: {
    width: 3,
    alignSelf: 'stretch',
    backgroundColor: '#2B2B2B',
  },
  indicatorActive: {
    backgroundColor: '#65A30D',
  },
  indicatorReady: {
    backgroundColor: '#4ADE80',
  },
  indicatorWinner: {
    backgroundColor: '#FFFFFF',
  },
  serverInfoCol: {
    flex: 1,
  },
  serverNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  serverName: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  winnerPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 3,
  },
  winnerPillText: {
    color: '#000000',
    fontSize: 9.5,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  serverDetail: {
    color: '#8C8C8C',
    fontSize: 11.5,
    marginTop: 2,
  },
  serverStatusText: {
    color: '#737373',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statusReady: {
    color: '#4ADE80',
  },
  statusChecking: {
    color: '#84CC16',
  },
  statusSkipped: {
    color: '#737373',
  },
  footerBtnsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  minimizeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#242424',
    paddingVertical: 11,
    borderRadius: 4,
  },
  minimizeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  primaryFooterWhiteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    borderRadius: 4,
  },
  primaryFooterWhiteText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  cancelAllBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#65A30D',
    paddingVertical: 11,
    borderRadius: 4,
  },
  cancelAllText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
