import { requireOptionalNativeModule } from 'expo';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export interface ApkUpdateRepoConfig {
  owner: string;
  repo: string;
}

export interface ApkUpdateInfo {
  tagName: string;
  remoteVersionCode: number;
  installedVersionCode: number;
  appVersion: string;
  releaseTitle: string;
  releaseNotes: string;
  downloadUrl: string;
  assetName: string;
  assetSizeBytes?: number;
  publishedAt?: string;
}

export type ApkUpdateCheckResult =
  | { status: 'update_available'; update: ApkUpdateInfo }
  | { status: 'up_to_date'; installedVersionCode: number; latestVersionCode?: number }
  | { status: 'unsupported'; reason: string }
  | { status: 'unavailable'; reason: string };

const DEFAULT_REPO_OWNER = 'chandanvishwakarma1';
const DEFAULT_REPO_NAME = 'Imax';
const REQUEST_TIMEOUT_MS = 8_000;

export function getApkUpdateRepoConfig(): ApkUpdateRepoConfig {
  const extraApk = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)
    ?.apkUpdates as { owner?: string; repo?: string } | undefined;

  const owner =
    process.env.EXPO_PUBLIC_GITHUB_UPDATES_OWNER?.trim() ||
    extraApk?.owner?.trim() ||
    DEFAULT_REPO_OWNER;
  const repo =
    process.env.EXPO_PUBLIC_GITHUB_UPDATES_REPO?.trim() ||
    extraApk?.repo?.trim() ||
    DEFAULT_REPO_NAME;

  return { owner, repo };
}

export function getInstalledAndroidVersionCode(): number | null {
  if (Platform.OS !== 'android') return null;
  const raw = Application.nativeBuildVersion;
  if (!raw) return null;
  const parsed = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

export function isStandaloneAndroidBinary(): boolean {
  if (Platform.OS !== 'android' || __DEV__) return false;
  const expectedPkg = Constants.expoConfig?.android?.package || 'com.chandan1v.imax';
  return Application.applicationId === expectedPkg;
}

export function parseAndroidReleaseTagVersionCode(tagName: string): number | null {
  const match = /^android-(\d+)$/i.exec(tagName.trim());
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function extractAppVersionFromRelease(
  releaseName: string,
  tagName: string,
  body: string
): string {
  const titleMatch = /v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i.exec(releaseName);
  if (titleMatch?.[1]) return titleMatch[1];

  const bodyMatch = /\*\*App Version:\*\*\s*`?([0-9A-Za-z._+-]+)`?/i.exec(body);
  if (bodyMatch?.[1]) return bodyMatch[1];

  return Constants.expoConfig?.version || tagName;
}

function cleanReleaseNotesForUi(rawBody: string, fallbackVersion: string, versionCode: number): string {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    return `Includes native Android improvements and stability fixes for v${fallbackVersion} (Build ${versionCode}).`;
  }

  const whatsNewIdx = trimmed.search(/^###\s+What's New/im);
  if (whatsNewIdx >= 0) {
    const customSection = trimmed
      .slice(whatsNewIdx)
      .replace(/^###\s+What's New\s*/i, '')
      .trim();
    if (customSection) return customSection;
  }

  const cleaned = trimmed
    .replace(/^##\s+.*\r?\n?/gm, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();

  return (
    cleaned ||
    `Includes native Android improvements and stability fixes for v${fallbackVersion} (Build ${versionCode}).`
  );
}

export function parseGitHubReleaseForApkUpdate(
  payload: unknown,
  installedVersionCode: number
): ApkUpdateInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const rel = payload as Record<string, unknown>;

  if (rel.draft === true || rel.prerelease === true) return null;

  const tagName = typeof rel.tag_name === 'string' ? rel.tag_name.trim() : '';
  const remoteVersionCode = parseAndroidReleaseTagVersionCode(tagName);
  if (remoteVersionCode === null) return null;

  // Numeric comparison only; never compare version codes as strings.
  if (remoteVersionCode <= installedVersionCode) return null;

  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const apkAssets = assets.filter((item): item is Record<string, unknown> => {
    if (!item || typeof item !== 'object') return false;
    const name = typeof item.name === 'string' ? item.name.trim().toLowerCase() : '';
    const url =
      typeof item.browser_download_url === 'string'
        ? item.browser_download_url.trim()
        : '';
    return name.endsWith('.apk') && /^https:\/\//i.test(url);
  });

  if (apkAssets.length === 0) return null;

  const preferredAsset =
    apkAssets.find((a) => String(a.name).trim().toLowerCase() === 'imax.apk') ??
    apkAssets.find((a) => String(a.name).trim().toLowerCase() === 'app.apk') ??
    apkAssets[0];

  const assetName = String(preferredAsset.name).trim();
  const downloadUrl = String(preferredAsset.browser_download_url).trim();
  const assetSizeBytes =
    typeof preferredAsset.size === 'number' && preferredAsset.size > 0
      ? preferredAsset.size
      : undefined;

  const releaseName = typeof rel.name === 'string' ? rel.name.trim() : '';
  const rawBody = typeof rel.body === 'string' ? rel.body : '';
  const appVersion = extractAppVersionFromRelease(releaseName, tagName, rawBody);

  return {
    tagName,
    remoteVersionCode,
    installedVersionCode,
    appVersion,
    releaseTitle: releaseName || `IMAX v${appVersion} (Build ${remoteVersionCode})`,
    releaseNotes: cleanReleaseNotesForUi(rawBody, appVersion, remoteVersionCode),
    downloadUrl,
    assetName,
    assetSizeBytes,
    publishedAt: typeof rel.published_at === 'string' ? rel.published_at : undefined,
  };
}

export async function checkForApkUpdate(options?: {
  signal?: AbortSignal;
  overrideInstalledVersionCode?: number;
}): Promise<ApkUpdateCheckResult> {
  if (Platform.OS !== 'android') {
    return { status: 'unsupported', reason: 'APK updates apply to Android only.' };
  }

  const installedVersionCode =
    options?.overrideInstalledVersionCode ?? getInstalledAndroidVersionCode();
  if (!installedVersionCode) {
    return { status: 'unsupported', reason: 'Native Android version code unavailable.' };
  }

  const { owner, repo } = getApkUpdateRepoConfig();
  if (!owner || !repo) {
    return { status: 'unsupported', reason: 'GitHub release repository is not configured.' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', forwardAbort, { once: true });

  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return { status: 'unavailable', reason: 'No published releases found yet.' };
    }
    if (res.status === 403 || res.status === 429) {
      return { status: 'unavailable', reason: 'GitHub API rate limit reached. Try again later.' };
    }
    if (!res.ok) {
      return { status: 'unavailable', reason: `GitHub returned HTTP ${res.status}.` };
    }

    const json: unknown = await res.json();
    const update = parseGitHubReleaseForApkUpdate(json, installedVersionCode);
    if (update) {
      return { status: 'update_available', update };
    }

    const rawTag =
      json && typeof json === 'object' && typeof (json as Record<string, unknown>).tag_name === 'string'
        ? String((json as Record<string, unknown>).tag_name)
        : '';
    const latestCode = parseAndroidReleaseTagVersionCode(rawTag) ?? undefined;

    return {
      status: 'up_to_date',
      installedVersionCode,
      latestVersionCode: latestCode,
    };
  } catch (err) {
    return {
      status: 'unavailable',
      reason: err instanceof Error ? err.message : 'Network error checking releases.',
    };
  } finally {
    clearTimeout(timeoutId);
    options?.signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function downloadAndInstallApk(
  downloadUrl: string,
  assetName = 'imax.apk',
  onProgress?: (fraction: number) => void
): Promise<{ fallbackBrowser: boolean }> {
  if (Platform.OS !== 'android') {
    return { fallbackBrowser: true };
  }

  if (!requireOptionalNativeModule('ExpoIntentLauncher')) {
    return { fallbackBrowser: true };
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) {
    return { fallbackBrowser: true };
  }

  const safeName = assetName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'imax.apk';
  const destUri = `${baseDir}${safeName}`;
  await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => {});

  const downloadResumable = FileSystem.createDownloadResumable(
    downloadUrl,
    destUri,
    {},
    (progress) => {
      if (progress.totalBytesExpectedToWrite > 0) {
        const fraction = Math.min(
          1,
          Math.max(0, progress.totalBytesWritten / progress.totalBytesExpectedToWrite)
        );
        onProgress?.(fraction);
      }
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri || (result.status !== 200 && result.status !== 201)) {
    throw new Error(`APK download failed (HTTP ${result?.status ?? 'unknown'})`);
  }

  onProgress?.(1);
  const contentUri = await FileSystem.getContentUriAsync(result.uri);

  await IntentLauncher.startActivityAsync('android.intent.action.INSTALL_PACKAGE', {
    data: contentUri,
    flags: 1, // Intent.FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });

  return { fallbackBrowser: false };
}

export async function cleanupCachedApks(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const baseDir = FileSystem.cacheDirectory;
  if (!baseDir) return;
  try {
    const entries = await FileSystem.readDirectoryAsync(baseDir);
    await Promise.all(
      entries
        .filter((name) => name.toLowerCase().endsWith('.apk'))
        .map((name) =>
          FileSystem.deleteAsync(`${baseDir}${name}`, { idempotent: true }).catch(
            () => {}
          )
        )
    );
  } catch {
    // Ignore cache directory cleanup errors
  }
}
