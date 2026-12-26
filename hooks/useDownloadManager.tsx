import { ContentItem } from '@/api/getProviders';
import {
  extractHostname,
  isAllowedNavigationUrl,
} from '@/constants/redirectBlocker';
import {
  buildStreamGrabberBeforeLoadScript,
  isIgnoredPlayerIframeUrl,
} from '@/constants/streamGrabber';
import { resolvePlayerUrl, VIDEO_SOURCES } from '@/constants/videoSources';
import { buildDownloadId, DownloadEntry, useLibrary } from '@/hooks/useLibrary';
import {
  deleteOfflineDirectory,
  downloadAndCompileHls,
  downloadDirectMp4,
  formatBytes,
  formatDuration,
  formatSpeed,
  getDownloadJobDirectoryUri,
  getSourceFilesForExport,
  HlsDownloadProgress,
  HlsQualityTarget,
  probeStreamSpeed,
} from '@/utils/hlsDownloader';
import {
  attachNativeStreamGrabber,
  buildHeadersFromNativeEvent,
  isNativeStreamGrabberAvailable,
  stopNativeDownloadNotification,
  subscribeNativeInterceptedStreams,
  updateNativeDownloadNotification,
} from '@/utils/nativeStreamGrabber';
import {
  exportFilesToPublicImaxFolder,
  isPublicDirectoryAccessible,
  pickPhoneStorageFolder,
} from '@/utils/publicStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FolderOpen, HardDrive, X } from 'lucide-react-native';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Modal,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

const IDM_TASKS_STORAGE_KEY = '@imax_idm_tasks_v1';
const IDM_SETTINGS_STORAGE_KEY = '@imax_idm_settings_v1';

const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export interface IdmSettings {
  maxConcurrentDownloads: number;
  defaultThreads: number;
  speedLimitKbps: number;
  desktopUserAgent: boolean;
}

export const DEFAULT_IDM_SETTINGS: IdmSettings = {
  maxConcurrentDownloads: 2,
  defaultThreads: 6,
  speedLimitKbps: 0,
  desktopUserAgent: false,
};

export interface DownloadTargetRequest {
  contentId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  season?: number;
  episode?: number;
  episodeName?: string;
  quality: '480p' | '720p' | '1080p';
  qualityTarget?: HlsQualityTarget;
  sizeLabel: string;
  item: ContentItem;
}

export interface DirectHlsRequest {
  title: string;
  m3u8Url: string;
  quality: HlsQualityTarget;
}

export interface GrabbedStreamDownloadRequest {
  contentId?: number;
  mediaType?: 'movie' | 'tv';
  title: string;
  fileName?: string;
  season?: number;
  episode?: number;
  qualityTarget?: HlsQualityTarget;
  sizeLabel?: string;
  estimatedBytes?: number;
  resumable?: boolean;
  item?: ContentItem;
  streamUrl: string;
  kind: 'hls' | 'mp4';
  headers?: Record<string, string>;
  sourceName?: string;
  refererUrl?: string;
  threads?: number;
  startPaused?: boolean;
  openModal?: boolean;
}

export type ServerProbeStatus =
  | 'pending'
  | 'checking'
  | 'benchmarking'
  | 'ready'
  | 'skipped';

export interface ServerProbeRow {
  id: string;
  name: string;
  domain: string;
  status: ServerProbeStatus;
  detail?: string;
  speedBytesPerSec?: number;
  estimatedBytes?: number;
  resumable?: boolean;
  streamUrl?: string;
  kind?: 'hls' | 'mp4';
  headers?: Record<string, string>;
  candidateUrls?: string[];
}

export type RunnerPhase =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'paused'
  | 'saving_storage'
  | 'done'
  | 'no_stream'
  | 'error';

export interface ActiveDownloadJob {
  jobId: string;
  downloadId: string;
  storageKey: string;
  sourceKind: 'server_probe' | 'direct_hls' | 'grabbed_stream';
  target: DownloadTargetRequest;
  fileName?: string;
  threads: number;
  refererUrl?: string;
  phase: RunnerPhase;
  probeIndex: number;
  rows: ServerProbeRow[];
  winner: ServerProbeRow | null;
  progress: HlsDownloadProgress | null;
  elapsedSeconds: number;
  errorText: string | null;
  publicExportNote: string | null;
  completedEntry: DownloadEntry | null;
  completedStats: { elapsedSeconds: number; avgBytesPerSec: number } | null;
  createdAt: number;
}

interface DownloadManagerContextValue {
  jobs: ActiveDownloadJob[];
  activeJobs: ActiveDownloadJob[];
  activeJobCount: number;
  totalDownloadSpeedBps: number;
  runnerModalJobId: string | null;
  runnerModalJob: ActiveDownloadJob | null;
  idmSettings: IdmSettings;
  updateIdmSettings: (patch: Partial<IdmSettings>) => void;
  startSmartDownload: (target: DownloadTargetRequest) => Promise<string | null>;
  startDirectHlsDownload: (req: DirectHlsRequest) => Promise<string | null>;
  startGrabbedStreamDownload: (req: GrabbedStreamDownloadRequest) => Promise<string | null>;
  openJobModal: (jobId: string) => void;
  closeJobModal: () => void;
  pauseJob: (jobId: string) => void;
  resumeJob: (jobId: string, forceStart?: boolean) => void;
  retryJob: (jobId: string) => void;
  pauseAllJobs: () => void;
  resumeAllJobs: () => void;
  renameJob: (jobId: string, nextFileName: string) => void;
  applyRefreshedStream: (
    jobId: string,
    newStreamUrl: string,
    newHeaders?: Record<string, string>,
    newKind?: 'hls' | 'mp4'
  ) => void;
  cancelJob: (jobId: string) => void;
  dismissJob: (jobId: string) => void;
  skipCurrentServer: (jobId: string) => void;
  downloadFastestServerNow: (jobId: string) => void;
  startManualUrlForJob: (jobId: string, manualUrl: string) => Promise<void>;
  saveBookmarkForJob: (jobId: string) => void;
  getJobForItem: (
    contentId: number,
    mediaType: 'movie' | 'tv',
    season?: number,
    episode?: number
  ) => ActiveDownloadJob | undefined;
  exportExistingDownloadToPhone: (entry: DownloadEntry) => Promise<boolean>;
  choosePhoneStorageFolder: () => Promise<boolean>;
}

const DownloadManagerContext = createContext<DownloadManagerContextValue | null>(null);

function qualityToTarget(target: DownloadTargetRequest): HlsQualityTarget {
  if (target.qualityTarget) return target.qualityTarget;
  if (target.quality === '1080p') return 1080;
  if (target.quality === '720p') return 720;
  return 480;
}

function qualityTargetToLabel(q: HlsQualityTarget): '480p' | '720p' | '1080p' {
  if (q >= 1080) return '1080p';
  if (q >= 720) return '720p';
  return '480p';
}

function inferStreamKind(url: string): 'hls' | 'mp4' {
  return /\.mp4(\?|$|#)/i.test(url) ? 'mp4' : 'hls';
}

function createInitialProbeRows(): ServerProbeRow[] {
  return VIDEO_SOURCES.map((s, idx) => ({
    id: s.id,
    name: s.name,
    domain: s.domain,
    status: idx === 0 ? 'checking' : 'pending',
    detail: idx === 0 ? 'Opening page...' : 'Queued',
    candidateUrls: [],
  }));
}

/**
 * 1DM-style picker: prefers benchmarked fast rows, then any row that kept a
 * captured fallback streamUrl + headers so probing never vetoes a real stream.
 */
function pickBestCandidateRow(list: ServerProbeRow[]): ServerProbeRow | null {
  const ready = list.filter(
    (r) => r.status === 'ready' && r.streamUrl && (r.speedBytesPerSec ?? 0) > 0
  );
  if (ready.length > 0) {
    return [...ready].sort(
      (a, b) => (b.speedBytesPerSec ?? 0) - (a.speedBytesPerSec ?? 0)
    )[0];
  }

  const fallback = list.find((r) => Boolean(r.streamUrl));
  if (!fallback?.streamUrl) return null;

  return {
    ...fallback,
    status: 'ready',
    kind: fallback.kind ?? inferStreamKind(fallback.streamUrl),
    speedBytesPerSec: fallback.speedBytesPerSec ?? 64 * 1024,
  };
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (err instanceof Error) {
    if (err.name === 'AbortError') return true;
    const msg = err.message.toLowerCase();
    return msg.includes('canceled') || msg.includes('cancelled') || msg.includes('aborted');
  }
  return false;
}

export function DownloadManagerProvider({ children }: { children: React.ReactNode }) {
  const {
    publicStorageRootUri,
    storagePromptDismissed,
    addDownload,
    updateDownloadPublicInfo,
    setPublicStorageFolder,
    dismissStoragePrompt,
  } = useLibrary();

  const [jobs, setJobs] = useState<ActiveDownloadJob[]>([]);
  const [idmSettings, setIdmSettings] = useState<IdmSettings>(DEFAULT_IDM_SETTINGS);
  const [tasksHydrated, setTasksHydrated] = useState(false);
  const [runnerModalJobId, setRunnerModalJobId] = useState<string | null>(null);
  const [folderPromptVisible, setFolderPromptVisible] = useState(false);
  const [probeOverride, setProbeOverride] = useState<{
    jobId: string;
    index: number;
    uri: string;
    referer: string;
    hop: number;
  } | null>(null);

  const jobsRef = useRef<ActiveDownloadJob[]>([]);
  const idmSettingsRef = useRef<IdmSettings>(DEFAULT_IDM_SETTINGS);
  const runnerModalJobIdRef = useRef<string | null>(null);
  const publicRootRef = useRef<string | undefined>(publicStorageRootUri);
  const folderPromptResolverRef = useRef<(() => void) | null>(null);
  const notifPermissionAskedRef = useRef(false);

  const probeAbortsRef = useRef<Map<string, AbortController>>(new Map());
  const downloadAbortsRef = useRef<Map<string, AbortController>>(new Map());
  const abortIntentRef = useRef<Map<string, 'pause' | 'cancel'>>(new Map());
  const startTimesRef = useRef<Map<string, number>>(new Map());

  const activeProbeStepRef = useRef<{ jobId: string; index: number }>({
    jobId: '',
    index: -1,
  });
  const seenProbeUrlsRef = useRef<Set<string>>(new Set());
  const benchmarkRunningRef = useRef(false);
  const lastRejectReasonRef = useRef<string | null>(null);
  const iframeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  useEffect(() => {
    idmSettingsRef.current = idmSettings;
  }, [idmSettings]);

  // Hydrate persisted 1DM settings and resumable paused/queued tasks on startup.
  useEffect(() => {
    let mounted = true;
    Promise.all([
      AsyncStorage.getItem(IDM_SETTINGS_STORAGE_KEY),
      AsyncStorage.getItem(IDM_TASKS_STORAGE_KEY),
    ])
      .then(([rawSettings, rawTasks]) => {
        if (!mounted) return;
        if (rawSettings) {
          try {
            const parsed = JSON.parse(rawSettings) as Partial<IdmSettings>;
            setIdmSettings({
              maxConcurrentDownloads: Math.max(
                1,
                Math.min(4, Number(parsed.maxConcurrentDownloads) || 2)
              ),
              defaultThreads: Math.max(
                1,
                Math.min(16, Number(parsed.defaultThreads) || 6)
              ),
              speedLimitKbps: Math.max(0, Number(parsed.speedLimitKbps) || 0),
              desktopUserAgent: Boolean(parsed.desktopUserAgent),
            });
          } catch {
            // Keep default settings
          }
        }
        if (rawTasks) {
          try {
            const parsedTasks = JSON.parse(rawTasks) as ActiveDownloadJob[];
            if (Array.isArray(parsedTasks)) {
              const restored = parsedTasks
                .filter((j) => j && j.jobId && j.winner?.streamUrl && j.phase !== 'done')
                .map((j) => ({
                  ...j,
                  phase:
                    j.phase === 'downloading' ||
                    j.phase === 'saving_storage' ||
                    j.phase === 'queued'
                      ? ('paused' as const)
                      : j.phase,
                  progress: j.progress
                    ? {
                        ...j.progress,
                        speedBytesPerSec: 0,
                        message:
                          j.phase === 'error'
                            ? j.progress.message
                            : 'Paused — tap Resume to continue',
                      }
                    : null,
                }));
              if (restored.length > 0) {
                setJobs((prev) => {
                  const existingIds = new Set(prev.map((p) => p.jobId));
                  return [...prev, ...restored.filter((r) => !existingIds.has(r.jobId))];
                });
              }
            }
          } catch {
            // Ignore malformed persisted queue
          }
        }
      })
      .finally(() => {
        if (mounted) setTasksHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const updateIdmSettings = useCallback((patch: Partial<IdmSettings>) => {
    setIdmSettings((prev) => {
      const next: IdmSettings = {
        maxConcurrentDownloads: Math.max(
          1,
          Math.min(4, Number(patch.maxConcurrentDownloads ?? prev.maxConcurrentDownloads) || 2)
        ),
        defaultThreads: Math.max(
          1,
          Math.min(16, Number(patch.defaultThreads ?? prev.defaultThreads) || 6)
        ),
        speedLimitKbps: Math.max(0, Number(patch.speedLimitKbps ?? prev.speedLimitKbps) || 0),
        desktopUserAgent: Boolean(patch.desktopUserAgent ?? prev.desktopUserAgent),
      };
      void AsyncStorage.setItem(IDM_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const requestAndroidNotifPermOnce = useCallback(async () => {
    if (Platform.OS !== 'android' || notifPermissionAskedRef.current) return;
    notifPermissionAskedRef.current = true;
    try {
      const perm = PermissionsAndroid.PERMISSIONS?.POST_NOTIFICATIONS;
      if (perm && Number(Platform.Version) >= 33) {
        await PermissionsAndroid.request(perm);
      }
    } catch {
      // Ignore permission prompt failures
    }
  }, []);

  useEffect(() => {
    runnerModalJobIdRef.current = runnerModalJobId;
  }, [runnerModalJobId]);

  useEffect(() => {
    publicRootRef.current = publicStorageRootUri;
  }, [publicStorageRootUri]);

  useEffect(() => {
    const abortsProbe = probeAbortsRef.current;
    const abortsDl = downloadAbortsRef.current;
    return () => {
      if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current);
      abortsProbe.forEach((ctrl) => ctrl.abort());
      abortsDl.forEach((ctrl) => ctrl.abort());
    };
  }, []);

  const updateJob = useCallback(
    (jobId: string, updater: (prev: ActiveDownloadJob) => ActiveDownloadJob) => {
      setJobs((prev) => prev.map((j) => (j.jobId === jobId ? updater(j) : j)));
    },
    []
  );

  const hasRunningTimers = useMemo(
    () => jobs.some((j) => j.phase === 'downloading' || j.phase === 'saving_storage'),
    [jobs]
  );

  useEffect(() => {
    if (!hasRunningTimers) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setJobs((prev) =>
        prev.map((job) => {
          if (job.phase !== 'downloading' && job.phase !== 'saving_storage') return job;
          const startedAt = startTimesRef.current.get(job.jobId) ?? job.createdAt;
          return {
            ...job,
            elapsedSeconds: (now - startedAt) / 1000,
          };
        })
      );
    }, 500);
    return () => clearInterval(timer);
  }, [hasRunningTimers]);

  const choosePhoneStorageFolder = useCallback(async (): Promise<boolean> => {
    try {
      const picked = await pickPhoneStorageFolder();
      publicRootRef.current = picked.uri;
      setPublicStorageFolder(picked.uri, picked.label);
      return true;
    } catch {
      return false;
    }
  }, [setPublicStorageFolder]);

  const ensurePhoneFolderPromptIfNeeded = useCallback(async () => {
    if (Platform.OS !== 'android') return;
    const currentRoot = publicRootRef.current;
    if (currentRoot && isPublicDirectoryAccessible(currentRoot)) return;
    if (storagePromptDismissed) return;

    await new Promise<void>((resolve) => {
      folderPromptResolverRef.current = resolve;
      setFolderPromptVisible(true);
    });
  }, [storagePromptDismissed]);

  const handlePromptChooseFolder = useCallback(async () => {
    await choosePhoneStorageFolder();
    setFolderPromptVisible(false);
    const res = folderPromptResolverRef.current;
    folderPromptResolverRef.current = null;
    res?.();
  }, [choosePhoneStorageFolder]);

  const handlePromptAppOnly = useCallback(() => {
    dismissStoragePrompt();
    setFolderPromptVisible(false);
    const res = folderPromptResolverRef.current;
    folderPromptResolverRef.current = null;
    res?.();
  }, [dismissStoragePrompt]);

  const persistSignature = useMemo(
    () =>
      jobs
        .filter((j) => j.winner?.streamUrl && j.phase !== 'done' && j.phase !== 'probing')
        .map(
          (j) =>
            `${j.jobId}:${j.phase}:${j.progress?.percent ?? 0}:${j.winner?.streamUrl}:${
              j.fileName ?? ''
            }:${j.threads}`
        )
        .join('|'),
    [jobs]
  );

  useEffect(() => {
    if (!tasksHydrated) return;
    const timer = setTimeout(() => {
      const serializable = jobsRef.current.filter(
        (j) => j.winner?.streamUrl && j.phase !== 'done' && j.phase !== 'probing'
      );
      void AsyncStorage.setItem(IDM_TASKS_STORAGE_KEY, JSON.stringify(serializable));
    }, 600);
    return () => clearTimeout(timer);
  }, [tasksHydrated, persistSignature]);

  useEffect(() => {
    const running = jobs.filter(
      (j) => j.phase === 'downloading' || j.phase === 'saving_storage' || j.phase === 'probing'
    );
    if (running.length === 0) {
      stopNativeDownloadNotification();
      return;
    }

    const syncNotif = () => {
      const activeList = jobsRef.current.filter(
        (j) => j.phase === 'downloading' || j.phase === 'saving_storage' || j.phase === 'probing'
      );
      if (activeList.length === 0) {
        stopNativeDownloadNotification();
        return;
      }
      const primary = activeList[0];
      const pct = primary.progress?.percent ?? 0;
      const totalSpeed = activeList.reduce(
        (acc, j) => acc + (j.progress?.speedBytesPerSec ?? 0),
        0
      );
      const title =
        activeList.length === 1
          ? primary.fileName || primary.target.title
          : `Downloading ${activeList.length} files (${pct}%)`;
      const detail =
        primary.phase === 'probing'
          ? `Testing fastest server (${primary.probeIndex + 1}/${
              primary.rows.length || VIDEO_SOURCES.length
            })...`
          : primary.phase === 'saving_storage'
            ? `Saving to imax folder • ${pct}%`
            : `${pct}% • ${formatSpeed(totalSpeed)}${
                primary.progress?.estimatedRemainingSeconds !== undefined
                  ? ` • ${formatDuration(primary.progress.estimatedRemainingSeconds)} left`
                  : ''
              }`;
      updateNativeDownloadNotification(title, detail, pct, primary.phase === 'probing');
    };

    syncNotif();
    const timer = setInterval(syncNotif, 1_000);
    return () => clearInterval(timer);
  }, [jobs.length, hasRunningTimers]);

  const executeCandidateDownload = useCallback(
    async (
      jobId: string,
      chosen: ServerProbeRow,
      opts: { resumeIfExists?: boolean; triedUrls?: Set<string> } = {}
    ) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job || !chosen.streamUrl) return;

      void requestAndroidNotifPermOnce();

      probeAbortsRef.current.get(jobId)?.abort();
      probeAbortsRef.current.delete(jobId);
      if (activeProbeStepRef.current.jobId === jobId && iframeTimerRef.current) {
        clearTimeout(iframeTimerRef.current);
        iframeTimerRef.current = null;
      }

      abortIntentRef.current.delete(jobId);
      const controller = new AbortController();
      downloadAbortsRef.current.set(jobId, controller);
      const startedAt = Date.now();
      startTimesRef.current.set(jobId, startedAt);

      const settings = idmSettingsRef.current;
      const workerThreads = Math.max(1, Math.min(16, job.threads || settings.defaultThreads));
      const maxBytesPerSec =
        settings.speedLimitKbps > 0 ? settings.speedLimitKbps * 1024 : undefined;

      const triedUrls = opts.triedUrls ?? new Set<string>();
      triedUrls.add(chosen.streamUrl);

      const mergedHeaders: Record<string, string> = {
        ...(settings.desktopUserAgent ? { 'User-Agent': DESKTOP_USER_AGENT } : {}),
        ...(chosen.headers ?? {}),
      };

      updateJob(jobId, (prev) => ({
        ...prev,
        phase: 'downloading',
        winner: { ...chosen, headers: mergedHeaders },
        errorText: null,
        publicExportNote: null,
        elapsedSeconds: 0,
        progress:
          opts.resumeIfExists && prev.progress
            ? { ...prev.progress, message: `Resuming from ${chosen.name}...` }
            : {
                phase: 'downloading',
                completedSegments: 0,
                totalSegments: 0,
                downloadedBytes: 0,
                percent: 2,
                elapsedSeconds: 0,
                speedBytesPerSec: 0,
                activeConnections: workerThreads,
                message: `Connecting to ${chosen.name}...`,
              },
      }));

      const storageJobKey =
        job.storageKey ||
        `dl_${job.target.mediaType}_${job.target.contentId}_${
          job.target.mediaType === 'tv' && job.target.season && job.target.episode
            ? `s${job.target.season}e${job.target.episode}`
            : 'single'
        }_${job.createdAt}`;

      try {
        const kind = chosen.kind ?? inferStreamKind(chosen.streamUrl);
        const result =
          kind === 'mp4'
            ? await downloadDirectMp4({
                id: storageJobKey,
                mp4Url: chosen.streamUrl,
                headers: mergedHeaders,
                maxThreads: workerThreads,
                maxBytesPerSec,
                knownTotalBytes: chosen.estimatedBytes,
                knownResumable: chosen.resumable,
                preservePartialOnAbort: true,
                resumeIfExists: Boolean(opts.resumeIfExists),
                signal: controller.signal,
                onProgress: (p) => {
                  updateJob(jobId, (prev) =>
                    prev.phase === 'downloading' ? { ...prev, progress: p } : prev
                  );
                },
              })
            : await downloadAndCompileHls({
                id: storageJobKey,
                m3u8Url: chosen.streamUrl,
                quality: qualityToTarget(job.target),
                outputMode: 'm3u8',
                headers: mergedHeaders,
                maxThreads: workerThreads,
                maxBytesPerSec,
                preservePartialOnAbort: true,
                resumeIfExists: Boolean(opts.resumeIfExists),
                allowLiveSnapshot: true,
                signal: controller.signal,
                onProgress: (p) => {
                  updateJob(jobId, (prev) =>
                    prev.phase === 'downloading' ? { ...prev, progress: p } : prev
                  );
                },
              });

        if (controller.signal.aborted) {
          if (abortIntentRef.current.get(jobId) !== 'pause') {
            deleteOfflineDirectory(result.localDirUri);
          }
          return;
        }

        let publicUri: string | undefined;
        let publicDisplayPath: string | undefined;
        let publicNote: string | null = null;

        const latestBeforeExport = jobsRef.current.find((j) => j.jobId === jobId) ?? job;
        const rootUri = publicRootRef.current;
        if (rootUri && isPublicDirectoryAccessible(rootUri)) {
          const sourcePack = getSourceFilesForExport(
            result.localUri,
            result.localDirUri,
            result.localFormat
          );
          if (sourcePack) {
            const exportStartAt = Date.now();
            updateJob(jobId, (prev) => ({
              ...prev,
              phase: 'saving_storage',
              progress: {
                phase: 'compiling',
                completedSegments: result.totalSegments,
                totalSegments: result.totalSegments,
                downloadedBytes: 0,
                totalBytes: result.bytesSize,
                isTotalEstimated: false,
                percent: 93,
                elapsedSeconds: (Date.now() - startedAt) / 1000,
                estimatedRemainingSeconds: undefined,
                speedBytesPerSec: result.avgBytesPerSec,
                message: 'Saving into phone imax folder...',
              },
            }));

            try {
              const exported = await exportFilesToPublicImaxFolder({
                publicRootUri: rootUri,
                sourceFiles: sourcePack.files,
                ext: sourcePack.ext,
                mimeType: sourcePack.mimeType,
                meta: {
                  title: latestBeforeExport.target.title,
                  mediaType: latestBeforeExport.target.mediaType,
                  season: latestBeforeExport.target.season,
                  episode: latestBeforeExport.target.episode,
                  episodeName: latestBeforeExport.target.episodeName,
                  quality: latestBeforeExport.target.quality,
                  customFileName: latestBeforeExport.fileName,
                },
                signal: controller.signal,
                onProgress: (pct, written, totalExportBytes) => {
                  const mapped = Math.min(99, 93 + Math.round(pct * 0.06));
                  const exportSec = Math.max(0.15, (Date.now() - exportStartAt) / 1000);
                  const exportSpeed = written / exportSec;
                  const targetTotal = totalExportBytes || result.bytesSize;
                  const remSec =
                    exportSpeed > 0 && targetTotal > written
                      ? (targetTotal - written) / exportSpeed
                      : undefined;
                  updateJob(jobId, (prev) => ({
                    ...prev,
                    progress: {
                      phase: 'compiling',
                      completedSegments: result.totalSegments,
                      totalSegments: result.totalSegments,
                      downloadedBytes: written,
                      totalBytes: targetTotal,
                      isTotalEstimated: false,
                      percent: mapped,
                      elapsedSeconds: (Date.now() - startedAt) / 1000,
                      estimatedRemainingSeconds: remSec,
                      speedBytesPerSec: exportSpeed,
                      message: `Saving to imax (${formatBytes(written)} / ${formatBytes(
                        targetTotal
                      )})`,
                    },
                  }));
                },
              });
              publicUri = exported.publicUri;
              publicDisplayPath = exported.displayPath;
              publicNote = `Saved to phone storage: ${exported.displayPath}`;
            } catch (exportErr) {
              if (isAbortError(exportErr, controller.signal)) {
                if (abortIntentRef.current.get(jobId) !== 'pause') {
                  deleteOfflineDirectory(result.localDirUri);
                }
                return;
              }
              publicNote =
                exportErr instanceof Error
                  ? `Saved in app (phone folder export failed: ${exportErr.message})`
                  : 'Saved in app storage only.';
            }
          }
        } else {
          publicNote =
            'Saved in app only. Set a Phone Folder in Downloads to save in your phone imax folder.';
        }

        const totalElapsed = (Date.now() - startedAt) / 1000;
        const entryData: Omit<DownloadEntry, 'id' | 'downloadedAt'> = {
          item: latestBeforeExport.target.item,
          quality: latestBeforeExport.target.quality,
          season: latestBeforeExport.target.season,
          episode: latestBeforeExport.target.episode,
          episodeName: latestBeforeExport.target.episodeName,
          sizeLabel: formatBytes(result.bytesSize),
          localUri: result.localUri,
          localDirUri: result.localDirUri,
          localFormat: result.localFormat,
          publicUri,
          publicDisplayPath,
          sourceM3u8Url: chosen.streamUrl,
          bytesSize: result.bytesSize,
        };

        addDownload(entryData);

        const savedEntry: DownloadEntry = {
          ...entryData,
          id: job.downloadId,
          downloadedAt: Date.now(),
        };

        const finalStats = {
          elapsedSeconds: totalElapsed,
          avgBytesPerSec: result.bytesSize / Math.max(0.1, totalElapsed),
        };

        if (runnerModalJobIdRef.current === jobId) {
          updateJob(jobId, (prev) => ({
            ...prev,
            phase: 'done',
            elapsedSeconds: totalElapsed,
            publicExportNote: publicNote,
            completedEntry: savedEntry,
            completedStats: finalStats,
            progress: {
              phase: 'done',
              completedSegments: result.totalSegments,
              totalSegments: result.totalSegments,
              downloadedBytes: result.bytesSize,
              totalBytes: result.bytesSize,
              isTotalEstimated: false,
              percent: 100,
              elapsedSeconds: totalElapsed,
              estimatedRemainingSeconds: 0,
              speedBytesPerSec: finalStats.avgBytesPerSec,
              message: publicDisplayPath
                ? `Saved in ${publicDisplayPath}`
                : `Ready offline (${formatBytes(result.bytesSize)}) in ${formatDuration(
                    totalElapsed
                  )}`,
            },
          }));
        } else {
          setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
        }
      } catch (err) {
        const intent = abortIntentRef.current.get(jobId);
        abortIntentRef.current.delete(jobId);
        if (intent === 'pause') {
          updateJob(jobId, (prev) => ({
            ...prev,
            phase: 'paused',
            errorText: null,
            progress: prev.progress
              ? {
                  ...prev.progress,
                  speedBytesPerSec: 0,
                  message: 'Paused — tap Resume to continue',
                }
              : null,
          }));
          return;
        }
        if (intent === 'cancel' || isAbortError(err, controller.signal)) {
          deleteOfflineDirectory(getDownloadJobDirectoryUri(storageJobKey));
          return;
        }

        // 1DM-style token-rotation fallback: try next captured URL on the same row before failing
        const latestJob = jobsRef.current.find((j) => j.jobId === jobId);
        const matchingRow = latestJob?.rows.find((r) => r.id === chosen.id);
        const nextUrl = matchingRow?.candidateUrls?.find((u) => !triedUrls.has(u));
        if (nextUrl) {
          void executeCandidateDownload(
            jobId,
            {
              ...chosen,
              streamUrl: nextUrl,
              kind: inferStreamKind(nextUrl),
            },
            { resumeIfExists: opts.resumeIfExists, triedUrls }
          );
          return;
        }

        updateJob(jobId, (prev) => ({
          ...prev,
          phase: 'error',
          errorText:
            err instanceof Error ? err.message : 'Download failed on selected server.',
          progress: prev.progress ? { ...prev.progress, speedBytesPerSec: 0 } : null,
        }));
      } finally {
        downloadAbortsRef.current.delete(jobId);
        startTimesRef.current.delete(jobId);
      }
    },
    [addDownload, requestAndroidNotifPermOnce, updateJob]
  );

  const enqueueOrStartCandidate = useCallback(
    (
      jobId: string,
      chosen: ServerProbeRow,
      opts: { forceStart?: boolean; startPaused?: boolean; resumeIfExists?: boolean } = {}
    ) => {
      if (opts.startPaused) {
        updateJob(jobId, (prev) => ({
          ...prev,
          phase: 'paused',
          winner: chosen,
          errorText: null,
          progress: prev.progress ?? {
            phase: 'downloading',
            completedSegments: 0,
            totalSegments: 0,
            downloadedBytes: 0,
            percent: 0,
            elapsedSeconds: 0,
            speedBytesPerSec: 0,
            activeConnections: prev.threads,
            message: 'Paused in queue',
          },
        }));
        return;
      }

      const activeDlCount = jobsRef.current.filter(
        (j) =>
          j.jobId !== jobId &&
          (j.phase === 'downloading' || j.phase === 'saving_storage')
      ).length;
      if (!opts.forceStart && activeDlCount >= idmSettingsRef.current.maxConcurrentDownloads) {
        updateJob(jobId, (prev) => ({
          ...prev,
          phase: 'queued',
          winner: chosen,
          errorText: null,
          progress: prev.progress
            ? { ...prev.progress, speedBytesPerSec: 0, message: 'Waiting in queue...' }
            : {
                phase: 'downloading',
                completedSegments: 0,
                totalSegments: 0,
                downloadedBytes: 0,
                percent: 0,
                elapsedSeconds: 0,
                speedBytesPerSec: 0,
                activeConnections: prev.threads,
                message: 'Waiting in queue...',
              },
        }));
        return;
      }

      void executeCandidateDownload(jobId, chosen, { resumeIfExists: opts.resumeIfExists });
    },
    [executeCandidateDownload, updateJob]
  );

  useEffect(() => {
    const runningCount = jobs.filter(
      (j) => j.phase === 'downloading' || j.phase === 'saving_storage'
    ).length;
    if (runningCount >= idmSettings.maxConcurrentDownloads) return;

    const queuedCandidate = [...jobs]
      .reverse()
      .find((j) => j.phase === 'queued' && j.winner?.streamUrl);
    if (queuedCandidate?.winner) {
      void executeCandidateDownload(queuedCandidate.jobId, queuedCandidate.winner, {
        resumeIfExists: Boolean(
          queuedCandidate.progress && queuedCandidate.progress.downloadedBytes > 0
        ),
      });
    }
  }, [jobs, idmSettings.maxConcurrentDownloads, executeCandidateDownload]);

  const activeProbeJob = useMemo(
    () => jobs.find((j) => j.phase === 'probing') ?? null,
    [jobs]
  );
  const activeProbeJobId = activeProbeJob?.jobId ?? null;
  const activeProbeIndex = activeProbeJob?.probeIndex ?? -1;

  const advanceProbeForJob = useCallback(
    (jobId: string, expectedIdx: number, reasonText: string) => {
      const currentJob = jobsRef.current.find((j) => j.jobId === jobId);
      if (!currentJob || currentJob.phase !== 'probing') return;
      if (currentJob.probeIndex !== expectedIdx) return;

      if (iframeTimerRef.current) {
        clearTimeout(iframeTimerRef.current);
        iframeTimerRef.current = null;
      }
      probeAbortsRef.current.get(jobId)?.abort();
      probeAbortsRef.current.delete(jobId);

      const updatedRows = currentJob.rows.map((row, rIdx) => {
        if (rIdx === expectedIdx && (row.status === 'checking' || row.status === 'benchmarking')) {
          return {
            ...row,
            status: row.streamUrl ? ('ready' as const) : ('skipped' as const),
            speedBytesPerSec: row.streamUrl ? row.speedBytesPerSec ?? 64 * 1024 : row.speedBytesPerSec,
            detail: row.streamUrl
              ? 'Captured fallback ready'
              : lastRejectReasonRef.current || reasonText,
          };
        }
        if (rIdx === expectedIdx + 1 && row.status === 'pending') {
          return { ...row, status: 'checking' as const, detail: 'Opening page...' };
        }
        return row;
      });

      const nextIdx = expectedIdx + 1;
      if (nextIdx >= VIDEO_SOURCES.length) {
        const best = pickBestCandidateRow(updatedRows);
        updateJob(jobId, (prev) => ({
          ...prev,
          rows: updatedRows,
          phase: best ? prev.phase : 'no_stream',
        }));
        if (best) {
          enqueueOrStartCandidate(jobId, best);
        }
        return;
      }

      activeProbeStepRef.current = { jobId, index: nextIdx };
      seenProbeUrlsRef.current = new Set();
      benchmarkRunningRef.current = false;
      lastRejectReasonRef.current = null;
      setProbeOverride(null);

      updateJob(jobId, (prev) => ({
        ...prev,
        rows: updatedRows,
        probeIndex: nextIdx,
      }));
    },
    [enqueueOrStartCandidate, updateJob]
  );

  useEffect(() => {
    if (!activeProbeJobId || activeProbeIndex < 0 || activeProbeIndex >= VIDEO_SOURCES.length) {
      return;
    }

    activeProbeStepRef.current = { jobId: activeProbeJobId, index: activeProbeIndex };
    seenProbeUrlsRef.current = new Set();
    benchmarkRunningRef.current = false;
    lastRejectReasonRef.current = null;
    setProbeOverride(null);

    const timer = setTimeout(() => {
      advanceProbeForJob(activeProbeJobId, activeProbeIndex, 'No direct stream found');
    }, 9_500);

    return () => {
      clearTimeout(timer);
      if (iframeTimerRef.current) {
        clearTimeout(iframeTimerRef.current);
        iframeTimerRef.current = null;
      }
    };
  }, [activeProbeJobId, activeProbeIndex, advanceProbeForJob]);

  const baseProbeUrl = useMemo(() => {
    if (!activeProbeJob) return '';
    const src = VIDEO_SOURCES[activeProbeJob.probeIndex];
    if (!src) return '';
    return resolvePlayerUrl(
      src,
      activeProbeJob.target.mediaType,
      activeProbeJob.target.contentId,
      activeProbeJob.target.season ?? 1,
      activeProbeJob.target.episode ?? 1
    );
  }, [activeProbeJob]);

  const activeOverride =
    activeProbeJob &&
    probeOverride &&
    probeOverride.jobId === activeProbeJob.jobId &&
    probeOverride.index === activeProbeJob.probeIndex
      ? probeOverride
      : null;

  const probeUrl = activeOverride ? activeOverride.uri : baseProbeUrl;
  const hasNativeGrabber = isNativeStreamGrabberAvailable();
  const probeSessionId = activeProbeJob
    ? `${activeProbeJob.jobId}_${activeProbeJob.probeIndex}_${activeOverride?.hop ?? 0}`
    : '';
  const probeNativeId = `imax_probe_${probeSessionId}`;

  const probeHeaders = useMemo(() => {
    const base: Record<string, string> = {};
    if (activeOverride?.referer) base.Referer = activeOverride.referer;
    if (idmSettings.desktopUserAgent) base['User-Agent'] = DESKTOP_USER_AGENT;
    return Object.keys(base).length > 0 ? base : undefined;
  }, [activeOverride?.referer, idmSettings.desktopUserAgent]);

  const probeScript = useMemo(() => {
    if (!probeUrl) return '';
    return buildStreamGrabberBeforeLoadScript(extractHostname(probeUrl), {
      includeRedirectBlocker: true,
    });
  }, [probeUrl]);

  const runCandidateSpeedBenchmark = useCallback(
    (
      jobId: string,
      idx: number,
      candidateUrl: string,
      reqHeaders: Record<string, string> | undefined,
      sourceLabel = 'Stream found — testing speed...'
    ) => {
      const currentProbe = jobsRef.current.find((j) => j.jobId === jobId);
      if (
        !currentProbe ||
        currentProbe.phase !== 'probing' ||
        currentProbe.probeIndex !== idx
      ) {
        return;
      }

      // Always record captured URL in candidateUrls for token-rotation fallback
      updateJob(jobId, (prev) => ({
        ...prev,
        rows: prev.rows.map((row, rIdx) => {
          if (rIdx !== idx) return row;
          const existing = row.candidateUrls ?? [];
          const nextCandidates = existing.includes(candidateUrl)
            ? existing
            : [candidateUrl, ...existing].slice(0, 8);
          return {
            ...row,
            candidateUrls: nextCandidates,
            streamUrl: row.streamUrl || candidateUrl,
            kind: row.kind || inferStreamKind(candidateUrl),
            headers: row.headers || reqHeaders,
          };
        }),
      }));

      if (seenProbeUrlsRef.current.has(candidateUrl) || benchmarkRunningRef.current) {
        return;
      }
      seenProbeUrlsRef.current.add(candidateUrl);
      benchmarkRunningRef.current = true;
      if (iframeTimerRef.current) {
        clearTimeout(iframeTimerRef.current);
        iframeTimerRef.current = null;
      }

      updateJob(jobId, (prev) => ({
        ...prev,
        rows: prev.rows.map((row, rIdx) =>
          rIdx === idx ? { ...row, status: 'benchmarking', detail: sourceLabel } : row
        ),
      }));

      const controller = new AbortController();
      probeAbortsRef.current.set(jobId, controller);

      probeStreamSpeed({
        streamUrl: candidateUrl,
        quality: qualityToTarget(currentProbe.target),
        headers: reqHeaders,
        signal: controller.signal,
      })
        .then((probeRes) => {
          const latestJob = jobsRef.current.find((j) => j.jobId === jobId);
          if (
            controller.signal.aborted ||
            !latestJob ||
            latestJob.phase !== 'probing' ||
            latestJob.probeIndex !== idx
          ) {
            return;
          }

          if (!probeRes.downloadable) {
            benchmarkRunningRef.current = false;
            lastRejectReasonRef.current = probeRes.reason || 'Probe rejected';
            updateJob(jobId, (prev) => ({
              ...prev,
              rows: prev.rows.map((row, rIdx) =>
                rIdx === idx
                  ? {
                      ...row,
                      status: 'checking',
                      streamUrl: row.streamUrl || candidateUrl,
                      kind: row.kind || inferStreamKind(candidateUrl),
                      headers: reqHeaders ?? row.headers,
                      detail: `Fallback kept (${lastRejectReasonRef.current})`,
                    }
                  : row
              ),
            }));
            return;
          }

          const readyRow: ServerProbeRow = {
            ...VIDEO_SOURCES[idx],
            status: 'ready',
            speedBytesPerSec: probeRes.speedBytesPerSec,
            estimatedBytes: probeRes.estimatedBytes,
            resumable: probeRes.resumable,
            streamUrl: probeRes.resolvedUrl || candidateUrl,
            kind: probeRes.kind ?? inferStreamKind(candidateUrl),
            headers: reqHeaders,
            candidateUrls: latestJob.rows[idx]?.candidateUrls ?? [candidateUrl],
            detail: `${probeRes.isFallback ? 'FALLBACK ' : ''}${(
              probeRes.kind ?? 'hls'
            ).toUpperCase()} • ${formatSpeed(probeRes.speedBytesPerSec)}`,
          };

          const nextIdx = idx + 1;
          const nextRows = latestJob.rows.map((row, rIdx) => {
            if (rIdx === idx) return readyRow;
            if (rIdx === nextIdx && row.status === 'pending') {
              return { ...row, status: 'checking' as const, detail: 'Opening page...' };
            }
            return row;
          });

          if (nextIdx >= VIDEO_SOURCES.length) {
            const best = pickBestCandidateRow(nextRows) ?? readyRow;
            updateJob(jobId, (prev) => ({ ...prev, rows: nextRows }));
            enqueueOrStartCandidate(jobId, best);
          } else {
            activeProbeStepRef.current = { jobId, index: nextIdx };
            seenProbeUrlsRef.current = new Set();
            benchmarkRunningRef.current = false;
            lastRejectReasonRef.current = null;
            setProbeOverride(null);
            updateJob(jobId, (prev) => ({
              ...prev,
              rows: nextRows,
              probeIndex: nextIdx,
            }));
          }
        })
        .catch(() => {
          benchmarkRunningRef.current = false;
        });
    },
    [enqueueOrStartCandidate, updateJob]
  );

  useEffect(() => {
    if (
      !hasNativeGrabber ||
      !activeProbeJobId ||
      activeProbeIndex < 0 ||
      activeProbeIndex >= VIDEO_SOURCES.length ||
      !probeSessionId
    ) {
      return;
    }

    let fallbackOrigin = VIDEO_SOURCES[activeProbeIndex]?.domain.replace(/\/+$/, '') ?? '';
    try {
      if (probeUrl) fallbackOrigin = new URL(probeUrl).origin;
    } catch {
      // keep trimmed domain
    }

    const fallbackUa = idmSettingsRef.current.desktopUserAgent
      ? DESKTOP_USER_AGENT
      : undefined;

    const unsub = subscribeNativeInterceptedStreams(probeSessionId, (evt) => {
      const headers = buildHeadersFromNativeEvent(evt, fallbackOrigin, fallbackUa);
      runCandidateSpeedBenchmark(
        activeProbeJobId,
        activeProbeIndex,
        evt.url,
        headers,
        evt.isMainFrame
          ? 'Captured stream — testing speed...'
          : 'Captured from iframe — testing speed...'
      );
    });

    void attachNativeStreamGrabber(probeNativeId, probeSessionId);

    return () => {
      unsub();
    };
  }, [
    hasNativeGrabber,
    activeProbeJobId,
    activeProbeIndex,
    probeSessionId,
    probeNativeId,
    probeUrl,
    runCandidateSpeedBenchmark,
  ]);

  const handleProbeWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const currentProbe = activeProbeJob;
      if (!currentProbe || currentProbe.phase !== 'probing') return;
      const jobId = currentProbe.jobId;
      const idx = currentProbe.probeIndex;
      if (
        activeProbeStepRef.current.jobId !== jobId ||
        activeProbeStepRef.current.index !== idx ||
        idx >= VIDEO_SOURCES.length
      ) {
        return;
      }

      try {
        const payload = JSON.parse(event.nativeEvent.data);
        if (payload?.type === 'iframe_detected' && payload.host) {
          const host = String(payload.host);
          const iframeUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
          updateJob(jobId, (prev) => ({
            ...prev,
            rows: prev.rows.map((row, rIdx) =>
              rIdx === idx && row.status === 'checking'
                ? {
                    ...row,
                    detail: hasNativeGrabber
                      ? `Intercepting iframe (${host})...`
                      : `Player frame (${host}) — inspecting...`,
                  }
                : row
            ),
          }));

          if (hasNativeGrabber) return;

          if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current);
          iframeTimerRef.current = setTimeout(() => {
            const latestJob = jobsRef.current.find((j) => j.jobId === jobId);
            if (
              latestJob?.phase !== 'probing' ||
              latestJob.probeIndex !== idx ||
              benchmarkRunningRef.current ||
              latestJob.rows[idx]?.status !== 'checking'
            ) {
              return;
            }

            const currentHop = activeOverride?.hop ?? 0;
            if (
              iframeUrl &&
              !isIgnoredPlayerIframeUrl(iframeUrl) &&
              currentHop < 2 &&
              iframeUrl !== probeUrl
            ) {
              updateJob(jobId, (prev) => ({
                ...prev,
                rows: prev.rows.map((row, rIdx) =>
                  rIdx === idx
                    ? { ...row, detail: `Scanning inside frame (${host})...` }
                    : row
                ),
              }));
              setProbeOverride({
                jobId,
                index: idx,
                uri: iframeUrl,
                referer: probeUrl || VIDEO_SOURCES[idx].domain,
                hop: currentHop + 1,
              });
              return;
            }

            advanceProbeForJob(jobId, idx, `Cross-origin iframe (${host})`);
          }, 1_800);
          return;
        }

        if (payload?.type !== 'stream_found' || !payload.url) return;
        const candidateUrl = String(payload.url);
        const activeDomainUrl =
          (typeof payload.pageOrigin === 'string' && payload.pageOrigin.startsWith('http')
            ? payload.pageOrigin
            : probeUrl) || VIDEO_SOURCES[idx].domain;
        let originHeader = VIDEO_SOURCES[idx].domain.replace(/\/+$/, '');
        try {
          originHeader = new URL(activeDomainUrl).origin;
        } catch {
          // Keep fallback domain
        }
        const reqHeaders: Record<string, string> = {
          Referer: `${originHeader}/`,
          Origin: originHeader,
          ...(idmSettingsRef.current.desktopUserAgent
            ? { 'User-Agent': DESKTOP_USER_AGENT }
            : {}),
        };

        runCandidateSpeedBenchmark(jobId, idx, candidateUrl, reqHeaders);
      } catch {
        // Ignore unrelated postMessages
      }
    },
    [
      activeOverride?.hop,
      activeProbeJob,
      advanceProbeForJob,
      hasNativeGrabber,
      probeUrl,
      runCandidateSpeedBenchmark,
      updateJob,
    ]
  );

  const startSmartDownload = useCallback(
    async (target: DownloadTargetRequest): Promise<string | null> => {
      const downloadId = buildDownloadId(
        target.contentId,
        target.mediaType,
        target.season,
        target.episode
      );

      const existing = jobsRef.current.find(
        (j) =>
          j.downloadId === downloadId &&
          (j.phase === 'probing' ||
            j.phase === 'downloading' ||
            j.phase === 'saving_storage')
      );
      if (existing) {
        setRunnerModalJobId(existing.jobId);
        return existing.jobId;
      }

      await ensurePhoneFolderPromptIfNeeded();

      const createdAt = Date.now();
      const jobId = `job_${downloadId}_${createdAt}`;
      const newJob: ActiveDownloadJob = {
        jobId,
        downloadId,
        storageKey: `dl_${target.mediaType}_${target.contentId}_${
          target.mediaType === 'tv' && target.season && target.episode
            ? `s${target.season}e${target.episode}`
            : 'single'
        }_${createdAt}`,
        sourceKind: 'server_probe',
        target,
        threads: idmSettingsRef.current.defaultThreads,
        phase: 'probing',
        probeIndex: 0,
        rows: createInitialProbeRows(),
        winner: null,
        progress: null,
        elapsedSeconds: 0,
        errorText: null,
        publicExportNote: null,
        completedEntry: null,
        completedStats: null,
        createdAt,
      };

      setJobs((prev) => [newJob, ...prev.filter((j) => j.downloadId !== downloadId)]);
      setRunnerModalJobId(jobId);
      return jobId;
    },
    [ensurePhoneFolderPromptIfNeeded]
  );

  const startDirectHlsDownload = useCallback(
    async (req: DirectHlsRequest): Promise<string | null> => {
      const cleanUrl = req.m3u8Url.trim();
      const syntheticId = Math.floor(Date.now() % 1_000_000_000);
      const downloadId = buildDownloadId(syntheticId, 'movie');
      const displayTitle = req.title.trim() || 'Offline HLS Video';

      await ensurePhoneFolderPromptIfNeeded();

      const target: DownloadTargetRequest = {
        contentId: syntheticId,
        mediaType: 'movie',
        title: displayTitle,
        quality: qualityTargetToLabel(req.quality),
        qualityTarget: req.quality,
        sizeLabel: 'Auto',
        item: {
          id: syntheticId,
          title: displayTitle,
          overview: 'Downloaded offline directly from an HLS .m3u8 stream.',
          poster_path: '',
          vote_average: 0,
          vote_count: 0,
          genre_ids: [],
          media_type: 'movie',
        },
      };

      const createdAt = Date.now();
      const jobId = `hls_lab_${syntheticId}`;
      const directRow: ServerProbeRow = {
        id: 'direct_hls',
        name: 'Direct HLS URL',
        domain: cleanUrl,
        status: 'ready',
        streamUrl: cleanUrl,
        kind: 'hls',
      };
      const newJob: ActiveDownloadJob = {
        jobId,
        downloadId,
        storageKey: `dl_movie_${syntheticId}_${createdAt}`,
        sourceKind: 'direct_hls',
        target,
        threads: idmSettingsRef.current.defaultThreads,
        phase: 'downloading',
        probeIndex: VIDEO_SOURCES.length,
        rows: [],
        winner: directRow,
        progress: null,
        elapsedSeconds: 0,
        errorText: null,
        publicExportNote: null,
        completedEntry: null,
        completedStats: null,
        createdAt,
      };

      setJobs((prev) => [newJob, ...prev]);
      jobsRef.current = [newJob, ...jobsRef.current];

      enqueueOrStartCandidate(jobId, directRow);
      return jobId;
    },
    [ensurePhoneFolderPromptIfNeeded, enqueueOrStartCandidate]
  );

  const startGrabbedStreamDownload = useCallback(
    async (req: GrabbedStreamDownloadRequest): Promise<string | null> => {
      const syntheticId =
        req.contentId ?? Math.floor((Date.now() % 900_000_000) + Math.random() * 1000);
      const mediaType: 'movie' | 'tv' = req.mediaType ?? 'movie';
      const downloadId =
        req.contentId !== undefined
          ? buildDownloadId(syntheticId, mediaType, req.season, req.episode)
          : `grab_url_${syntheticId}`;

      const existing = jobsRef.current.find(
        (j) =>
          j.downloadId === downloadId &&
          (j.phase === 'probing' ||
            j.phase === 'downloading' ||
            j.phase === 'saving_storage')
      );
      if (existing) {
        if (req.openModal !== false) setRunnerModalJobId(existing.jobId);
        return existing.jobId;
      }

      await ensurePhoneFolderPromptIfNeeded();

      const qTarget = req.qualityTarget ?? 720;
      const fallbackItem: ContentItem = req.item ?? {
        id: syntheticId,
        title: req.title,
        name: mediaType === 'tv' ? req.title : undefined,
        overview: 'Captured by 1DM Stream Grabber.',
        poster_path: '',
        vote_average: 0,
        vote_count: 0,
        genre_ids: [],
        media_type: mediaType,
      };

      const target: DownloadTargetRequest = {
        contentId: syntheticId,
        mediaType,
        title: req.title,
        season: req.season,
        episode: req.episode,
        quality: qualityTargetToLabel(qTarget),
        qualityTarget: qTarget,
        sizeLabel: req.sizeLabel || 'Auto',
        item: fallbackItem,
      };

      const createdAt = Date.now();
      const jobId = `grab_${downloadId}_${createdAt}`;
      const grabbedRow: ServerProbeRow = {
        id: 'grabbed_stream',
        name: req.sourceName || '1DM Stream Grabber',
        domain: req.streamUrl,
        status: 'ready',
        streamUrl: req.streamUrl,
        kind: req.kind,
        estimatedBytes: req.estimatedBytes,
        resumable: req.resumable,
        headers: req.headers,
        candidateUrls: [req.streamUrl],
      };

      const threads = Math.max(
        1,
        Math.min(16, req.threads ?? idmSettingsRef.current.defaultThreads)
      );

      const newJob: ActiveDownloadJob = {
        jobId,
        downloadId,
        storageKey: `dl_grab_${syntheticId}_${createdAt}`,
        sourceKind: 'grabbed_stream',
        target,
        fileName: req.fileName?.trim() || undefined,
        threads,
        refererUrl: req.refererUrl,
        phase: req.startPaused ? 'paused' : 'downloading',
        probeIndex: VIDEO_SOURCES.length,
        rows: [],
        winner: grabbedRow,
        progress: null,
        elapsedSeconds: 0,
        errorText: null,
        publicExportNote: null,
        completedEntry: null,
        completedStats: null,
        createdAt,
      };

      const prevFiltered =
        req.contentId !== undefined
          ? jobsRef.current.filter((j) => j.downloadId !== downloadId)
          : jobsRef.current;
      setJobs([newJob, ...prevFiltered]);
      jobsRef.current = [newJob, ...prevFiltered];
      if (req.openModal !== false && !req.startPaused) {
        setRunnerModalJobId(jobId);
      }

      enqueueOrStartCandidate(jobId, grabbedRow, { startPaused: req.startPaused });
      return jobId;
    },
    [ensurePhoneFolderPromptIfNeeded, enqueueOrStartCandidate]
  );

  const openJobModal = useCallback((jobId: string) => {
    setRunnerModalJobId(jobId);
  }, []);

  const closeJobModal = useCallback(() => {
    const currentId = runnerModalJobIdRef.current;
    setRunnerModalJobId(null);
    if (currentId) {
      const job = jobsRef.current.find((j) => j.jobId === currentId);
      if (job?.phase === 'done') {
        setJobs((prev) => prev.filter((j) => j.jobId !== currentId));
      }
    }
  }, []);

  const pauseJob = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;
      if (job.phase === 'queued') {
        updateJob(jobId, (prev) => ({
          ...prev,
          phase: 'paused',
          progress: prev.progress
            ? { ...prev.progress, speedBytesPerSec: 0, message: 'Paused — tap Resume' }
            : null,
        }));
        return;
      }
      if (job.phase !== 'downloading') return;
      abortIntentRef.current.set(jobId, 'pause');
      downloadAbortsRef.current.get(jobId)?.abort();
      updateJob(jobId, (prev) => ({
        ...prev,
        phase: 'paused',
        progress: prev.progress
          ? {
              ...prev.progress,
              speedBytesPerSec: 0,
              message: 'Paused — tap Resume to continue',
            }
          : null,
      }));
    },
    [updateJob]
  );

  const resumeJob = useCallback(
    (jobId: string, forceStart = false) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;
      if (job.phase !== 'paused' && job.phase !== 'queued' && job.phase !== 'error') {
        return;
      }
      if (job.winner?.streamUrl) {
        enqueueOrStartCandidate(jobId, job.winner, { forceStart, resumeIfExists: true });
      }
    },
    [enqueueOrStartCandidate]
  );

  const retryJob = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;
      if (job.winner?.streamUrl) {
        enqueueOrStartCandidate(jobId, job.winner, { forceStart: true, resumeIfExists: true });
      } else if (job.sourceKind === 'server_probe') {
        updateJob(jobId, (prev) => ({
          ...prev,
          phase: 'probing',
          probeIndex: 0,
          rows: createInitialProbeRows(),
          errorText: null,
        }));
      }
    },
    [enqueueOrStartCandidate, updateJob]
  );

  const pauseAllJobs = useCallback(() => {
    for (const job of jobsRef.current) {
      if (job.phase === 'downloading' || job.phase === 'queued') {
        pauseJob(job.jobId);
      }
    }
  }, [pauseJob]);

  const resumeAllJobs = useCallback(() => {
    for (const job of jobsRef.current) {
      if ((job.phase === 'paused' || job.phase === 'error') && job.winner?.streamUrl) {
        enqueueOrStartCandidate(job.jobId, job.winner, { resumeIfExists: true });
      }
    }
  }, [enqueueOrStartCandidate]);

  const renameJob = useCallback(
    (jobId: string, nextFileName: string) => {
      const cleaned = nextFileName.trim();
      if (!cleaned) return;
      updateJob(jobId, (prev) => ({ ...prev, fileName: cleaned }));
    },
    [updateJob]
  );

  const applyRefreshedStream = useCallback(
    (
      jobId: string,
      newStreamUrl: string,
      newHeaders?: Record<string, string>,
      newKind?: 'hls' | 'mp4'
    ) => {
      const clean = newStreamUrl.trim();
      if (!/^https?:\/\//i.test(clean)) return;
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;

      const resolvedKind: 'hls' | 'mp4' =
        newKind ?? job.winner?.kind ?? inferStreamKind(clean);

      const refreshedRow: ServerProbeRow = {
        id: job.winner?.id ?? 'refreshed',
        name: job.winner?.name ?? 'Refreshed Stream',
        domain: clean,
        status: 'ready',
        streamUrl: clean,
        kind: resolvedKind,
        headers: newHeaders ?? job.winner?.headers,
        candidateUrls: [clean, ...(job.winner?.candidateUrls ?? [])].slice(0, 8),
      };

      updateJob(jobId, (prev) => ({ ...prev, winner: refreshedRow, errorText: null }));
      enqueueOrStartCandidate(jobId, refreshedRow, { forceStart: true, resumeIfExists: true });
    },
    [enqueueOrStartCandidate, updateJob]
  );

  const cancelJob = useCallback((jobId: string) => {
    const job = jobsRef.current.find((j) => j.jobId === jobId);
    abortIntentRef.current.set(jobId, 'cancel');
    probeAbortsRef.current.get(jobId)?.abort();
    probeAbortsRef.current.delete(jobId);
    downloadAbortsRef.current.get(jobId)?.abort();
    downloadAbortsRef.current.delete(jobId);
    startTimesRef.current.delete(jobId);

    if (job?.storageKey) {
      deleteOfflineDirectory(getDownloadJobDirectoryUri(job.storageKey));
    }

    if (activeProbeStepRef.current.jobId === jobId && iframeTimerRef.current) {
      clearTimeout(iframeTimerRef.current);
      iframeTimerRef.current = null;
    }

    setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
    setRunnerModalJobId((prevId) => (prevId === jobId ? null : prevId));
  }, []);

  const dismissJob = useCallback((jobId: string) => {
    const job = jobsRef.current.find((j) => j.jobId === jobId);
    if (job?.storageKey) {
      deleteOfflineDirectory(getDownloadJobDirectoryUri(job.storageKey));
    }
    setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
    setRunnerModalJobId((prevId) => (prevId === jobId ? null : prevId));
  }, []);

  const skipCurrentServer = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job || job.phase !== 'probing') return;
      advanceProbeForJob(jobId, job.probeIndex, 'Skipped manually');
    },
    [advanceProbeForJob]
  );

  const downloadFastestServerNow = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;
      const best = pickBestCandidateRow(job.rows);
      if (best) {
        void executeCandidateDownload(jobId, best);
      }
    },
    [executeCandidateDownload]
  );

  const startManualUrlForJob = useCallback(
    async (jobId: string, manualUrl: string) => {
      const clean = manualUrl.trim();
      if (!/^https?:\/\//i.test(clean)) {
        updateJob(jobId, (prev) => ({
          ...prev,
          errorText: 'Enter a valid http:// or https:// .m3u8 or .mp4 URL.',
        }));
        return;
      }
      await executeCandidateDownload(jobId, {
        id: 'manual',
        name: 'Direct URL',
        domain: clean,
        status: 'ready',
        streamUrl: clean,
        kind: inferStreamKind(clean),
      });
    },
    [executeCandidateDownload, updateJob]
  );

  const saveBookmarkForJob = useCallback(
    (jobId: string) => {
      const job = jobsRef.current.find((j) => j.jobId === jobId);
      if (!job) return;
      addDownload({
        item: job.target.item,
        quality: job.target.quality,
        season: job.target.season,
        episode: job.target.episode,
        episodeName: job.target.episodeName,
        sizeLabel: job.target.sizeLabel,
      });
      setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
      setRunnerModalJobId((prevId) => (prevId === jobId ? null : prevId));
    },
    [addDownload]
  );

  const getJobForItem = useCallback(
    (contentId: number, mediaType: 'movie' | 'tv', season?: number, episode?: number) => {
      const downloadId = buildDownloadId(contentId, mediaType, season, episode);
      return jobs.find((j) => j.downloadId === downloadId);
    },
    [jobs]
  );

  const exportExistingDownloadToPhone = useCallback(
    async (entry: DownloadEntry): Promise<boolean> => {
      if (!entry.localUri) return false;

      let rootUri = publicRootRef.current;
      if (!rootUri || !isPublicDirectoryAccessible(rootUri)) {
        const pickedOk = await choosePhoneStorageFolder();
        if (!pickedOk) return false;
        rootUri = publicRootRef.current;
      }
      if (!rootUri) return false;

      const sourcePack = getSourceFilesForExport(
        entry.localUri,
        entry.localDirUri,
        entry.localFormat
      );
      if (!sourcePack) return false;

      const title =
        entry.item.media_type === 'movie'
          ? entry.item.title
          : entry.item.name || entry.item.title;

      const exported = await exportFilesToPublicImaxFolder({
        publicRootUri: rootUri,
        sourceFiles: sourcePack.files,
        ext: sourcePack.ext,
        mimeType: sourcePack.mimeType,
        meta: {
          title,
          mediaType: entry.item.media_type,
          season: entry.season,
          episode: entry.episode,
          episodeName: entry.episodeName,
          quality: entry.quality,
        },
      });

      updateDownloadPublicInfo(entry.id, exported.publicUri, exported.displayPath);
      return true;
    },
    [choosePhoneStorageFolder, updateDownloadPublicInfo]
  );

  const activeJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.phase === 'queued' ||
          j.phase === 'probing' ||
          j.phase === 'downloading' ||
          j.phase === 'paused' ||
          j.phase === 'saving_storage' ||
          j.phase === 'error' ||
          j.phase === 'no_stream'
      ),
    [jobs]
  );

  const activeJobCount = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.phase === 'queued' ||
          j.phase === 'probing' ||
          j.phase === 'downloading' ||
          j.phase === 'paused' ||
          j.phase === 'saving_storage'
      ).length,
    [jobs]
  );

  const totalDownloadSpeedBps = useMemo(
    () =>
      jobs.reduce(
        (sum, j) =>
          j.phase === 'downloading' ? sum + (j.progress?.speedBytesPerSec ?? 0) : sum,
        0
      ),
    [jobs]
  );

  const runnerModalJob = useMemo(
    () => jobs.find((j) => j.jobId === runnerModalJobId) ?? null,
    [jobs, runnerModalJobId]
  );

  const value = useMemo<DownloadManagerContextValue>(
    () => ({
      jobs,
      activeJobs,
      activeJobCount,
      totalDownloadSpeedBps,
      runnerModalJobId,
      runnerModalJob,
      idmSettings,
      updateIdmSettings,
      startSmartDownload,
      startDirectHlsDownload,
      startGrabbedStreamDownload,
      openJobModal,
      closeJobModal,
      pauseJob,
      resumeJob,
      retryJob,
      pauseAllJobs,
      resumeAllJobs,
      renameJob,
      applyRefreshedStream,
      cancelJob,
      dismissJob,
      skipCurrentServer,
      downloadFastestServerNow,
      startManualUrlForJob,
      saveBookmarkForJob,
      getJobForItem,
      exportExistingDownloadToPhone,
      choosePhoneStorageFolder,
    }),
    [
      jobs,
      activeJobs,
      activeJobCount,
      totalDownloadSpeedBps,
      runnerModalJobId,
      runnerModalJob,
      idmSettings,
      updateIdmSettings,
      startSmartDownload,
      startDirectHlsDownload,
      startGrabbedStreamDownload,
      openJobModal,
      closeJobModal,
      pauseJob,
      resumeJob,
      retryJob,
      pauseAllJobs,
      resumeAllJobs,
      renameJob,
      applyRefreshedStream,
      cancelJob,
      dismissJob,
      skipCurrentServer,
      downloadFastestServerNow,
      startManualUrlForJob,
      saveBookmarkForJob,
      getJobForItem,
      exportExistingDownloadToPhone,
      choosePhoneStorageFolder,
    ]
  );

  return (
    <DownloadManagerContext.Provider value={value}>
      {children}

      {/* Root-mounted hidden probe WebView (never blanks on iframe hops) */}
      {activeProbeJob && probeUrl !== '' && (
        <View pointerEvents="none" style={styles.hiddenProbeWrap}>
          <WebView
            key={`${activeProbeJob.jobId}-${activeProbeJob.probeIndex}-${probeUrl}`}
            nativeID={probeNativeId}
            source={probeHeaders ? { uri: probeUrl, headers: probeHeaders } : { uri: probeUrl }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="always"
            setSupportMultipleWindows
            javaScriptCanOpenWindowsAutomatically={false}
            injectedJavaScriptBeforeContentLoaded={probeScript}
            onOpenWindow={() => {}}
            onShouldStartLoadWithRequest={(req) => isAllowedNavigationUrl(req.url, probeUrl)}
            onMessage={handleProbeWebViewMessage}
            onError={() =>
              advanceProbeForJob(
                activeProbeJob.jobId,
                activeProbeJob.probeIndex,
                'Server load failed'
              )
            }
            style={styles.hiddenWebView}
          />
        </View>
      )}

      {/* First-time Phone Storage (`imax` folder) Picker Prompt */}
      {folderPromptVisible && (
        <Modal
          visible
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={handlePromptAppOnly}
        >
          <View style={styles.promptBackdrop}>
            <View style={styles.promptCard}>
              <View style={styles.promptHeader}>
                <View style={styles.promptIconCircle}>
                  <FolderOpen size={20} color="#E50914" />
                </View>
                <Pressable onPress={handlePromptAppOnly} hitSlop={8}>
                  <X size={20} color="#A3A3A3" />
                </Pressable>
              </View>
              <Text style={styles.promptTitle}>Save Videos to Phone &apos;imax&apos; Folder</Text>
              <Text style={styles.promptBody}>
                Choose a folder on your phone storage (for example Movies or Download). IMAX will
                create an <Text style={styles.promptBold}>imax</Text> folder inside it and save each
                Movie or Show inside its own folder.
              </Text>

              <Pressable
                onPress={() => void handlePromptChooseFolder()}
                style={styles.promptPrimaryBtn}
              >
                <FolderOpen size={16} color="#FFFFFF" />
                <Text style={styles.promptPrimaryText}>Choose Phone Folder</Text>
              </Pressable>

              <Pressable onPress={handlePromptAppOnly} style={styles.promptSecondaryBtn}>
                <HardDrive size={15} color="#D4D4D4" />
                <Text style={styles.promptSecondaryText}>Keep Inside App Storage Only</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      )}
    </DownloadManagerContext.Provider>
  );
}

export function useDownloadManager(): DownloadManagerContextValue {
  const ctx = useContext(DownloadManagerContext);
  if (!ctx) {
    throw new Error('useDownloadManager must be used within DownloadManagerProvider');
  }
  return ctx;
}

const styles = StyleSheet.create({
  hiddenProbeWrap: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    left: -20,
    top: -20,
    overflow: 'hidden',
  },
  hiddenWebView: {
    width: 1,
    height: 1,
    backgroundColor: '#000000',
  },
  promptBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  promptCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#161616',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2B2B2B',
    padding: 18,
  },
  promptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  promptIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(229, 9, 20, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  promptBody: {
    color: '#B5B5B5',
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 16,
  },
  promptBold: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  promptPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#E50914',
    paddingVertical: 12,
    borderRadius: 6,
    marginBottom: 8,
  },
  promptPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  promptSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#242424',
    paddingVertical: 11,
    borderRadius: 6,
  },
  promptSecondaryText: {
    color: '#D4D4D4',
    fontSize: 13.5,
    fontWeight: '600',
  },
});
