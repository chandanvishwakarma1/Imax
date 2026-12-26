import { Directory, File, FileMode, Paths } from 'expo-file-system';
import {
  copyUrisToDestinationNative,
  downloadBatchNative,
  isNativeBatchDownloaderAvailable,
  isNativeFileCopyAvailable,
  NativeBatchDownloadItem,
} from './nativeStreamGrabber';

export type HlsQualityTarget = 240 | 480 | 720 | 1080;
export type HlsOutputMode = 'm3u8' | 'ts' | 'mp4';

export interface StreamSpeedProbeResult {
  downloadable: boolean;
  kind?: 'hls' | 'mp4';
  resolvedUrl?: string;
  speedBytesPerSec: number;
  variantHeight?: number;
  estimatedBytes?: number;
  resumable?: boolean;
  reason?: string;
  isFallback?: boolean;
}

export interface GrabbedStreamOption {
  label: string;
  url: string;
  kind: 'hls' | 'mp4';
  qualityTarget: HlsQualityTarget;
  estimatedBytes?: number;
  bandwidth?: number;
}

export interface GrabbedStreamInspection {
  downloadable: boolean;
  kind: 'hls' | 'mp4';
  reason?: string;
  estimatedBytes?: number;
  durationSeconds?: number;
  speedBytesPerSec?: number;
  resumable?: boolean;
  suggestedFileName?: string;
  options: GrabbedStreamOption[];
}

export interface HlsVariant {
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  codecs?: string;
  audioGroup?: string;
}

export interface HlsAudioRendition {
  groupId: string;
  uri: string;
  language?: string;
  name?: string;
  isDefault: boolean;
}

export interface HlsSegment {
  url: string;
  duration: number;
}

export interface ParsedMediaPlaylist {
  version: number;
  targetDuration: number;
  isVod: boolean;
  encrypted: boolean;
  encryptionMethod?: string;
  initMapUrl?: string;
  segments: HlsSegment[];
  rawLines: string[];
}

export interface HlsDownloadProgress {
  phase: 'manifest' | 'downloading' | 'compiling' | 'done';
  completedSegments: number;
  totalSegments: number;
  downloadedBytes: number;
  totalBytes?: number;
  isTotalEstimated?: boolean;
  percent: number;
  elapsedSeconds: number;
  estimatedRemainingSeconds?: number;
  speedBytesPerSec: number;
  activeConnections?: number;
  message: string;
}

export interface HlsDownloadOptions {
  id: string;
  m3u8Url: string;
  quality: HlsQualityTarget;
  outputMode?: HlsOutputMode;
  headers?: Record<string, string>;
  maxThreads?: number;
  maxBytesPerSec?: number;
  preservePartialOnAbort?: boolean;
  resumeIfExists?: boolean;
  allowLiveSnapshot?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: HlsDownloadProgress) => void;
}

export interface HlsDownloadResult {
  localUri: string;
  localDirUri: string;
  localFormat: HlsOutputMode;
  bytesSize: number;
  totalSegments: number;
  resolvedVariantHeight?: number;
  durationSeconds: number;
  elapsedSeconds: number;
  avgBytesPerSec: number;
}

const DOWNLOAD_ROOT_NAME = 'hls_downloads';
const SEGMENT_CONCURRENCY = 6;
const SEGMENT_RETRIES = 3;
const STALL_TIMEOUT_MS = 35_000;
const REQUEST_TIMEOUT_MS = 60_000;
const PROGRESS_THROTTLE_MS = 250;
const MERGE_CHUNK_BYTES = 4 * 1024 * 1024;

function sanitizeFolderName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `hls_${Date.now()}`;
}

export function getDownloadJobDirectoryUri(id: string): string {
  const rootDir = new Directory(Paths.document, DOWNLOAD_ROOT_NAME);
  return new Directory(rootDir, sanitizeFolderName(id)).uri;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/gi;
  let match: RegExpExecArray | null = regex.exec(raw);
  while (match !== null) {
    attrs[match[1].toUpperCase()] = match[3] !== undefined ? match[3] : match[2];
    match = regex.exec(raw);
  }
  return attrs;
}

export function resolveHlsUrl(relativeOrAbsolute: string, baseUrl: string): string {
  const rel = relativeOrAbsolute.trim();
  if (/^https?:\/\//i.test(rel)) return rel;

  const baseMatch = /^(https?:)\/\/([^/?#]+)(\/[^?#]*)?/i.exec(baseUrl.trim());
  if (!baseMatch) return rel;

  const protocol = baseMatch[1];
  const authority = baseMatch[2];
  const basePath = baseMatch[3] ?? '/';

  if (rel.startsWith('//')) return `${protocol}${rel}`;

  const normalizePath = (rawPath: string): string => {
    const queryIdx = rawPath.search(/[?#]/);
    const pathOnly = queryIdx >= 0 ? rawPath.slice(0, queryIdx) : rawPath;
    const suffix = queryIdx >= 0 ? rawPath.slice(queryIdx) : '';
    const stack: string[] = [];
    for (const part of pathOnly.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    const trailingSlash = pathOnly.endsWith('/') && stack.length > 0 ? '/' : '';
    return `/${stack.join('/')}${trailingSlash}${suffix}`;
  };

  if (rel.startsWith('/')) return `${protocol}//${authority}${normalizePath(rel)}`;

  const lastSlash = basePath.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? basePath.slice(0, lastSlash + 1) : '/';
  return `${protocol}//${authority}${normalizePath(`${baseDir}${rel}`)}`;
}

export function isMasterPlaylist(text: string): boolean {
  return text.includes('#EXT-X-STREAM-INF');
}

export function parseAudioRenditions(text: string, masterUrl: string): HlsAudioRendition[] {
  const lines = text.split(/\r?\n/);
  const renditions: HlsAudioRendition[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('#EXT-X-MEDIA:')) continue;
    const attrs = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
    if (attrs.TYPE?.toUpperCase() === 'AUDIO' && attrs.URI && attrs['GROUP-ID']) {
      renditions.push({
        groupId: attrs['GROUP-ID'],
        uri: resolveHlsUrl(attrs.URI, masterUrl),
        language: attrs.LANGUAGE,
        name: attrs.NAME,
        isDefault: attrs.DEFAULT?.toUpperCase() === 'YES',
      });
    }
  }
  return renditions;
}

export function hasSeparateAudioRenditions(text: string): boolean {
  return parseAudioRenditions(text, 'https://example.invalid/').length > 0;
}

export function parseMasterPlaylist(text: string, masterUrl: string): HlsVariant[] {
  const lines = text.split(/\r?\n/);
  const variants: HlsVariant[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

    const attrs = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
    let urlLine = '';
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j].trim();
      if (!candidate || candidate.startsWith('#')) continue;
      urlLine = candidate;
      i = j;
      break;
    }
    if (!urlLine) continue;

    let width: number | undefined;
    let height: number | undefined;
    if (attrs.RESOLUTION) {
      const resMatch = /^(\d+)x(\d+)$/i.exec(attrs.RESOLUTION.trim());
      if (resMatch) {
        width = Number(resMatch[1]);
        height = Number(resMatch[2]);
      }
    }

    variants.push({
      url: resolveHlsUrl(urlLine, masterUrl),
      bandwidth: Number(attrs.BANDWIDTH ?? 0) || 0,
      width,
      height,
      codecs: attrs.CODECS,
      audioGroup: attrs.AUDIO,
    });
  }

  return variants;
}

export function pickVariantForQuality(
  variants: HlsVariant[],
  targetHeight: HlsQualityTarget
): HlsVariant {
  if (variants.length === 0) {
    throw new Error('No playable variants found in HLS master playlist.');
  }
  const withHeight = variants.filter((v) => typeof v.height === 'number' && v.height > 0);
  if (withHeight.length === 0) {
    return [...variants].sort((a, b) => a.bandwidth - b.bandwidth)[0];
  }
  const sortedAsc = [...withHeight].sort((a, b) => (a.height ?? 0) - (b.height ?? 0));
  const candidatesAtOrBelow = sortedAsc.filter((v) => (v.height ?? 0) <= targetHeight);
  return candidatesAtOrBelow.length > 0
    ? candidatesAtOrBelow[candidatesAtOrBelow.length - 1]
    : sortedAsc[0];
}

export function parseMediaPlaylist(text: string, playlistUrl: string): ParsedMediaPlaylist {
  const lines = text.split(/\r?\n/);
  let version = 3;
  let targetDuration = 10;
  let isVod = false;
  let encrypted = false;
  let encryptionMethod: string | undefined;
  let initMapUrl: string | undefined;
  const segments: HlsSegment[] = [];
  let pendingDuration = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-VERSION:')) {
      version = Number(line.slice('#EXT-X-VERSION:'.length)) || 3;
    } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      targetDuration = Number(line.slice('#EXT-X-TARGETDURATION:'.length)) || 10;
    } else if (line === '#EXT-X-ENDLIST') {
      isVod = true;
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-KEY:'.length));
      const method = attrs.METHOD?.toUpperCase() ?? 'NONE';
      if (method !== 'NONE') {
        encrypted = true;
        encryptionMethod = method;
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-MAP:'.length));
      if (attrs.URI) {
        initMapUrl = resolveHlsUrl(attrs.URI, playlistUrl);
      }
    } else if (line.startsWith('#EXTINF:')) {
      const durStr = line.slice('#EXTINF:'.length).split(',')[0];
      pendingDuration = Number(durStr) || 0;
    } else if (!line.startsWith('#')) {
      segments.push({
        url: resolveHlsUrl(line, playlistUrl),
        duration: pendingDuration,
      });
      pendingDuration = 0;
    }
  }

  return {
    version,
    targetDuration,
    isVod,
    encrypted,
    encryptionMethod,
    initMapUrl,
    segments,
    rawLines: lines,
  };
}

export function buildLocalM3u8(
  playlist: ParsedMediaPlaylist,
  segmentFilenames: string[],
  initFilename?: string,
  audioRendition?: { groupId: string; uri: string; name?: string }
): string {
  const out: string[] = ['#EXTM3U'];

  if (audioRendition) {
    out.push(
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="${audioRendition.groupId}",NAME="${
        audioRendition.name || 'Audio'
      }",DEFAULT=YES,AUTOSELECT=YES,URI="${audioRendition.uri}"`
    );
  }

  out.push(
    `#EXT-X-VERSION:${Math.max(playlist.version, initFilename ? 7 : 3)}`,
    `#EXT-X-TARGETDURATION:${Math.ceil(playlist.targetDuration)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD'
  );

  if (initFilename) {
    out.push(`#EXT-X-MAP:URI="${initFilename}"`);
  }

  for (let i = 0; i < playlist.segments.length; i++) {
    out.push(`#EXTINF:${playlist.segments[i].duration.toFixed(3)},`);
    out.push(segmentFilenames[i]);
  }

  out.push('#EXT-X-ENDLIST');
  return `${out.join('\n')}\n`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '--';
  const kb = bytesPerSec / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB/s`;
  if (kb >= 1) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.0s';
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs === 60 ? `${mins + 1}m 0s` : `${mins}m ${secs}s`;
}

export function formatRemainingTime(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return 'Estimating time...';
  }
  if (seconds < 1) return '~1s left';
  if (seconds < 60) return `~${Math.ceil(seconds)}s left`;
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    if (secs === 60) return `~${mins + 1}m left`;
    return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
  }
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.round((seconds % 3600) / 60);
  return mins > 0 ? `~${hrs}h ${mins}m left` : `~${hrs}h left`;
}

export function formatDownloadSizeLabel(
  downloadedBytes: number,
  totalBytes?: number,
  isTotalEstimated?: boolean
): string {
  const prefix = isTotalEstimated ? '~' : '';
  if (totalBytes && totalBytes > 0) {
    return downloadedBytes > 0
      ? `${formatBytes(downloadedBytes)} / ${prefix}${formatBytes(totalBytes)}`
      : `${prefix}${formatBytes(totalBytes)}`;
  }
  return downloadedBytes > 0 ? formatBytes(downloadedBytes) : 'Sizing...';
}

function getExtensionFromUrl(url: string, fallback: string): string {
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (path.endsWith('.m4s')) return '.m4s';
    if (path.endsWith('.mp4')) return '.mp4';
    if (path.endsWith('.aac')) return '.aac';
    if (path.endsWith('.ts')) return '.ts';
  } catch {
    // fallback
  }
  return fallback;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const err = new Error('Download canceled.');
    err.name = 'AbortError';
    throw err;
  }
}

function withTimeout<T>(promise: Promise<T>, label: string, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

async function fetchText(
  url: string,
  headers?: Record<string, string>,
  signal?: AbortSignal
): Promise<string> {
  const res = await withTimeout(
    fetch(url, headers ? { headers, signal } : { signal }),
    'Playlist request'
  );
  if (!res.ok) {
    throw new Error(`Playlist request failed (HTTP ${res.status}): ${url}`);
  }
  return await res.text();
}

interface SegmentDownloadResult {
  bytes: number;
  via: 'task' | 'fetch';
}

function isHardHttpStatusError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /HTTP(?:\s+status(?:\s+code)?)?:?\s*(401|403|404|410)\b/i.test(msg);
}

function getHttpStatusFromError(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const match = /HTTP(?:\s+status(?:\s+code)?)?:?\s*(\d{3})\b/i.exec(msg);
  return match ? Number(match[1]) : null;
}

async function downloadSegmentWithRetry(
  url: string,
  destination: File,
  index: number,
  headers?: Record<string, string>,
  signal?: AbortSignal,
  extra?: { rangeHeader?: string; expectedBytes?: number }
): Promise<SegmentDownloadResult> {
  let lastError: unknown;
  const reqHeaders = extra?.rangeHeader
    ? { ...(headers ?? {}), Range: extra.rangeHeader }
    : headers;
  const partFile = new File(`${destination.uri}.part`);

  for (let attempt = 0; attempt <= SEGMENT_RETRIES; attempt++) {
    throwIfAborted(signal);
    let reportedBytes = 0;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const perAttemptAbort = new AbortController();
    const forwardAbort = () => perAttemptAbort.abort();
    signal?.addEventListener('abort', forwardAbort, { once: true });

    const resetStallTimer = (rejectFn: (err: Error) => void, label: string) => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        perAttemptAbort.abort();
        rejectFn(new Error(`${label} stalled.`));
      }, STALL_TIMEOUT_MS);
    };

    try {
      const size = await new Promise<number>((resolve, reject) => {
        let settled = false;
        const finishResolve = (val: number) => {
          if (settled) return;
          settled = true;
          if (stallTimer) clearTimeout(stallTimer);
          resolve(val);
        };
        const finishReject = (err: unknown) => {
          if (settled) return;
          settled = true;
          if (stallTimer) clearTimeout(stallTimer);
          reject(err);
        };

        resetStallTimer(finishReject, `Segment ${index} download`);

        if (partFile.exists) {
          try {
            partFile.delete();
          } catch {
            // ignore
          }
        }

        const task = File.createDownloadTask(url, partFile, {
          ...(reqHeaders ? { headers: reqHeaders } : {}),
          onProgress: (data: { bytesWritten: number; totalBytes: number }) => {
            if (settled) return;
            if (data.bytesWritten > reportedBytes) {
              reportedBytes = data.bytesWritten;
              resetStallTimer(finishReject, `Segment ${index} download`);
            }
          },
          signal: perAttemptAbort.signal,
        });

        task
          .downloadAsync()
          .then(
            (result) => {
              const finalSize = result?.size || partFile.size || reportedBytes;
              if (
                extra?.expectedBytes &&
                Math.abs(finalSize - extra.expectedBytes) > 1024
              ) {
                finishReject(new Error(`Range size mismatch (${finalSize} vs ${extra.expectedBytes})`));
                return;
              }
              finishResolve(finalSize);
            },
            (err) => finishReject(err)
          )
          .finally(() => {
            try {
              task.release();
            } catch {
              // ignore
            }
          });
      });

      if (destination.exists) {
        try {
          destination.delete();
        } catch {
          // ignore
        }
      }
      partFile.moveSync(destination, { overwrite: true });
      return { bytes: size, via: 'task' };
    } catch (nativeErr) {
      if (stallTimer) clearTimeout(stallTimer);
      try {
        if (partFile.exists) partFile.delete();
      } catch {
        // ignore
      }
      throwIfAborted(signal);

      // Fail fast on hard HTTP auth/not-found errors instead of doubling down with fetch retries
      if (isHardHttpStatusError(nativeErr)) {
        throw nativeErr instanceof Error ? nativeErr : new Error(String(nativeErr));
      }

      try {
        const res = await withTimeout(
          fetch(url, reqHeaders ? { headers: reqHeaders, signal } : { signal }),
          `Segment ${index} fetch fallback`,
          REQUEST_TIMEOUT_MS
        );
        if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
        if (extra?.rangeHeader && res.status !== 206) {
          throw new Error(`Server returned HTTP ${res.status} instead of 206`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (destination.exists) destination.delete();
        destination.create({ overwrite: true });
        await destination.write(bytes);
        return { bytes: bytes.byteLength, via: 'fetch' };
      } catch (fallbackErr) {
        throwIfAborted(signal);
        if (isHardHttpStatusError(fallbackErr)) {
          throw fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
        }
        lastError = fallbackErr ?? nativeErr;
        if (attempt < SEGMENT_RETRIES) {
          const status = getHttpStatusFromError(lastError);
          const delayMs =
            status === 429 || status === 503 ? 900 * (attempt + 1) : 400 * (attempt + 1);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      signal?.removeEventListener('abort', forwardAbort);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed downloading segment: ${url}`);
}

function createByteRateLimiter(maxBytesPerSec?: number) {
  if (!maxBytesPerSec || maxBytesPerSec <= 0) {
    return async (_bytes: number, _signal?: AbortSignal) => {};
  }
  let nextAvailableAt = Date.now();
  return async (bytes: number, signal?: AbortSignal) => {
    throwIfAborted(signal);
    const neededMs = Math.max(0, (bytes / maxBytesPerSec) * 1000);
    const now = Date.now();
    const scheduledAt = Math.max(now, nextAvailableAt);
    nextAvailableAt = scheduledAt + neededMs;
    const waitMs = Math.min(2_500, scheduledAt - now);
    if (waitMs > 12) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
    throwIfAborted(signal);
  };
}

async function mergeFilesSequentially(
  inputFiles: File[],
  outputFile: File,
  signal?: AbortSignal,
  onChunkMerged?: (mergedCount: number) => void
): Promise<number> {
  if (outputFile.exists) outputFile.delete();
  outputFile.create({ overwrite: true });

  if (isNativeFileCopyAvailable() && inputFiles.length > 0) {
    const copyId = `merge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nativeBytes = await copyUrisToDestinationNative({
      copyId,
      sourceUris: inputFiles.map((f) => f.uri),
      destUri: outputFile.uri,
      append: false,
      signal,
      onProgress: (ev) => {
        onChunkMerged?.(ev.completedFiles);
      },
    });
    onChunkMerged?.(inputFiles.length);
    return nativeBytes || outputFile.size || 0;
  }

  const outHandle = outputFile.open(FileMode.Append);
  let lastEmitAt = 0;

  try {
    for (let i = 0; i < inputFiles.length; i++) {
      throwIfAborted(signal);
      const inHandle = inputFiles[i].open(FileMode.ReadOnly);
      try {
        while (true) {
          throwIfAborted(signal);
          const chunk = await inHandle.readBytes(MERGE_CHUNK_BYTES);
          if (chunk.length === 0) break;
          await outHandle.writeBytes(chunk);
        }
      } finally {
        inHandle.close();
      }
      const now = Date.now();
      if (i === inputFiles.length - 1 || now - lastEmitAt >= PROGRESS_THROTTLE_MS) {
        lastEmitAt = now;
        onChunkMerged?.(i + 1);
      }
    }
  } finally {
    outHandle.close();
  }
  return outputFile.size || 0;
}

export function deleteOfflineDirectory(localDirUri?: string): void {
  if (!localDirUri) return;
  try {
    const dir = new Directory(localDirUri);
    if (dir.exists) dir.delete();
  } catch {
    // ignore
  }
}

async function downloadSegmentSet(params: {
  playlist: ParsedMediaPlaylist;
  jobDir: Directory;
  prefix: string;
  headers?: Record<string, string>;
  workerThreads: number;
  maxBytesPerSec?: number;
  rateLimit: ReturnType<typeof createByteRateLimiter>;
  resumeIfExists: boolean;
  signal?: AbortSignal;
  onSegmentDone?: (
    done: number,
    total: number,
    bytes: number,
    deltaBytes: number,
    nativeSpeedBps?: number,
    liveWorkers?: number
  ) => void;
}): Promise<{
  bytes: number;
  initFilename?: string;
  segmentFilenames: string[];
  segmentFiles: File[];
}> {
  const {
    playlist,
    jobDir,
    prefix,
    headers,
    workerThreads,
    maxBytesPerSec,
    rateLimit,
    resumeIfExists,
    signal,
    onSegmentDone,
  } = params;

  let cachedBytes = 0;
  let initFilename: string | undefined;
  let pendingInitItem: NativeBatchDownloadItem | null = null;
  let initFileRef: File | null = null;

  if (playlist.initMapUrl) {
    initFilename = `${prefix}init.mp4`;
    initFileRef = new File(jobDir, initFilename);
    if (resumeIfExists && initFileRef.exists && initFileRef.size > 0) {
      cachedBytes += initFileRef.size;
    } else {
      pendingInitItem = {
        url: playlist.initMapUrl,
        destPath: initFileRef.uri,
      };
    }
  }

  const totalSegments = playlist.segments.length;
  const segmentFilenames: string[] = [];
  const segmentFiles: File[] = [];
  const pendingIndices: number[] = [];
  let cachedCompleted = 0;

  for (let i = 0; i < totalSegments; i++) {
    const ext = getExtensionFromUrl(playlist.segments[i].url, '.ts');
    const name = `${prefix}seg_${String(i).padStart(5, '0')}${ext}`;
    const segFile = new File(jobDir, name);
    segmentFilenames.push(name);
    segmentFiles.push(segFile);
    if (resumeIfExists && segFile.exists && segFile.size > 0) {
      cachedCompleted += 1;
      cachedBytes += segFile.size;
    } else {
      pendingIndices.push(i);
    }
  }

  if (isNativeBatchDownloaderAvailable() && (pendingInitItem || pendingIndices.length > 0)) {
    const batchItems: NativeBatchDownloadItem[] = [];
    if (pendingInitItem) {
      batchItems.push(pendingInitItem);
    }
    for (const idx of pendingIndices) {
      batchItems.push({
        url: playlist.segments[idx].url,
        destPath: segmentFiles[idx].uri,
      });
    }

    const batchId = `hls_${prefix || 'v'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const hasInitPending = Boolean(pendingInitItem);
    let lastReportedBytes = cachedBytes;

    const batchRes = await downloadBatchNative({
      batchId,
      items: batchItems,
      headers,
      threads: workerThreads,
      maxBytesPerSec,
      resumeIfExists,
      signal,
      onProgress: (ev) => {
        const initOffset = hasInitPending && ev.completedCount > 0 ? 1 : 0;
        const donePending = Math.max(
          0,
          Math.min(pendingIndices.length, ev.completedCount - initOffset)
        );
        const totalDone = Math.min(totalSegments, cachedCompleted + donePending);
        const aggBytes = cachedBytes + ev.downloadedBytes;
        const delta = Math.max(0, aggBytes - lastReportedBytes);
        lastReportedBytes = aggBytes;
        onSegmentDone?.(
          totalDone,
          totalSegments,
          aggBytes,
          delta,
          ev.speedBytesPerSec,
          ev.activeWorkers
        );
      },
    });

    const finalBytes = cachedBytes + batchRes.downloadedBytes;
    const finalDelta = Math.max(0, finalBytes - lastReportedBytes);
    if (finalDelta > 0 || cachedCompleted + pendingIndices.length === totalSegments) {
      onSegmentDone?.(
        totalSegments,
        totalSegments,
        finalBytes,
        finalDelta,
        batchRes.avgBytesPerSec,
        workerThreads
      );
    }
    return { bytes: finalBytes, initFilename, segmentFilenames, segmentFiles };
  }

  let totalBytes = cachedBytes;
  if (pendingInitItem && initFileRef) {
    const initRes = await downloadSegmentWithRetry(
      pendingInitItem.url,
      initFileRef,
      -1,
      headers,
      signal
    );
    await rateLimit(initRes.bytes, signal);
    totalBytes += initRes.bytes;
  }

  let completed = cachedCompleted;
  let cursor = 0;
  const worker = async () => {
    while (cursor < pendingIndices.length) {
      throwIfAborted(signal);
      const idx = pendingIndices[cursor++];
      const res = await downloadSegmentWithRetry(
        playlist.segments[idx].url,
        segmentFiles[idx],
        idx,
        headers,
        signal
      );
      await rateLimit(res.bytes, signal);
      completed += 1;
      totalBytes += res.bytes;
      onSegmentDone?.(completed, totalSegments, totalBytes, res.bytes);
    }
  };

  if (pendingIndices.length > 0) {
    await Promise.all(
      Array.from({ length: Math.min(workerThreads, pendingIndices.length) }, () => worker())
    );
  }

  return { bytes: totalBytes, initFilename, segmentFilenames, segmentFiles };
}

export async function downloadAndCompileHls(
  options: HlsDownloadOptions
): Promise<HlsDownloadResult> {
  const {
    id,
    m3u8Url,
    quality,
    outputMode = 'm3u8',
    headers,
    maxThreads,
    maxBytesPerSec,
    preservePartialOnAbort = false,
    resumeIfExists = false,
    allowLiveSnapshot = true,
    signal,
    onProgress,
  } = options;

  const workerThreads = Math.max(1, Math.min(16, maxThreads ?? SEGMENT_CONCURRENCY));
  const rateLimit = createByteRateLimiter(maxBytesPerSec);
  const trimmedUrl = m3u8Url.trim();
  if (!/^https?:\/\//i.test(trimmedUrl)) {
    throw new Error('Enter a valid http:// or https:// .m3u8 playlist URL.');
  }

  const jobStartAt = Date.now();
  const elapsedFromStart = () => (Date.now() - jobStartAt) / 1000;

  onProgress?.({
    phase: 'manifest',
    completedSegments: 0,
    totalSegments: 0,
    downloadedBytes: 0,
    percent: 2,
    elapsedSeconds: 0,
    speedBytesPerSec: 0,
    message: 'Fetching HLS playlist...',
  });

  let mediaUrl = trimmedUrl;
  let manifestText = await fetchText(trimmedUrl, headers, signal);
  let resolvedVariantHeight: number | undefined;
  let chosenBandwidthBitsPerSec = 0;
  let audioRenditionMeta: { groupId: string; uri: string; name?: string } | undefined;

  if (!manifestText.trimStart().startsWith('#EXTM3U')) {
    throw new Error('URL did not return a valid #EXTM3U HLS playlist.');
  }

  if (isMasterPlaylist(manifestText)) {
    const variants = parseMasterPlaylist(manifestText, trimmedUrl);
    const chosen = pickVariantForQuality(variants, quality);
    mediaUrl = chosen.url;
    resolvedVariantHeight = chosen.height;
    chosenBandwidthBitsPerSec = chosen.bandwidth || 0;

    if (chosen.audioGroup) {
      const audios = parseAudioRenditions(manifestText, trimmedUrl).filter(
        (a) => a.groupId === chosen.audioGroup
      );
      const pickedAudio = audios.find((a) => a.isDefault) ?? audios[0];
      if (pickedAudio) {
        audioRenditionMeta = {
          groupId: pickedAudio.groupId,
          uri: pickedAudio.uri,
          name: pickedAudio.name,
        };
      }
    }

    manifestText = await fetchText(mediaUrl, headers, signal);
  }

  const parsed = parseMediaPlaylist(manifestText, mediaUrl);
  if (parsed.encrypted) {
    throw new Error(
      `This HLS stream is encrypted (${parsed.encryptionMethod ?? 'DRM'}) and cannot be downloaded offline.`
    );
  }
  if (!parsed.isVod && !allowLiveSnapshot) {
    throw new Error('Live HLS streams without #EXT-X-ENDLIST cannot be downloaded offline.');
  }
  if (parsed.segments.length === 0) {
    throw new Error('No media segments found in this HLS playlist.');
  }

  const canMergeTs =
    !audioRenditionMeta &&
    !parsed.initMapUrl &&
    parsed.segments.every((s) => getExtensionFromUrl(s.url, '.ts') === '.ts');
  const finalMode: HlsOutputMode = outputMode === 'ts' && canMergeTs ? 'ts' : 'm3u8';

  const rootDir = new Directory(Paths.document, DOWNLOAD_ROOT_NAME);
  rootDir.create({ intermediates: true, idempotent: true });
  const jobDir = new Directory(rootDir, sanitizeFolderName(id));
  if (!resumeIfExists && jobDir.exists) jobDir.delete();
  jobDir.create({ intermediates: true, idempotent: true });

  try {
    const downloadStartAt = Date.now();
    let windowStartAt = downloadStartAt;
    let windowBytes = 0;
    let smoothedSpeedBps = 0;
    let lastEmitAt = 0;
    let downloadedThisSession = 0;

    const totalSegments = parsed.segments.length;
    const totalDurationSec = parsed.segments.reduce((sum, s) => sum + s.duration, 0);
    const bandwidthEstimateBytes =
      chosenBandwidthBitsPerSec > 0 && totalDurationSec > 0
        ? Math.round((chosenBandwidthBitsPerSec / 8) * totalDurationSec)
        : 0;

    const videoPack = await downloadSegmentSet({
      playlist: parsed,
      jobDir,
      prefix: '',
      headers,
      workerThreads,
      maxBytesPerSec,
      rateLimit,
      resumeIfExists,
      signal,
      onSegmentDone: (completed, total, totalBytes, deltaBytes, nativeSpeedBps, liveWorkers) => {
        downloadedThisSession += deltaBytes;
        windowBytes += deltaBytes;
        const now = Date.now();
        const winSec = (now - windowStartAt) / 1000;
        if (winSec >= 1.2 || completed === total) {
          const instant = windowBytes / Math.max(0.15, winSec);
          smoothedSpeedBps =
            smoothedSpeedBps > 0 ? instant * 0.65 + smoothedSpeedBps * 0.35 : instant;
          if (winSec >= 2.2) {
            windowStartAt = now;
            windowBytes = 0;
          }
        }
        if (completed !== total && now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
        lastEmitAt = now;
        const dlSec = Math.max(0.25, (now - downloadStartAt) / 1000);
        const speedBps =
          nativeSpeedBps && nativeSpeedBps > 0
            ? nativeSpeedBps
            : smoothedSpeedBps > 0
              ? smoothedSpeedBps
              : downloadedThisSession / dlSec;
        const estimatedTotalBytes =
          completed >= 2
            ? Math.max(totalBytes, Math.round((totalBytes / completed) * total))
            : bandwidthEstimateBytes || undefined;

        onProgress?.({
          phase: 'downloading',
          completedSegments: completed,
          totalSegments: total,
          downloadedBytes: totalBytes,
          totalBytes: estimatedTotalBytes,
          isTotalEstimated: completed < total,
          percent: Math.min(90, 6 + Math.round((completed / total) * 84)),
          elapsedSeconds: elapsedFromStart(),
          estimatedRemainingSeconds:
            completed === total
              ? 0
              : estimatedTotalBytes && speedBps > 0
                ? Math.max(0, (estimatedTotalBytes - totalBytes) / speedBps)
                : undefined,
          speedBytesPerSec: speedBps,
          activeConnections: liveWorkers ?? workerThreads,
          message: `Downloading ${completed}/${total} clips`,
        });
      },
    });

    let totalBytes = videoPack.bytes;
    let localAudioUriForManifest: string | undefined;

    if (audioRenditionMeta) {
      try {
        const audioPlaylistText = await fetchText(audioRenditionMeta.uri, headers, signal);
        const parsedAudio = parseMediaPlaylist(audioPlaylistText, audioRenditionMeta.uri);
        if (!parsedAudio.encrypted && parsedAudio.segments.length > 0) {
          const audioPack = await downloadSegmentSet({
            playlist: parsedAudio,
            jobDir,
            prefix: 'aud_',
            headers,
            workerThreads: Math.max(2, Math.min(6, workerThreads)),
            maxBytesPerSec,
            rateLimit,
            resumeIfExists,
            signal,
          });
          totalBytes += audioPack.bytes;
          const audioManifestFile = new File(jobDir, 'audio.m3u8');
          audioManifestFile.create({ overwrite: true });
          const audioM3u8 = buildLocalM3u8(
            parsedAudio,
            audioPack.segmentFilenames,
            audioPack.initFilename
          );
          await audioManifestFile.write(audioM3u8);
          localAudioUriForManifest = 'audio.m3u8';
        }
      } catch {
        // Keep video-only offline manifest if audio rendition fails
      }
    }

    const downloadElapsedSec = Math.max(0.1, (Date.now() - downloadStartAt) / 1000);
    const avgBytesPerSec = totalBytes / downloadElapsedSec;
    const durationSeconds = totalDurationSec;

    if (finalMode === 'ts') {
      const compiledFile = new File(jobDir, 'compiled.ts');
      const mergedBytes = await mergeFilesSequentially(
        videoPack.segmentFiles,
        compiledFile,
        signal,
        (mergedCount) => {
          onProgress?.({
            phase: 'compiling',
            completedSegments: mergedCount,
            totalSegments,
            downloadedBytes: totalBytes,
            percent: Math.min(99, 91 + Math.round((mergedCount / totalSegments) * 8)),
            elapsedSeconds: elapsedFromStart(),
            speedBytesPerSec: avgBytesPerSec,
            message: `Compiling ${mergedCount}/${totalSegments} segments...`,
          });
        }
      );
      for (const f of videoPack.segmentFiles) {
        try {
          if (f.exists) f.delete();
        } catch {
          // ignore
        }
      }
      const totalElapsedSec = elapsedFromStart();
      return {
        localUri: compiledFile.uri,
        localDirUri: jobDir.uri,
        localFormat: 'ts',
        bytesSize: mergedBytes || totalBytes,
        totalSegments,
        resolvedVariantHeight,
        durationSeconds,
        elapsedSeconds: totalElapsedSec,
        avgBytesPerSec,
      };
    }

    const manifestFile = new File(jobDir, 'offline.m3u8');
    manifestFile.create({ overwrite: true });
    const localM3u8 = buildLocalM3u8(
      parsed,
      videoPack.segmentFilenames,
      videoPack.initFilename,
      localAudioUriForManifest && audioRenditionMeta
        ? {
            groupId: audioRenditionMeta.groupId,
            uri: localAudioUriForManifest,
            name: audioRenditionMeta.name,
          }
        : undefined
    );
    await manifestFile.write(localM3u8);

    const finalBytes = totalBytes + localM3u8.length;
    const totalElapsedSec = elapsedFromStart();

    onProgress?.({
      phase: 'done',
      completedSegments: totalSegments,
      totalSegments,
      downloadedBytes: finalBytes,
      totalBytes: finalBytes,
      isTotalEstimated: false,
      percent: 100,
      elapsedSeconds: totalElapsedSec,
      estimatedRemainingSeconds: 0,
      speedBytesPerSec: avgBytesPerSec,
      message: `Saved offline HLS (${formatBytes(finalBytes)})`,
    });

    return {
      localUri: manifestFile.uri,
      localDirUri: jobDir.uri,
      localFormat: 'm3u8',
      bytesSize: finalBytes,
      totalSegments,
      resolvedVariantHeight,
      durationSeconds,
      elapsedSeconds: totalElapsedSec,
      avgBytesPerSec,
    };
  } catch (err) {
    if (!preservePartialOnAbort) deleteOfflineDirectory(jobDir.uri);
    throw err;
  }
}

export async function probeStreamSpeed(options: {
  streamUrl: string;
  quality: HlsQualityTarget;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<StreamSpeedProbeResult> {
  const { streamUrl, quality, headers, signal } = options;
  const trimmedUrl = streamUrl.trim();
  if (!/^https?:\/\//i.test(trimmedUrl)) {
    return { downloadable: false, speedBytesPerSec: 0, reason: 'Invalid URL' };
  }

  try {
    const looksHls = /\.m3u8(\?|$|#)|format=m3u8/i.test(trimmedUrl);
    if (!looksHls) {
      const rangeHeaders: Record<string, string> = {
        ...(headers ?? {}),
        Range: 'bytes=0-524287',
      };
      const t0 = Date.now();
      const res = await withTimeout(
        fetch(trimmedUrl, { headers: rangeHeaders, signal }),
        'Stream probe',
        8_000
      );
      if (!res.ok) {
        return {
          downloadable: false,
          speedBytesPerSec: 0,
          reason: `HTTP ${res.status}`,
          isFallback: true,
        };
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('mpegurl')) {
        const text = await res.text();
        if (!text.trimStart().startsWith('#EXTM3U')) {
          return { downloadable: false, speedBytesPerSec: 0, reason: 'Invalid playlist' };
        }
        return await probeHlsManifestSpeed(trimmedUrl, text, quality, headers, signal);
      }
      if (ct.includes('text/html') || ct.includes('application/json')) {
        return { downloadable: false, speedBytesPerSec: 0, reason: 'Not a direct video' };
      }
      const cr = res.headers.get('content-range');
      const crMatch = cr ? /\/(\d+)$/.exec(cr.trim()) : null;
      const contentLenHeader = Number(res.headers.get('content-length') || 0);
      const estimatedBytes = crMatch
        ? Number(crMatch[1])
        : res.status === 200 && contentLenHeader > 0
          ? contentLenHeader
          : undefined;
      const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
      const resumable =
        res.status === 206 || Boolean(crMatch) || acceptRanges.includes('bytes');
      const buf = await res.arrayBuffer();
      const dt = Math.max(0.05, (Date.now() - t0) / 1000);
      return {
        downloadable: buf.byteLength >= 512,
        kind: 'mp4',
        resolvedUrl: trimmedUrl,
        speedBytesPerSec: buf.byteLength / dt,
        estimatedBytes,
        resumable,
        isFallback: buf.byteLength < 1024,
      };
    }

    const manifestText = await withTimeout(
      fetchText(trimmedUrl, headers, signal),
      'HLS probe',
      8_000
    );
    if (!manifestText.trimStart().startsWith('#EXTM3U')) {
      return { downloadable: false, speedBytesPerSec: 0, reason: 'Not an HLS playlist' };
    }
    return await probeHlsManifestSpeed(trimmedUrl, manifestText, quality, headers, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      downloadable: false,
      speedBytesPerSec: 0,
      reason: err instanceof Error ? err.message : 'Probe failed',
      isFallback: true,
    };
  }
}

async function probeHlsManifestSpeed(
  masterOrMediaUrl: string,
  initialText: string,
  quality: HlsQualityTarget,
  headers?: Record<string, string>,
  signal?: AbortSignal
): Promise<StreamSpeedProbeResult> {
  let mediaUrl = masterOrMediaUrl;
  let manifestText = initialText;
  let variantHeight: number | undefined;

  if (isMasterPlaylist(manifestText)) {
    const variants = parseMasterPlaylist(manifestText, masterOrMediaUrl);
    const chosen = pickVariantForQuality(variants, quality);
    mediaUrl = chosen.url;
    variantHeight = chosen.height;
    manifestText = await withTimeout(
      fetchText(mediaUrl, headers, signal),
      'Variant probe',
      8_000
    );
  }

  const parsed = parseMediaPlaylist(manifestText, mediaUrl);
  if (parsed.encrypted) {
    return {
      downloadable: false,
      speedBytesPerSec: 0,
      reason: `Encrypted (${parsed.encryptionMethod ?? 'DRM'})`,
    };
  }
  if (parsed.segments.length === 0) {
    return { downloadable: false, speedBytesPerSec: 0, reason: 'No segments' };
  }

  const segUrl = parsed.segments[0].url;
  const tempProbeFile = new File(
    Paths.cache,
    `probe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.bin`
  );
  const t0 = Date.now();
  try {
    const segRes = await withTimeout(
      downloadSegmentWithRetry(segUrl, tempProbeFile, 0, headers, signal),
      'Speed probe',
      10_000
    );
    const dt = Math.max(0.05, (Date.now() - t0) / 1000);
    return {
      downloadable: true,
      kind: 'hls',
      resolvedUrl: masterOrMediaUrl,
      speedBytesPerSec: segRes.bytes / dt,
      variantHeight,
    };
  } catch {
    // Playlist responded cleanly; keep as best-effort fallback instead of discarding
    return {
      downloadable: true,
      kind: 'hls',
      resolvedUrl: masterOrMediaUrl,
      speedBytesPerSec: 128 * 1024,
      variantHeight,
      isFallback: true,
      reason: 'Segment probe slow (fallback)',
    };
  } finally {
    try {
      if (tempProbeFile.exists) tempProbeFile.delete();
    } catch {
      // ignore
    }
  }
}

function deriveSuggestedFileName(
  rawUrl: string,
  contentDisposition?: string | null,
  fallbackExt = 'mp4'
): string | undefined {
  if (contentDisposition) {
    const fnMatch =
      /filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i.exec(contentDisposition);
    if (fnMatch?.[1]) {
      try {
        return decodeURIComponent(fnMatch[1].trim());
      } catch {
        return fnMatch[1].trim();
      }
    }
  }
  try {
    const pathname = new URL(rawUrl).pathname;
    const base = pathname.split('/').filter(Boolean).pop();
    if (base && /\.[a-z0-9]{2,5}$/i.test(base)) {
      return decodeURIComponent(base);
    }
  } catch {
    // Ignore invalid URL
  }
  return `video.${fallbackExt}`;
}

function heightToQualityTarget(height?: number): HlsQualityTarget {
  if (!height || height <= 0) return 720;
  if (height >= 1000) return 1080;
  if (height >= 680) return 720;
  if (height >= 420) return 480;
  return 240;
}

function parseContentRangeTotal(contentRange: string | null): number | undefined {
  if (!contentRange) return undefined;
  const match = /\/(\d+)$/.exec(contentRange.trim());
  if (!match) return undefined;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

async function inspectHlsTextForGrabber(
  sourceUrl: string,
  text: string,
  headers?: Record<string, string>,
  signal?: AbortSignal
): Promise<GrabbedStreamInspection> {
  if (!text.trimStart().startsWith('#EXTM3U')) {
    return { downloadable: false, kind: 'hls', reason: 'Not an HLS playlist', options: [] };
  }

  if (isMasterPlaylist(text)) {
    const separateAudio = hasSeparateAudioRenditions(text);
    const variants = parseMasterPlaylist(text, sourceUrl);
    if (variants.length === 0) {
      return { downloadable: false, kind: 'hls', reason: 'No playable variants', options: [] };
    }

    const sortedDesc = [...variants].sort(
      (a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth
    );
    const sampleVariant = sortedDesc[Math.floor(sortedDesc.length / 2)];
    const sampleMediaText = await withTimeout(
      fetchText(sampleVariant.url, headers, signal),
      'Playlist check',
      8_000
    );
    const parsedSample = parseMediaPlaylist(sampleMediaText, sampleVariant.url);

    if (parsedSample.encrypted) {
      return {
        downloadable: false,
        kind: 'hls',
        reason: `Encrypted (${parsedSample.encryptionMethod ?? 'DRM'})`,
        options: [],
      };
    }
    if (parsedSample.segments.length === 0) {
      return {
        downloadable: false,
        kind: 'hls',
        reason: 'Empty stream',
        options: [],
      };
    }

    const durationSec = parsedSample.segments.reduce((sum, s) => sum + s.duration, 0);
    const options: GrabbedStreamOption[] = sortedDesc.map((v, i) => {
      const estBytes =
        v.bandwidth > 0 && durationSec > 0
          ? Math.round((v.bandwidth / 8) * durationSec)
          : undefined;
      const resLabel = v.height ? `${v.height}p HLS` : `Stream #${i + 1} HLS`;
      return {
        label: estBytes ? `${resLabel} (~${formatBytes(estBytes)})` : resLabel,
        url: separateAudio ? sourceUrl : v.url,
        kind: 'hls',
        qualityTarget: heightToQualityTarget(v.height),
        estimatedBytes: estBytes,
        bandwidth: v.bandwidth,
      };
    });

    return {
      downloadable: true,
      kind: 'hls',
      durationSeconds: durationSec,
      estimatedBytes: options[0]?.estimatedBytes,
      resumable: true,
      suggestedFileName: deriveSuggestedFileName(sourceUrl, null, 'ts'),
      options,
    };
  }

  const parsed = parseMediaPlaylist(text, sourceUrl);
  if (parsed.encrypted) {
    return {
      downloadable: false,
      kind: 'hls',
      reason: `Encrypted (${parsed.encryptionMethod ?? 'DRM'})`,
      options: [],
    };
  }
  if (parsed.segments.length === 0) {
    return {
      downloadable: false,
      kind: 'hls',
      reason: 'Empty stream',
      options: [],
    };
  }

  const durationSec = parsed.segments.reduce((sum, s) => sum + s.duration, 0);
  return {
    downloadable: true,
    kind: 'hls',
    durationSeconds: durationSec,
    resumable: true,
    suggestedFileName: deriveSuggestedFileName(sourceUrl, null, 'ts'),
    options: [
      {
        label: `HLS Stream (${parsed.segments.length} clips)`,
        url: sourceUrl,
        kind: 'hls',
        qualityTarget: 720,
      },
    ],
  };
}

export async function inspectGrabbedStream(options: {
  streamUrl: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<GrabbedStreamInspection> {
  const { streamUrl, headers, signal } = options;
  const trimmed = streamUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return { downloadable: false, kind: 'mp4', reason: 'Invalid URL', options: [] };
  }

  try {
    const looksHls = /\.m3u8(\?|$|#)|format=m3u8/i.test(trimmed);
    if (looksHls) {
      const text = await withTimeout(fetchText(trimmed, headers, signal), 'Inspect HLS', 8_000);
      return await inspectHlsTextForGrabber(trimmed, text, headers, signal);
    }

    const t0 = Date.now();
    const res = await withTimeout(
      fetch(trimmed, {
        headers: { ...(headers ?? {}), Range: 'bytes=0-65535' },
        signal,
      }),
      'Inspect video',
      8_000
    );
    if (!res.ok) {
      return {
        downloadable: false,
        kind: 'mp4',
        reason: `HTTP ${res.status}`,
        options: [],
      };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('mpegurl')) {
      const text = await res.text();
      return await inspectHlsTextForGrabber(trimmed, text, headers, signal);
    }
    if (ct.includes('text/html') || ct.includes('application/json')) {
      return {
        downloadable: false,
        kind: 'mp4',
        reason: 'Not a direct video',
        options: [],
      };
    }

    const rangeTotal = parseContentRangeTotal(res.headers.get('content-range'));
    const rawLen = Number(res.headers.get('content-length') || 0);
    const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
    const contentDisposition = res.headers.get('content-disposition');
    const buf = await res.arrayBuffer();
    const dt = Math.max(0.05, (Date.now() - t0) / 1000);
    if (buf.byteLength < 512) {
      return { downloadable: false, kind: 'mp4', reason: 'Empty video response', options: [] };
    }

    const estBytes =
      rangeTotal ?? (Number.isFinite(rawLen) && rawLen > 65536 ? rawLen : undefined);
    const resumable = res.status === 206 || acceptRanges.includes('bytes');

    return {
      downloadable: true,
      kind: 'mp4',
      estimatedBytes: estBytes,
      speedBytesPerSec: buf.byteLength / dt,
      resumable,
      suggestedFileName: deriveSuggestedFileName(trimmed, contentDisposition, 'mp4'),
      options: [
        {
          label: estBytes ? `MP4 Video (${formatBytes(estBytes)})` : 'MP4 Video',
          url: trimmed,
          kind: 'mp4',
          qualityTarget: 720,
          estimatedBytes: estBytes,
        },
      ],
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      downloadable: false,
      kind: 'mp4',
      reason: err instanceof Error ? err.message : 'Inspection failed',
      options: [],
    };
  }
}

export async function downloadDirectMp4(options: {
  id: string;
  mp4Url: string;
  headers?: Record<string, string>;
  maxThreads?: number;
  maxBytesPerSec?: number;
  knownTotalBytes?: number;
  knownResumable?: boolean;
  preservePartialOnAbort?: boolean;
  resumeIfExists?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: HlsDownloadProgress) => void;
}): Promise<HlsDownloadResult> {
  const {
    id,
    mp4Url,
    headers,
    maxThreads,
    maxBytesPerSec,
    knownTotalBytes,
    knownResumable,
    preservePartialOnAbort = false,
    resumeIfExists = false,
    signal,
    onProgress,
  } = options;
  const trimmedUrl = mp4Url.trim();
  if (!/^https?:\/\//i.test(trimmedUrl)) {
    throw new Error('Invalid direct video URL.');
  }

  const workerThreads = Math.max(1, Math.min(16, maxThreads ?? SEGMENT_CONCURRENCY));
  const rateLimit = createByteRateLimiter(maxBytesPerSec);

  const rootDir = new Directory(Paths.document, DOWNLOAD_ROOT_NAME);
  rootDir.create({ intermediates: true, idempotent: true });
  const jobDir = new Directory(rootDir, sanitizeFolderName(id));
  if (!resumeIfExists && jobDir.exists) jobDir.delete();
  jobDir.create({ intermediates: true, idempotent: true });

  const outFile = new File(jobDir, 'video.mp4');
  const startAt = Date.now();
  let lastBytes = 0;
  let lastEmitAt = 0;

  try {
    let knownRangeTotal = 0;
    if (knownResumable === false) {
      knownRangeTotal = 0;
    } else if (knownTotalBytes && knownTotalBytes >= 512 * 1024 && knownResumable === true) {
      knownRangeTotal = knownTotalBytes;
    } else {
      try {
        const probeRes = await withTimeout(
          fetch(trimmedUrl, { headers: { ...(headers ?? {}), Range: 'bytes=0-0' }, signal }),
          'Range probe',
          8_000
        );
        if (
          probeRes.status === 401 ||
          probeRes.status === 403 ||
          probeRes.status === 404 ||
          probeRes.status === 410
        ) {
          throw new Error(`HTTP ${probeRes.status} on ${trimmedUrl}`);
        }
        if (probeRes.status === 206) {
          const cr = probeRes.headers.get('content-range');
          const m = cr ? /\/(\d+)$/.exec(cr.trim()) : null;
          const total = m ? Number(m[1]) : 0;
          if (total >= 512 * 1024) {
            knownRangeTotal = total;
          }
        }
      } catch (e) {
        if (signal?.aborted || isHardHttpStatusError(e)) throw e;
      }
    }

    const canUseMultiPart = knownRangeTotal >= 2 * 1024 * 1024 && workerThreads > 1;
    if (canUseMultiPart) {
      const baseSliceSize =
        knownRangeTotal >= 512 * 1024 * 1024
          ? 16 * 1024 * 1024
          : knownRangeTotal >= 128 * 1024 * 1024
            ? 8 * 1024 * 1024
            : 4 * 1024 * 1024;
      const sliceSize = Math.max(baseSliceSize, Math.ceil(knownRangeTotal / 256));

      const slices: { index: number; start: number; end: number; expected: number; file: File }[] = [];
      for (let start = 0, idx = 0; start < knownRangeTotal; start += sliceSize, idx += 1) {
        const end = Math.min(knownRangeTotal - 1, start + sliceSize - 1);
        slices.push({
          index: idx,
          start,
          end,
          expected: end - start + 1,
          file: new File(jobDir, `slice_${String(idx).padStart(5, '0')}.bin`),
        });
      }

      const pending = slices.filter(
        (s) => !(resumeIfExists && s.file.exists && Math.abs((s.file.size || 0) - s.expected) <= 16)
      );
      const cachedCompleted = slices.length - pending.length;
      const cachedBytes = slices.reduce(
        (sum, s) =>
          resumeIfExists && s.file.exists && Math.abs((s.file.size || 0) - s.expected) <= 16
            ? sum + (s.file.size || 0)
            : sum,
        0
      );

      let downloadedBytes = cachedBytes;

      if (isNativeBatchDownloaderAvailable() && pending.length > 0) {
        const batchId = `mp4_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const batchRes = await downloadBatchNative({
          batchId,
          items: pending.map((s) => ({
            url: trimmedUrl,
            destPath: s.file.uri,
            rangeHeader: `bytes=${s.start}-${s.end}`,
            expectedBytes: s.expected,
          })),
          headers,
          threads: workerThreads,
          maxBytesPerSec,
          resumeIfExists,
          signal,
          onProgress: (ev) => {
            const aggBytes = cachedBytes + ev.downloadedBytes;
            const completed = Math.min(slices.length, cachedCompleted + ev.completedCount);
            const elapsed = Math.max(0.25, (Date.now() - startAt) / 1000);
            const speed =
              ev.speedBytesPerSec > 0 ? ev.speedBytesPerSec : ev.sessionBytes / elapsed;
            const remSec =
              speed > 0 && knownRangeTotal > aggBytes
                ? (knownRangeTotal - aggBytes) / speed
                : undefined;
            downloadedBytes = aggBytes;
            onProgress?.({
              phase: 'downloading',
              completedSegments: completed,
              totalSegments: slices.length,
              downloadedBytes: aggBytes,
              totalBytes: knownRangeTotal,
              percent: Math.min(92, Math.round((aggBytes / knownRangeTotal) * 92)),
              elapsedSeconds: elapsed,
              estimatedRemainingSeconds: remSec,
              speedBytesPerSec: speed,
              activeConnections: ev.activeWorkers || workerThreads,
              message: `Parts ${completed}/${slices.length}`,
            });
          },
        });
        downloadedBytes = cachedBytes + batchRes.downloadedBytes;
      } else {
        let completed = cachedCompleted;
        let cursor = 0;

        const worker = async () => {
          while (cursor < pending.length) {
            throwIfAborted(signal);
            const slice = pending[cursor++];
            const res = await downloadSegmentWithRetry(trimmedUrl, slice.file, slice.index, headers, signal, {
              rangeHeader: `bytes=${slice.start}-${slice.end}`,
              expectedBytes: slice.expected,
            });
            await rateLimit(res.bytes, signal);
            completed += 1;
            downloadedBytes += res.bytes;
            const elapsed = Math.max(0.25, (Date.now() - startAt) / 1000);
            const speed = (downloadedBytes - cachedBytes) / elapsed;
            onProgress?.({
              phase: 'downloading',
              completedSegments: completed,
              totalSegments: slices.length,
              downloadedBytes,
              totalBytes: knownRangeTotal,
              percent: Math.min(92, Math.round((downloadedBytes / knownRangeTotal) * 92)),
              elapsedSeconds: elapsed,
              estimatedRemainingSeconds:
                speed > 0 && knownRangeTotal > downloadedBytes
                  ? (knownRangeTotal - downloadedBytes) / speed
                  : undefined,
              speedBytesPerSec: speed,
              activeConnections: workerThreads,
              message: `Parts ${completed}/${slices.length}`,
            });
          }
        };

        if (pending.length > 0) {
          await Promise.all(
            Array.from({ length: Math.min(workerThreads, pending.length) }, () => worker())
          );
        }
      }

      onProgress?.({
        phase: 'compiling',
        completedSegments: slices.length,
        totalSegments: slices.length,
        downloadedBytes,
        totalBytes: knownRangeTotal,
        percent: 94,
        elapsedSeconds: Math.max(0.1, (Date.now() - startAt) / 1000),
        speedBytesPerSec: downloadedBytes / Math.max(0.1, (Date.now() - startAt) / 1000),
        message: 'Merging MP4 parts...',
      });

      const mergedBytes = await mergeFilesSequentially(
        slices.map((s) => s.file),
        outFile,
        signal
      );
      for (const s of slices) {
        try {
          if (s.file.exists) s.file.delete();
        } catch {
          // ignore
        }
      }
      const totalElapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
      return {
        localUri: outFile.uri,
        localDirUri: jobDir.uri,
        localFormat: 'mp4',
        bytesSize: mergedBytes || downloadedBytes,
        totalSegments: slices.length,
        durationSeconds: 0,
        elapsedSeconds: totalElapsed,
        avgBytesPerSec: (mergedBytes || downloadedBytes) / totalElapsed,
      };
    }

    if (isNativeBatchDownloaderAvailable()) {
      const targetTotal = knownTotalBytes && knownTotalBytes > 0 ? knownTotalBytes : undefined;
      const batchId = `mp4s_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batchRes = await downloadBatchNative({
        batchId,
        items: [{ url: trimmedUrl, destPath: outFile.uri }],
        headers,
        threads: 1,
        maxBytesPerSec,
        resumeIfExists: false,
        signal,
        onProgress: (ev) => {
          const elapsed = Math.max(0.25, (Date.now() - startAt) / 1000);
          const speed = ev.speedBytesPerSec > 0 ? ev.speedBytesPerSec : ev.downloadedBytes / elapsed;
          const remSec =
            targetTotal && speed > 0 && targetTotal > ev.downloadedBytes
              ? (targetTotal - ev.downloadedBytes) / speed
              : undefined;
          onProgress?.({
            phase: 'downloading',
            completedSegments: ev.completedCount,
            totalSegments: 1,
            downloadedBytes: ev.downloadedBytes,
            totalBytes: targetTotal,
            percent: targetTotal
              ? Math.min(99, Math.round((ev.downloadedBytes / targetTotal) * 99))
              : 50,
            elapsedSeconds: elapsed,
            estimatedRemainingSeconds: remSec,
            speedBytesPerSec: speed,
            activeConnections: 1,
            message: `Downloaded ${formatBytes(ev.downloadedBytes)}`,
          });
        },
      });
      const finalBytes = outFile.size || batchRes.downloadedBytes;
      const totalElapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
      return {
        localUri: outFile.uri,
        localDirUri: jobDir.uri,
        localFormat: 'mp4',
        bytesSize: finalBytes,
        totalSegments: 1,
        durationSeconds: 0,
        elapsedSeconds: totalElapsed,
        avgBytesPerSec: finalBytes / totalElapsed,
      };
    }

    const task = File.createDownloadTask(trimmedUrl, outFile, {
      ...(headers ? { headers } : {}),
      signal,
      onProgress: (data) => {
        lastBytes = data.bytesWritten;
        const now = Date.now();
        if (now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
        lastEmitAt = now;
        const elapsed = Math.max(0.25, (now - startAt) / 1000);
        onProgress?.({
          phase: 'downloading',
          completedSegments: 0,
          totalSegments: 1,
          downloadedBytes: data.bytesWritten,
          totalBytes: data.totalBytes > 0 ? data.totalBytes : undefined,
          percent:
            data.totalBytes > 0
              ? Math.min(99, Math.round((data.bytesWritten / data.totalBytes) * 99))
              : 50,
          elapsedSeconds: elapsed,
          speedBytesPerSec: data.bytesWritten / elapsed,
          activeConnections: 1,
          message: `Downloaded ${formatBytes(data.bytesWritten)}`,
        });
      },
    });

    let resultFile: File | null = null;
    try {
      resultFile = await task.downloadAsync();
    } finally {
      try {
        task.release();
      } catch {
        // ignore
      }
    }

    const finalBytes = resultFile?.size || outFile.size || lastBytes;
    const totalElapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
    return {
      localUri: outFile.uri,
      localDirUri: jobDir.uri,
      localFormat: 'mp4',
      bytesSize: finalBytes,
      totalSegments: 1,
      durationSeconds: 0,
      elapsedSeconds: totalElapsed,
      avgBytesPerSec: finalBytes / totalElapsed,
    };
  } catch (err) {
    if (!preservePartialOnAbort) deleteOfflineDirectory(jobDir.uri);
    throw err;
  }
}

export function getSourceFilesForExport(
  localUri: string,
  localDirUri?: string,
  localFormat: HlsOutputMode = 'm3u8'
): { files: File[]; ext: 'mp4' | 'ts'; mimeType: string } | null {
  try {
    if (!localUri) return null;
    if (localFormat === 'mp4' || localFormat === 'ts') {
      const f = new File(localUri);
      if (!f.exists) return null;
      return {
        files: [f],
        ext: localFormat,
        mimeType: localFormat === 'mp4' ? 'video/mp4' : 'video/mp2t',
      };
    }
    const m3u8File = new File(localUri);
    if (!m3u8File.exists) return null;
    const baseDir = localDirUri ? new Directory(localDirUri) : m3u8File.parentDirectory;
    const lines = m3u8File.textSync().split(/\r?\n/);
    const files: File[] = [];
    let hasFmp4 = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#EXT-X-MAP:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-MAP:'.length));
        if (attrs.URI) {
          const initFile = new File(baseDir, attrs.URI);
          if (initFile.exists) {
            files.push(initFile);
            hasFmp4 = true;
          }
        }
      } else if (!line.startsWith('#')) {
        const segFile = new File(baseDir, line);
        if (!segFile.exists) return null;
        if (/\.(m4s|mp4)$/i.test(line)) hasFmp4 = true;
        files.push(segFile);
      }
    }

    if (files.length === 0) return null;
    const ext = hasFmp4 ? 'mp4' : 'ts';
    return {
      files,
      ext,
      mimeType: ext === 'mp4' ? 'video/mp4' : 'video/mp2t',
    };
  } catch {
    return null;
  }
}
