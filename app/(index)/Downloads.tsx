import { getImageUrl } from '@/api/getProviders';
import HlsDownloadTestModal from '@/components/HlsDownloadTestModal';
import IdmAddDownloadModal, { IdmPendingTarget } from '@/components/IdmAddDownloadModal';
import { NetflixRibbon } from '@/components/NetflixBrand';
import OfflineVideoModal from '@/components/OfflineVideoModal';
import { VIDEO_SOURCES } from '@/constants/videoSources';
import { ActiveDownloadJob, useDownloadManager } from '@/hooks/useDownloadManager';
import { DownloadEntry, useLibrary } from '@/hooks/useLibrary';
import {
  formatDownloadSizeLabel,
  formatRemainingTime,
  formatSpeed,
} from '@/utils/hlsDownloader';
import { formatPublicFolderLabel, isPublicDirectoryAccessible } from '@/utils/publicStorage';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Download,
  Edit3,
  FolderOpen,
  Gauge,
  HardDrive,
  Link2,
  MoreVertical,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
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

type FilterTab = 'all' | 'active' | 'queued' | 'paused' | 'completed';

const SPEED_PRESETS = [
  { label: 'Unlimited', kbps: 0 },
  { label: '512 KB/s', kbps: 512 },
  { label: '1 MB/s', kbps: 1024 },
  { label: '2 MB/s', kbps: 2048 },
  { label: '5 MB/s', kbps: 5120 },
];

type ActionSheetTarget =
  | { kind: 'job'; job: ActiveDownloadJob }
  | { kind: 'entry'; entry: DownloadEntry }
  | null;

export default function DownloadsManagerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    downloads,
    publicStorageRootUri,
    publicStorageLabel,
    removeDownload,
  } = useLibrary();
  const {
    activeJobs,
    totalDownloadSpeedBps,
    idmSettings,
    updateIdmSettings,
    openJobModal,
    pauseJob,
    resumeJob,
    retryJob,
    pauseAllJobs,
    resumeAllJobs,
    renameJob,
    applyRefreshedStream,
    cancelJob,
    dismissJob,
    startGrabbedStreamDownload,
    exportExistingDownloadToPhone,
    choosePhoneStorageFolder,
  } = useDownloadManager();

  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  const [addLinkVisible, setAddLinkVisible] = useState(false);
  const [addLinkText, setAddLinkText] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [pendingAddTarget, setPendingAddTarget] = useState<IdmPendingTarget | null>(null);

  const [actionSheetTarget, setActionSheetTarget] = useState<ActionSheetTarget>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [hlsLabVisible, setHlsLabVisible] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [offlinePlayer, setOfflinePlayer] = useState<{
    visible: boolean;
    entry: DownloadEntry | null;
  }>({ visible: false, entry: null });

  const [renameTarget, setRenameTarget] = useState<{
    jobId: string;
    value: string;
  } | null>(null);
  const [manualRefreshTarget, setManualRefreshTarget] = useState<{
    jobId: string;
    title: string;
    url: string;
  } | null>(null);

  const hasPublicFolder = Boolean(
    publicStorageRootUri && isPublicDirectoryAccessible(publicStorageRootUri)
  );
  const storageDisplay = hasPublicFolder
    ? publicStorageLabel || formatPublicFolderLabel(publicStorageRootUri)
    : 'App storage only';

  const counts = useMemo(() => {
    const active = activeJobs.filter(
      (j) =>
        j.phase === 'probing' ||
        j.phase === 'downloading' ||
        j.phase === 'saving_storage'
    ).length;
    const queued = activeJobs.filter((j) => j.phase === 'queued').length;
    const paused = activeJobs.filter(
      (j) => j.phase === 'paused' || j.phase === 'error' || j.phase === 'no_stream'
    ).length;
    const completed = downloads.length;
    return {
      all: activeJobs.length + completed,
      active,
      queued,
      paused,
      completed,
    };
  }, [activeJobs, downloads.length]);

  const filteredActiveJobs = useMemo(() => {
    if (filterTab === 'completed') return [];
    if (filterTab === 'all') return activeJobs;
    if (filterTab === 'active') {
      return activeJobs.filter(
        (j) =>
          j.phase === 'probing' ||
          j.phase === 'downloading' ||
          j.phase === 'saving_storage'
      );
    }
    if (filterTab === 'queued') {
      return activeJobs.filter((j) => j.phase === 'queued');
    }
    return activeJobs.filter(
      (j) => j.phase === 'paused' || j.phase === 'error' || j.phase === 'no_stream'
    );
  }, [activeJobs, filterTab]);

  const showCompleted = filterTab === 'all' || filterTab === 'completed';

  const handleOpenAddSingleOrBatch = async () => {
    const lines = addLinkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));
    if (lines.length === 0) return;

    setAddLinkVisible(false);
    setAddLinkText('');

    if (!batchMode && lines.length === 1) {
      const url = lines[0];
      const kind: 'hls' | 'mp4' = /\.mp4|\.m4v|\.webm|\.mkv|\.mov/i.test(url)
        ? 'mp4'
        : 'hls';
      setPendingAddTarget({
        streamUrl: url,
        kind,
        title: 'Direct Download',
        sourceName: 'Direct Link',
      });
      return;
    }

    for (let i = 0; i < lines.length; i++) {
      const url = lines[i];
      const kind: 'hls' | 'mp4' = /\.mp4|\.m4v|\.webm|\.mkv|\.mov/i.test(url)
        ? 'mp4'
        : 'hls';
      await startGrabbedStreamDownload({
        title: `Batch Item ${i + 1}`,
        streamUrl: url,
        kind,
        sourceName: 'Batch Link',
        openModal: false,
      });
    }
  };

  const handlePlayCompleted = (entry: DownloadEntry) => {
    const uri = entry.localUri || entry.publicUri;
    if (!uri) return;
    setOfflinePlayer({ visible: true, entry: { ...entry, localUri: uri } });
  };

  const handleExportCompleted = async (entry: DownloadEntry) => {
    if (exportingId) return;
    setExportingId(entry.id);
    try {
      await exportExistingDownloadToPhone(entry);
    } finally {
      setExportingId(null);
    }
  };

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      {/* Netflix-Aligned Top Bar */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            style={styles.backBtn}
            accessibilityLabel="Back"
          >
            <ArrowLeft size={23} color="#FFFFFF" />
          </Pressable>
          <NetflixRibbon width={16} height={26} />
          <Text style={styles.headerTitle}>Downloads</Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setAddLinkVisible(true)}
            hitSlop={8}
            style={styles.headerIconBtn}
            accessibilityLabel="Add stream URL"
          >
            <Plus size={22} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={() => setSettingsVisible(true)}
            hitSlop={8}
            style={styles.headerIconBtn}
            accessibilityLabel="Download settings"
          >
            <SlidersHorizontal size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {/* Home-style White/Outlined Filter Pills */}
      <View style={styles.pillsContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillRow}
        >
          {(
            [
              { key: 'all', label: 'All', count: counts.all },
              { key: 'active', label: 'Downloading', count: counts.active },
              { key: 'queued', label: 'Queued', count: counts.queued },
              { key: 'paused', label: 'Paused', count: counts.paused },
              { key: 'completed', label: 'Saved', count: counts.completed },
            ] as const
          ).map((t) => {
            const active = filterTab === t.key;
            const text = t.count > 0 && t.key !== 'all' ? `${t.label} (${t.count})` : t.label;
            return (
              <Pressable
                key={t.key}
                onPress={() => setFilterTab(t.key)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {text}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        showsVerticalScrollIndicator={false}
      >
        {/* Smart Downloads & Storage Bar */}
        <View style={styles.smartBar}>
          <Pressable
            onPress={() => void choosePhoneStorageFolder()}
            style={styles.smartBarLeft}
          >
            <FolderOpen size={16} color={hasPublicFolder ? '#4ADE80' : '#E50914'} />
            <View style={{ flex: 1 }}>
              <Text style={styles.smartBarTitle} numberOfLines={1}>
                {totalDownloadSpeedBps > 0
                  ? `${counts.active} active • ${formatSpeed(totalDownloadSpeedBps)}`
                  : `Folder: ${storageDisplay}`}
              </Text>
              <Text style={styles.smartBarSub} numberOfLines={1}>
                {hasPublicFolder
                  ? 'Tap to change imax download destination'
                  : 'Tap to save videos into your phone imax folder'}
              </Text>
            </View>
          </Pressable>

          {(counts.active > 0 || counts.paused > 0) && (
            <Pressable
              onPress={() => (counts.active > 0 ? pauseAllJobs() : resumeAllJobs())}
              style={styles.queueTogglePill}
            >
              {counts.active > 0 ? (
                <Pause size={12} color="#FFFFFF" />
              ) : (
                <Play size={12} color="#FFFFFF" fill="#FFFFFF" />
              )}
              <Text style={styles.queueToggleText}>
                {counts.active > 0 ? 'Pause All' : 'Resume All'}
              </Text>
            </Pressable>
          )}
        </View>

        {filteredActiveJobs.length === 0 && (!showCompleted || downloads.length === 0) ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyCircle}>
              <Download size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.emptyTitle}>
              {filterTab === 'all'
                ? 'Movies & Shows you download appear here'
                : `No ${filterTab} downloads`}
            </Text>
            <Text style={styles.emptySub}>
              Tap Download on any movie or episode to save it offline into your phone&apos;s imax
              folder with full Pause &amp; Resume.
            </Text>

            <View style={styles.emptyBtns}>
              <Pressable
                onPress={() => router.navigate('/(tabs)')}
                style={({ pressed }) => [styles.emptyPrimaryBtn, pressed && { opacity: 0.85 }]}
              >
                <Play size={16} color="#000000" fill="#000000" />
                <Text style={styles.emptyPrimaryText}>Find Something to Watch</Text>
              </Pressable>

              <Pressable
                onPress={() => setAddLinkVisible(true)}
                style={({ pressed }) => [styles.emptySecondaryBtn, pressed && { opacity: 0.85 }]}
              >
                <Plus size={16} color="#FFFFFF" />
                <Text style={styles.emptySecondaryText}>Paste Stream URL</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.listCol}>
            {filteredActiveJobs.map((job) => {
              const posterUri = getImageUrl(job.target.item.poster_path, 'w200');
              const displayName = job.fileName || job.target.title;
              const pct = job.progress?.percent ?? 0;
              const isDownloading = job.phase === 'downloading';
              const isSaving = job.phase === 'saving_storage';
              const isProbing = job.phase === 'probing';
              const isPaused = job.phase === 'paused';
              const isQueued = job.phase === 'queued';
              const isErrored = job.phase === 'error' || job.phase === 'no_stream';

              const sizeStr = job.progress
                ? formatDownloadSizeLabel(
                    job.progress.downloadedBytes,
                    job.progress.totalBytes,
                    job.progress.isTotalEstimated
                  )
                : job.target.sizeLabel;

              const epPiece =
                job.target.mediaType === 'tv' && job.target.season && job.target.episode
                  ? `S${job.target.season} : E${job.target.episode} • `
                  : '';

              const fillColor = isDownloading || isSaving
                ? '#E50914'
                : isErrored
                  ? '#F87171'
                  : '#737373';

              const leftStatus = isProbing
                ? `Testing servers (${job.probeIndex + 1}/${
                    job.rows.length || VIDEO_SOURCES.length
                  })...`
                : isSaving
                  ? `Saving to imax folder • ${pct}%`
                  : isDownloading
                    ? `${pct}% • ${formatSpeed(job.progress?.speedBytesPerSec ?? 0)}`
                    : isQueued
                      ? 'Queued'
                      : isPaused
                        ? `Paused • ${pct}%`
                        : job.errorText || 'Failed — tap menu to Refresh Link';

              const etaText =
                isDownloading || isSaving
                  ? formatRemainingTime(job.progress?.estimatedRemainingSeconds)
                  : `${job.threads}x`;

              return (
                <Pressable
                  key={job.jobId}
                  onPress={() => openJobModal(job.jobId)}
                  style={({ pressed }) => [styles.mediaRow, pressed && { opacity: 0.88 }]}
                >
                  <View style={styles.thumbWrap}>
                    {posterUri ? (
                      <Image
                        source={{ uri: posterUri }}
                        style={styles.poster}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View style={[styles.poster, styles.posterFallback]}>
                        <NetflixRibbon width={12} height={20} />
                        <Text style={styles.fallbackFormat}>
                          {(job.winner?.kind ?? 'hls').toUpperCase()}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.rowCenter}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {displayName}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {epPiece}
                      {job.target.quality} • {sizeStr}
                    </Text>

                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${pct}%`, backgroundColor: fillColor },
                        ]}
                      />
                    </View>

                    <View style={styles.statusRow}>
                      <Text
                        style={[
                          styles.statusLeft,
                          isDownloading && styles.statusDownloading,
                          isErrored && styles.statusError,
                        ]}
                        numberOfLines={1}
                      >
                        {leftStatus}
                      </Text>
                      <Text style={styles.statusRight} numberOfLines={1}>
                        {etaText}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rowControls}>
                    {isDownloading ? (
                      <Pressable
                        onPress={() => pauseJob(job.jobId)}
                        hitSlop={8}
                        style={styles.circleDarkBtn}
                        accessibilityLabel="Pause download"
                      >
                        <Pause size={15} color="#FFFFFF" />
                      </Pressable>
                    ) : isPaused || isQueued ? (
                      <Pressable
                        onPress={() => resumeJob(job.jobId, true)}
                        hitSlop={8}
                        style={styles.circleWhiteBtn}
                        accessibilityLabel={isQueued ? 'Start now' : 'Resume download'}
                      >
                        <Play
                          size={14}
                          color="#000000"
                          fill="#000000"
                          style={{ marginLeft: 1.5 }}
                        />
                      </Pressable>
                    ) : isErrored ? (
                      <Pressable
                        onPress={() => retryJob(job.jobId)}
                        hitSlop={8}
                        style={styles.circleWhiteBtn}
                        accessibilityLabel="Retry download"
                      >
                        <RotateCcw size={14} color="#000000" />
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => openJobModal(job.jobId)}
                        hitSlop={8}
                        style={styles.circleDarkBtn}
                      >
                        <ActivityIndicator size="small" color="#E50914" />
                      </Pressable>
                    )}

                    <Pressable
                      onPress={() => setActionSheetTarget({ kind: 'job', job })}
                      hitSlop={8}
                      style={styles.moreBtn}
                      accessibilityLabel="More options"
                    >
                      <MoreVertical size={18} color="#A3A3A3" />
                    </Pressable>
                  </View>
                </Pressable>
              );
            })}

            {showCompleted && downloads.length > 0 && (
              <>
                {filterTab === 'all' && activeJobs.length > 0 && (
                  <Text style={styles.sectionDividerTitle}>Saved Offline</Text>
                )}
                {downloads.map((entry) => {
                  const posterUri = getImageUrl(entry.item.poster_path, 'w200');
                  const title =
                    entry.item.media_type === 'movie'
                      ? entry.item.title
                      : entry.item.name || entry.item.title;
                  const isOffline = Boolean(entry.localUri || entry.publicUri);
                  const isExportingThis = exportingId === entry.id;
                  const epLabel =
                    entry.item.media_type === 'tv' && entry.season && entry.episode
                      ? `S${entry.season} : E${entry.episode} • `
                      : '';
                  const subNote = entry.publicDisplayPath
                    ? entry.publicDisplayPath
                    : isOffline
                      ? 'App offline storage'
                      : 'Bookmarked';

                  return (
                    <Pressable
                      key={entry.id}
                      onPress={() => handlePlayCompleted(entry)}
                      style={({ pressed }) => [styles.mediaRow, pressed && { opacity: 0.88 }]}
                    >
                      <View style={styles.thumbWrap}>
                        {posterUri ? (
                          <Image
                            source={{ uri: posterUri }}
                            style={styles.poster}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <View style={[styles.poster, styles.posterFallback]}>
                            <HardDrive size={18} color="#4ADE80" />
                          </View>
                        )}
                        <View style={styles.ribbonCorner}>
                          <NetflixRibbon width={8} height={13} />
                        </View>
                      </View>

                      <View style={styles.rowCenter}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        <Text style={styles.rowMeta} numberOfLines={1}>
                          {epLabel}
                          {entry.quality} • {entry.sizeLabel}
                        </Text>
                        <View style={styles.savedPathRow}>
                          {isOffline && (
                            <View
                              style={[
                                styles.savedDot,
                                entry.publicDisplayPath && styles.savedDotPhone,
                              ]}
                            />
                          )}
                          <Text style={styles.savedPathText} numberOfLines={1}>
                            {isExportingThis ? 'Saving to imax folder...' : subNote}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.rowControls}>
                        <Pressable
                          onPress={() => handlePlayCompleted(entry)}
                          hitSlop={8}
                          style={styles.circleWhiteBtn}
                          accessibilityLabel={`Play ${title}`}
                        >
                          <Play
                            size={14}
                            color="#000000"
                            fill="#000000"
                            style={{ marginLeft: 1.5 }}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => setActionSheetTarget({ kind: 'entry', entry })}
                          hitSlop={8}
                          style={styles.moreBtn}
                          accessibilityLabel="More options"
                        >
                          <MoreVertical size={18} color="#A3A3A3" />
                        </Pressable>
                      </View>
                    </Pressable>
                  );
                })}
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Netflix-Style Per-Item Bottom Action Sheet */}
      <Modal
        visible={Boolean(actionSheetTarget)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setActionSheetTarget(null)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActionSheetTarget(null)}
        >
          <Pressable
            style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom) }]}
            onPress={() => {}}
          >
            <View style={styles.sheetHandle} />

            {actionSheetTarget?.kind === 'job' && (() => {
              const job = actionSheetTarget.job;
              const name = job.fileName || job.target.title;
              const isDl = job.phase === 'downloading';
              const isProbing = job.phase === 'probing';
              const isSaving = job.phase === 'saving_storage';

              return (
                <>
                  <Text style={styles.sheetTitle} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.sheetSub} numberOfLines={1}>
                    {job.winner?.name ?? 'Auto'} • {job.threads} connections
                  </Text>

                  {isDl ? (
                    <Pressable
                      onPress={() => {
                        pauseJob(job.jobId);
                        setActionSheetTarget(null);
                      }}
                      style={styles.sheetItem}
                    >
                      <Pause size={18} color="#FFFFFF" />
                      <Text style={styles.sheetItemText}>Pause Download</Text>
                    </Pressable>
                  ) : !isProbing && !isSaving ? (
                    <Pressable
                      onPress={() => {
                        resumeJob(job.jobId, true);
                        setActionSheetTarget(null);
                      }}
                      style={styles.sheetItem}
                    >
                      <Play size={18} color="#FFFFFF" />
                      <Text style={styles.sheetItemText}>
                        {job.phase === 'queued' ? 'Force Start Now' : 'Resume Download'}
                      </Text>
                    </Pressable>
                  ) : null}

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      setManualRefreshTarget({
                        jobId: job.jobId,
                        title: name,
                        url: job.winner?.streamUrl || '',
                      });
                    }}
                    style={styles.sheetItem}
                  >
                    <RefreshCw size={18} color="#FFFFFF" />
                    <Text style={styles.sheetItemText}>Refresh Expired Link</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      openJobModal(job.jobId);
                    }}
                    style={styles.sheetItem}
                  >
                    <Gauge size={18} color="#FFFFFF" />
                    <Text style={styles.sheetItemText}>Server Benchmark &amp; Speed Log</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      setRenameTarget({ jobId: job.jobId, value: name });
                    }}
                    style={styles.sheetItem}
                  >
                    <Edit3 size={18} color="#FFFFFF" />
                    <Text style={styles.sheetItemText}>Rename File</Text>
                  </Pressable>

                  {job.winner?.streamUrl && (
                    <Pressable
                      onPress={() => {
                        const u = job.winner?.streamUrl || '';
                        setActionSheetTarget(null);
                        void Share.share({ message: u });
                      }}
                      style={styles.sheetItem}
                    >
                      <Link2 size={18} color="#FFFFFF" />
                      <Text style={styles.sheetItemText}>Share / Copy Stream URL</Text>
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      if (isProbing || isDl || isSaving) {
                        cancelJob(job.jobId);
                      } else {
                        dismissJob(job.jobId);
                      }
                    }}
                    style={styles.sheetItem}
                  >
                    <Trash2 size={18} color="#E50914" />
                    <Text style={[styles.sheetItemText, styles.sheetItemDanger]}>
                      Cancel &amp; Delete Partial Files
                    </Text>
                  </Pressable>
                </>
              );
            })()}

            {actionSheetTarget?.kind === 'entry' && (() => {
              const entry = actionSheetTarget.entry;
              const title =
                entry.item.media_type === 'movie'
                  ? entry.item.title
                  : entry.item.name || entry.item.title;
              const isOffline = Boolean(entry.localUri || entry.publicUri);

              return (
                <>
                  <Text style={styles.sheetTitle} numberOfLines={1}>
                    {title}
                  </Text>
                  <Text style={styles.sheetSub} numberOfLines={1}>
                    {entry.quality} • {entry.sizeLabel}
                  </Text>

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      handlePlayCompleted(entry);
                    }}
                    style={styles.sheetItem}
                  >
                    <Play size={18} color="#FFFFFF" />
                    <Text style={styles.sheetItemText}>Play Offline</Text>
                  </Pressable>

                  {isOffline && !entry.publicDisplayPath && (
                    <Pressable
                      onPress={() => {
                        setActionSheetTarget(null);
                        void handleExportCompleted(entry);
                      }}
                      style={styles.sheetItem}
                    >
                      <FolderOpen size={18} color="#4ADE80" />
                      <Text style={styles.sheetItemText}>Save to Phone &apos;imax&apos; Folder</Text>
                    </Pressable>
                  )}

                  {entry.sourceM3u8Url && (
                    <Pressable
                      onPress={() => {
                        const u = entry.sourceM3u8Url || '';
                        setActionSheetTarget(null);
                        void Share.share({ message: u });
                      }}
                      style={styles.sheetItem}
                    >
                      <Link2 size={18} color="#FFFFFF" />
                      <Text style={styles.sheetItemText}>Share Source Stream URL</Text>
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => {
                      setActionSheetTarget(null);
                      removeDownload(entry.id);
                    }}
                    style={styles.sheetItem}
                  >
                    <Trash2 size={18} color="#E50914" />
                    <Text style={[styles.sheetItemText, styles.sheetItemDanger]}>
                      Delete Download
                    </Text>
                  </Pressable>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Add URL / Batch Modal */}
      <Modal
        visible={addLinkVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setAddLinkVisible(false)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHead}>
              <Text style={styles.dialogTitle}>
                {batchMode ? 'Batch Queue URLs' : 'Download Stream Link'}
              </Text>
              <Pressable onPress={() => setAddLinkVisible(false)} hitSlop={8}>
                <X size={20} color="#A3A3A3" />
              </Pressable>
            </View>

            <View style={styles.modeSwitchRow}>
              <Pressable
                onPress={() => setBatchMode(false)}
                style={[styles.modeChip, !batchMode && styles.modeChipActive]}
              >
                <Text style={[styles.modeChipText, !batchMode && styles.modeChipTextActive]}>
                  Single URL
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setBatchMode(true)}
                style={[styles.modeChip, batchMode && styles.modeChipActive]}
              >
                <Text style={[styles.modeChipText, batchMode && styles.modeChipTextActive]}>
                  Batch Links
                </Text>
              </Pressable>
            </View>

            <TextInput
              value={addLinkText}
              onChangeText={setAddLinkText}
              placeholder={
                batchMode
                  ? 'Paste .m3u8 or .mp4 URLs (one per line)...'
                  : 'https://.../video.mp4 or stream.m3u8'
              }
              placeholderTextColor="#666666"
              multiline={batchMode}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.dialogInput, batchMode && { height: 110, textAlignVertical: 'top' }]}
            />

            <Pressable
              onPress={() => void handleOpenAddSingleOrBatch()}
              style={styles.dialogPrimaryBtn}
            >
              <Text style={styles.dialogPrimaryText}>
                {batchMode ? 'Add All to Queue' : 'Inspect & Download'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Refresh Expired Link Dialog */}
      <Modal
        visible={Boolean(manualRefreshTarget)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setManualRefreshTarget(null)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHead}>
              <Text style={styles.dialogTitle} numberOfLines={1}>
                Refresh Expired Link
              </Text>
              <Pressable onPress={() => setManualRefreshTarget(null)} hitSlop={8}>
                <X size={20} color="#A3A3A3" />
              </Pressable>
            </View>
            <Text style={styles.dialogHint}>
              Keep your downloaded progress for &quot;{manualRefreshTarget?.title}&quot; and resume
              with a fresh stream URL from the player grabber or clipboard.
            </Text>

            <TextInput
              value={manualRefreshTarget?.url ?? ''}
              onChangeText={(txt) =>
                setManualRefreshTarget((prev) => (prev ? { ...prev, url: txt } : null))
              }
              placeholder="Paste refreshed .m3u8 or .mp4 URL..."
              placeholderTextColor="#666666"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.dialogInput}
            />

            <Pressable
              onPress={() => {
                if (manualRefreshTarget?.url.trim()) {
                  applyRefreshedStream(
                    manualRefreshTarget.jobId,
                    manualRefreshTarget.url.trim()
                  );
                  setManualRefreshTarget(null);
                }
              }}
              style={styles.dialogPrimaryBtn}
            >
              <Text style={styles.dialogPrimaryText}>Resume with Link</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Rename Task Dialog */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setRenameTarget(null)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHead}>
              <Text style={styles.dialogTitle}>Rename Download</Text>
              <Pressable onPress={() => setRenameTarget(null)} hitSlop={8}>
                <X size={20} color="#A3A3A3" />
              </Pressable>
            </View>
            <TextInput
              value={renameTarget?.value ?? ''}
              onChangeText={(txt) =>
                setRenameTarget((prev) => (prev ? { ...prev, value: txt } : null))
              }
              placeholder="File name"
              placeholderTextColor="#666666"
              style={styles.dialogInput}
            />
            <Pressable
              onPress={() => {
                if (renameTarget) {
                  renameJob(renameTarget.jobId, renameTarget.value);
                  setRenameTarget(null);
                }
              }}
              style={styles.dialogPrimaryBtn}
            >
              <Text style={styles.dialogPrimaryText}>Save Name</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Download Settings Bottom Sheet */}
      <Modal
        visible={settingsVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setSettingsVisible(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setSettingsVisible(false)}
        >
          <Pressable
            style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom) }]}
            onPress={() => {}}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.dialogHead}>
              <Text style={styles.dialogTitle}>Download Settings</Text>
              <Pressable onPress={() => setSettingsVisible(false)} hitSlop={8}>
                <X size={20} color="#A3A3A3" />
              </Pressable>
            </View>

            <Text style={styles.settingLabel}>Simultaneous Downloads</Text>
            <View style={styles.chipsRow}>
              {[1, 2, 3, 4].map((n) => {
                const active = idmSettings.maxConcurrentDownloads === n;
                return (
                  <Pressable
                    key={n}
                    onPress={() => updateIdmSettings({ maxConcurrentDownloads: n })}
                    style={[styles.settingChip, active && styles.settingChipActive]}
                  >
                    <Text
                      style={[
                        styles.settingChipText,
                        active && styles.settingChipTextActive,
                      ]}
                    >
                      {n}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.settingLabel}>Parallel Connections / Parts</Text>
            <View style={styles.chipsRow}>
              {[1, 4, 6, 8, 12, 16].map((n) => {
                const active = idmSettings.defaultThreads === n;
                return (
                  <Pressable
                    key={n}
                    onPress={() => updateIdmSettings({ defaultThreads: n })}
                    style={[styles.settingChip, active && styles.settingChipActive]}
                  >
                    <Text
                      style={[
                        styles.settingChipText,
                        active && styles.settingChipTextActive,
                      ]}
                    >
                      {n}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.settingLabel}>Speed Cap</Text>
            <View style={styles.chipsRow}>
              {SPEED_PRESETS.map((p) => {
                const active = idmSettings.speedLimitKbps === p.kbps;
                return (
                  <Pressable
                    key={p.kbps}
                    onPress={() => updateIdmSettings({ speedLimitKbps: p.kbps })}
                    style={[styles.settingChip, active && styles.settingChipActive]}
                  >
                    <Text
                      style={[
                        styles.settingChipText,
                        active && styles.settingChipTextActive,
                      ]}
                    >
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.settingsActionsCol}>
              <Pressable
                onPress={() => void choosePhoneStorageFolder()}
                style={styles.sheetActionBtn}
              >
                <FolderOpen size={17} color="#4ADE80" />
                <Text style={styles.sheetItemText}>
                  Change Phone &apos;imax&apos; Folder
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setSettingsVisible(false);
                  setHlsLabVisible(true);
                }}
                style={styles.sheetActionBtn}
              >
                <HardDrive size={17} color="#FFFFFF" />
                <Text style={styles.sheetItemText}>HLS Speed Test Lab</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <IdmAddDownloadModal
        visible={Boolean(pendingAddTarget)}
        target={pendingAddTarget}
        onClose={() => setPendingAddTarget(null)}
      />

      <HlsDownloadTestModal
        visible={hlsLabVisible}
        onClose={() => setHlsLabVisible(false)}
        onPlayOffline={(entry) => setOfflinePlayer({ visible: true, entry })}
      />

      {offlinePlayer.entry?.localUri && (
        <OfflineVideoModal
          visible={offlinePlayer.visible}
          onClose={() => setOfflinePlayer((prev) => ({ ...prev, visible: false }))}
          title={
            offlinePlayer.entry.item.media_type === 'movie'
              ? offlinePlayer.entry.item.title
              : offlinePlayer.entry.item.name || offlinePlayer.entry.item.title
          }
          localUri={offlinePlayer.entry.localUri}
          localFormat={offlinePlayer.entry.localFormat}
          sizeLabel={offlinePlayer.entry.sizeLabel}
          item={offlinePlayer.entry.item}
          season={offlinePlayer.entry.season}
          episode={offlinePlayer.entry.episode}
        />
      )}
    </View>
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
    paddingTop: 6,
    paddingBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    padding: 4,
    marginLeft: -4,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  headerIconBtn: {
    padding: 4,
  },
  pillsContainer: {
    paddingBottom: 10,
  },
  pillRow: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.34)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#E5E5E5',
  },
  pillTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
  scrollBody: {
    paddingHorizontal: 14,
    paddingBottom: 32,
  },
  smartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141414',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#242424',
    marginBottom: 14,
    gap: 10,
  },
  smartBarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  smartBarTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  smartBarSub: {
    color: '#8C8C8C',
    fontSize: 11,
    marginTop: 1,
  },
  queueTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#242424',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  queueToggleText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  listCol: {
    gap: 10,
  },
  mediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121212',
    borderRadius: 6,
    padding: 8,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#242424',
  },
  thumbWrap: {
    position: 'relative',
    width: 56,
    height: 82,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#1F1F1F',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  fallbackFormat: {
    color: '#D4D4D4',
    fontSize: 10,
    fontWeight: '700',
  },
  ribbonCorner: {
    position: 'absolute',
    top: 4,
    left: 4,
  },
  rowCenter: {
    flex: 1,
    gap: 4,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  rowMeta: {
    color: '#A3A3A3',
    fontSize: 12,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: '#2B2B2B',
    overflow: 'hidden',
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusLeft: {
    flex: 1,
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '600',
  },
  statusDownloading: {
    color: '#E5E5E5',
  },
  statusError: {
    color: '#F87171',
  },
  statusRight: {
    color: '#8C8C8C',
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  savedPathRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  savedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#A3A3A3',
  },
  savedDotPhone: {
    backgroundColor: '#4ADE80',
  },
  savedPathText: {
    flex: 1,
    color: '#8C8C8C',
    fontSize: 11,
  },
  rowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  circleWhiteBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleDarkBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#242424',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreBtn: {
    padding: 4,
  },
  sectionDividerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 2,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 54,
    paddingHorizontal: 22,
  },
  emptyCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  emptySub: {
    color: '#9CA3AF',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 22,
  },
  emptyBtns: {
    width: '100%',
    gap: 10,
    alignItems: 'center',
  },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 4,
    minWidth: 220,
  },
  emptyPrimaryText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700',
  },
  emptySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1C1C1C',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#333333',
    minWidth: 220,
  },
  emptySecondaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#141414',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#2B2B2B',
    gap: 6,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#404040',
    marginBottom: 8,
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  sheetSub: {
    color: '#8C8C8C',
    fontSize: 12,
    marginBottom: 8,
  },
  sheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  sheetItemText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  sheetItemDanger: {
    color: '#E50914',
  },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  dialogCard: {
    backgroundColor: '#141414',
    borderRadius: 10,
    padding: 16,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    gap: 12,
  },
  dialogHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dialogTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  dialogHint: {
    color: '#A3A3A3',
    fontSize: 12.5,
    lineHeight: 18,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 4,
    backgroundColor: '#222222',
    alignItems: 'center',
  },
  modeChipActive: {
    backgroundColor: '#FFFFFF',
  },
  modeChipText: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeChipTextActive: {
    color: '#000000',
  },
  dialogInput: {
    backgroundColor: '#0A0A0A',
    borderWidth: 1,
    borderColor: '#2E2E2E',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13,
  },
  dialogPrimaryBtn: {
    backgroundColor: '#E50914',
    paddingVertical: 11,
    borderRadius: 4,
    alignItems: 'center',
  },
  dialogPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  settingLabel: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  settingChip: {
    backgroundColor: '#222222',
    borderRadius: 15,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#333333',
  },
  settingChipActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  settingChipText: {
    color: '#E5E5E5',
    fontSize: 12.5,
    fontWeight: '600',
  },
  settingChipTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
  settingsActionsCol: {
    gap: 8,
    marginTop: 8,
  },
  sheetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1E1E1E',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 6,
  },
});
