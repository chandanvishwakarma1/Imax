import { EventEmitter, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export interface NativeInterceptedStreamEvent {
  sessionId: string;
  url: string;
  kind: 'hls' | 'mp4' | 'probe';
  isMainFrame: boolean;
  hasRangeHeader: boolean;
  referer?: string | null;
  origin?: string | null;
  userAgent?: string | null;
  cookie?: string | null;
}

export interface NativeDownloadProgressEvent {
  batchId: string;
  completedCount: number;
  totalCount: number;
  downloadedBytes: number;
  sessionBytes: number;
  speedBytesPerSec: number;
  activeWorkers: number;
}

export interface NativeCopyProgressEvent {
  copyId: string;
  writtenBytes: number;
  totalBytes: number;
  percent: number;
  completedFiles: number;
  totalFiles: number;
}

export interface NativeBatchDownloadItem {
  url: string;
  destPath: string;
  rangeHeader?: string;
  expectedBytes?: number;
}

export interface NativeBatchDownloadResult {
  downloadedBytes: number;
  sessionBytes: number;
  completedCount: number;
  elapsedMs: number;
  avgBytesPerSec: number;
}

type ImaxStreamGrabberEvents = {
  onNativeStreamIntercepted: (event: NativeInterceptedStreamEvent) => void;
  onNativeDownloadProgress: (event: NativeDownloadProgressEvent) => void;
  onNativeCopyProgress: (event: NativeCopyProgressEvent) => void;
};

type ImaxStreamGrabberNativeModule = EventEmitter<ImaxStreamGrabberEvents> & {
  isNativeGrabberRegistered(): boolean;
  attach(nativeId: string, sessionId: string): Promise<boolean>;
  updateDownloadNotification(
    title: string,
    detail: string,
    progress: number,
    indeterminate: boolean
  ): boolean;
  stopDownloadNotification(): boolean;
  downloadBatchNative(
    batchId: string,
    itemsJson: string,
    headersJson: string | null,
    threads: number,
    maxBytesPerSec: number,
    resumeIfExists: boolean
  ): Promise<NativeBatchDownloadResult>;
  cancelNativeDownloadBatch(batchId: string): boolean;
  copyUrisToDestinationNative(
    copyId: string,
    sourceUris: string[],
    destUri: string,
    append: boolean
  ): Promise<number>;
  cancelNativeCopy(copyId: string): boolean;
};

const nativeGrabber =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<ImaxStreamGrabberNativeModule>('ImaxStreamGrabber')
    : null;

export function isNativeStreamGrabberAvailable(): boolean {
  if (!nativeGrabber) return false;
  try {
    return nativeGrabber.isNativeGrabberRegistered();
  } catch {
    return false;
  }
}

export async function attachNativeStreamGrabber(
  nativeId: string,
  sessionId: string
): Promise<boolean> {
  if (!nativeGrabber) return false;
  try {
    return await nativeGrabber.attach(nativeId, sessionId);
  } catch {
    return false;
  }
}

export function buildHeadersFromNativeEvent(
  evt: NativeInterceptedStreamEvent,
  fallbackOrigin?: string,
  fallbackUserAgent?: string
): Record<string, string> | undefined {
  const headers: Record<string, string> = {};
  if (evt.referer) {
    headers.Referer = evt.referer;
  } else if (fallbackOrigin) {
    headers.Referer = `${fallbackOrigin.replace(/\/+$/, '')}/`;
  }
  if (evt.origin) {
    headers.Origin = evt.origin;
  } else if (fallbackOrigin) {
    headers.Origin = fallbackOrigin.replace(/\/+$/, '');
  }
  const ua = evt.userAgent || fallbackUserAgent;
  if (ua) {
    headers['User-Agent'] = ua;
  }
  if (evt.cookie) {
    headers.Cookie = evt.cookie;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

export function updateNativeDownloadNotification(
  title: string,
  detail: string,
  progress: number,
  indeterminate = false
): void {
  if (!nativeGrabber) return;
  try {
    nativeGrabber.updateDownloadNotification(
      title,
      detail,
      Math.max(0, Math.min(100, Math.round(progress))),
      indeterminate
    );
  } catch {
    // Ignore foreground notification failures on restricted devices
  }
}

export function stopNativeDownloadNotification(): void {
  if (!nativeGrabber) return;
  try {
    nativeGrabber.stopDownloadNotification();
  } catch {
    // Ignore cleanup issues
  }
}

export function subscribeNativeInterceptedStreams(
  sessionId: string,
  onStream: (event: NativeInterceptedStreamEvent) => void
): () => void {
  if (!nativeGrabber) return () => {};
  const sub = nativeGrabber.addListener('onNativeStreamIntercepted', (event) => {
    if (event?.sessionId === sessionId && event.url) {
      onStream(event);
    }
  });
  return () => {
    try {
      sub.remove();
    } catch {
      // Ignore already detached listener
    }
  };
}

export function isNativeBatchDownloaderAvailable(): boolean {
  return (
    Platform.OS === 'android' &&
    Boolean(nativeGrabber) &&
    typeof nativeGrabber?.downloadBatchNative === 'function'
  );
}

export function isNativeFileCopyAvailable(): boolean {
  return (
    Platform.OS === 'android' &&
    Boolean(nativeGrabber) &&
    typeof nativeGrabber?.copyUrisToDestinationNative === 'function'
  );
}

function makeAbortError(reason = 'Aborted'): Error {
  const err = new Error(reason);
  err.name = 'AbortError';
  return err;
}

export async function downloadBatchNative(params: {
  batchId: string;
  items: NativeBatchDownloadItem[];
  headers?: Record<string, string>;
  threads: number;
  maxBytesPerSec?: number;
  resumeIfExists: boolean;
  signal?: AbortSignal;
  onProgress?: (event: NativeDownloadProgressEvent) => void;
}): Promise<NativeBatchDownloadResult> {
  if (!isNativeBatchDownloaderAvailable() || !nativeGrabber) {
    throw new Error('Native batch downloader unavailable');
  }
  const {
    batchId,
    items,
    headers,
    threads,
    maxBytesPerSec = 0,
    resumeIfExists,
    signal,
    onProgress,
  } = params;

  if (signal?.aborted) throw makeAbortError();

  const headersJson =
    headers && Object.keys(headers).length > 0 ? JSON.stringify(headers) : null;
  const itemsJson = JSON.stringify(items);

  const sub = onProgress
    ? nativeGrabber.addListener('onNativeDownloadProgress', (event) => {
        if (event?.batchId === batchId) {
          onProgress(event);
        }
      })
    : null;

  const onAbort = () => {
    try {
      nativeGrabber.cancelNativeDownloadBatch(batchId);
    } catch {
      // ignore cancellation failure
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const result = await nativeGrabber.downloadBatchNative(
      batchId,
      itemsJson,
      headersJson,
      Math.max(1, Math.min(16, Math.round(threads))),
      Math.max(0, maxBytesPerSec),
      resumeIfExists
    );
    if (signal?.aborted) throw makeAbortError();
    return result;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      sub?.remove();
    } catch {
      // ignore
    }
  }
}

export async function copyUrisToDestinationNative(params: {
  copyId: string;
  sourceUris: string[];
  destUri: string;
  append: boolean;
  signal?: AbortSignal;
  onProgress?: (event: NativeCopyProgressEvent) => void;
}): Promise<number> {
  if (!isNativeFileCopyAvailable() || !nativeGrabber) {
    throw new Error('Native file copy unavailable');
  }
  const { copyId, sourceUris, destUri, append, signal, onProgress } = params;

  if (signal?.aborted) throw makeAbortError();

  const sub = onProgress
    ? nativeGrabber.addListener('onNativeCopyProgress', (event) => {
        if (event?.copyId === copyId) {
          onProgress(event);
        }
      })
    : null;

  const onAbort = () => {
    try {
      nativeGrabber.cancelNativeCopy(copyId);
    } catch {
      // ignore cancellation failure
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const written = await nativeGrabber.copyUrisToDestinationNative(
      copyId,
      sourceUris,
      destUri,
      append
    );
    if (signal?.aborted) throw makeAbortError();
    return written;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      sub?.remove();
    } catch {
      // ignore
    }
  }
}
