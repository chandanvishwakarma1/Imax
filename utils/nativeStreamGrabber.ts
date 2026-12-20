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

type ImaxStreamGrabberEvents = {
  onNativeStreamIntercepted: (event: NativeInterceptedStreamEvent) => void;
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
  fallbackOrigin?: string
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
  if (evt.userAgent) {
    headers['User-Agent'] = evt.userAgent;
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
