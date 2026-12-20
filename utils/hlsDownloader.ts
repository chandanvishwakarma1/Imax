import { Directory, File, FileMode, Paths } from 'expo-file-system';

export type HlsQualityTarget = 240 | 480 | 720 | 1080;
export type HlsOutputMode = 'm3u8' | 'ts' | 'mp4';

export interface StreamSpeedProbeResult {
  downloadable: boolean;
  kind?: 'hls' | 'mp4';
  resolvedUrl?: string;
  speedBytesPerSec: number;
  variantHeight?: number;
  reason?: string;
}

export interface HlsVariant {
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  codecs?: string;
  audioGroup?: string;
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
const SEGMENT_CONCURRENCY = 8;
const SEGMENT_RETRIES = 3;
const STALL_TIMEOUT_MS = 35_000;
const REQUEST_TIMEOUT_MS = 60_000;
const PROGRESS_THROTTLE_MS = 250;
const MERGE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB streaming copy to cut async bridge calls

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

/**
 * Pure RFC-3986 relative URL resolver.
 * React Native's built-in `URL(relative, base)` polyfill does NOT strip the
 * trailing filename from `base`, turning `x36xhzz.m3u8` + `url_2/a.m3u8` into
 * `.../x36xhzz.m3u8/url_2/a.m3u8`.
 */
export function resolveHlsUrl(relativeOrAbsolute: string, baseUrl: string): string {
  const rel = relativeOrAbsolute.trim();
  if (/^https?:\/\//i.test(rel)) return rel;

  const baseMatch = /^(https?:)\/\/([^/?#]+)(\/[^?#]*)?/i.exec(baseUrl.trim());
  if (!baseMatch) {
    return rel;
  }

  const protocol = baseMatch[1];
  const authority = baseMatch[2];
  const basePath = baseMatch[3] ?? '/';

  if (rel.startsWith('//')) {
    return `${protocol}${rel}`;
  }

  const normalizePath = (rawPath: string): string => {
    const queryIdx = rawPath.search(/[?#]/);
    const pathOnly = queryIdx >= 0 ? rawPath.slice(0, queryIdx) : rawPath;
    const suffix = queryIdx >= 0 ? rawPath.slice(queryIdx) : '';
    const stack: string[] = [];
    for (const part of pathOnly.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        stack.pop();
      } else {
        stack.push(part);
      }
    }
    const trailingSlash = pathOnly.endsWith('/') && stack.length > 0 ? '/' : '';
    return `/${stack.join('/')}${trailingSlash}${suffix}`;
  };

  if (rel.startsWith('/')) {
    return `${protocol}//${authority}${normalizePath(rel)}`;
  }

  const lastSlash = basePath.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? basePath.slice(0, lastSlash + 1) : '/';
  return `${protocol}//${authority}${normalizePath(`${baseDir}${rel}`)}`;
}

export function isMasterPlaylist(text: string): boolean {
  return text.includes('#EXT-X-STREAM-INF');
}

export function hasSeparateAudioRenditions(text: string): boolean {
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('#EXT-X-MEDIA:')) continue;
    const attrs = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
    if (attrs.TYPE?.toUpperCase() === 'AUDIO' && attrs.URI) {
      return true;
    }
  }
  return false;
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
      if (!candidate) continue;
      if (candidate.startsWith('#')) continue;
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
  if (candidatesAtOrBelow.length > 0) {
    return candidatesAtOrBelow[candidatesAtOrBelow.length - 1];
  }
  return sortedAsc[0];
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
  initFilename?: string
): string {
  const out: string[] = [
    '#EXTM3U',
    `#EXT-X-VERSION:${Math.max(playlist.version, initFilename ? 7 : 3)}`,
    `#EXT-X-TARGETDURATION:${Math.ceil(playlist.targetDuration)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
  ];

  if (initFilename) {
    out.push(`#EXT-X-MAP:URI="${initFilename}"`);
  }

  for (let i = 0; i < playlist.segments.length; i++) {
    const duration = playlist.segments[i].duration.toFixed(3);
    out.push(`#EXTINF:${duration},`);
    out.push(segmentFilenames[i]);
  }

  out.push('#EXT-X-ENDLIST');
  return `${out.join('\n')}\n`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '--';
  const kb = bytesPerSec / 1024;
  if (kb >= 1024) {
    return `${(kb / 1024).toFixed(2)} MB/s`;
  }
  if (kb >= 1) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB/s`;
  }
  return `${Math.round(bytesPerSec)} B/s`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.0s';
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (secs === 60) {
    return `${mins + 1}m 0s`;
  }
  return `${mins}m ${secs}s`;
}

export function formatRemainingTime(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return 'Estimating time...';
  }
  if (seconds < 1) {
    return '~1s left';
  }
  if (seconds < 60) {
    return `~${Math.ceil(seconds)}s left`;
  }
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    if (secs === 60) {
      return `~${mins + 1}m left`;
    }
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
    if (downloadedBytes > 0) {
      return `${formatBytes(downloadedBytes)} / ${prefix}${formatBytes(totalBytes)}`;
    }
    return `${prefix}${formatBytes(totalBytes)}`;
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
    // Ignore malformed URLs and fall back cleanly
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
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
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
        rejectFn(
          new Error(
            `${label} stalled (no data for ${Math.round(STALL_TIMEOUT_MS / 1000)}s).`
          )
        );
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

        const opts = {
          ...(reqHeaders ? { headers: reqHeaders } : {}),
          onProgress: (data: { bytesWritten: number; totalBytes: number }) => {
            if (settled) return;
            if (data.bytesWritten > reportedBytes) {
              reportedBytes = data.bytesWritten;
              resetStallTimer(finishReject, `Segment ${index} download`);
            }
          },
          signal: perAttemptAbort.signal,
        };

        if (partFile.exists) {
          try {
            partFile.delete();
          } catch {
            // Ignore cleanup before retry
          }
        }

        const task = File.createDownloadTask(url, partFile, opts);
        task
          .downloadAsync()
          .then(
            (result) => {
              const finalSize = result?.size || partFile.size || reportedBytes;
              if (
                extra?.expectedBytes &&
                Math.abs(finalSize - extra.expectedBytes) > 1024
              ) {
                finishReject(
                  new Error(`Range size mismatch (${finalSize} vs ${extra.expectedBytes})`)
                );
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
              // Ignore already released native handle
            }
          });
      });

      if (destination.exists) {
        try {
          destination.delete();
        } catch {
          // Overwrite handled by moveSync
        }
      }
      partFile.moveSync(destination, { overwrite: true });
      return { bytes: size, via: 'task' };
    } catch (nativeErr) {
      if (stallTimer) clearTimeout(stallTimer);
      try {
        if (partFile.exists) partFile.delete();
      } catch {
        // Ignore temp cleanup
      }
      throwIfAborted(signal);
      console.warn(
        `[HLS] seg ${index} task attempt ${attempt} failed:`,
        nativeErr instanceof Error ? nativeErr.message : String(nativeErr)
      );

      // Fallback: fetch directly into Uint8Array and write atomically to disk
      try {
        const res = await withTimeout(
          fetch(url, reqHeaders ? { headers: reqHeaders, signal } : { signal }),
          `Segment ${index} fetch fallback`,
          REQUEST_TIMEOUT_MS
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} on ${url}`);
        }
        if (extra?.rangeHeader && res.status !== 206) {
          throw new Error(`Server returned HTTP ${res.status} instead of 206 Partial Content`);
        }
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (destination.exists) destination.delete();
        destination.create({ overwrite: true });
        await destination.write(bytes);
        return { bytes: bytes.byteLength, via: 'fetch' };
      } catch (fallbackErr) {
        throwIfAborted(signal);
        lastError = fallbackErr ?? nativeErr;
        console.warn(
          `[HLS] seg ${index} fetch attempt ${attempt} failed:`,
          fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
        );
        if (attempt < SEGMENT_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      signal?.removeEventListener('abort', forwardAbort);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed downloading segment: ${url}`);
}

/**
 * Simple cooperative byte-rate limiter shared by concurrent worker loops.
 */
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

/**
 * Streams multiple local files sequentially into one target file in 4 MB chunks.
 */
async function mergeFilesSequentially(
  inputFiles: File[],
  outputFile: File,
  signal?: AbortSignal,
  onChunkMerged?: (mergedCount: number) => void
): Promise<number> {
  if (outputFile.exists) {
    outputFile.delete();
  }
  outputFile.create({ overwrite: true });

  const outHandle = outputFile.open(FileMode.Append);
  let lastEmitAt = 0;

  try {
    for (let i = 0; i < inputFiles.length; i++) {
      throwIfAborted(signal);
      const partFile = inputFiles[i];
      const inHandle = partFile.open(FileMode.ReadOnly);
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
      const isLast = i === inputFiles.length - 1;
      if (isLast || now - lastEmitAt >= PROGRESS_THROTTLE_MS) {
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
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Downloads a non-DRM VOD HLS `.m3u8` stream straight to disk and compiles it
 * either as a local relative `offline.m3u8` manifest (fast + seeking + fMP4 safe)
 * or a single concatenated MPEG-TS `compiled.ts` file (chunked on-device merge).
 */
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

  if (!manifestText.trimStart().startsWith('#EXTM3U')) {
    throw new Error('URL did not return a valid #EXTM3U HLS playlist.');
  }

  if (isMasterPlaylist(manifestText)) {
    if (hasSeparateAudioRenditions(manifestText)) {
      throw new Error(
        'This stream splits video and audio into separate HLS tracks. Use a muxed .m3u8 stream for this prototype.'
      );
    }
    const variants = parseMasterPlaylist(manifestText, trimmedUrl);
    const chosen = pickVariantForQuality(variants, quality);
    mediaUrl = chosen.url;
    resolvedVariantHeight = chosen.height;
    chosenBandwidthBitsPerSec = chosen.bandwidth || 0;

    onProgress?.({
      phase: 'manifest',
      completedSegments: 0,
      totalSegments: 0,
      downloadedBytes: 0,
      percent: 5,
      elapsedSeconds: elapsedFromStart(),
      speedBytesPerSec: 0,
      message: `Selected ${chosen.height ? `${chosen.height}p` : 'stream'} variant...`,
    });
    console.log('[HLS] Fetching media playlist:', mediaUrl);

    manifestText = await fetchText(mediaUrl, headers, signal);
  }

  const parsed = parseMediaPlaylist(manifestText, mediaUrl);
  console.log('[HLS] Parsed segments:', parsed.segments.length, 'first:', parsed.segments[0]?.url);

  if (parsed.encrypted) {
    throw new Error(
      `This HLS stream is encrypted (${parsed.encryptionMethod ?? 'DRM'}) and cannot be downloaded or compiled offline.`
    );
  }

  if (!parsed.isVod) {
    throw new Error('Live HLS streams without #EXT-X-ENDLIST cannot be downloaded offline.');
  }

  if (parsed.segments.length === 0) {
    throw new Error('No media segments found in this HLS playlist.');
  }

  const canMergeTs =
    !parsed.initMapUrl &&
    parsed.segments.every(
      (s) => getExtensionFromUrl(s.url, '.ts') === '.ts'
    );
  const finalMode: HlsOutputMode =
    outputMode === 'ts' && canMergeTs ? 'ts' : 'm3u8';

  const rootDir = new Directory(Paths.document, DOWNLOAD_ROOT_NAME);
  rootDir.create({ intermediates: true, idempotent: true });

  const jobDir = new Directory(rootDir, sanitizeFolderName(id));
  if (!resumeIfExists && jobDir.exists) {
    jobDir.delete();
  }
  jobDir.create({ intermediates: true, idempotent: true });

  try {
    let totalBytes = 0;
    let initFilename: string | undefined;

    if (parsed.initMapUrl) {
      initFilename = 'init.mp4';
      const initFile = new File(jobDir, initFilename);
      if (resumeIfExists && initFile.exists && initFile.size > 0) {
        totalBytes += initFile.size;
      } else {
        const initRes = await downloadSegmentWithRetry(
          parsed.initMapUrl,
          initFile,
          -1,
          headers,
          signal
        );
        totalBytes += initRes.bytes;
      }
    }

    const totalSegments = parsed.segments.length;
    const segmentFilenames: string[] = [];
    const segmentFiles: File[] = [];
    const pendingIndices: number[] = [];
    let completed = 0;

    for (let i = 0; i < totalSegments; i++) {
      const ext = getExtensionFromUrl(parsed.segments[i].url, '.ts');
      const name = `seg_${String(i).padStart(5, '0')}${ext}`;
      const segFile = new File(jobDir, name);
      segmentFilenames.push(name);
      segmentFiles.push(segFile);
      if (resumeIfExists && segFile.exists && segFile.size > 0) {
        completed += 1;
        totalBytes += segFile.size;
      } else {
        pendingIndices.push(i);
      }
    }

    const totalDurationSec = parsed.segments.reduce((sum, s) => sum + s.duration, 0);
    const bandwidthEstimateBytes =
      chosenBandwidthBitsPerSec > 0 && totalDurationSec > 0
        ? Math.round((chosenBandwidthBitsPerSec / 8) * totalDurationSec)
        : 0;

    let queueCursor = 0;
    let downloadedThisSessionBytes = 0;
    let taskCount = 0;
    let fetchCount = 0;
    let lastEmitAt = 0;
    const downloadStartAt = Date.now();
    let windowStartAt = downloadStartAt;
    let windowBytes = 0;
    let smoothedSpeedBps = 0;

    const emitDownloadingProgress = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
      lastEmitAt = now;
      const pct = Math.min(90, 6 + Math.round((completed / totalSegments) * 84));
      const dlSec = Math.max(0.25, (now - downloadStartAt) / 1000);
      const overallAvgBps =
        downloadedThisSessionBytes > 0 ? downloadedThisSessionBytes / dlSec : 0;
      const speedBps = smoothedSpeedBps > 0 ? smoothedSpeedBps : overallAvgBps;

      const estimatedTotalBytes =
        completed >= 2
          ? Math.max(totalBytes, Math.round((totalBytes / completed) * totalSegments))
          : bandwidthEstimateBytes > 0
            ? bandwidthEstimateBytes
            : undefined;

      const etaBps =
        smoothedSpeedBps > 0 && overallAvgBps > 0
          ? smoothedSpeedBps * 0.55 + overallAvgBps * 0.45
          : speedBps;
      let estimatedRemainingSeconds: number | undefined;
      if (completed === totalSegments) {
        estimatedRemainingSeconds = 0;
      } else if (completed >= 2) {
        if (estimatedTotalBytes && etaBps > 0) {
          estimatedRemainingSeconds = Math.max(0, (estimatedTotalBytes - totalBytes) / etaBps);
        } else {
          const remainingCount = totalSegments - completed;
          const completedSessionCount = Math.max(1, pendingIndices.length > 0 ? completed : 1);
          estimatedRemainingSeconds = Math.max(0, (remainingCount * dlSec) / completedSessionCount);
        }
      }

      onProgress?.({
        phase: 'downloading',
        completedSegments: completed,
        totalSegments,
        downloadedBytes: totalBytes,
        totalBytes: estimatedTotalBytes,
        isTotalEstimated: completed < totalSegments,
        percent: pct,
        elapsedSeconds: elapsedFromStart(),
        estimatedRemainingSeconds,
        speedBytesPerSec: speedBps,
        activeConnections: Math.min(workerThreads, Math.max(1, pendingIndices.length)),
        message: `Downloading ${completed}/${totalSegments} clips (${formatDownloadSizeLabel(
          totalBytes,
          estimatedTotalBytes,
          completed < totalSegments
        )})`,
      });
    };

    emitDownloadingProgress(true);

    const worker = async () => {
      while (queueCursor < pendingIndices.length) {
        throwIfAborted(signal);
        const currentIndex = pendingIndices[queueCursor];
        queueCursor += 1;

        const segRes = await downloadSegmentWithRetry(
          parsed.segments[currentIndex].url,
          segmentFiles[currentIndex],
          currentIndex,
          headers,
          signal
        );

        await rateLimit(segRes.bytes, signal);

        completed += 1;
        totalBytes += segRes.bytes;
        downloadedThisSessionBytes += segRes.bytes;
        windowBytes += segRes.bytes;

        const now = Date.now();
        const winSec = (now - windowStartAt) / 1000;
        if (winSec >= 1.2 || completed === totalSegments) {
          const instant = windowBytes / Math.max(0.15, winSec);
          smoothedSpeedBps =
            smoothedSpeedBps > 0
              ? instant * 0.65 + smoothedSpeedBps * 0.35
              : instant;
          if (winSec >= 2.2) {
            windowStartAt = now;
            windowBytes = 0;
          }
        }

        if (segRes.via === 'task') {
          taskCount += 1;
        } else {
          fetchCount += 1;
        }
        emitDownloadingProgress(completed === totalSegments);
      }
    };

    if (pendingIndices.length > 0) {
      const workers = Array.from(
        { length: Math.min(workerThreads, pendingIndices.length) },
        () => worker()
      );
      await Promise.all(workers);
    }

    const downloadElapsedSec = Math.max(0.1, (Date.now() - downloadStartAt) / 1000);
    const avgBytesPerSec = totalBytes / downloadElapsedSec;
    console.log(
      `[HLS] Done ${totalSegments} segs (${formatBytes(totalBytes)}) in ${downloadElapsedSec.toFixed(1)}s (${formatSpeed(avgBytesPerSec)}) via task=${taskCount}, fetch=${fetchCount}`
    );

    throwIfAborted(signal);

    const durationSeconds = parsed.segments.reduce((sum, s) => sum + s.duration, 0);

    if (finalMode === 'ts') {
      onProgress?.({
        phase: 'compiling',
        completedSegments: totalSegments,
        totalSegments,
        downloadedBytes: totalBytes,
        percent: 91,
        elapsedSeconds: elapsedFromStart(),
        speedBytesPerSec: avgBytesPerSec,
        message: 'Compiling segments into single .ts file...',
      });

      const compiledFile = new File(jobDir, 'compiled.ts');
      const mergedBytes = await mergeFilesSequentially(
        segmentFiles,
        compiledFile,
        signal,
        (mergedCount) => {
          const pct = Math.min(99, 91 + Math.round((mergedCount / totalSegments) * 8));
          onProgress?.({
            phase: 'compiling',
            completedSegments: mergedCount,
            totalSegments,
            downloadedBytes: totalBytes,
            percent: pct,
            elapsedSeconds: elapsedFromStart(),
            speedBytesPerSec: avgBytesPerSec,
            message: `Compiling ${mergedCount}/${totalSegments} segments on device...`,
          });
        }
      );

      for (const segFile of segmentFiles) {
        try {
          if (segFile.exists) segFile.delete();
        } catch {
          // Ignore individual cleanup failures
        }
      }

      const totalElapsedSec = elapsedFromStart();
      onProgress?.({
        phase: 'done',
        completedSegments: totalSegments,
        totalSegments,
        downloadedBytes: mergedBytes || totalBytes,
        percent: 100,
        elapsedSeconds: totalElapsedSec,
        speedBytesPerSec: avgBytesPerSec,
        message: `Compiled single .ts (${formatBytes(mergedBytes || totalBytes)}) in ${formatDuration(totalElapsedSec)}`,
      });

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

    onProgress?.({
      phase: 'compiling',
      completedSegments: totalSegments,
      totalSegments,
      downloadedBytes: totalBytes,
      totalBytes,
      isTotalEstimated: false,
      percent: 96,
      elapsedSeconds: elapsedFromStart(),
      estimatedRemainingSeconds: 1,
      speedBytesPerSec: avgBytesPerSec,
      message: 'Writing offline HLS manifest...',
    });

    const manifestFile = new File(jobDir, 'offline.m3u8');
    manifestFile.create({ overwrite: true });
    const localM3u8 = buildLocalM3u8(parsed, segmentFilenames, initFilename);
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
      message:
        outputMode === 'ts' && !canMergeTs
          ? `Saved as local HLS (${formatBytes(finalBytes)}) in ${formatDuration(totalElapsedSec)}`
          : `Saved offline HLS (${formatBytes(finalBytes)}) in ${formatDuration(totalElapsedSec)}`,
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
    if (!preservePartialOnAbort) {
      deleteOfflineDirectory(jobDir.uri);
    }
    throw err;
  }
}

/**
 * Probes whether a candidate `.m3u8` or `.mp4` stream URL is downloadable
 * (unencrypted, accessible VOD) and measures real throughput in bytes/sec
 * from its opening segment or initial byte range.
 */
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
    const looksHls = /\.m3u8(\?|$|#)/i.test(trimmedUrl);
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
        };
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('mpegurl') || trimmedUrl.toLowerCase().includes('m3u8')) {
        const text = await res.text();
        if (!text.trimStart().startsWith('#EXTM3U')) {
          return { downloadable: false, speedBytesPerSec: 0, reason: 'Invalid playlist' };
        }
        return await probeHlsManifestSpeed(trimmedUrl, text, quality, headers, signal);
      }
      if (ct.includes('text/html') || ct.includes('application/json')) {
        return { downloadable: false, speedBytesPerSec: 0, reason: 'Not a direct video' };
      }
      const buf = await res.arrayBuffer();
      const dt = Math.max(0.05, (Date.now() - t0) / 1000);
      if (buf.byteLength < 1024) {
        return { downloadable: false, speedBytesPerSec: 0, reason: 'Empty stream' };
      }
      return {
        downloadable: true,
        kind: 'mp4',
        resolvedUrl: trimmedUrl,
        speedBytesPerSec: buf.byteLength / dt,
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
    return await probeHlsManifestSpeed(
      trimmedUrl,
      manifestText,
      quality,
      headers,
      signal
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      downloadable: false,
      speedBytesPerSec: 0,
      reason: err instanceof Error ? err.message : 'Probe failed',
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
    if (hasSeparateAudioRenditions(manifestText)) {
      return {
        downloadable: false,
        speedBytesPerSec: 0,
        reason: 'Separate audio track',
      };
    }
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
  if (!parsed.isVod || parsed.segments.length === 0) {
    return {
      downloadable: false,
      speedBytesPerSec: 0,
      reason: 'Not a VOD playlist',
    };
  }

  const segUrl = parsed.segments[0].url;
  const tempProbeFile = new File(Paths.cache, `probe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.bin`);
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
  } finally {
    try {
      if (tempProbeFile.exists) tempProbeFile.delete();
    } catch {
      // Best-effort temp cleanup
    }
  }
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
    if (hasSeparateAudioRenditions(text)) {
      return {
        downloadable: false,
        kind: 'hls',
        reason: 'Separate audio track',
        options: [],
      };
    }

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
    if (!parsedSample.isVod || parsedSample.segments.length === 0) {
      return {
        downloadable: false,
        kind: 'hls',
        reason: 'Live or empty stream',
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
        url: v.url,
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
  if (!parsed.isVod || parsed.segments.length === 0) {
    return {
      downloadable: false,
      kind: 'hls',
      reason: 'Live or empty stream',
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

/**
 * Inspects a grabbed stream URL (1DM-style): validates accessibility & non-DRM status,
 * reads exact MP4 Content-Range size or expands HLS master variants into selectable qualities.
 */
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

/**
 * Downloads a direct non-DRM MP4/video file straight to disk.
 * When the server supports HTTP Range (`206 Partial Content`), splits into
 * multi-part slices across parallel threads (default 8) with Pause/Resume support;
 * falls back cleanly to single-stream `File.createDownloadTask` otherwise.
 */
export async function downloadDirectMp4(options: {
  id: string;
  mp4Url: string;
  headers?: Record<string, string>;
  maxThreads?: number;
  maxBytesPerSec?: number;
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
  if (!resumeIfExists && jobDir.exists) {
    jobDir.delete();
  }
  jobDir.create({ intermediates: true, idempotent: true });

  const outFile = new File(jobDir, 'video.mp4');
  const metaFile = new File(jobDir, 'mp4_resume.json');
  const startAt = Date.now();
  let lastEmitAt = 0;
  let lastBytes = 0;
  let winStartAt = startAt;
  let winBytes = 0;
  let smoothedSpeedBps = 0;

  try {
    onProgress?.({
      phase: 'manifest',
      completedSegments: 0,
      totalSegments: 1,
      downloadedBytes: 0,
      percent: 3,
      elapsedSeconds: 0,
      speedBytesPerSec: 0,
      activeConnections: 1,
      message: 'Checking multi-part Range support...',
    });

    let knownRangeTotal = 0;
    let sliceSize = 4 * 1024 * 1024;
    if (resumeIfExists && metaFile.exists) {
      try {
        const parsedMeta = JSON.parse(metaFile.textSync()) as {
          totalBytes?: number;
          sliceSize?: number;
        };
        if (parsedMeta.totalBytes && parsedMeta.totalBytes > 512 * 1024) {
          knownRangeTotal = parsedMeta.totalBytes;
          if (parsedMeta.sliceSize && parsedMeta.sliceSize > 256 * 1024) {
            sliceSize = parsedMeta.sliceSize;
          }
        }
      } catch {
        // Ignore stale resume metadata and re-probe
      }
    }

    if (!knownRangeTotal) {
      try {
        const probeRes = await withTimeout(
          fetch(trimmedUrl, {
            headers: { ...(headers ?? {}), Range: 'bytes=0-0' },
            signal,
          }),
          'Range probe',
          8_000
        );
        if (probeRes.status === 206) {
          const total = parseContentRangeTotal(probeRes.headers.get('content-range'));
          if (total && total >= 512 * 1024) {
            knownRangeTotal = total;
            sliceSize = Math.max(4 * 1024 * 1024, Math.ceil(total / 256));
          }
        }
        try {
          await probeRes.arrayBuffer();
        } catch {
          // Ignore unused probe body
        }
      } catch (probeErr) {
        if (signal?.aborted) throw probeErr;
      }
    }

    if (knownRangeTotal >= 512 * 1024 && workerThreads >= 1) {
      if (!metaFile.exists) {
        metaFile.create({ overwrite: true });
        await metaFile.write(
          JSON.stringify({ totalBytes: knownRangeTotal, sliceSize })
        );
      }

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

      const pendingSlices: typeof slices = [];
      let totalDownloadedBytes = 0;
      let completedSlices = 0;

      for (const s of slices) {
        if (resumeIfExists && s.file.exists && Math.abs((s.file.size || 0) - s.expected) <= 16) {
          completedSlices += 1;
          totalDownloadedBytes += s.file.size || s.expected;
        } else {
          pendingSlices.push(s);
        }
      }

      let cursor = 0;
      let sessionBytes = 0;
      const dlStartAt = Date.now();
      winStartAt = dlStartAt;
      winBytes = 0;

      const emitMultiPartProgress = (force = false) => {
        const now = Date.now();
        if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
        lastEmitAt = now;
        const pct = Math.min(
          92,
          Math.max(4, Math.round((totalDownloadedBytes / knownRangeTotal) * 92))
        );
        const dlSec = Math.max(0.25, (now - dlStartAt) / 1000);
        const avgOverall = sessionBytes > 0 ? sessionBytes / dlSec : 0;
        const speed = smoothedSpeedBps > 0 ? smoothedSpeedBps : avgOverall;
        const etaSpeed =
          smoothedSpeedBps > 0 && avgOverall > 0
            ? smoothedSpeedBps * 0.55 + avgOverall * 0.45
            : speed;
        const remainingSec =
          etaSpeed > 0
            ? Math.max(0, (knownRangeTotal - totalDownloadedBytes) / etaSpeed)
            : undefined;

        onProgress?.({
          phase: 'downloading',
          completedSegments: completedSlices,
          totalSegments: slices.length,
          downloadedBytes: totalDownloadedBytes,
          totalBytes: knownRangeTotal,
          isTotalEstimated: false,
          percent: pct,
          elapsedSeconds: (now - startAt) / 1000,
          estimatedRemainingSeconds: remainingSec,
          speedBytesPerSec: speed,
          activeConnections: Math.min(workerThreads, Math.max(1, pendingSlices.length)),
          message: `Parts ${completedSlices}/${slices.length} (${formatBytes(totalDownloadedBytes)} / ${formatBytes(knownRangeTotal)})`,
        });
      };

      emitMultiPartProgress(true);

      const partWorker = async () => {
        while (cursor < pendingSlices.length) {
          throwIfAborted(signal);
          const slice = pendingSlices[cursor];
          cursor += 1;

          const res = await downloadSegmentWithRetry(
            trimmedUrl,
            slice.file,
            slice.index,
            headers,
            signal,
            {
              rangeHeader: `bytes=${slice.start}-${slice.end}`,
              expectedBytes: slice.expected,
            }
          );

          await rateLimit(res.bytes, signal);

          completedSlices += 1;
          totalDownloadedBytes += res.bytes;
          sessionBytes += res.bytes;
          winBytes += res.bytes;

          const now = Date.now();
          const winSec = (now - winStartAt) / 1000;
          if (winSec >= 1.0 || completedSlices === slices.length) {
            const instant = winBytes / Math.max(0.15, winSec);
            smoothedSpeedBps =
              smoothedSpeedBps > 0
                ? instant * 0.65 + smoothedSpeedBps * 0.35
                : instant;
            if (winSec >= 2.0) {
              winStartAt = now;
              winBytes = 0;
            }
          }

          emitMultiPartProgress(completedSlices === slices.length);
        }
      };

      if (pendingSlices.length > 0) {
        const workers = Array.from(
          { length: Math.min(workerThreads, pendingSlices.length) },
          () => partWorker()
        );
        await Promise.all(workers);
      }

      throwIfAborted(signal);
      onProgress?.({
        phase: 'compiling',
        completedSegments: slices.length,
        totalSegments: slices.length,
        downloadedBytes: totalDownloadedBytes,
        totalBytes: knownRangeTotal,
        isTotalEstimated: false,
        percent: 94,
        elapsedSeconds: (Date.now() - startAt) / 1000,
        estimatedRemainingSeconds: 2,
        speedBytesPerSec: smoothedSpeedBps,
        message: 'Stitching multi-part MP4 slices...',
      });

      const mergedBytes = await mergeFilesSequentially(
        slices.map((s) => s.file),
        outFile,
        signal,
        (mergedCount) => {
          onProgress?.({
            phase: 'compiling',
            completedSegments: mergedCount,
            totalSegments: slices.length,
            downloadedBytes: totalDownloadedBytes,
            totalBytes: knownRangeTotal,
            percent: Math.min(99, 94 + Math.round((mergedCount / slices.length) * 5)),
            elapsedSeconds: (Date.now() - startAt) / 1000,
            speedBytesPerSec: smoothedSpeedBps,
            message: `Stitching part ${mergedCount}/${slices.length}...`,
          });
        }
      );

      for (const s of slices) {
        try {
          if (s.file.exists) s.file.delete();
        } catch {
          // Ignore part cleanup
        }
      }
      try {
        if (metaFile.exists) metaFile.delete();
      } catch {
        // Ignore meta cleanup
      }

      const finalBytes = mergedBytes || outFile.size || totalDownloadedBytes;
      const totalElapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
      const avgBps = finalBytes / totalElapsed;

      onProgress?.({
        phase: 'done',
        completedSegments: slices.length,
        totalSegments: slices.length,
        downloadedBytes: finalBytes,
        totalBytes: finalBytes,
        isTotalEstimated: false,
        percent: 100,
        elapsedSeconds: totalElapsed,
        estimatedRemainingSeconds: 0,
        speedBytesPerSec: avgBps,
        message: `Saved multi-part MP4 (${formatBytes(finalBytes)}) in ${formatDuration(totalElapsed)}`,
      });

      return {
        localUri: outFile.uri,
        localDirUri: jobDir.uri,
        localFormat: 'mp4',
        bytesSize: finalBytes,
        totalSegments: slices.length,
        durationSeconds: 0,
        elapsedSeconds: totalElapsed,
        avgBytesPerSec: avgBps,
      };
    }

    onProgress?.({
      phase: 'downloading',
      completedSegments: 0,
      totalSegments: 1,
      downloadedBytes: 0,
      percent: 5,
      elapsedSeconds: 0,
      speedBytesPerSec: 0,
      activeConnections: 1,
      message: 'Starting single-stream MP4 download...',
    });

    const task = File.createDownloadTask(trimmedUrl, outFile, {
      ...(headers ? { headers } : {}),
      signal,
      onProgress: (data) => {
        const now = Date.now();
        const delta = Math.max(0, data.bytesWritten - lastBytes);
        lastBytes = data.bytesWritten;
        winBytes += delta;

        const winSec = (now - winStartAt) / 1000;
        if (winSec >= 1.0) {
          const instant = winBytes / Math.max(0.15, winSec);
          smoothedSpeedBps =
            smoothedSpeedBps > 0
              ? instant * 0.65 + smoothedSpeedBps * 0.35
              : instant;
          if (winSec >= 2.0) {
            winStartAt = now;
            winBytes = 0;
          }
        }

        if (now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
        lastEmitAt = now;

        const pct =
          data.totalBytes > 0
            ? Math.min(99, Math.max(5, Math.round((data.bytesWritten / data.totalBytes) * 99)))
            : 50;
        const elapsed = (now - startAt) / 1000;
        const avgOverall = data.bytesWritten / Math.max(0.25, elapsed);
        const speed = smoothedSpeedBps > 0 ? smoothedSpeedBps : avgOverall;
        const etaSpeed =
          smoothedSpeedBps > 0 && avgOverall > 0
            ? smoothedSpeedBps * 0.55 + avgOverall * 0.45
            : speed;
        const knownTotal = data.totalBytes > 0 ? data.totalBytes : undefined;
        const remainingSec =
          knownTotal && etaSpeed > 0
            ? Math.max(0, (knownTotal - data.bytesWritten) / etaSpeed)
            : undefined;

        onProgress?.({
          phase: 'downloading',
          completedSegments: 0,
          totalSegments: 1,
          downloadedBytes: data.bytesWritten,
          totalBytes: knownTotal,
          isTotalEstimated: false,
          percent: pct,
          elapsedSeconds: elapsed,
          estimatedRemainingSeconds: remainingSec,
          speedBytesPerSec: speed,
          activeConnections: 1,
          message:
            data.totalBytes > 0
              ? `Downloaded ${formatBytes(data.bytesWritten)} / ${formatBytes(data.totalBytes)}`
              : `Downloaded ${formatBytes(data.bytesWritten)}`,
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
        // Ignore
      }
    }

    throwIfAborted(signal);
    const finalBytes = resultFile?.size || outFile.size || lastBytes;
    const totalElapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
    const avgBps = finalBytes / totalElapsed;

    onProgress?.({
      phase: 'done',
      completedSegments: 1,
      totalSegments: 1,
      downloadedBytes: finalBytes,
      totalBytes: finalBytes,
      isTotalEstimated: false,
      percent: 100,
      elapsedSeconds: totalElapsed,
      estimatedRemainingSeconds: 0,
      speedBytesPerSec: avgBps,
      message: `Saved offline MP4 (${formatBytes(finalBytes)}) in ${formatDuration(totalElapsed)}`,
    });

    return {
      localUri: outFile.uri,
      localDirUri: jobDir.uri,
      localFormat: 'mp4',
      bytesSize: finalBytes,
      totalSegments: 1,
      durationSeconds: 0,
      elapsedSeconds: totalElapsed,
      avgBytesPerSec: avgBps,
    };
  } catch (err) {
    if (!preservePartialOnAbort) {
      deleteOfflineDirectory(jobDir.uri);
    }
    throw err;
  }
}

/**
 * Resolves the underlying media files from a saved offline entry so they can
 * be streamed into a single file inside the user's phone storage `imax` folder.
 */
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
    const text = m3u8File.textSync();
    const lines = text.split(/\r?\n/);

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
        continue;
      }
      if (!line.startsWith('#')) {
        const segFile = new File(baseDir, line);
        if (!segFile.exists) return null;
        if (line.toLowerCase().endsWith('.m4s') || line.toLowerCase().endsWith('.mp4')) {
          hasFmp4 = true;
        }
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