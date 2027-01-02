import AppUpdateModal, { ActiveUpdatePrompt } from '@/components/AppUpdateModal';
import {
  ApkUpdateInfo,
  checkForApkUpdate,
  cleanupCachedApks,
  downloadAndInstallApk,
  getApkUpdateRepoConfig,
  getInstalledAndroidVersionCode,
  isStandaloneAndroidBinary,
} from '@/utils/apkUpdater';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';

const OTA_CHECK_COOLDOWN_MS = 15 * 60 * 1000;
const APK_CHECK_COOLDOWN_MS = 30 * 60 * 1000;
const STARTUP_OTA_DELAY_MS = 3_500;
const STARTUP_APK_DELAY_MS = 2_500;

function extractOtaUpdateMessage(manifest: unknown): string | undefined {
  if (!manifest || typeof manifest !== 'object') return undefined;
  const m = manifest as Record<string, unknown>;
  const metadata =
    m.metadata && typeof m.metadata === 'object'
      ? (m.metadata as Record<string, unknown>)
      : undefined;
  const extra =
    m.extra && typeof m.extra === 'object'
      ? (m.extra as Record<string, unknown>)
      : undefined;
  const eas =
    extra?.eas && typeof extra.eas === 'object'
      ? (extra.eas as Record<string, unknown>)
      : undefined;
  const expoClient =
    extra?.expoClient && typeof extra.expoClient === 'object'
      ? (extra.expoClient as Record<string, unknown>)
      : undefined;
  const expoClientExtra =
    expoClient?.extra && typeof expoClient.extra === 'object'
      ? (expoClient.extra as Record<string, unknown>)
      : undefined;

  const candidates = [
    metadata?.message,
    metadata?.updateMessage,
    metadata?.releaseNotes,
    eas?.message,
    eas?.updateMessage,
    extra?.message,
    expoClientExtra?.otaMessage,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

interface AppUpdatesContextValue {
  isOtaSupported: boolean;
  isApkSupported: boolean;
  isBusy: boolean;
  isUpdateReady: boolean;
  statusLabel: string;
  checkForUpdatesManual: () => Promise<void>;
  previewUpdateModal: (kind?: 'apk' | 'ota') => void;
}

const AppUpdatesContext = createContext<AppUpdatesContextValue | null>(null);

export function AppUpdatesProvider({ children }: { children: React.ReactNode }) {
  const updates = Updates.useUpdates();

  const [pendingApkUpdate, setPendingApkUpdate] = useState<ApkUpdateInfo | null>(null);
  const [apkDownloadProgress, setApkDownloadProgress] = useState<number | null>(null);
  const [isDownloadingApk, setIsDownloadingApk] = useState(false);
  const [dismissedApkVersion, setDismissedApkVersion] = useState<number | null>(null);
  const [dismissedOtaId, setDismissedOtaId] = useState<string | null>(null);
  const [previewPrompt, setPreviewPrompt] = useState<ActiveUpdatePrompt | null>(null);
  const [manualBusy, setManualBusy] = useState(false);

  const lastOtaCheckRef = useRef(0);
  const lastApkCheckRef = useRef(0);
  const otaInFlightRef = useRef(false);
  const apkInFlightRef = useRef(false);

  const isOtaSupported = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;
  const isApkSupported = isStandaloneAndroidBinary();
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const installedVersionCode = getInstalledAndroidVersionCode();

  const runSilentOtaCheck = useCallback(async () => {
    if (
      !isOtaSupported ||
      otaInFlightRef.current ||
      updates.isDownloading ||
      updates.isUpdatePending
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastOtaCheckRef.current < OTA_CHECK_COOLDOWN_MS) return;

    otaInFlightRef.current = true;
    lastOtaCheckRef.current = now;
    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable || check.isRollBackToEmbedded) {
        await Updates.fetchUpdateAsync();
      }
    } catch {
      // Never block or surface noisy alerts for background OTA checks
    } finally {
      otaInFlightRef.current = false;
    }
  }, [isOtaSupported, updates.isDownloading, updates.isUpdatePending]);

  const runSilentApkCheck = useCallback(async () => {
    if (!isApkSupported || apkInFlightRef.current) return;
    const now = Date.now();
    if (now - lastApkCheckRef.current < APK_CHECK_COOLDOWN_MS) return;

    apkInFlightRef.current = true;
    lastApkCheckRef.current = now;
    try {
      const res = await checkForApkUpdate();
      if (res.status === 'update_available') {
        setPendingApkUpdate(res.update);
      }
    } finally {
      apkInFlightRef.current = false;
    }
  }, [isApkSupported]);

  useEffect(() => {
    void cleanupCachedApks();
  }, []);

  useEffect(() => {
    if (!isOtaSupported && !isApkSupported) return;

    const apkTimer = isApkSupported
      ? setTimeout(() => {
          void runSilentApkCheck();
        }, STARTUP_APK_DELAY_MS)
      : null;

    const otaTimer = isOtaSupported
      ? setTimeout(() => {
          void runSilentOtaCheck();
        }, STARTUP_OTA_DELAY_MS)
      : null;

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (isApkSupported) void runSilentApkCheck();
        if (isOtaSupported) void runSilentOtaCheck();
      }
    });

    return () => {
      if (apkTimer) clearTimeout(apkTimer);
      if (otaTimer) clearTimeout(otaTimer);
      sub.remove();
    };
  }, [isApkSupported, isOtaSupported, runSilentApkCheck, runSilentApkCheck]);

  const currentOtaId = updates.downloadedUpdate?.updateId ?? 'pending-ota';
  const shouldShowApk =
    Boolean(pendingApkUpdate) && pendingApkUpdate?.remoteVersionCode !== dismissedApkVersion;
  const shouldShowOta =
    !shouldShowApk && updates.isUpdatePending && currentOtaId !== dismissedOtaId;

  const activePrompt: ActiveUpdatePrompt | null = useMemo(() => {
    if (previewPrompt) return previewPrompt;
    if (shouldShowApk && pendingApkUpdate) {
      return { kind: 'apk', info: pendingApkUpdate };
    }
    if (shouldShowOta) {
      const createdAt = updates.downloadedUpdate?.createdAt;
      const manifest =
        'manifest' in (updates.downloadedUpdate ?? {})
          ? (updates.downloadedUpdate as { manifest?: unknown }).manifest
          : undefined;
      return {
        kind: 'ota',
        channel: updates.currentlyRunning.channel || 'production',
        updateId: updates.downloadedUpdate?.updateId,
        downloadedAt: createdAt ? new Date(createdAt).toISOString() : undefined,
        message: extractOtaUpdateMessage(manifest),
      };
    }
    return null;
  }, [
    pendingApkUpdate,
    previewPrompt,
    shouldShowApk,
    shouldShowOta,
    updates.currentlyRunning.channel,
    updates.downloadedUpdate,
  ]);

  const handleLater = useCallback(() => {
    if (previewPrompt) {
      setPreviewPrompt(null);
      return;
    }
    if (activePrompt?.kind === 'apk') {
      setDismissedApkVersion(activePrompt.info.remoteVersionCode);
    } else if (activePrompt?.kind === 'ota') {
      setDismissedOtaId(currentOtaId);
    }
  }, [activePrompt, currentOtaId, previewPrompt]);

  const handleUpdateNow = useCallback(() => {
    if (!activePrompt) return;
    if (activePrompt.isPreview) {
      setPreviewPrompt(null);
      Alert.alert(
        'Update Modal Preview',
        activePrompt.kind === 'apk'
          ? `Would open:\n${activePrompt.info.downloadUrl}`
          : 'Would call Updates.reloadAsync() in a built EAS APK.'
      );
      return;
    }

    if (activePrompt.kind === 'apk') {
      if (isDownloadingApk) return;
      const targetUrl = activePrompt.info.downloadUrl;
      const assetName = activePrompt.info.assetName;
      setIsDownloadingApk(true);
      setApkDownloadProgress(0);
      void (async () => {
        try {
          const res = await downloadAndInstallApk(
            targetUrl,
            assetName,
            (fraction) => setApkDownloadProgress(fraction)
          );
          setDismissedApkVersion(activePrompt.info.remoteVersionCode);
          if (res.fallbackBrowser) {
            await Linking.openURL(targetUrl);
          }
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Unable to download APK update.';
          Alert.alert('Update Download Failed', msg, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open in Browser',
              onPress: () => {
                setDismissedApkVersion(activePrompt.info.remoteVersionCode);
                Linking.openURL(targetUrl).catch(() => {});
              },
            },
          ]);
        } finally {
          setIsDownloadingApk(false);
          setApkDownloadProgress(null);
        }
      })();
      return;
    }

    void Updates.reloadAsync();
  }, [activePrompt, isDownloadingApk]);

  const previewUpdateModal = useCallback(
    (kind: 'apk' | 'ota' = 'apk') => {
      const { owner, repo } = getApkUpdateRepoConfig();
      const currentCode = installedVersionCode ?? 14;
      if (kind === 'ota') {
        setPreviewPrompt({
          kind: 'ota',
          channel: updates.currentlyRunning.channel || 'production',
          updateId: 'preview01',
          downloadedAt: new Date().toISOString(),
          isPreview: true,
        });
        return;
      }
      setPreviewPrompt({
        kind: 'apk',
        isPreview: true,
        info: {
          tagName: `android-${currentCode + 1}`,
          remoteVersionCode: currentCode + 1,
          installedVersionCode: currentCode,
          appVersion,
          releaseTitle: `IMAX v${appVersion} (Build ${currentCode + 1})`,
          releaseNotes:
            'Faster native downloads, improved offline storage export, and UI polish.',
          downloadUrl: `https://github.com/${owner}/${repo}/releases/latest/download/imax.apk`,
          assetName: 'imax.apk',
        },
      });
    },
    [appVersion, installedVersionCode, updates.currentlyRunning.channel]
  );

  const checkForUpdatesManual = useCallback(async () => {
    if (!isOtaSupported && !isApkSupported) {
      const { owner, repo } = getApkUpdateRepoConfig();
      Alert.alert(
        'App Updates (Expo Go / Dev)',
        `Version: ${appVersion}\nChannel policy: appVersion\nGitHub Releases: ${owner}/${repo}\n\nAutomatic OTA and APK checks run only in built EAS APKs.`,
        [
          { text: 'Close', style: 'cancel' },
          { text: 'Preview APK Modal', onPress: () => previewUpdateModal('apk') },
          { text: 'Preview OTA Modal', onPress: () => previewUpdateModal('ota') },
        ]
      );
      return;
    }

    if (manualBusy || updates.isChecking || updates.isDownloading) return;
    setManualBusy(true);
    try {
      if (isApkSupported) {
        const apkRes = await checkForApkUpdate();
        if (apkRes.status === 'update_available') {
          setPendingApkUpdate(apkRes.update);
          setDismissedApkVersion(null);
          return;
        }
      }

      if (isOtaSupported) {
        if (updates.isUpdatePending) {
          setDismissedOtaId(null);
          return;
        }
        const otaCheck = await Updates.checkForUpdateAsync();
        if (otaCheck.isAvailable || otaCheck.isRollBackToEmbedded) {
          const fetchRes = await Updates.fetchUpdateAsync();
          if (fetchRes.isNew || fetchRes.isRollBackToEmbedded) {
            setDismissedOtaId(null);
            return;
          }
        }
      }

      const otaVersionText =
        updates.currentlyRunning.isEmbeddedLaunch || !updates.currentlyRunning.updateId
          ? 'Embedded'
          : `#${updates.currentlyRunning.updateId.slice(0, 8)}`;
      const activeChannel = updates.currentlyRunning.channel || 'production';
      Alert.alert(
        'Up to Date',
        `You are running the latest version.\n\nVersion: v${appVersion}${
          installedVersionCode ? ` (Build ${installedVersionCode})` : ''
        }\nOTA: ${activeChannel} • ${otaVersionText}`
      );
    } catch (err) {
      Alert.alert(
        'Update Check Failed',
        err instanceof Error ? err.message : 'Could not reach update servers.'
      );
    } finally {
      setManualBusy(false);
    }
  }, [
    appVersion,
    installedVersionCode,
    isApkSupported,
    isOtaSupported,
    manualBusy,
    previewUpdateModal,
    updates.currentlyRunning.channel,
    updates.currentlyRunning.isEmbeddedLaunch,
    updates.currentlyRunning.updateId,
    updates.isChecking,
    updates.isDownloading,
    updates.isUpdatePending,
  ]);

  const channelName = updates.currentlyRunning.channel || (isOtaSupported ? 'production' : null);
  const shortUpdateId = updates.currentlyRunning.updateId
    ? updates.currentlyRunning.updateId.slice(0, 8)
    : null;

  let statusLabel = '';
  if (!isOtaSupported && !isApkSupported) {
    statusLabel = `v${appVersion} • Expo Go / Dev (tap to preview modal)`;
  } else if (manualBusy || updates.isChecking) {
    statusLabel = 'Checking for updates...';
  } else if (updates.isDownloading) {
    const pct =
      typeof updates.downloadProgress === 'number'
        ? ` ${Math.round(updates.downloadProgress * 100)}%`
        : '';
    statusLabel = `Downloading OTA update${pct}...`;
  } else if (isDownloadingApk) {
    const pct =
      typeof apkDownloadProgress === 'number'
        ? ` ${Math.round(apkDownloadProgress * 100)}%`
        : '';
    statusLabel = `Downloading APK update${pct}...`;
  } else if (shouldShowApk && pendingApkUpdate) {
    statusLabel = `New APK available • Build ${pendingApkUpdate.remoteVersionCode}`;
  } else if (updates.isUpdatePending) {
    statusLabel = 'OTA update ready • Tap to restart';
  } else {
    const buildLabel = installedVersionCode ? `Build ${installedVersionCode}` : 'APK';
    const otaLabel =
      updates.currentlyRunning.isEmbeddedLaunch || !shortUpdateId
        ? 'Embedded'
        : `OTA ${shortUpdateId}`;
    statusLabel = `v${appVersion} • ${buildLabel} • ${channelName ?? 'production'} (${otaLabel})`;
  }

  const value = useMemo<AppUpdatesContextValue>(
    () => ({
      isOtaSupported,
      isApkSupported,
      isBusy: manualBusy || updates.isChecking || updates.isDownloading,
      isUpdateReady: Boolean(
        (shouldShowApk && pendingApkUpdate) || updates.isUpdatePending
      ),
      statusLabel,
      checkForUpdatesManual,
      previewUpdateModal,
    }),
    [
      checkForUpdatesManual,
      isApkSupported,
      isOtaSupported,
      manualBusy,
      pendingApkUpdate,
      previewUpdateModal,
      shouldShowApk,
      statusLabel,
      updates.isChecking,
      updates.isDownloading,
      updates.isUpdatePending,
    ]
  );

  return (
    <AppUpdatesContext.Provider value={value}>
      {children}
      <AppUpdateModal
        prompt={activePrompt}
        isDownloadingApk={isDownloadingApk}
        apkDownloadProgress={apkDownloadProgress}
        onUpdateNow={handleUpdateNow}
        onLater={handleLater}
      />
    </AppUpdatesContext.Provider>
  );
}

export function useAppUpdates(): AppUpdatesContextValue {
  const ctx = useContext(AppUpdatesContext);
  if (!ctx) {
    throw new Error('useAppUpdates must be used inside AppUpdatesProvider');
  }
  return ctx;
}
